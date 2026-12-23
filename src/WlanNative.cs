// Acesso somente-leitura a API nativa de Wi-Fi do Windows (wlanapi.dll).
// Compativel com o compilador C# 5 do Windows PowerShell 5.1.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace MapaWifi
{
    public class Bss
    {
        public string bssid;
        public string ssid;
        public int rssi;
        public int freq;            // MHz
        public int canal;
        public string banda;
        public int largura;         // MHz
        public string padrao;
        public int? txPower;        // dBm anunciado no beacon (TPC Report), se houver
        public int? limitePotencia; // dBm maximo permitido anunciado (Country/TPE), se houver
        public int? estacoes;
        public int? utilizacao;     // %
        public double taxaMinima;   // menor taxa basica (Mbps)
        public bool k, v, r;        // 802.11k / v / r
        public string nomeAp;
        public long idadeMs;        // ha quanto tempo o beacon foi ouvido
    }

    public class Conexao
    {
        public string interfaceNome;
        public string estado;
        public string ssid;
        public string bssid;
        public int qualidade;
        public int? rssi;
        public int? canal;
        public double rxMbps;
        public double txMbps;
    }

    public static class Wlan
    {
        [DllImport("wlanapi.dll")] static extern uint WlanOpenHandle(uint v, IntPtr r, out uint n, out IntPtr h);
        [DllImport("wlanapi.dll")] static extern uint WlanCloseHandle(IntPtr h, IntPtr r);
        [DllImport("wlanapi.dll")] static extern uint WlanEnumInterfaces(IntPtr h, IntPtr r, out IntPtr list);
        [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr p);
        [DllImport("wlanapi.dll")] static extern uint WlanScan(IntPtr h, ref Guid g, IntPtr ssid, IntPtr ie, IntPtr r);
        [DllImport("wlanapi.dll")] static extern uint WlanGetNetworkBssList(IntPtr h, ref Guid g, IntPtr ssid, int bssType, bool sec, IntPtr r, out IntPtr list);
        [DllImport("wlanapi.dll")] static extern uint WlanQueryInterface(IntPtr h, ref Guid g, int op, IntPtr r, out int size, out IntPtr data, IntPtr type);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct IfInfo
        {
            public Guid guid;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string desc;
            public int state;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct Ssid
        {
            public uint len;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 32)] public byte[] data;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct BssEntry
        {
            public Ssid ssid;
            public uint phyId;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 6)] public byte[] bssid;
            public int bssType;
            public int phyType;
            public int rssi;
            public uint quality;
            [MarshalAs(UnmanagedType.U1)] public bool inReg;
            public ushort beacon;
            public ulong timestamp;
            public ulong hostTimestamp;
            public ushort cap;
            public uint freqKhz;
            public uint nRates;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 126)] public ushort[] rates;
            public uint ieOffset;
            public uint ieSize;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct ConnAttr
        {
            public int state;
            public int mode;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string profile;
            public Ssid ssid;
            public int bssType;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 6)] public byte[] bssid;
            public int phyType;
            public uint phyIndex;
            public uint quality;
            public uint rx;
            public uint tx;
            public int secEnabled, oneX, auth, cipher;
        }

        static IntPtr Open()
        {
            uint n; IntPtr h;
            uint rc = WlanOpenHandle(2, IntPtr.Zero, out n, out h);
            if (rc != 0) throw new Exception("Servico de Wi-Fi indisponivel (codigo " + rc + ").");
            return h;
        }

        static IfInfo First(IntPtr h)
        {
            IntPtr p;
            uint rc = WlanEnumInterfaces(h, IntPtr.Zero, out p);
            if (rc != 0) throw new Exception("Falha ao listar placas Wi-Fi (codigo " + rc + ").");
            try
            {
                int count = Marshal.ReadInt32(p);
                if (count == 0) throw new Exception("Nenhuma placa Wi-Fi encontrada.");
                int size = Marshal.SizeOf(typeof(IfInfo));
                IfInfo best = new IfInfo(); bool found = false;
                for (int i = 0; i < count; i++)
                {
                    IfInfo f = (IfInfo)Marshal.PtrToStructure(new IntPtr(p.ToInt64() + 8 + (long)i * size), typeof(IfInfo));
                    if (!found || f.state == 1) { best = f; found = true; }
                }
                return best;
            }
            finally { WlanFreeMemory(p); }
        }

        static string Mac(byte[] b)
        {
            return BitConverter.ToString(b).Replace("-", ":").ToLowerInvariant();
        }

        static string Txt(Ssid s)
        {
            int n = (int)Math.Min(32, s.len);
            return Encoding.UTF8.GetString(s.data, 0, n).TrimEnd('\0');
        }

        public static uint Scan()
        {
            IntPtr h = Open();
            try { IfInfo f = First(h); Guid g = f.guid; return WlanScan(h, ref g, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero); }
            finally { WlanCloseHandle(h, IntPtr.Zero); }
        }

        static T? Query<T>(IntPtr h, Guid g, int op) where T : struct
        {
            int size; IntPtr d;
            if (WlanQueryInterface(h, ref g, op, IntPtr.Zero, out size, out d, IntPtr.Zero) != 0) return null;
            try { return (T)Marshal.PtrToStructure(d, typeof(T)); }
            finally { WlanFreeMemory(d); }
        }

        public static Conexao Current()
        {
            IntPtr h = Open();
            try
            {
                IfInfo f = First(h);
                Conexao c = new Conexao();
                c.interfaceNome = f.desc;
                c.estado = f.state == 1 ? "conectado" : "desconectado";
                if (f.state != 1) return c;
                ConnAttr? a = Query<ConnAttr>(h, f.guid, 7);
                if (a.HasValue)
                {
                    c.ssid = Txt(a.Value.ssid);
                    c.bssid = Mac(a.Value.bssid);
                    c.qualidade = (int)a.Value.quality;
                    c.rxMbps = a.Value.rx / 1000.0;
                    c.txMbps = a.Value.tx / 1000.0;
                }
                c.canal = Query<int>(h, f.guid, 8);
                c.rssi = Query<int>(h, f.guid, 0x10000102);
                return c;
            }
            finally { WlanCloseHandle(h, IntPtr.Zero); }
        }

        public static Bss[] List()
        {
            IntPtr h = Open();
            try
            {
                IfInfo f = First(h);
                Guid g = f.guid; IntPtr p;
                uint rc = WlanGetNetworkBssList(h, ref g, IntPtr.Zero, 3, false, IntPtr.Zero, out p);
                if (rc == 5) throw new Exception("O Windows bloqueou a leitura do Wi-Fi. Ative em Configuracoes > Privacidade e seguranca > Localizacao.");
                if (rc != 0) throw new Exception("Falha ao ler as antenas (codigo " + rc + ").");
                try
                {
                    int count = Marshal.ReadInt32(p, 4);
                    int size = Marshal.SizeOf(typeof(BssEntry));
                    List<Bss> res = new List<Bss>();
                    long now = DateTime.UtcNow.ToFileTimeUtc();
                    for (int i = 0; i < count; i++)
                    {
                        long at = p.ToInt64() + 8 + (long)i * size;
                        BssEntry e = (BssEntry)Marshal.PtrToStructure(new IntPtr(at), typeof(BssEntry));
                        byte[] ie = new byte[e.ieSize];
                        if (e.ieSize > 0) Marshal.Copy(new IntPtr(at + e.ieOffset), ie, 0, (int)e.ieSize);
                        res.Add(Parse(e, ie, now));
                    }
                    return res.ToArray();
                }
                finally { WlanFreeMemory(p); }
            }
            finally { WlanCloseHandle(h, IntPtr.Zero); }
        }

        static Bss Parse(BssEntry e, byte[] ie, long now)
        {
            Bss b = new Bss();
            b.bssid = Mac(e.bssid);
            b.ssid = Txt(e.ssid);
            b.rssi = e.rssi;
            b.freq = (int)(e.freqKhz / 1000);
            if (b.freq == 2484) { b.canal = 14; b.banda = "2.4"; }
            else if (b.freq < 2500) { b.canal = (b.freq - 2407) / 5; b.banda = "2.4"; }
            else if (b.freq >= 5950) { b.canal = (b.freq - 5950) / 5; b.banda = "6"; }
            else { b.canal = (b.freq - 5000) / 5; b.banda = "5"; }
            b.largura = 20;
            b.padrao = b.banda == "5" ? "802.11a" : "802.11b/g";
            b.idadeMs = e.hostTimestamp > 0 ? Math.Max(0, (now - (long)e.hostTimestamp) / 10000) : -1;

            double min = 0;
            for (int i = 0; i < e.nRates / 2 && i < 126; i++)
                if ((e.rates[i] & 0x8000) != 0)
                {
                    double r = (e.rates[i] & 0x7FFF) * 0.5;
                    // valores acima de 54 sao seletores de membership (ex.: "HT obrigatorio"), nao taxas
                    if (r > 0 && r <= 54 && (min == 0 || r < min)) min = r;
                }
            b.taxaMinima = min;

            int pos = 0;
            while (pos + 2 <= ie.Length)
            {
                int id = ie[pos], len = ie[pos + 1], o = pos + 2;
                if (o + len > ie.Length) break;
                switch (id)
                {
                    case 7: // Country: pais(3) + trios (canal, quantidade, potencia max.)
                        for (int t = o + 3; t + 2 < o + len; t += 3)
                        {
                            if (ie[t] >= 201) continue;
                            int passo = ie[t] > 14 ? 4 : 1;
                            if (b.canal >= ie[t] && b.canal <= ie[t] + (ie[t + 1] - 1) * passo) b.limitePotencia = (sbyte)ie[t + 2];
                        }
                        break;
                    case 11: // BSS Load
                        if (len >= 5)
                        {
                            b.estacoes = ie[o] | (ie[o + 1] << 8);
                            b.utilizacao = (int)Math.Round(ie[o + 2] * 100.0 / 255);
                        }
                        break;
                    case 35: // TPC Report: potencia de transmissao real
                        if (len >= 2 && (sbyte)ie[o] > 0) b.txPower = (sbyte)ie[o];
                        break;
                    case 45: if (Rank(b.padrao) < 4) b.padrao = "802.11n"; break;
                    case 54: b.r = true; break;
                    case 61: // HT Operation
                        if (len >= 2 && (ie[o + 1] & 3) != 0 && b.largura < 40) b.largura = 40;
                        break;
                    case 70: b.k = true; break;
                    case 127: if (len >= 3 && (ie[o + 2] & 0x08) != 0) b.v = true; break; // bit 19: BSS Transition
                    case 191: if (Rank(b.padrao) < 5) b.padrao = "802.11ac"; break;
                    case 192: // VHT Operation
                        if (len >= 3 && ie[o] >= 1)
                        {
                            int d = Math.Abs(ie[o + 1] - ie[o + 2]);
                            b.largura = (ie[o] == 2 || (ie[o] == 1 && ie[o + 2] != 0 && d == 8)) ? 160 : 80;
                        }
                        break;
                    case 221: Vendor(b, ie, o, len); break;
                    case 255:
                        if (len >= 1)
                        {
                            if (ie[o] == 35 && Rank(b.padrao) < 6) b.padrao = "802.11ax";
                            if (ie[o] == 108) b.padrao = "802.11be";
                        }
                        break;
                }
                pos = o + len;
            }
            return b;
        }

        static int Rank(string p)
        {
            if (p == "802.11be") return 7;
            if (p == "802.11ax") return 6;
            if (p == "802.11ac") return 5;
            if (p == "802.11n") return 4;
            return 0;
        }

        // Alguns fabricantes anunciam o nome da antena no beacon.
        static void Vendor(Bss b, byte[] ie, int o, int len)
        {
            if (len < 6) return;
            int oui = (ie[o] << 16) | (ie[o + 1] << 8) | ie[o + 2];
            int s = -1;
            if (oui == 0x000B86 && ie[o + 3] == 1 && ie[o + 4] == 3) s = o + 6;    // Aruba
            else if (oui == 0x00156D && ie[o + 3] == 0) s = -1;                    // Ubiquiti: sem nome legivel
            if (s < 0 || s >= o + len) return;
            StringBuilder sb = new StringBuilder();
            for (int i = s; i < o + len; i++) if (ie[i] >= 32 && ie[i] < 127) sb.Append((char)ie[i]);
            if (sb.Length > 2) b.nomeAp = sb.ToString();
        }
    }
}
