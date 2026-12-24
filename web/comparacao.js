// Compara a rede antes e depois de uma alteracao. Funcoes puras: recebem leituras, devolvem conclusoes.
(function () {
  'use strict';
  const D = window.Diag;
  const MIN = { n: 60, varreduras: 3 }; // abaixo disto nao ha conclusao
  const pct95 = v => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * .95))] : null; };
  const virgula = (v, c = 0) => v.toFixed(c).replace('.', ',');

  // Trechos longos sem conexao em que nem a varredura ouve antena: Wi-Fi desligado no notebook, nao queda da rede.
  function desligados(am, varreduras) {
    const l = []; let ini = null, ult = null;
    const fechar = () => { if (ini != null && ult - ini >= 40e3 && !varreduras.some(v => v.t > ini + 5e3 && v.t <= ult)) l.push({ ini, fim: ult }); ini = null; };
    for (const a of am) { if (a.bssid) fechar(); else { if (ini == null) ini = a.t; ult = a.t; } }
    fechar();
    return l;
  }

  function trecho(l, k) {
    const ok = l.map(a => a[k]).filter(v => v != null);
    return { perda: l.length ? 100 * (l.length - ok.length) / l.length : 0, med: D.mediana(ok), p95: pct95(ok) };
  }

  /* Resume uma janela de leituras. varreduras: [{ t, rs }] com rs ja marcado (nossa).
     Fora da conta: pings durante varredura, notebook suspenso e Wi-Fi desligado. */
  function resumir({ amostras, eventos, varreduras }, ini, fim) {
    const dentro = o => o.t >= ini && o.t <= fim, todas = amostras.filter(dentro), vs = varreduras.filter(dentro), off = desligados(todas, vs);
    const vale = o => !off.some(f => o.t >= f.ini - 2e3 && o.t <= f.fim), am = todas.filter(vale), con = am.filter(a => a.bssid), limpas = con.filter(a => !a.varrendo);
    const ev = eventos.filter(dentro), sus = ev.filter(e => e.tipo === 'suspensao'), real = e => vale(e) && !sus.some(s => Math.abs(s.t - e.t) < 15e3);
    const conta = {}; for (const a of con) { const r = D.radioId(a.bssid); conta[r] = (conta[r] || 0) + 1; }
    const principal = Object.keys(conta).sort((a, b) => conta[b] - conta[a])[0] || null;
    const g = {}; for (const v of vs) for (const r of v.rs) (g[r.id] = g[r.id] || []).push(r);
    const radios = {};
    for (const id in g) { const l = g[id], u = l[l.length - 1], ut = l.map(r => r.util).filter(x => x != null); radios[id] = { rssi: D.mediana(l.map(r => r.rssi)), canal: u.canal, tx: u.tx ?? null, util: ut.length ? D.mediana(ut) : null, n: l.length }; }
    const meu = principal && Object.keys(radios).find(id => id.startsWith(principal)), folgas = vs.map(v => D.folgaCanal(v.rs)).filter(x => x != null);
    let gw = trecho(limpas, 'gw'), net = trecho(limpas, 'net');
    if (!limpas.length || (gw.med == null && net.med != null)) gw = null; // roteador que nao responde a teste nao e perda
    if (!limpas.length || (net.med == null && gw && gw.med != null)) net = null;
    return { ini, fim, total: am.length, fora: am.length ? 100 * (am.length - con.length) / am.length : 0, n: limpas.length, varreduras: vs.length, rssi: D.mediana(con.map(a => a.rssi).filter(v => v != null)), radio: meu || null, gw, net,
      trocas: ev.filter(e => e.tipo === 'troca' && real(e)).length, quedas: ev.filter(e => e.tipo === 'queda' && real(e)).length, suspensoes: sus.length, desligado: off.length > 0,
      folga: folgas.length ? D.mediana(folgas) : null, util: meu ? radios[meu].util : null, radios };
  }
  // Ficar sem conexao quase o tempo todo tambem e resposta: a alteracao pode ter derrubado a rede.
  const caiu = r => r.fora >= 50 && r.total >= MIN.n;
  const suficiente = r => !!r && (r.n >= MIN.n || caiu(r)) && r.varreduras >= MIN.varreduras;

  // Mudancas de canal e potencia vistas entre uma varredura e outra, so nas antenas do mapa.
  // A potencia do 2.4 GHz fica de fora: ela oscila sozinha no modo automatico.
  function mudancas(varreduras, antenas) {
    const ult = {}, saida = [];
    for (const v of varreduras) for (const r of v.rs) {
      const a = antenas.find(x => x.radios.includes(r.id)); if (!a) continue;
      const u = ult[r.id] || {}, base = { id: r.id, antena: a.id, nome: a.nome, banda: r.banda, t: v.t, tAntes: u.t };
      if (u.canal != null && u.canal !== r.canal) saida.push({ ...base, campo: 'canal', de: u.canal, para: r.canal });
      if (r.banda !== '2.4' && u.tx != null && r.tx != null && Math.abs(u.tx - r.tx) >= 3) saida.push({ ...base, campo: 'potencia', de: u.tx, para: r.tx });
      // Mudancas de 1 ou 2 dB seguidas contam quando a soma chega a 3: a referencia so anda quando registra.
      ult[r.id] = { t: v.t, canal: r.canal, tx: u.tx == null || (r.tx != null && Math.abs(u.tx - r.tx) >= 3) ? r.tx ?? null : u.tx };
    }
    return saida;
  }
  const chave = m => [m.id, m.campo, m.de, m.para, m.t].join();
  const descrever = m => `${m.campo === 'canal' ? 'canal' : 'potência'} ${m.banda} GHz de ${m.de} para ${m.para}${m.campo === 'canal' ? '' : ' dBm'}`;

  // As antenas que ninguem alterou servem de referencia: se todas mudaram de sinal, quem mudou de lugar foi o notebook.
  function mesmoLugar(antes, depois, radiosAlterados) {
    const d = [];
    for (const id in antes.radios) {
      const a = antes.radios[id], b = depois.radios[id];
      if (!b || radiosAlterados.includes(id) || a.n < 2 || b.n < 2 || a.canal !== b.canal || (a.tx != null && b.tx != null && Math.abs(a.tx - b.tx) >= 3)) continue;
      d.push(Math.abs(a.rssi - b.rssi));
    }
    return d.length < 3 ? null : D.mediana(d) <= 6;
  }

  /* Compara os dois resumos. alt: { radios: ids das antenas alteradas, outras: mudancas de terceiros durante o teste }.
     efeito: 1 melhorou, -1 piorou, 0 sem diferenca clara. */
  function comparar(antes, depois, alt) {
    const linhas = [], avisos = [];
    const por = (nome, a, b, efeito, nota) => linhas.push({ nome, antes: a, depois: b, efeito, nota: nota || '' });
    const sinal = d => d > 0 ? 1 : d < 0 ? -1 : 0;
    // Perda: a diferenca precisa passar de 2 pontos e tambem do acaso, que e grande com poucas leituras.
    const perda = (a, b) => { const p = (a.perda * antes.n + b.perda * depois.n) / (antes.n + depois.n) / 100, acaso = 200 * Math.sqrt(p * (1 - p) * (1 / antes.n + 1 / depois.n)), d = a.perda - b.perda; return Math.abs(d) >= Math.max(2, acaso) ? sinal(d) : 0; };
    const tempo = (a, b) => {
      const dm = a.med - b.med, dp = a.p95 - b.p95, m = Math.abs(dm) >= 5 && Math.abs(dm) >= .25 * Math.max(a.med, b.med) ? sinal(dm) : 0, p = Math.abs(dp) >= 20 && Math.abs(dp) >= .3 * Math.max(a.p95, b.p95) ? sinal(dp) : 0;
      return m && p && m !== p ? 0 : m || p;
    };
    const ms = x => x.med == null ? 'sem resposta' : `${virgula(x.med)} ms, picos de ${virgula(x.p95)}`, pc = x => virgula(x.perda, 1) + '%';

    if (antes.rssi != null && depois.rssi != null) {
      const d = depois.rssi - antes.rssi, forte = Math.min(antes.rssi, depois.rssi) >= D.L.bom; // acima de -67 dBm, mais ou menos sinal nao muda o uso
      por('Sinal da conexão', virgula(antes.rssi) + ' dBm', virgula(depois.rssi) + ' dBm', Math.abs(d) < 3 || forte ? 0 : sinal(d), Math.abs(d) >= 3 && forte ? 'Continua bom nos dois casos' : '');
    }
    if (antes.gw && depois.gw) {
      por('Perda até o roteador', pc(antes.gw), pc(depois.gw), perda(antes.gw, depois.gw));
      if (antes.gw.med != null && depois.gw.med != null) por('Resposta do roteador', ms(antes.gw), ms(depois.gw), tempo(antes.gw, depois.gw));
    }
    if (antes.net && depois.net) {
      const conta = !(antes.gw && depois.gw), e = perda(antes.net, depois.net), t = antes.net.med != null && depois.net.med != null ? tempo(antes.net, depois.net) : 0, nota = x => x && !conta ? 'Inclui o link da operadora: não entra na conclusão' : '';
      por('Perda até a internet', pc(antes.net), pc(depois.net), conta ? e : 0, nota(e));
      if (antes.net.med != null && depois.net.med != null) por('Resposta da internet', ms(antes.net), ms(depois.net), conta ? t : 0, nota(t));
    }
    if (Math.max(antes.fora, depois.fora) >= 2) { const d = antes.fora - depois.fora; por('Tempo sem conexão', virgula(antes.fora) + '%', virgula(depois.fora) + '%', Math.abs(d) >= 10 ? sinal(d) : 0); }
    const dt = antes.trocas - depois.trocas; por('Trocas de antena', antes.trocas, depois.trocas, Math.abs(dt) >= 2 ? sinal(dt) : 0);
    por('Quedas', antes.quedas, depois.quedas, sinal(antes.quedas - depois.quedas));
    if (antes.folga != null && depois.folga != null) {
      const f = v => v >= 40 ? 'livre' : virgula(v) + ' dB', d = depois.folga - antes.folga;
      por('Folga no canal', f(antes.folga), f(depois.folga), Math.abs(d) >= 5 && Math.min(antes.folga, depois.folga) < 20 ? sinal(d) : 0);
    }
    if (antes.util != null && depois.util != null) { const d = antes.util - depois.util; por('Canal ocupado', virgula(antes.util) + '%', virgula(depois.util) + '%', Math.abs(d) >= 10 && Math.max(antes.util, depois.util) >= 30 ? sinal(d) : 0); }

    const lugar = mesmoLugar(antes, depois, alt.radios), outras = alt.outras || [];
    if (lugar == null) avisos.push('Poucas antenas em comum para confirmar que o notebook ficou no mesmo lugar.');
    if (depois.suspensoes || antes.suspensoes) avisos.push('O notebook foi suspenso durante a leitura. Esse tempo ficou fora da conta.');
    if (depois.desligado || antes.desligado) avisos.push('O Wi-Fi do notebook ficou desligado por um tempo. Isso não foi contado como queda.');
    const bons = linhas.filter(l => l.efeito > 0), ruins = linhas.filter(l => l.efeito < 0), nomes = l => l.map(x => x.nome.toLowerCase()).join(', ');
    let v;
    if (lugar === false) v = { id: 'inconclusivo', titulo: 'Inconclusivo: o notebook parece ter mudado de lugar', texto: 'O sinal das antenas que não foram alteradas também mudou.', acao: 'Volte ao lugar de antes e clique em "Testar de novo".' };
    else if (outras.length) v = { id: 'inconclusivo', titulo: 'Inconclusivo: outra alteração aconteceu durante o teste', texto: `${outras.map(m => `${m.nome}, ${descrever(m)}`).join('; ')}. Não dá para saber qual das duas causou a diferença.`, acao: 'Se a controladora muda canais sozinha, desligue o modo automático durante os ajustes. Depois faça uma alteração por vez.' };
    else if (bons.length && !ruins.length) v = { id: 'melhorou', titulo: 'Melhorou', texto: `Ganho em: ${nomes(bons)}.`, acao: 'Mantenha a alteração.' };
    else if (ruins.length && !bons.length) v = { id: 'piorou', titulo: 'Piorou', texto: `Perda em: ${nomes(ruins)}.`, acao: 'Desfaça esta alteração e registre a volta como uma nova alteração, para confirmar que normalizou.' };
    else if (bons.length) v = { id: 'misto', titulo: 'Melhorou em parte e piorou em parte', texto: `Ganho em: ${nomes(bons)}. Perda em: ${nomes(ruins)}.`, acao: 'Meça os lugares com reclamação antes de decidir se mantém.' };
    else v = { id: 'igual', titulo: 'Sem diferença clara aqui', texto: 'O que mudou é menor que a variação normal das leituras.', acao: 'Se a reclamação é em outro lugar, compare medindo os pontos de lá.' };
    return { ...v, linhas, avisos };
  }

  /* Pontos do mapa medidos antes e depois, no mesmo lugar (ate 1,5 m) e com o mesmo modelo de notebook.
     desde/ate: alteracoes vizinhas, para nao misturar o efeito de duas. radios ja marcados (nossa). */
  function lugares(pontos, t, desde, ate) {
    const antes = pontos.filter(p => p.t > desde && p.t <= t), depois = pontos.filter(p => p.t > t && p.t <= ate).sort((a, b) => b.t - a.t), usados = new Set(), l = [];
    const modelo = p => p.maquina ? `${p.maquina.fabricante}|${p.maquina.modelo}` : '';
    for (const d of depois) {
      const a = antes.filter(x => !usados.has(x) && modelo(x) === modelo(d) && Math.hypot(x.x - d.x, x.y - d.y) <= 1.5).sort((x, y) => y.t - x.t)[0]; if (!a) continue;
      usados.add(a);
      const s = p => { const m = D.melhor(p.radios, '5'); return m ? m.rssi : -95; }, x = s(a), y = s(d), fa = D.folgaCanal(a.radios), fd = D.folgaCanal(d.radios);
      const es = Math.abs(y - x) >= 4 && Math.min(x, y) < D.L.bom ? Math.sign(y - x) : 0, ef = fa != null && fd != null && Math.abs(fd - fa) >= 5 && Math.min(fa, fd) < 20 ? Math.sign(fd - fa) : 0;
      l.push({ ponto: d, pontoAntes: a, antes: x, depois: y, folgaAntes: fa, folgaDepois: fd, efeito: es && ef && es !== ef ? 0 : es || ef });
    }
    return l;
  }

  // O historico pode vir de arquivo importado: so passa adiante o que tem o formato certo.
  const num = v => typeof v === 'number' && isFinite(v) ? v : null, txt = (v, n = 120) => typeof v === 'string' ? v.slice(0, n) : '', lista = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
  const RADIO = /^[0-9a-f:]{16}\|(5|2\.4|6)$/;
  function limparResumo(r) {
    if (!r || typeof r !== 'object' || num(r.n) == null || num(r.ini) == null || num(r.fim) == null) return null;
    const tr = x => x && num(x.perda) != null ? { perda: x.perda, med: num(x.med), p95: num(x.p95) } : null, radios = {};
    for (const [id, x] of Object.entries(r.radios || {})) if (RADIO.test(id) && x && num(x.rssi) != null) radios[id] = { rssi: x.rssi, canal: num(x.canal), tx: num(x.tx), util: num(x.util), n: num(x.n) || 0 };
    return { ini: r.ini, fim: r.fim, total: num(r.total) || 0, fora: num(r.fora) || 0, n: r.n, varreduras: num(r.varreduras) || 0, rssi: num(r.rssi), radio: RADIO.test(r.radio) ? r.radio : null, gw: tr(r.gw), net: tr(r.net), trocas: num(r.trocas) || 0, quedas: num(r.quedas) || 0,
      suspensoes: num(r.suspensoes) || 0, desligado: r.desligado === true, folga: num(r.folga), util: num(r.util), radios };
  }
  const limparMudancas = l => lista(l).filter(m => RADIO.test(m.id) && num(m.t) != null && num(m.de) != null && num(m.para) != null)
    .map(m => ({ id: m.id, antena: txt(m.antena), nome: txt(m.nome), banda: m.id.split('|')[1], t: m.t, campo: m.campo === 'canal' ? 'canal' : 'potencia', de: m.de, para: m.para }));
  function limpar(l) {
    const estado = a => a.estado === 'semAntes' ? 'semAntes' : !a.antes ? 'incompleto' : a.estado === 'testando' ? 'testando' : a.estado === 'pronto' && a.depois ? 'pronto' : 'incompleto';
    return lista(l).filter(a => num(a.t) != null).map(a => ({ id: txt(a.id, 40), t: a.t, tipo: txt(a.tipo, 20), alvo: txt(a.alvo), antenas: (Array.isArray(a.antenas) ? a.antenas : []).filter(x => typeof x === 'string'),
      radios: (Array.isArray(a.radios) ? a.radios : []).filter(x => RADIO.test(x)), obs: txt(a.obs, 200), mudancas: limparMudancas(a.mudancas), outras: limparMudancas(a.outras), modelo: txt(a.modelo),
      antes: limparResumo(a.antes), depois: limparResumo(a.depois), testeIni: num(a.testeIni) ?? a.t, estado: a.estado })).map(a => ({ ...a, estado: estado(a) })).sort((a, b) => a.t - b.t);
  }

  window.Comparacao = { MIN, resumir, suficiente, caiu, mudancas, chave, descrever, comparar, lugares, limpar };
})();
