// Instala e desinstala sem administrador, so para quem esta usando o Windows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Instalador do Mapa Wi-Fi")]
[assembly: AssemblyProduct("Mapa Wi-Fi")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace MapaWifi
{
    static class Instalador
    {
        const string Nome = "Mapa Wi-Fi", Versao = "1.0.0", Chave = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\MapaWifi", Remover = "Desinstalar.exe";
        static readonly string[] Arquivos = { "MapaWifi.exe", "MapaWifi.exe.config", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll", "LICENCAS.txt", "pdfjs-LICENCA.txt" };
        static bool teste; // /teste: so copia os arquivos, sem atalhos nem registro

        static string Especial(Environment.SpecialFolder p, string n) { return Path.Combine(Environment.GetFolderPath(p), n); }
        static string PastaPadrao { get { return Especial(Environment.SpecialFolder.LocalApplicationData, @"Programs\MapaWifi"); } }
        static string PastaDados { get { return Especial(Environment.SpecialFolder.LocalApplicationData, "MapaWifi"); } }
        static string AtalhoMenu { get { return Especial(Environment.SpecialFolder.Programs, Nome + ".lnk"); } }
        static string AtalhoMesa { get { return Especial(Environment.SpecialFolder.DesktopDirectory, Nome + ".lnk"); } }

        /* Opcoes: /silencioso  /semmesa  /desinstalar  /apagardados  /pasta CAMINHO  /teste */
        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            List<string> a = new List<string>(args);
            teste = a.Contains("/teste");
            bool quieto = a.Contains("/silencioso"), desinstalar = a.Contains("/desinstalar");
            int i = a.IndexOf("/pasta");
            string pasta = i >= 0 && i + 1 < a.Count ? Path.GetFullPath(a[i + 1]) : null;
            string aqui = Path.GetDirectoryName(Application.ExecutablePath);
            if (pasta == null && desinstalar && File.Exists(Path.Combine(aqui, Arquivos[0]))) pasta = aqui;
            pasta = pasta ?? PastaPadrao;
            try
            {
                if (desinstalar && string.Equals(aqui, pasta, StringComparison.OrdinalIgnoreCase))
                {
                    // Um programa nao apaga a si mesmo: continua a partir de uma copia temporaria.
                    string copia = Path.Combine(Path.GetTempPath(), "MapaWifi-" + Remover);
                    File.Copy(Application.ExecutablePath, copia, true);
                    using (Process p = Process.Start(copia, "/desinstalar /pasta \"" + pasta + "\"" + (quieto ? " /silencioso" : "") + (teste ? " /teste" : "") + (a.Contains("/apagardados") ? " /apagardados" : ""))) { }
                    return 0;
                }
                if (quieto)
                {
                    if (Aberto()) return 2;
                    if (desinstalar) Desinstalar(pasta, a.Contains("/apagardados")); else Instalar(pasta, !a.Contains("/semmesa"));
                    return 0;
                }
                Application.Run(new JanelaInstalador(pasta, desinstalar));
                return 0;
            }
            catch (Exception ex)
            {
                if (!quieto) MessageBox.Show(ex.Message, Nome, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        internal static bool Aberto()
        {
            Mutex m;
            if (teste || !Mutex.TryOpenExisting("MapaWifi.Aplicativo", out m)) return false;
            m.Dispose();
            return true;
        }

        internal static void Instalar(string pasta, bool mesa)
        {
            Directory.CreateDirectory(pasta);
            Assembly eu = Assembly.GetExecutingAssembly();
            foreach (string n in Arquivos)
                using (Stream s = eu.GetManifestResourceStream("pacote." + n))
                using (FileStream f = File.Create(Path.Combine(pasta, n))) s.CopyTo(f);
            string remover = Path.Combine(pasta, Remover), exe = Path.Combine(pasta, Arquivos[0]);
            if (!string.Equals(remover, Application.ExecutablePath, StringComparison.OrdinalIgnoreCase)) File.Copy(Application.ExecutablePath, remover, true);
            if (teste) return;
            Atalho(AtalhoMenu, exe, pasta);
            if (mesa) Atalho(AtalhoMesa, exe, pasta);
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(Chave))
            {
                k.SetValue("DisplayName", Nome); k.SetValue("DisplayVersion", Versao); k.SetValue("Publisher", Nome);
                k.SetValue("DisplayIcon", exe); k.SetValue("InstallLocation", pasta);
                k.SetValue("UninstallString", "\"" + remover + "\" /desinstalar");
                k.SetValue("QuietUninstallString", "\"" + remover + "\" /desinstalar /silencioso");
                k.SetValue("EstimatedSize", 4600, RegistryValueKind.DWord);
                k.SetValue("NoModify", 1, RegistryValueKind.DWord); k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        static void Atalho(string arq, string exe, string pasta)
        {
            dynamic w = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic l = w.CreateShortcut(arq);
            l.TargetPath = exe; l.WorkingDirectory = pasta; l.Description = "Mede e analisa a rede Wi-Fi"; l.Save();
        }

        static void Apagar(string arq)
        {
            for (int i = 0; ; i++)
                try { File.Delete(arq); return; } // o arquivo pode levar um instante para ser liberado
                catch (Exception ex) { if (i >= 15 || !(ex is IOException || ex is UnauthorizedAccessException)) throw; Thread.Sleep(200); }
        }

        internal static void Desinstalar(string pasta, bool apagarDados)
        {
            // So apaga o que o instalador criou.
            foreach (string n in Arquivos) Apagar(Path.Combine(pasta, n));
            Apagar(Path.Combine(pasta, Remover));
            if (Directory.Exists(pasta) && Directory.GetFileSystemEntries(pasta).Length == 0) Directory.Delete(pasta);
            if (teste) return;
            Apagar(AtalhoMenu); Apagar(AtalhoMesa);
            Registry.CurrentUser.DeleteSubKeyTree(Chave, false);
            if (apagarDados && Directory.Exists(PastaDados)) Directory.Delete(PastaDados, true);
        }

        internal static void Abrir(string pasta) { using (Process p = Process.Start(new ProcessStartInfo(Path.Combine(pasta, Arquivos[0])) { WorkingDirectory = pasta })) { } }
    }

    class JanelaInstalador : Form
    {
        public JanelaInstalador(string pasta, bool desinstalar)
        {
            Font = new Font("Segoe UI", 10f);
            AutoScaleDimensions = new SizeF(96, 96); AutoScaleMode = AutoScaleMode.Dpi;
            Text = desinstalar ? "Remover o Mapa Wi-Fi" : "Instalar o Mapa Wi-Fi";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(460, 200);
            Label t = new Label { Left = 20, Top = 18, Width = 420, Height = 84 };
            t.Text = desinstalar ? "O programa será removido deste computador." : "O programa será instalado em:\n" + pasta + "\n\nNão precisa de administrador.";
            CheckBox c = new CheckBox { Left = 20, Top = 108, Width = 420, Height = 26, Checked = !desinstalar };
            c.Text = desinstalar ? "Apagar também os mapas e as medições salvas" : "Criar atalho na área de trabalho";
            Button ok = new Button { Left = 220, Top = 150, Width = 105, Height = 32, Text = desinstalar ? "Remover" : "Instalar" };
            Button fim = new Button { Left = 335, Top = 150, Width = 105, Height = 32, Text = "Cancelar" };
            fim.Click += delegate { Close(); };
            bool pronto = false;
            ok.Click += delegate
            {
                if (pronto) { Instalador.Abrir(pasta); Close(); return; }
                if (Instalador.Aberto()) { MessageBox.Show(this, "Feche o Mapa Wi-Fi e tente de novo.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
                if (desinstalar && c.Checked && MessageBox.Show(this, "Apagar todos os mapas e medições? Isso não pode ser desfeito.", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
                try
                {
                    if (desinstalar) Instalador.Desinstalar(pasta, c.Checked); else Instalador.Instalar(pasta, c.Checked);
                    t.Text = desinstalar ? "Programa removido." + (c.Checked ? "" : " Seus mapas continuam guardados.") : "Pronto. O Mapa Wi-Fi está no menu Iniciar.";
                    c.Visible = false; fim.Text = "Fechar"; pronto = true;
                    if (desinstalar) ok.Visible = false; else ok.Text = "Abrir agora";
                }
                catch (Exception ex) { MessageBox.Show(this, "Não foi possível concluir.\n\n" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); }
            };
            Controls.AddRange(new Control[] { t, c, ok, fim });
            AcceptButton = ok; CancelButton = fim;
        }
    }
}
