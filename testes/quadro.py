# Testa o Quadro (etapa 2) na tela real, com servidor simulado. Nao usa a placa de Wi-Fi nem o MapaWifi.exe.
# Requer: pip install playwright  e  playwright install chromium
# Uso: python testes/quadro.py [pasta para salvar capturas]
import json, pathlib, re, sys
from playwright.sync_api import sync_playwright

R = pathlib.Path(__file__).resolve().parent.parent
CSP = re.search(r'Seguranca = "([^"]+)"', (R / 'src/Rotas.cs').read_text('utf-8')).group(1)
TIPO = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript'}
AGORA = 1797428860770
R5, R2 = 'aa:00:00:00:01:0|5', 'aa:00:00:00:01:0|2.4'
radio = lambda i, v: {'id': i, 'banda': i.split('|')[1], 'canal': 36, 'largura': 20, 'rssi': v, 'ssids': ['Rede'], 'nRedes': 1, 'tx': 15, 'util': 5, 'estacoes': 1, 'taxaMin': 12, 'padrao': 'ac'}
ponto = lambda i, x, y, v: {'id': i, 'nome': 'Ponto ' + i, 'x': x, 'y': y, 't': AGORA - 600000, 'n': 3, 'maquina': {'fabricante': 'X'}, 'radios': [radio(R5, v)], 'conexao': {'trocas': 0}}
# Mapa no formato da etapa 1: sem salas, materiais nem alturas.
MAPA = {'v': 1, 'larguraM': 20, 'proporcao': 0.5, 'planta': None, 'ssids': ['Rede'], 'simular': {},
        'paredes': [{'x1': 10, 'y1': 1, 'x2': 10, 'y2': 9}, {'x1': 10, 'y1': 1, 'x2': 16, 'y2': 1}],
        'antenas': [{'id': 'a', 'nome': 'Hall', 'x': 5, 'y': 5, 'radios': [R5, R2]}],
        'pontos': [ponto('1', 3, 3, -50), ponto('2', 14, 5, -80)]}
falhas = 0

def conferir(nome, ok, extra=''):
    global falhas
    falhas += not ok
    print(('OK     ' if ok else 'FALHA  ') + nome + ('' if ok else f'  -> {extra}'))

def servir(rota):
    p = rota.request.url.split('/', 3)[3].split('?')[0] or 'index.html'
    a = R / 'web' / p
    if not a.is_file(): return rota.fulfill(status=404)
    rota.fulfill(body=a.read_bytes(), headers={'Content-Type': TIPO[a.suffix] + '; charset=utf-8', 'Content-Security-Policy': CSP})

with sync_playwright() as pw:
    b = pw.chromium.launch()
    def abrir(url='http://mapa.test/', mapa=MAPA, simular=True):
        pg = b.new_page(viewport={'width': 1400, 'height': 950}); pg.erros = []
        pg.on('pageerror', lambda e: pg.erros.append(str(e))); pg.on('console', lambda m: m.type == 'error' and pg.erros.append(m.text))
        pg.route('http://mapa.test/**', servir)
        if simular:
            pg.add_init_script((R / 'testes/simulado.js').read_text('utf-8') + f";(()=>{{const m={json.dumps(json.dumps(mapa))};SIM.arq.t=m;SIM.indice().locais.push({{id:'l',nome:'Local',andares:[{{id:'t',nome:'Terreo'}}]}});SIM.indice().aberto='t';}})()")
        pg.goto(url); pg.locator('#veredito b').wait_for()
        return pg
    pg = abrir()
    def salvo():  # espera a gravacao automatica e devolve o que foi para o disco
        pg.wait_for_timeout(600); return json.loads(pg.evaluate('SIM.arq.t'))
    def tela(x, y, larg=20):
        c = pg.locator('#mapa').bounding_box(); k = (c['width'] - 2) / larg
        return c['x'] + 1 + x * k, c['y'] + 1 + y * k
    def arrastar(a, d, solta=True):
        pg.mouse.move(*tela(*a)); pg.mouse.down(); pg.mouse.move(*tela((a[0]+d[0])/2, (a[1]+d[1])/2), steps=4); pg.mouse.move(*tela(*d), steps=4)
        if solta: pg.mouse.up()
    def clicar(x, y): pg.mouse.move(*tela(x, y)); pg.mouse.click(*tela(x, y))
    usar = lambda f: pg.click(f'[data-f={f}]')
    quase = lambda a, v, e=.12: abs(a - v) < e
    texto = lambda s: pg.locator(s).inner_text()

    pg.locator('#mapa').scroll_into_view_if_needed()
    conferir('mapa da etapa 1 abre e nada e regravado', 'Hall' in texto('#achados') and json.loads(pg.evaluate('SIM.arq.t')) == MAPA)

    # antenas
    usar('mover'); arrastar((5, 5), (7, 6))
    conferir('arrastar antena pergunta o motivo e ainda nao grava', pg.locator('#dlgMover').is_visible() and salvo()['antenas'][0]['x'] == 5)
    pg.click('#dlgMover [value=cancelar]'); conferir('cancelar mantem a antena', salvo()['antenas'][0]['x'] == 5)
    arrastar((5, 5), (7, 6)); pg.click('[value=corrigir]'); m = salvo()
    conferir('corrigir: antena anda e medicoes continuam valendo', quase(m['antenas'][0]['x'], 7) and quase(m['antenas'][0]['y'], 6) and 'movidaEm' not in m['antenas'][0] and 'desatualizado' not in texto('#legenda'), m['antenas'])
    pg.keyboard.press('Control+z'); conferir('Ctrl+Z volta a antena', salvo()['antenas'][0]['x'] == 5)
    pg.keyboard.press('Control+y'); conferir('Ctrl+Y refaz', quase(salvo()['antenas'][0]['x'], 7))
    pg.keyboard.press('Control+z')
    arrastar((5, 5), (7, 6)); pg.click('[value=fisica]'); m = salvo()
    conferir('mudanca fisica: medicoes antigas ficam desatualizadas', m['antenas'][0].get('movidaEm') and 'medir de novo (2)' in texto('#legenda') and 'Hall mudou de lugar' in texto('#achados'), texto('#legenda'))
    pg.click('#desfazer'); conferir('desfazer a mudanca fisica reativa as medicoes', 'desatualizado' not in texto('#legenda') and 'movidaEm' not in salvo()['antenas'][0])

    # paredes
    clicar(10, 7); conferir('clicar na parede abre as propriedades', pg.locator('#pMaterial').is_visible())
    pg.select_option('#pMaterial', 'concreto'); m = salvo()
    conferir('material gravado e usado no diagnostico', m['paredes'][0].get('material') == 'concreto' and 'concreto: perda típica de 20 dB' in texto('#achados'), texto('#achados')[:500])
    pg.fill('#pAltura', '1.2'); pg.keyboard.press('Tab'); m = salvo()
    conferir('meia parede baixa nao conta como barreira', m['paredes'][0].get('altura') == 1.2 and 'no caminho' not in texto('#achados'), texto('#achados')[:500])
    pg.fill('#pAltura', '99'); pg.keyboard.press('Tab'); conferir('altura absurda e recusada', salvo()['paredes'][0].get('altura') == 1.2 and pg.input_value('#pAltura') == '1.2')
    pg.fill('#pAltura', ''); pg.keyboard.press('Tab'); pg.select_option('#pMaterial', 'drywall'); salvo()
    conferir('parede leve nao leva a culpa', 'drywall' in texto('#achados') and 'derruba o sinal' not in texto('#achados'))
    pg.locator('#mapa').scroll_into_view_if_needed()
    arrastar((10, 1), (9, 2)); w = salvo()['paredes']
    conferir('canto compartilhado: as duas paredes acompanham', quase(w[0]['x1'], 9) and w[0]['x1'] == w[1]['x1'] and w[0]['y1'] == w[1]['y1'] and w[0]['y2'] == 9, w)
    arrastar((9.5, 5.5), (11.5, 5.5)); w2 = salvo()['paredes'][0]
    conferir('parede inteira anda sem mudar de tamanho', quase(w2['x2'], 12) and quase(w2['y2'], 9) and quase((w2['x2']-w2['x1'])**2 + (w2['y2']-w2['y1'])**2, (w[0]['x2']-w[0]['x1'])**2 + (w[0]['y2']-w[0]['y1'])**2, 1e-6), w2)
    antes = salvo(); arrastar((11.5, 5.5), (15, 5.5), solta=False); pg.keyboard.press('Escape'); pg.mouse.up()
    conferir('Esc no meio do arrasto devolve tudo', salvo()['paredes'] == antes['paredes'])
    usar('parede'); pg.select_option('#pMaterial', 'vidro'); clicar(16.1, 1.1); clicar(16.05, 6); w = salvo()['paredes'][-1]
    conferir('parede nova gruda na ponta vizinha, fica reta e leva o material', len(salvo()['paredes']) == 3 and w['x1'] == 16 and w['x2'] == 16 and w['material'] == 'vidro', w)

    # salas
    usar('sala'); arrastar((1, 1), (6, 4)); pg.fill('#salaNome', '<b>Sala 1</b>'); pg.keyboard.press('Enter'); s = salvo().get('salas', [])
    conferir('sala por arrasto, nome confirmado com Enter', len(s) == 1 and s[0]['nome'] == '<b>Sala 1</b>' and quase(s[0]['pts'][2]['x'], 6), s)
    for q in ((12, 3), (18, 3), (18, 8), (12, 8), (12, 3)): clicar(*q)
    pg.fill('#salaNome', 'Laboratório'); pg.click('#dlgSala .forte'); s = salvo()['salas']
    conferir('sala canto a canto', len(s) == 2 and len(s[1]['pts']) == 4, s)
    conferir('diagnostico cita a sala do ponto', 'Ponto 2 (Laboratório)' in texto('#achados'), texto('#achados')[:400])
    usar('mover'); clicar(16.5, 7); arrastar((18, 8), (19, 9)); s = salvo()['salas']
    conferir('canto da sala pode ser ajustado', quase(s[1]['pts'][2]['x'], 19) and quase(s[1]['pts'][0]['x'], 12), s[1])
    pg.keyboard.press('Delete'); conferir('Delete remove a sala selecionada', len(salvo()['salas']) == 1)
    clicar(2, 3.6); pg.fill('#pNome', 'Recepção'); pg.keyboard.press('Tab'); conferir('renomear sala pelo painel', salvo()['salas'][0]['nome'] == 'Recepção')

    # pontos, apagar, escala (sem selecao antes: o painel nao pode empurrar o mapa durante o arrasto)
    pg.keyboard.press('Escape')
    arrastar((3, 3), (4, 3.5)); conferir('ponto pode ser reposicionado', quase(salvo()['pontos'][0]['x'], 4) and quase(salvo()['pontos'][0]['y'], 3.5))
    usar('apagar'); clicar(4, 3.5); conferir('apagar remove so o ponto', [p['id'] for p in salvo()['pontos']] == ['2'])
    pg.keyboard.press('Control+z'); conferir('ponto apagado volta com as leituras', len(salvo()['pontos'][0]['radios']) == 1)
    pg.fill('#largura', '40'); pg.keyboard.press('Tab'); m = salvo()
    conferir('mudar a largura escala tudo junto', m['larguraM'] == 40 and quase(m['antenas'][0]['x'], 10) and quase(m['salas'][0]['pts'][2]['x'], 12, .3))
    pg.click('#desfazer'); m = salvo(); conferir('desfazer a escala', m['larguraM'] == 20 and m['antenas'][0]['x'] == 5 and pg.input_value('#largura') == '20')

    # zoom
    pg.locator('#mapa').scroll_into_view_if_needed(); usar('mover'); pg.mouse.move(*tela(5, 5)); pg.keyboard.down('Control'); pg.mouse.wheel(0, -230); pg.wait_for_timeout(100); pg.mouse.wheel(0, -230); pg.wait_for_timeout(150); pg.keyboard.up('Control')
    conferir('Ctrl + roda aproxima', int(texto('#zoom')[:-1]) > 150, texto('#zoom'))
    z = int(texto('#zoom')[:-1]) / 100; c = tela(5, 5); pg.mouse.move(*c); pg.mouse.down(); pg.mouse.move(c[0] + 30, c[1], steps=4); pg.mouse.up(); pg.click('[value=corrigir]')
    k = (pg.locator('#mapa').bounding_box()['width'] - 2) / 20
    conferir('com zoom, o arrasto respeita a escala', quase(salvo()['antenas'][0]['x'], 5 + 30 / k / z, .03), salvo()['antenas'][0]['x'])
    if len(sys.argv) > 1: pg.locator('#secMapa').screenshot(path=sys.argv[1] + '/zoom.png')
    pg.click('#zoom'); conferir('botao do zoom mostra o andar inteiro', texto('#zoom') == '100%')

    for _ in range(40): pg.keyboard.press('Control+z')
    conferir('desfazer tudo devolve o mapa original', {**salvo(), 'salas': 0} == {**MAPA, 'salas': 0} and salvo()['salas'] == [], salvo())
    conferir('desfazer fica desligado no fim', pg.locator('#desfazer').is_disabled())

    # Enter em outros dialogos
    usar('antena'); clicar(5, 5); pg.fill('#antNome', 'Hall 2'); pg.keyboard.press('Enter'); m = salvo()
    conferir('Enter no nome salva a antena em vez de remover', [a['nome'] for a in m['antenas']] == ['Hall 2'], m['antenas'])
    clicar(12, 5); conferir('aviso de leitura desligada aparece por extenso', 'A leitura está desligada' in texto('#antRadios') and '${' not in texto('#antRadios')); pg.click('#dlgAntena [value=cancelar]')
    pg.click('#novo'); pg.fill('#novoNome', 'Andar 2'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    conferir('Enter cria o andar; historico nao passa de um andar para outro', 'Andar 2' in texto('#andar') and pg.locator('#desfazer').is_disabled())
    conferir('nenhum erro na tela', not pg.erros, pg.erros)

    # importacao
    import tempfile, os
    def importar(d):
        with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f: json.dump(d, f)
        msgs = []; pg.once('dialog', lambda x: (msgs.append(x.message), x.accept())); pg.set_input_files('#arqProjeto', f.name); pg.wait_for_timeout(300); os.unlink(f.name); return msgs
    conferir('importacao recusa sala estragada', importar({**MAPA, 'salas': [{'nome': 'x', 'pts': [{'x': 1}]}]}) != [])
    conferir('importacao aceita mapa com salas', importar({**MAPA, 'salas': [{'id': 's', 'nome': 'x', 'pts': [{'x': 1, 'y': 1}, {'x': 2, 'y': 1}, {'x': 2, 'y': 2}]}]}) == [] and pg.locator('#dlgNovo').is_visible())

    # demonstracao: medir ao vivo no meio das edicoes
    pg = abrir('http://mapa.test/?demo=1', simular=False); pg.locator('#mapa').scroll_into_view_if_needed(); pg.wait_for_timeout(1200)
    n = lambda: int(re.search(r'(\d+) ponto\(s\) atual', texto('#legenda')).group(1)); n0 = n()
    usar('parede'); 
    for q in ((2, 11), (6, 11)): pg.mouse.click(*tela(*q, 26))
    usar('medir'); pg.mouse.click(*tela(20, 6, 26)); pg.locator('#medInfo', has_text=re.compile(r'^[1-9]\d* leitura')).wait_for(timeout=20000); pg.click('#medFim')
    n1 = n(); pg.click('#desfazer')
    conferir('desfazer uma parede nao apaga o ponto medido depois dela', n1 == n0 + 1 and n() == n1 and pg.locator('#desfazer').is_disabled(), (n0, n1, n()))
    pg.click('#refazer'); conferir('refazer tambem preserva o ponto', n() == n1)
    if len(sys.argv) > 1:
        usar('mover'); pg.mouse.click(*tela(16, 11, 26)); pg.mouse.move(5, 5); pg.wait_for_timeout(200); pg.screenshot(path=sys.argv[1] + '/demo.png')
        pg.emulate_media(color_scheme='dark'); pg.set_viewport_size({'width': 760, 'height': 1000}); pg.wait_for_timeout(1300); pg.screenshot(path=sys.argv[1] + '/escuro.png')
    conferir('demonstracao sem erros', not pg.erros, pg.erros)
    b.close()
print('\nTudo certo.' if not falhas else f'\n{falhas} falha(s).'); sys.exit(bool(falhas))
