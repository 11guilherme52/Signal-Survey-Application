// Tela de revisao da planta: mostra o que foi reconhecido e so entrega ao mapa o que a pessoa aceitar.
(function () {
  'use strict';
  const $ = s => document.querySelector(s), L = window.Planta, dlg = $('#dlgPlanta'), cv = $('#plTela'), cx = cv.getContext('2d');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cor = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), virgula = (v, c) => v.toFixed(c).replace('.', ',');
  let E = null, vez = 0; // E: revisao aberta. vez: descarta leitura que terminou depois de fechar

  async function abrir(arq, op) {
    const v = ++vez; E = null;
    $('#plStatus').textContent = 'Lendo a planta…'; $('#plCorpo').hidden = true; $('#plErro').hidden = true; $('#plOk').disabled = $('#plSoImagem').disabled = true;
    $('#plTitulo').textContent = 'Conferir a planta'; dlg.returnValue = ''; dlg.showModal();
    await new Promise(r => setTimeout(r, 30)); // deixa o aviso aparecer antes do trabalho pesado
    try { const r = await L.ler(arq); if (v !== vez) return; preparar(r, op); }
    catch (x) { if (v !== vez) return; $('#plStatus').textContent = ''; $('#plErro').hidden = false; $('#plErro').textContent = x.message || 'Não consegui ler esse arquivo.'; }
  }
  function preparar(r, op) {
    $('#plPagina').innerHTML = Array.from({ length: r.paginas }, (_, i) => `<option value="${i + 1}">${i + 1} de ${r.paginas}</option>`).join(''); $('#campoPagina').hidden = r.paginas < 2;
    $('#plMinimo').value = .5; $('#plMaterial').innerHTML = '<option value="">Não informado</option>' + Object.entries(window.Diag.MATERIAIS).map(([k, m]) => `<option value="${k}">${m.nome[0].toUpperCase() + m.nome.slice(1)}</option>`).join('');
    $('#campoSubstituir').hidden = !op.temDesenho; $('#plSubstituir').checked = true; $('#plAvisoPontos').hidden = !op.temPontos;
    usarDoc(r.doc, r, op);
  }
  function usarDoc(doc, r, op) {
    E = { doc, r, op, m: 0, origem: doc.origem, camadas: null, fora: [], nomes: [], medida: null, arrasto: null };
    if (doc.camadas) E.camadas = new Set(Object.keys(doc.camadas).filter(c => L.camadaBoa(c, doc.camadas)));
    const esp = L.espessura(linhas(), doc.camadas ? null : doc);
    E.m = doc.escala || (esp ? L.PAREDE_TIPICA / esp : 25 / doc.w);
    $('#campoCamadas').hidden = !doc.camadas || Object.keys(doc.camadas).length < 2;
    if (doc.camadas) $('#plCamadas').innerHTML = Object.entries(doc.camadas).sort((a, b) => a[0].localeCompare(b[0])).map(([c, n]) => `<label><input type="checkbox" value="${esc(c)}" ${E.camadas.has(c) ? 'checked' : ''}> ${esc(c)} <small>${n}</small></label>`).join('');
    $('#plStatus').textContent = ''; $('#plCorpo').hidden = false; $('#plOk').disabled = $('#plSoImagem').disabled = false;
    recalcular();
  }
  const linhas = () => E.camadas ? E.doc.linhas.filter(s => E.camadas.has(s.c)) : E.doc.linhas;
  // As removidas ficam guardadas pelo lugar no desenho: continuam removidas mesmo se a escala mudar e a parede for refeita.
  const noDesenho = w => ({ x1: w.x1 / E.m, y1: w.y1 / E.m, x2: w.x2 / E.m, y2: w.y2 / E.m });
  const mesma = (a, b) => { const la = Math.hypot(a.x2 - a.x1, a.y2 - a.y1), lb = Math.hypot(b.x2 - b.x1, b.y2 - b.y1), cruz = Math.abs((a.x2 - a.x1) * (b.y2 - b.y1) - (a.y2 - a.y1) * (b.x2 - b.x1)); return cruz < la * lb * .1 && L.distSeg((a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2, b) < Math.max(E.doc.w, E.doc.h) * .004; };
  const removida = w => { const d = noDesenho(w); return E.fora.some(f => mesma(d, f)); };
  const ativas = () => E.paredes.filter(w => !removida(w));

  function recalcular() {
    const m = E.m, q = L.paredes(linhas(), m, { minimo: +$('#plMinimo').value, moldura: E.doc.camadas ? null : E.doc });
    E.paredes = q.paredes; E.linhaUnica = q.linhaUnica; E.base = null;
    E.predio = E.paredes.length ? L.limites(E.paredes.map(w => ({ x1: w.x1 / m, y1: w.y1 / m, x2: w.x2 / m, y2: w.y2 / m }))) : { x: 0, y: 0, w: E.doc.w, h: E.doc.h };
    refazerSalas(); mostrar();
  }
  function refazerSalas() {
    const m = E.m; E.salas = L.salas(ativas(), E.doc.textos.map(t => ({ ...t, x: t.x * m, y: t.y * m, h: t.h * m })));
    for (const s of E.salas) { const n = E.nomes.find(q => window.Diag.dentro({ x: q.x * m, y: q.y * m }, s.pts)); if (n) s.nome = n.nome; }
  }
  // Recorte: o predio com 1 m de folga, ou a folha toda.
  function recorte() {
    if (!$('#plRecortar').checked || !E.paredes.length) return { x: 0, y: 0, w: E.doc.w, h: E.doc.h };
    const f = Math.min(1 / E.m, E.predio.w * .1), p = E.predio, x = p.x - f, y = p.y - f, r = { x, y, w: p.w + 2 * f, h: p.h + 2 * f };
    if (E.doc.camadas) return r; // no CAD nao ha borda de folha
    r.x = Math.max(0, x); r.y = Math.max(0, y); r.w = Math.min(E.doc.w, x + p.w + 2 * f) - r.x; r.h = Math.min(E.doc.h, y + p.h + 2 * f) - r.y; return r;
  }
  const ORIGEM = {
    arquivo: d => `Medidas do próprio arquivo, em ${d.unidade}.`, deduzida: d => `O arquivo não diz a unidade certa; pelas paredes, parece estar em ${d.unidade}. Confira a largura.`,
    escrita: d => `Escala 1:${d.razao}, escrita na planta. Se o PDF foi reduzido para caber na folha, corrija a largura.`,
    estimada: () => 'Escala só estimada pela espessura das paredes: pode errar bastante. Informe a largura ou meça um trecho conhecido.', informada: () => 'Escala informada por você.'
  };
  function mostrar() {
    const n = ativas().length, o = $('#plOrigem'); o.textContent = ORIGEM[E.origem](E.doc); o.className = E.origem === 'estimada' || E.origem === 'deduzida' ? 'alerta' : 'nota';
    if (document.activeElement !== $('#plLargura')) $('#plLargura').value = +(E.predio.w * E.m).toFixed(2);
    $('#plRotLargura').textContent = E.paredes.length ? 'Largura do prédio, de parede a parede' : 'Largura do desenho';
    $('#plResumo').textContent = !E.paredes.length ? 'Nenhuma parede reconhecida. Dá para usar só a imagem e desenhar as paredes no mapa.' : `${n} parede(s) reconhecida(s)${E.paredes.length - n ? `, ${E.paredes.length - n} removida(s)` : ''}.${E.linhaUnica ? ' O desenho não tem paredes com espessura: cada linha longa virou uma parede. Confira com atenção.' : ''}${E.doc.foto ? ' Em imagem, só paredes retas na horizontal e na vertical são reconhecidas, e os nomes precisam ser digitados.' : ''}`;
    $('#campoSalas').hidden = !E.salas.length; $('#plRotSalas').textContent = `Salas (${E.salas.filter(s => s.nome).length} com nome, ${E.salas.length - E.salas.filter(s => s.nome).length} sem)`;
    $('#plSalas').innerHTML = E.salas.map((s, i) => `<label><b>${i + 1}</b><input data-i="${i}" maxlength="40" value="${esc(s.nome)}" placeholder="sem nome: não entra"><small>${s.area.toFixed(0)} m²</small></label>`).join('');
    $('#plOk').textContent = E.paredes.length ? 'Aplicar ao mapa' : 'Usar a imagem'; $('#plSoImagem').hidden = !E.paredes.length;
    pintar();
  }
  function pintar() {
    if (!E || !E.paredes) return;
    const r = recorte(), W = cv.parentElement.clientWidth, alto = Math.max(260, innerHeight * .62), k = Math.min(W / r.w, alto / r.h), w = Math.round(r.w * k), h = Math.round(r.h * k), dpr = devicePixelRatio || 1;
    if (!E.base || E.base.width !== Math.round(w * dpr) || E.base._r !== JSON.stringify(r)) { const b = document.createElement('canvas'); b.width = Math.round(w * dpr); b.height = Math.round(h * dpr); E.doc.desenhar(b.getContext('2d'), r, b.width); b._r = JSON.stringify(r); E.base = b; }
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px'; E.v = { k, r };
    cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.drawImage(E.base, 0, 0, w, h); cx.fillStyle = 'rgb(255 255 255 / .45)'; cx.fillRect(0, 0, w, h);
    const X = x => (x / E.m - r.x) * k, Y = y => (y / E.m - r.y) * k;
    E.salas.forEach((s, i) => {
      cx.beginPath(); s.pts.forEach((q, j) => j ? cx.lineTo(X(q.x), Y(q.y)) : cx.moveTo(X(q.x), Y(q.y))); cx.closePath(); cx.fillStyle = s.nome ? 'rgb(37 125 224 / .16)' : 'rgb(120 130 135 / .12)'; cx.fill();
      const x = X(s.pts.reduce((a, q) => a + q.x, 0) / s.pts.length), y = Y(s.pts.reduce((a, q) => a + q.y, 0) / s.pts.length) + 14, t = `${i + 1}${s.nome ? ' ' + s.nome : ''}`;
      cx.font = '600 12px "Segoe UI", sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.lineWidth = 4; cx.lineJoin = 'round'; cx.strokeStyle = '#fff'; cx.strokeText(t, x, y); cx.fillStyle = '#174a8c'; cx.fillText(t, x, y);
    });
    cx.lineCap = 'round';
    for (const p of E.paredes) { const f = removida(p); cx.strokeStyle = f ? '#dc3c3d' : '#175c69'; cx.lineWidth = f ? 1.5 : 4; cx.setLineDash(f ? [5, 5] : []); cx.beginPath(); cx.moveTo(X(p.x1), Y(p.y1)); cx.lineTo(X(p.x2), Y(p.y2)); cx.stroke(); }
    cx.setLineDash([]);
    const a = E.arrasto; if (a && a.moveu) { cx.strokeStyle = '#dc3c3d'; cx.lineWidth = 1.5; cx.fillStyle = 'rgb(220 60 61 / .12)'; cx.fillRect(a.x, a.y, a.x2 - a.x, a.y2 - a.y); cx.strokeRect(a.x, a.y, a.x2 - a.x, a.y2 - a.y); }
    if (E.medida) { cx.fillStyle = cx.strokeStyle = '#c2410c'; cx.lineWidth = 3; const p = E.medida.map(q => [(q.x - r.x) * k, (q.y - r.y) * k]); for (const [x, y] of p) { cx.beginPath(); cx.arc(x, y, 5, 0, 7); cx.fill(); } if (p.length > 1) { cx.beginPath(); cx.moveTo(...p[0]); cx.lineTo(...p[1]); cx.stroke(); } }
  }

  // ---------- desenho: clicar tira ou devolve a parede; arrastar tira todas da area ----------
  const un = (x, y) => ({ x: x / E.v.k + E.v.r.x, y: y / E.v.k + E.v.r.y });
  cv.addEventListener('pointerdown', e => { if (!E || e.button) return; E.arrasto = { x: e.offsetX, y: e.offsetY }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { const a = E && E.arrasto; if (!a || E.medida) return; a.x2 = e.offsetX; a.y2 = e.offsetY; if (Math.hypot(a.x2 - a.x, a.y2 - a.y) > 5) a.moveu = true; if (a.moveu) pintar(); });
  cv.addEventListener('pointercancel', () => { if (E) { E.arrasto = null; pintar(); } });
  cv.addEventListener('pointerup', e => {
    const a = E && E.arrasto; if (!a) return; E.arrasto = null; const p = un(e.offsetX, e.offsetY), m = E.m;
    if (E.medida) { if (E.medida.length > 1) E.medida = []; E.medida.push(p); $('#plDistancia').hidden = E.medida.length < 2; if (E.medida.length > 1) $('#plMetros').focus(); pintar(); return; }
    if (a.moveu) {
      const q = un(a.x, a.y), x0 = Math.min(p.x, q.x) * m, x1 = Math.max(p.x, q.x) * m, y0 = Math.min(p.y, q.y) * m, y1 = Math.max(p.y, q.y) * m;
      for (const w of E.paredes) if (Math.min(w.x1, w.x2) >= x0 && Math.max(w.x1, w.x2) <= x1 && Math.min(w.y1, w.y2) >= y0 && Math.max(w.y1, w.y2) <= y1) if (!removida(w)) E.fora.push(noDesenho(w));
    } else {
      const w = E.paredes.map(w => [w, L.distSeg(p.x * m, p.y * m, w) / m * E.v.k]).filter(x => x[1] <= 9).sort((x, y) => x[1] - y[1])[0];
      if (!w) { const i = E.salas.findIndex(s => window.Diag.dentro({ x: p.x * m, y: p.y * m }, s.pts)), c = i >= 0 && $(`#plSalas [data-i="${i}"]`); if (c) { c.focus(); c.select(); } return; }
      const d = noDesenho(w[0]); if (removida(w[0])) E.fora = E.fora.filter(f => !mesma(d, f)); else E.fora.push(d);
    }
    refazerSalas(); mostrar();
  });

  // ---------- controles ----------
  function novaEscala(m) { if (!(m > 0) || !isFinite(m)) return; E.m = m; E.origem = 'informada'; recalcular(); }
  $('#plLargura').addEventListener('change', e => { const v = +e.target.value; if (E && v >= 3 && v <= 280) { e.target.blur(); novaEscala(v / E.predio.w); } $('#plLargura').value = +(E.predio.w * E.m).toFixed(2); });
  $('#plMedir').addEventListener('click', () => { E.medida = E.medida ? null : []; $('#plMedir').setAttribute('aria-pressed', !!E.medida); $('#plDistancia').hidden = true; $('#plAjudaMedir').hidden = !E.medida; pintar(); });
  $('#plUsarMedida').addEventListener('click', () => {
    const v = +$('#plMetros').value, [a, b] = E.medida || [], d = b && Math.hypot(a.x - b.x, a.y - b.y); if (!(v > 0) || !d) return;
    E.medida = null; $('#plMedir').setAttribute('aria-pressed', false); $('#plDistancia').hidden = $('#plAjudaMedir').hidden = true; $('#plMetros').value = ''; novaEscala(v / d);
  });
  $('#plMinimo').addEventListener('input', () => { if (E) recalcular(); }); $('#plRecortar').addEventListener('change', pintar);
  $('#plCamadas').addEventListener('change', e => { if (e.target.checked) E.camadas.add(e.target.value); else E.camadas.delete(e.target.value); recalcular(); });
  $('#plSalas').addEventListener('change', e => {
    const s = E.salas[+e.target.dataset.i]; if (!s) return; s.nome = e.target.value.trim();
    // Um ponto garantidamente dentro da sala identifica o nome digitado se ela for refeita.
    const q = interno(s.pts); E.nomes = E.nomes.filter(n => !window.Diag.dentro({ x: n.x * E.m, y: n.y * E.m }, s.pts)); E.nomes.push({ x: q.x / E.m, y: q.y / E.m, nome: s.nome });
    $('#plRotSalas').textContent = `Salas (${E.salas.filter(x => x.nome).length} com nome, ${E.salas.filter(x => !x.nome).length} sem)`; pintar();
  });
  function interno(pts) {
    const ys = pts.map(p => p.y), y = (Math.min(...ys) + Math.max(...ys)) / 2 + .013, xs = [];
    pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; if ((a.y > y) !== (b.y > y)) xs.push(a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)); }); xs.sort((a, b) => a - b);
    let m = [xs[0], xs[1]]; for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > m[1] - m[0]) m = [xs[i], xs[i + 1]];
    return { x: (m[0] + m[1]) / 2, y };
  }
  $('#plPagina').addEventListener('change', async e => {
    const v = ++vez, { r, op } = E; $('#plStatus').textContent = 'Lendo a página…'; $('#plOk').disabled = $('#plSoImagem').disabled = true;
    try { const d = await r.ler(+e.target.value); if (v === vez) usarDoc(d, r, op); } catch (x) { if (v === vez) { $('#plStatus').textContent = ''; $('#plErro').hidden = false; $('#plErro').textContent = x.message; } }
  });
  dlg.addEventListener('keydown', e => { if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return; e.preventDefault(); if (e.target.id === 'plMetros') $('#plUsarMedida').click(); else e.target.blur(); }); // Enter confirma o campo, nao a tela
  addEventListener('resize', () => { if (dlg.open) pintar(); });

  dlg.addEventListener('close', () => {
    if (dlg.open) return; // ja abriu outra planta
    const e = E, r = dlg.returnValue; vez++; E = null; if (!e || (r !== 'ok' && r !== 'imagem')) return;
    E = e; const rc = recorte(), at = ativas(); E = null;
    const m = e.m, c = document.createElement('canvas'), larg = Math.round(Math.min(2200, 2200 * rc.w / Math.max(rc.w, rc.h * 1.2))); c.width = larg; c.height = Math.round(larg * rc.h / rc.w);
    e.doc.desenhar(c.getContext('2d'), rc, larg);
    const x = v => +(v - rc.x * m).toFixed(3), y = v => +(v - rc.y * m).toFixed(3), mat = $('#plMaterial').value;
    e.op.aplicar({ planta: c.toDataURL('image/jpeg', .85), larguraM: +(rc.w * m).toFixed(2), proporcao: c.height / c.width, substituir: $('#plSubstituir').checked,
      paredes: r === 'imagem' ? [] : at.map(w => ({ x1: x(w.x1), y1: y(w.y1), x2: x(w.x2), y2: y(w.y2), ...(mat ? { material: mat } : {}) })),
      salas: r === 'imagem' ? [] : e.salas.filter(s => s.nome).map(s => ({ nome: s.nome, pts: s.pts.map(q => ({ x: x(q.x), y: y(q.y) })) })) });
  });
  window.Importador = { abrir };
})();
