// Le plantas (DXF, PDF e imagem) e propoe paredes e salas. So propoe: quem decide e a pessoa, na revisao.
// Desenho lido: { w, h, linhas: [{x1,y1,x2,y2,c,curva}], textos: [{t,x,y,h}], camadas, escala, origem, desenhar(ctx, recorte, largura) }.
// Coordenadas em unidades do arquivo, com y para baixo; escala = metros por unidade, ou null.
(function () {
  'use strict';
  const PAREDE_TIPICA = .15, MAX_LINHAS = 150000; // metros; linhas
  const erro = m => { throw new Error(m); };

  // ---------- DXF ----------
  const UNIDADES = { 1: .0254, 2: .3048, 4: .001, 5: .01, 6: 1, 14: .1 }, NOME_UN = { .0254: 'polegadas', .3048: 'pés', .001: 'milímetros', .01: 'centímetros', 1: 'metros', .1: 'decímetros' };
  function lerDxf(buf) {
    const b = new Uint8Array(buf), ini = String.fromCharCode(...b.slice(0, 22));
    if (/^AC10\d\d/.test(ini)) erro('Este arquivo é DWG. No CAD, use "Salvar como" e escolha DXF; ou exporte em PDF.');
    if (ini.startsWith('AutoCAD Binary DXF')) erro('Este DXF é binário. No CAD, salve como DXF em texto (ASCII).');
    let txt = new TextDecoder('utf-8').decode(b);
    if (txt.includes('\ufffd')) txt = new TextDecoder('windows-1252').decode(b); // CAD antigo
    const l = txt.split(/\r\n|\r|\n/), g = [];
    for (let i = 0; i + 1 < l.length; i += 2) g.push([+l[i], l[i + 1].trim()]);
    if (!g.some(x => x[0] === 0 && x[1] === 'SECTION')) erro('Esse arquivo não é um DXF válido.');
    let i = 0, unidade = 0; const blocos = {}, ocultas = new Set(); let ents = [];
    const ate0 = () => { const c = []; while (i < g.length && g[i][0] !== 0) c.push(g[i++]); return c; };
    function entidades(fim) { // le ate fim (ENDSEC ou ENDBLK)
      const s = [];
      while (i < g.length && !(g[i][0] === 0 && g[i][1] === fim)) {
        if (g[i][0] !== 0) { i++; continue; }
        const tipo = g[i++][1], e = { tipo, c: ate0() };
        if (tipo === 'VERTEX' && s.length && s[s.length - 1].tipo === 'POLYLINE') s[s.length - 1].v.push(e.c);
        else if (tipo !== 'SEQEND') { if (tipo === 'POLYLINE') e.v = []; s.push(e); }
      }
      return s;
    }
    while (i < g.length) {
      if (!(g[i][0] === 0 && g[i][1] === 'SECTION')) { i++; continue; }
      const nome = (g[++i] || [])[1]; i++;
      if (nome === 'HEADER') { for (; i < g.length && g[i][0] !== 0; i++) if (g[i][1] === '$INSUNITS') unidade = +g[i + 1][1]; }
      else if (nome === 'TABLES') { while (i < g.length && !(g[i][0] === 0 && g[i][1] === 'ENDSEC')) { const t = g[i][0] === 0 && g[i][1]; i++; if (t === 'LAYER') { const c = ate0(), v = k => (c.find(x => x[0] === k) || [])[1]; if ((+v(70) & 1) || +v(62) < 0) ocultas.add(v(2)); } } }
      else if (nome === 'BLOCKS') {
        while (i < g.length && !(g[i][0] === 0 && g[i][1] === 'ENDSEC')) {
          if (!(g[i][0] === 0 && g[i][1] === 'BLOCK')) { i++; continue; }
          i++; const c = ate0(), v = (k, d) => { const x = c.find(y => y[0] === k); return x ? x[1] : d; };
          blocos[v(2, '').toUpperCase()] = { x: +v(10, 0), y: +v(20, 0), ents: entidades('ENDBLK') };
        }
      } else if (nome === 'ENTITIES') ents = ents.concat(entidades('ENDSEC'));
    }

    const linhas = [], textos = [];
    const por = (m, x1, y1, x2, y2, c, curva) => {
      const X = (x, y) => m[0] * x + m[2] * y + m[4], Y = (x, y) => m[1] * x + m[3] * y + m[5], s = { x1: X(x1, y1), y1: Y(x1, y1), x2: X(x2, y2), y2: Y(x2, y2), c, curva: !!curva };
      if ([s.x1, s.y1, s.x2, s.y2].every(isFinite)) linhas.push(s);
      if (linhas.length > MAX_LINHAS) erro('Este desenho é grande demais. No CAD, salve só o piso que interessa.');
    };
    const arco = (m, cx, cy, r, a0, a1, c) => { const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / .3)); for (let k = 0; k < n; k++) { const p = a0 + (a1 - a0) * k / n, q = a0 + (a1 - a0) * (k + 1) / n; por(m, cx + r * Math.cos(p), cy + r * Math.sin(p), cx + r * Math.cos(q), cy + r * Math.sin(q), c, true); } };
    const mult = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    const limpo = t => t.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\[ACcFfHhQTWp][^;]*;/g, '').replace(/\\[LlOoKk~]/g, '').replace(/[{}]/g, '').replace(/%%[cdpuoCDPUO]/g, '').replace(/\s+/g, ' ').trim();
    function texto(m, e, v, c) {
      const mt = e.tipo === 'MTEXT', bruto = e.c.filter(x => x[0] === 3 || x[0] === 1).sort((a, b) => b[0] - a[0]).map(x => x[1]).join(''), ls = (mt ? bruto.split(/\\P/) : [bruto]).map(limpo), t = ls.reduce((a, b) => b.length > a.length ? b : a, '');
      if (!t) return;
      const h = v(40, 1), larg = t.length * h * .7, alinhado = !mt && (v(72, 0) || v(73, 0)), a = v(50, 0) * Math.PI / 180;
      let x = alinhado ? v(11, v(10, 0)) : v(10, 0), y = alinhado ? v(21, v(20, 0)) : v(20, 0), dx = 0, dy = 0;
      if (mt) { const p = v(71, 1); dx = [larg / 2, 0, -larg / 2][(p - 1) % 3]; const n = ls.length, alto = 1.67 * h * (n - 1) + h; dy = [-h / 2, alto / 2 - h / 2, alto - h / 2][Math.floor((p - 1) / 3)]; }
      else { const k = v(72, 0); dx = k === 0 || k === 3 || k === 5 ? larg / 2 : k === 2 ? -larg / 2 : 0; dy = [h / 2, h / 2, 0, -h / 2][v(73, 0)] || 0; if (k === 4) dy = 0; }
      x += dx * Math.cos(a) - dy * Math.sin(a); y += dx * Math.sin(a) + dy * Math.cos(a);
      ls.forEach((s, i) => { // cada linha do texto separada: nome em cima, area embaixo
        const X = x + 1.67 * h * i * Math.sin(a), Y = y - 1.67 * h * i * Math.cos(a);
        if (s) textos.push({ t: s, x: m[0] * X + m[2] * Y + m[4], y: m[1] * X + m[3] * Y + m[5], h: h * Math.hypot(m[2], m[3]), c });
      });
    }
    function andar(es, m, camadaPai, nivel) {
      for (const e of es) {
        const n = k => { const x = e.c.find(y => y[0] === k); return x ? x[1] : null; }, v = (k, d) => { const x = n(k); return x == null || !isFinite(+x) ? d : +x; };
        let c = n(8) || '0'; if (c === '0' && camadaPai) c = camadaPai;
        if (ocultas.has(c) || v(67, 0) === 1 || v(60, 0) === 1) continue; // camada desligada, folha de impressao ou invisivel
        const M = v(230, 1) < 0 ? mult(m, [-1, 0, 0, 1, 0, 0]) : m;
        if (e.tipo === 'LINE') por(m, v(10, 0), v(20, 0), v(11, 0), v(21, 0), c);
        else if (e.tipo === 'ARC') { const a = v(50, 0) * Math.PI / 180; let f = v(51, 360) * Math.PI / 180; if (f <= a) f += 2 * Math.PI; arco(M, v(10, 0), v(20, 0), v(40, 0), a, f, c); }
        else if (e.tipo === 'CIRCLE') arco(M, v(10, 0), v(20, 0), v(40, 0), 0, 2 * Math.PI, c);
        else if (e.tipo === 'LWPOLYLINE' || e.tipo === 'POLYLINE') {
          const p = [];
          if (e.v) for (const q of e.v) { const k = (z, d) => { const x = q.find(y => y[0] === z); return x ? +x[1] : d; }; if (!(k(70, 0) & 16)) p.push({ x: k(10, 0), y: k(20, 0), b: k(42, 0) }); }
          else for (const [k, z] of e.c) { if (k === 10) p.push({ x: +z, y: 0, b: 0 }); else if (k === 20 && p.length) p[p.length - 1].y = +z; else if (k === 42 && p.length) p[p.length - 1].b = +z; }
          const fecha = v(70, 0) & 1;
          for (let k = 0; k + (fecha ? 0 : 1) < p.length; k++) {
            const a = p[k], b = p[(k + 1) % p.length];
            if (!a.b) { por(M, a.x, a.y, b.x, b.y, c); continue; }
            const d = Math.hypot(b.x - a.x, b.y - a.y), t = 4 * Math.atan(a.b), r = d / 2 / Math.sin(t / 2), ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2 - t / 2, cx = a.x + r * Math.cos(ang), cy = a.y + r * Math.sin(ang), a0 = Math.atan2(a.y - cy, a.x - cx);
            if (d) arco(M, cx, cy, Math.abs(r), a0, a0 + t, c);
          }
        } else if (e.tipo === 'TEXT' || e.tipo === 'MTEXT' || e.tipo === 'ATTRIB') texto(m, e, v, c);
        else if (e.tipo === 'INSERT' && nivel < 12) {
          const bl = blocos[(n(2) || '').toUpperCase()]; if (!bl) continue;
          const a = v(50, 0) * Math.PI / 180, sx = v(41, 1), sy = v(42, 1), co = Math.cos(a), si = Math.sin(a);
          andar(bl.ents, mult(mult(M, [co * sx, si * sx, -si * sy, co * sy, v(10, 0), v(20, 0)]), [1, 0, 0, 1, -bl.x, -bl.y]), c, nivel + 1);
        }
      }
    }
    andar(ents, [1, 0, 0, 1, 0, 0], null, 0);
    if (!linhas.length) erro('Não encontrei linhas neste DXF.');
    // Origem no canto de cima, y para baixo.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of linhas) { x0 = Math.min(x0, s.x1, s.x2); x1 = Math.max(x1, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2); y1 = Math.max(y1, s.y1, s.y2); }
    if (!(x1 > x0 && y1 > y0)) erro('Não encontrei uma planta neste DXF.');
    for (const s of linhas) { s.x1 -= x0; s.x2 -= x0; s.y1 = y1 - s.y1; s.y2 = y1 - s.y2; } for (const t of textos) { t.x -= x0; t.y = y1 - t.y; }
    const w = x1 - x0, h = y1 - y0, camadas = {}; for (const s of linhas) camadas[s.c] = (camadas[s.c] || 0) + 1;
    const doc = { w, h, linhas, textos, camadas, escala: null, origem: 'estimada', desenhar: (cx, r, larg, ativa) => desenharLinhas(cx, linhas.filter(s => !ativa || ativa(s.c)), textos.filter(t => !ativa || ativa(t.c)), r, larg) };
    // A unidade gravada costuma estar errada: so vale se as paredes ficarem com espessura de parede.
    const e = espessura(linhas.filter(s => camadaBoa(s.c, camadas))), cabe = u => u && Math.max(w, h) * u >= 3 && Math.max(w, h) * u <= 2000 && (!e || (e * u >= .04 && e * u <= .5)), dita = UNIDADES[unidade];
    const u = cabe(dita) ? dita : [1, .01, .001].filter(cabe).sort((a, b) => Math.abs(Math.log(e * a / PAREDE_TIPICA)) - Math.abs(Math.log(e * b / PAREDE_TIPICA)))[0];
    if (u) { doc.escala = u; doc.origem = u === dita ? 'arquivo' : 'deduzida'; doc.unidade = NOME_UN[u]; }
    return doc;
  }
  function desenharLinhas(cx, linhas, textos, r, larg) {
    const k = larg / r.w; cx.fillStyle = '#fff'; cx.fillRect(0, 0, larg, r.h * k);
    cx.strokeStyle = '#555'; cx.lineWidth = Math.max(1, larg / 1400); cx.beginPath();
    for (const s of linhas) { cx.moveTo((s.x1 - r.x) * k, (s.y1 - r.y) * k); cx.lineTo((s.x2 - r.x) * k, (s.y2 - r.y) * k); }
    cx.stroke(); cx.fillStyle = '#777'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    for (const t of textos) { const h = t.h * k; if (h < 5 || h > larg / 8) continue; cx.font = `${h}px "Segoe UI", sans-serif`; cx.fillText(t.t, (t.x - r.x) * k, (t.y - r.y) * k); }
  }

  // ---------- PDF ----------
  async function abrirPdf(buf) {
    // O leitor roda na propria pagina (sem Worker): a janela do aplicativo entrega os arquivos so para ela.
    globalThis.pdfjsWorker = globalThis.pdfjsWorker || await import('./pdf.worker.js');
    const lib = await import('./pdf.js');
    try { const pdf = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useWorkerFetch: false, verbosity: 0 }).promise; return { paginas: pdf.numPages, ler: n => lerPagina(lib, pdf, n) }; }
    catch (x) { erro(x && x.name === 'PasswordException' ? 'Este PDF tem senha. Salve uma cópia sem senha.' : 'Não consegui abrir este PDF. Ele pode estar danificado.'); }
  }
  async function lerPagina(lib, pdf, n) {
    const pg = await pdf.getPage(n), vp = pg.getViewport({ scale: 1 }), U = lib.Util, O = lib.OPS, linhas = [], textos = [];
    const pintar = async larg => { const v = pg.getViewport({ scale: larg / vp.width }), c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height); await pg.render({ canvasContext: c.getContext('2d'), viewport: v, background: '#fff' }).promise; return c; };
    const ol = await pg.getOperatorList(), pilha = []; let m = vp.transform, caminho = [];
    const TRACA = new Set([O.stroke, O.closeStroke, O.fill, O.eoFill, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke]);
    for (let i = 0; i < ol.fnArray.length; i++) {
      const f = ol.fnArray[i], a = ol.argsArray[i];
      if (f === O.save) pilha.push(m); else if (f === O.restore) m = pilha.pop() || m;
      else if (f === O.transform) m = U.transform(m, a);
      else if (f === O.paintFormXObjectBegin) { pilha.push(m); if (a[0]) m = U.transform(m, a[0]); } else if (f === O.paintFormXObjectEnd) m = pilha.pop() || m;
      else if (f === O.constructPath) {
        const v = a[1]; let k = 0, x = 0, y = 0, sx = 0, sy = 0;
        const reta = (X, Y, curva) => { const p = U.applyTransform([x, y], m), q = U.applyTransform([X, Y], m); caminho.push({ x1: p[0], y1: p[1], x2: q[0], y2: q[1], c: '', curva }); x = X; y = Y; };
        for (const op of a[0]) {
          if (op === O.moveTo) { x = sx = v[k++]; y = sy = v[k++]; }
          else if (op === O.lineTo) reta(v[k++], v[k++]);
          else if (op === O.curveTo) { k += 4; reta(v[k++], v[k++], true); }
          else if (op === O.curveTo2 || op === O.curveTo3) { k += 2; reta(v[k++], v[k++], true); }
          else if (op === O.closePath) reta(sx, sy);
          else if (op === O.rectangle) { const X = v[k++], Y = v[k++], w = v[k++], h = v[k++]; x = sx = X; y = sy = Y; reta(X + w, Y); reta(X + w, Y + h); reta(X, Y + h); reta(X, Y); }
        }
      } else if (TRACA.has(f)) { for (const s of caminho) linhas.push(s); caminho = []; if (linhas.length > MAX_LINHAS) erro('Esta página tem desenho demais. Exporte só o piso que interessa.'); }
      else if (f === O.endPath) caminho = []; // so recorte: nao aparece no papel
    }
    const tc = await pg.getTextContent();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const t = U.transform(vp.transform, it.transform), h = Math.hypot(t[2], t[3]) || 1, a = Math.atan2(t[1], t[0]), w = it.width, x = t[4] + Math.cos(a) * w / 2 + Math.sin(a) * h * .35, y = t[5] + Math.sin(a) * w / 2 - Math.cos(a) * h * .35, u = textos[textos.length - 1];
      // O PDF quebra a frase em pedacos: junta os que seguem na mesma linha.
      if (u && Math.abs(u.a - a) < .02 && Math.abs(a) < .02 && Math.abs(u.y - y) < h * .3 && Math.abs(u.h - h) < h * .2 && x - w / 2 - u.fim < h * .7 && x - w / 2 - u.fim > -h * .3) { u.t += (x - w / 2 - u.fim > h * .12 && !/\s$/.test(u.t) ? ' ' : '') + it.str; u.fim = x + w / 2; u.x = (u.ini + u.fim) / 2; }
      else textos.push({ t: it.str, x, y, h, a, ini: x - w / 2, fim: x + w / 2, c: '' });
    }
    for (const t of textos) t.t = t.t.replace(/\s+/g, ' ').trim();
    const doc = { w: vp.width, h: vp.height, linhas, textos, camadas: null, escala: null, origem: 'estimada' };
    const grande = await pintar(Math.min(3200, Math.max(1600, Math.sqrt(9e6 * vp.width / vp.height)))), kk = grande.width / vp.width;
    doc.desenhar = (cx, r, larg) => { cx.fillStyle = '#fff'; cx.fillRect(0, 0, larg, r.h * larg / r.w); cx.drawImage(grande, r.x * kk, r.y * kk, r.w * kk, r.h * kk, 0, 0, larg, r.h * larg / r.w); };
    if (linhas.filter(s => !s.curva).length < 30) { // pagina digitalizada: o desenho e uma foto
      const c = await pintar(1800), k = vp.width / c.width; doc.foto = true;
      doc.linhas = vetorizar(c.getContext('2d').getImageData(0, 0, c.width, c.height)).map(s => ({ x1: s.x1 * k, y1: s.y1 * k, x2: s.x2 * k, y2: s.y2 * k, c: '' }));
    }
    const es = [...new Set(textos.flatMap(t => [...t.t.matchAll(/(?:^|[^\d])1\s*[:\/]\s*(\d{2,4})(?!\d)/g)].map(x => +x[1])).filter(x => x >= 20 && x <= 2000))];
    if (es.length === 1) { doc.escala = es[0] * .0254 / 72; doc.origem = 'escrita'; doc.razao = es[0]; }
    return doc;
  }

  // ---------- imagem ----------
  async function lerImagem(arq) {
    let b; try { b = await createImageBitmap(arq); } catch (_) { erro('Não consegui abrir essa imagem. Use JPG ou PNG.'); }
    const k = Math.min(1, 1800 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
    return { w: c.width, h: c.height, linhas: vetorizar(g.getImageData(0, 0, c.width, c.height)), textos: [], camadas: null, foto: true, escala: null, origem: 'estimada',
      desenhar: (cx, r, larg) => { cx.fillStyle = '#fff'; cx.fillRect(0, 0, larg, r.h * larg / r.w); cx.drawImage(b, r.x / k, r.y / k, r.w / k, r.h / k, 0, 0, larg, r.h * larg / r.w); } };
  }
  // Transforma os tracos retos da imagem em linhas. Parede cheia vira as duas faces, como no CAD.
  function vetorizar(img) {
    const W = img.width, H = img.height, d = img.data, cinza = new Uint8Array(W * H), soma = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, v = (d[o] * 3 + d[o + 1] * 6 + d[o + 2]) / 10; cinza[y * W + x] = v; s += v; soma[(y + 1) * (W + 1) + x + 1] = soma[y * (W + 1) + x + 1] + s; } }
    // Limiar local: aguenta foto com sombra.
    const R = Math.round(Math.max(W, H) / 24), tinta = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = Math.max(0, x - R), b = Math.min(W, x + R), c = Math.max(0, y - R), e = Math.min(H, y + R), m = (soma[e * (W + 1) + b] - soma[c * (W + 1) + b] - soma[e * (W + 1) + a] + soma[c * (W + 1) + a]) / ((b - a) * (e - c));
      tinta[y * W + x] = cinza[y * W + x] < m * .82 - 4 ? 1 : 0;
    }
    const L = Math.max(14, Math.round(Math.max(W, H) * .014)), saida = [];
    const passar = (n, m, le, por) => { // n linhas de m pixels
      let abertos = [];
      const fechar = r => { const t = r.y1 - r.y0 + 1, a = r.a / t, b = r.b / t; if (t >= 4) { por(a, r.y0, b, r.y0); por(a, r.y1 + 1, b, r.y1 + 1); } else por(a, (r.y0 + r.y1 + 1) / 2, b, (r.y0 + r.y1 + 1) / 2); };
      for (let y = 0; y < n; y++) {
        const faixas = []; let ini = -1, ult = -9;
        for (let x = 0; x <= m; x++) { const p = x < m && le(y, x); if (p) { if (ini < 0) ini = x; ult = x; } else if (ini >= 0 && (x - ult > 2 || x === m)) { if (ult - ini + 1 >= L) faixas.push([ini, ult + 1]); ini = -1; } }
        const novos = [];
        for (const [a, b] of faixas) {
          const r = abertos.find(q => q.y1 === y - 1 && !q.u && Math.abs(q.ua - a) <= 8 && Math.abs(q.ub - b) <= 8);
          if (r) { r.y1 = y; r.a += a; r.b += b; r.ua = a; r.ub = b; r.u = true; novos.push(r); } else novos.push({ y0: y, y1: y, a, b, ua: a, ub: b, u: true });
        }
        for (const q of abertos) if (!q.u) fechar(q);
        for (const q of novos) q.u = false; abertos = novos;
      }
      abertos.forEach(fechar);
    };
    passar(H, W, (y, x) => tinta[y * W + x], (a, y, b, z) => saida.push({ x1: a, y1: y, x2: b, y2: z, c: '' }));
    passar(W, H, (x, y) => tinta[y * W + x], (a, x, b, z) => saida.push({ x1: x, y1: a, x2: z, y2: b, c: '' }));
    return saida;
  }

  // ---------- geometria ----------
  // Agrupa por direcao. Cada linha vira { d: distancia a origem, a, b: extremos ao longo da direcao }.
  function porDirecao(linhas) {
    const g = new Map();
    for (const s of linhas) {
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1, len = Math.hypot(dx, dy); if (!(len > 0)) continue;
      let gr = Math.atan2(dy, dx) * 180 / Math.PI; gr = ((gr % 180) + 180) % 180; if (gr > 179.4) gr = 0;
      const q = Math.abs(gr) < .6 ? 0 : Math.abs(gr - 90) < .6 ? 90 : Math.round(gr * 2) / 2, t = q * Math.PI / 180, ux = q === 90 ? 0 : Math.cos(t), uy = q === 0 ? 0 : Math.sin(t);
      const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2, c = mx * ux + my * uy;
      if (!g.has(q)) g.set(q, { q, ux, uy, l: [] });
      g.get(q).l.push({ d: -mx * uy + my * ux, a: c - len / 2, b: c + len / 2, len });
    }
    return [...g.values()];
  }
  const voltar = (g, r) => ({ x1: r.a * g.ux - r.d * g.uy, y1: r.a * g.uy + r.d * g.ux, x2: r.b * g.ux - r.d * g.uy, y2: r.b * g.uy + r.d * g.ux });
  // Une linhas sobrepostas ou em sequencia na mesma reta.
  function unir(l, tolD, vao) {
    const s = [...l].sort((x, y) => x.d - y.d), saida = [];
    for (let i = 0; i < s.length;) {
      let j = i + 1; while (j < s.length && s[j].d - s[i].d <= tolD) j++;
      let at = null;
      for (const r of s.slice(i, j).sort((x, y) => x.a - y.a)) {
        if (at && r.a <= at.b + vao) { at.b = Math.max(at.b, r.b); at.sd += r.d * r.len; at.p += r.len; at.e = Math.max(at.e || 0, r.e || 0); }
        else saida.push(at = { a: r.a, b: r.b, sd: r.d * r.len, p: r.len, e: r.e });
      }
      i = j;
    }
    return saida.map(r => ({ d: r.sd / r.p, a: r.a, b: r.b, len: r.b - r.a, e: r.e }));
  }
  // Degraus e hachuras: 5 ou mais linhas iguais, a distancias iguais.
  function semDegraus(l, min, max) {
    const s = [...l].sort((x, y) => x.d - y.d), fora = new Set();
    for (const r of s) {
      if (fora.has(r)) continue;
      const seq = [r]; let passo = 0;
      for (const q of s) {
        const u = seq[seq.length - 1], e = q.d - u.d; if (e < min) continue; if (e > max) { if (q.d - r.d > max * 40) break; continue; }
        const tol = Math.max(min, r.len * .08); if (Math.abs(q.a - r.a) > tol || Math.abs(q.b - r.b) > tol) continue;
        if (passo && Math.abs(e - passo) > passo * .15) break;
        passo = passo || e; seq.push(q);
      }
      if (seq.length >= 5) seq.forEach(q => fora.add(q));
    }
    return l.filter(r => !fora.has(r));
  }
  function limites(l) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const s of l) { x0 = Math.min(x0, s.x1, s.x2); x1 = Math.max(x1, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2); y1 = Math.max(y1, s.y1, s.y2); } return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; }

  // Tira a borda da folha: linhas quase do tamanho da pagina, perto da margem.
  function semMoldura(l, W, H) {
    const b = Math.max(W, H) * .06;
    return l.filter(s => { const v = Math.abs(s.x1 - s.x2) < W * .002, z = Math.abs(s.y1 - s.y2) < H * .002; return !(v && Math.abs(s.y1 - s.y2) > H * .8 && (s.x1 < b || s.x1 > W - b)) && !(z && Math.abs(s.x1 - s.x2) > W * .8 && (s.y1 < b || s.y1 > H - b)); });
  }
  // Distancia mais comum entre linhas paralelas vizinhas: a espessura tipica das paredes, em unidades do arquivo.
  function espessura(linhas, moldura) {
    if (moldura) linhas = semMoldura(linhas, moldura.w, moldura.h);
    if (!linhas.length) return null;
    const L = limites(linhas), diag = Math.hypot(L.w, L.h), cx = {}; if (!(diag > 0)) return null;
    for (const g of porDirecao(linhas.filter(s => !s.curva))) {
      const l = semDegraus(unir(g.l.filter(r => r.len > diag * .004), diag * 2e-4, diag * 1e-3), diag * 4e-4, diag * .03).sort((a, b) => a.d - b.d);
      for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
        const d = l[j].d - l[i].d; if (d > diag * .02) break; if (d < diag * 6e-4) continue;
        const ov = Math.min(l[i].b, l[j].b) - Math.max(l[i].a, l[j].a); if (ov < d * 5) continue;
        const k = Math.round(Math.log(d) * 8); for (const [q, p] of [[k - 1, .5], [k, 1], [k + 1, .5]]) { cx[q] = cx[q] || { p: 0, s: 0, n: 0 }; cx[q].p += ov * p; } cx[k].s += d * ov; cx[k].n += ov;
        break; // so a vizinha mais proxima
      }
    }
    const m = Object.values(cx).filter(c => c.n).sort((a, b) => b.p - a.p)[0];
    return m ? m.s / m.n : null;
  }

  // Encosta as pontas nas paredes que cruzam: cantos e encontros em T fecham.
  function encostar(ws, tol) {
    const orig = ws.map(w => ({ ...w }));
    for (let i = 0; i < ws.length; i++) for (const k of [1, 2]) {
      const w = orig[i], px = w['x' + k], py = w['y' + k], ox = w['x' + (3 - k)], oy = w['y' + (3 - k)], len = Math.hypot(px - ox, py - oy), ux = (px - ox) / len, uy = (py - oy) / len; let m = null;
      for (let j = 0; j < orig.length; j++) {
        if (j === i) continue; const q = orig[j], vx = q.x2 - q.x1, vy = q.y2 - q.y1, vl = Math.hypot(vx, vy), den = ux * vy - uy * vx; if (Math.abs(den) < vl * .2) continue;
        const t = ((q.x1 - px) * vy - (q.y1 - py) * vx) / den, s = ((q.x1 - px) * uy - (q.y1 - py) * ux) / den; // t: quanto avancar; s: posicao na outra
        if (t > tol || t < -.22 || s * vl < -tol || (s - 1) * vl > tol || t < -len * .5) continue;
        if (!m || Math.abs(t) < Math.abs(m.t)) m = { t, x: px + ux * t, y: py + uy * t };
      }
      if (m) { ws[i]['x' + k] = m.x; ws[i]['y' + k] = m.y; }
    }
    return ws;
  }

  const RUIM = /cota|dim|text|txt|mob|furn|hach|hatch|eixo|axis|grid|louc|louç|sanit|equip|veg|legenda|carimbo|margem|folha|title|defpoints|viewport|forro|ilumin|eletr|hidr|escada|stair|esquadria|porta|door|janela|window|piso|floor|projec/i, BOA = /pared|alven|wall|divis[oó]ria|drywall|mur[oa]/i;
  // Camadas usadas de inicio: as que se chamam parede; sem nenhuma, todas menos as de cota, texto, moveis etc.
  function camadaBoa(c, camadas) { const nomes = Object.keys(camadas || {}); return nomes.some(n => BOA.test(n)) ? BOA.test(c) : !RUIM.test(c); }

  /* Propoe as paredes, em metros, a partir das linhas. m = metros por unidade.
     Parede = duas linhas paralelas de 4 a 40 cm uma da outra. Desenho de linha unica: cada linha longa. */
  function paredes(linhas, m, { minimo = .5, moldura = null } = {}) {
    let l = linhas.filter(s => !s.curva).map(s => ({ x1: s.x1 * m, y1: s.y1 * m, x2: s.x2 * m, y2: s.y2 * m }));
    if (moldura) l = semMoldura(l, moldura.w * m, moldura.h * m);
    const gs = porDirecao(l).map(g => ({ ...g, l: semDegraus(unir(g.l.filter(r => r.len > .03), .008, .03), .02, .45) }));
    let ws = [], longas = 0;
    for (const g of gs) {
      const s = g.l.filter(r => r.len >= .12).sort((a, b) => a.d - b.d), pares = [];
      for (const r of s) if (r.len >= 1.5) longas += r.len;
      for (let i = 0; i < s.length; i++) {
        let livre = [[s[i].a, s[i].b]]; // trechos que ainda nao encontraram a outra face
        for (let j = i + 1; j < s.length && livre.length; j++) {
          const d = s[j].d - s[i].d; if (d > .4) break; if (d < .035) continue;
          const resto = [];
          for (const [a, b] of livre) {
            const x = Math.max(a, s[j].a), y = Math.min(b, s[j].b);
            if (y - x < Math.max(.12, d * .8)) { resto.push([a, b]); continue; }
            pares.push({ d: (s[i].d + s[j].d) / 2, a: x, b: y, len: y - x, e: d });
            if (x - a > .12) resto.push([a, x]); if (b - y > .12) resto.push([y, b]);
          }
          livre = resto;
        }
      }
      ws.push(...unir(pares, .13, .45).map(r => ({ ...voltar(g, r), e: r.e })));
    }
    const total = ws.reduce((s, w) => s + Math.hypot(w.x2 - w.x1, w.y2 - w.y1), 0), linhaUnica = total * 2 < longas * .3;
    if (linhaUnica) ws = gs.flatMap(g => unir(g.l.filter(r => r.len >= .6), .05, .1).map(r => ({ ...voltar(g, r), e: null })));
    ws = encostar(ws, .45);
    const comp = w => Math.hypot(w.x2 - w.x1, w.y2 - w.y1), solta = w => !ws.some(q => q !== w && [[w.x1, w.y1], [w.x2, w.y2]].some(([x, y]) => distSeg(x, y, q) < .3) || (q !== w && [[q.x1, q.y1], [q.x2, q.y2]].some(([x, y]) => distSeg(x, y, w) < .3)));
    return { linhaUnica, paredes: ws.filter(w => comp(w) >= minimo && (comp(w) >= 1.5 || !solta(w))) }; // pedaco curto e solto costuma ser movel ou pilar
  }
  function distSeg(x, y, w) { const dx = w.x2 - w.x1, dy = w.y2 - w.y1, t = Math.max(0, Math.min(1, ((x - w.x1) * dx + (y - w.y1) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - w.x1 - t * dx, y - w.y1 - t * dy); }

  // Fecha os vaos de porta (ate 1,4 m) so para achar as salas: prolonga cada ponta ate a proxima parede.
  function fechamentos(ws) {
    const f = [];
    for (const w of ws) for (const k of [1, 2]) {
      const px = w['x' + k], py = w['y' + k], ox = w['x' + (3 - k)], oy = w['y' + (3 - k)], n = Math.hypot(px - ox, py - oy), ux = (px - ox) / n, uy = (py - oy) / n;
      if (ws.some(q => q !== w && distSeg(px, py, q) < .08)) continue; // ja encosta em outra
      let t = null;
      for (const q of ws) {
        if (q === w) continue; const vx = q.x2 - q.x1, vy = q.y2 - q.y1, vl = Math.hypot(vx, vy), den = ux * vy - uy * vx;
        if (Math.abs(den) < vl * .2) { for (const [x, y] of [[q.x1, q.y1], [q.x2, q.y2]]) { const a = (x - px) * ux + (y - py) * uy, l = Math.abs(-(x - px) * uy + (y - py) * ux); if (a > 0 && a <= 1.4 && l < .2 && (t == null || a < t)) t = a; } continue; }
        const a = ((q.x1 - px) * vy - (q.y1 - py) * vx) / den, s = ((q.x1 - px) * uy - (q.y1 - py) * ux) / den;
        if (a > 0 && a <= 1.4 && s * vl > -.15 && (s - 1) * vl < .15 && (t == null || a < t)) t = a;
      }
      if (t != null) f.push({ x1: px, y1: py, x2: px + ux * t, y2: py + uy * t });
    }
    return f;
  }

  // Regioes fechadas pelas paredes, com o nome escrito dentro delas. Tudo em metros.
  function salas(ws, textos) {
    if (!ws.length) return [];
    const L = limites(ws), M = .4, k = Math.min(20, 1500 / Math.max(L.w + 2 * M, L.h + 2 * M)), W = Math.ceil((L.w + 2 * M) * k), H = Math.ceil((L.h + 2 * M) * k), g = new Int32Array(W * H);
    const px = x => (x - L.x + M) * k, py = y => (y - L.y + M) * k;
    for (const s of ws.concat(fechamentos(ws))) { const a = px(s.x1), b = py(s.y1), c = px(s.x2), d = py(s.y2), n = Math.ceil(Math.max(Math.abs(c - a), Math.abs(d - b)) * 2) + 1; for (let i = 0; i <= n; i++) { const X = Math.round(a + (c - a) * i / n), Y = Math.round(b + (d - b) * i / n); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) { const x = X + u, y = Y + v; if (x >= 0 && y >= 0 && x < W && y < H) g[y * W + x] = -1; } } }
    const saida = [], fila = new Int32Array(W * H); let id = 0;
    for (let i0 = 0; i0 < W * H; i0++) {
      if (g[i0]) continue;
      id++; let n = 0, borda = false, a = 0; fila[a++] = i0; g[i0] = id;
      while (n < a) { const i = fila[n++], x = i % W, y = (i - x) / W; if (!x || !y || x === W - 1 || y === H - 1) borda = true; if (x > 0 && !g[i - 1]) { g[i - 1] = id; fila[a++] = i - 1; } if (x < W - 1 && !g[i + 1]) { g[i + 1] = id; fila[a++] = i + 1; } if (y > 0 && !g[i - W]) { g[i - W] = id; fila[a++] = i - W; } if (y < H - 1 && !g[i + W]) { g[i + W] = id; fila[a++] = i + W; } }
      const area = a / k / k; if (borda || area < 1.5) continue;
      const pts = contorno(g, W, H, id, i0).map(q => ({ x: q.x / k + L.x - M, y: q.y / k + L.y - M })); if (pts.length < 3) continue;
      const dentro = textos.filter(t => { const x = Math.floor(px(t.x)), y = Math.floor(py(t.y)); return x >= 0 && y >= 0 && x < W && y < H && g[y * W + x] === id; });
      saida.push({ pts, area, nome: nomear(dentro) });
    }
    return saida.sort((a, b) => b.area - a.area).slice(0, 300);
  }
  function contorno(g, W, H, id, i0) { // i0: primeira celula da regiao, na linha mais alta
    const eu = (x, y) => x >= 0 && y >= 0 && x < W && y < H && g[y * W + x] === id, D = [[1, 0], [0, 1], [-1, 0], [0, -1]], x0 = i0 % W, y0 = (i0 - x0) / W, p = []; let x = x0, y = y0, d = 0, n = 0;
    // Anda pela borda com a regiao sempre a direita.
    const direita = (x, y, d) => eu(...[[x, y], [x - 1, y], [x - 1, y - 1], [x, y - 1]][d]), esquerda = (x, y, d) => eu(...[[x, y - 1], [x, y], [x - 1, y], [x - 1, y - 1]][d]);
    do { p.push({ x, y }); x += D[d][0]; y += D[d][1]; if (!direita(x, y, d)) d = (d + 1) % 4; else if (esquerda(x, y, d)) d = (d + 3) % 4; } while ((x !== x0 || y !== y0) && ++n < W * H);
    // Simplifica (Douglas-Peucker) a partir dos dois pontos mais distantes.
    const dp = (l, e) => { if (l.length < 3) return l; const a = l[0], b = l[l.length - 1]; let m = 0, k = 0; l.forEach((q, i) => { const v = distSeg(q.x, q.y, { x1: a.x, y1: a.y, x2: b.x, y2: b.y }); if (v > m) { m = v; k = i; } }); return m > e ? dp(l.slice(0, k + 1), e).slice(0, -1).concat(dp(l.slice(k), e)) : [a, b]; };
    let k = 0, m = 0; p.forEach((q, i) => { const v = Math.hypot(q.x - p[0].x, q.y - p[0].y); if (v > m) { m = v; k = i; } });
    return dp(p.slice(0, k + 1), 2.5).slice(0, -1).concat(dp(p.slice(k).concat([p[0]]), 2.5).slice(0, -1));
  }
  // Nome da sala: ignora medidas, areas e codigos de porta e janela.
  function nomear(ts) {
    const medida = t => /m²|m2\b|^\s*(a|área|area|p|pd|p\.d\.|h|per[ií]metro|piso|n[ií]vel)\s*[=:.]|[=±]|^\W*\d+([.,]\d+)?\s*(m|cm|mm)?\W*$|^\W*[pj]\d+\W*$|\d\s*[x×]\s*\d|\besc/i.test(t);
    const bons = ts.filter(t => !medida(t.t) && (t.t.match(/\p{L}/gu) || []).length >= 2); if (!bons.length) return '';
    const h = Math.max(...bons.map(t => t.h)), l = bons.filter(t => t.h >= h * .75).sort((a, b) => Math.abs(a.y - b.y) > h * .5 ? a.y - b.y : a.x - b.x), n = [l[0]];
    for (const t of l.slice(1)) if (t.y - n[n.length - 1].y <= h * 2.2) n.push(t);
    for (const t of ts) if (/^\d{1,4}$/.test(t.t) && Math.abs(t.h - h) < h * .3 && t.y > n[n.length - 1].y && t.y - n[n.length - 1].y <= h * 2.2 && Math.abs(t.x - n[0].x) < h * 4) { n.push(t); break; } // "SALA" em cima, "202" embaixo
    return n.map(t => t.t).join(' ').replace(/\s+/g, ' ').slice(0, 40).trim();
  }

  async function ler(arq) {
    const nome = (arq.name || '').toLowerCase();
    if (arq.size > 80e6) erro('Arquivo grande demais (limite de 80 MB).');
    if (/\.dwg$/.test(nome)) erro('O formato DWG é fechado e não dá para ler aqui. No CAD, use "Salvar como" e escolha DXF; ou exporte em PDF.');
    if (/\.dxf$/.test(nome)) return { paginas: 1, doc: lerDxf(await arq.arrayBuffer()) };
    if (/\.pdf$/.test(nome) || arq.type === 'application/pdf') { const p = await abrirPdf(await arq.arrayBuffer()); return { paginas: p.paginas, ler: p.ler, doc: await p.ler(1) }; }
    return { paginas: 1, doc: await lerImagem(arq) };
  }
  window.Planta = { PAREDE_TIPICA, ler, lerDxf, vetorizar, espessura, paredes, salas, limites, camadaBoa, distSeg };
})();
