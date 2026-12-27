# Clear Launcher para macOS

La aplicación universal contiene la interfaz de escritorio y la CLI de Rust para Apple Silicon e Intel. Usa macOS 13 o posterior.

## Instalación

1. Descarga **ClearLauncher-macOS-universal.pkg** de [Releases](https://github.com/CTorresDex/clear-launcher/releases/latest).
2. Abre el paquete y sigue los pasos del instalador de macOS.
3. Abre **Clear Launcher** desde Aplicaciones. Para jugar, instala una versión de Java compatible con el juego y la arquitectura del Mac. Minecraft 26.4.1 necesita Java 25.

Como alternativa puedes descomprimir **ClearLauncher-macOS-universal.zip** y copiar la app completa a Aplicaciones. La firma local de la app no acredita la identidad del desarrollador. El instalador no tiene firma Developer ID ni notarización de Apple. Gatekeeper puede bloquear la instalación o la apertura.

Los datos se guardan en `~/Library/Application Support/clear-launcher`. La app usa el mismo perfil que la CLI predeterminada de macOS y conserva esa carpeta durante las actualizaciones. Para el taller necesitas Git y las herramientas del proyecto de Gradle. La interfaz y los controles de la CLI se describen en [la guía de la interfaz](../README.md#controles).

Si prefieres la terminal, puedes ejecutar el binario incluido.

```sh
"/Applications/Clear Launcher.app/Contents/MacOS/clear-launcher" --help
```

## Compilación

Desde la raíz del repositorio, en un Mac con Xcode, Rust estable y Cargo, ejecuta lo siguiente.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
bash ui/macos/package.sh
```

El resultado queda en `ui/.release/macos`. El script combina las dos arquitecturas de la interfaz Swift y de la CLI con lipo, aplica firmas ad hoc y genera el paquete, un ZIP y sumas SHA-256. La opción `bundled` incluye las plantillas del taller sin usar la configuración privada del equipo de compilación.

El flujo manual **Package macOS** de GitHub Actions compila los archivos y comprueba la instalación en entornos desechables con ambos procesadores. La variable `CLEAR_LAUNCHER_SMOKE=1` activa una prueba de WebKit que invoca la ayuda de la CLI desde la interfaz y cierra la app.
