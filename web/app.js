(function () {
  'use strict';
  const $ = s => document.querySelector(s), D = window.Diag, DEMO = window.DEMO;
  // Nomes de rede vem de fora (qualquer vizinho escolhe o seu): sempre escapar.
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cor = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const hora = t => new Date(t).toLocaleTimeString('pt-BR');
  const novoId = () => Math.random().toString(36).slice(2, 10);
  const dbm = v => Math.round(v) + ' dBm';

  const VAZIO = { v: 1, larguraM: 25, proporcao: 0.56, planta: null, paredes: [], antenas: [], pontos: [], ssids: [], simular: {} };
  const novoMapa = p => ({ ...VAZIO, paredes: [], antenas: [], pontos: [], ssids: [], simular: {}, ...(p || {}) });
  // I: lista de locais e andares. andarId: andar aberto. P: mapa desse andar, e so dele.
  let I = { aberto: null, locais: [] }, andarId = null, P = novoMapa(), maquina = {}, imagem = null;
  let amostras = [], eventos = [], historico = [], desde = 0, seq = -1, scans = [], vivos = [], conexao = null, relogio = 0, leitura = 'desligada';
  let ferramenta = 'medir', camada = '5', medicao = null, paredeIni = null, mouse = null, resultado = null, falhas = 0;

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
    avisar(falhaSalvar || e.erro || (DEMO ? 'Demonstração com dados simulados. Nada aqui foi medido e nada é salvo.' : leitura === 'gravacao' ? 'Reproduzindo leituras gravadas. Nada está sendo medido agora.' : ''), !falhaSalvar && !e.erro);
  }
  function receberVarredura(v) {
    seq = v.seq;
    const rs = D.agruparRadios(v.antenas, conexao && conexao.bssid);
    scans.push({ t: v.t, rs }); scans = scans.slice(-3);
    vivos = juntar(scans);
    if (leitura === 'gravacao') return; // leitura gravada nao muda o mapa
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
  function analisar() {
    const quando = t => new Date(t).toLocaleString('pt-BR', { ...(relogio - t > 432e5 ? { day: '2-digit', month: '2-digit' } : {}), hour: '2-digit', minute: '2-digit' });
    const todos = locais(), antigos = todos.filter(p => p.antigo), ls = todos.filter(p => !p.antigo).map(p => ({ ...p, nome: `${p.nome}, ${quando(p.t)}` }));
    if (vivos.length) ls.push({ nome: 'Aqui, agora', aoVivo: true, maquina, radios: preparar(vivos), x: medicao ? medicao.x : null, y: medicao ? medicao.y : null });
    resultado = D.diagnosticar({ locais: ls, antigos, antenas: P.antenas, paredes: P.paredes, conexao, amostras: leitura === "desligada" ? [] : amostras, eventos, historico, maquina, agora: relogio, nome: nomeRadio, desligada: leitura === "desligada" });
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
  const cv = $('#mapa'), cx = cv.getContext('2d');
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
      const x = (i + .5) * passo / esc_, y = (j + .5) * passo / esc_;
      let s = 0, t = 0, perto = 1e9;
      for (const p of pts) { const d2 = (p.x - x) ** 2 + (p.y - y) ** 2 + .05, k = 1 / d2; s += k * p.v; t += k; perto = Math.min(perto, d2); }
      const c = fx.find(f => s / t >= f[0])[1], o = (j * W + i) * 4, semDado = velhos.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 + .05 < perto), f = semDado ? 1 : Math.sqrt(perto) / alcance;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = f >= 1 ? 0 : 130 * Math.min(1, (1 - f) * 2);
    }
    const t = document.createElement('canvas'); t.width = W; t.height = H; t.getContext('2d').putImageData(img, 0, 0);
    cx.imageSmoothingEnabled = true; cx.drawImage(t, 0, 0, W * passo, H * passo);
  }
  function texto(t, x, y, al) {
    cx.textAlign = al || 'center'; cx.textBaseline = 'middle'; cx.lineWidth = 4; cx.lineJoin = 'round';
    cx.strokeStyle = cor('--sup'); cx.strokeText(t, x, y); cx.fillStyle = cor('--texto'); cx.fillText(t, x, y);
  }
  function pintarMapa() {
    const w = cv.clientWidth, h = Math.round(w * P.proporcao), dpr = devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px'; }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0); esc_ = w / P.larguraM;
    cx.fillStyle = cor('--sup'); cx.fillRect(0, 0, w, h);
    if (imagem) { cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(imagem, 0, 0, w, h); }
    else {
      cx.strokeStyle = cor('--grade'); cx.lineWidth = 1; cx.beginPath();
      const g = P.larguraM > 80 ? 5 : 1;
      for (let m = g; m < P.larguraM; m += g) { const x = Math.round(m * esc_) + .5; cx.moveTo(x, 0); cx.lineTo(x, h); }
      for (let m = g; m * esc_ < h; m += g) { const y = Math.round(m * esc_) + .5; cx.moveTo(0, y); cx.lineTo(w, y); }
      cx.stroke();
    }
    const pts = locais().map(p => ({ ...p, v: valor(p) })).filter(p => p.v != null);
    pintarCalor(pts.filter(p => !p.antigo), pts.filter(p => p.antigo), w, h); // sem cor onde o ponto mais perto e antigo
    cx.lineCap = 'round'; cx.strokeStyle = cor('--parede'); cx.lineWidth = 4;
    const linha = p => { cx.beginPath(); cx.moveTo(p.x1 * esc_, p.y1 * esc_); cx.lineTo(p.x2 * esc_, p.y2 * esc_); cx.stroke(); };
    P.paredes.forEach(linha);
    if (paredeIni && mouse) { cx.setLineDash([6, 6]); linha({ x1: paredeIni.x, y1: paredeIni.y, x2: mouse.x, y2: mouse.y }); cx.setLineDash([]); }
    cx.font = '600 12px "Segoe UI", sans-serif';
    for (const p of pts) {
      const x = p.x * esc_, y = p.y * esc_;
      if (p.antigo) { // vazado e sem valor: nao descreve mais a rede
        cx.beginPath(); cx.arc(x, y, 4.5, 0, 7); cx.fillStyle = cor('--sup'); cx.fill(); cx.lineWidth = 1.5; cx.strokeStyle = cor('--texto2'); cx.stroke();
        continue;
      }
      cx.beginPath(); cx.arc(x, y, 5, 0, 7); cx.fillStyle = cor('--texto'); cx.fill(); cx.lineWidth = 2; cx.strokeStyle = cor('--sup'); cx.stroke();
      texto(camada === 'folga' ? (p.v >= 40 ? 'livre' : Math.round(p.v) + ' dB') : Math.round(p.v), x, y - 15);
    }
    for (const a of P.antenas) {
      const x = a.x * esc_, y = a.y * esc_;
      cx.fillStyle = cor('--acao'); cx.strokeStyle = cor('--sup'); cx.lineWidth = 2;
      cx.beginPath(); cx.roundRect(x - 11, y - 11, 22, 22, 5); cx.fill(); cx.stroke();
      cx.strokeStyle = cor('--acaoTexto'); cx.lineWidth = 1.8;
      for (const r of [4, 8]) { cx.beginPath(); cx.arc(x, y + 5, r, -Math.PI * .78, -Math.PI * .22); cx.stroke(); }
      cx.beginPath(); cx.arc(x, y + 5, 1.6, 0, 7); cx.fillStyle = cor('--acaoTexto'); cx.fill();
      texto(a.nome, x, y + 21);
    }
    if (medicao) {
      const x = medicao.x * esc_, y = medicao.y * esc_;
      cx.strokeStyle = cor('--acao'); cx.lineWidth = 3; cx.beginPath(); cx.arc(x, y, 12, 0, 7); cx.stroke();
    }
    if (!P.pontos.length && !medicao && !P.antenas.length && !imagem) { cx.font = '14px "Segoe UI", sans-serif'; texto('Carregue a planta ou desenhe as paredes.', w / 2, h / 2 - 12); texto('Depois clique onde você está para medir.', w / 2, h / 2 + 12); }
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
    parede: 'Clique no começo e no fim da parede. Esc cancela.', apagar: 'Clique em um ponto, antena ou parede para remover.'
  };
  function pintarMedicao() {
    $('#medindo').hidden = !medicao;
    if (!medicao) return;
    const n = medicao.scans.length, m = n && D.melhor(preparar(juntar(medicao.scans)), '5');
    $('#medNome').textContent = medicao.nome + ':';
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
    analisar(); pintarDiag(); pintarFaixa(); pintarTabelas(); pintarCamadas(); pintarMapa(); pintarLegenda(); pintarMedicao(); pintarGraficos();
    const bl = $("#leitura"); bl.textContent = leitura === "ligada" ? "Parar leitura" : "Iniciar leitura"; bl.className = leitura === "ligada" ? "" : "forte"; bl.hidden = !!DEMO || leitura === "gravacao";
  }
  async function ciclo() {
    let e = null;
    try { e = await api.estado(); falhas = 0; }
    catch (_) { if (++falhas >= 3) avisar('O aplicativo parou de responder. Feche e abra de novo. Os valores abaixo não estão mais atualizados.'); }
    if (e) { try { receber(e); pintarTudo(); } catch (x) { console.error(x); avisar('Erro ao processar a leitura: ' + x.message); } }
    setTimeout(ciclo, 1000);
  }

  // ---------- interacao ----------
  const pos = e => ({ x: e.offsetX / esc_, y: e.offsetY / esc_ });
  const perto = (l, p, px) => l.map(o => [o, Math.hypot(o.x - p.x, o.y - p.y) * esc_]).filter(x => x[1] <= px).sort((a, b) => a[1] - b[1]).map(x => x[0])[0];
  const distParede = (p, w) => { const dx = w.x2 - w.x1, dy = w.y2 - w.y1, t = Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - w.x1 - t * dx, p.y - w.y1 - t * dy) * esc_; };
  function reto(a, b) { // alinha paredes quase retas
    const r = { ...b }; if (Math.abs(b.x - a.x) * esc_ < 10) r.x = a.x; if (Math.abs(b.y - a.y) * esc_ < 10) r.y = a.y; return r;
  }
  cv.addEventListener('click', e => {
    const p = pos(e);
    if (ferramenta === 'medir') iniciarMedicao(p);
    else if (ferramenta === 'antena') abrirAntena(perto(P.antenas, p, 18), p);
    else if (ferramenta === 'parede') {
      if (!paredeIni) paredeIni = p;
      else { const f = reto(paredeIni, p); if (Math.hypot(f.x - paredeIni.x, f.y - paredeIni.y) > .2) { P.paredes.push({ x1: paredeIni.x, y1: paredeIni.y, x2: f.x, y2: f.y }); salvar(); } paredeIni = null; }
    } else {
      const q = perto(P.pontos, p, 14), a = perto(P.antenas, p, 18);
      if (q) P.pontos = P.pontos.filter(x => x !== q);
      else if (a) P.antenas = P.antenas.filter(x => x !== a);
      else P.paredes = P.paredes.filter(w => distParede(p, w) > 8);
      salvar();
    }
    pintarTudo();
  });
  cv.addEventListener('pointermove', e => {
    mouse = pos(e); if (paredeIni) { mouse = reto(paredeIni, mouse); pintarMapa(); }
    const b = $('#dicaMapa'), q = perto(locais(), mouse, 14);
    b.hidden = !q; if (!q) return;
    b.textContent = `${q.nome} (${q.maquina ? q.maquina.fabricante : '?'}, ${hora(q.t)})\n` + (q.antigo ? `Desatualizado: ${q.antigo}\n` : '') + q.radios.filter(r => r.nossa).sort((a, c) => c.rssi - a.rssi).slice(0, 6).map(r => `${nomeRadio(r.id)}: ${dbm(r.rssi)}, canal ${r.canal}`).join('\n');
    b.style.left = Math.max(0, Math.min(e.offsetX + 14, cv.clientWidth - b.offsetWidth)) + 'px'; b.style.top = e.offsetY + 14 + 'px';
  });
  cv.addEventListener('pointerleave', () => { $('#dicaMapa').hidden = true; });
  addEventListener('keydown', e => { if (e.key === 'Escape') { paredeIni = null; pintarMapa(); } });

  function usar(f) {
    ferramenta = f; paredeIni = null;
    document.querySelectorAll('#ferramentas button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === f)); $('#dica').textContent = DICAS[f];
  }
  $('#ferramentas').addEventListener('click', e => { if (e.target.dataset.f) usar(e.target.dataset.f); });
  $('#camada').addEventListener('change', e => { camada = e.target.value; pintarTudo(); });
  $('#verFora').addEventListener('change', pintarTudo);
  $('#medFim').addEventListener('click', () => { concluirMedicao(); pintarTudo(); });
  $('#largura').addEventListener('change', e => {
    const v = +e.target.value; if (!(v >= 3 && v <= 300)) { e.target.value = P.larguraM; return; }
    const k = v / P.larguraM; P.larguraM = v; // mantem tudo no mesmo lugar do desenho
    for (const o of [...P.pontos, ...P.antenas, ...(medicao ? [medicao] : [])]) { o.x *= k; o.y *= k; }
    for (const w of P.paredes) for (const c of ['x1', 'y1', 'x2', 'y2']) w[c] *= k;
    salvar(); pintarTudo();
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
    $('#antRadios').innerHTML = lista.map(r => `<label><input type="checkbox" value="${r.id}" ${sug.includes(r.id) ? 'checked' : ''}><span><b>${r.banda} GHz</b>, canal ${r.canal}, ${r.rssi == null ? '' + (leitura === "desligada" ? "sem leitura" : "fora de alcance") : dbm(r.rssi)}<br><small>${r.id.split('|')[0]}x</small></span></label>`).join('') || '<label>${leitura === "desligada" ? "A leitura está desligada: inicie para ver as antenas daqui." : "Nenhuma antena livre foi ouvida aqui."}</label>';
    $('#dlgAntena').returnValue = ''; $('#dlgAntena').showModal();
  }
  $('#dlgAntena').addEventListener('close', () => {
    const r = $('#dlgAntena').returnValue, a = antEd;
    if (r === 'ok') {
      a.nome = $('#antNome').value.trim() || 'Antena'; a.radios = [...document.querySelectorAll('#antRadios input:checked')].map(i => i.value);
      if (a.novo) { delete a.novo; a.id = novoId(); P.antenas.push(a); }
    } else if (r === 'remover') P.antenas = P.antenas.filter(x => x !== a);
    else return;
    salvar(); pintarTudo();
  });

  function usarImagem(u) { if (!u) { imagem = null; return; } const i = new Image(); i.onload = () => { imagem = i; pintarTudo(); }; i.src = u; }
  $('#planta').addEventListener('click', () => $('#arqPlanta').click());
  $('#arqPlanta').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const b = await createImageBitmap(f), k = Math.min(1, 1800 / b.width), c = document.createElement('canvas');
      c.width = b.width * k; c.height = b.height * k; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
      P.planta = c.toDataURL('image/jpeg', .85); P.proporcao = c.height / c.width; usarImagem(P.planta); salvar();
    } catch (_) { alert('Não consegui abrir essa imagem. Use JPG ou PNG; se a planta for PDF, tire uma captura de tela dela.'); }
  });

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
    concluirMedicao();
    if (!await gravar()) throw new Error(falhaSalvar);
  }
  async function abrirAndar(id) {
    const p = id ? await api.carregar(id) : null;
    if (!await gravar()) throw new Error(falhaSalvar);
    medicao = null; paredeIni = null; camada = '5'; $('#dicaMapa').hidden = true;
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
    P.pontos.push(...n.pontos.filter(p => !tem.has(p.id)).map(p => ({ ...p, x: p.x * k, y: p.y * k })));
    P.ssids = [...new Set([...P.ssids, ...n.ssids])];
    salvar(); pintarTudo();
  }
  // Arquivo vem de fora: confere tudo o que o mapa usa antes de aceitar.
  function conferirMapa(n) {
    const num = (o, ...c) => c.every(k => typeof o[k] === 'number' && isFinite(o[k])), lista = Array.isArray, radio = id => /^[0-9a-f:]{16}\|(5|2\.4|6)$/.test(id);
    const ok = n && n.v === 1 && num(n, 'larguraM', 'proporcao') && n.larguraM > 0 && n.proporcao > 0 && (n.planta == null || /^data:image\//.test(n.planta)) && [n.pontos, n.paredes, n.antenas, n.ssids].every(lista)
      && n.paredes.every(w => num(w, 'x1', 'y1', 'x2', 'y2')) && n.antenas.every(a => num(a, 'x', 'y') && typeof a.nome === 'string' && lista(a.radios) && a.radios.every(radio))
      && n.pontos.every(p => num(p, 'x', 'y', 't') && typeof p.nome === 'string' && lista(p.radios) && p.radios.every(r => radio(r.id) && num(r, 'canal', 'rssi', 'largura') && lista(r.ssids)));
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
  $('#exportar').addEventListener('click', () => {
    const l = localDe(andarId), nome = `${l.nome} - ${l.andares.find(a => a.id === andarId).nome}`.replace(/[\\/:*?"<>|]/g, '_');
    const a = document.createElement('a'), u = URL.createObjectURL(new Blob([JSON.stringify(P)], { type: 'application/json' }));
    a.href = u; a.download = `${nome} ${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000);
  });
  $('#imprimir').addEventListener('click', () => print());
  $('#bvNovo').addEventListener('click', () => abrirNovo(null)); $('#bvImportar').addEventListener('click', () => $('#arqProjeto').click());
  addEventListener('resize', pintarTudo);

  // ---------- janela do aplicativo ----------
  const janela = window.chrome && window.chrome.webview;
  if (janela) janela.addEventListener('message', async e => {
    if (e.data !== 'fechar') return;
    concluirMedicao(); janela.postMessage(await gravar() ? 'gravado' : 'falhou');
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
