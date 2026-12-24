# Testa as Alteracoes (etapa 3) na tela real, com uma rede simulada e o relogio acelerado (20 s por segundo).
# Nao usa a placa de Wi-Fi nem o MapaWifi.exe. Requer o mesmo que quadro.py.
# Uso: python testes/alteracoes.py [pasta para salvar capturas]
import json, pathlib, re, sys
from playwright.sync_api import sync_playwright

R = pathlib.Path(__file__).resolve().parent.parent
CSP = re.search(r'Seguranca = "([^"]+)"', (R / 'src/Rotas.cs').read_text('utf-8')).group(1)
TIPO = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript'}
MAPA = {'v': 1, 'larguraM': 30, 'proporcao': 0.5, 'planta': None, 'ssids': ['Rede'], 'simular': {}, 'paredes': [], 'pontos': [],
        'antenas': [{'id': 'h', 'nome': 'Hall', 'x': 5, 'y': 5, 'radios': ['aa:00:00:00:01:0|5']}, {'id': 'c', 'nome': 'Copa', 'x': 15, 'y': 5, 'radios': ['aa:00:00:00:02:0|5']}]}
# Rede simulada, deterministica. REDE guarda o estado atual; SIM.passar(s) avanca o relogio.
REDE = r'''
(() => {
  const m = %s; SIM.arq.t = m; SIM.indice().locais.push({ id: 'l', nome: 'Local', andares: [{ id: 't', nome: 'Terreo' }] }); SIM.indice().aberto = 't';
  const R = window.REDE = { t: 1797428860000, leitura: 'desligada', perda: 0, gw: 5, desl: 0, off: false, caiu: false, ritmo: 20, aps: [['1', 36, -55, 15], ['2', 36, -66, 15], ['3', 149, -70, 15], ['4', 44, -74, 15], ['5', 157, -78, 15]] };
  let am = [], ev = [], seq = 0, vt = 0, ants = [], k = 0;
  SIM.ligar = s => { R.leitura = s ? 'ligada' : 'desligada'; };
  R.evento = (tipo, x) => ev.push({ t: R.t, tipo, de: 'aa:00:00:00:01:00', para: 'aa:00:00:00:02:00', rssi: -60, ...x });
  R.passar = s => { for (let i = 0; i < s; i++) {
    R.t += 1000; k++; if (R.leitura !== 'ligada') continue;
    const on = !R.off && !R.caiu, ap = R.aps[0], perdeu = R.perda && k %% Math.round(100 / R.perda) === 0;
    am.push({ t: R.t, ssid: on ? 'Rede' : null, bssid: on ? 'aa:00:00:00:01:00' : null, rssi: on ? ap[2] + R.desl + k %% 2 : null, canal: ap[1], rx: 80, tx: 80, gw: on && !perdeu ? R.gw + k %% 3 : null, net: on && !perdeu ? R.gw + 15 + k %% 3 : null, varrendo: R.t %% 20000 < 10000 });
    if (R.t %% 20000 === 0 && !R.off) { seq++; vt = R.t; ants = R.aps.map(a => ({ bssid: `aa:00:00:00:0${a[0]}:01`, ssid: 'Rede', rssi: a[2] + R.desl, canal: a[1], banda: '5', largura: 20, padrao: 'ac', txPower: a[3], utilizacao: 10, estacoes: 1, taxaMinima: 12 })); }
  } };
  SIM.estado = desde => { R.passar(R.ritmo); return { agora: R.t, leitura: R.leitura, amostras: am.filter(a => a.t > desde), varredura: { seq, t: vt, antenas: ants }, eventos: ev, historico: [], gateway: 'x', erro: null }; };
})();'''
falhas = 0
def conferir(nome, ok, extra=''):
    global falhas
    falhas += not ok
    print(('OK     ' if ok else 'FALHA  ') + nome + ('' if ok else f'  -> {extra}'))
def servir(rota):
    a = R / 'web' / (rota.request.url.split('/', 3)[3].split('?')[0] or 'index.html')
    if not a.is_file(): return rota.fulfill(status=404)
    rota.fulfill(body=a.read_bytes(), headers={'Content-Type': TIPO[a.suffix] + '; charset=utf-8', 'Content-Security-Policy': CSP})

with sync_playwright() as pw:
    b = pw.chromium.launch()
    def abrir(mapa=MAPA, url='http://mapa.test/', ligar=True):
        pg = b.new_page(viewport={'width': 1300, 'height': 1000}); pg.erros = []
        pg.on('pageerror', lambda e: pg.erros.append(str(e))); pg.on('console', lambda m: m.type == 'error' and pg.erros.append(m.text)); pg.on('dialog', lambda d: (pg.erros.append('dialogo: ' + d.message) if d.type == 'alert' and not pg.espera else None, d.accept())); pg.espera = False
        pg.route('http://mapa.test/**', servir)
        if 'demo' not in url: pg.add_init_script((R / 'testes/simulado.js').read_text('utf-8') + REDE % json.dumps(json.dumps(mapa)))
        pg.goto(url); pg.locator('#veredito b').wait_for()
        if ligar and 'demo' not in url: pg.click('#leitura')
        return pg
    T = lambda: pg.locator('#testeTexto').inner_text()
    H = lambda: pg.locator('#listaAlteracoes').inner_text()
    espera = lambda txt, s=40: pg.locator('#testeTexto', has_text=txt).wait_for(timeout=s * 1000)
    def confirmar(): pg.click('#altOk'); pg.locator('#altNova').wait_for(state='hidden')
    fim = lambda s=60: pg.locator('#altNova').wait_for(state='visible', timeout=s * 1000)
    rede = lambda js: pg.evaluate('R => {' + js + '}', pg.evaluate_handle('REDE'))
    def salvo(): pg.wait_for_timeout(600); return json.loads(pg.evaluate('SIM.arq.t'))
    ultima = lambda: pg.locator('.alteracao').first.inner_text()
    def pronta(cedo=False): espera('pode alterar quando quiser'); pg.wait_for_timeout(0 if cedo else 19000)  # janela de antes toda renovada
    def manual(tipo='config', antena='', obs=''):
        pg.click('#altNova'); pg.select_option('#altTipo', tipo); pg.select_option('#altAntena', antena); pg.fill('#altObs', obs); confirmar(); fim()

    # 1. mudanca percebida sozinha, com melhora
    pg = abrir(ligar=False)
    conferir('leitura desligada: orienta a iniciar', 'Inicie a leitura' in T()); pg.click('#leitura')
    conferir('sem leitura guardada: avisa que ainda esta guardando', 'Guardando como a rede' in T() or 'Inicie' in T())
    rede('R.perda = 12; R.gw = 30'); pronta()
    rede("R.aps[0][1] = 149; R.aps[2][1] = 44; R.perda = 0; R.gw = 5"); espera('Mudança percebida em Hall')
    conferir('percebe a mudanca de canal sozinho', 'canal 5 GHz de 36 para 149' in T(), T())
    pg.click('#altNova'); conferir('dialogo ja vem preenchido e com o antes pronto', 'já está guardado' in pg.locator('#altPronto').inner_text() and pg.locator('#altManual').is_hidden())
    if len(sys.argv) > 1: pg.screenshot(path=sys.argv[1] + '/dialogo.png')
    confirmar(); conferir('uma alteracao por vez: botao some durante o teste', pg.locator('#altNova').is_hidden() and 'Testando' in T(), T())
    pg.locator('#mapa').scroll_into_view_if_needed(); pg.espera = True; pg.click('#mapa'); pg.espera = False; pg.wait_for_timeout(200)
    conferir('nao mede pelo mapa durante o teste', pg.locator('#medindo').is_hidden())
    fim(); a = salvo()['alteracoes'][0]
    conferir('termina sozinho e diz que melhorou', 'Melhorou' in ultima() and 'Mantenha' in ultima() and a['estado'] == 'pronto', ultima())
    conferir('o depois comeca depois de a rede assentar', a['depois']['ini'] >= a['mudancas'][0]['t'] + 60000 and a['antes']['fim'] < a['mudancas'][0]['t'], a)
    conferir('perda sem contar pings durante a varredura', 0 < a['antes']['n'] < 200 and a['antes']['gw']['perda'] > 5, a['antes'])
    if len(sys.argv) > 1: pg.locator('#secAlteracoes').screenshot(path=sys.argv[1] + '/historico.png')

    # 2. piora registrada a mao
    t1 = a['depois']['ini']; pronta(True); rede('R.gw = 90'); manual('cabo', '', 'Troquei a porta do switch')
    conferir('piora: manda desfazer', 'Piorou' in ultima() and 'Desfaça' in ultima() and 'porta do switch' in ultima(), ultima())
    conferir('o antes da segunda nao alcanca o periodo da primeira', salvo()['alteracoes'][1]['antes']['ini'] >= t1)
    conferir('historico guarda as duas, a mais nova primeiro', pg.locator('.alteracao').count() == 2 and pg.locator('[data-retestar]').count() == 1)

    # 3. sem efeito + suspensao que nao vira queda
    pronta(); pg.click('#altNova'); pg.select_option('#altTipo', 'outra'); confirmar(); pg.wait_for_timeout(5000)
    rede("R.t += 60000; R.evento('suspensao'); R.passar(3); R.evento('queda')"); fim()
    conferir('sem efeito: nao inventa diferenca', 'Sem diferença clara' in ultima(), ultima())
    conferir('suspensao e avisada e nao conta como queda', 'suspenso' in ultima() and salvo()['alteracoes'][-1]['depois']['quedas'] == 0, ultima())

    # 4. Wi-Fi desligado no notebook
    pronta(); pg.click('#altNova'); confirmar(); pg.wait_for_timeout(5000); rede("R.evento('queda'); R.off = true"); pg.wait_for_timeout(5000); rede('R.off = false'); fim()
    d = salvo()['alteracoes'][-1]['depois']; conferir('Wi-Fi desligado nao vira queda', d['quedas'] == 0 and d['desligado'] and 'ficou desligado' in ultima(), d)

    # 5. a rede caiu de verdade: antenas continuam sendo ouvidas
    pronta(); pg.click('#altNova'); confirmar(); rede("R.caiu = true; R.evento('queda')"); fim(90)
    conferir('conexao que nao volta e piora, nao falta de leitura', 'Piorou' in ultima() and 'sem conexão' in ultima(), ultima())
    rede('R.caiu = false')

    # 6. notebook mudou de lugar; depois testa de novo no lugar certo
    pronta(); pg.click('#altNova'); confirmar(); rede('R.desl = -14'); fim()
    conferir('notebook mudou de lugar: inconclusivo', 'mudado de lugar' in ultima(), ultima())
    rede('R.desl = 0'); pg.wait_for_timeout(1200); pg.click('[data-retestar]'); pg.locator('#altNova').wait_for(state='hidden'); fim()
    conferir('testar de novo resolve', 'Sem diferença clara' in ultima(), ultima())

    # 7. outra antena mudou no meio
    pronta(); pg.click('#altNova'); pg.select_option('#altAntena', 'h'); confirmar(); pg.wait_for_timeout(5000); rede('R.aps[1][1] = 157'); fim()
    conferir('outra alteracao no meio: inconclusivo e diz qual', 'outra alteração aconteceu' in ultima() and 'Copa, canal 5 GHz de 36 para 157' in ultima(), ultima())
    conferir('a outra nao vira novo aviso', 'percebida' not in T(), T())
    n = pg.locator('.alteracao').count(); rede('R.aps[1][1] = 36'); espera('Mudança percebida em Copa'); pg.click('#altIgnorar'); pg.wait_for_timeout(1300)
    conferir('"Nao fui eu" dispensa o aviso', 'percebida' not in T() and pg.locator('.alteracao').count() == n)

    # 8. pontos do mapa antes e depois; andar pelo mapa invalida o antes
    pg.click('[data-xalt] >> nth=0'); pg.wait_for_timeout(300); conferir('excluir registro', pg.locator('.alteracao').count() == n - 1)
    rede('R.aps[0][2] = -80; R.aps[1][2] = -80'); pg.locator('#mapa').scroll_into_view_if_needed()
    def medir():
        pg.click('#mapa', position={'x': 200, 'y': 200}); pg.locator('#medInfo', has_text=re.compile(r'^[3-9] leitura')).wait_for(timeout=20000); pg.click('#medFim')
    medir(); pg.click('#altNova')
    conferir('logo depois de andar medindo, nao ha antes valido', 'Não há leitura suficiente' in pg.locator('#altPronto').inner_text()); pg.click('#altOk'); pg.wait_for_timeout(300)
    conferir('sem antes: fica no historico', 'Sem leitura de antes' in ultima(), ultima())
    rede('R.aps[0][2] = -55'); pg.wait_for_timeout(1500); medir(); pg.wait_for_timeout(1200)
    conferir('compara os pontos do mapa', '1 lugar(es), 1 melhor(es)' in ultima(), ultima())

    # 9. antena mudada de lugar abre o registro
    pg.click('[data-f=mover]'); pg.locator('#mapa').scroll_into_view_if_needed(); c = pg.locator('#mapa').bounding_box(); k = (c['width'] - 2) / 30
    pg.mouse.move(c['x'] + 1 + 15 * k, c['y'] + 1 + 5 * k); pg.mouse.down(); pg.mouse.move(c['x'] + 20 * k, c['y'] + 8 * k, steps=4); pg.mouse.up(); pg.click('[value=fisica]'); pg.wait_for_timeout(300)
    conferir('mudanca fisica da antena abre o registro preenchido', pg.locator('#dlgAlteracao').is_visible() and pg.input_value('#altTipo') == 'posicao' and pg.input_value('#altAntena') == 'c'); pg.keyboard.press('Escape')
    conferir('nenhum erro na tela', not pg.erros, pg.erros)

    # 10. fechar e abrir: o historico volta igual; arquivo malicioso nao passa
    m = salvo(); pg = abrir(m, ligar=False); conferir('historico sobrevive a reabrir', pg.locator('.alteracao').count() == len(m['alteracoes']) and not pg.erros, pg.erros)
    ruim = {**m, 'alteracoes': [{'t': 1, 'alvo': '<img src=x onerror=alert(1)>', 'estado': 'testando', 'antes': {'n': 'x'}, 'mudancas': [None, 3]}, 7, {**m['alteracoes'][0], 'depois': {'n': 1}}]}
    pg = abrir(ruim, ligar=False); conferir('registro estragado nao derruba a tela', pg.locator('.alteracao').count() == 2 and pg.locator('.alteracao img').count() == 0 and not pg.erros, pg.erros)

    # 11. demonstracao
    pg = abrir(url='http://mapa.test/?demo=1'); espera('pode alterar quando quiser'); pg.click('#altSimular'); espera('Mudança percebida em Comercial'); pg.click('#altNova'); confirmar(); fim(90)
    conferir('demonstracao: do aviso ate a melhora', 'Melhorou' in ultima() and not pg.erros, (ultima(), pg.erros))
    if len(sys.argv) > 1: pg.screenshot(path=sys.argv[1] + '/demo3.png', full_page=True)
    b.close()
print('\nTudo certo.' if not falhas else f'\n{falhas} falha(s).'); sys.exit(bool(falhas))
