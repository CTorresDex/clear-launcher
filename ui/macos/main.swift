import Cocoa
import WebKit

private let fm = FileManager.default
private let home = fm.homeDirectoryForCurrentUser
private let root = home.appendingPathComponent("Library/Application Support/clear-launcher")
private let cli = Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("clear-launcher")
private let resources = Bundle.main.resourceURL!.appendingPathComponent("web")
private let indexURL = resources.appendingPathComponent("index.html")
private let testing = ProcessInfo.processInfo.environment["CLEAR_LAUNCHER_SMOKE"] == "1"

private func directories(_ url: URL) -> [URL] {
    let keys: Set<URLResourceKey> = [.isDirectoryKey, .isSymbolicLinkKey]
    let files = (try? fm.contentsOfDirectory(at: url, includingPropertiesForKeys: Array(keys))) ?? []
    return files.filter {
        guard let values = try? $0.resourceValues(forKeys: keys) else { return false }
        return values.isDirectory == true && values.isSymbolicLink != true
    }.sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
}

// Only read simple top-level fields emitted by the CLI. Never write its YAML.
private func field(_ url: URL, _ key: String) -> String {
    guard let text = try? String(contentsOf: url, encoding: .utf8),
          let line = text.split(separator: "\n").first(where: { $0.hasPrefix(key + ":") }) else { return "" }
    let value = line.dropFirst(key.count + 1).trimmingCharacters(in: .whitespacesAndNewlines)
    if let decoded = try? JSONDecoder().decode(String.self, from: Data(value.utf8)) { return decoded }
    return value.components(separatedBy: " #")[0].trimmingCharacters(in: CharacterSet(charactersIn: "'"))
}

@MainActor private func configureMenu() {
    let bar = NSMenu()
    func submenu(_ label: String) -> NSMenu {
        let item = NSMenuItem()
        bar.addItem(item)
        let menu = NSMenu(title: label)
        item.submenu = menu
        return menu
    }
    let app = submenu("Clear Launcher")
    app.addItem(withTitle: "Ocultar Clear Launcher", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(withTitle: "Salir de Clear Launcher", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    let edit = submenu("Edición")
    for (label, action, key) in [("Deshacer","undo:","z"),("Cortar","cut:","x"),("Copiar","copy:","c"),
                                 ("Pegar","paste:","v"),("Seleccionar todo","selectAll:","a")] {
        edit.addItem(withTitle: label, action: NSSelectorFromString(action), keyEquivalent: key)
    }
    let window = submenu("Ventana")
    window.addItem(withTitle: "Minimizar", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    window.addItem(withTitle: "Cerrar", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    NSApp.mainMenu = bar
}

final class Launcher: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler, NSWindowDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var folders: [String:URL] = [:]
    private var projects = Set<String>()
    private var jobs = Set<Int>()
    private var writing = false
    private var discovery: Process?

    func applicationDidFinishLaunching(_ notification: Notification) {
        configureMenu()
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "clearLauncher")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        let area = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1210, height: 760)
        let size = NSSize(width: min(1210, area.width), height: min(704, area.height - 36))
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.titled,.closable,.miniaturizable,.resizable],
                          backing: .buffered, defer: false)
        window.title = "Clear Launcher"
        window.appearance = NSAppearance(named: .darkAqua)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.contentView = web
        window.contentMinSize = NSSize(width: 880, height: 525)
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        web.loadFileURL(indexURL, allowingReadAccessTo: resources)
        if testing {
            DispatchQueue.main.asyncAfter(deadline: .now()+45) {
                fputs("WebKit smoke test timed out\n", stderr)
                exit(1)
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !jobs.isEmpty else { stopDiscovery(); return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "Todavía hay procesos activos"
        alert.informativeText = "Espera a que termine el juego o la tarea para cerrar Clear Launcher."
        alert.runModal()
        return .terminateCancel
    }
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        applicationShouldTerminate(NSApp) == .terminateNow
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let local = action.targetFrame?.isMainFrame == true &&
            action.request.url?.standardizedFileURL.path == indexURL.standardizedFileURL.path &&
            action.request.url?.isFileURL == true
        decisionHandler(local ? .allow : .cancel)
    }

    private func send(_ message: [String:Any]) {
        web.callAsyncJavaScript("window.clearReceive(data)", arguments: ["data":message],
                                in: nil, in: .page) { result in
            if case .failure(let error) = result { NSLog("UI: %@",error.localizedDescription) }
        }
    }

    private func snapshot() {
        let config = root.appendingPathComponent("config.yml")
        let path = field(config,"mods_folder")
        let mods = path.hasPrefix("/") ? URL(fileURLWithPath: path) :
            root.appendingPathComponent(path.isEmpty ? "mods" : path)
        folders = ["root":root, "repo":cli.deletingLastPathComponent(), "mods":mods]
        var games = [[String:Any]]()
        for parent in directories(root.appendingPathComponent("versions")) {
            for folder in directories(parent) {
                let alias = folder.lastPathComponent
                let version = parent.lastPathComponent
                let key = "game/\(version)/\(alias)"
                folders[key] = folder
                folders[key+"/mods"] = folder.appendingPathComponent("mods")
                let profile = folder.appendingPathComponent(alias+".json")
                var fabric = field(folder.appendingPathComponent("remote.yml"),"fabric")
                if fabric.isEmpty, let text = try? String(contentsOf: profile, encoding: .utf8),
                   let start = text.range(of: "net.fabricmc:fabric-loader:") {
                    fabric = String(text[start.upperBound...].prefix { $0 != "\"" && !$0.isWhitespace })
                }
                let complete = fm.fileExists(atPath: profile.path) &&
                    fm.fileExists(atPath: folder.appendingPathComponent(alias+".jar").path)
                games.append(["key":key,"alias":alias,"version":version,"fabric":fabric,"complete":complete])
            }
        }
        var modsList = [[String:String]]()
        for folder in directories(mods) {
            let file = folder.appendingPathComponent("mod.yml")
            guard fm.fileExists(atPath:file.path) else { continue }
            let name = folder.lastPathComponent
            folders["mod/"+name] = folder
            modsList.append(["name":name,"version":field(file,"version"),"build":field(file,"build")])
        }
        send(["type":"state","games":games,"projects":modsList,"root":root.path,"mods":mods.path,
              "cli":cli.path,"available":fm.isExecutableFile(atPath:cli.path),"user":NSUserName(),
              "link":field(config,"path"),"editor":field(config,"editor")])
        if testing { verifyBridge() }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              web.url?.standardizedFileURL.path == indexURL.standardizedFileURL.path,
              let request = message.body as? [String:Any], let type = request["type"] as? String else { return }
        switch type {
        case "sync": snapshot()
        case "stopDiscovery": stopDiscovery()
        case "folder":
            guard let key = request["key"] as? String, let url = folders[key],
                  (try? url.resourceValues(forKeys:[.isDirectoryKey]))?.isDirectory == true else {
                send(["type":"error","message":"La carpeta aún no existe."])
                return
            }
            NSWorkspace.shared.open(url)
        case "pick":
            let panel = NSOpenPanel()
            panel.title = "Selecciona el archivo mod.yml"
            panel.allowsMultipleSelection = false
            panel.beginSheetModal(for: window) { response in
                guard response == .OK, let url = panel.url else { return }
                guard url.lastPathComponent == "mod.yml" else {
                    self.send(["type":"error","message":"Selecciona el archivo mod.yml."])
                    return
                }
                let path = url.deletingLastPathComponent().path
                self.projects.insert(path)
                self.send(["type":"picked","path":path])
            }
        case "run":
            guard let id = request["id"] as? Int, let args = request["args"] as? [String] else { return }
            launch(id, args, request["cwd"] as? String ?? "")
        default: break
        }
    }

    private func event(_ item: [String:Any]) {
        send(["type":"events","data":[item]])
    }

    private func stopDiscovery() {
        if let process = discovery, process.isRunning { process.terminate() }
        discovery = nil
    }

    private func launch(_ id: Int, _ args: [String], _ cwd: String) {
        let op = args.prefix(2).joined(separator:" ")
        let watch = args == ["discover","--json","--watch"]
        let readOnly = watch || args.first == "preview" || ["versions","--help","list mods"].contains(op) || op == "search mod"
        func fail(_ message: String) { event(["id":id,"code":-1,"error":message]) }
        let commands = ["versions","run","install","configure-path","unset-path","--help"]
        let modCommands = ["create mod","build mod","install mod","clone mod","test mod",
                           "search mod","download mod","list mods","uninstall mod"]
        guard let first = args.first, args.count <= 16, watch || first == "preview" || commands.contains(first) || modCommands.contains(op),
              args.allSatisfy({ !$0.isEmpty && $0.count <= 2048 && $0.rangeOfCharacter(from:.controlCharacters) == nil }),
              first != "clone" || (args.count == 3 && !args[2].hasPrefix("-") && !args[2].contains("::"))
        else { return fail("Argumentos no válidos.") }
        guard !jobs.contains(id), readOnly || !writing else { return fail("Hay otra tarea activa.") }
        guard cwd.isEmpty || (projects.contains(cwd) && ["test mod","build mod","install mod"].contains(op)
              && fm.fileExists(atPath:cwd+"/mod.yml")) else { return fail("Proyecto no válido.") }

        let process = Process()
        process.executableURL = cli
        process.arguments = args
        process.currentDirectoryURL = cwd.isEmpty ? home : URL(fileURLWithPath:cwd)
        var env = ProcessInfo.processInfo.environment
        let tools = [home.path+"/.local/bin","/opt/homebrew/bin","/usr/local/bin",
                     "/Applications/Visual Studio Code.app/Contents/Resources/app/bin"]
        let java = env["JAVA_HOME"].map { [$0+"/bin"] } ?? []
        env["PATH"] = (java + tools + [env["PATH"] ?? "/usr/bin:/bin"]).joined(separator:":")
        process.environment = env
        let output = Pipe(), errors = Pipe()
        process.standardOutput = output
        process.standardError = errors
        process.standardInput = FileHandle.nullDevice
        if watch { stopDiscovery() }
        do { try process.run() } catch { return fail(error.localizedDescription) }
        if watch { discovery = process } else { jobs.insert(id) }
        if !readOnly { writing = true }
        let group = DispatchGroup()
        for (pipe,isError) in [(output,false),(errors,true)] {
            DispatchQueue.global().async(group:group) {
                var pending = Data()
                func emit(_ bytes: Data) {
                    let line = String(decoding:bytes,as:UTF8.self)
                    DispatchQueue.main.async { self.event(["id":id,"line":line,"stderr":isError]) }
                }
                while true {
                    let bytes = pipe.fileHandleForReading.availableData
                    if bytes.isEmpty { break }
                    pending.append(bytes)
                    while let end = pending.firstIndex(of:10) {
                        emit(pending.prefix(upTo:end))
                        pending.removeSubrange(...end)
                    }
                    if pending.count > 524288 { emit(pending); pending.removeAll() }
                }
                if !pending.isEmpty { emit(pending) }
            }
        }
        DispatchQueue.global().async(group:group) { process.waitUntilExit() }
        group.notify(queue:.main) {
            if self.discovery === process { self.discovery = nil }
            self.jobs.remove(id)
            if !readOnly { self.writing = false }
            self.event(["id":id,"code":process.terminationStatus])
        }
    }

    // Enabled only in the build's temporary test session. Drive the real JS -> CLI -> JS round trip.
    private func verifyBridge() {
        web.callAsyncJavaScript("""
            if (!initialized || !state.available || !document.querySelector(".play")) throw Error("UI not ready");
            run("--help");
            for(let i=0; i<120 && jobs.size; ++i) await new Promise(r=>setTimeout(r,100));
            if (jobs.size || lastError || !history.some(x=>x.includes("clear-launcher versions"))) throw Error("CLI missing");
            return true;
            """, arguments:[:], in:nil, in:.page) { result in
            if case .failure(let error) = result { NSLog("Smoke test: %@",String(describing:error)); exit(1) }
            print("WebKit + bundled CLI verified")
            exit(0)
        }
    }
}

let app = NSApplication.shared
let delegate = Launcher()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
