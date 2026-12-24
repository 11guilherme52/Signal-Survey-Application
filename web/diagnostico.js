// Analise do Wi-Fi. Funcoes puras: recebem medicoes, devolvem conclusoes.
(function () {
  'use strict';

  // Limites usados nas conclusoes (dBm). Referencia usual de projeto: -67 dBm para voz/video.
  const L = { bom: -67, atencao: -72, fraco: -78, coCanal: -78, disputa: -72, disputaDif: 5, grudado: 10 };

  const mediana = v => {
    if (!v.length) return null;
    const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const pct = (v, p) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
  const n0 = v => Math.round(v);

  // Um radio fisico anuncia varias redes; os enderecos mudam so no ultimo digito.
  const radioId = bssid => bssid.slice(0, 16);

  function agruparRadios(antenas, bssidConectado) {
    const g = {};
    for (const b of antenas) {
      const id = radioId(b.bssid) + '|' + b.banda;
      (g[id] = g[id] || []).push(b);
    }
    return Object.entries(g).map(([id, l]) => {
      // A rede conectada e lida de outro jeito pela placa (media dos quadros de dados);
      // para comparar antenas de forma justa usamos as demais redes do mesmo radio.
      const outras = l.filter(b => b.bssid !== bssidConectado);
      const base = outras.length ? outras : l, um = k => { const x = l.find(b => b[k] != null); return x ? x[k] : null; };
      return {
        id, banda: l[0].banda, canal: l[0].canal, largura: Math.max(...l.map(b => b.largura)),
        rssi: mediana(base.map(b => b.rssi)), ssids: [...new Set(l.map(b => b.ssid).filter(Boolean))], nRedes: l.length,
        tx: um('txPower'), limite: um('limitePotencia'), util: um('utilizacao'),
        estacoes: l.some(b => b.estacoes != null) ? l.reduce((s, b) => s + (b.estacoes || 0), 0) : null,
        taxaMin: Math.min(...l.map(b => b.taxaMinima || 99)), padrao: l[0].padrao,
        k: l.some(b => b.k), v: l.some(b => b.v), r: l.some(b => b.r), nomeAp: um('nomeAp')
      };
    }).sort((a, b) => b.rssi - a.rssi);
  }

  // Redes da instituicao = a rede conectada + todas as que saem dos mesmos radios.
  function redesDaCasa(radios, sementes) {
    const s = new Set(sementes);
    for (let mudou = true; mudou;) {
      mudou = false;
      for (const r of radios) if (r.ssids.some(x => s.has(x))) for (const x of r.ssids) if (!s.has(x)) { s.add(x); mudou = true; }
    }
    return s;
  }

  function canais(r) {
    const c = r.canal, n = r.banda === '2.4' ? 1 : Math.max(1, r.largura / 20);
    if (r.banda === '2.4') return [c];
    const base = r.banda === '6' ? 1 : c >= 149 ? 149 : 36;
    const i = Math.floor((c - base) / 4 / n) * n;
    return Array.from({ length: n }, (_, k) => base + (i + k) * 4);
  }
  function mesmoCanal(a, b) {
    if (a.banda !== b.banda) return false;
    if (a.banda === '2.4') return Math.abs(a.canal - b.canal) < 5;
    const s = canais(b);
    return canais(a).some(c => s.includes(c));
  }

  const melhor = (radios, banda) => radios.filter(r => r.nossa && (!banda || r.banda === banda)).sort((a, b) => b.rssi - a.rssi)[0] || null;

  // Folga entre a melhor antena e a mais forte que disputa o mesmo canal com ela (dB).
  function folgaCanal(radios) {
    const m = melhor(radios, '5') || melhor(radios);
    if (!m) return null;
    const rivais = radios.filter(r => r.id !== m.id && mesmoCanal(r, m)).map(r => r.rssi);
    return rivais.length ? m.rssi - Math.max(...rivais) : 40;
  }

  // Potencia irradiada estimada a partir de leituras bem perto da antena (espaco livre).
  function potenciaEstimada(antena, idRadio, pontos) {
    const v = [];
    for (const p of pontos) {
      if (antena.movidaEm && p.t <= antena.movidaEm) continue; // medido com a antena em outro lugar
      const r = p.radios.find(x => x.id === idRadio), h = Math.hypot(p.x - antena.x, p.y - antena.y);
      if (!r || h > 2) continue;
      const d = Math.hypot(h, 1.8), f = r.banda === '2.4' ? 2440 : r.banda === '5' ? 5500 : 6200;
      v.push((r.rssiReal != null ? r.rssiReal : r.rssi) + 20 * Math.log10(d) + 20 * Math.log10(f) - 27.55);
    }
    return v.length ? mediana(v) : null;
  }

  const cruza = (a, b, w) => {
    const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const c = { x: w.x1, y: w.y1 }, d = { x: w.x2, y: w.y2 };
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  };

  // Perda tipica ao atravessar a parede, em dB. Varia muito com espessura e ferragem: serve para comparar, nao para prometer.
  const MATERIAIS = {
    drywall: { nome: 'drywall', '2.4': 3, '5': 4 }, vidro: { nome: 'vidro', '2.4': 3, '5': 5 }, madeira: { nome: 'madeira', '2.4': 4, '5': 6 },
    tijolo: { nome: 'tijolo', '2.4': 8, '5': 12 }, concreto: { nome: 'concreto', '2.4': 12, '5': 20 }, metal: { nome: 'metal', '2.4': 16, '5': 28 }
  };
  const material = w => Object.prototype.hasOwnProperty.call(MATERIAIS, w.material || '') ? MATERIAIS[w.material] : null;
  const ALT_ANTENA = 2.8, ALT_NOTEBOOK = 1; // metros; a mesma diferenca de 1,8 m usada em potenciaEstimada

  // Paredes entre a antena e o ponto. Meia parede so conta se for mais alta que a linha antena-notebook onde ela passa.
  function barreiras(a, p, paredes, banda) {
    const ws = paredes.filter(w => {
      if (!cruza(a, p, w)) return false;
      if (w.altura == null) return true;
      const dx = p.x - a.x, dy = p.y - a.y, wx = w.x2 - w.x1, wy = w.y2 - w.y1;
      const f = ((w.x1 - a.x) * wy - (w.y1 - a.y) * wx) / (dx * wy - dy * wx);
      return w.altura > ALT_ANTENA + (ALT_NOTEBOOK - ALT_ANTENA) * f;
    });
    const ms = ws.map(material).filter(Boolean);
    return { n: ws.length, db: ms.reduce((s, m) => s + m[banda], 0), semMaterial: ws.length - ms.length, nomes: [...new Set(ms.map(m => m.nome))] };
  }

  // O ponto esta dentro da sala?
  function dentro(p, pts) {
    let d = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) d = !d;
    }
    return d;
  }

  const DIA = 864e5, RECENTE = 36e5;

  // Configuracao mais recente conhecida de cada radio: { id: { canal, tx, t } }.
  function estadoRadios(pontos, salvo) {
    const e = {};
    const ver = (id, canal, tx, t) => {
      const a = e[id];
      if (!a || t >= a.t) e[id] = { canal, tx: tx != null ? tx : a ? a.tx : null, t };
      else if (a.tx == null && tx != null) a.tx = tx;
    };
    for (const p of pontos) for (const r of p.radios) ver(r.id, r.canal, r.tx, p.t);
    for (const id in salvo || {}) ver(id, salvo[id].canal, salvo[id].tx, salvo[id].t);
    return e;
  }

  // Um ponto deixa de valer quando uma antena do mapa mudou depois dele. Devolve o motivo ou null.
  // A potencia do 2.4 GHz fica de fora: ela oscila sozinha no modo automatico.
  function motivoAntigo(p, estado, antenas, agora) {
    if (agora - p.t > 7 * DIA) return 'medido há mais de 7 dias';
    // Mudanca fisica: afeta quem ouvia a antena e quem ficou perto do lugar novo dela.
    for (const a of antenas) if (a.movidaEm && a.movidaEm >= p.t && (p.radios.some(r => a.radios.includes(r.id)) || Math.hypot(p.x - a.x, p.y - a.y) <= 15)) return `${a.nome} mudou de lugar`;
    for (const a of antenas) for (const id of a.radios) {
      const r = p.radios.find(x => x.id === id), s = estado[id];
      if (!r || !s || s.t <= p.t) continue;
      if (s.canal !== r.canal) return `${a.nome} ${r.banda} GHz passou do canal ${r.canal} para o ${s.canal}`;
      if (r.banda === '5' && r.tx != null && s.tx != null && Math.abs(s.tx - r.tx) >= 3) return `${a.nome} 5 GHz passou de ${r.tx} para ${s.tx} dBm`;
    }
    return null;
  }

  // So sugere canal para as antenas marcadas no mapa; as demais contam como vizinhas.
  function planoCanais(locais, marcadas) {
    const nossos = {}, fora = {};
    for (const l of locais) for (const r of l.radios) {
      const g = r.nossa ? nossos : fora;
      // Os locais vem em ordem de tempo: fica o canal mais recente e o sinal mais forte.
      g[r.id] = { ...r, util: r.util != null ? r.util : g[r.id] ? g[r.id].util : null, max: Math.max(r.rssi, g[r.id] ? g[r.id].max : -200) };
    }
    const par = (a, b) => {
      let s = 0;
      for (const l of locais) {
        const x = l.radios.find(r => r.id === a), y = l.radios.find(r => r.id === b);
        if (x && y) s = Math.max(s, Math.min(x.rssi, y.rssi) + 90);
      }
      return s;
    };
    const saida = [];
    for (const banda of ['5', '2.4']) {
      const rs = Object.values(nossos).filter(r => r.banda === banda && r.max > -85).sort((a, b) => b.max - a.max);
      const ext = Object.values(fora).filter(r => r.banda === banda);
      const fixos = banda === '5' ? [36, 40, 44, 48, 149, 153, 157, 161] : [1, 6, 11];
      const novo = {};
      rs.forEach(r => { novo[r.id] = r.canal; });
      const custo = (r, c) => {
        const t = { ...r, canal: c, largura: 20 };
        let s = 0;
        // Vizinha forte em canal parado incomoda pouco; em canal cheio, muito. Vale para antenas proprias e alheias.
        const peso = o => 0.5 + (o.util || 0) / 50;
        for (const o of rs) if (o.id !== r.id && mesmoCanal(t, { ...o, canal: novo[o.id], largura: 20 })) s += par(r.id, o.id) * peso(o);
        for (const e of ext) if (mesmoCanal(t, e)) s += par(r.id, e.id) * peso(e);
        return s;
      };
      const alvo = rs.filter(r => marcadas.has(r.id));
      for (let passo = 0; passo < 4; passo++) for (const r of alvo) {
        // Antena em canal alto pode nao oferecer os baixos: so sugere canais da mesma faixa.
        const op = banda === '5' ? fixos.filter(c => (c >= 100) === (r.canal >= 100)) : fixos;
        const hoje = custo(r, r.canal), m = op.map(c => [c, custo(r, c)]).sort((a, b) => a[1] - b[1])[0];
        const uso = Math.max(r.util || 0, ...rs.concat(ext).filter(o => o.id !== r.id && mesmoCanal(r, o)).map(o => o.util || 0));
        novo[r.id] = uso >= 30 && hoje >= 15 && m[1] < hoje * 0.6 ? m[0] : r.canal; // canal livre ou ganho pequeno: manter
      }
      alvo.forEach(r => saida.push({ id: r.id, banda, atual: r.canal, sugerido: novo[r.id], rssi: r.max }));
    }
    return saida;
  }

  // Maior concentracao de trocas em 15 minutos, e se o intervalo entre elas e regular.
  function rajada(tempos) {
    let maior = [], i = 0;
    const t = [...tempos].sort((a, b) => a - b).filter((x, k, v) => !k || x - v[k - 1] > 1500);
    for (let j = 0; j < t.length; j++) {
      while (t[j] - t[i] > 15 * 60e3) i++;
      if (j - i + 1 > maior.length) maior = t.slice(i, j + 1);
    }
    // Sequencia de 4+ trocas com intervalo quase igual (ate 10% de diferenca) = regra automatica.
    let reg = null;
    for (let a = 0; a + 3 < t.length; a++) {
      const d = t[a + 1] - t[a]; let b = a + 1;
      if (d < 20e3 || d > 15 * 60e3) continue;
      while (b + 1 < t.length && Math.abs(t[b + 1] - t[b] - d) <= d * 0.1) b++;
      if (b - a >= 3 && (!reg || b - a + 1 > reg.n)) reg = { n: b - a + 1, inicio: t[a], fim: t[b], intervalo: (t[b] - t[a]) / (b - a) / 1000 };
    }
    return { n: maior.length, total: t.length, inicio: maior[0], fim: maior[maior.length - 1], regular: reg };
  }

  function latencia(am) {
    const l = am.filter(a => a.bssid && !a.varrendo);
    if (l.length < 20) return null;
    const f = k => {
      const ok = l.filter(a => a[k] != null).map(a => a[k]);
      return { perda: 100 * (l.length - ok.length) / l.length, med: mediana(ok), p95: pct(ok, 0.95), n: l.length };
    };
    const gw = f('gw'), net = f('net');
    return { gw: gw.perda === 100 && net.perda < 100 ? null : gw, net: net.perda === 100 && gw.perda < 100 ? { ...net, mudo: true } : net };
  }

  const ORDEM = { critico: 0, serio: 1, atencao: 2, info: 3 };

  /* ctx: { locais:[{nome,x,y,t,radios,maquina,conexao,aoVivo}] so com medicoes que ainda valem,
            antigos:[idem + antigo] fora das conclusoes, antenas, paredes, conexao, amostras, eventos,
            historico, maquina, agora, nome(id) } */
  function diagnosticar(ctx) {
    const { locais, nome } = ctx, antigos = ctx.antigos || [], A = [];
    const marcadas = new Set(ctx.antenas.flatMap(a => a.radios)), aqui = locais.find(l => l.aoVivo);
    // Longe de todas as antenas do mapa: o que se ouve aqui nao descreve o piso mapeado.
    const longe = !!aqui && marcadas.size > 0 && !aqui.radios.some(r => marcadas.has(r.id));
    const doPiso = longe ? locais.filter(l => !l.aoVivo) : locais;
    const por = (nivel, tema, titulo, evidencia, acao) => A.push({ nivel, tema, titulo, evidencia, acao });
    const donoDe = id => { const a = ctx.antenas.find(x => x.radios.includes(id)); return a ? a.id : id; };
    const onde = l => l.slice(0, 4).join(', ') + (l.length > 4 ? ` e mais ${l.length - 4}` : '');

    // 1. Antenas proprias no mesmo canal
    const pares = {};
    for (const l of doPiso) {
      const n = l.radios.filter(r => r.nossa && r.rssi >= L.coCanal);
      for (let i = 0; i < n.length; i++) for (let j = i + 1; j < n.length; j++) {
        if (!mesmoCanal(n[i], n[j]) || donoDe(n[i].id) === donoDe(n[j].id)) continue;
        const k = [n[i].id, n[j].id].sort().join();
        const p = pares[k] = pares[k] || { a: n[i], b: n[j], onde: [], pior: -200, ex: '' };
        p.onde.push(l.nome);
        p.util = Math.max(p.util || 0, n[i].util || 0, n[j].util || 0);
        const f = Math.min(n[i].rssi, n[j].rssi);
        if (f > p.pior) { p.pior = f; p.ex = `${nome(n[i].id)} ${n0(n[i].rssi)} dBm e ${nome(n[j].id)} ${n0(n[j].rssi)} dBm em "${l.nome}"`; }
      }
    }
    for (const banda of ['5', '2.4']) {
      const p = Object.values(pares).filter(x => x.a.banda === banda).sort((a, b) => b.pior - a.pior);
      if (!p.length) continue;
      const cs = [...new Set(p.flatMap(x => [x.a.canal, x.b.canal]))].sort((a, b) => a - b);
      // Dividir um canal quase livre incomoda pouco: a gravidade depende da ocupacao medida.
      const uso = Math.max(...p.map(x => x.util)), cheio5 = p.some(x => x.util >= 50 && x.pior >= -70);
      por(banda === '5' ? (cheio5 ? 'critico' : uso >= 30 ? 'serio' : 'atencao') : 'atencao', 'canal',
        `Antenas disputando o mesmo canal em ${banda} GHz (${cs.length > 1 ? 'canais' : 'canal'} ${cs.join(', ')})`,
        `${p[0].ex}. ${p.length > 1 ? `São ${p.length} pares de antenas nessa situação. ` : ''}No mesmo canal, só uma transmite por vez: elas dividem a velocidade. Maior ocupação medida nesses canais: ${uso}%.`,
        banda === '5' ? (uso >= 30 ? 'Coloque cada antena em um canal diferente (veja o plano de canais abaixo). Aumentar a potência piora este problema.' : 'Não é urgente: o canal está quase livre. Separe os canais só se a ocupação passar de 30%.')
          : 'Use apenas os canais 1, 6 e 11, alternando entre antenas vizinhas. Onde sobrarem antenas, desligue o 2.4 GHz de algumas.');
    }

    // 2. Antenas com sinal parecido: notebook fica em duvida
    const r10 = ctx.eventos.filter(e => e.tipo === 'troca' && ctx.agora - e.t < 10 * 60e3).length;
    const disp = [];
    for (const l of doPiso) {
      const n = l.radios.filter(r => r.nossa && r.banda === '5').sort((a, b) => b.rssi - a.rssi);
      if (n.length > 1 && n[1].rssi >= L.disputa && n[0].rssi - n[1].rssi <= L.disputaDif && n[0].ssids.some(s => n[1].ssids.includes(s))) disp.push({ l, a: n[0], b: n[1] });
    }
    if (disp.length) {
      const d = disp[0];
      por(r10 >= 2 ? 'serio' : 'atencao', 'potencia', 'Duas antenas chegam praticamente com o mesmo sinal',
        `Em ${onde(disp.map(x => `"${x.l.nome}"`))}. Exemplo: ${nome(d.a.id)} ${n0(d.a.rssi)} dBm e ${nome(d.b.id)} ${n0(d.b.rssi)} dBm. Sem uma antena claramente melhor, o notebook pode ficar pulando entre elas.`,
        'Depois de separar os canais, reduza 3 dB na potência de uma das duas e meça de novo. Repita até a diferença passar de 5 dB, mantendo pelo menos -67 dBm no ambiente. Use "Simular" na tabela de antenas para prever o efeito.');
    }

    // 3. Cobertura
    const fracos = locais.filter(l => !l.aoVivo || locais.length === 1).map(l => ({ l, m: melhor(l.radios, '5'), m2: melhor(l.radios, '2.4') }))
      .filter(x => !x.m || x.m.rssi < L.bom).sort((a, b) => (a.m ? a.m.rssi : -100) - (b.m ? b.m.rssi : -100));
    if (fracos.length) {
      const p = fracos[0], v = p.m ? p.m.rssi : -100;
      let dica = '', acao = 'Aproxime uma antena desse ponto ou instale uma no mesmo ambiente.';
      const pos = ctx.antenas.filter(a => a.radios.length && p.l.x != null);
      if (pos.length) {
        const a = pos.sort((a, b) => Math.hypot(a.x - p.l.x, a.y - p.l.y) - Math.hypot(b.x - p.l.x, b.y - p.l.y))[0];
        const dist = Math.hypot(a.x - p.l.x, a.y - p.l.y), b = barreiras(a, p.l, ctx.paredes, '5'), w = b.n;
        const rr = p.l.radios.find(r => a.radios.includes(r.id) && r.banda === '5');
        dica = ` A antena mais próxima é "${a.nome}", a ${dist.toFixed(0)} m${w ? `, com ${w} parede${w > 1 ? 's' : ''} no caminho` : ''}${b.nomes.length ? ` (${b.nomes.join(', ')}: perda típica de ${b.db} dB em 5 GHz${b.semMaterial ? `, sem contar ${b.semMaterial} sem material informado` : ''})` : ''}.`;
        // Parede leve conhecida nao explica o sinal fraco sozinha: segue para potencia ou posicao.
        if (w && (b.semMaterial || b.db >= 8)) acao = `A parede entre o ponto e "${a.nome}" derruba o sinal. O mais eficaz é ter uma antena do mesmo lado da parede; mais potência ajuda pouco, porque o notebook também precisa responder através dela.`;
        else if (rr && rr.tx != null && rr.tx < 18) acao = `"${a.nome}" anuncia ${rr.tx} dBm em 5 GHz. Há espaço para subir 3 dB e medir de novo, desde que ela não esteja no mesmo canal das vizinhas.`;
      }
      por(v < L.fraco ? 'critico' : v < L.atencao ? 'serio' : 'atencao', 'cobertura',
        `Sinal de 5 GHz abaixo do recomendado em ${fracos.length} de ${locais.filter(l => !l.aoVivo || locais.length === 1).length} ponto(s)`,
        `Pior: "${p.l.nome}" com ${p.m ? n0(v) + ' dBm' : 'nenhum 5 GHz'} (recomendado: -67 ou mais forte).${dica}`, acao);
    }

    // 4. Oscilacao registrada
    // Junta o registro do Windows com o que foi visto ao vivo, sem contar duas vezes.
    const juntos = tipo => ctx.historico.concat(ctx.eventos).filter(e => e.tipo === tipo).sort((a, b) => a.t - b.t)
      .reduce((l, e) => { const u = l[l.length - 1]; if (u && e.t - u.t < 3000) { if (!u.detalhe && e.detalhe) l[l.length - 1] = e; } else l.push(e); return l; }, []);
    const recente = e => ctx.agora - e.t < RECENTE;
    const trocas = juntos('troca'), chaves = juntos('chave'), todasQuedas = juntos('queda');
    const rj = rajada(trocas.filter(recente).map(e => e.t));
    const hora = t => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    if (rj.n >= 4 || rj.regular) por(r10 >= 3 ? 'critico' : 'serio', 'oscilacao', `Este notebook trocou de antena ${rj.n} vezes em ${Math.max(1, n0((rj.fim - rj.inicio) / 60e3))} min`,
      `Entre ${hora(rj.inicio)} e ${hora(rj.fim)} (${rj.total} trocas na última hora). Cada troca pode travar chamadas e páginas por um instante.${rj.regular ? ` Das ${hora(rj.regular.inicio)} às ${hora(rj.regular.fim)} houve uma troca a cada ${n0(rj.regular.intervalo)} s, intervalo quase fixo: isso aponta para uma regra automática (balanceamento da controladora ou varredura da placa), não para alguém andando.` : ''}`,
      'Se o notebook estava parado, confira na controladora as funções de balanceamento de clientes, "band steering" e desconexão por sinal fraco. Desative uma por vez e observe aqui.');
    const chave = chaves.filter(recente), quedas = todasQuedas.filter(recente);
    if (chave.length || quedas.length) {
      const u = chave[chave.length - 1] || quedas[quedas.length - 1];
      por(chave.length || quedas.length >= 3 ? 'serio' : 'atencao', 'oscilacao', `${quedas.length} queda(s) de conexão e ${chave.length} falha(s) de segurança na última hora`,
        `Última ${chave.length ? 'falha de segurança' : 'queda'}: ${hora(u.t)}.${u.detalhe ? ` Motivo informado pelo Windows: "${u.detalhe}"` : ''}`,
        chave.length ? 'Falha na troca de chave costuma vir de sinal ruim no instante da troca de antena, de instabilidade da antena ou de incompatibilidade. Veja os eventos da antena nesse horário.' : 'Veja na controladora os eventos da antena nesse horário.');
    }
    // O que ja passou fica registrado, mas nao pesa na conclusao de agora.
    const velho = e => !recente(e), vt = trocas.filter(velho), vq = todasQuedas.filter(velho), vc = chaves.filter(velho), ult = l => l.length ? ` (última às ${hora(l[l.length - 1].t)})` : '';
    if (vq.length || vc.length || rajada(vt.map(e => e.t)).n >= 4) por('info', 'historico', 'Antes da última hora houve instabilidade',
      `Nas últimas 24 h: ${vt.length} troca(s) de antena${ult(vt)}, ${vq.length} queda(s)${ult(vq)} e ${vc.length} falha(s) de segurança${ult(vc)}.`,
      'Isto é histórico e não entra na conclusão de agora. Compare os horários com as reclamações e com os eventos da antena.');

    // 5. Preso na antena errada (ao vivo)
    const vivo = locais.find(l => l.aoVivo), cx = ctx.conexao;
    if (vivo && cx && cx.bssid) {
      const eu = vivo.radios.find(r => r.id.startsWith(radioId(cx.bssid)));
      const alt = vivo.radios.filter(r => r.ssids.includes(cx.ssid)).sort((a, b) => b.rssi - a.rssi)[0];
      if (eu && alt && alt.id !== eu.id && alt.rssi - eu.rssi >= L.grudado) por('serio', 'cliente', 'O notebook está preso em uma antena distante',
        `Conectado em ${nome(eu.id)} (${n0(eu.rssi)} dBm), mas ${nome(alt.id)} chega com ${n0(alt.rssi)} dBm.`,
        'Defina na controladora um sinal mínimo de conexão (perto de -75 dBm) e, na placa do notebook, aumente a agressividade de roaming um nível.');
      else if (eu && eu.banda === '2.4' && vivo.radios.some(r => r.banda === '5' && r.ssids.includes(cx.ssid) && r.rssi >= L.bom)) por('atencao', 'cliente', 'Conectado em 2.4 GHz com 5 GHz bom disponível',
        `Usando ${nome(eu.id)}.`, 'Na placa do notebook, defina a banda preferencial como 5 GHz.');
    }

    // 6. Latencia: o problema e o Wi-Fi ou o link?
    const lat = latencia(ctx.amostras.filter(a => ctx.agora - a.t < 5 * 60e3));
    if (lat) {
      const g = lat.gw, i = lat.net;
      if (g && (g.perda >= 5 || g.p95 > 100)) por(g.perda >= 10 ? 'critico' : 'serio', 'latencia', 'O trecho até o roteador está instável',
        `${g.perda.toFixed(0)}% de perda e picos de ${g.p95 != null ? n0(g.p95) : '?'} ms até o roteador nos últimos 5 min.`, 'O problema está na rede interna (Wi-Fi, cabo da antena ou switch), não na operadora.');
      else if (!i.mudo && (i.perda - (g ? g.perda : 0) >= 5 || i.med > 150)) por('serio', 'latencia', g ? 'Wi-Fi responde bem, mas a internet não' : 'A internet está instável (o roteador não responde a teste)',
        `Internet: ${i.perda.toFixed(0)}% de perda, ${i.med != null ? n0(i.med) : '?'} ms.${g ? ` Roteador: ${g.perda.toFixed(0)}% de perda, ${n0(g.med)} ms.` : ''}`, 'Verifique o link da operadora e o firewall no horário da queixa.');
    }

    // 7. Canal cheio
    // A ocupacao muda a todo momento: vale a ultima leitura de cada radio, de ate 1 hora atras.
    const ocup = {};
    for (const l of locais) if (l.aoVivo || ctx.agora - l.t < RECENTE) for (const r of l.radios) if (r.nossa && r.util != null && r.rssi >= -80) ocup[r.id] = r;
    const ch = Object.values(ocup).filter(r => r.util >= 50).sort((a, b) => b.util - a.util);
    if (ch.length) por(ch.some(r => r.banda === '5') ? 'serio' : 'atencao', 'canal', `Canal congestionado em ${[...new Set(ch.map(r => r.banda))].join(' e ')} GHz`,
      ch.slice(0, 3).map(r => `${nome(r.id)} (canal ${r.canal}): ${r.util}% do tempo ocupado`).join('; ') + '. Acima de 50% já se sente lentidão.',
      ch.some(r => r.banda === '5') ? 'Mude de canal conforme o plano abaixo.' : 'Leve os notebooks para o 5 GHz. Nesta faixa só há 3 canais livres entre si, então trocar de canal ajuda pouco.');

    // 8. Redes demais / taxa baixa
    const unicos = {};
    for (const l of locais) for (const r of l.radios) if (r.nossa) unicos[r.id] = r;
    const ant = Object.values(unicos), lento = ant.filter(r => r.taxaMin <= 2 && r.nRedes >= 4);
    if (lento.length) por('atencao', 'config', `Até ${Math.max(...lento.map(r => r.nRedes))} redes por antena com taxa mínima de ${Math.min(...lento.map(r => r.taxaMin))} Mbps`,
      `${onde(lento.map(r => nome(r.id)))}. Cada rede repete seus avisos na taxa mínima e gasta tempo de ar, além de segurar aparelhos distantes.`,
      'Suba a taxa mínima do 2.4 GHz para 12 Mbps (confirme antes se algum equipamento IoT é só 802.11b) e elimine redes sem uso.');

    // 9. Potencia
    const alta = ant.filter(r => r.banda === '5' && r.tx > 20);
    if (alta.length) por('atencao', 'potencia', 'Potência alta demais em 5 GHz', `${onde(alta.map(r => `${nome(r.id)}: ${r.tx} dBm`))}. Notebooks transmitem perto de 15 dBm: ouvem a antena, mas ela não os ouve bem.`, 'Reduza para 15 a 18 dBm.');
    for (const a of ctx.antenas) {
      const r5 = ant.find(r => a.radios.includes(r.id) && r.banda === '5'), r2 = ant.find(r => a.radios.includes(r.id) && r.banda === '2.4');
      if (r5 && r2 && r5.tx != null && r2.tx != null && r2.tx > r5.tx - 3) por('atencao', 'potencia', `"${a.nome}": 2.4 GHz forte demais em relação ao 5 GHz`,
        `2.4 GHz com ${r2.tx} dBm e 5 GHz com ${r5.tx} dBm. O 2.4 alcança mais longe, então os notebooks acabam preferindo a banda lenta.`, `Deixe o 2.4 GHz cerca de 6 dB abaixo do 5 GHz (perto de ${r5.tx - 6} dBm).`);
    }

    // 10. Este notebook e comparacao entre marcas
    const mq = ctx.maquina || {};
    if (mq.driverData) {
      const anos = (ctx.agora - Date.parse(mq.driverData)) / 31557600e3;
      if (anos > 3) por('atencao', 'cliente', `Driver Wi-Fi deste notebook tem ${Math.floor(anos)} anos`, `${mq.placa}, versão ${mq.driver}, de ${mq.driverData.split('-').reverse().join('/')}.`, 'Atualize pelo site do fabricante do notebook ou da placa e meça de novo.');
    }
    if (mq.suspeitos && mq.suspeitos.length) por('atencao', 'cliente', 'Programa que interfere na rede instalado', mq.suspeitos.join(', ') + '. Esses programas priorizam ou alternam conexões e podem causar lentidão e oscilação.', 'Desative o serviço temporariamente e compare a estabilidade aqui.');

    const dell = l => /dell/i.test((l.maquina && l.maquina.fabricante) || '');
    const pts = locais.concat(antigos).filter(l => !l.aoVivo && l.maquina), dl = pts.filter(dell), ou = pts.filter(l => !dell(l)), difs = [];
    for (const d of dl) for (const o of ou) if (Math.hypot(d.x - o.x, d.y - o.y) <= 2) for (const r of d.radios) {
      const q = o.radios.find(x => x.id === r.id);
      if (q && r.nossa) difs.push(r.rssi - q.rssi);
    }
    if (difs.length >= 3) {
      const m = mediana(difs), t = l => mediana(l.map(p => (p.conexao && p.conexao.trocas) || 0));
      por(m <= -6 ? 'serio' : 'info', 'cliente', m <= -6 ? `Os Dell recebem ${n0(-m)} dB a menos no mesmo lugar` : 'Os Dell recebem sinal equivalente ao dos outros notebooks',
        `${difs.length} comparações de antena em pontos a até 2 m. Trocas de antena por medição: Dell ${t(dl)}, outros ${t(ou)}.`,
        m <= -6 ? 'Isso aponta para o notebook (placa, antena interna ou driver), não para as antenas do prédio. Atualize driver e BIOS; se continuar, teste com uma placa Intel.' : 'A recepção não explica a queixa. Verifique driver, roaming e programas como SmartByte e Dell Optimizer nos Dell.');
    } else por('info', 'cliente', dl.length ? 'Falta medir os mesmos pontos com outro notebook' : 'Falta medir com um notebook Dell',
      `${dl.length} ponto(s) medidos com Dell e ${ou.length} com outras marcas. Para comparar, são necessários os mesmos lugares com os dois.`,
      'Instale o Mapa Wi-Fi em um Dell que apresenta o problema, importe este mapa, meça os mesmos pontos, exporte lá e importe aqui em "Somar pontos ao andar aberto".');

    // 11. O que ficou fora da conclusao
    if (antigos.length) {
      const lista = [...antigos].sort((a, b) => { const x = melhor(a.radios, '5'), y = melhor(b.radios, '5'); return (x ? x.rssi : -100) - (y ? y.rssi : -100); });
      por('info', 'antigos', `${antigos.length} ponto(s) desatualizado(s), fora desta conclusão`,
        `Motivo: ${[...new Set(antigos.map(p => p.antigo))].slice(0, 3).join('; ')}. No mapa eles aparecem vazados.`,
        `Meça esses lugares de novo, começando pelos que tinham o sinal mais fraco: ${lista.slice(0, 6).map(p => p.nome).join(', ')}.`);
    }
    if (longe) por('info', 'longe', 'Você está longe das antenas do mapa', 'Nenhuma antena marcada no mapa é ouvida daqui. As conclusões sobre canal e sinal do piso usam só os pontos medidos lá.', 'Para ver o piso ao vivo, volte para perto de uma das antenas marcadas.');

    A.sort((a, b) => ORDEM[a.nivel] - ORDEM[b.nivel]);

    // Resposta direta: e potencia?
    const tem = (tema, ...n) => A.some(a => a.tema === tema && n.includes(a.nivel));
    const medidos = locais.filter(l => !l.aoVivo).length;
    let v;
    if (!ant.length && ctx.desligada) v = { titulo: 'Nenhuma medição válida neste andar', texto: 'Inicie a leitura e meça os lugares no mapa.' };
    else if (!ant.length) v = { titulo: 'Aguardando leitura das antenas', texto: 'A primeira varredura leva cerca de 5 segundos.' };
    else {
      const canal = A.some(a => a.tema === 'canal' && /disputando/.test(a.titulo) && a.nivel !== 'atencao'), fraco = tem('cobertura', 'critico', 'serio');
      if (canal && fraco) v = { titulo: 'Há conflito de canal e também falta de sinal', texto: 'Separe os canais primeiro. Depois trate a cobertura nos pontos fracos: subir a potência antes disso aumentaria o conflito.' };
      else if (canal) v = { titulo: 'O principal problema é o canal, não falta de potência', texto: 'As antenas se ouvem forte e usam o mesmo canal. Separe os canais antes de mexer na potência.' };
      else if (fraco) v = { titulo: 'Falta sinal em parte do ambiente', texto: 'Veja abaixo se o caso é de potência, parede ou posição da antena.' };
      else if (disp.length && r10 >= 2) v = { titulo: 'O sinal sobra: as antenas estão se sobrepondo', texto: 'O ajuste é reduzir a potência de uma delas, não aumentar.' };
      else if (tem('latencia', 'critico', 'serio')) v = { titulo: 'O sinal está bom; a instabilidade vem de outro trecho', texto: 'Veja abaixo onde os pacotes se perdem.' };
      else if (tem('oscilacao', 'critico', 'serio')) v = { titulo: 'O sinal está bom, mas o notebook troca demais de antena', texto: 'Investigue as regras de roaming.' };
      else v = { titulo: 'Nenhum problema grave de sinal até aqui', texto: 'Meça mais pontos, principalmente onde há reclamação.' };
      if (medidos < 5) v.texto += ` Conclusão preliminar: ${medidos} ponto(s) atual(is). Meça pelo menos 5.`;
      else v.texto += ` Baseado em ${medidos} ponto(s) atual(is)${longe || !aqui ? '' : ' e na leitura ao vivo'}.${antigos.length ? ` Faltam ${antigos.length} lugar(es) para medir de novo.` : ''}`;
    }
    return { veredito: v, achados: A, plano: planoCanais(doPiso, marcadas), latencia: lat };
  }

  window.Diag = { L, mediana, radioId, agruparRadios, redesDaCasa, mesmoCanal, melhor, folgaCanal, potenciaEstimada, MATERIAIS, material, barreiras, dentro, estadoRadios, motivoAntigo, diagnosticar };
})();
