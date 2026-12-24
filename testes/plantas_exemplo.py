# Desenha um piso inventado, de medidas conhecidas, em varios formatos: plantas de exemplo e gabarito para os testes.
# Requer: pip install ezdxf reportlab pillow shapely.  Uso: python testes/plantas_exemplo.py PASTA
import io, math, pathlib, sys
import ezdxf
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.pdfgen import canvas
from shapely.geometry import box
from shapely.ops import unary_union

L, A = 24, 14  # metros
H = [(0, 0, L), (A, 0, L), (6, 0, L), (8, 0, L)]                    # paredes horizontais: y, x1, x2
V = [(0, 0, A), (L, 0, A), (6, 0, 6), (12, 0, 6), (18, 0, 6), (8, 8, A), (16, 8, A)]  # verticais: x, y1, y2
SALAS = {'SALA 201': (3, 3), 'SALA 202': (9, 3), 'LABORATÓRIO': (15, 3), 'COORDENAÇÃO': (21, 3), 'CIRCULAÇÃO': (12, 7), 'BIBLIOTECA': (4, 11), 'AUDITÓRIO': (12, 11), 'WC': (20, 11)}
PORTAS = [(4.6, 6), (10.6, 6), (16.6, 6), (22.6, 6), (1, 8), (9, 8), (17, 8)]  # 0,9 m, em paredes horizontais
EXT, INT = .2, .15

def esp(v, lim): return EXT if v in (0, lim) else INT
def paredes():
    r = [box(a - .1, y - esp(y, A) / 2, b + .1, y + esp(y, A) / 2) for y, a, b in H] + [box(x - esp(x, L) / 2, a, x + esp(x, L) / 2, b) for x, a, b in V]
    return unary_union(r).difference(unary_union([box(x, y - .3, x + .9, y + .3) for x, y in PORTAS]).union(box(-.3, 6.4, .3, 7.6)))
def poligonos():
    g = paredes(); return [list(c.coords) for p in getattr(g, 'geoms', [g]) for c in [p.exterior, *p.interiors]]
def moveis():  # mesas, cadeiras e escada
    m = [(1 + i * 1.6, 1.2 + j * 1.3, .7, .5) for i in range(3) for j in range(3)] + [(13 + i * 1.5, 1, .6, 1.8) for i in range(3)]
    return m, [(17 + i * .28, 12.4, 17 + i * .28, 13.8) for i in range(10)]

def dxf(arq, unidade=1000, insunits=4, camadas=True, versao='R2010'):
    d = ezdxf.new(versao); d.header['$INSUNITS'] = insunits; ms = d.modelspace(); u = unidade; ox, oy = 125000, -48000  # longe da origem, como no CAD real
    P = lambda x, y: (ox + x * u, oy - y * u)
    nomes = dict(par='A-PAREDE', por='A-PORTA', mob='A-MOBILIARIO', cot='A-COTAS', txt='A-TEXTO', esc='A-ESCADA') if camadas else dict.fromkeys(('par', 'por', 'mob', 'cot', 'txt', 'esc'), 'Layer1')
    for n in set(nomes.values()): d.layers.add(n)
    d.layers.add('LIXO').off(); ms.add_line(P(-500, -500), P(-400, -500), {'layer': 'LIXO'})
    for c in poligonos(): (ms.add_polyline2d if versao == 'R12' else ms.add_lwpolyline)([P(*q) for q in c[:-1]], close=True, dxfattribs={'layer': nomes['par']})
    b = d.blocks.new('PORTA90'); b.add_line((0, 0), (0, .9 * u)); b.add_arc((0, 0), .9 * u, 0, 90)
    for x, y in PORTAS: ms.add_blockref('PORTA90', P(x, y), {'layer': nomes['por']})
    ms_, esc = moveis()
    for x, y, w, h in ms_: (ms.add_polyline2d if versao == 'R12' else ms.add_lwpolyline)([P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)], close=True, dxfattribs={'layer': nomes['mob']})
    for a in esc: ms.add_line(P(*a[:2]), P(*a[2:]), {'layer': nomes['esc']})
    for i in range(4): ms.add_line(P(i * 6, -1.2), P(i * 6 + 6, -1.2), {'layer': nomes['cot']}); ms.add_text('6.00', dxfattribs={'layer': nomes['cot'], 'height': .2 * u}).set_placement(P(i * 6 + 3, -1.3))
    for i, (n, (x, y)) in enumerate(SALAS.items()):
        if i % 2 and versao != 'R12': ms.add_mtext('{\\fArial|b0;' + n + '}\\PA=36,00 m²', {'layer': nomes['txt'], 'char_height': .3 * u, 'insert': P(x, y), 'attachment_point': 5})
        else:
            ms.add_text(n, dxfattribs={'layer': nomes['txt'], 'height': .3 * u}).set_placement(P(x, y), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
            ms.add_text('A=36,00 m²', dxfattribs={'layer': nomes['txt'], 'height': .2 * u}).set_placement(P(x, y + .5), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
    d.saveas(arq)

def pdf(arq, escala=100, dizer=True, foto=None):  # folha A3 deitada
    W, Hh = 1190.55, 841.89; k = 72 / .0254 / escala; c = canvas.Canvas(str(arq), pagesize=(W, Hh)); ox, oy = 130, 700
    P = lambda x, y: (ox + x * k, oy - y * k)
    if foto: c.drawImage(foto, 0, 0, W, Hh, preserveAspectRatio=True); c.save(); return
    c.rect(20, 20, W - 40, Hh - 40); c.rect(30, 30, W - 60, Hh - 60)
    for i in range(5): c.line(W - 330, 40 + i * 22, W - 40, 40 + i * 22)  # carimbo
    c.rect(W - 330, 40, 290, 110); c.setFont('Helvetica', 9); c.drawString(W - 320, 45, 'PLANTA BAIXA - PISO EXEMPLO'); c.drawString(W - 320, 70, f'ESCALA 1:{escala}' if dizer else 'SEM ESCALA')
    c.setFillGray(.75)
    p = c.beginPath()
    for q in poligonos(): p.moveTo(*P(*q[0])); [p.lineTo(*P(*z)) for z in q[1:-1]]; p.close()
    c.drawPath(p, stroke=1, fill=1, fillMode=0); c.setFillGray(0); c.setLineWidth(.4)
    for x, y in PORTAS: a = P(x, y); c.line(*a, a[0], a[1] + .9 * k); c.arc(a[0] - .9 * k, a[1] - .9 * k, a[0] + .9 * k, a[1] + .9 * k, 0, 90)
    ms_, esc = moveis()
    for x, y, w, h in ms_: a = P(x, y + h); c.rect(*a, w * k, h * k)
    for a in esc: c.line(*P(*a[:2]), *P(*a[2:]))
    for n, (x, y) in SALAS.items(): c.setFont('Helvetica', 9); c.drawCentredString(*P(x, y), n); c.setFont('Helvetica', 6); c.drawCentredString(*P(x, y + .5), 'A=36,00 m²')
    c.save()

def imagem(arq, larg=1600, cheia=True, sombra=False):
    mg = 2; k = larg / (L + 2 * mg); im = Image.new('L', (larg, round((A + 2 * mg) * k)), 255); d = ImageDraw.Draw(im); P = lambda x, y: ((x + mg) * k, (y + mg) * k)
    m = Image.new('L', im.size, 0); dm = ImageDraw.Draw(m); pol = sorted(poligonos(), key=lambda q: -abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(q, q[1:]))))
    if cheia:
        g = paredes()
        for p in getattr(g, 'geoms', [g]):
            dm.polygon([P(*q) for q in p.exterior.coords], fill=255)
            for i in p.interiors: dm.polygon([P(*q) for q in i.coords], fill=0)
        im.paste(30, mask=m)
    else:
        for q in pol: d.line([P(*z) for z in q], fill=20, width=2)
    for x, y in PORTAS: a, b = P(x, y); r = .9 * k; d.line((a, b, a, b - r), fill=60, width=2); d.arc((a - r, b - r, a + r, b + r), 270, 360, fill=60, width=2)
    for x, y, w, h in moveis()[0]: d.rectangle((*P(x, y), *P(x + w, y + h)), outline=90, width=2)
    for a in moveis()[1]: d.line((*P(*a[:2]), *P(*a[2:])), fill=60, width=2)
    f = ImageFont.load_default(size=round(.35 * k))
    for n, (x, y) in SALAS.items(): d.text(P(x, y), n, fill=0, font=f, anchor='mm')
    if sombra:
        s = Image.linear_gradient('L').rotate(90).resize(im.size).point(lambda v: 110 + v * 140 // 255); im = Image.composite(im, Image.new('L', im.size, 0), s).filter(ImageFilter.GaussianBlur(.8))
    im.convert('RGB').save(arq, quality=70)

def gerar(p):
    p = pathlib.Path(p); p.mkdir(parents=True, exist_ok=True)
    dxf(p / 'camadas-mm.dxf'); dxf(p / 'sem-camadas-cm.dxf', 100, 5, False); dxf(p / 'unidade-errada-m.dxf', 1, 4, True, 'R2000'); dxf(p / 'antigo.dxf', 1000, 0, True, 'R12')
    pdf(p / 'escala-100.pdf'); pdf(p / 'sem-escala.pdf', 75, False)
    imagem(p / 'parede-cheia.png'); imagem(p / 'parede-linhas.png', 2000, False); imagem(p / 'foto-sombra.jpg', 1600, True, True); pdf(p / 'digitalizada.pdf', foto=str(p / 'parede-cheia.png'))
    return p
if __name__ == '__main__': print(*sorted(x.name for x in gerar(sys.argv[1]).iterdir()), sep='\n')
