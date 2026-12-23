// Leitura continua do Wi-Fi. Comeca DESLIGADA: abrir o aplicativo nao mexe na placa.
using System;
using System.Collections.Generic;
using System.Diagnostics.Eventing.Reader;
using System.IO;
using System.Net.NetworkInformation;
using System.Text;
using System.Threading;

namespace MapaWifi
{
    public class Amostra
    {
        public long t;
        public string ssid;
        public string bssid;
        public int? rssi;
        public int? canal;
        public double rx, tx;
        public int? gw;        // latencia ate o roteador (ms); null = perdido
        public int? net;       // latencia ate a internet (ms); null = perdido
        public bool varrendo;  // varredura em andamento: latencia nao representativa
    }

    public class Evento
    {
        public long t;
        public string tipo;    // troca | queda | volta
        public string de;
        public string para;
        public int? rssi;
    }

    public class EventoWindows
    {
        public long t;
        public string tipo;    // troca | queda | chave
        public string detalhe;
    }

    public class Gravacao
    {
        public long agora;
        public List<Amostra> amostras;
        public List<Evento> eventos;
        public List<EventoWindows> historico;
        public Varredura varredura;
        public string gateway;
    }
    public class Varredura { public long seq; public long t; public Bss[] antenas; }

    public static class Coletor
    {
        static readonly object trava = new object();
        static readonly List<Amostra> amostras = new List<Amostra>();
        static readonly List<Evento> eventos = new List<Evento>();
        static List<EventoWindows> historico = new List<EventoWindows>();
        static Bss[] antenas = new Bss[0];
        static long varreduraT = 0, varreduraSeq = 0, inicioVarredura = 0;
        static string erro = null;
        static long vistoT = 0;
        static volatile bool mapeando = false, ligada = false, iniciado = false;
        static string gateway = null;
        static Gravacao gravacao = null;
        static long inicioGravacao;
        const string Internet = "1.1.1.1";

        static long Agora() { return Ms(DateTime.UtcNow); }
        static long Ms(DateTime d) { return (long)(d.ToUniversalTime() - new DateTime(1970, 1, 1)).TotalMilliseconds; }

        // Reproduz leituras gravadas, sem tocar na placa.
        public static void Reproduzir(string arquivo)
        {
            gravacao = Dados.Js().Deserialize<Gravacao>(File.ReadAllText(arquivo, Encoding.UTF8));
            inicioGravacao = Agora();
        }

        // O Mapa Wi-Fi antigo usa a porta 8765. Duas leituras ao mesmo tempo estragam a medicao das duas.
        public static bool OutroAberto()
        {
            foreach (System.Net.IPEndPoint p in IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners()) if (p.Port == 8765) return true;
            return false;
        }

        public static void Ligar(bool sim)
        {
            if (gravacao != null) return;
            lock (trava)
            {
                if (sim == ligada) return;
                ligada = sim;
                antenas = new Bss[0]; erro = null;
                if (!sim || iniciado) return;
                iniciado = true;
            }
            foreach (ThreadStart f in new ThreadStart[] { LacoAmostra, LacoVarredura, LacoHistorico })
            {
                Thread t = new Thread(f); t.IsBackground = true; t.Start();
            }
        }

        static string AcharGateway()
        {
            foreach (NetworkInterface n in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (n.NetworkInterfaceType != NetworkInterfaceType.Wireless80211 || n.OperationalStatus != OperationalStatus.Up) continue;
                foreach (GatewayIPAddressInformation g in n.GetIPProperties().GatewayAddresses)
                    if (g.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && g.Address.ToString() != "0.0.0.0")
                        return g.Address.ToString();
            }
            return null;
        }

        static int? Pingar(string alvo)
        {
            if (alvo == null) return null;
            try
            {
                using (Ping p = new Ping())
                {
                    PingReply r = p.Send(alvo, 800);
                    if (r.Status == IPStatus.Success) return (int)r.RoundtripTime;
                }
            }
            catch { }
            return null;
        }

        static void LacoAmostra()
        {
            string anterior = null, ultimaAntena = null;
            int ciclo = 0;
            long ultimoCiclo = 0;
            while (true)
            {
                if (!ligada) { ultimoCiclo = 0; anterior = null; ultimaAntena = null; Thread.Sleep(200); continue; }
                long ini = Agora();
                // Salto no relogio = notebook suspenso: a desconexao nao e culpa da rede.
                if (ultimoCiclo > 0 && ini - ultimoCiclo > 10000)
                {
                    lock (trava) NovoEvento("suspensao", null, null, null);
                    anterior = null;
                }
                ultimoCiclo = ini;
                try
                {
                    Conexao c = Wlan.Current();
                    if (ciclo++ % 15 == 0 || gateway == null) gateway = AcharGateway();
                    Amostra a = new Amostra();
                    a.t = ini;
                    bool ok = c.bssid != null;
                    if (ok)
                    {
                        a.ssid = c.ssid; a.bssid = c.bssid; a.rssi = c.rssi; a.canal = c.canal; a.rx = c.rxMbps; a.tx = c.txMbps;
                        int? gw = null, net = null;
                        string alvo = gateway;
                        Thread tg = new Thread(delegate() { gw = Pingar(alvo); });
                        Thread tn = new Thread(delegate() { net = Pingar(Internet); });
                        tg.IsBackground = tn.IsBackground = true;
                        tg.Start(); tn.Start(); tg.Join(); tn.Join();
                        a.gw = gw; a.net = net;
                    }
                    // Medido em 15/12/2026: a varredura continua derrubando pings ate uns 9 s depois de comecar.
                    a.varrendo = Agora() - Interlocked.Read(ref inicioVarredura) < 10000;
                    lock (trava)
                    {
                        if (!ligada) continue;
                        amostras.Add(a);
                        if (amostras.Count > 1800) amostras.RemoveRange(0, amostras.Count - 1800);
                        if (ok && anterior == null && ultimaAntena != null) NovoEvento("volta", ultimaAntena, c.bssid, c.rssi);
                        else if (ok && anterior != null && anterior != c.bssid) NovoEvento("troca", anterior, c.bssid, c.rssi);
                        else if (!ok && anterior != null) NovoEvento("queda", anterior, null, null);
                        erro = null;
                    }
                    anterior = ok ? c.bssid : null;
                    if (ok) ultimaAntena = c.bssid;
                }
                catch (Exception ex) { lock (trava) erro = ex.Message; }
                int resto = (int)(1000 - (Agora() - ini));
                if (resto > 0) Thread.Sleep(resto);
            }
        }

        static void NovoEvento(string tipo, string de, string para, int? rssi)
        {
            Evento e = new Evento();
            e.t = Agora(); e.tipo = tipo; e.de = de; e.para = para; e.rssi = rssi;
            eventos.Add(e);
            if (eventos.Count > 500) eventos.RemoveAt(0);
        }

        static void LacoVarredura()
        {
            while (true)
            {
                try
                {
                    // Sem ninguem olhando, varre pouco: a propria varredura mexe com o radio.
                    bool ativo = Agora() - Interlocked.Read(ref vistoT) < 10000;
                    if (!ligada || !ativo) { Thread.Sleep(300); continue; }
                    long ini = Agora();
                    Interlocked.Exchange(ref inicioVarredura, ini);
                    Wlan.Scan();
                    Thread.Sleep(4200);
                    if (!ligada) continue;
                    Bss[] l = Wlan.List();
                    // Descarta antenas que nao foram ouvidas nesta varredura (cache do Windows).
                    List<Bss> novas = new List<Bss>();
                    long decorrido = Agora() - ini;
                    foreach (Bss b in l) if (b.idadeMs < 0 || b.idadeMs <= decorrido + 300) novas.Add(b);
                    lock (trava)
                    {
                        if (ligada && novas.Count > 0) { antenas = novas.ToArray(); varreduraT = Agora(); varreduraSeq++; }
                    }
                    // Fora de medicao, varre a cada 20 s para sobrar tempo limpo para medir perdas.
                    for (int i = 0; i < (mapeando ? 1 : 52) && !(i > 0 && mapeando) && ligada; i++) Thread.Sleep(300);
                }
                catch (Exception ex) { lock (trava) erro = ex.Message; Thread.Sleep(3000); }
            }
        }

        static void LerHistorico(List<EventoWindows> l, string log, string filtro)
        {
            try
            {
                EventLogQuery q = new EventLogQuery(log, PathType.LogName, filtro);
                using (EventLogReader r = new EventLogReader(q))
                {
                    EventRecord e;
                    while ((e = r.ReadEvent()) != null)
                        using (e)
                        {
                            EventoWindows w = new EventoWindows();
                            w.t = Ms(e.TimeCreated.Value);
                            if (e.Id == 7003) { w.tipo = "troca"; w.detalhe = "Troca de antena registrada pela placa"; }
                            else
                            {
                                w.tipo = e.Id == 8003 ? "queda" : "chave";
                                const int i = 6; // campo com o motivo, igual nos dois eventos
                                w.detalhe = e.Properties.Count > i ? Convert.ToString(e.Properties[i].Value) : "";
                            }
                            l.Add(w);
                        }
                }
            }
            catch { } // log ausente ou sem permissao: segue sem historico
        }

        static void LacoHistorico()
        {
            while (true)

            {
                List<EventoWindows> l = new List<EventoWindows>();
                string tempo = "TimeCreated[timediff(@SystemTime) <= 86400000]";
                LerHistorico(l, "Microsoft-Windows-WLAN-AutoConfig/Operational", "*[System[(EventID=8003 or EventID=11006) and " + tempo + "]]");
                LerHistorico(l, "System", "*[System[EventID=7003 and Provider[@Name='Netwtw10' or @Name='Netwtw08' or @Name='Netwtw06' or @Name='Netwtw12' or @Name='Netwtw14' or @Name='Netwtw16'] and " + tempo + "]]");
                l.Sort(delegate(EventoWindows a, EventoWindows b) { return a.t.CompareTo(b.t); });
                lock (trava) historico = l;
                Thread.Sleep(20000);
            }
        }

        static string EstadoGravado(long desde)
        {
            // Toca a gravacao desde o comeco, com 5 minutos ja preenchidos, e recomeca ao terminar.
            List<Amostra> g = gravacao.amostras;
            long ini = g[0].t, dur = g[g.Count - 1].t - ini, cheio = Math.Min(300000, dur), agora = Agora();
            long volta = Math.Max(1000, dur - cheio), n = (agora - inicioGravacao) / volta, delta = inicioGravacao + n * volta - cheio - ini;
            Dictionary<string, object> d = new Dictionary<string, object>();
            List<Amostra> l = new List<Amostra>();
            foreach (Amostra a in g) if (a.t + delta <= agora && a.t + delta > desde) l.Add(new Amostra { t = a.t + delta, ssid = a.ssid, bssid = a.bssid, rssi = a.rssi, canal = a.canal, rx = a.rx, tx = a.tx, gw = a.gw, net = a.net, varrendo = a.varrendo });
            List<Evento> ev = new List<Evento>();
            foreach (Evento e in gravacao.eventos) if (e.t + delta <= agora) ev.Add(new Evento { t = e.t + delta, tipo = e.tipo, de = e.de, para = e.para, rssi = e.rssi });
            List<EventoWindows> h = new List<EventoWindows>();
            foreach (EventoWindows e in gravacao.historico) if (e.t + delta <= agora) h.Add(new EventoWindows { t = e.t + delta, tipo = e.tipo, detalhe = e.detalhe });
            long seq = 1 + (agora - inicioGravacao) / 20000;
            d["agora"] = agora; d["leitura"] = "gravacao"; d["amostras"] = l; d["eventos"] = ev; d["historico"] = h;
            d["varredura"] = new Varredura { seq = seq, t = inicioGravacao + (seq - 1) * 20000, antenas = gravacao.varredura.antenas };
            d["gateway"] = gravacao.gateway; d["erro"] = null;
            return Dados.Js().Serialize(d);
        }

        public static string Estado(long desde, bool medindo)
        {
            if (gravacao != null) return EstadoGravado(desde);
            Interlocked.Exchange(ref vistoT, Agora());
            mapeando = medindo;
            Dictionary<string, object> d = new Dictionary<string, object>();
            lock (trava)
            {
                d["agora"] = Agora();
                d["leitura"] = ligada ? "ligada" : "desligada";
                d["amostras"] = amostras.FindAll(delegate(Amostra a) { return a.t > desde; });
                d["varredura"] = new Varredura { seq = varreduraSeq, t = varreduraT, antenas = antenas };
                d["eventos"] = eventos;
                d["historico"] = historico;
                d["gateway"] = gateway;
                d["erro"] = erro;
                return Dados.Js().Serialize(d);
            }
        }
    }
}
