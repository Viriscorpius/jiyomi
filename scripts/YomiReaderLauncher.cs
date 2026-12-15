using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class YomiReaderLauncher
{
    [STAThread]
    private static int Main(string[] args)
    {
        const string appPath = @"C:\Users\kevin\OneDrive\Documents\ChatGPT\Yomi Reader\Yomi Reader.html";
        if (args.Length == 1 && args[0] == "--check")
            return File.Exists(appPath) ? 0 : 1;

        try
        {
            if (!File.Exists(appPath))
                throw new FileNotFoundException("Yomi Reader.html could not be found.", appPath);

            Process.Start(new ProcessStartInfo(appPath) { UseShellExecute = true });
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Jiyomi", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
