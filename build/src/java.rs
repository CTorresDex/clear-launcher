//! Pick a Java runtime for the current Minecraft profile without changing the system PATH.
use anyhow::{Result, bail};
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

fn major(text: &str) -> Option<u16> {
    let value = text.trim().trim_matches('"');
    let value = value.strip_prefix("1.").unwrap_or(value);
    let digits = value.split(|c: char| !c.is_ascii_digit()).next()?;
    digits.parse().ok().filter(|&v| v > 0)
}

fn java_in(home: &Path) -> PathBuf {
    home.join("bin")
        .join(if cfg!(windows) { "java.exe" } else { "java" })
}

fn from_release(binary: &Path) -> Option<u16> {
    let bin = binary.parent()?;
    if bin.file_name()? != "bin" {
        return None;
    }
    let release = fs::read_to_string(bin.parent()?.join("release")).ok()?;
    release
        .lines()
        .find_map(|line| major(line.strip_prefix("JAVA_VERSION=")?))
}

// PATH can contain a shim instead of a JDK bin directory.
fn probe(binary: &Path) -> Option<u16> {
    let output = Command::new(binary).arg("-version").output().ok()?;
    if !output.status.success() {
        return None;
    }
    for bytes in [&output.stderr, &output.stdout] {
        let text = String::from_utf8_lossy(bytes);
        for line in text.lines() {
            if let Some((_, version)) = line.split_once(" version \"") {
                return major(version);
            }
        }
    }
    None
}

fn candidates() -> Vec<PathBuf> {
    let mut bins = Vec::new();
    if let Some(home) = env::var_os("JAVA_HOME") {
        bins.push(java_in(Path::new(&home)));
    }
    if let Some(path) = env::var_os("PATH") {
        for dir in env::split_paths(&path).filter(|d| d.is_absolute()) {
            let file = dir.join(if cfg!(windows) { "java.exe" } else { "java" });
            if cfg!(target_os = "macos") && file == Path::new("/usr/bin/java") {
                continue;
            }
            if file.is_file() {
                bins.push(file);
            }
        }
    }
    // An already-running desktop app can have a stale environment after a JDK install.
    #[cfg(windows)]
    let roots: Vec<_> = env::var_os("ProgramFiles")
        .into_iter()
        .flat_map(|root| {
            [
                "Microsoft",
                "Eclipse Adoptium",
                "Java",
                "Amazon Corretto",
                "Zulu",
                "BellSoft",
            ]
            .map(|vendor| Path::new(&root).join(vendor))
        })
        .collect();
    #[cfg(target_os = "macos")]
    let roots: Vec<_> = [PathBuf::from("/Library/Java/JavaVirtualMachines")]
        .into_iter()
        .chain(
            env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/Java/JavaVirtualMachines")),
        )
        .collect();
    #[cfg(not(any(windows, target_os = "macos")))]
    let roots = [PathBuf::from("/usr/lib/jvm")];
    for root in roots {
        let Ok(children) = fs::read_dir(root) else {
            continue;
        };
        for child in children.flatten() {
            let home = child.path();
            #[cfg(target_os = "macos")]
            let home = home.join("Contents/Home");
            if home.join("release").is_file() {
                bins.push(java_in(&home));
            }
        }
    }
    #[cfg(target_os = "macos")]
    for prefix in ["/opt/homebrew/opt", "/usr/local/opt"] {
        bins.push(java_in(&Path::new(prefix).join("openjdk")));
    }
    bins
}

fn select(required: u16, bins: Vec<PathBuf>) -> Result<(u16, PathBuf)> {
    let mut best: Option<(u16, PathBuf)> = None;
    let mut detected = std::collections::BTreeSet::new();
    let mut seen = std::collections::HashSet::new();
    for bin in bins {
        if !bin.is_absolute() || !bin.is_file() {
            continue;
        }
        let real = fs::canonicalize(&bin).unwrap_or_else(|_| bin.clone());
        if !seen.insert(real.clone()) {
            continue;
        }
        let Some(version) = from_release(&real).or_else(|| probe(&bin)) else {
            continue;
        };
        detected.insert(version);
        if version == required {
            return Ok((version, bin));
        }
        if version > required && best.as_ref().is_none_or(|(old, _)| version < *old) {
            best = Some((version, bin));
        }
    }
    if let Some(runtime) = best {
        return Ok(runtime);
    }
    let found = detected
        .into_iter()
        .map(|n| n.to_string())
        .collect::<Vec<_>>()
        .join(", ");
    let message = if found.is_empty() {
        "No se encontró Java.".to_owned()
    } else {
        format!("Versiones detectadas: {found}.")
    };
    bail!(
        "Este perfil necesita Java {required}. {message} Instala Java {required} o configura JAVA_HOME y vuelve a abrir Clear Launcher."
    )
}

pub(super) fn runtime(required: u16) -> Result<PathBuf> {
    let (version, bin) = select(required, candidates())?;
    eprintln!(
        "clear-launcher: Java {version} (perfil: Java {required}) · {}",
        bin.display()
    );
    Ok(bin)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn install(root: &Path, name: &str, version: &str) -> PathBuf {
        let home = root.join(name);
        fs::create_dir_all(home.join("bin")).unwrap();
        fs::write(
            home.join("release"),
            format!("JAVA_VERSION=\"{version}\"\n"),
        )
        .unwrap();
        let exe = java_in(&home);
        fs::write(&exe, []).unwrap();
        exe
    }

    #[test]
    fn profile_metadata_takes_priority_over_minecraft_version() {
        let profile = crate::parse_minecraft_version_data(
            r#"{"downloads":{},"javaVersion":{"majorVersion":25}}"#,
        )
        .unwrap();
        assert_eq!(profile.required_java("1.20.4"), 25);
        let legacy = crate::parse_minecraft_version_data(r#"{"downloads":{}}"#).unwrap();
        assert_eq!(legacy.required_java("26.3"), 25);
        assert_eq!(legacy.required_java("1.16.5"), 8);
    }
    #[test]
    fn parses_legacy_current_and_ea_versions() {
        assert_eq!(major("1.8.0_51"), Some(8));
        assert_eq!(major("25.0.5.1"), Some(25));
        assert_eq!(major("26-ea"), Some(26));
        assert_eq!(major("unknown"), None);
    }
    #[test]
    fn exact_profile_java_wins_even_with_old_path_and_newer_jdk() {
        let dir = tempfile::tempdir().unwrap();
        let old = install(dir.path(), "JRE 8", "1.8.0_51");
        let next = install(dir.path(), "JDK 26", "26");
        let right = install(dir.path(), "JDK 25", "25.0.5.1");
        let bins = vec![old.clone(), next.clone(), right.clone()];
        assert_eq!(select(25, bins.clone()).unwrap(), (25, right.clone()));
        assert_eq!(select(8, bins.clone()).unwrap(), (8, old));
        assert_eq!(select(21, bins).unwrap(), (25, right));
    }
    #[test]
    fn no_start_with_an_obsolete_jvm() {
        let dir = tempfile::tempdir().unwrap();
        let old = install(dir.path(), "JRE 8", "1.8.0_51");
        let msg = select(25, vec![old]).unwrap_err().to_string();
        assert!(msg.contains("Java 25") && msg.contains("8") && msg.contains("JAVA_HOME"));
        assert!(select(25, vec![]).is_err());
    }
}
