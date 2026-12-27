//! Local service discovery. Browsing never downloads or runs code from another machine.
use super::*;
use if_addrs::IfAddr;
use mdns_sd::{IfKind, ServiceDaemon, ServiceEvent, ServiceInfo};
use std::hash::BuildHasher;
use std::io::{BufRead, Seek, SeekFrom};
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Instant;

const SERVICE: &str = "_clear-launcher._tcp.local.";
const TTL: u32 = 18;

#[derive(Default)]
pub(super) struct Options {
    pub announce: Option<String>,
    pub review: Option<String>,
}

// Keep the public RunRequest and existing callers source compatible.
pub(super) fn options(args: &mut Vec<String>) -> Result<Options> {
    let mut opts = Options::default();
    if args.first().map(String::as_str) != Some("run") {
        return Ok(opts);
    }
    let mut i = 1;
    while i < args.len() {
        let option = &args[i];
        let (flag, inline) = option
            .split_once('=')
            .map_or((option.as_str(), None), |(key, value)| {
                (key, Some(value.to_string()))
            });
        let dest = match flag {
            "--announce" => &mut opts.announce,
            "--review" => &mut opts.review,
            "--username" | "--name" | "--alias" | "--connect" if inline.is_none() => {
                i += 2;
                continue;
            }
            _ => {
                i += 1;
                continue;
            }
        };
        if dest.is_some() {
            bail!("Duplicate LAN option")
        }
        args.remove(i);
        let value = match inline {
            Some(s) => s,
            None if i < args.len() && !args[i].starts_with("--") => args.remove(i),
            _ => bail!("Missing LAN option value"),
        };
        if !clean(&value, 80) {
            bail!("Invalid LAN option")
        }
        *dest = Some(value);
    }
    Ok(opts)
}

fn clean(text: &str, limit: usize) -> bool {
    !text.trim().is_empty() && text.len() <= limit && !text.chars().any(char::is_control)
}

fn eligible(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => v.is_private() || v.is_link_local(),
        IpAddr::V6(v) => v.is_unique_local(),
    }
}
fn networks() -> Result<Vec<IfAddr>> {
    Ok(if_addrs::get_if_addrs()?
        .into_iter()
        .filter(|i| {
            let name = i.name.to_lowercase();
            eligible(i.ip())
                && ![
                    "utun",
                    "tun",
                    "tap",
                    "wg",
                    "vpn",
                    "tailscale",
                    "docker",
                    "veth",
                    "awdl",
                    "bridge",
                    "virbr",
                    "vmnet",
                ]
                .iter()
                .any(|p| name.starts_with(p))
        })
        .map(|i| i.addr)
        .collect())
}
fn local_peer(ip: IpAddr, nets: &[IfAddr]) -> bool {
    eligible(ip)
        && !nets.iter().any(|n| n.ip() == ip)
        && nets.iter().any(|n| match (n, ip) {
            (IfAddr::V4(net), IpAddr::V4(peer)) => {
                let mask = u32::from(net.netmask);
                mask != 0
                    && (u32::from(net.ip) ^ u32::from(peer)) & mask == 0
                    && Some(peer) != net.broadcast
            }
            (IfAddr::V6(net), IpAddr::V6(peer)) => {
                let mask = u128::from(net.netmask);
                mask != 0 && (u128::from(net.ip) ^ u128::from(peer)) & mask == 0
            }
            _ => false,
        })
}
fn daemon(ips: &[IpAddr]) -> Result<ServiceDaemon> {
    if ips.is_empty() {
        bail!("No hay una interfaz de red local compatible. Usa la conexión manual.")
    }
    let mdns = ServiceDaemon::new()?;
    mdns.disable_interface(IfKind::All)?;
    for ip in ips {
        mdns.enable_interface(IfKind::Addr(*ip))?;
    }
    Ok(mdns)
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct Session {
    id: String,
    name: String,
    version: String,
    fabric: String,
    mods: usize,
    quick: bool,
    game_port: Option<u16>,
}
pub(super) type Shared = Arc<Mutex<Session>>;

impl Session {
    fn record(&self, ips: &[IpAddr], port: u16) -> Result<ServiceInfo> {
        let txt = HashMap::from([
            ("v".to_owned(), "1".to_owned()),
            ("id".to_owned(), self.id.clone()),
            ("name".to_owned(), self.name.clone()),
            ("mc".to_owned(), self.version.clone()),
            ("fabric".to_owned(), self.fabric.clone()),
            ("mods".to_owned(), self.mods.to_string()),
            ("quick".to_owned(), u8::from(self.quick).to_string()),
            ("game".to_owned(), self.game_port.unwrap_or(0).to_string()),
        ]);
        let host = format!("clear-{}", self.id);
        let mut info = ServiceInfo::new(SERVICE, &host, &format!("{host}.local."), ips, port, txt)?;
        info.set_host_ttl(TTL)?;
        info.set_other_ttl(TTL)?;
        Ok(info)
    }
    fn valid(&self) -> bool {
        self.id.len() == 16
            && self.id.bytes().all(|c| c.is_ascii_hexdigit())
            && clean(&self.name, 80)
            && clean(&self.version, 80)
            && clean(&self.fabric, 80)
            && self.mods <= 4096
            && self.game_port != Some(0)
    }
}

// Only follow fresh lines from this instance. Never accept chat as a server lifecycle event.
fn world(line: &str, old: Option<u16>) -> Option<u16> {
    let Some((_, msg)) = line.split_once("/INFO]: ") else {
        return old;
    };
    if msg.starts_with("Unpublishing integrated server")
        || msg.starts_with("Stopping server")
        || msg.starts_with("Starting integrated minecraft server")
    {
        return None;
    }
    for prefix in [
        "Published LAN server on port ",
        "Started serving on ",
        "Local game hosted on port ",
    ] {
        if let Some(value) = msg.trim_end().strip_prefix(prefix) {
            if let Ok(port) = value.parse::<u16>() {
                return (port > 0).then_some(port);
            }
        }
    }
    old
}

pub(super) struct Ad {
    pub state: Shared,
    stop: mpsc::Sender<()>,
    thread: Option<thread::JoinHandle<()>>,
}
impl Drop for Ad {
    fn drop(&mut self) {
        let _ = self.stop.send(());
        if let Some(task) = self.thread.take() {
            let _ = task.join();
        }
    }
}
pub(super) fn advertise(
    address: SocketAddr,
    dir: &Path,
    alias: &str,
    name: &str,
    manifest: &RemoteVersionManifest,
) -> Result<Ad> {
    let ips: Vec<_> = networks()?
        .iter()
        .map(IfAddr::ip)
        .filter(|ip| {
            address.ip() == *ip
                || (address.ip().is_unspecified() && address.is_ipv4() == ip.is_ipv4())
        })
        .collect();
    let mdns = daemon(&ips)?;
    let json = fs::read_to_string(dir.join(format!("{alias}.json")))?;
    let session = Session {
        id: format!("{:016x}", std::hash::RandomState::new().hash_one(address)),
        name: name.to_owned(),
        version: manifest.version.clone(),
        fabric: manifest.fabric.clone(),
        mods: manifest.mods.len(),
        quick: json.contains("\"--quickPlayMultiplayer\""),
        game_port: None,
    };
    if !session.valid() {
        bail!("Invalid session metadata")
    }
    let record = session.record(&ips, address.port())?;
    let fullname = record.get_fullname().to_string();
    mdns.register(record)?;
    let log = dir.join("logs/latest.log");
    let mut prior = fs::metadata(&log).and_then(|m| m.modified()).ok();
    let mut offset = 0;
    let state = Arc::new(Mutex::new(session));
    let shared = state.clone();
    let (stop, rx) = mpsc::channel();
    let handle = thread::spawn(move || {
        let mut start = true;
        while let Err(mpsc::RecvTimeoutError::Timeout) = rx.recv_timeout(Duration::from_millis(750))
        {
            let Ok(mut file) = fs::File::open(&log) else {
                continue;
            };
            let Ok(meta) = file.metadata() else { continue };
            let modified = meta.modified().ok();
            if modified == prior {
                continue;
            }
            prior = modified;
            let mut s = shared.lock().unwrap();
            if meta.len() < offset || start {
                offset = 0;
                start = false;
            }
            if file.seek(SeekFrom::Start(offset)).is_err() {
                continue;
            }
            let mut port = s.game_port;
            let mut r = io::BufReader::new(file);
            let mut buf = Vec::new();
            while let Ok(n) = r.read_until(b'\n', &mut buf) {
                if n == 0 || !buf.ends_with(b"\n") {
                    break;
                }
                offset += n as u64;
                port = world(&String::from_utf8_lossy(&buf), port);
                buf.clear();
            }
            if port != s.game_port {
                s.game_port = port;
                if let Ok(info) = s.record(&ips, address.port()) {
                    let _ = mdns.register(info);
                }
            }
        }
        if let Ok(rx) = mdns.unregister(&fullname) {
            let _ = rx.recv_timeout(Duration::from_secs(1));
        }
        let _ = mdns.shutdown();
    });
    Ok(Ad {
        state,
        stop,
        thread: Some(handle),
    })
}

fn resolve(info: &mdns_sd::ResolvedService, nets: &[IfAddr]) -> Option<Value> {
    let get = |k: &str| info.get_property_val_str(k);
    if get("v")? != "1" || info.port == 0 {
        return None;
    }
    let ip = info
        .addresses
        .iter()
        .map(|ip| ip.to_ip_addr())
        .filter(|ip| local_peer(*ip, nets))
        .min()?;
    let s = Session {
        id: get("id")?.into(),
        name: get("name")?.into(),
        version: get("mc")?.into(),
        fabric: get("fabric")?.into(),
        mods: get("mods")?.parse().ok()?,
        quick: get("quick")? == "1",
        game_port: get("game")?.parse::<u16>().ok().filter(|p| *p != 0),
    };
    if !s.valid() {
        return None;
    }
    Some(json!({"session":s,"host":SocketAddr::new(ip,info.port).to_string()}))
}

pub(super) fn discover(args: &[String], out: &mut impl Write) -> Result<()> {
    let watch = args.iter().any(|arg| arg == "--watch");
    if args.iter().any(|a| a != "--json" && a != "--watch") {
        bail!("Usage: discover --json [--watch]")
    }
    let nets = networks()?;
    let mdns = daemon(&nets.iter().map(IfAddr::ip).collect::<Vec<_>>())?;
    let rx = mdns.browse(SERVICE)?;
    let mut found = BTreeMap::new();
    let start = Instant::now();
    let mut previous = String::new();
    loop {
        match rx.recv_timeout(Duration::from_millis(450)) {
            Ok(ServiceEvent::ServiceResolved(info)) => {
                if let Some(item) = resolve(&info, &nets) {
                    if found.len() < 32 || found.contains_key(&info.fullname) {
                        found.insert(info.fullname.clone(), item);
                    }
                }
            }
            Ok(ServiceEvent::ServiceRemoved(_, name)) => {
                found.remove(&name);
            }
            _ => {}
        }
        let done = !watch && start.elapsed() >= Duration::from_secs(3);
        if watch || done {
            let mut sessions = BTreeMap::new();
            for row in found.values() {
                sessions.insert(row["session"]["id"].as_str().unwrap(), row);
            }
            let encoded = serde_json::to_string(&sessions.values().collect::<Vec<_>>())?;
            if encoded != previous {
                writeln!(out, "{encoded}")?;
                out.flush()?;
                previous = encoded;
            }
        }
        if done {
            break;
        }
    }
    let _ = mdns.shutdown();
    Ok(())
}

// Only a user-selected peer is contacted. Never trust an advertised address as a URL.
fn metadata(addr: SocketAddr, resource: &str) -> Result<String> {
    let agent = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(4))
        .build();
    let response = agent.get(&format!("http://{addr}/{resource}")).call()?;
    if response.status() != 200 {
        bail!("Unexpected LAN response")
    }
    let mut text = String::new();
    response
        .into_reader()
        .take(262145)
        .read_to_string(&mut text)?;
    if text.len() > 262144 {
        bail!("LAN metadata too large")
    }
    Ok(text)
}

fn safe_segment(s: &str) -> Result<()> {
    validate_path_segment(s, "LAN path")?;
    if !clean(s, 240) || s.starts_with('.') || s.ends_with('.') || s.contains([':', '?', '#', '%'])
    {
        bail!("Unsafe LAN path")
    }
    Ok(())
}

fn no_link(path: &Path) -> Result<()> {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() {
            bail!("Symlinks are not valid LAN targets")
        }
    }
    Ok(())
}

fn review(
    versions: &Path,
    host: &str,
    name: &str,
) -> Result<(Value, Session, RemoteVersionManifest)> {
    let addr = host.parse::<SocketAddr>()?;
    if !(local_peer(addr.ip(), &networks()?) || (cfg!(test) && addr.ip().is_loopback()))
        || addr.port() == 0
    {
        bail!("La dirección no pertenece a la red local")
    }
    safe_segment(name)?;
    let s: Session = serde_json::from_str(&metadata(addr, "session.json")?)?;
    let m: RemoteVersionManifest = serde_yaml::from_str(&metadata(addr, "remote.yml")?)?;
    validate_remote_manifest(&m)?;
    safe_segment(&m.version)?;
    if !s.valid() || s.version != m.version || s.fabric != m.fabric || s.mods != m.mods.len() {
        bail!("La sesión ha cambiado. Actualiza la lista.")
    }
    for filename in m.mods.keys() {
        safe_segment(filename)?;
    }
    let destination = versions.join(&m.version).join(name);
    let mods = destination.join(MODS_FOLDER_NAME);
    for path in [versions, destination.parent().unwrap(), &destination, &mods] {
        no_link(path)?;
    }
    let local = if mods.is_dir() {
        installed_mod_hashes(&mods)?
    } else {
        BTreeMap::new()
    };
    let details = diff(&s, &m, host, name, &local, destination.exists())?;
    Ok((details, s, m))
}

fn diff(
    s: &Session,
    m: &RemoteVersionManifest,
    host: &str,
    name: &str,
    local: &BTreeMap<String, String>,
    exists: bool,
) -> Result<Value> {
    use sha2::{Digest as _, Sha256};
    let fingerprint = Sha256::digest(serde_json::to_vec(&(host, name, exists, s, m, local))?);
    let mut add = Vec::new();
    let mut change = Vec::new();
    for (file, hash) in &m.mods {
        match local.get(file) {
            None => add.push(file),
            Some(old) if old != hash => change.push(file),
            _ => {}
        }
    }
    let remove = local
        .keys()
        .filter(|file| !m.mods.contains_key(*file))
        .collect::<Vec<_>>();
    Ok(
        json!({"session":s,"exists":exists,"review":fingerprint.iter().map(|b|format!("{b:02x}")).collect::<String>(),"add":add,"change":change,"remove":remove}),
    )
}
pub(super) fn preview(args: &[String], versions: &Path, out: &mut impl Write) -> Result<()> {
    let [host, flag, name] = args else {
        bail!("preview HOST --name NAME")
    };
    if flag != "--name" {
        bail!("preview HOST --name NAME")
    }
    let (view, _, _) = review(versions, host, name)?;
    writeln!(out, "{}", view)?;
    Ok(())
}

// Download everything into a sibling folder before touching the active profile.
// On updates only replace managed files. Leave saves, options and non-JAR files alone.
fn commit(stage: &Path, target: &Path, name: &str, manifest: &RemoteVersionManifest) -> Result<()> {
    fs::create_dir_all(target.parent().unwrap())?;
    if !target.exists() {
        fs::rename(stage, target)?;
        return Ok(());
    }
    let mods = target.join(MODS_FOLDER_NAME);
    fs::create_dir_all(&mods)?;
    let mut files = vec![
        PathBuf::from(format!("{name}.jar")),
        PathBuf::from(format!("{name}.json")),
        PathBuf::from(REMOTE_MANIFEST_FILE_NAME),
    ];
    let mut jars = installed_mod_hashes(&mods)?;
    jars.extend(manifest.mods.clone());
    for file in jars.keys() {
        files.push(Path::new(MODS_FOLDER_NAME).join(file));
    }
    if stage.join("natives").exists() {
        files.push("natives".into())
    }
    let backup = tempfile::tempdir_in(stage.parent().unwrap())?;
    fs::create_dir(backup.path().join(MODS_FOLDER_NAME))?;
    let mut undo = Vec::new();
    for rel in files {
        let dest = target.join(&rel);
        let new = stage.join(&rel);
        let old = backup.path().join(&rel);
        let update = (|| -> Result<()> {
            no_link(&dest)?;
            if dest.exists() {
                if dest.is_dir() && rel != Path::new("natives") {
                    bail!("Expected a regular file")
                }
                fs::rename(&dest, &old)?;
                undo.push((old, dest.clone()));
            }
            if new.exists() {
                fs::rename(&new, &dest)?;
                undo.push((dest, new));
            }
            Ok(())
        })();
        if let Err(error) = update {
            let mut failed = false;
            for (src, dst) in undo.into_iter().rev() {
                failed |= fs::rename(src, dst).is_err();
            }
            if failed {
                bail!(
                    "No se pudo restaurar la copia. Respaldo: {}",
                    backup.keep().display()
                )
            }
            return Err(error);
        }
    }
    Ok(())
}

fn validate_profile(data: &MinecraftVersionData) -> Result<()> {
    fn relative(path: &str) -> Result<()> {
        if path.is_empty()
            || path.contains(['\\', ':'])
            || path
                .split('/')
                .any(|c| c.is_empty() || c == "." || c == "..")
        {
            bail!("Invalid library path")
        }
        Ok(())
    }
    if let Some(index) = &data.asset_index {
        safe_segment(&index.id)?;
        if !index.url.starts_with("https://piston-meta.mojang.com/")
            && !index.url.starts_with("https://launchermeta.mojang.com/")
        {
            bail!("Invalid asset index URL")
        }
    }
    for lib in &data.libraries {
        if let Some(path) = library_artifact_path(lib)? {
            relative(&path)?;
        }
        if let Some(native) = native_library_download(lib, OperatingSystem::current()?)
            && let Some(path) = &native.path
        {
            relative(path)?;
        }
    }
    Ok(())
}
pub(super) fn join(
    root: &Path,
    versions: &Path,
    request: &RunRequest,
    token: &str,
    downloader: &mut impl Downloader,
    launcher: &mut impl JavaLauncher,
) -> Result<LaunchedVersion> {
    let host = request
        .connect
        .as_deref()
        .context("--review requires --connect")?;
    let name = request.name.as_deref().context("missing name")?;
    let (view, s, manifest) = review(versions, host, name)?;
    if view["review"] != token {
        bail!("La sesión o la copia local cambió. Vuelve a revisar los mods.")
    }
    let dest = versions.join(&manifest.version).join(name);
    let temp = tempfile::Builder::new().prefix("lan-").tempdir_in(root)?;
    let stage = temp.path().join("profile");
    let mods = ensure_version_mods_dir(&stage)?;
    let base = remote_base_url(host);
    let profile = stage.join(format!("{name}.json"));
    downloader.download_to_path(&format!("{base}/version.json"), &profile)?;
    let raw = fs::read_to_string(&profile)?;
    let data = parse_minecraft_version_data(&raw)?;
    validate_profile(&data)?;
    downloader.download_to_path(
        &format!("{base}/client.jar"),
        &stage.join(format!("{name}.jar")),
    )?;
    if let Some(index) = &data.asset_index {
        install_assets(root, index, downloader)?;
    }
    install_libraries(root, &stage, data.libraries, downloader)?;
    for (file, hash) in &manifest.mods {
        let local = dest.join(MODS_FOLDER_NAME).join(file);
        if local.is_file() && file_md5_hex(&local)? == *hash {
            fs::copy(local, mods.join(file))?;
        }
    }
    sync_remote_mods(downloader, &base, &stage, &manifest)?;
    let synced =
        write_remote_version_manifest(&stage, &manifest.name, &manifest.version, name, &mods)?;
    if synced != manifest || review(versions, host, name)?.0["review"] != token {
        bail!("El perfil cambió durante la descarga. Vuelve a revisarlo.")
    }
    commit(&stage, &dest, name, &manifest)?;
    let mut cmd = build_launch_command(root, &dest, &manifest.version, name, request)?;
    if let Some(port) = s.game_port {
        let endpoint = SocketAddr::new(host.parse::<SocketAddr>()?.ip(), port);
        if s.quick && raw.contains("\"--quickPlayMultiplayer\"") {
            cmd.args
                .extend(["--quickPlayMultiplayer".into(), endpoint.to_string()]);
        }
    }
    launcher.launch(&cmd)?;
    Ok(LaunchedVersion {
        id: manifest.version,
        alias: Some(name.into()),
        username: request.username.clone(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Session {
        Session {
            id: "abcde01234567890".into(),
            name: "Amigos".into(),
            version: "26.4.1".into(),
            fabric: "0.20.1".into(),
            mods: 0,
            game_port: Some(51324),
            quick: true,
        }
    }
    fn manifest() -> RemoteVersionManifest {
        RemoteVersionManifest {
            name: "default".into(),
            version: sample().version,
            fabric: sample().fabric,
            mods: BTreeMap::new(),
        }
    }
    #[test]
    fn announcement_options_keep_old_arguments() {
        let mut args = "run latest --open --announce Amigos --username Guest"
            .split_whitespace()
            .map(str::to_owned)
            .collect();
        let opt = options(&mut args).unwrap();
        assert_eq!(opt.announce.as_deref(), Some("Amigos"));
        assert_eq!(args.join(" "), "run latest --open --username Guest");
        let req = parse_run_request(args[1].clone(), args.into_iter().skip(2)).unwrap();
        assert_eq!(req.open.as_deref(), Some(DEFAULT_OPEN_ADDRESS));
    }
    #[test]
    fn log_announces_only_current_world() {
        let port = world(
            "[18:11:03] [Render thread/INFO]: Published LAN server on port 51324",
            None,
        );
        assert_eq!(port, Some(51324));
        assert_eq!(
            world("[Render thread/INFO]: [CHAT] Started serving on 6666", port),
            port
        );
        assert_eq!(
            world(
                "[Render thread/INFO]: Unpublishing integrated server (was on port 51324)",
                port
            ),
            None
        );
        assert_eq!(
            world("[Server thread/INFO]: Started serving on 25565", None),
            Some(25565)
        );
        assert_eq!(world("[Server thread/INFO]: Stopping server", port), None);
    }
    #[test]
    fn only_private_neighbors_are_eligible() {
        let nets = [IfAddr::V4(if_addrs::Ifv4Addr {
            ip: [192, 168, 2, 3].into(),
            netmask: [255, 255, 255, 0].into(),
            prefixlen: 24,
            broadcast: Some([192, 168, 2, 255].into()),
        })];
        assert!(local_peer([192, 168, 2, 11].into(), &nets));
        for invalid in [
            [192, 168, 2, 3],
            [192, 168, 2, 255],
            [192, 168, 1, 5],
            [8, 8, 8, 8],
            [127, 0, 0, 1],
        ] {
            assert!(!local_peer(invalid.into(), &nets));
        }
        assert!(sample().record(&[[192, 168, 2, 3].into()], 7890).is_ok());
        assert!(safe_segment("..").is_err());
        assert!(safe_segment("../mods").is_err());
    }
    #[test]
    fn change_list_and_review_token_bind_both_sides() {
        let mut m = manifest();
        m.mods = BTreeMap::from([
            ("add.jar".into(), "a".into()),
            ("upgrade.jar".into(), "b".into()),
        ]);
        let local = BTreeMap::from([
            ("remove.jar".into(), "e".into()),
            ("upgrade.jar".into(), "f".into()),
        ]);
        let report = diff(&sample(), &m, "host", "copy", &local, true).unwrap();
        assert_eq!(report["add"], json!(["add.jar"]));
        assert_eq!(report["remove"], json!(["remove.jar"]));
        assert_eq!(report["change"], json!(["upgrade.jar"]));
        assert_ne!(
            report["review"],
            diff(&sample(), &m, "host", "other", &local, true).unwrap()["review"]
        );
        m.mods.clear();
        assert_ne!(
            report["review"],
            diff(&sample(), &m, "host", "copy", &local, true).unwrap()["review"]
        );
    }
    #[test]
    fn failed_commit_restores_original_files() {
        let temp = tempfile::tempdir().unwrap();
        let stage = temp.path().join("stage");
        let dest = temp.path().join("dest");
        fs::create_dir_all(dest.join("copy.json")).unwrap();
        fs::create_dir_all(&stage).unwrap();
        fs::write(stage.join("copy.jar"), b"new").unwrap();
        fs::write(dest.join("copy.jar"), b"old").unwrap();
        assert!(commit(&stage, &dest, "copy", &manifest()).is_err());
        assert_eq!(fs::read(dest.join("copy.jar")).unwrap(), b"old");
    }
    #[test]
    fn preview_then_join_over_http_with_quick_play() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let dir = root.join("host");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("remote.yml"),
            serde_yaml::to_string(&manifest()).unwrap(),
        )
        .unwrap();
        fs::write(dir.join("default.jar"), b"fake client").unwrap();
        fs::write(dir.join("default.json"),r#"{"type":"release","mainClass":"Example","arguments":{"game":[{"rules":[{"action":"allow","features":{"is_quick_play_multiplayer":true}}],"value":["--quickPlayMultiplayer","placeholder"]}],"jvm":["-cp","placeholder"]},"downloads":{},"libraries":[{"name":"net.fabricmc:fabric-loader:0.20.1"}]}"#).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let host = listener.local_addr().unwrap().to_string();
        thread::spawn(move || {
            let shared = Arc::new(Mutex::new(sample()));
            for stream in listener.incoming().flatten().take(10) {
                handle_remote_version_request(stream, &dir, "default", Some(&shared)).unwrap();
            }
        });
        let versions = root.join("versions");
        let dest = versions.join("26.4.1/guest");
        fs::create_dir_all(dest.join("saves")).unwrap();
        fs::write(dest.join("saves/world"), b"keep").unwrap();
        let req = parse_run_request(
            "--connect".into(),
            vec![
                host.clone(),
                "--name".into(),
                "guest".into(),
                "--username".into(),
                "Guest".into(),
            ]
            .into_iter(),
        )
        .unwrap();
        let (report, _, _) = review(&versions, &host, "guest").unwrap();
        assert!(!dest.join("guest.jar").exists());
        struct MockJava;
        impl JavaLauncher for MockJava {
            fn launch(&mut self, cmd: &JavaLaunchCommand) -> Result<()> {
                assert!(cmd.args.ends_with(&[
                    "--quickPlayMultiplayer".to_owned(),
                    "127.0.0.1:51324".to_owned()
                ]));
                Ok(())
            }
        }
        let mut http = HttpDownloader::new();
        assert!(join(root, &versions, &req, "invalid", &mut http, &mut MockJava).is_err());
        assert!(!dest.join("guest.jar").exists());
        join(
            root,
            &versions,
            &req,
            report["review"].as_str().unwrap(),
            &mut http,
            &mut MockJava,
        )
        .unwrap();
        assert_eq!(fs::read(dest.join("guest.jar")).unwrap(), b"fake client");
        assert_eq!(fs::read(dest.join("saves/world")).unwrap(), b"keep");
    }
    #[test]
    #[ignore = "Requires multicast on loopback"]
    fn multicast_loopback() {
        let ip: IpAddr = [127, 0, 0, 1].into();
        let listener = daemon(&[ip]).unwrap();
        let rx = listener.browse(SERVICE).unwrap();
        let announcer = daemon(&[ip]).unwrap();
        let record = sample().record(&[ip], 7878).unwrap();
        let name = record.get_fullname().to_string();
        announcer.register(record).unwrap();
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(8) {
            if let Ok(ServiceEvent::ServiceResolved(service)) =
                rx.recv_timeout(Duration::from_millis(500))
            {
                if service.fullname == name {
                    assert_eq!(service.get_property_val_str("game"), Some("51324"));
                    announcer.unregister(&name).unwrap();
                    let _ = announcer.shutdown();
                    let _ = listener.shutdown();
                    return;
                }
            }
        }
        panic!("No multicast result");
    }
}
