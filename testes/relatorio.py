# Testa o relatorio (etapa 6): PDF, PNG e CSV gerados pela tela real, com um andar inventado.
# Requer o mesmo que quadro.py, pillow e o pdftotext (poppler).  Uso: python testes/relatorio.py [pasta para salvar o PDF e as imagens]
import base64, csv, io, json, math, pathlib, random, re, subprocess, sys, tempfile
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

R = pathlib.Path(__file__).resolve().parent.parent
CSP = re.search(r'Seguranca = "([^"]+)"', (R / 'src/Rotas.cs').read_text('utf-8')).group(1)
TIPO = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript'}
AGORA = 1797428860770; DIA = 86400000; random.seed(4)
APS = [('Recepção', 6, 4, '1', 36), ('Corredor', 14, 7, '2', 36), ('Auditório', 21, 11, '3', 149)]
SALAS = [('Sala 201', 1, 1, 9, 6), ('Sala 202', 9, 1, 17, 6), ('Laboratório', 17, 1, 25, 6), ('Circulação', 1, 6, 25, 8), ('Biblioteca', 1, 8, 13, 13), ('Auditório', 13, 8, 25, 13)]
def radios(x, y, c1, ganho=0):
    l = []
    for nome, ax, ay, m, c in APS:
        for b, canal, base in (('5', c1 if m == '1' else c, -30), ('2.4', 6, -26)): l.append({'id': f'aa:00:00:00:{"0" if b == "5" else "1"}{m}:0|{b}', 'banda': b, 'canal': canal, 'largura': 20, 'rssi': round(base + ganho - 32 * math.log10(max(1.5, math.hypot(x - ax, y - ay))) + random.uniform(-1, 1)), 'ssids': ['Rede'], 'nRedes': 1, 'tx': 15, 'util': 20, 'estacoes': 1, 'taxaMin': 12, 'padrao': 'ac'})
    return l
def ponto(i, n, x, y, t, c1, g=0): return {'id': i, 'nome': n, 'x': x, 'y': y, 't': t, 'n': 4, 'maquina': {'fabricante': 'ACME', 'modelo': 'Note 1'}, 'radios': radios(x, y, c1, g), 'conexao': {'trocas': 0}}
LUG = [(3, 3), (7, 5), (11, 3), (15, 4), (19, 3), (23, 4), (5, 7), (12, 7), (20, 7), (3, 10), (8, 11), (11, 9)]  # Auditorio fica sem ponto
T = AGORA - 3600e3
resumo = lambda perda, folga: {'ini': T - 4e5, 'fim': T - 1e5, 'total': 300, 'fora': 0, 'n': 150, 'varreduras': 14, 'rssi': -55, 'radio': 'aa:00:00:00:01:0|5', 'gw': {'perda': perda, 'med': 6, 'p95': 14}, 'net': {'perda': perda, 'med': 20, 'p95': 40}, 'trocas': 0, 'quedas': 0, 'suspensoes': 0, 'desligado': False, 'folga': folga, 'util': 20,
                                 'radios': {f'aa:00:00:00:0{m}:0|5': {'rssi': -60, 'canal': c, 'tx': 15, 'util': 20, 'n': 14} for m, c in (('2', 36), ('3', 149), ('4', 44), ('5', 48))}}
MAPA = {'v': 1, 'larguraM': 26, 'proporcao': 14 / 26, 'planta': None, 'ssids': ['Rede'], 'simular': {'aa:00:00:00:01:0|5': -15},
        'paredes': [{'x1': a, 'y1': b, 'x2': c, 'y2': d, 'material': 'tijolo'} for a, b, c, d in ((1, 1, 25, 1), (25, 1, 25, 13), (25, 13, 1, 13), (1, 13, 1, 1), (1, 6, 25, 6), (1, 8, 25, 8), (9, 1, 9, 6), (17, 1, 17, 6), (13, 8, 13, 13))],
        'salas': [{'id': f's{i}', 'nome': n, 'pts': [{'x': a, 'y': b}, {'x': c, 'y': b}, {'x': c, 'y': d}, {'x': a, 'y': d}]} for i, (n, a, b, c, d) in enumerate(SALAS)],
        'antenas': [{'id': f'a{m}', 'nome': n, 'x': x, 'y': y, 'radios': [f'aa:00:00:00:0{m}:0|5', f'aa:00:00:00:1{m}:0|2.4']} for n, x, y, m, _ in APS] + [{'id': 'x', 'nome': 'Nova', 'x': 24, 'y': 2, 'radios': []}],
        'pontos': [ponto(f'v{i}', f'Ponto {i+1}', x, y, T - 6e5 - i * 6e4, 36, -12) for i, (x, y) in enumerate(LUG)] + [ponto(f'n{i}', f'Ponto {i+13}', x + .2, y, T + 6e5 + i * 6e4, 149) for i, (x, y) in enumerate(LUG[:-2])] + [ponto('z', '=1+1;"<b>x</b>"', 12, 12, T + 2e6, 149)],
        'alteracoes': [{'id': 'alt', 't': T, 'tipo': 'canal', 'alvo': 'Recepção', 'antenas': ['a1'], 'radios': ['aa:00:00:00:01:0|5'], 'obs': 'Pedido da coordenação', 'mudancas': [{'id': 'aa:00:00:00:01:0|5', 'antena': 'a1', 'nome': 'Recepção', 't': T, 'campo': 'canal', 'de': 36, 'para': 149}], 'outras': [], 'modelo': 'x', 'antes': resumo(9.3, 4), 'depois': resumo(.6, 40), 'testeIni': T, 'estado': 'pronto'}]}
falhas = 0
def conferir(nome, ok, extra=''):
    global falhas
    falhas += not ok
    print(('OK     ' if ok else 'FALHA  ') + nome + ('' if ok else f'  -> {str(extra)[:900]}'))
def parecida(a, b): # a suavizacao do texto varia um pouco entre um desenho e outro
    x, y = [Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))).convert('L') for u in (a, b)]; return x.size == y.size and ImageStat.Stat(ImageChops.difference(x, y)).mean[0] < 1
def servir(rota):
    a = R / 'web' / (rota.request.url.split('/', 3)[3].split('?')[0] or 'index.html')
    if not a.is_file(): return rota.fulfill(status=404)
    rota.fulfill(body=a.read_bytes(), headers={'Content-Type': TIPO[a.suffix] + '; charset=utf-8', 'Content-Security-Policy': CSP})

saida = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp())
with sync_playwright() as pw:
    b = pw.chromium.launch()
    def abrir(mapa, escuro=False):
        pg = b.new_page(viewport={'width': 1300, 'height': 900}, color_scheme='dark' if escuro else 'light'); pg.erros = []; pg.on('pageerror', lambda e: pg.erros.append(str(e))); pg.on('console', lambda m: m.type == 'error' and pg.erros.append(m.text)); pg.on('dialog', lambda d: (pg.erros.append(d.message), d.accept()))
        pg.route('http://mapa.test/**', servir); pg.add_init_script('window.print = () => { window.impresso = document.title; };' + (R / 'testes/simulado.js').read_text('utf-8') + f";(()=>{{const m={json.dumps(json.dumps(mapa))};SIM.arq.t=m;SIM.indice().locais.push({{id:'l',nome:'Prédio / Teste',andares:[{{id:'t',nome:'2º andar'}}]}});SIM.indice().aberto='t';}})()")
        pg.goto('http://mapa.test/'); pg.locator('#veredito b').wait_for(); return pg
    def pdf(pg, nome, autor='', obs=''):
        pg.click('#imprimir'); pg.fill('#relAutor', autor); pg.fill('#relObs', obs); pg.click('#relPdf'); pg.wait_for_function('() => window.impresso') if False else pg.locator('#relatorio h1').wait_for(state='attached')
        pg.wait_for_timeout(800); a = saida / nome; pg.pdf(path=str(a), prefer_css_page_size=True, print_background=True); pg.wait_for_timeout(300)
        return re.sub(r'[ \t]+', ' ', subprocess.run(['pdftotext', '-layout', str(a), '-'], capture_output=True, text=True).stdout)

    pg = abrir(MAPA, escuro=True); antes = pg.evaluate("document.querySelector('#mapa').toDataURL()"); t = pdf(pg, 'relatorio.pdf', 'Guilherme', 'Linha 1\nLinha 2 <script>')
    conferir('capa: local, autor, veredito e observacoes', all(x in t for x in ('Relatório de Wi-Fi', 'Prédio / Teste · 2º andar', 'Guilherme', 'Linha 2 <script>', 'com bom sinal em 5', 'ACME Note 1')), t[:900])
    conferir('mapas dos tres tipos', all(x in t for x in ('Cobertura em 5 GHz', 'Cobertura em 2.4 GHz', 'Conflito de canal')))
    conferir('alteracao com antes, depois e mapas lado a lado', all(x in t for x in ('Recepção: canal 5 GHz de 36 para 149', 'Melhorou', '9,3%', '0,6%', 'Antes, 5 GHz', 'Depois, 5 GHz', 'Pedido da coordenação')), t)
    pend = t[t.index('Pendências'):t.index('Diagnóstico')] if 'Diagnóstico' in t else ''
    conferir('pendencias: refazer pontos, sala sem ponto e antena sem radio', 'Medir de novo 2 ponto(s)' in pend and 'Medir 1 sala(s) sem ponto atual: Auditório' in pend and 'Nova' in pend, pend)
    conferir('tabelas de antenas e pontos', 'Ponto 22' in t and '15 dBm' in t and '=1+1;"' in t and '<b>x</b>"' in t, t[-2500:])
    conferir('nada da tela entra no relatorio', not any(x in t for x in ('Fiz uma alteração', 'Carregar planta', 'Excluir registro', 'Simular', 'Falta medir com')), t)
    conferir('a tela volta ao normal', pg.evaluate("!document.body.classList.contains('relatorio') && !document.documentElement.classList.contains('claro') && document.querySelector('#relatorio').hidden && document.title === 'Mapa Wi-Fi'") and parecida(antes, pg.evaluate("document.querySelector('#mapa').toDataURL()")) and pg.evaluate('window.impresso').startswith('Relatório Wi-Fi - Prédio _ Teste - 2º andar'), pg.evaluate('window.impresso'))
    conferir('simulacao de potencia continua na tela, fora do relatorio', json.loads(pg.evaluate('SIM.arq.t'))['simular'] and 'Simulação de potência ativa' in pg.locator('#veredito').inner_text())

    pg.click('#imprimir'); conferir('avisa dos desatualizados e da simulacao', 'desatualizados' in pg.locator('#relAviso').inner_text() and 'simulação' in pg.locator('#relAviso').inner_text())
    with pg.expect_download() as d: pg.click('#relCsv')
    d.value.save_as(saida / 'pontos.csv'); cru = (saida / 'pontos.csv').read_bytes(); l = list(csv.reader(io.StringIO(cru.decode('utf-8-sig')), delimiter=';'))
    conferir('CSV para o Excel em portugues', cru.startswith(b'\xef\xbb\xbf') and len({len(x) for x in l}) == 1 and l[0][0] == 'Ponto' and any(x[2] == '7,2' for x in l) and d.value.suggested_filename.startswith('Pontos Prédio _ Teste'), (l[:2], d.value.suggested_filename))
    conferir('CSV: nome estranho nao vira formula', any(x[0] == "'=1+1;\"<b>x</b>\"" for x in l), [x[0] for x in l])
    r = next(p for p in MAPA['pontos'] if p['id'] == 'n0'); linha = next(x for x in l if x[0] == 'Ponto 13'); conferir('CSV traz o sinal medido, nao o simulado', linha[l[0].index('Recepção 5 GHz (dBm)')] == str(r['radios'][0]['rssi']), linha)
    with pg.expect_download() as d: pg.click('#relPng')
    d.value.save_as(saida / 'mapa.png'); im = Image.open(saida / 'mapa.png').convert('RGB'); conferir('PNG do mapa, nitido e em tema claro', im.width == 2800 and abs(im.height / im.width - 14 / 26) < .01 and min(im.getpixel((8, 8))) > 170, (im.size, im.getpixel((8, 8))))
    pg.click('#dlgRelatorio [value=cancelar]'); conferir('nenhum erro na tela', not pg.erros, pg.erros)

    pg = abrir({**MAPA, 'pontos': [], 'alteracoes': [], 'salas': [], 'antenas': [], 'proporcao': 1.6}); t = pdf(pg, 'vazio.pdf'); conferir('andar vazio e em pe nao quebra', 'Nenhuma medição válida' in t and not pg.erros, (t, pg.erros))
    pg = abrir({**MAPA, 'pontos': [ponto(f'g{i}', f'Ponto {i+1}', 1.5 + i % 23, 1.5 + i // 23 * 1.8, AGORA - 1000 * i, 36) for i in range(150)]}); t = pdf(pg, 'grande.pdf'); conferir('150 pontos em varias paginas', 'Ponto 150' in t and t.count('\f') >= 6 and not pg.erros, pg.erros)
    b.close()
print('\nTudo certo.' if not falhas else f'\n{falhas} falha(s).'); sys.exit(bool(falhas))
