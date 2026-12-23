// Responde aos pedidos da tela. Na janela do aplicativo nao existe porta de rede: a propria janela entrega os pedidos aqui.
using System;
using System.Collections.Generic;
using System.IO;
using System.Management;
using System.Reflection;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;

namespace MapaWifi
{
    public class Resposta
    {
        public int codigo = 200;
        public string tipo = "application/json; charset=utf-8";
        public byte[] corpo = new byte[0];
        public const string Seguranca = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
        public static Resposta Json(string s) { return new Resposta { corpo = Encoding.UTF8.GetBytes(s) }; }
        public static Resposta Texto(int c, string s) { return new Resposta { codigo = c, tipo = "text/plain; charset=utf-8", corpo = Encoding.UTF8.GetBytes(s) }; }
    }

    public class Rotas
    {
        readonly Dados dados;
        readonly Lazy<string> maquina = new Lazy<string>(LerMaquina);
        public Rotas(Dados d) { dados = d; System.Threading.ThreadPool.QueueUserWorkItem(delegate { string s = maquina.Value; }); }

        static string Arg(IDictionary<string, object> d, string k) { object o; return d.TryGetValue(k, out o) ? o as string : null; }

        public Resposta Tratar(string metodo, Uri url, string cabecalho, string corpo)
        {
            try
            {
                string p = url.AbsolutePath;
                System.Collections.Specialized.NameValueCollection q = System.Web.HttpUtility.ParseQueryString(url.Query);
                if (metodo == "POST")
                {
                    // O cabecalho proprio impede que outro site grave aqui.
                    if (cabecalho != "1") return Resposta.Texto(403, "");
                    if (p == "/api/projeto") { dados.GravarAndar(q["andar"], corpo); return Resposta.Json("{\"ok\":true}"); }
                    IDictionary<string, object> d = Dados.Js().DeserializeObject(corpo) as IDictionary<string, object>;
                    if (d == null) return Resposta.Texto(400, "Pedido inválido.");
                    if (p == "/api/leitura") return Leitura(d);
                    if (p == "/api/locais") return Locais(d);
                    return Resposta.Texto(404, "");
                }
                if (metodo != "GET") return Resposta.Texto(405, "");
                if (p == "/api/estado") { long desde; long.TryParse(q["desde"], out desde); return Resposta.Json(Coletor.Estado(desde, q["mapeando"] == "1")); }
                if (p == "/api/maquina") return Resposta.Json(maquina.Value);
                if (p == "/api/locais") return Resposta.Json(dados.Listar());
                if (p == "/api/projeto") return Resposta.Json(dados.LerAndar(q["andar"]));
                return Arquivo(p == "/" ? "index.html" : p.Substring(1));
            }
            catch (ErroUsuario ex) { return Resposta.Texto(400, ex.Message); }
            catch (Exception ex) { return Resposta.Texto(500, ex.Message); }
        }

        Resposta Leitura(IDictionary<string, object> d)
        {
            bool ligar = d.ContainsKey("ligar") && true.Equals(d["ligar"]), confirmado = d.ContainsKey("confirmado") && true.Equals(d["confirmado"]);
            if (ligar && !confirmado && Coletor.OutroAberto()) return Resposta.Json("{\"confirmar\":true}");
            Coletor.Ligar(ligar);
            return Resposta.Json("{\"ok\":true}");
        }

        Resposta Locais(IDictionary<string, object> d)
        {
            string local = Arg(d, "local"), andar = Arg(d, "andar"), nome = Arg(d, "nome");
            switch (Arg(d, "acao"))
            {
                case "criar": return Resposta.Json(dados.Criar(local, Arg(d, "nomeLocal"), nome, Arg(d, "projeto")));
                case "abrir": return Resposta.Json(dados.Abrir(andar));
                case "renomearLocal": return Resposta.Json(dados.RenomearLocal(local, nome));
                case "renomearAndar": return Resposta.Json(dados.RenomearAndar(andar, nome));
                case "excluir": return Resposta.Json(dados.Excluir(local, andar));
            }
            return Resposta.Texto(400, "Pedido inválido.");
        }

        static Resposta Arquivo(string nome)
        {
            string tipo = nome.EndsWith(".html") ? "text/html" : nome.EndsWith(".css") ? "text/css" : nome.EndsWith(".js") ? "text/javascript" : null;
            using (Stream s = tipo == null ? null : Assembly.GetExecutingAssembly().GetManifestResourceStream("web." + nome))
            {
                if (s == null) return Resposta.Texto(404, "");
                MemoryStream m = new MemoryStream();
                s.CopyTo(m);
                return new Resposta { tipo = tipo + "; charset=utf-8", corpo = m.ToArray() };
            }
        }

        static IEnumerable<ManagementBaseObject> Wmi(string escopo, string consulta)
        {
            List<ManagementBaseObject> l = new List<ManagementBaseObject>();
            try { using (ManagementObjectSearcher s = new ManagementObjectSearcher(escopo, consulta)) foreach (ManagementBaseObject o in s.Get()) l.Add(o); }
            catch (Exception) { } // sem a informacao, o aplicativo continua
            return l;
        }

        // Identifica o notebook e a placa: essencial para comparar marcas.
        static string LerMaquina()
        {
            Dictionary<string, object> m = new Dictionary<string, object> { { "fabricante", "" }, { "modelo", "" }, { "placa", "" }, { "driver", "" }, { "driverData", null } };
            foreach (ManagementBaseObject o in Wmi(@"root\cimv2", "SELECT Manufacturer, Model FROM Win32_ComputerSystem")) { m["fabricante"] = Convert.ToString(o["Manufacturer"]); m["modelo"] = Convert.ToString(o["Model"]); }
            int melhor = -1;
            foreach (ManagementBaseObject o in Wmi(@"root\StandardCimv2", "SELECT Name, InterfaceDescription, DriverVersionString, DriverDate, NdisPhysicalMedium, State FROM MSFT_NetAdapter WHERE HardwareInterface = TRUE"))
            {
                bool wifi = Convert.ToInt32(o["NdisPhysicalMedium"] ?? 0) == 9 || Regex.IsMatch(Convert.ToString(o["Name"]), "Wi-?Fi", RegexOptions.IgnoreCase);
                int nota = Convert.ToInt32(o["State"] ?? 0) == 2 ? 1 : 0;
                if (!wifi || nota <= melhor) continue;
                melhor = nota;
                m["placa"] = Convert.ToString(o["InterfaceDescription"]); m["driver"] = Convert.ToString(o["DriverVersionString"]);
                string data = Convert.ToString(o["DriverDate"]);
                m["driverData"] = Regex.IsMatch(data, @"^\d{4}-\d\d-\d\d") ? data.Substring(0, 10) : null;
            }
            List<string> s = new List<string>();
            try
            {
                foreach (ServiceController c in ServiceController.GetServices())
                    if (Regex.IsMatch(c.DisplayName, "SmartByte|Killer|Rivet|Dell Optimizer|ExpressConnect", RegexOptions.IgnoreCase)) s.Add(c.DisplayName + " (" + c.Status + ")");
            }
            catch (Exception) { }
            m["suspeitos"] = s;
            return Dados.Js().Serialize(m);
        }
    }
}
