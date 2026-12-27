# Clear Launcher

A desktop and command-line Fabric launcher that runs Minecraft offline, shares modded installs over the LAN, and builds mods, compiled into Rust by a coding agent from a Markdown recipe.

## macOS 13+ (Apple Silicon and Intel)

[Download the universal installer](https://github.com/CTorresDex/clear-launcher/releases/latest/download/ClearLauncher-macOS-universal.pkg) or [get the application ZIP](https://github.com/CTorresDex/clear-launcher/releases/latest/download/ClearLauncher-macOS-universal.zip). The app includes the Spanish desktop interface and the Rust CLI. Both use `~/Library/Application Support/clear-launcher`.

The application has an ad hoc signature. The installer is unsigned and the release is not notarized by Apple. Gatekeeper may block it. You need a compatible Java runtime to play. See [Mac installation and build instructions](ui/macos/README.md).

## Windows x64

[Download Clear Launcher](https://github.com/CTorresDex/clear-launcher/releases/latest/download/ClearLauncher-Windows-x64.exe) and double-click the EXE. It opens the Spanish desktop interface and runs the included Rust CLI on demand. No checkout, Node.js or Rust installation is required.

The [ZIP](https://github.com/CTorresDex/clear-launcher/releases/latest/download/ClearLauncher-Windows-x64.zip) contains the same files. Extract the whole folder. Open **Clear Launcher.exe** for the desktop app or use **clear-launcher.exe** from a terminal.

Both variants use the default data folder `%APPDATA%\clear-launcher`. The single-file download unpacks its program files under `%LOCALAPPDATA%\ClearLauncherUI\releases`. Windows needs .NET Framework 4.8 and Edge WebView2 Runtime. Minecraft 26.x requires Java 25. Minecraft and mods are downloaded separately.

See [desktop controls and build instructions](ui/README.md). The existing CLI commands and custom builds still work.

## Java selection

Clear Launcher reads the Java major version from the Minecraft profile. It checks `JAVA_HOME`, the executables on `PATH` and common JDK installation folders. It prefers a matching version and falls back to the nearest newer version if needed. It prints the selected Java version and path in **Registro de actividad**. Older profiles can keep using Java 8 if installed. These choices apply only to the game process.

## Finding a game on your LAN

1. On the host, open **Red LAN → Compartir**, enable **Visible en esta red**, and choose **Compartir y jugar**. Open the world in Minecraft and select **Abrir en LAN**.
2. On another computer on the same private network, open **Red LAN → Conectarse**. Choose **Unirme** and review the host and local mod changes before confirming. The app suggests a separate profile. Changing the alias to an existing one can replace that installation's client, profile and mods.
3. If the world is still closed or Quick Play is unavailable, **Sincronizar y jugar** starts the synchronized client. Join via Minecraft's multiplayer screen once the world opens.

Discovery uses mDNS on UDP 5353. The file server defaults to TCP 7878. Minecraft picks its own game port. If multicast is blocked, use **Dirección manual** with the host's file server address. Only use trusted hosts and networks. Shared files can run code on your machine. Neither discovery nor the HTTP service authenticates peers.

```sh
clear-launcher run latest --open --announce "Amigos" --username Player1
clear-launcher discover --json --watch
clear-launcher preview 192.168.1.20:7878 --name lan-amigos
```

For a reviewed connection pass the returned `review` field as `--review TOKEN` to `run --connect`. If the session, manifest or local mod list changes, preview again. Plain `--open` keeps the original address-only behavior.

```mermaid
flowchart LR
    R[Recipe in Markdown] -->|agent compiles| C[Rust CLI]
    C -->|install| V[Fabric version + mods]
    V -->|run --open| H[HTTP share on LAN]
    H -->|run --connect| F[Friend's synced copy]
```

To play modded Minecraft together on a LAN, everyone needs the same Minecraft version, Fabric loader and mod jars, byte for byte. In practice someone sends jars over chat and everyone copies them into the right folder by hand. Multi-instance launchers like MultiMC handle separate installs well, but a modpack still moves between machines as an export each person imports, and every mod change means doing it again.

Writing a mod is a separate toolchain: a Gradle and Fabric Loom project whose versions must match the game, then a jar you copy into the install yourself.

Clear Launcher puts both in one CLI and describes every install with a manifest that another machine can reproduce exactly.

## Example

Commands as used in the basic tests and the recipe:

```sh
clear-launcher install latest --alias test
clear-launcher create mod test-mod
clear-launcher run latest --alias test --username testuser --open
```

On another machine:

```sh
clear-launcher run --connect 192.168.1.20 --name shared --username friend
```

## How it works

Installs download the client, libraries and assets from Mojang and Fabric metadata and merge both profiles into one. Each install lives under a version and an alias, so one version can hold several mod setups. Before launch, the launcher writes a manifest with the Minecraft version, Fabric version and an MD5 hash per mod. It then starts `java` with an offline identity, using a client patched so LAN worlds skip online authentication.

With `--open`, a small HTTP server serves the manifest, client jar, profile and mods. With `--connect`, the other machine deletes mods the manifest doesn't list, downloads those whose hash differs, and won't launch until both manifests match.

The Rust code isn't meant to be written by hand. You edit `clear-launcher.recipe.md`, and the `compile` agent skill turns the change into code and commits both together.

## What it doesn't do

It has no Microsoft sign-in, so it can't join online-mode servers. It supports Fabric only and doesn't install Java. The sharing server has no authentication or TLS and listens on `0.0.0.0:7878` by default, so use it only on trusted networks. Custom launcher paths and the CLI name are fixed at build time from a `settings.yml` that must exist for a standard source build before `cargo build`.
