using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

internal static class ArchiveLauncher
{
    private const string Executable = "HOTAS Uplink.exe";

    [STAThread]
    private static int Main()
    {
        try
        {
            string[] manifest;
            using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("bundle")))
                manifest = reader.ReadToEnd().TrimEnd().Split('\n');
            string version = manifest[0], digest = manifest[1], folder = manifest[2];
            int parts = int.Parse(manifest[3]);
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string cache = Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA") ??
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DeltaWerks", "HOTAS Uplink", "portable");
            string app = Path.Combine(cache, version + "-" + digest.Substring(0, 16));
            if (!File.Exists(Path.Combine(app, Executable)))
                Unpack(root, cache, app, folder, digest, parts);

            // Preserve the original Windows quoting when forwarding compatibility or game options.
            string command = Environment.CommandLine.TrimStart();
            int end = command[0] == '"' ? command.IndexOf('"', 1) + 1 : command.IndexOf(' ');
            string args = end < 0 ? "" : command.Substring(end).TrimStart();
            Process.Start(new ProcessStartInfo(Path.Combine(app, Executable), args) {
                WorkingDirectory = app, UseShellExecute = false
            });
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show("Extract the entire ZIP into one folder, then open HOTAS Uplink.exe.\n\n" + e.Message,
                "HOTAS Uplink", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void Unpack(string root, string cache, string app, string folder, string digest, int parts)
    {
        Directory.CreateDirectory(cache);
        string stage = Path.Combine(cache, "unpack-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        try
        {
            string zip = Path.Combine(stage, "windows.zip");
            using (var output = File.Create(zip))
            {
                for (int i = 1; i <= parts; i++)
                {
                    string part = Path.Combine(root, "windows", "app." + i.ToString("D3"));
                    using (var input = File.OpenRead(part)) input.CopyTo(output);
                }
                output.Position = 0;
                using (var sha = SHA256.Create())
                {
                    string actual = BitConverter.ToString(sha.ComputeHash(output)).Replace("-", "");
                    if (!actual.Equals(digest, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("The bundled Windows app is incomplete or damaged.");
                }
            }
            ZipFile.ExtractToDirectory(zip, stage);
            string extracted = Path.Combine(stage, folder);
            if (!File.Exists(Path.Combine(extracted, Executable)))
                throw new InvalidDataException("The bundled Windows app is missing its executable.");
            try { Directory.Move(extracted, app); }
            catch (IOException) { if (!File.Exists(Path.Combine(app, Executable))) throw; }
        }
        finally
        {
            try { Directory.Delete(stage, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }
}
