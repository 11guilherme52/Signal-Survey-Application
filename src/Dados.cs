// Guarda os locais e andares em disco. Cada andar tem o seu proprio arquivo: os dados nunca se misturam.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace MapaWifi
{
    public class Andar { public string id; public string nome; public int pontos, paredes, antenas; }
    public class Local { public string id; public string nome; public List<Andar> andares = new List<Andar>(); }
    public class Indice { public int v = 1; public string aberto; public List<Local> locais = new List<Local>(); }

    // Erro que pode ser mostrado ao usuario.
    public class ErroUsuario : Exception { public ErroUsuario(string m) : base(m) { } }

    public class Dados
    {
        readonly object trava = new object();
        readonly string pasta, pastaAndares, arqIndice;
        Indice indice;

        public Dados(string pasta)
        {
            this.pasta = pasta;
            pastaAndares = Path.Combine(pasta, "andares");
            arqIndice = Path.Combine(pasta, "indice.json");
            Directory.CreateDirectory(pastaAndares);
        }

        public static JavaScriptSerializer Js()
        {
            JavaScriptSerializer s = new JavaScriptSerializer();
            s.MaxJsonLength = int.MaxValue;
            return s;
        }

        static void Gravar(string arq, string texto)
        {
            string tmp = arq + ".tmp";
            byte[] b = new UTF8Encoding(false).GetBytes(texto);
            using (FileStream f = new FileStream(tmp, FileMode.Create, FileAccess.Write)) { f.Write(b, 0, b.Length); f.Flush(true); }
            if (File.Exists(arq)) File.Replace(tmp, arq, arq + ".bak"); else File.Move(tmp, arq);
        }

        static Indice LerIndice(string arq)
        {
            try
            {
                if (!File.Exists(arq)) return null;
                Indice i = Js().Deserialize<Indice>(File.ReadAllText(arq, Encoding.UTF8));
                return i != null && i.locais != null ? i : null;
            }
            catch (Exception) { return null; }
        }

        // Indice ilegivel nunca e tratado como vazio: isso apagaria a lista de mapas na gravacao seguinte.
        Indice Ler()
        {
            if (indice != null) return indice;
            Indice i = LerIndice(arqIndice) ?? LerIndice(arqIndice + ".bak");
            if (i == null)
            {
                if (File.Exists(arqIndice) || File.Exists(arqIndice + ".bak") || Directory.GetFiles(pastaAndares, "*.json").Length > 0)
                    throw new ErroUsuario("A lista de locais está ilegível. Os mapas continuam em " + pastaAndares + " e nada foi alterado.");
                i = new Indice();
            }
            return indice = i;
        }

        void Confirmar(Indice novo) { Gravar(arqIndice, Js().Serialize(novo)); indice = novo; }
        Indice Copia() { return Js().Deserialize<Indice>(Js().Serialize(Ler())); }

        static Local AcharLocal(Indice i, string id)
        {
            Local l = i.locais.Find(delegate(Local x) { return x.id == id; });
            if (l == null) throw new ErroUsuario("Local não encontrado.");
            return l;
        }
        static Local DonoDo(Indice i, string andar)
        {
            Local l = i.locais.Find(delegate(Local x) { return x.andares.Exists(delegate(Andar a) { return a.id == andar; }); });
            if (l == null) throw new ErroUsuario("Andar não encontrado.");
            return l;
        }
        static Andar AcharAndar(Indice i, string id) { return DonoDo(i, id).andares.Find(delegate(Andar a) { return a.id == id; }); }

        static string Nome(string s)
        {
            s = Regex.Replace(s ?? "", @"[\p{C}\s]+", " ").Trim();
            if (s.Length == 0) throw new ErroUsuario("Informe um nome.");
            return s.Length > 60 ? s.Substring(0, 60) : s;
        }

        static string NovoId() { return Guid.NewGuid().ToString("N").Substring(0, 12); }
        string Arquivo(string andar) { return Path.Combine(pastaAndares, andar + ".json"); }

        static int Contar(IDictionary<string, object> d, string k)
        {
            object o;
            ICollection c = d.TryGetValue(k, out o) ? o as ICollection : null;
            if (c == null || o is IDictionary<string, object>) throw new ErroUsuario("Mapa inválido: falta a lista \"" + k + "\".");
            return c.Count;
        }

        // Recusa conteudo que nao e um mapa antes de gravar por cima do que existe.
        static void Conferir(string texto, Andar a)
        {
            IDictionary<string, object> d;
            try { d = Js().DeserializeObject(texto) as IDictionary<string, object>; }
            catch (Exception) { d = null; }
            object v;
            if (d == null || !d.TryGetValue("v", out v) || !(v is int) || (int)v != 1) throw new ErroUsuario("Esse conteúdo não é um mapa do Mapa Wi-Fi.");
            a.pontos = Contar(d, "pontos"); a.paredes = Contar(d, "paredes"); a.antenas = Contar(d, "antenas");
        }

        public string Listar() { lock (trava) return Js().Serialize(Ler()); }

        public string LerAndar(string id)
        {
            lock (trava)
            {
                AcharAndar(Ler(), id); // so ids da lista viram nome de arquivo
                return File.Exists(Arquivo(id)) ? File.ReadAllText(Arquivo(id), Encoding.UTF8) : "null";
            }
        }

        public void GravarAndar(string id, string texto)
        {
            lock (trava)
            {
                Indice i = Copia();
                Andar a = AcharAndar(i, id);
                int p = a.pontos, w = a.paredes, n = a.antenas;
                Conferir(texto, a);
                Gravar(Arquivo(id), texto);
                if (p != a.pontos || w != a.paredes || n != a.antenas) Confirmar(i);
            }
        }

        // local vazio = cria tambem o local. O arquivo e gravado antes da lista: se faltar energia, nao sobra andar sem mapa.
        public string Criar(string local, string nomeLocal, string nome, string projeto)
        {
            lock (trava)
            {
                Indice i = Copia();
                Local l;
                if (string.IsNullOrEmpty(local)) { l = new Local(); l.id = NovoId(); l.nome = Nome(nomeLocal); i.locais.Add(l); }
                else l = AcharLocal(i, local);
                Andar a = new Andar();
                a.id = NovoId(); a.nome = Nome(nome);
                if (l.andares.Exists(delegate(Andar x) { return string.Equals(x.nome, a.nome, StringComparison.CurrentCultureIgnoreCase); }))
                    throw new ErroUsuario("Já existe um andar com esse nome em \"" + l.nome + "\".");
                if (projeto != null) { Conferir(projeto, a); Gravar(Arquivo(a.id), projeto); }
                l.andares.Add(a);
                i.aberto = a.id;
                Confirmar(i);
                return Js().Serialize(i);
            }
        }

        public string Abrir(string andar) { lock (trava) { Indice i = Copia(); AcharAndar(i, andar); i.aberto = andar; Confirmar(i); return Js().Serialize(i); } }
        public string RenomearLocal(string id, string nome) { lock (trava) { Indice i = Copia(); AcharLocal(i, id).nome = Nome(nome); Confirmar(i); return Js().Serialize(i); } }
        public string RenomearAndar(string id, string nome) { lock (trava) { Indice i = Copia(); AcharAndar(i, id).nome = Nome(nome); Confirmar(i); return Js().Serialize(i); } }

        // Excluir move para a pasta "lixeira": da para importar de volta.
        public string Excluir(string local, string andar)
        {
            lock (trava)
            {
                Indice i = Copia();
                Local l = string.IsNullOrEmpty(andar) ? AcharLocal(i, local) : DonoDo(i, andar);
                List<Andar> fora = l.andares.FindAll(delegate(Andar a) { return string.IsNullOrEmpty(andar) || a.id == andar; });
                l.andares.RemoveAll(delegate(Andar a) { return fora.Contains(a); });
                if (l.andares.Count == 0) i.locais.Remove(l);
                if (fora.Exists(delegate(Andar a) { return a.id == i.aberto; }))
                    i.aberto = l.andares.Count > 0 ? l.andares[0].id : i.locais.Count > 0 ? i.locais[0].andares[0].id : null;
                Confirmar(i);
                string lixeira = Path.Combine(pasta, "lixeira");
                Directory.CreateDirectory(lixeira);
                foreach (Andar a in fora)
                {
                    if (!File.Exists(Arquivo(a.id))) continue;
                    string nome = Regex.Replace(l.nome + " - " + a.nome, "[\\\\/:*?\"<>|]", "_");
                    File.Move(Arquivo(a.id), Path.Combine(lixeira, DateTime.Now.ToString("yyyy-MM-dd HHmmss ") + nome + " " + a.id + ".json"));
                    File.Delete(Arquivo(a.id) + ".bak");
                }
                return Js().Serialize(i);
            }
        }
    }
}
