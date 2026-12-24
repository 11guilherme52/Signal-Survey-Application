// Demonstracao com dados SIMULADOS: abra com ?demo=1. Nada e gravado.
(function () {
  'use strict';
  if (!new URLSearchParams(location.search).has('demo')) return;
  const APS = [
    { nome: 'Recepção', x: 5, y: 5, m5: 'aa:00:00:00:01:0', m2: 'aa:00:00:00:02:0', c5: 165, c2: 6 },
    { nome: 'Comercial', x: 9, y: 5, m5: 'aa:00:00:00:03:0', m2: 'aa:00:00:00:04:0', c5: 165, c2: 6 },
    { nome: 'Cozinha', x: 21, y: 10, m5: 'aa:00:00:00:05:0', m2: 'aa:00:00:00:06:0', c5: 136, c2: 11 }
  ];
  const PAREDE = { x1: 16, y1: 0, x2: 16, y2: 14, material: 'concreto' }, REDES = ['Rede_ADM', 'Rede_Alunos'];
  const sala = (id, nome, x1, y1, x2, y2) => ({ id, nome, pts: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }] });
  const SALAS = [sala('s1', 'Atendimento', 1, 1, 15.5, 13), sala('s2', 'Refeitório', 16.5, 1, 25, 13)];
  let pos = { x: 7, y: 6 }, seq = 1, ultimaVar = 0, antenas = [], con = null, ev = [], am = [];
  const ruido = a => (Math.random() - .5) * a;
  const sinal = (ap, p, b5) => {
    const d = Math.max(1, Math.hypot(ap.x - p.x, ap.y - p.y, 1.8)), w = (p.x - 16) * (ap.x - 16) < 0 ? (b5 ? 16 : 9) : 0;
    return Math.round((b5 ? 15 - 47 : 12 - 40) - 30 * Math.log10(d) - w + ruido(3));
  };
  const varrer = p => APS.flatMap(ap => [true, false].flatMap(b5 => REDES.map((ssid, i) => ({
    bssid: (b5 ? ap.m5 : ap.m2) + i, ssid, rssi: sinal(ap, p, b5), canal: b5 ? ap.c5 : ap.c2, banda: b5 ? '5' : '2.4', largura: 20, padrao: '802.11ac',
    txPower: b5 ? 15 : 12, utilizacao: b5 ? 14 : 62, estacoes: 3, taxaMinima: b5 ? 18 : 1, k: true, v: true, r: false
  })))).filter(b => b.rssi > -92);
  let congestionado = true; // Recepcao e Comercial no mesmo canal: some com DEMO.alterar()
  function passo(quando) {
    const t = quando || Date.now();
    if (t - ultimaVar > 3000) { antenas = varrer(pos); seq++; ultimaVar = t; }
    const c = antenas.filter(b => b.banda === '5' && b.ssid === REDES[0]).sort((a, b) => b.rssi - a.rssi);
    const novo = c[1] && c[0].rssi - c[1].rssi < 3 && Math.random() < .03 ? c[1] : con && c.find(x => x.bssid === con.bssid && x.rssi > c[0].rssi - 8) || c[0];
    if (con && novo.bssid !== con.bssid) ev.push({ t, tipo: 'troca', de: con.bssid, para: novo.bssid, rssi: novo.rssi });
    con = novo;
    am.push({ t, ssid: con.ssid, bssid: con.bssid, rssi: Math.round(con.rssi + ruido(2)), canal: con.canal, rx: 86.7, tx: 86.7, gw: Math.random() < (congestionado ? .12 : .005) ? null : Math.round((congestionado ? 14 : 4) + Math.random() * 9), net: Math.round((congestionado ? 28 : 18) + Math.random() * 12), varrendo: false });
    if (am.length > 600) am.shift();
  }
  for (let i = 240; i >= 0; i--) passo(Date.now() - i * 1000); // abre ja com 4 minutos de leitura
  setInterval(() => passo(), 1000);
  const pt = (x, y, nome, fab, delta) => ({ x, y, nome, fab, delta: delta || 0 });
  const lista = [pt(5, 3, 'Balcão', 'LENOVO'), pt(7, 7, 'Entre as duas', 'LENOVO'), pt(12, 9, 'Mesas', 'LENOVO'), pt(18, 4, 'Copa', 'LENOVO'), pt(21, 12, 'Cozinha', 'LENOVO'), pt(7, 7.5, 'Entre as duas (Dell)', 'Dell Inc.', -8)];
  window.DEMO = {
    alterar() { APS[1].c5 = 149; congestionado = false; ultimaVar = 0; },
    posicao(p) { pos = p; ultimaVar = 0; },
    maquina: { fabricante: 'LENOVO', modelo: 'Simulado', placa: 'Placa simulada', driver: '1.0', driverData: null, suspeitos: [] },
    projeto() {
      return {
        v: 1, larguraM: 26, planta: null, proporcao: 14 / 26, paredes: [PAREDE], salas: SALAS, ssids: REDES, simular: {},
        antenas: APS.map((a, i) => ({ id: 'a' + i, nome: a.nome, x: a.x, y: a.y, radios: [a.m5.slice(0, 16) + '|5', a.m2.slice(0, 16) + '|2.4'] })),
        pontos: lista.map((p, i) => ({
          id: 'p' + i, nome: p.nome, x: p.x, y: p.y, t: Date.now() - 6e5, n: 4, maquina: { fabricante: p.fab, modelo: 'Simulado' },
          radios: Diag.agruparRadios(varrer(p)).map(r => ({ ...r, rssi: r.rssi + p.delta })), conexao: { trocas: p.delta ? 3 : 0 }
        }))
      };
    },
    estado: desde => ({ agora: Date.now(), amostras: am.filter(a => a.t > desde), varredura: { seq, t: ultimaVar, antenas }, eventos: ev, historico: [], gateway: '10.0.0.1', erro: null })
  };
})();
