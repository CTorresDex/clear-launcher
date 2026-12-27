# Clear Launcher para Windows

## Descarga

En [Releases](https://github.com/CTorresDex/clear-launcher/releases/latest) elige **ClearLauncher-Windows-x64.exe** y ábrelo directamente. El programa extrae sus archivos en `%LOCALAPPDATA%\ClearLauncherUI\releases` y abre la ventana. La interfaz ejecuta la CLI incluida cuando eliges una acción.

También puedes extraer el ZIP completo y abrir **Clear Launcher.exe** o usar **clear-launcher.exe** en la terminal. Ambas descargas usan la carpeta habitual `%APPDATA%\clear-launcher`. Conserva esa carpeta al actualizar.

Se requiere Windows x64, .NET Framework 4.8 y WebView2 Runtime. Para jugar necesitas Java en el PATH, por ejemplo Java 25 para Minecraft 26.4.1. Git y Gradle o el wrapper del proyecto se usan en el taller.

## Compilar desde el repositorio

Con Rust estable, las herramientas de C++ para MSVC y el SDK de Windows, ejecuta `.\ui\package.ps1` desde la raíz en PowerShell. Compila la CLI con la función `bundled`, que usa los valores predeterminados e incluye las plantillas de mods sin leer tu settings.yml. El EXE, el ZIP y SHA256SUMS.txt quedan en `ui\.release`. No se cambia tu compilación habitual.

Para trabajar con una CLI personalizada conserva el flujo original de Cargo y crea settings.yml en la raíz. Con los valores predeterminados basta con `cli_name: clear-launcher`. Ejecuta `cargo build --locked --release --manifest-path build/Cargo.toml` y después sigue estos pasos desde la carpeta ui.

Abre **Iniciar.cmd** o ejecuta **bin\Clear Launcher.exe**. El ejecutable debe permanecer en esa carpeta junto a las bibliotecas de WebView2. El primer inicio desde el código fuente compila únicamente la interfaz.

## Requisitos

- Windows x64 con .NET Framework 4.8 y Microsoft Edge WebView2 Runtime.
- El ejecutable original en `..\build\target\release\clear-launcher.exe`.
- Java en el PATH para jugar. El desarrollo de mods utiliza las herramientas que requiere la CLI, entre ellas Git y Gradle o el wrapper del proyecto.

Para recompilar desde PowerShell en esta carpeta ejecuta `.\build.ps1`. Se descarga el SDK de WebView2 desde NuGet y se verifica su SHA-256. Si la política de scripts bloquea la compilación, puedes usar el ejecutable ya compilado. No se requiere Node para abrir la aplicación. Las pruebas de argumentos se ejecutan con `node --test commands.test.cjs`.

## Controles

| Sección | Funciones |
| --- | --- |
| Inicio | Nombre de jugador sin cuenta, instalación activa, jugar y abrir carpetas |
| Versiones | Catálogo de Fabric, filtro, instalación por versión exacta, serie o latest, alias e inicio manual |
| Mods | Buscar en Modrinth con versiones opcionales, descargar por nombre o versión, listar y quitar mods |
| Taller | Crear y clonar, compilar con incremento menor o mayor, instalar por alias y probar en una copia local. Selecciona mod.yml para usar la carpeta de trabajo del proyecto |
| Red LAN | Anunciar la partida, encontrar anfitriones automáticamente, revisar los cambios de mods, unirse o escribir una dirección manual |
| Ajustes y registro | Configurar o retirar el enlace del PATH, consultar la ayuda, revisar la salida de la CLI |

Para administrar mods la CLI acepta un solo destino. Usa la versión para el perfil default o un alias único para las demás instalaciones. Si hay nombres ambiguos, revisa el destino antes de hacer cambios. La sincronización LAN ejecuta archivos del anfitrión y puede quitar mods locales. Úsala solo con equipos de confianza.

## Implementación

`Window.cs` presenta la ventana, gestiona el selector de archivos, consulta las carpetas y ejecuta la CLI directamente sin intérprete de comandos. `web/commands.js` construye las listas de argumentos. La vista usa recursos locales y el perfil de WebView2 en `%LOCALAPPDATA%\ClearLauncherUI`. Recuerda jugador, selección y catálogo en ese perfil. El registro se mantiene en memoria. Las operaciones de escritura se serializan mientras esté abierto el juego o haya una tarea activa.

La interfaz lee los campos sencillos de los archivos YAML del launcher y reconoce las instalaciones por el perfil JSON y el JAR. No valida la integridad total de una instalación. Si personalizas la ruta de Windows, conserva en settings.yml el mismo valor usado para compilar la CLI. La interfaz respeta la lógica, los mensajes y los límites del ejecutable original, incluidos los tiempos de espera de red y los permisos de enlaces de Windows.

Los iconos lineales son de Lucide. Su licencia se incluye en web/assets. El paisaje y los gráficos de la marca son originales de esta interfaz.
