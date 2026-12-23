// Janela do aplicativo.
using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Mapa Wi-Fi")]
[assembly: AssemblyProduct("Mapa Wi-Fi")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace MapaWifi
{
    static class Programa
    {
        public const string Trava = "MapaWifi.Aplicativo";
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);

        static string Opcao(string[] a, string nome) { int i = Array.IndexOf(a, nome); return i >= 0 && i + 1 < a.Length ? a[i + 1] : null; }

        /* Opcoes para desenvolvimento:
             --dados PASTA       usa outra pasta de dados
             --gravacao ARQUIVO  toca leituras gravadas em vez de ler a placa */
        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string propria = Opcao(args, "--dados"), gravacao = Opcao(args, "--gravacao");
            string pasta = Path.GetFullPath(propria ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MapaWifi"));
            try
            {
                // Uma janela por pasta de dados: duas gravariam uma por cima da outra.
                bool nova;
                string chave = propria == null ? Trava : Trava + "." + pasta.ToLowerInvariant().Replace('\\', '/');
                using (Mutex m = new Mutex(true, chave, out nova))
                using (EventWaitHandle chamar = new EventWaitHandle(false, EventResetMode.AutoReset, chave + ".mostrar"))
                {
                    if (!nova) { chamar.Set(); return 0; }
                    Rotas rotas = new Rotas(new Dados(Path.Combine(pasta, "dados")));
                    if (gravacao != null) Coletor.Reproduzir(gravacao);
                    Janela j = new Janela(rotas, Path.Combine(pasta, "navegador"));
                    Thread t = new Thread(delegate()
                    {
                        while (chamar.WaitOne())
                            try { j.BeginInvoke((Action)delegate { if (j.WindowState == FormWindowState.Minimized) j.WindowState = FormWindowState.Normal; SetForegroundWindow(j.Handle); }); }
                            catch (InvalidOperationException) { }
                    });
                    t.IsBackground = true; t.Start();
                    Application.Run(j);
                    return 0;
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Não foi possível abrir o Mapa Wi-Fi.\n\n" + ex.Message, "Mapa Wi-Fi", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }
    }

    class Janela : Form
    {
        const string Origem = "https://mapawifi.example/";
        readonly Rotas rotas;
        readonly string pastaNavegador;
        readonly WebView2 tela = new WebView2();
        readonly System.Windows.Forms.Timer espera = new System.Windows.Forms.Timer();
        bool carregada = false, podeFechar = false;

        public Janela(Rotas r, string pasta)
        {
            rotas = r; pastaNavegador = pasta;
            Text = "Mapa Wi-Fi";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode = AutoScaleMode.Dpi;
            StartPosition = FormStartPosition.CenterScreen;
            Rectangle a = Screen.PrimaryScreen.WorkingArea;
            Size = new Size(Math.Min(1360 * DeviceDpi / 96, a.Width), Math.Min(900 * DeviceDpi / 96, a.Height));
            MinimumSize = new Size(420, 400);
            tela.Dock = DockStyle.Fill;
            Controls.Add(tela);
            espera.Interval = 4000;
            espera.Tick += delegate { espera.Stop(); PerguntarFechar(); };
            Load += delegate { Iniciar(); };
        }

        async void Iniciar()
        {
            try
            {
                CoreWebView2Environment amb = await CoreWebView2Environment.CreateAsync(null, pastaNavegador, null);
                await tela.EnsureCoreWebView2Async(amb);
                CoreWebView2 n = tela.CoreWebView2;
                CoreWebView2Settings s = n.Settings;
                s.AreDevToolsEnabled = false; s.AreDefaultContextMenusEnabled = false; s.IsStatusBarEnabled = false;
                s.AreBrowserAcceleratorKeysEnabled = false; // F5 interromperia uma medicao
                s.IsGeneralAutofillEnabled = false; s.IsPasswordAutosaveEnabled = false;
                n.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                n.WebResourceRequested += Atender;
                n.NavigationStarting += delegate(object o, CoreWebView2NavigationStartingEventArgs e) { if (!e.Uri.StartsWith(Origem)) e.Cancel = true; };
                n.NewWindowRequested += delegate(object o, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
                n.PermissionRequested += delegate(object o, CoreWebView2PermissionRequestedEventArgs e) { e.State = CoreWebView2PermissionState.Deny; };
                n.WebMessageReceived += Mensagem;
                n.ProcessFailed += delegate(object o, CoreWebView2ProcessFailedEventArgs e)
                {
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) { carregada = false; n.Reload(); }
                    else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) { podeFechar = true; MessageBox.Show(this, "A tela parou de responder. Abra o Mapa Wi-Fi de novo.", Text); Close(); }
                };
                n.Navigate(Origem);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                podeFechar = true;
                MessageBox.Show(this, "Falta um componente da Microsoft neste computador: o \"WebView2 Runtime\".\n\nEle já vem no Windows 11. No Windows 10, instale pelo site da Microsoft e abra o Mapa Wi-Fi de novo.", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                Close();
            }
            catch (Exception ex)
            {
                podeFechar = true;
                MessageBox.Show(this, "Não foi possível abrir a tela.\n\n" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        void Atender(object o, CoreWebView2WebResourceRequestedEventArgs e)
        {
            string u = e.Request.Uri;
            Resposta r;
            if (u.StartsWith(Origem))
            {
                string corpo = "";
                if (e.Request.Content != null) using (StreamReader l = new StreamReader(e.Request.Content, Encoding.UTF8)) corpo = l.ReadToEnd();
                string cab = e.Request.Headers.Contains("X-Mapa-Wifi") ? e.Request.Headers.GetHeader("X-Mapa-Wifi") : null;
                r = rotas.Tratar(e.Request.Method, new Uri(u), cab, corpo);
            }
            else if (u.StartsWith("http:") || u.StartsWith("https:")) r = Resposta.Texto(403, ""); // a tela nao fala com a internet
            else return;
            e.Response = tela.CoreWebView2.Environment.CreateWebResourceResponse(new MemoryStream(r.corpo), r.codigo, r.codigo == 200 ? "OK" : "Erro",
                "Content-Type: " + r.tipo + "\nCache-Control: no-store\nX-Content-Type-Options: nosniff\nContent-Security-Policy: " + Resposta.Seguranca);
        }

        // Ao fechar, a tela grava o que falta e so entao a janela some.
        void Mensagem(object o, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string m = e.TryGetWebMessageAsString();
            if (m == "carregada") carregada = true;
            else if (m == "gravado") { espera.Stop(); podeFechar = true; BeginInvoke((Action)Close); }
            else if (m == "falhou") { espera.Stop(); BeginInvoke((Action)PerguntarFechar); }
        }

        void PerguntarFechar()
        {
            if (podeFechar) return;
            if (MessageBox.Show(this, "As últimas mudanças não foram salvas. Fechar mesmo assim?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return;
            podeFechar = true; Close();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!podeFechar && carregada)
            {
                e.Cancel = true;
                if (!espera.Enabled) { espera.Start(); tela.CoreWebView2.PostWebMessageAsString("fechar"); }
            }
            base.OnFormClosing(e);
        }
    }
}
