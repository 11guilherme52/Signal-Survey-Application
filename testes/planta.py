# Testa a importacao de plantas (etapa 4) na tela real, com plantas inventadas de medidas conhecidas (plantas_exemplo.py).
# Requer o mesmo que quadro.py e plantas_exemplo.py.  Uso: python testes/planta.py [pasta para salvar capturas]
import json, pathlib, re, sys, tempfile, time
import plantas_exemplo as X
from playwright.sync_api import sync_playwright

R = pathlib.Path(__file__).resolve().parent.parent
CSP = re.search(r'Seguranca = "([^"]+)"', (R / 'src/Rotas.cs').read_text('utf-8')).group(1)
TIPO = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript'}
VAZIO = {'v': 1, 'larguraM': 25, 'proporcao': 0.5, 'planta': None, 'ssids': [], 'simular': {}, 'paredes': [], 'pontos': [], 'antenas': []}
falhas = 0
def conferir(nome, ok, extra=''):
    global falhas
    falhas += not ok
    print(('OK     ' if ok else 'FALHA  ') + nome + ('' if ok else f'  -> {extra}'))
def servir(rota):
    a = R / 'web' / (rota.request.url.split('/', 3)[3].split('?')[0] or 'index.html')
    if not a.is_file(): return rota.fulfill(status=404)
    rota.fulfill(body=a.read_bytes(), headers={'Content-Type': TIPO[a.suffix] + '; charset=utf-8', 'Content-Security-Policy': CSP})
GAB = [(a, y, b, y) for y, a, b in X.H] + [(x, a, x, b) for x, a, b in X.V]
def dist(x, y, w):
    dx, dy = w[2] - w[0], w[3] - w[1]; t = max(0, min(1, ((x - w[0]) * dx + (y - w[1]) * dy) / (dx * dx + dy * dy or 1))); return ((x - w[0] - t * dx) ** 2 + (y - w[1] - t * dy) ** 2) ** .5
def amostrar(ws):
    for w in ws:
        n = max(1, int(((w[2] - w[0]) ** 2 + (w[3] - w[1]) ** 2) ** .5 / .1))
        for i in range(n): yield w[0] + (w[2] - w[0]) * (i + .5) / n, w[1] + (w[3] - w[1]) * (i + .5) / n
def acerto(m): # compara com o gabarito, em metros reais: (% das paredes encontradas, metros de parede falsa)
    ws = [(w['x1'], w['y1'], w['x2'], w['y2']) for w in m['paredes']]; x0 = min(min(w[0], w[2]) for w in ws); y0 = min(min(w[1], w[3]) for w in ws); ws = [(a - x0, b - y0, c - x0, d - y0) for a, b, c, d in ws]
    v = [(x, y) for x, y in amostrar(GAB) if not any(abs(y - Y) < .1 and P - .1 < x < P + 1 for P, Y in X.PORTAS) and not (x == 0 and 6.3 < y < 7.7)]
    return 100 * sum(any(dist(x, y, w) < .2 for w in ws) for x, y in v) / len(v), sum(min(dist(x, y, g) for g in GAB) > .2 for x, y in amostrar(ws)) * .1

pasta = X.gerar(tempfile.mkdtemp())
with sync_playwright() as pw:
    b = pw.chromium.launch()
    def abrir(mapa=VAZIO, url='http://mapa.test/'):
        pg = b.new_page(viewport={'width': 1400, 'height': 950}); pg.erros = []; pg.on('pageerror', lambda e: pg.erros.append(str(e))); pg.on('console', lambda m: m.type == 'error' and pg.erros.append(m.text)); pg.on('dialog', lambda d: d.accept())
        pg.route('http://mapa.test/**', servir)
        if 'demo' not in url: pg.add_init_script((R / 'testes/simulado.js').read_text('utf-8') + f";(()=>{{const m={json.dumps(json.dumps(mapa))};SIM.arq.t=m;SIM.indice().locais.push({{id:'l',nome:'Local',andares:[{{id:'t',nome:'Terreo'}}]}});SIM.indice().aberto='t';}})()")
        pg.goto(url); pg.locator('#veredito b').wait_for(); return pg
    def carregar(pg, arq): pg.set_input_files('#arqPlanta', str(arq)); pg.locator('#plCorpo, #plErro').locator('visible=true').first.wait_for(timeout=60000)
    def salvo(pg): pg.wait_for_timeout(700); return json.loads(pg.evaluate('SIM.arq.t'))
    tx = lambda pg, s: pg.locator(s).inner_text()

    for arq, origem, corrigir, nomes in [('camadas-mm.dxf', 'próprio arquivo, em milímetros', 0, 8), ('sem-camadas-cm.dxf', 'em centímetros', 0, 8), ('unidade-errada-m.dxf', 'parece estar em metros', 0, 8), ('antigo.dxf', 'parece estar em milímetros', 0, 8),
                                         ('escala-100.pdf', 'Escala 1:100', 0, 8), ('sem-escala.pdf', 'só estimada', 1, 8), ('digitalizada.pdf', 'só estimada', 1, 0), ('parede-cheia.png', 'só estimada', 1, 0), ('parede-linhas.png', 'só estimada', 1, 0), ('foto-sombra.jpg', 'só estimada', 1, 0)]:
        pg = abrir(); carregar(pg, pasta / arq); o = tx(pg, '#plOrigem')
        if corrigir: pg.fill('#plLargura', '24'); pg.keyboard.press('Enter')
        if arq in ('camadas-mm.dxf', 'escala-100.pdf', 'parede-cheia.png') and len(sys.argv) > 1: pg.screenshot(path=f'{sys.argv[1]}/{arq}.rev.png')
        larg = float(pg.input_value('#plLargura')); pg.click('#plOk'); m = salvo(pg); c, f = acerto(m)
        conferir(f'{arq}: escala, paredes ({c:.0f}%, {f:.1f} m falsos) e {len(m["salas"])} salas com nome', origem in o and abs(larg - 24) < .1 and c >= 98 and f <= 1 and len(m['salas']) == nomes and {s['nome'] for s in m['salas']} <= set(X.SALAS) and m['planta'].startswith('data:image/jpeg') and not pg.erros, (o, larg, c, f, [s['nome'] for s in m['salas']], pg.erros))
        pg.close()

    # revisao
    pg = abrir(); carregar(pg, pasta / 'camadas-mm.dxf'); n = lambda: int(re.match(r'\d+', tx(pg, '#plResumo')).group()); n0 = n(); c = pg.locator('#plTela').bounding_box()
    k = c['width'] / (24 + 2); T = lambda x, y: (c['x'] + (x + 1) * k, c['y'] + (y + 1) * k)
    pg.mouse.click(*T(6, 3)); conferir('clicar tira a parede e junta as duas salas', n() == n0 - 1 and '1 removida' in tx(pg, '#plResumo') and pg.locator('#plSalas input').count() == 7, tx(pg, '#plResumo'))
    pg.mouse.click(*T(6, 3)); conferir('clicar de novo devolve', n() == n0 and pg.locator('#plSalas input').count() == 8)
    pg.mouse.move(*T(-.8, 7.7)); pg.mouse.down(); pg.mouse.move(*T(25, 14.8), steps=5); pg.mouse.up(); conferir('arrastar tira as paredes da area', n() == n0 - 7 and '7 removida' in tx(pg, '#plResumo'), tx(pg, '#plResumo'))
    pg.click('#plMedir'); pg.mouse.click(*T(0, 0)); pg.mouse.click(*T(12, 0)); pg.fill('#plMetros', '24'); pg.keyboard.press('Enter')
    conferir('medir um trecho corrige a escala e mantem as remocoes', abs(float(pg.input_value('#plLargura')) - 48) < .7 and 'informada' in tx(pg, '#plOrigem') and re.search('[67] removida', tx(pg, '#plResumo')), (pg.input_value('#plLargura'), tx(pg, '#plResumo')))
    pg.fill('#plLargura', '24'); pg.keyboard.press('Enter'); i = pg.locator('#plSalas input').first; i.fill('<b>Sala X</b>'); pg.keyboard.press('Enter'); conferir('Enter no nome nao fecha a revisao', pg.locator('#dlgPlanta').is_visible())
    pg.locator('#campoCamadas summary').click(); pg.click('#plCamadas input[value="A-PAREDE"]'); conferir('desligar a camada tira as paredes', 'Nenhuma parede' in tx(pg, '#plResumo') and tx(pg, '#plOk') == 'Usar a imagem', tx(pg, '#plResumo'))
    pg.click('#plCamadas input[value="A-PAREDE"]'); conferir('nome digitado sobrevive a refazer', '<b>Sala X</b>' in pg.eval_on_selector_all('#plSalas input', 'l => l.map(i => i.value)'))
    pg.click('#dlgPlanta [value=cancelar]'); conferir('cancelar nao mexe no mapa', salvo(pg)['paredes'] == [] and salvo(pg)['planta'] is None)

    # andar que ja tem coisas
    r = lambda i: {'id': i, 'banda': '5', 'canal': 36, 'largura': 20, 'rssi': -50, 'ssids': ['R'], 'nRedes': 1, 'tx': 15, 'util': 5, 'estacoes': 1, 'taxaMin': 12, 'padrao': 'ac'}
    M = {**VAZIO, 'larguraM': 13, 'ssids': ['R'], 'paredes': [{'x1': 1, 'y1': 1, 'x2': 5, 'y2': 1}], 'antenas': [{'id': 'a', 'nome': 'Hall', 'x': 6.5, 'y': 3, 'radios': ['aa:00:00:00:01:0|5']}], 'pontos': [{'id': 'p', 'nome': 'P', 'x': 3.25, 'y': 2, 't': 1797428260770, 'n': 3, 'maquina': {}, 'radios': [r('aa:00:00:00:01:0|5')], 'conexao': {'trocas': 0}}]}
    pg = abrir(M); carregar(pg, pasta / 'escala-100.pdf'); conferir('avisa que ja ha pontos', pg.locator('#plAvisoPontos').is_visible() and pg.locator('#campoSubstituir').is_visible())
    pg.select_option('#plMaterial', 'tijolo'); pg.click('#plOk'); m = salvo(pg)
    conferir('pontos mantem a posicao relativa; paredes antigas sao substituidas', abs(m['antenas'][0]['x'] / m['larguraM'] - .5) < .01 and len(m['pontos']) == 1 and len(m['paredes']) > 10 and all(w['material'] == 'tijolo' for w in m['paredes']), m['larguraM'])
    if len(sys.argv) > 1: pg.locator('#secMapa').screenshot(path=f'{sys.argv[1]}/aplicada.png')
    pg.click('#desfazer'); m = salvo(pg); conferir('desfazer devolve tudo de uma vez', m['paredes'] == M['paredes'] and m['planta'] is None and m['larguraM'] == 13 and abs(m['antenas'][0]['x'] - 6.5) < 1e-9, m['larguraM'])
    carregar(pg, pasta / 'escala-100.pdf'); pg.click('#plSoImagem'); m = salvo(pg); conferir('usar so a imagem preserva as paredes', len(m['paredes']) == 1 and m['planta'] and m['salas'] == [])

    # arquivos ruins
    for nome, conteudo, msg in [('x.dwg', b'AC1027 xxx', 'DWG'), ('renomeado.dxf', b'AC1027' + b'\0' * 50, 'DWG'), ('x.dxf', b'lixo\nlixo', 'não é um DXF'), ('x.pdf', b'%PDF-1.4 lixo', 'Não consegui abrir este PDF'), ('x.png', b'lixo', 'Não consegui abrir essa imagem')]:
        a = pasta / nome; a.write_bytes(conteudo); carregar(pg, a); conferir(f'{nome}: explica o problema', msg in tx(pg, '#plErro') and pg.locator('#plOk').is_disabled(), tx(pg, '#plErro')); pg.click('#dlgPlanta [value=cancelar]')
    # bloco que chama a si mesmo e desenho grande
    g = [0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, 'A', 10, 0, 20, 0, 0, 'INSERT', 2, 'A', 10, 1, 20, 1, 0, 'LINE', 10, 0, 20, 0, 11, 5, 21, 5, 0, 'ENDBLK', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', 0, 'INSERT', 2, 'A', 10, 0, 20, 0]
    for i in range(60000): g += [0, 'LINE', 8, 'P', 10, i % 300 * 100, 20, i // 300 * 90, 11, i % 300 * 100 + 60, 21, i // 300 * 90 + (i % 3) * 20]
    (pasta / 'grande.dxf').write_text('\n'.join(map(str, g + [0, 'ENDSEC', 0, 'EOF']))); t = time.time(); carregar(pg, pasta / 'grande.dxf'); t = time.time() - t; conferir('60 mil linhas e bloco recursivo sem travar', t < 15, f'{t:.1f} s'); print(f'       ({t:.1f} s)')
    pg.click('#dlgPlanta [value=cancelar]')
    conferir('nenhum erro na tela', not [e for e in pg.erros if 'lixo' not in e], pg.erros)

    pg = abrir(url='http://mapa.test/?demo=1'); pg.click('#plantaExemplo'); pg.locator('#plCorpo').wait_for(); conferir('demonstracao: planta de exemplo', pg.locator('#plSalas input').count() == 8 and 'centímetros' in tx(pg, '#plOrigem'), tx(pg, '#plRotSalas')); pg.click('#plOk'); pg.wait_for_timeout(1300); conferir('demonstracao sem erros', not pg.erros, pg.erros)
    b.close()
print('\nTudo certo.' if not falhas else f'\n{falhas} falha(s).'); sys.exit(bool(falhas))
