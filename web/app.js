(function () {
  'use strict';
  const $ = s => document.querySelector(s), D = window.Diag, C = window.Comparacao, DEMO = window.DEMO;
  // Nomes de rede vem de fora (qualquer vizinho escolhe o seu): sempre escapar.
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cor = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const hora = t => new Date(t).toLocaleTimeString('pt-BR');
  const novoId = () => Math.random().toString(36).slice(2, 10);
  const dbm = v => Math.round(v) + ' dBm';

  const VAZIO = { v: 1, larguraM: 25, proporcao: 0.56, planta: null, paredes: [], salas: [], antenas: [], pontos: [], ssids: [], simular: {} };
  const novoMapa = p => ({ ...VAZIO, paredes: [], antenas: [], pontos: [], ssids: [], simular: {}, ...(p || {}), salas: (p && p.salas) || [], alteracoes: C.limpar(p && p.alteracoes) });
  // I: lista de locais e andares. andarId: andar aberto. P: mapa desse andar, e so dele.
  let I = { aberto: null, locais: [] }, andarId = null, P = novoMapa(), maquina = {}, imagem = null;
  let amostras = [], eventos = [], historico = [], desde = 0, seq = -1, scans = [], vivos = [], conexao = null, relogio = 0, leitura = 'desligada';
  let ferramenta = 'medir', camada = '5', medicao = null, paredeIni = null, mouse = null, resultado = null, falhas = 0;
  // Quadro. selecao: { tipo, o }. arrasto: o que o mouse esta movendo. previa: antena solta, esperando a resposta do usuario.
  let selecao = null, arrasto = null, previa = null, salaPts = [], espaco = false, ignorarClique = false;
  let vista = { z: 1, x: 0, y: 0 }, feitos = [], desfeitos = [];
  // Alteracoes. varreduras: ultimos 35 min. andancas: periodos medindo pelo mapa, quando o notebook nao ficou parado.
  let varreduras = [], andancas = [];
  const novaParede = { material: '', altura: null };

  // ---------- dados ----------
  const enviar = (url, corpo) => fetch(url, { method: 'POST', headers: { 'X-Mapa-Wifi': '1', 'Content-Type': 'application/json' }, body: corpo })
    .then(async r => { if (!r.ok) throw new Error(await r.text() || 'O aplicativo não respondeu.'); return r.json(); });
  const ler = url => fetch(url).then(async r => { if (!r.ok) throw new Error(await r.text() || 'O aplicativo não respondeu.'); return r.json(); });
  const api = {
    estado: () => DEMO ? Promise.resolve({ ...DEMO.estado(desde), leitura: 'ligada' }) : fetch(`/api/estado?desde=${desde}&mapeando=${medicao ? 1 : 0}`, { signal: AbortSignal.timeout(5000) }).then(r => r.json()),
    maquina: () => DEMO ? Promise.resolve(DEMO.maquina) : ler('/api/maquina'),
    locais: () => DEMO ? Promise.resolve({ aberto: 'demo', locais: [{ id: 'demo', nome: 'Demonstração', andares: [{ id: 'demo', nome: 'Andar simulado' }] }] }) : ler('/api/locais'),
    mudar: d => enviar('/api/locais', JSON.stringify(d)),
    carregar: id => DEMO ? Promise.resolve(DEMO.projeto()) : ler('/api/projeto?andar=' + encodeURIComponent(id))
  };

  // O que falta gravar leva junto o id do andar: trocar de andar nunca grava um mapa no lugar do outro.
  let salvarT, pendente = null, fila = Promise.resolve(true), falhaSalvar = '';
  function salvar() {
    if (DEMO || !andarId) return;
    if (pendente && pendente.id !== andarId) gravar();
    pendente = { id: andarId, P };
    clearTimeout(salvarT); salvarT = setTimeout(gravar, 400);
  }
  function gravar() {
    clearTimeout(salvarT);
    return fila = fila.then(async () => {
      const g = pendente; if (!g) return true;
      pendente = null;
      try { await enviar('/api/projeto?andar=' + g.id, JSON.stringify(g.P)); falhaSalvar = ''; return true; }
      catch (x) { pendente = pendente || g; falhaSalvar = 'Não foi possível salvar as últimas mudanças (' + x.message + '). Use Exportar para guardar uma cópia.'; avisar(falhaSalvar); return false; }
    });
  }
  function avisar(t, info) { const a = $('#aviso'); a.textContent = t || ''; a.hidden = !t; a.className = 'aviso' + (info ? ' info' : ''); }

  const antenaDe = id => P.antenas.find(a => a.radios.includes(id));
  function nomeRadio(id) {
    const a = antenaDe(id), [mac, b] = id.split('|');
    return a ? `${a.nome} ${b} GHz` : `antena …${mac.slice(-7)}x ${b} GHz`;
  }
  const ehNossa = r => r.ssids.some(s => P.ssids.includes(s));
  // Marca quais radios sao da casa e aplica a simulacao de potencia.
  const preparar = rs => rs.map(r => ({ ...r, nossa: ehNossa(r), rssiReal: r.rssi, rssi: r.rssi + (P.simular[r.id] || 0) }));


  function receber(e) {
    relogio = e.agora; leitura = e.leitura;
    if (e.amostras.length) { amostras = amostras.concat(e.amostras).slice(-1800); desde = amostras[amostras.length - 1].t; }
    eventos = e.eventos; historico = e.historico;
    if (leitura === 'desligada') { if (medicao) concluirMedicao(); conexao = null; vivos = []; scans = []; seq = e.varredura.seq; }
    else {
      conexao = amostras[amostras.length - 1] || null;
      if (e.varredura.seq !== seq && e.varredura.antenas.length) receberVarredura(e.varredura);
    }
    andarTeste();
    avisar(falhaSalvar || e.erro || (DEMO ? 'Demonstração com dados simulados. Nada aqui foi medido e nada é salvo.' : leitura === 'gravacao' ? 'Reproduzindo leituras gravadas. Nada está sendo medido agora.' : ''), !falhaSalvar && !e.erro);
  }
  function receberVarredura(v) {
    seq = v.seq;
    const rs = D.agruparRadios(v.antenas, conexao && conexao.bssid);
    scans.push({ t: v.t, rs }); scans = scans.slice(-3);
    vivos = juntar(scans);
    if (leitura === 'gravacao') return; // leitura gravada nao muda o mapa
    if (!varreduras.length || varreduras[varreduras.length - 1].t < v.t) varreduras.push({ t: v.t, rs });
    varreduras = varreduras.filter(x => v.t - x.t < 35 * 6e4);
    const sementes = new Set(P.ssids); if (conexao && conexao.ssid && !P.ssids.length) sementes.add(conexao.ssid);
    const casa = [...D.redesDaCasa(rs, sementes)];
    if (casa.length !== P.ssids.length) { P.ssids = casa; salvar(); }
    // Guarda canal e potencia atuais das antenas do mapa: e o que diz se um ponto ainda vale.
    const visto = P.radiosVistos || {}; let mudou = false;
    for (const r of rs) {
      if (!antenaDe(r.id)) continue;
      const a = visto[r.id], tx = r.tx ?? (a ? a.tx : null);
      if (!a || a.canal !== r.canal || a.tx !== tx) { visto[r.id] = { canal: r.canal, tx, t: v.t }; mudou = true; }
    }
    if (mudou) { P.radiosVistos = visto; salvar(); }
    // So entra no ponto a varredura que comecou depois de a pessoa chegar nele.
    if (medicao && v.t - 4300 >= medicao.ini) medicao.scans.push({ t: v.t, rs });
  }

  // Mediana de varias varreduras por radio.
  function juntar(lista) {
    const g = {};
    for (const s of lista) for (const r of s.rs) (g[r.id] = g[r.id] || []).push(r);
    return Object.values(g).map(l => ({ ...l[l.length - 1], util: l.map(r => r.util).filter(x => x != null).pop() ?? null, tx: l.map(r => r.tx).filter(x => x != null).pop() ?? null,
      rssi: D.mediana(l.map(r => r.rssi)), n: l.length })).sort((a, b) => b.rssi - a.rssi);
  }

  // ---------- medicao ----------
  function iniciarMedicao(p) {
    if (emTeste()) { alert('Há um teste de alteração em andamento, e ele precisa do notebook parado. Espere terminar ou cancele o teste antes de medir pelo mapa.'); return; }
    if (leitura !== 'ligada') { alert(leitura === 'gravacao' ? 'Não dá para medir durante a reprodução de uma gravação.' : 'A leitura está desligada. Clique em "Iniciar leitura" antes de medir.'); return; }
    concluirMedicao();
    const n = P.pontos.reduce((m, q) => Math.max(m, +(/^Ponto (\d+)$/.exec(q.nome) || [])[1] || 0), 0) + 1;
    medicao = { x: p.x, y: p.y, nome: 'Ponto ' + n, ini: relogio || Date.now(), scans: [] };
    if (DEMO) DEMO.posicao(p);
  }
  function pontoDaMedicao() {
    const am = amostras.filter(a => a.t >= medicao.ini);
    return { id: medicao.id = medicao.id || novoId(), nome: medicao.nome, x: medicao.x, y: medicao.y, t: relogio, n: medicao.scans.length, maquina, radios: juntar(medicao.scans),
      conexao: { trocas: eventos.filter(e => e.tipo === 'troca' && e.t >= medicao.ini).length, bssid: conexao && conexao.bssid, rssi: D.mediana(am.filter(a => a.rssi != null).map(a => a.rssi)) } };
  }
  function concluirMedicao() {
    if (medicao) andancas = andancas.concat({ ini: medicao.ini, fim: relogio }).slice(-200);
    if (medicao && medicao.scans.length) { P.pontos.push(pontoDaMedicao()); salvar(); }
    medicao = null;
  }

  // ---------- diagnostico ----------
  function locais() {
    const est = D.estadoRadios(P.pontos, P.radiosVistos);
    const todos = P.pontos.map(p => ({ ...p, radios: preparar(p.radios), antigo: D.motivoAntigo(p, est, P.antenas, relogio) })).sort((a, b) => a.t - b.t);
    // Ponto antigo ja medido de novo no mesmo lugar (ate 0,8 m) foi substituido: continua salvo, mas sai do mapa e da conta.
    const atuais = todos.filter(p => !p.antigo), l = todos.filter(p => !p.antigo || !atuais.some(q => q.t > p.t && Math.hypot(q.x - p.x, q.y - p.y) <= 0.8));
    if (medicao && medicao.scans.length) { const p = pontoDaMedicao(); l.push({ ...p, radios: preparar(p.radios) }); }
    return l;
  }
  const salaDe = p => p.x == null ? null : [...P.salas].reverse().find(s => D.dentro(p, s.pts)) || null;
  const comSala = p => { const s = salaDe(p); return s ? `${p.nome} (${s.nome})` : p.nome; };
  const analisar = () => { resultado = diagnostico(true); };
  // aoVivo false: so o que foi medido no mapa. E o que vai para o relatorio, que descreve o andar e nao o instante.
  function diagnostico(aoVivo) {
    const quando = t => new Date(t).toLocaleString('pt-BR', { ...(relogio - t > 432e5 ? { day: '2-digit', month: '2-digit' } : {}), hour: '2-digit', minute: '2-digit' });
    const todos = locais(), antigos = todos.filter(p => p.antigo).map(p => ({ ...p, nome: comSala(p) })), ls = todos.filter(p => !p.antigo).map(p => ({ ...p, nome: `${comSala(p)}, ${quando(p.t)}` }));
    if (aoVivo && vivos.length) ls.push({ nome: 'Aqui, agora', aoVivo: true, maquina, radios: preparar(vivos), x: medicao ? medicao.x : null, y: medicao ? medicao.y : null });
    if (!aoVivo) return D.diagnosticar({ locais: ls, antigos, antenas: P.antenas, paredes: P.paredes, conexao: null, amostras: [], eventos: [], historico: [], maquina, agora: relogio, nome: nomeRadio, desligada: true });
    return D.diagnosticar({ locais: ls, antigos, antenas: P.antenas, paredes: P.paredes, conexao, amostras: leitura === "desligada" ? [] : amostras, eventos, historico, maquina, agora: relogio, nome: nomeRadio, desligada: leitura === "desligada" });
  }
  const NIVEL = { critico: 'Crítico', serio: 'Sério', atencao: 'Atenção', info: 'Informação' };
  function trocarHtml(el, h) { if (el._h !== h) { el._h = h; el.innerHTML = h; } }
  function pintarDiag() {
    const r = resultado, sim = Object.values(P.simular).some(Boolean);
    trocarHtml($('#veredito'), `${sim ? '<span class="nivel atencao"><i></i>Simulação de potência ativa</span>' : ''}<b>${esc(r.veredito.titulo)}</b><p>${esc(r.veredito.texto)}</p>`);
    trocarHtml($('#achados'), r.achados.map(a => `<article class="achado"><span class="nivel ${a.nivel}"><i></i>${NIVEL[a.nivel]}</span><h3>${esc(a.titulo)}</h3><p>${esc(a.evidencia)}</p><p><b>O que fazer:</b> ${esc(a.acao)}</p></article>`).join(''));
    const pl = r.plano;
    trocarHtml($('#tabPlano'), pl.length ? '<tr><th>Antena</th><th>Canal atual</th><th>Sugerido</th></tr>' + pl.map(x => `<tr><td>${esc(nomeRadio(x.id))}</td><td>${x.atual}</td><td>${x.sugerido === x.atual ? 'Manter' : `<b>${x.sugerido}</b>`}</td></tr>`).join('') + `<tr><td colspan="3"><small>Canais de 20 MHz, só para as antenas marcadas no mapa. Confira na controladora se o canal existe para o seu modelo.</small></td></tr>` : '<tr><td>Marque as antenas no mapa e meça perto delas para receber sugestões.</td></tr>');
  }

  // ---------- faixa ao vivo ----------
  function pintarFaixa() {
    const c = conexao, q = v => v >= -60 ? 'Ótimo' : v >= -67 ? 'Bom' : v >= -72 ? 'Razoável' : v >= -78 ? 'Fraco' : 'Crítico';
    $('#status').textContent = `${maquina.fabricante || ''} ${maquina.modelo || ''} · ${maquina.placa || ''} · ${leitura === "desligada" ? "leitura desligada" : "atualizado às " + hora(relogio)}`;
    const on = c && c.bssid, rd = on && vivos.find(r => r.id.startsWith(D.radioId(c.bssid)));
    $('#mAntena').textContent = on ? (rd && antenaDe(rd.id) ? antenaDe(rd.id).nome : '…' + c.bssid.slice(-8)) : c ? 'Desconectado' : leitura === 'desligada' ? 'Desligada' : '–';
    $('#mAntenaSub').textContent = on ? `${c.ssid}, canal ${c.canal}` : '';
    $('#mSinal').textContent = on && c.rssi != null ? dbm(c.rssi) : '–';
    $('#mSinalSub').textContent = on && c.rssi != null ? `${q(c.rssi)}, ${Math.round(c.rx)} Mbps` : '';
    const l = resultado.latencia, ms = v => v == null ? 'sem resposta' : v + ' ms';
    const sub = x => x ? `${x.perda.toFixed(0)}% de perda em 5 min` : '';
    $('#mGw').textContent = on ? ms(c.gw) : '–'; $('#mGwSub').textContent = l ? (l.gw ? sub(l.gw) : 'não responde a teste') : leitura === 'desligada' ? '' : 'coletando…';
    $('#mNet').textContent = on ? ms(c.net) : '–'; $('#mNetSub').textContent = l ? (l.net.mudo ? 'teste bloqueado na rede' : sub(l.net)) : leitura === 'desligada' ? '' : 'coletando…';
    $('#mTrocas').textContent = eventos.filter(e => e.tipo === 'troca' && relogio - e.t < 6e5).length;
    $('#mTrocasSub').textContent = `${historico.filter(e => e.tipo === 'troca').length} nas últimas 24 h`;
  }

  // ---------- tabelas ----------
  function pintarTabelas() {
    const fora = $('#verFora').checked, rs = preparar(vivos).filter(r => fora || r.nossa);
    let h = '<tr><th>Antena</th><th>Sinal aqui</th><th>Canal</th><th>Potência</th><th>Canal ocupado</th><th>Aparelhos</th><th>Redes</th><th>Simular</th></tr>';
    for (const r of rs) {
      const a = antenaDe(r.id), est = a && D.potenciaEstimada(a, r.id, P.pontos.map(p => ({ ...p, radios: p.radios }))), s = P.simular[r.id] || 0;
      const pot = r.tx != null ? r.tx + ' dBm' : est != null ? '≈ ' + dbm(est) : 'não informada';
      const usada = conexao && conexao.bssid && r.id.startsWith(D.radioId(conexao.bssid));
      h += `<tr><td>${r.nossa ? esc(nomeRadio(r.id)) : esc(r.ssids[0] || 'rede oculta')}${usada ? ' <b>(conectado)</b>' : ''}<small>${esc(r.id.split('|')[0])}x, ${esc(r.padrao)}</small></td>
        <td class="num"><span class="barrinha"><i style="width:${Math.max(3, Math.min(100, (r.rssi + 95) / 55 * 100))}%"></i></span>${dbm(r.rssi)}</td>
        <td class="num">${r.canal}<small>${r.largura} MHz</small></td><td class="num">${pot}</td><td class="num">${r.util != null ? r.util + '%' : '–'}</td><td>${r.estacoes ?? '–'}</td>
        <td>${esc(r.ssids.join(', ') || '(oculta)')}</td>
        <td>${r.nossa ? `<span class="sim"><button data-s="${r.id}" data-d="-3" aria-label="Simular 3 dB a menos">−</button><output>${s > 0 ? '+' : ''}${s} dB</output><button data-s="${r.id}" data-d="3" aria-label="Simular 3 dB a mais">+</button></span>` : ''}</td></tr>`;
    }
    trocarHtml($('#tabAntenas'), h);
    const T = { troca: 'Troca de antena', queda: 'Queda', volta: 'Reconexão', chave: 'Falha de segurança', suspensao: 'Notebook suspenso (não é falha da rede)' };
    const nb = b => { const r = b && vivos.find(x => x.id.startsWith(D.radioId(b))); return b ? (r ? nomeRadio(r.id) : '…' + b.slice(-8)) : ''; };
    const viv = eventos.map(e => ({ t: e.t, tipo: e.tipo, d: [nb(e.de), nb(e.para)].filter(Boolean).join(' → ') + (e.rssi != null ? `, ${e.rssi} dBm` : '') }));
    const lidos = historico.filter(e => !viv.some(v => v.tipo === e.tipo && Math.abs(v.t - e.t) < 3000)).map(e => ({ t: e.t, tipo: e.tipo, d: e.detalhe }));
    const tudo = viv.concat(lidos).sort((a, b) => b.t - a.t).slice(0, 80);
    trocarHtml($('#tabEventos'), tudo.length ? '<tr><th>Hora</th><th>Evento</th><th>Detalhe</th></tr>' + tudo.map(e => `<tr><td class="num">${hora(e.t)}</td><td>${T[e.tipo]}</td><td>${esc(e.d)}</td></tr>`).join('') : '<tr><td>Nenhuma troca ou queda nas últimas 24 h.</td></tr>');
  }

  // ---------- mapa ----------
  const cv = $('#mapa'); let cx = cv.getContext('2d'); // cx muda so durante fotoDoMapa
  let esc_ = 1; // px por metro
  const FAIXAS = {
    sinal: [[-67, '--bom', '-67 dBm ou mais: bom'], [-72, '--atencao', '-72 a -67: razoável'], [-78, '--serio', '-78 a -72: fraco'], [-999, '--critico', 'abaixo de -78: crítico']],
    folga: [[20, '--bom', '20 dB ou mais de folga: livre'], [10, '--atencao', '10 a 20 dB: alguma disputa'], [5, '--serio', '5 a 10 dB: disputa forte'], [-999, '--critico', 'menos de 5 dB: conflito']]
  };
  const faixas = () => camada === 'folga' ? FAIXAS.folga : FAIXAS.sinal;
  function valor(p) {
    if (camada === 'folga') return D.folgaCanal(p.radios);
    if (camada === '5' || camada === '2.4') { const m = D.melhor(p.radios, camada); return m ? m.rssi : -95; }
    const r = p.radios.find(x => x.id === camada); return r ? r.rssi : -95;
  }
  function rgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }

  function pintarCalor(pts, velhos, w, h) {
    if (!pts.length) return;
    const passo = 6, W = Math.ceil(w / passo), H = Math.ceil(h / passo), img = new ImageData(W, H), fx = faixas().map(f => [f[0], rgb(cor(f[1]))]), alcance = 6;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = (i + .5) * passo / esc_ + vista.x, y = (j + .5) * passo / esc_ + vista.y; // so a parte visivel
      let s = 0, t = 0, perto = 1e9;
      for (const p of pts) { const d2 = (p.x - x) ** 2 + (p.y - y) ** 2 + .05, k = 1 / d2; s += k * p.v; t += k; perto = Math.min(perto, d2); }
      const c = fx.find(f => s / t >= f[0])[1], o = (j * W + i) * 4, semDado = velhos.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 + .05 < perto), f = semDado ? 1 : Math.sqrt(perto) / alcance;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = f >= 1 ? 0 : 130 * Math.min(1, (1 - f) * 2);
    }
    const t = document.createElement('canvas'); t.width = W; t.height = H; t.getContext('2d').putImageData(img, 0, 0);
    cx.imageSmoothingEnabled = true; cx.drawImage(t, vista.x * esc_, vista.y * esc_, W * passo, H * passo);
  }
  function texto(t, x, y, al) {
    cx.textAlign = al || 'center'; cx.textBaseline = 'middle'; cx.lineWidth = 4; cx.lineJoin = 'round';
    cx.strokeStyle = cor('--sup'); cx.strokeText(t, x, y); cx.fillStyle = cor('--texto'); cx.fillText(t, x, y);
  }
  const tracado = pts => { cx.beginPath(); pts.forEach((q, i) => i ? cx.lineTo(q.x * esc_, q.y * esc_) : cx.moveTo(q.x * esc_, q.y * esc_)); };
  const alca = q => { cx.beginPath(); cx.rect(q.x * esc_ - 5, q.y * esc_ - 5, 10, 10); cx.fillStyle = cor('--sup'); cx.fill(); cx.lineWidth = 2; cx.strokeStyle = cor('--acao'); cx.stroke(); };
  const metros = m => m.toFixed(1).replace('.', ',') + ' m';
  const pontasDe = w => [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }];
  const comprimento = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const retangulo = (a, b) => [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }];
  const ESPESSURA = { drywall: 3, vidro: 3, madeira: 4, tijolo: 5, concreto: 7, metal: 7 };
  function pintarParede(w, sel) {
    const [a, b] = pontasDe(w);
    cx.save(); cx.lineCap = 'round';
    if (sel) { cx.strokeStyle = cor('--acao'); cx.globalAlpha = .35; cx.lineWidth = 14; tracado([a, b]); cx.stroke(); }
    cx.globalAlpha = w.altura != null ? .55 : 1; // meia parede fica mais clara
    cx.strokeStyle = cor('--parede'); cx.lineWidth = D.material(w) ? ESPESSURA[w.material] : 4;
    if (w.material === 'vidro') cx.setLineDash([9, 6]);
    tracado([a, b]); cx.stroke(); cx.restore();
  }
  function pintarSala(s, sel) {
    cx.save(); tracado(s.pts); cx.closePath();
    if (sel) { cx.fillStyle = cor('--acao'); cx.globalAlpha = .14; cx.fill(); cx.globalAlpha = 1; }
    cx.strokeStyle = cor(sel ? '--acao' : '--texto2'); cx.lineWidth = sel ? 2 : 1; cx.setLineDash([2, 4]); cx.stroke(); cx.restore();
  }
  function pintarMapa() {
    const w = cv.clientWidth, h = Math.round(w * P.proporcao), dpr = devicePixelRatio || 1;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px'; }
    $('#zoom').textContent = Math.round(vista.z * 100) + '%';
    desenharMapa(w, h, dpr, locais());
  }
  function desenharMapa(w, h, dpr, medidos) {
    cx.setTransform(dpr, 0, 0, dpr, 0, 0); esc_ = w / P.larguraM * vista.z; prenderVista();
    const W = w * vista.z, H = h * vista.z, ox = vista.x * esc_, oy = vista.y * esc_;
    cx.fillStyle = cor('--sup'); cx.fillRect(0, 0, w, h);
    cx.translate(-ox, -oy); // daqui em diante, coordenada = metros * esc_
    if (imagem) { cx.fillStyle = '#fff'; cx.fillRect(ox, oy, w, h); cx.drawImage(imagem, 0, 0, W, H); }
    else {
      cx.strokeStyle = cor('--grade'); cx.lineWidth = 1; cx.beginPath();
      const g = P.larguraM / vista.z > 80 ? 5 : 1;
      for (let m = Math.max(g, Math.floor(vista.x / g) * g); m < P.larguraM && m * esc_ < ox + w; m += g) { const x = Math.round(m * esc_) + .5; cx.moveTo(x, oy); cx.lineTo(x, oy + h); }
      for (let m = Math.max(g, Math.floor(vista.y / g) * g); m * esc_ < Math.min(H, oy + h); m += g) { const y = Math.round(m * esc_) + .5; cx.moveTo(ox, y); cx.lineTo(ox + w, y); }
      cx.stroke();
    }
    const pts = medidos.map(p => ({ ...p, v: valor(p) })).filter(p => p.v != null), sel = selecao && selecao.o;
    pintarCalor(pts.filter(p => !p.antigo), pts.filter(p => p.antigo), w, h); // sem cor onde o ponto mais perto e antigo
    P.salas.forEach(s => pintarSala(s, s === sel));
    P.paredes.forEach(p => pintarParede(p, p === sel));
    cx.font = '600 12px "Segoe UI", sans-serif';
    for (const s of P.salas) texto(s.nome, s.pts.reduce((a, q) => a + q.x, 0) / s.pts.length * esc_, Math.min(...s.pts.map(q => q.y)) * esc_ + 14);
    // O que esta sendo desenhado agora
    if (paredeIni && mouse) {
      const n = { x1: paredeIni.x, y1: paredeIni.y, x2: mouse.x, y2: mouse.y };
      cx.strokeStyle = cor('--parede'); cx.lineWidth = 4; cx.setLineDash([6, 6]); tracado(pontasDe(n)); cx.stroke(); cx.setLineDash([]);
      if (comprimento(n) > .2) texto(metros(comprimento(n)), (n.x1 + n.x2) / 2 * esc_, (n.y1 + n.y2) / 2 * esc_ - 14);
    }
    const rasc = arrasto && arrasto.tipo === 'novaSala' && arrasto.moveu ? retangulo(arrasto.ini, arrasto.fim) : salaPts.length ? salaPts.concat(mouse ? [mouse] : []) : null;
    if (rasc) {
      cx.strokeStyle = cor('--acao'); cx.lineWidth = 2; cx.setLineDash([6, 6]); tracado(rasc); if (!salaPts.length) cx.closePath(); cx.stroke(); cx.setLineDash([]);
      salaPts.forEach(alca);
      if (!salaPts.length) texto(`${metros(Math.abs(rasc[1].x - rasc[0].x))} × ${metros(Math.abs(rasc[2].y - rasc[1].y))}`, (rasc[0].x + rasc[1].x) / 2 * esc_, (rasc[0].y + rasc[2].y) / 2 * esc_);
    }
    for (const p of pts) {
      const x = p.x * esc_, y = p.y * esc_;
      if (sel && selecao.tipo === 'ponto' && sel.id === p.id) { cx.beginPath(); cx.arc(x, y, 11, 0, 7); cx.lineWidth = 3; cx.strokeStyle = cor('--acao'); cx.stroke(); }
      if (p.antigo) { // vazado e sem valor: nao descreve mais a rede
        cx.beginPath(); cx.arc(x, y, 4.5, 0, 7); cx.fillStyle = cor('--sup'); cx.fill(); cx.lineWidth = 1.5; cx.strokeStyle = cor('--texto2'); cx.stroke();
        continue;
      }
      cx.beginPath(); cx.arc(x, y, 5, 0, 7); cx.fillStyle = cor('--texto'); cx.fill(); cx.lineWidth = 2; cx.strokeStyle = cor('--sup'); cx.stroke();
      texto(camada === 'folga' ? (p.v >= 40 ? 'livre' : Math.round(p.v) + ' dB') : Math.round(p.v), x, y - 15);
    }
    for (const a of P.antenas) {
      const q = previa && previa.a === a ? previa : a, x = q.x * esc_, y = q.y * esc_;
      if (q !== a) { // de onde saiu
        cx.strokeStyle = cor('--acao'); cx.lineWidth = 2; cx.setLineDash([4, 4]); tracado([a, q]); cx.stroke(); cx.strokeRect(a.x * esc_ - 11, a.y * esc_ - 11, 22, 22); cx.setLineDash([]);
        texto(metros(Math.hypot(q.x - a.x, q.y - a.y)), (a.x + q.x) / 2 * esc_, (a.y + q.y) / 2 * esc_ - 14);
      }
      if (a === sel) { cx.strokeStyle = cor('--acao'); cx.lineWidth = 2; cx.beginPath(); cx.roundRect(x - 16, y - 16, 32, 32, 8); cx.stroke(); }
      cx.fillStyle = cor('--acao'); cx.strokeStyle = cor('--sup'); cx.lineWidth = 2;
      cx.beginPath(); cx.roundRect(x - 11, y - 11, 22, 22, 5); cx.fill(); cx.stroke();
      cx.strokeStyle = cor('--acaoTexto'); cx.lineWidth = 1.8; cx.lineCap = 'round';
      for (const r of [4, 8]) { cx.beginPath(); cx.arc(x, y + 5, r, -Math.PI * .78, -Math.PI * .22); cx.stroke(); }
      cx.beginPath(); cx.arc(x, y + 5, 1.6, 0, 7); cx.fillStyle = cor('--acaoTexto'); cx.fill();
      texto(a.nome, x, y + 21);
    }
    if (sel && selecao.tipo === 'parede') pontasDe(sel).forEach(alca);
    if (sel && selecao.tipo === 'sala') sel.pts.forEach(alca);
    if (medicao) {
      const x = medicao.x * esc_, y = medicao.y * esc_;
      cx.strokeStyle = cor('--acao'); cx.lineWidth = 3; cx.beginPath(); cx.arc(x, y, 12, 0, 7); cx.stroke();
    }
    if (![P.pontos, P.antenas, P.paredes, P.salas].some(l => l.length) && !medicao && !imagem && !paredeIni && !rasc) { cx.font = '14px "Segoe UI", sans-serif'; texto('Carregue a planta ou desenhe as paredes.', W / 2, H / 2 - 12); texto('Depois clique onde você está para medir.', W / 2, H / 2 + 12); }
  }
  // Desenha o andar inteiro em uma imagem, em tema claro, sem mexer na tela. pontos: quais medicoes mostrar.
  function fotoDoMapa(cam, pontos, larg = 1000) {
    const antes = { cx, esc_, vista, camada, selecao, arrasto, previa, paredeIni, salaPts, medicao }, raiz = document.documentElement, c = document.createElement('canvas'), h = Math.round(larg * P.proporcao);
    c.width = larg * 2; c.height = h * 2;
    try {
      raiz.classList.add('claro'); cx = c.getContext('2d'); vista = { z: 1, x: 0, y: 0 }; camada = cam; selecao = arrasto = previa = paredeIni = medicao = null; salaPts = [];
      desenharMapa(larg, h, 2, pontos);
    } finally { raiz.classList.remove('claro'); ({ cx, esc_, vista, camada, selecao, arrasto, previa, paredeIni, salaPts, medicao } = antes); }
    return c;
  }
  function pintarLegenda() {
    const naTela = locais().filter(p => P.pontos.some(q => q.id === p.id)), velhos = naTela.filter(p => p.antigo).length;
    trocarHtml($('#legenda'), faixas().map(f => `<span><i style="background:var(${f[1]})"></i>${f[2]}</span>`).join('') + (velhos ? `<span><i class="vazado"></i>desatualizado: medir de novo (${velhos})</span>` : '') + `<span>${naTela.length - velhos} ponto(s) atual(is). Entre os pontos, o valor é estimado.</span>`);
  }
  function pintarCamadas() {
    const ids = new Map(); for (const a of P.antenas) for (const r of a.radios) ids.set(r, nomeRadio(r));
    for (const p of P.pontos) for (const r of p.radios) if (ehNossa(r) && r.rssi > -80) ids.set(r.id, nomeRadio(r.id));
    if (!['5', '2.4', 'folga'].includes(camada) && !ids.has(camada)) camada = '5';
    const h = '<option value="5">Melhor sinal 5 GHz</option><option value="2.4">Melhor sinal 2.4 GHz</option><option value="folga">Conflito de canal</option><optgroup label="Uma antena">' + [...ids].map(([i, n]) => `<option value="${i}">${esc(n)}</option>`).join('') + '</optgroup>';
    const s = $('#camada'); trocarHtml(s, h); s.value = camada;
  }
  const DICAS = {
    medir: 'Vá até o lugar, clique nele no mapa e fique parado uns 15 segundos. Ao clicar no próximo ponto, o anterior é salvo.',
    antena: 'Fique embaixo da antena e clique na posição dela. Clique em uma antena já marcada para editar.',
    mover: 'Arraste antenas, pontos, paredes e salas. Clique para selecionar e editar; Delete remove. Arraste o fundo para andar pelo mapa e use Ctrl + roda para o zoom.',
    parede: 'Clique no começo e no fim da parede. Ela gruda nas pontas das outras. Esc cancela.',
    sala: 'Arraste para uma sala retangular, ou clique canto a canto e termine no primeiro canto. Esc cancela.',
    apagar: 'Clique em um ponto, antena, parede ou sala para remover. Desfazer traz de volta.'
  };
  function pintarMedicao() {
    $('#medindo').hidden = !medicao;
    if (!medicao) return;
    const n = medicao.scans.length, m = n && D.melhor(preparar(juntar(medicao.scans)), '5');
    $('#medNome').textContent = comSala(medicao) + ':';
    $('#medInfo').textContent = n ? `${n} leitura(s)${m ? `, 5 GHz em ${dbm(m.rssi)}` : ''}. ${n >= 3 ? 'Pronto, pode ir ao próximo ponto.' : 'Fique parado…'}` : 'medindo, fique parado…';
    $('#medFim').textContent = n ? 'Concluir ponto' : 'Cancelar';
  }

  // ---------- graficos ----------
  function grafico(sel, o) {
    const c = $(sel), g = c.getContext('2d'), w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = w * dpr; c.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const jan = 3e5, t0 = relogio - jan, E = 40, B = 20, T = 8, X = t => E + (t - t0) / jan * (w - E - 8), Y = v => T + (o.max - Math.max(o.min, Math.min(o.max, v))) / (o.max - o.min) * (h - T - B);
    g.font = '12px "Segoe UI", sans-serif'; g.textBaseline = 'middle';
    for (const v of o.marcas) { g.strokeStyle = cor('--grade'); g.lineWidth = 1; g.beginPath(); g.moveTo(E, Y(v)); g.lineTo(w - 8, Y(v)); g.stroke(); g.fillStyle = cor('--texto2'); g.textAlign = 'right'; g.fillText(v, E - 6, Y(v)); }
    g.textAlign = 'left'; g.fillText('há 5 min', E, h - 7); g.textAlign = 'right'; g.fillText('agora', w - 8, h - 7);
    const l = amostras.filter(a => a.t >= t0);
    for (const s of o.series) {
      g.strokeStyle = cor(s.cor); g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath(); let ant = null;
      for (const a of l) { if (a[s.k] == null) { ant = null; continue; } if (ant && a.t - ant < 4000) g.lineTo(X(a.t), Y(a[s.k])); else g.moveTo(X(a.t), Y(a[s.k])); ant = a.t; }
      g.stroke();
    }
    if (o.extra) o.extra(g, X, h - B, T, l);
    const b = c.parentElement.querySelector('.balao');
    if (c._mx != null && l.length) {
      const a = l.reduce((m, x) => Math.abs(X(x.t) - c._mx) < Math.abs(X(m.t) - c._mx) ? x : m);
      g.strokeStyle = cor('--texto2'); g.lineWidth = 1; g.beginPath(); g.moveTo(X(a.t), T); g.lineTo(X(a.t), h - B); g.stroke();
      b.hidden = false; b.textContent = hora(a.t) + '\n' + o.dica(a); b.style.top = '8px';
      b.style.left = Math.max(0, X(a.t) > w / 2 ? X(a.t) - b.offsetWidth - 10 : X(a.t) + 10) + 'px';
    } else b.hidden = true;
  }
  function pintarGraficos() {
    grafico('#gSinal', { min: -90, max: -30, marcas: [-90, -67, -50, -30], series: [{ k: 'rssi', cor: '--s1' }],
      dica: a => a.bssid ? `${a.rssi} dBm\n${a.ssid}, …${a.bssid.slice(-8)}` : 'Desconectado',
      extra: (g, X, y, T) => { g.fillStyle = cor('--texto'); g.strokeStyle = cor('--texto2'); g.setLineDash([3, 3]); let ult = -99; for (const e of eventos) if (relogio - e.t < 3e5) { g.beginPath(); g.moveTo(X(e.t), T); g.lineTo(X(e.t), y); g.stroke(); g.textAlign = 'center'; if (X(e.t) - ult > 45) { ult = X(e.t); g.fillText(e.tipo, Math.max(60, ult), T + 6); } } g.setLineDash([]); } });
    const tmax = Math.max(60, ...amostras.filter(a => relogio - a.t < 3e5).map(a => Math.max(a.gw || 0, a.net || 0))), m = tmax > 400 ? 800 : tmax > 200 ? 400 : tmax > 100 ? 200 : 100;
    grafico('#gLat', { min: 0, max: m, marcas: [0, m / 2, m], series: [{ k: 'gw', cor: '--s1' }, { k: 'net', cor: '--s2' }],
      dica: a => `Roteador: ${a.gw == null ? 'perdido' : a.gw + ' ms'}\nInternet: ${a.net == null ? 'perdido' : a.net + ' ms'}${a.varrendo ? '\nDurante varredura: fora da conta' : ''}`,
      extra: (g, X, y, T, l) => { g.fillStyle = cor('--critico'); const mudoGw = resultado.latencia && !resultado.latencia.gw, mudoNet = resultado.latencia && resultado.latencia.net.mudo; for (const a of l) if (a.bssid && !a.varrendo && ((a.gw == null && !mudoGw) || (a.net == null && !mudoNet))) g.fillRect(X(a.t) - 1, y - 8, 2, 8); } });
  }
  for (const s of ['#gSinal', '#gLat']) { const c = $(s); c.addEventListener('pointermove', e => { c._mx = e.offsetX; pintarGraficos(); }); c.addEventListener('pointerleave', () => { c._mx = null; pintarGraficos(); }); }

  // ---------- ciclo ----------
  function pintarTudo() {
    if (!relogio || !andarId) return;
    analisar(); pintarDiag(); pintarFaixa(); pintarTabelas(); pintarCamadas(); pintarMapa(); pintarLegenda(); pintarMedicao(); pintarPainel(); pintarAlteracoes(); pintarGraficos();
    const bl = $("#leitura"); bl.textContent = leitura === "ligada" ? "Parar leitura" : "Iniciar leitura"; bl.className = leitura === "ligada" ? "" : "forte"; bl.hidden = !!DEMO || leitura === "gravacao";
  }
  async function ciclo() {
    let e = null;
    try { e = await api.estado(); falhas = 0; }
    catch (_) { if (++falhas >= 3) avisar('O aplicativo parou de responder. Feche e abra de novo. Os valores abaixo não estão mais atualizados.'); }
    if (e) { try { receber(e); pintarTudo(); } catch (x) { console.error(x); avisar('Erro ao processar a leitura: ' + x.message); } }
    setTimeout(ciclo, 1000);
  }

  // ---------- desfazer ----------
  // Cada edicao guarda o desenho antes e depois. Medicao nao e edicao: desfazer nunca apaga um ponto medido.
  const foto = o => ({ larguraM: o.larguraM, proporcao: o.proporcao, planta: o.planta, paredes: o.paredes.map(w => ({ ...w })), antenas: o.antenas.map(a => ({ ...a, radios: [...a.radios] })),
    salas: o.salas.map(s => ({ ...s, pts: s.pts.map(q => ({ ...q })) })), pontos: o.pontos.map(p => ({ ...p })) });
  function registrar(antes) {
    feitos.push({ antes, depois: foto(P) }); feitos = feitos.slice(-100); desfeitos = [];
    salvar(); pintarTudo();
  }
  function editar(f) { const antes = foto(P); f(); registrar(antes); }
  function escalar(k) { // a largura mudou: mantem tudo no mesmo lugar do desenho
    for (const o of [...P.pontos, ...P.antenas, ...P.salas.flatMap(s => s.pts), ...(medicao ? [medicao] : [])]) { o.x *= k; o.y *= k; }
    for (const w of P.paredes) for (const c of ['x1', 'y1', 'x2', 'y2']) w[c] *= k;
    vista.x *= k; vista.y *= k;
  }
  function aplicar(para, de) {
    const ids = new Set(de.pontos.map(p => p.id)), k = para.larguraM / P.larguraM, plantaMudou = para.planta !== P.planta;
    if (k !== 1) escalar(k);
    const medidosDepois = P.pontos.filter(p => !ids.has(p.id));
    Object.assign(P, foto(para)); P.pontos.push(...medidosDepois);
    if (plantaMudou) usarImagem(P.planta);
    $('#largura').value = P.larguraM; selecao = null;
    salvar(); pintarTudo();
  }
  function voltar(sentido) {
    if (cancelarDesenho()) { pintarTudo(); return; }
    const e = (sentido < 0 ? feitos : desfeitos).pop(); if (!e) return;
    (sentido < 0 ? desfeitos : feitos).push(e);
    if (sentido < 0) aplicar(e.antes, e.depois); else aplicar(e.depois, e.antes);
  }
  $('#desfazer').addEventListener('click', () => voltar(-1)); $('#refazer').addEventListener('click', () => voltar(1));

  // ---------- zoom ----------
  function prenderVista() {
    const f = 1 - 1 / vista.z, lim = (v, m) => Math.max(0, Math.min(m, v));
    vista.x = lim(vista.x, P.larguraM * f); vista.y = lim(vista.y, P.larguraM * P.proporcao * f);
  }
  function zoomar(z, px = cv.clientWidth / 2, py = cv.clientHeight / 2) { // o lugar sob o mouse fica parado
    const x = px / esc_ + vista.x, y = py / esc_ + vista.y;
    vista.z = Math.max(1, Math.min(8, z)); esc_ = cv.clientWidth / P.larguraM * vista.z;
    vista.x = x - px / esc_; vista.y = y - py / esc_; $('#dicaMapa').hidden = true; pintarMapa();
  }
  $('#zMais').addEventListener('click', () => zoomar(vista.z * 1.5)); $('#zMenos').addEventListener('click', () => zoomar(vista.z / 1.5)); $('#zoom').addEventListener('click', () => zoomar(1));
  cv.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); zoomar(vista.z * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * .003), e.offsetX, e.offsetY); }, { passive: false });
  let vistaTela = null; // o relatorio impresso sempre mostra o andar inteiro
  addEventListener('beforeprint', () => { vistaTela = { ...vista }; vista = { z: 1, x: 0, y: 0 }; pintarMapa(); });
  addEventListener('afterprint', () => { if (vistaTela) vista = vistaTela; vistaTela = null; pintarMapa(); });

  // ---------- interacao ----------
  const noMapa = q => ({ x: Math.max(0, Math.min(P.larguraM, q.x)), y: Math.max(0, Math.min(P.larguraM * P.proporcao, q.y)) });
  const pos = e => noMapa({ x: e.offsetX / esc_ + vista.x, y: e.offsetY / esc_ + vista.y });
  const perto = (l, p, px) => l.map(o => [o, Math.hypot(o.x - p.x, o.y - p.y) * esc_]).filter(x => x[1] <= px).sort((a, b) => a[1] - b[1]).map(x => x[0])[0];
  const distParede = (p, w) => { const dx = w.x2 - w.x1, dy = w.y2 - w.y1, t = Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - w.x1 - t * dx, p.y - w.y1 - t * dy) * esc_; };
  const paredePerto = p => P.paredes.map(w => [w, distParede(p, w)]).filter(x => x[1] <= 8).sort((a, b) => a[1] - b[1]).map(x => x[0])[0];
  function reto(a, b) { // alinha paredes quase retas
    const r = { ...b }; if (Math.abs(b.x - a.x) * esc_ < 10) r.x = a.x; if (Math.abs(b.y - a.y) * esc_ < 10) r.y = a.y; return r;
  }
  // Gruda na ponta de outra parede ou no canto de uma sala; senao, alinha com o ponto de partida.
  function encaixar(p, de, fora = []) {
    const q = perto([...P.paredes.flatMap(w => pontasDe(w).map((c, k) => ({ ...c, w, k: k + 1 }))), ...P.salas.flatMap(s => s.pts)].filter(c => !fora.some(f => f === c || (f.w && f.w === c.w && f.k === c.k))), p, 10);
    return q ? { x: q.x, y: q.y } : de ? reto(de, p) : p;
  }

  // O que esta sob o mouse na ferramenta Mover. As alcas do item selecionado tem prioridade.
  function acertar(p) {
    if (selecao && selecao.tipo === 'parede') { const q = perto(pontasDe(selecao.o).map((c, i) => ({ ...c, k: i + 1 })), p, 10); if (q) return { ...selecao, ponta: q.k }; }
    if (selecao && selecao.tipo === 'sala') { const q = perto(selecao.o.pts, p, 10); if (q) return { ...selecao, canto: q }; }
    const visiveis = new Set(locais().map(q => q.id)), a = perto(P.antenas, p, 18); if (a) return { tipo: 'antena', o: a };
    const m = perto(P.pontos.filter(q => visiveis.has(q.id)), p, 14); if (m) return { tipo: 'ponto', o: m };
    const w = paredePerto(p); if (w) return { tipo: 'parede', o: w };
    const s = salaDe(p); return s ? { tipo: 'sala', o: s } : null;
  }
  // Devolve a funcao que aplica o deslocamento d (metros) ao item, sempre a partir da posicao original.
  function movedor(h) {
    const o = h.o;
    if (h.tipo === 'antena') { const x = o.x, y = o.y; return d => { previa = { a: o, ...noMapa({ x: x + d.x, y: y + d.y }) }; }; } // so muda de fato depois da resposta
    if (h.tipo === 'ponto') { const x = o.x, y = o.y; return d => Object.assign(o, noMapa({ x: x + d.x, y: y + d.y })); }
    if (h.ponta) { // cantos encostados andam juntos
      const c = pontasDe(o)[h.ponta - 1], outra = pontasDe(o)[2 - h.ponta];
      const juntas = P.paredes.flatMap(w => pontasDe(w).map((q, i) => ({ w, k: i + 1, q }))).filter(j => Math.hypot(j.q.x - c.x, j.q.y - c.y) < .01);
      const fora = juntas.flatMap(j => [j, { w: j.w, k: 3 - j.k }]); // nem na outra ponta da mesma parede
      return d => { const q = d.x || d.y ? encaixar(noMapa({ x: c.x + d.x, y: c.y + d.y }), outra, fora) : c; for (const j of juntas) { j.w['x' + j.k] = q.x; j.w['y' + j.k] = q.y; } };
    }
    if (h.canto) { const c = h.canto, x = c.x, y = c.y; return d => Object.assign(c, d.x || d.y ? encaixar(noMapa({ x: x + d.x, y: y + d.y }), null, [c]) : { x, y }); }
    const alvo = h.tipo === 'parede' ? pontasDe(o) : o.pts.map(q => ({ ...q })), xs = alvo.map(q => q.x), ys = alvo.map(q => q.y);
    return d => { // o item inteiro para na borda, sem deformar
      const dx = Math.max(-Math.min(...xs), Math.min(P.larguraM - Math.max(...xs), d.x)), dy = Math.max(-Math.min(...ys), Math.min(P.larguraM * P.proporcao - Math.max(...ys), d.y));
      if (h.tipo === 'parede') alvo.forEach((q, i) => { o['x' + (i + 1)] = q.x + dx; o['y' + (i + 1)] = q.y + dy; });
      else alvo.forEach((q, i) => { o.pts[i].x = q.x + dx; o.pts[i].y = q.y + dy; });
    };
  }

  // Cancela o que estiver no meio (arrasto, parede ou sala). Devolve se havia algo.
  function cancelarDesenho() {
    const havia = !!(arrasto || paredeIni || salaPts.length);
    if (arrasto && arrasto.mover) arrasto.mover({ x: 0, y: 0 });
    if (arrasto && arrasto.mover) salvar(); // desfaz tambem o que uma gravacao automatica tenha pego no meio
    arrasto = null; previa = null; paredeIni = null; salaPts = []; cv.classList.remove('puxando');
    return havia;
  }

  cv.addEventListener('pointerdown', e => {
    ignorarClique = false; if (arrasto) return;
    const p = pos(e), tela = { px: e.offsetX, py: e.offsetY };
    if (e.button === 1 || (e.button === 0 && espaco)) arrasto = { tipo: 'vista', ...tela, x: vista.x, y: vista.y };
    else if (e.button !== 0) return;
    else if (ferramenta === 'mover') {
      const h = acertar(p); selecao = h ? { tipo: h.tipo, o: h.o } : null;
      arrasto = h ? { tipo: 'item', h, ...tela, ini: p, antes: foto(P), mover: movedor(h) } : { tipo: 'vista', ...tela, x: vista.x, y: vista.y };
      pintarMapa();
    } else if (ferramenta === 'sala') arrasto = { tipo: 'novaSala', ...tela, ini: encaixar(p, salaPts[salaPts.length - 1]) };
    else return;
    ignorarClique = true; if (e.button === 1) e.preventDefault();
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    mouse = pos(e);
    if (arrasto) {
      const a = arrasto;
      $('#dicaMapa').hidden = true;
      if (!a.moveu && Math.hypot(e.offsetX - a.px, e.offsetY - a.py) < 4) return;
      a.moveu = true; cv.classList.add('puxando');
      if (a.tipo === 'vista') { vista.x = a.x - (e.offsetX - a.px) / esc_; vista.y = a.y - (e.offsetY - a.py) / esc_; }
      else if (a.tipo === 'novaSala') { a.fim = encaixar(mouse); if (salaPts.length) mouse = a.fim; }
      else a.mover({ x: mouse.x - a.ini.x, y: mouse.y - a.ini.y });
      pintarMapa(); return;
    }
    if (ferramenta === 'parede') mouse = encaixar(mouse, paredeIni);
    if (ferramenta === 'sala') mouse = encaixar(mouse, salaPts[salaPts.length - 1]);
    if (paredeIni || salaPts.length) pintarMapa();
    const h = ferramenta === 'mover' ? acertar(mouse) : null; cv.classList.toggle('sobre', !!h);
    const b = $('#dicaMapa'), q = perto(locais(), mouse, 14);
    if (q) b.textContent = `${comSala(q)} (${q.maquina ? q.maquina.fabricante : '?'}, ${hora(q.t)})\n` + (q.antigo ? `Desatualizado: ${q.antigo}\n` : '') + q.radios.filter(r => r.nossa).sort((a, c) => c.rssi - a.rssi).slice(0, 6).map(r => `${nomeRadio(r.id)}: ${dbm(r.rssi)}, canal ${r.canal}`).join('\n');
    else if (h && h.tipo === 'parede') b.textContent = descreverParede(h.o);
    b.hidden = !(q || (h && h.tipo === 'parede')); if (b.hidden) return;
    b.style.left = Math.max(0, Math.min(e.offsetX + 14, cv.clientWidth - b.offsetWidth)) + 'px'; b.style.top = e.offsetY + 14 + 'px';
  });
  cv.addEventListener('pointerup', e => {
    const a = arrasto; if (!a) return;
    arrasto = null; cv.classList.remove('puxando');
    if (a.tipo === 'novaSala') {
      if (a.moveu && !salaPts.length) { const r = retangulo(a.ini, a.fim); if (Math.abs(r[1].x - r[0].x) > .3 && Math.abs(r[2].y - r[1].y) > .3) pedirSala(r); }
      else cantoDaSala(a.moveu ? a.fim : a.ini);
    } else if (a.tipo === 'item' && a.moveu) {
      if (a.h.tipo === 'antena') { soltarAntena(); return; }
      const tinha = new Set(a.antes.pontos.map(p => p.id)); // ponto medido durante o arrasto nao faz parte da edicao
      a.antes.pontos.push(...P.pontos.filter(p => !tinha.has(p.id)).map(p => ({ ...p })));
      registrar(a.antes); return;
    }
    pintarTudo();
  });
  cv.addEventListener('pointercancel', () => { cancelarDesenho(); pintarTudo(); });
  cv.addEventListener('pointerleave', () => { $('#dicaMapa').hidden = true; });

  cv.addEventListener('click', e => {
    if (ignorarClique) { ignorarClique = false; return; }
    const p = pos(e);
    if (ferramenta === 'medir') iniciarMedicao(p);
    else if (ferramenta === 'antena') abrirAntena(perto(P.antenas, p, 18), p);
    else if (ferramenta === 'parede') {
      const f = encaixar(p, paredeIni), i = paredeIni;
      if (!i) paredeIni = f;
      else {
        paredeIni = null;
        if (Math.hypot(f.x - i.x, f.y - i.y) > .2) { editar(() => P.paredes.push({ x1: i.x, y1: i.y, x2: f.x, y2: f.y, ...aspecto(novaParede) })); return; }
      }
    } else if (ferramenta === 'apagar') {
      const q = perto(P.pontos, p, 14), a = perto(P.antenas, p, 18), w = paredePerto(p), s = salaDe(p);
      const h = q ? { tipo: 'ponto', o: q } : a ? { tipo: 'antena', o: a } : w ? { tipo: 'parede', o: w } : s ? { tipo: 'sala', o: s } : null;
      if (h) { remover(h); return; }
    }
    pintarTudo();
  });
  function remover(h) {
    const k = { ponto: 'pontos', antena: 'antenas', parede: 'paredes', sala: 'salas' }[h.tipo];
    selecao = null; editar(() => { P[k] = P[k].filter(x => x !== h.o); });
  }

  // Corrigir o desenho nao muda a rede; mudar a antena de verdade invalida o que foi medido antes.
  function soltarAntena() {
    const { a } = previa;
    if (!P.pontos.length && !medicao) { const { x, y } = previa; previa = null; editar(() => { a.x = x; a.y = y; }); return; }
    $('#movTexto').textContent = `"${a.nome}" foi arrastada ${metros(Math.hypot(previa.x - a.x, previa.y - a.y))} no mapa.`;
    $('#movFisica').textContent = 'As medições de antes da mudança que dependem dela ficam desatualizadas: será preciso medir esses lugares de novo.';
    $('#dlgMover').returnValue = ''; $('#dlgMover').showModal(); pintarMapa();
  }
  $('#dlgMover').addEventListener('close', () => {
    const r = $('#dlgMover').returnValue, m = previa; previa = null;
    if (m && r === 'fisica') concluirMedicao(); // o que ja foi lido vale para o lugar antigo
    if (m && (r === 'corrigir' || r === 'fisica')) editar(() => { m.a.x = m.x; m.a.y = m.y; if (r === 'fisica') m.a.movidaEm = Math.max(relogio, Date.now()); });
    if (m && r === 'fisica' && leitura === 'ligada' && !emTeste()) abrirAlteracao({ tipo: 'posicao', antena: m.a.id });
    else pintarTudo();
  });

  // ---------- salas ----------
  let salaNova = null;
  function cantoDaSala(p) {
    if (salaPts.length >= 3 && Math.hypot(p.x - salaPts[0].x, p.y - salaPts[0].y) * esc_ <= 12) { fecharSala(); return; }
    const u = salaPts[salaPts.length - 1]; if (!u || Math.hypot(p.x - u.x, p.y - u.y) > .2) salaPts.push(p);
  }
  function fecharSala() { const l = salaPts; salaPts = []; pedirSala(l); }
  function pedirSala(pts) { salaNova = pts; $('#salaNome').value = ''; $('#dlgSala').returnValue = ''; $('#dlgSala').showModal(); }
  $('#dlgSala').addEventListener('close', () => {
    const pts = salaNova; salaNova = null;
    if ($('#dlgSala').returnValue === 'ok' && pts) editar(() => P.salas.push({ id: novoId(), nome: $('#salaNome').value.trim() || 'Sala', pts }));
    else pintarTudo();
  });

  // ---------- painel do item selecionado ----------
  const aspecto = w => ({ ...(w.material ? { material: w.material } : {}), ...(w.altura != null ? { altura: w.altura } : {}) });
  const area = pts => Math.abs(pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;
  function descreverParede(w) {
    const m = D.material(w);
    return `Parede ${m ? 'de ' + m.nome : 'sem material informado'}, ${metros(comprimento(w))}${w.altura != null ? `, ${metros(w.altura)} de altura` : ''}` + (m ? `\nPerda típica: ${m['5']} dB em 5 GHz, ${m['2.4']} dB em 2.4 GHz` : '');
  }
  const camposParede = w => `<label>Material <select id="pMaterial"><option value="">Não informado</option>${Object.entries(D.MATERIAIS).map(([k, m]) => `<option value="${k}" ${w.material === k ? 'selected' : ''}>${m.nome[0].toUpperCase() + m.nome.slice(1)} (≈ ${m['5']} dB)</option>`).join('')}</select></label>
    <label>Altura <input type="number" id="pAltura" min="0.3" max="10" step="0.1" placeholder="até o teto" value="${w.altura ?? ''}"> m</label>`;
  function pintarPainel() {
    if (arrasto) return; // mudar a altura do painel no meio do arrasto tiraria o mapa de baixo do mouse
    const s = selecao, o = s && s.o, x = '<span class="cresce"></span><button id="pExcluir">Excluir</button>';
    const h = ferramenta === 'parede' ? `<b>Novas paredes</b> ${camposParede(novaParede)}<small>Perda típica em 5 GHz. Altura em branco: até o teto.</small>`
      : !s ? (ferramenta === 'mover' ? '<small>Nada selecionado.</small>' : '') : s.tipo === 'parede' ? `<b>Parede, ${metros(comprimento(o))}</b> ${camposParede(o)}${x}`
      : s.tipo === 'sala' ? `<label>Sala <input id="pNome" maxlength="40" value="${esc(o.nome)}"></label><small>${area(o.pts).toFixed(0)} m²</small>${x}`
      : s.tipo === 'ponto' ? `<label>Ponto <input id="pNome" maxlength="40" value="${esc(o.nome)}"></label><small>medido em ${new Date(o.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small>${x}`
      : `<b>Antena ${esc(o.nome)}</b><button id="pAntena">Editar nome e rádios</button>${x}`;
    const foco = document.activeElement && document.activeElement.id, el = $('#painel'), mudou = el._h !== h;
    trocarHtml(el, h); el.hidden = !h;
    if (mudou && foco && /^p[A-Z]/.test(foco) && document.getElementById(foco)) document.getElementById(foco).focus();
    $('#desfazer').disabled = !feitos.length; $('#refazer').disabled = !desfeitos.length;
  }
  $('#painel').addEventListener('change', e => {
    const c = e.target, w = ferramenta === 'parede' ? novaParede : selecao && selecao.o; if (!w) return;
    let f;
    if (c.id === 'pMaterial') f = () => { if (c.value) w.material = c.value; else delete w.material; };
    else if (c.id === 'pAltura') {
      const v = c.value === '' ? null : +c.value;
      if (!c.validity.valid || (v != null && !(v >= .3 && v <= 10))) { c.value = w.altura ?? ''; return; }
      f = () => { if (v == null) delete w.altura; else w.altura = v; };
    } else if (c.id === 'pNome') { const n = c.value.trim(); if (!n) { c.value = w.nome; return; } f = () => { w.nome = n; }; }
    else return;
    if (w === novaParede) { f(); pintarPainel(); } else editar(f);
  });
  $('#painel').addEventListener('click', e => {
    if (!selecao) return;
    if (e.target.id === 'pExcluir') remover(selecao); else if (e.target.id === 'pAntena') abrirAntena(selecao.o);
  });

  // ---------- alteracoes na rede ----------
  // Fluxo: a leitura guarda o "antes" sozinha; a alteracao e registrada (ou percebida); espera a rede assentar; le o "depois"; compara.
  const T = DEMO ? { antes: 3e5, assentar: 4e3, folga: 0, n: 20, varreduras: 4, limite: 12e5 } : { antes: 3e5, assentar: 6e4, folga: 6e4, n: 120, varreduras: 6, limite: 12e5 };
  if (DEMO) { C.MIN.n = 15; C.MIN.varreduras = 2; }
  const TIPOS = { canal: 'Canal', potencia: 'Potência', posicao: 'Posição da antena', ligar: 'Antena ligada, desligada ou nova', config: 'Configuração da controladora', cabo: 'Cabo, switch ou roteador', outra: 'Outra' };
  const NIVEL_ALT = { melhorou: 'bom', piorou: 'critico', misto: 'atencao', igual: 'neutro', inconclusivo: 'atencao' };
  const dispensadas = new Set(), abertas = new Map();
  const emTeste = () => P.alteracoes.find(a => a.estado === 'testando') || null;
  const fontes = () => ({ amostras, eventos, varreduras: varreduras.map(v => ({ t: v.t, rs: v.rs.map(r => ({ ...r, nossa: ehNossa(r) })) })) });
  // Quem andou medindo saiu do lugar: so vale o que foi lido depois da ultima andanca.
  const paradoDesde = () => medicao ? relogio : andancas.length ? andancas[andancas.length - 1].fim : 0;
  // O "antes" comeca depois de a mudanca anterior assentar, registrada ou nao: senao misturaria duas situacoes.
  function resumoAntes(fim) {
    const ant = [...P.alteracoes.filter(a => a.t < fim).map(a => a.testeIni), ...vistas().filter(m => m.t < fim).map(m => m.t + T.assentar)];
    return C.resumir(fontes(), Math.max(fim - T.antes, paradoDesde(), ...ant), fim);
  }
  // A alteracao explica as mudancas da propria antena (ou de todas, se nao foi em uma so) vistas perto da hora dela.
  const explica = (a, m) => (!a.antenas.length || a.antenas.includes(m.antena)) && Math.abs(m.t - a.t) < 18e4 || a.mudancas.some(x => x.id === m.id && x.campo === m.campo && x.t === m.t);
  const vistas = () => C.mudancas(varreduras, P.antenas);
  // Mudancas percebidas e ainda sem registro, juntas por antena. Mostra a mais recente.
  function percebidas() {
    const g = {};
    for (const m of vistas()) if (!dispensadas.has(C.chave(m)) && !P.alteracoes.some(a => explica(a, m) || a.outras.some(o => C.chave(o) === C.chave(m)))) (g[m.antena] = g[m.antena] || []).push(m);
    return Object.values(g).map(l => { const u = l[l.length - 1].t; return l.filter(m => u - m.t < 18e4); }).sort((a, b) => b[b.length - 1].t - a[a.length - 1].t);
  }
  const resumoMudancas = l => [...new Set(l.map(m => m.nome))].map(n => `${n}: ${l.filter(m => m.nome === n).map(C.descrever).join(', ')}`).join('; ');

  function andarTeste() {
    const a = emTeste(); if (!a || leitura === 'gravacao') return;
    let mudou = false;
    for (const m of vistas()) {
      if (m.t < a.t - 18e4 || a.mudancas.concat(a.outras).some(x => C.chave(x) === C.chave(m))) continue;
      if (explica(a, m)) { a.mudancas.push(m); mudou = true; }
      else if (m.t > a.antes.fim) { a.outras.push(m); mudou = true; } // antes disso, a outra ja estava no "antes"
    }
    const r = resumoDepois(a), pronto = (r.n >= T.n || (C.caiu(r) && r.total >= 2 * T.n)) && r.varreduras >= T.varreduras;
    if (pronto || relogio - a.testeIni > T.limite) { concluirTeste(a, r); return; }
    if (mudou) salvar();
  }
  const resumoDepois = a => C.resumir(fontes(), Math.max(a.testeIni, paradoDesde()), relogio);
  function concluirTeste(a, r) {
    a.estado = C.suficiente(r) ? 'pronto' : 'incompleto'; a.depois = a.estado === 'pronto' ? r : null;
    abertas.set(a.id, true); salvar();
  }

  let altIni = null;
  function abrirAlteracao(ini) {
    if (emTeste()) return;
    const ps = percebidas(); altIni = { ps, agora: relogio };
    const manual = ini || !ps.length;
    $('#altOrigem').innerHTML = ps.map((l, i) => `<option value="${i}">${esc(resumoMudancas(l))} (visto às ${hora(l[l.length - 1].t)})</option>`).join('') + '<option value="">Outra alteração</option>';
    $('#altOrigem').value = manual ? '' : '0'; $('#campoAltOrigem').hidden = !ps.length;
    $('#altAntena').innerHTML = '<option value="">Nenhuma em especial</option>' + P.antenas.map(a => `<option value="${esc(a.id)}">${esc(a.nome)}</option>`).join('');
    $('#altTipo').innerHTML = Object.entries(TIPOS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
    $('#altAntena').value = ini && ini.antena || ''; $('#altTipo').value = ini && ini.tipo || 'canal'; $('#altQuando').value = '0'; $('#altObs').value = '';
    ajustarAlteracao(); $('#dlgAlteracao').returnValue = ''; $('#dlgAlteracao').showModal();
  }
  // Momento da alteracao, fim do "antes" e comeco do "depois".
  function momentos() {
    const l = altIni.ps[$('#altOrigem').value];
    if (l) return { l, t: l[0].t, fim: l[0].tAntes, ini: l[l.length - 1].t + T.assentar };
    const min = +$('#altQuando').value, t = altIni.agora - min * 6e4, margem = min ? 12e4 : 0; // hora aproximada: folga maior dos dois lados
    return { l: null, t, fim: t - Math.max(T.folga, margem), ini: t + Math.max(T.assentar, margem) };
  }
  function ajustarAlteracao() {
    const m = momentos(), r = resumoAntes(m.fim), ok = C.suficiente(r);
    altIni.antes = ok ? r : null; $('#altManual').hidden = !!m.l;
    $('#altPronto').textContent = leitura !== 'ligada' ? 'A leitura está desligada. A alteração fica no histórico, sem comparação automática.'
      : ok ? `O "antes" já está guardado (${r.n} leituras válidas). Deixe o notebook parado neste mesmo lugar: o teste leva cerca de ${DEMO ? '30 segundos' : '5 minutos'} e termina sozinho.`
      : 'Não há leitura suficiente de antes da alteração neste lugar. Ela fica no histórico, sem comparação automática. Na próxima vez, deixe a leitura ligada uns 5 minutos, com o notebook parado, antes de alterar.';
    $('#altOk').textContent = ok && leitura === 'ligada' ? 'Registrar e testar' : 'Registrar';
  }
  for (const s of ['#altOrigem', '#altQuando']) $(s).addEventListener('change', ajustarAlteracao);
  $('#dlgAlteracao').addEventListener('close', () => {
    const i = altIni; if (!i || $('#dlgAlteracao').returnValue !== 'ok') { altIni = null; return; }
    const m = momentos(), testar = i.antes && leitura === 'ligada'; altIni = null;
    const ids = m.l ? [m.l[0].antena] : $('#altAntena').value ? [$('#altAntena').value] : [], ants = P.antenas.filter(a => ids.includes(a.id));
    const a = { id: novoId(), t: m.t, tipo: m.l ? m.l[0].campo : $('#altTipo').value, alvo: ants.map(x => x.nome).join(', '), antenas: ids, radios: ants.flatMap(x => x.radios), obs: $('#altObs').value.trim(),
      mudancas: m.l || [], outras: [], modelo: maquina.modelo || '', antes: i.antes, depois: null, testeIni: m.ini, estado: testar ? 'testando' : 'semAntes' };
    P.alteracoes.push(a); P.alteracoes.sort((x, y) => x.t - y.t); abertas.set(a.id, true);
    concluirMedicao(); salvar(); andarTeste(); pintarTudo();
  });
  $('#altNova').addEventListener('click', () => abrirAlteracao());
  $('#altIgnorar').addEventListener('click', () => { for (const m of percebidas()[0] || []) dispensadas.add(C.chave(m)); pintarTudo(); });
  $('#altParar').addEventListener('click', () => { const a = emTeste(); if (a) { a.estado = 'incompleto'; salvar(); pintarTudo(); } });
  $('#altFim').addEventListener('click', () => { const a = emTeste(); if (a) { concluirTeste(a, resumoDepois(a)); pintarTudo(); } });
  $('#altSimular').addEventListener('click', () => { DEMO.alterar(); $('#altSimular').disabled = true; });

  const data = t => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const tituloAlt = a => (a.alvo ? a.alvo + ': ' : '') + (a.mudancas.length ? (a.alvo ? a.mudancas.map(C.descrever).join(', ') : resumoMudancas(a.mudancas)) : (TIPOS[a.tipo] || 'Alteração').toLowerCase());
  function corpoAlteracao(a, i) {
    const l = P.alteracoes, r = a.antes && a.depois ? C.comparar(a.antes, a.depois, a) : null, ultima = i === l.length - 1;
    const ps = P.pontos.map(p => ({ ...p, radios: p.radios.map(x => ({ ...x, nossa: ehNossa(x) })) })), lg = C.lugares(ps, a.t, i ? l[i - 1].t : 0, ultima ? Infinity : l[i + 1].t);
    const nivel = r ? NIVEL_ALT[r.id] : 'neutro', nome = r ? r.titulo.split(':')[0] : a.estado === 'testando' ? 'Testando' : a.estado === 'semAntes' ? 'Sem leitura de antes' : 'Teste incompleto';
    const ef = { 1: 'melhor', '-1': 'pior', 0: '' }, b = lg.filter(x => x.efeito > 0).length, p = lg.filter(x => x.efeito < 0).length;
    let h = '';
    if (a.obs) h += `<p>${esc(a.obs)}</p>`;
    if (r) h += `<p><b>${esc(r.titulo)}.</b> ${esc(r.texto)}</p><p><b>O que fazer:</b> ${esc(r.acao)}</p>${r.avisos.map(x => `<p>${esc(x)}</p>`).join('')}
      <div class="rola"><table><tr><th>Neste lugar</th><th>Antes</th><th>Depois</th><th></th></tr>${r.linhas.map(x => `<tr><td>${esc(x.nome)}${x.nota ? `<small>${esc(x.nota)}</small>` : ''}</td><td class="num">${esc(x.antes)}</td><td class="num">${esc(x.depois)}</td><td class="ef${x.efeito}">${ef[x.efeito]}</td></tr>`).join('')}</table></div>`;
    else if (a.estado === 'incompleto') h += '<p>O teste terminou sem leituras suficientes para comparar.</p>';
    else if (a.estado === 'semAntes') h += '<p>Não havia leitura de antes. Dá para comparar medindo de novo, no mapa, os pontos que já existiam.</p>';
    if (lg.length) h += `<div class="rola"><table><tr><th>No mapa: ${lg.length} lugar(es), ${b} melhor(es), ${p} pior(es)</th><th>Antes</th><th>Depois</th><th></th></tr>${lg.slice(0, 40).map(x => `<tr><td>${esc(comSala(x.ponto))}<small>melhor 5 GHz${x.folgaAntes != null && x.folgaDepois != null ? `; folga no canal de ${Math.round(x.folgaAntes)} para ${Math.round(x.folgaDepois)} dB` : ''}</small></td><td class="num">${dbm(x.antes)}</td><td class="num">${dbm(x.depois)}</td><td class="ef${x.efeito}">${ef[x.efeito]}</td></tr>`).join('')}</table></div>`;
    else if (ultima && a.estado !== 'testando' && P.pontos.some(q => q.t <= a.t)) h += '<p>Para comparar outros lugares, meça de novo os pontos do mapa com este mesmo notebook.</p>';
    return { html: h, nivel, nome, ultima, lugares: lg };
  }
  function htmlAlteracao(a, i) {
    const { html, nivel, nome, ultima } = corpoAlteracao(a, i);
    return `<details class="alteracao" data-alt="${esc(a.id)}" ${abertas.get(a.id) ? 'open' : ''}><summary><b>${esc(tituloAlt(a))}</b><span class="nivel ${nivel}"><i></i>${esc(nome)}</span> <small>${data(a.t)}</small></summary><div class="corpo">${html}<div class="linha">${ultima && a.antes && a.estado !== 'testando' && leitura === 'ligada' && a.modelo === (maquina.modelo || '') ? '<button data-retestar>Testar de novo</button>' : ''}<button data-xalt>Excluir registro</button></div></div></details>`;
  }
  function pintarAlteracoes() {
    const a = emTeste(), ps = a ? [] : percebidas(), off = leitura !== 'ligada'; let h;
    const r = a && resumoDepois(a), espera = a ? Math.ceil((a.testeIni - relogio) / 1000) : 0;
    if (a) {
      const f = Math.min(1, Math.max(r.n / T.n, C.caiu(r) ? r.total / T.n / 2 : 0), r.varreduras / T.varreduras);
      h = `<b>Testando: ${esc(tituloAlt(a))}</b>${off ? '<small>Pausado: a leitura está desligada.</small>' : espera > 0 ? `<small>Esperando a rede assentar (${espera} s). Deixe o notebook parado.</small>` : `<progress max="100" value="${Math.round(f * 100)}" aria-label="Andamento do teste"></progress><small>${Math.round(f * 100)}%. Deixe o notebook parado no mesmo lugar e não altere mais nada.</small>`}`;
    } else if (ps.length) h = `<b>Mudança percebida em ${esc(resumoMudancas(ps[0]))}</b><small>Vista às ${hora(ps[0][ps[0].length - 1].t)}. Se foi você, registre para comparar antes e depois.</small>`;
    else {
      const s = off ? null : resumoAntes(relogio);
      h = `<b>Mexeu na rede? Registre e veja se melhorou</b><small>${off ? 'Inicie a leitura e deixe o notebook parado uns 5 minutos antes de alterar.' : C.suficiente(s) ? 'O "antes" deste lugar está guardado: pode alterar quando quiser. Uma alteração por vez.' : 'Guardando como a rede está agora. Deixe o notebook parado; aviso quando puder alterar.'}</small>`;
    }
    trocarHtml($('#testeTexto'), h);
    $('#altNova').hidden = !!a || leitura === 'gravacao'; $('#altNova').textContent = ps.length ? 'Fui eu: comparar' : 'Fiz uma alteração'; $('#altIgnorar').hidden = !ps.length;
    $('#altParar').hidden = !a; $('#altFim').hidden = !a || !C.suficiente(r); $('#altSimular').hidden = !DEMO || !!a || $('#altSimular').disabled;
    $('#secAlteracoes').hidden = !P.alteracoes.length;
    trocarHtml($('#listaAlteracoes'), P.alteracoes.map(htmlAlteracao).reverse().join(''));
  }
  $('#listaAlteracoes').addEventListener('toggle', e => { if (e.target.dataset.alt) abertas.set(e.target.dataset.alt, e.target.open); }, true);
  $('#listaAlteracoes').addEventListener('click', e => {
    const d = e.target.closest('[data-alt]'), a = d && P.alteracoes.find(x => x.id === d.dataset.alt); if (!a) return;
    if ('retestar' in e.target.dataset) { if (emTeste()) return; concluirMedicao(); a.estado = 'testando'; a.depois = null; a.testeIni = relogio + 3e3; }
    else if ('xalt' in e.target.dataset) { if (!confirm('Excluir este registro do histórico? A rede e o mapa não mudam.')) return; P.alteracoes = P.alteracoes.filter(x => x !== a); for (const m of a.mudancas.concat(a.outras)) dispensadas.add(C.chave(m)); }
    else return;
    salvar(); pintarTudo();
  });

  // ---------- teclado ----------
  // Enter confirma o dialogo. Sem isto o navegador aciona o primeiro botao, que e Remover ou Cancelar.
  for (const d of ['#dlgAntena', '#dlgSala', '#dlgNovo', '#dlgAlteracao']) $(d).addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); $(d + ' menu .forte').click(); } });
  addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]')) return;
    const campo = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName), k = e.key.toLowerCase();
    if (e.key === 'Escape') { if (!cancelarDesenho()) selecao = null; pintarTudo(); return; }
    if (campo) return;
    if (e.ctrlKey && (k === 'z' || k === 'y')) { e.preventDefault(); voltar(k === 'y' || e.shiftKey ? 1 : -1); }
    else if (e.key === 'Delete' && selecao && !arrasto) remover(selecao);
    else if (e.key === 'Enter' && salaPts.length >= 3) { e.preventDefault(); fecharSala(); }
    else if (e.code === 'Space' && (e.target === cv || e.target === document.body)) { espaco = true; if (e.target === cv || cv.matches(':hover')) e.preventDefault(); }
  });
  addEventListener('keyup', e => { if (e.code === 'Space') espaco = false; }); addEventListener('blur', () => { espaco = false; });

  function usar(f) {
    cancelarDesenho(); ferramenta = f; selecao = null;
    cv.className = f; pintarPainel(); if (andarId) pintarMapa();
    document.querySelectorAll('#ferramentas button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === f)); $('#dica').textContent = DICAS[f];
  }
  $('#ferramentas').addEventListener('click', e => { if (e.target.dataset.f) usar(e.target.dataset.f); });
  $('#camada').addEventListener('change', e => { camada = e.target.value; pintarTudo(); });
  $('#verFora').addEventListener('change', pintarTudo);
  $('#medFim').addEventListener('click', () => { concluirMedicao(); pintarTudo(); });
  $('#largura').addEventListener('change', e => {
    const v = +e.target.value; if (!(v >= 3 && v <= 300)) { e.target.value = P.larguraM; return; }
    if (v !== P.larguraM) editar(() => { escalar(v / P.larguraM); P.larguraM = v; });
  });
  $('#tabAntenas').addEventListener('click', e => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    const v = Math.max(-15, Math.min(15, (P.simular[b.dataset.s] || 0) + +b.dataset.d)); if (v) P.simular[b.dataset.s] = v; else delete P.simular[b.dataset.s];
    salvar(); pintarTudo();
  });

  let antEd = null;
  function abrirAntena(a, p) {
    antEd = a || { novo: true, x: p.x, y: p.y, nome: '', radios: [] };
    const livres = vivos.filter(r => ehNossa(r) && (!antenaDe(r.id) || antEd.radios.includes(r.id)));
    const sug = antEd.novo ? ['5', '2.4'].map(b => (livres.find(r => r.banda === b && r.rssi >= -60) || {}).id) : antEd.radios;
    const lista = livres.concat(antEd.radios.filter(i => !livres.some(r => r.id === i)).map(i => ({ id: i, rssi: null, canal: '?', banda: i.split('|')[1] })));
    $('#antNome').value = antEd.nome; $('#antRemover').hidden = !!antEd.novo;
    $('#antRadios').innerHTML = lista.map(r => `<label><input type="checkbox" value="${r.id}" ${sug.includes(r.id) ? 'checked' : ''}><span><b>${r.banda} GHz</b>, canal ${r.canal}, ${r.rssi == null ? '' + (leitura === "desligada" ? "sem leitura" : "fora de alcance") : dbm(r.rssi)}<br><small>${r.id.split('|')[0]}x</small></span></label>`).join('') || `<label>${leitura === "desligada" ? "A leitura está desligada: inicie para ver as antenas daqui." : "Nenhuma antena livre foi ouvida aqui."}</label>`;
    $('#dlgAntena').returnValue = ''; $('#dlgAntena').showModal();
  }
  $('#dlgAntena').addEventListener('close', () => {
    const r = $('#dlgAntena').returnValue, a = antEd;
    if (r === 'ok') editar(() => {
      a.nome = $('#antNome').value.trim() || 'Antena'; a.radios = [...document.querySelectorAll('#antRadios input:checked')].map(i => i.value);
      if (a.novo) { delete a.novo; a.id = novoId(); P.antenas.push(a); }
    });
    else if (r === 'remover') remover({ tipo: 'antena', o: a });
  });

  function usarImagem(u) { if (!u) { imagem = null; return; } const i = new Image(); i.onload = () => { imagem = i; pintarTudo(); }; i.src = u; }
  $('#planta').addEventListener('click', () => $('#arqPlanta').click());
  $('#arqPlanta').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) abrirPlanta(f); });
  $('#plantaExemplo').hidden = !DEMO; $('#plantaExemplo').addEventListener('click', () => abrirPlanta(DEMO.planta()));
  function abrirPlanta(f) {
    cancelarDesenho();
    window.Importador.abrir(f, { temPontos: P.pontos.length + P.antenas.length > 0, temDesenho: P.paredes.length + P.salas.length > 0, aplicar: r => {
      if (!(r.larguraM >= 3 && r.larguraM <= 300)) { alert(`Com esta escala o andar teria ${metros(r.larguraM)} de largura; o limite é de 3 a 300 m. Carregue de novo e ajuste a escala.`); return; }
      concluirMedicao(); selecao = null; vista = { z: 1, x: 0, y: 0 };
      editar(() => {
        escalar(r.larguraM / P.larguraM); P.larguraM = r.larguraM; P.proporcao = r.proporcao; P.planta = r.planta;
        if (r.substituir && (r.paredes.length || r.salas.length)) { P.paredes = []; P.salas = []; }
        P.paredes.push(...r.paredes); P.salas.push(...r.salas.map(s => ({ id: novoId(), ...s })));
      });
      $('#largura').value = P.larguraM; usarImagem(P.planta);
    } });
  }

  // ---------- locais e andares ----------
  const localDe = id => I.locais.find(l => l.andares.some(a => a.id === id));
  const tentar = async f => { try { return await f(); } catch (x) { alert(x.message); return null; } };
  function pintarLocais() {
    const s = $('#andar');
    trocarHtml(s, I.locais.map(l => `<optgroup label="${esc(l.nome)}">${l.andares.map(a => `<option value="${esc(a.id)}">${esc(l.nome)} · ${esc(a.nome)}</option>`).join('')}</optgroup>`).join(''));
    s.value = andarId || ''; document.body.classList.toggle('vazio', !andarId);
    trocarHtml($('#listaLocais'), I.locais.map(l => `<fieldset><legend>Local</legend><div class="linha"><input value="${esc(l.nome)}" maxlength="60" aria-label="Nome do local" data-local="${esc(l.id)}"><button type="button" data-xlocal="${esc(l.id)}">Excluir local</button></div>` +
      l.andares.map(a => `<div class="linha andar"><input value="${esc(a.nome)}" maxlength="60" aria-label="Nome do andar" data-andar="${esc(a.id)}"><small>${a.pontos || 0} pontos, ${a.antenas || 0} antenas</small><button type="button" data-xandar="${esc(a.id)}">Excluir</button></div>`).join('') + '</fieldset>').join('') || '<p>Nenhum local cadastrado.</p>');
  }
  // Fecha o andar atual (gravando tudo) antes de abrir o outro.
  async function fecharAndar() {
    cancelarDesenho();
    concluirMedicao();
    if (!await gravar()) throw new Error(falhaSalvar);
  }
  async function abrirAndar(id) {
    const p = id ? await api.carregar(id) : null;
    if (!await gravar()) throw new Error(falhaSalvar);
    medicao = null; paredeIni = null; arrasto = null; previa = null; salaPts = []; selecao = null; feitos = []; desfeitos = []; vista = { z: 1, x: 0, y: 0 }; camada = '5'; $('#dicaMapa').hidden = true;
    P = novoMapa(p); andarId = id; scans = []; vivos = []; seq = -1;
    usarImagem(P.planta); $('#largura').value = P.larguraM;
    pintarLocais(); pintarTudo();
  }
  $('#andar').addEventListener('change', async e => {
    const id = e.target.value;
    await tentar(async () => { await fecharAndar(); await abrirAndar(id); if (!DEMO) I = await api.mudar({ acao: 'abrir', andar: id }); });
    pintarLocais();
  });

  // Um dialogo so para criar e para importar: n = mapa lido do arquivo, ou null.
  let importado = null;
  function abrirNovo(n) {
    importado = n;
    const l = localDe(andarId);
    $('#novoTitulo').textContent = n ? 'Importar mapa' : 'Novo andar';
    $('#impResumo').textContent = n ? `O arquivo tem ${n.pontos.length} pontos, ${n.paredes.length} paredes e ${n.antenas.length} antenas.` : '';
    $('#impModo').hidden = !n || !andarId;
    document.querySelector('input[name=modo][value=novo]').checked = true;
    $('#novoLocal').innerHTML = I.locais.map(x => `<option value="${esc(x.id)}">${esc(x.nome)}</option>`).join('') + '<option value="">Outro local (novo)</option>';
    $('#novoLocal').value = l ? l.id : ''; $('#novoNomeLocal').value = ''; $('#novoNome').value = '';
    ajustarNovo(); $('#dlgNovo').showModal();
    (l ? $('#novoNome') : $('#novoNomeLocal')).focus();
  }
  function ajustarNovo() {
    const somar = !$('#impModo').hidden && document.querySelector('input[name=modo]:checked').value === 'somar', outro = !$('#novoLocal').value;
    $('#novoCampos').hidden = somar; $('#campoNomeLocal').hidden = !outro; $('#campoLocal').hidden = !I.locais.length;
    $('#novoNome').required = !somar; $('#novoNomeLocal').required = !somar && outro;
    $('#novoOk').textContent = importado ? 'Importar' : 'Criar';
  }
  $('#novoLocal').addEventListener('change', ajustarNovo); $('#impModo').addEventListener('change', ajustarNovo);
  $('#frmNovo').addEventListener('submit', async e => {
    e.preventDefault();
    if (e.submitter && e.submitter.value === 'cancelar') { $('#dlgNovo').close(); return; }
    const n = importado, ok = $('#novoOk'); ok.disabled = true;
    await tentar(async () => {
      if ($('#novoCampos').hidden) somarPontos(n);
      else {
        await fecharAndar();
        const p = n ? { ...n, simular: {} } : novoMapa();
        I = await api.mudar({ acao: 'criar', local: $('#novoLocal').value, nomeLocal: $('#novoNomeLocal').value, nome: $('#novoNome').value, projeto: JSON.stringify(p) });
        await abrirAndar(I.aberto);
      }
      $('#dlgNovo').close();
    });
    ok.disabled = false;
  });
  function somarPontos(n) { // mesma planta, medida em outro notebook
    const tem = new Set(P.pontos.map(p => p.id)), k = P.larguraM / n.larguraM;
    editar(() => {
      P.pontos.push(...n.pontos.filter(p => !tem.has(p.id)).map(p => ({ ...p, x: p.x * k, y: p.y * k })));
      P.ssids = [...new Set([...P.ssids, ...n.ssids])];
    });
  }
  // Arquivo vem de fora: confere tudo o que o mapa usa antes de aceitar.
  function conferirMapa(n) {
    const num = (o, ...c) => c.every(k => typeof o[k] === 'number' && isFinite(o[k])), lista = Array.isArray, radio = id => /^[0-9a-f:]{16}\|(5|2\.4|6)$/.test(id);
    const ok = n && n.v === 1 && num(n, 'larguraM', 'proporcao') && n.larguraM > 0 && n.proporcao > 0 && (n.planta == null || /^data:image\//.test(n.planta)) && [n.pontos, n.paredes, n.antenas, n.ssids].every(lista)
      && n.paredes.every(w => num(w, 'x1', 'y1', 'x2', 'y2') && (w.altura == null || num(w, 'altura')) && (w.material == null || typeof w.material === 'string'))
      && (n.salas == null || (lista(n.salas) && n.salas.every(s => s && typeof s.nome === 'string' && lista(s.pts) && s.pts.length >= 3 && s.pts.every(q => num(q, 'x', 'y')))))
      && n.antenas.every(a => num(a, 'x', 'y') && (a.movidaEm == null || num(a, 'movidaEm')) && typeof a.nome === 'string' && lista(a.radios) && a.radios.every(radio))
      && n.pontos.every(p => num(p, 'x', 'y', 't') && typeof p.nome === 'string' && lista(p.radios) && p.radios.every(r => radio(r.id) && num(r, 'canal', 'rssi', 'largura') && lista(r.ssids)));
    if (ok) n.alteracoes = C.limpar(n.alteracoes).map(a => a.estado === 'testando' ? { ...a, estado: 'incompleto' } : a); // teste de outro computador nao continua aqui
    if (!ok) throw new Error('Esse arquivo não é uma exportação do Mapa Wi-Fi ou está danificado.');
    return n;
  }
  $('#importar').addEventListener('click', () => $('#arqProjeto').click());
  $('#arqProjeto').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    await tentar(async () => { let n = null; try { n = JSON.parse(await f.text()); } catch (_) { } abrirNovo(conferirMapa(n)); });
  });
  $('#novo').addEventListener('click', () => abrirNovo(null));
  $('#gerenciar').addEventListener('click', () => { pintarLocais(); $('#dlgLocais').showModal(); });
  $('#listaLocais').addEventListener('change', async e => {
    const d = e.target.dataset;
    const r = await tentar(() => api.mudar(d.local ? { acao: 'renomearLocal', local: d.local, nome: e.target.value } : { acao: 'renomearAndar', andar: d.andar, nome: e.target.value }));
    if (r) I = r; $('#listaLocais')._h = null; pintarLocais();
  });
  $('#listaLocais').addEventListener('click', async e => {
    const d = e.target.dataset; if (!d.xlocal && !d.xandar) return;
    if (!confirm(d.xlocal ? 'Excluir este local e todos os andares dele? Os mapas vão para a pasta "lixeira" do aplicativo.' : 'Excluir este andar? O mapa vai para a pasta "lixeira" do aplicativo.')) return;
    await tentar(async () => {
      await fecharAndar();
      I = await api.mudar({ acao: 'excluir', local: d.xlocal, andar: d.xandar });
      if (I.aberto !== andarId) await abrirAndar(I.aberto); else pintarLocais();
    });
  });

  $('#leitura').addEventListener('click', () => tentar(async () => {
    if (leitura === 'ligada') { concluirMedicao(); await enviar('/api/leitura', '{"ligar":false}'); return; }
    const r = await enviar('/api/leitura', '{"ligar":true}');
    if (r.confirmar && confirm('O Mapa Wi-Fi antigo parece estar aberto neste computador (porta 8765).\n\nDuas leituras ao mesmo tempo atrapalham a medição das duas. Iniciar mesmo assim?')) await enviar('/api/leitura', '{"ligar":true,"confirmado":true}');
  }));
  $('#exportar').addEventListener('click', () => baixar([JSON.stringify(P)], 'application/json', `${nomeAndar().join(' - ')} ${new Date().toISOString().slice(0, 10)}.json`));
  const nomeAndar = () => { const l = localDe(andarId); return [l.nome, l.andares.find(a => a.id === andarId).nome]; };
  function baixar(partes, tipo, nome) {
    const a = document.createElement('a'), u = URL.createObjectURL(partes instanceof Blob ? partes : new Blob(partes, { type: tipo }));
    a.href = u; a.download = nome.replace(/[\\/:*?"<>|]/g, '_'); a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000);
  }
  // ---------- relatorio ----------
  // Tudo aqui usa so medicao de verdade: a simulacao de potencia fica de fora.
  function semSimular(f) { const s = P.simular; P.simular = {}; try { return f(); } finally { P.simular = s; } }
  const LEGENDA = cam => `<div class="leg">${(cam === 'folga' ? FAIXAS.folga : FAIXAS.sinal).map(f => `<span><i style="background:var(${f[1]})"></i>${f[2]}</span>`).join('')}</div>`;
  const figura = (cam, pontos, titulo, larg) => `<figure>${titulo ? `<figcaption>${esc(titulo)}</figcaption>` : ''}<img alt="${esc(titulo || 'Mapa do andar')}" src="${fotoDoMapa(cam, pontos, larg).toDataURL('image/jpeg', .9)}"></figure>`;
  // Orientacoes que so fazem sentido com o aplicativo aberto.
  const semTela = t => t.replace(/ Use "Simular"[^.]*\./, '').replace('(veja o plano de canais abaixo)', '(veja as pendências)').replace('conforme o plano abaixo', 'conforme as pendências');
  const melhorDe = (p, b) => D.melhor(p.radios, b);

  function pendencias(ps, diag) {
    const l = [], por = (t, d) => l.push(`<li><b>${esc(t)}</b>${d ? ' ' + esc(d) : ''}</li>`), lista = v => v.slice(0, 12).join(', ') + (v.length > 12 ? ` e mais ${v.length - 12}` : '');
    for (const a of diag.achados) if (a.nivel === 'critico' || a.nivel === 'serio') por(`${a.titulo}.`, semTela(a.acao));
    const velhos = ps.filter(p => p.antigo); if (velhos.length) por(`Medir de novo ${velhos.length} ponto(s) desatualizado(s):`, lista(velhos.map(comSala)) + '.');
    const semPonto = P.salas.filter(s => !ps.some(p => !p.antigo && D.dentro(p, s.pts))); if (semPonto.length) por(`Medir ${semPonto.length} sala(s) sem ponto atual:`, lista(semPonto.map(s => s.nome)) + '.');
    P.alteracoes.forEach((a, i) => { if (i !== P.alteracoes.length - 1) return; const r = a.antes && a.depois ? C.comparar(a.antes, a.depois, a) : null; if (!r || r.id === 'inconclusivo') por(`Confirmar o efeito da última alteração (${tituloAlt(a)}).`, r ? r.acao : 'Ela não tem comparação de antes e depois neste lugar.'); else if (r.id === 'piorou') por(`A última alteração piorou a rede (${tituloAlt(a)}).`, r.acao); });
    const pl = diag.plano.filter(x => x.sugerido !== x.atual); if (pl.length) por('Avaliar a troca de canal:', pl.map(x => `${nomeRadio(x.id)} do ${x.atual} para o ${x.sugerido}`).join('; ') + '.');
    const mudas = P.antenas.filter(a => !a.radios.length); if (mudas.length) por('Identificar os rádios de:', lista(mudas.map(a => a.nome)) + '.');
    return l;
  }
  function montarRelatorio({ autor, obs, partes }) {
    const ps = locais(), atuais = ps.filter(p => !p.antigo), diag = diagnostico(false), [local, andar] = nomeAndar(), agora = new Date(Math.max(relogio, 0) || Date.now()), tem = k => partes.includes(k);
    const bons = atuais.filter(p => { const m = melhorDe(p, '5'); return m && m.rssi >= D.L.bom; }).length, conflito = atuais.filter(p => { const f = D.folgaCanal(p.radios); return f != null && f < 10; }).length, ts = atuais.map(p => p.t);
    const aparelhos = [...new Set(atuais.map(p => p.maquina ? `${p.maquina.fabricante || ''} ${p.maquina.modelo || ''}`.trim() : '').filter(Boolean))];
    // "Falta medir com outra marca" e convite para quem mede, nao conclusao sobre o andar.
    const achados = diag.achados.filter(a => !(a.tema === 'cliente' && a.nivel === 'info') && a.tema !== 'antigos');
    let h = `<h1>Relatório de Wi-Fi</h1><p class="sub">${esc(local)} · ${esc(andar)}</p><p class="sub">${agora.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}${autor ? ` · ${esc(autor)}` : ''}</p>`;
    h += `<div class="resumo"><b>${esc(diag.veredito.titulo)}</b><p>${esc(diag.veredito.texto)}</p></div><div class="numeros"><div><b>${atuais.length}</b><span>pontos atuais</span></div>${atuais.length ? `<div><b>${Math.round(bons / atuais.length * 100)}%</b><span>com bom sinal em 5 GHz</span></div><div><b>${conflito}</b><span>com conflito de canal</span></div>` : ''}<div><b>${ps.length - atuais.length}</b><span>pontos desatualizados</span></div><div><b>${P.antenas.length}</b><span>antenas no mapa</span></div></div>`;
    if (ts.length) h += `<p class="sub">Medições de ${data(Math.min(...ts))} a ${data(Math.max(...ts))}${aparelhos.length ? `, com ${esc(aparelhos.join(' e '))}` : ''}.</p>`;
    if (obs) h += `<h2>Observações</h2><p class="obs">${esc(obs)}</p>`;
    h += `<h2>Cobertura em 5 GHz</h2>${figura('5', ps)}${LEGENDA('5')}`;
    if (tem('m24')) h += `<h2>Cobertura em 2.4 GHz</h2>${figura('2.4', ps)}${LEGENDA('2.4')}`;
    if (tem('folga')) h += `<h2>Conflito de canal</h2><p class="sub">Folga entre a melhor antena e a mais forte que disputa o mesmo canal com ela.</p>${figura('folga', ps)}${LEGENDA('folga')}`;
    const pend = pendencias(ps, diag);
    h += `<h2>Pendências</h2>${pend.length ? `<ul>${pend.join('')}</ul>` : '<p>Nenhuma pendência.</p>'}`;
    if (achados.length) h += `<h2>Diagnóstico</h2>` + achados.map(a => `<div class="item"><span class="nivel ${a.nivel}"><i></i>${NIVEL[a.nivel]}</span><h3>${esc(a.titulo)}</h3><p>${esc(a.evidencia)}</p><p><b>O que fazer:</b> ${esc(semTela(a.acao))}</p></div>`).join('');
    if (tem('alteracoes') && P.alteracoes.length) h += '<h2>Alterações na rede</h2>' + P.alteracoes.map((a, i) => { const x = corpoAlteracao(a, i); return `<h3>${esc(tituloAlt(a))}</h3><p><span class="nivel ${x.nivel}"><i></i>${esc(x.nome)}</span> <small>${data(a.t)}</small></p>${x.html}${antesDepois(x.lugares)}`; }).reverse().join('');
    if (P.antenas.length) {
      const est = D.estadoRadios(P.pontos, P.radiosVistos);
      h += `<h2>Antenas</h2><table><thead><tr><th>Antena</th><th>Sala</th><th>Rádio</th><th>Canal</th><th>Potência</th></tr></thead><tbody>${P.antenas.map(a => (a.radios.length ? a.radios : [null]).map((id, i) => `<tr><td>${i ? '' : esc(a.nome)}</td><td>${i ? '' : esc((salaDe(a) || {}).nome || '–')}</td><td>${id ? id.split('|')[1] + ' GHz' : 'não identificado'}</td><td>${id && est[id] ? est[id].canal : '–'}</td><td>${id && est[id] && est[id].tx != null ? est[id].tx + ' dBm' : '–'}</td></tr>`).join('')).join('')}</tbody></table>`;
    }
    if (tem('pontos') && ps.length) h += `<h2>Pontos medidos</h2><table><thead><tr><th>Ponto</th><th>Sala</th><th>5 GHz</th><th>2.4 GHz</th><th>Folga no canal</th><th>Medido em</th></tr></thead><tbody>${[...ps].sort((a, b) => (salaDe(a) || { nome: '~' }).nome.localeCompare((salaDe(b) || { nome: '~' }).nome, 'pt-BR', { numeric: true }) || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })).map(p => { const v = b => { const m = melhorDe(p, b); return m ? dbm(m.rssi) : 'sem sinal'; }, f = D.folgaCanal(p.radios); return `<tr><td>${esc(p.nome)}</td><td>${esc((salaDe(p) || {}).nome || '–')}</td><td class="num">${v('5')}</td><td class="num">${v('2.4')}</td><td class="num">${f == null ? '–' : f >= 40 ? 'livre' : Math.round(f) + ' dB'}</td><td>${data(p.t)}${p.antigo ? `<small>Desatualizado: ${esc(p.antigo)}</small>` : ''}</td></tr>`; }).join('')}</tbody></table>`;
    return h + `<p class="rodape">Como ler: no mapa, os números são medições; as cores entre eles são estimativa. Pontos vazados estão desatualizados. Bom sinal é -67 dBm ou mais forte. O sinal varia com o aparelho, a hora e as pessoas no ambiente.</p>`;
  }
  // Dois mapas so com os lugares medidos antes e depois da alteracao: assim a comparacao e justa.
  function antesDepois(lg) {
    if (lg.length < 3) return '';
    const marcar = p => ({ ...p, radios: preparar(p.radios), antigo: null });
    return `<div class="par">${figura('5', lg.map(x => marcar(x.pontoAntes)), 'Antes, 5 GHz', 620)}${figura('5', lg.map(x => marcar(x.ponto)), 'Depois, 5 GHz', 620)}</div>`;
  }
  $('#imprimir').addEventListener('click', () => {
    const v = locais().filter(p => p.antigo).length;
    $('#relAviso').textContent = !P.pontos.length ? 'Este andar ainda não tem pontos medidos: o relatório vai sair só com a planta e as antenas.' : `${v ? `${v} ponto(s) estão desatualizados e aparecem como pendência. ` : ''}${Object.values(P.simular).some(Boolean) ? 'A simulação de potência não entra no relatório.' : ''}`;
    $('#dlgRelatorio').showModal();
  });
  $('#relPdf').addEventListener('click', async () => {
    const b = $('#relPdf'), el = $('#relatorio'), titulo = document.title; b.disabled = true;
    try {
      el.innerHTML = semSimular(() => montarRelatorio({ autor: $('#relAutor').value.trim(), obs: $('#relObs').value.trim(), partes: [...document.querySelectorAll('#relPartes input:checked')].map(i => i.value) }));
      await Promise.all([...el.querySelectorAll('img')].map(i => i.decode().catch(() => { })));
      $('#dlgRelatorio').close();
      const limpar = () => { document.body.classList.remove('relatorio'); document.documentElement.classList.remove('claro'); document.title = titulo; el.hidden = true; el.innerHTML = ''; pintarTudo(); };
      addEventListener('afterprint', limpar, { once: true });
      el.hidden = false; document.body.classList.add('relatorio'); document.documentElement.classList.add('claro');
      document.title = `Relatório Wi-Fi - ${nomeAndar().join(' - ')} ${new Date().toLocaleDateString('sv')}`.replace(/[\\/:*?"<>|]/g, '_'); // vira o nome do PDF
      print();
    } catch (x) { console.error(x); alert('Não consegui montar o relatório: ' + x.message); }
    b.disabled = false;
  });
  const hoje = () => new Date().toLocaleDateString('sv');
  $('#relPng').addEventListener('click', () => {
    const c = semSimular(() => fotoDoMapa(camada, locais(), 1400)), cam = $('#camada').selectedOptions[0].textContent;
    c.toBlob(b => baixar(b, 'image/png', `Mapa ${nomeAndar().join(' - ')} - ${cam} ${hoje()}.png`), 'image/png');
  });
  $('#relCsv').addEventListener('click', () => {
    // Formato que o Excel em portugues abre direto: ponto e virgula, virgula decimal, UTF-8 com BOM.
    const cel = v => { let s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // texto nao vira formula
    semSimular(() => {
      const rs = P.antenas.flatMap(a => a.radios), ps = locais(), arred = v => v == null ? null : Math.round(v * 100) / 100;
      const linhas = [['Ponto', 'Sala', 'X (m)', 'Y (m)', 'Medido em', 'Situação', 'Motivo', 'Notebook', 'Melhor antena 5 GHz', 'Sinal 5 GHz (dBm)', 'Canal 5 GHz', 'Melhor antena 2.4 GHz', 'Sinal 2.4 GHz (dBm)', 'Canal 2.4 GHz', 'Folga no canal (dB)', ...rs.map(id => `${nomeRadio(id)} (dBm)`)]];
      for (const p of ps) { const a = melhorDe(p, '5'), b = melhorDe(p, '2.4'), f = D.folgaCanal(p.radios); linhas.push([p.nome, (salaDe(p) || {}).nome, arred(p.x), arred(p.y), new Date(p.t).toLocaleString('pt-BR').replace(',', ''), p.antigo ? 'Desatualizado' : 'Atual', p.antigo, p.maquina ? `${p.maquina.fabricante || ''} ${p.maquina.modelo || ''}`.trim() : '', a && nomeRadio(a.id), a && arred(a.rssi), a && a.canal, b && nomeRadio(b.id), b && arred(b.rssi), b && b.canal, f == null ? null : f >= 40 ? 'livre' : arred(f), ...rs.map(id => { const r = p.radios.find(x => x.id === id); return r ? arred(r.rssi) : null; })]); }
      baixar(['\ufeff' + linhas.map(l => l.map(cel).join(';')).join('\r\n') + '\r\n'], 'text/csv;charset=utf-8', `Pontos ${nomeAndar().join(' - ')} ${hoje()}.csv`);
    });
  });
  $('#bvNovo').addEventListener('click', () => abrirNovo(null)); $('#bvImportar').addEventListener('click', () => $('#arqProjeto').click());
  addEventListener('resize', pintarTudo);

  // ---------- janela do aplicativo ----------
  const janela = window.chrome && window.chrome.webview;
  if (janela) janela.addEventListener('message', async e => {
    if (e.data !== 'fechar') return;
    cancelarDesenho(); concluirMedicao(); janela.postMessage(await gravar() ? 'gravado' : 'falhou');
  });

  (async () => {
    usar('medir');
    if (DEMO) for (const s of ['#novo', '#gerenciar', '#importar', '#leitura']) $(s).hidden = true;
    $('#sairDemo').hidden = !DEMO;
    try { I = await api.locais(); await abrirAndar(I.aberto); }
    catch (x) { andarId = null; document.body.classList.add('falhou'); avisar(x.message + ' Nada será gravado.'); if (janela) janela.postMessage('carregada'); return; }
    try { maquina = await api.maquina(); } catch (_) { }
    if (janela) janela.postMessage('carregada');
    ciclo();
  })();
})();
