// Servidor simulado em memoria, so para testar a tela. Guarda cada andar como texto, igual ao aplicativo.
(function () {
  const id = () => Math.random().toString(16).slice(2, 14), arq = {};
  let I = { v: 1, aberto: null, locais: [] };
  const dono = a => I.locais.find(l => l.andares.some(x => x.id === a));
  const contar = (a, t) => { const p = JSON.parse(t); Object.assign(a, { pontos: p.pontos.length, paredes: p.paredes.length, antenas: p.antenas.length }); };
  const ok = t => new Response(t, { status: 200 }), json = o => ok(JSON.stringify(o));
  window.SIM = { arq, indice: () => I, pedidos: [], falhar: false };
  window.fetch = async (u, o) => {
    const x = new URL(u, 'http://t/'), p = x.pathname, a = x.searchParams.get('andar'), post = o && o.method === 'POST';
    if (post) SIM.pedidos.push([p, a]);
    if (p === '/api/estado' && SIM.estado) return json(SIM.estado(+x.searchParams.get('desde')));
    if (p === '/api/leitura') { if (SIM.ligar) SIM.ligar(JSON.parse(o.body).ligar); return json({ ok: true }); }
    if (p === '/api/estado') return json({ agora: 1797428860770, leitura: 'desligada', amostras: [], varredura: { seq: 0, t: 0, antenas: [] }, eventos: [], historico: [], gateway: null, erro: null });
    if (p === '/api/maquina') return json({ fabricante: 'TESTE', modelo: 'x', placa: 'simulada', driver: '1', driverData: null, suspeitos: [] });
    if (p === '/api/projeto' && post) { if (SIM.falhar) return new Response('disco cheio', { status: 500 }); const l = dono(a); contar(l.andares.find(y => y.id === a), o.body); arq[a] = o.body; return json({ ok: true }); }
    if (p === '/api/projeto') return ok(arq[a] || 'null');
    if (p === '/api/locais' && post) {
      const d = JSON.parse(o.body);
      if (d.acao === 'criar') { let l = I.locais.find(y => y.id === d.local); if (!l) I.locais.push(l = { id: id(), nome: d.nomeLocal, andares: [] }); const n = { id: id(), nome: d.nome }; contar(n, d.projeto); arq[n.id] = d.projeto; l.andares.push(n); I.aberto = n.id; }
      if (d.acao === 'abrir') I.aberto = d.andar;
      if (d.acao === 'renomearAndar') dono(d.andar).andares.find(y => y.id === d.andar).nome = d.nome;
      if (d.acao === 'excluir') { const l = dono(d.andar); l.andares = l.andares.filter(y => y.id !== d.andar); if (I.aberto === d.andar) I.aberto = l.andares[0].id; }
      return json(I);
    }
    if (p === '/api/locais') return json(I);
    return json({ ok: true });
  };
})();
