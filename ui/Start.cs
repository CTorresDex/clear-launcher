// Windows single-file entry point. The embedded ZIP is also published separately.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

static class Start {
    static string Digest(Stream stream) {
        using (var sha = SHA256.Create()) {
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }
    }

    // A concurrent launch must only see a complete installation.
    static void Extract(ZipArchive archive, string parent, string destination) {
        Directory.CreateDirectory(parent);
        string temp = Path.Combine(parent, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temp);
        try {
            archive.ExtractToDirectory(temp);
            try { Directory.Move(temp, destination); }
            catch (IOException) { if (!Directory.Exists(destination)) throw; }
        } finally {
            if (Directory.Exists(temp)) Directory.Delete(temp, true);
        }
    }

    [STAThread]
    static int Main() {
        try {
            string parent = Path.Combine(Environment.GetFolderPath(
                Environment.SpecialFolder.LocalApplicationData), "ClearLauncherUI", "releases");
            string dir;
            using (Stream data = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip")) {
                dir = Path.Combine(parent, Digest(data).Substring(0, 24));
                data.Position = 0;
                using (var zip = new ZipArchive(data, ZipArchiveMode.Read)) {
                    if (!Directory.Exists(dir)) Extract(zip, parent, dir);
                    foreach (var entry in zip.Entries) {
                        if (entry.Name.Length == 0) continue;
                        string path = Path.Combine(dir, entry.FullName);
                        using (var original = entry.Open())
                        using (var file = File.OpenRead(path)) {
                            if (entry.Length != file.Length || Digest(original) != Digest(file))
                                throw new InvalidDataException("La copia local ha cambiado. Cambia el nombre de esta carpeta y vuelve a abrir el programa.\n" + dir);
                        }
                    }
                }
            }
            Process.Start(new ProcessStartInfo(Path.Combine(dir, "Clear Launcher.exe")) {
                UseShellExecute = false, WorkingDirectory = dir
            });
            return 0;
        } catch (Exception ex) {
            MessageBox.Show(ex.Message, "Clear Launcher", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
