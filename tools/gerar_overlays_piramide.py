"""Gera as imagens do pacote de overlays "Pirâmide Azul" (StreamFantas 0.5.4).

Saída: assets/img/overlays/piramide/*.png (1920x1080, PNG com transparência)
  jogo.png      moldura para jogar: webcam no canto, painel do chat, faixa embaixo (o jogo aparece no meio)
  webcam.png    tela cheia: webcam grande + chat (o buraco da webcam é transparente)
  tela.png      tela cheia para "começando" e "terminando" (pirâmide grande no meio + painel do chat)

As posições dos buracos (webcam) e painéis ficam em LAYOUT e são as mesmas usadas pelos modelos
do editor (assets/js/widgets/presets.js). Mudou aqui, mude lá.
Rodar: python tools/gerar_overlays_piramide.py
"""
from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'img' / 'overlays' / 'piramide'
W, H = 1920, 1080
S = 2  # desenha em 2x e reduz (bordas suaves)

NAVY = (4, 10, 24)
NAVY2 = (8, 22, 48)
CYAN = (34, 211, 238)
BLUE = (59, 130, 246)
TEAL = (43, 179, 177)  # o verde-água da wiki Soulmask
WHITE = (230, 246, 255)

# x, y, largura, altura (em pixels da tela 1920x1080)
LAYOUT = {
    'jogo': {'cam': (1452, 36, 432, 243), 'chat': (1452, 346, 432, 590), 'bar': (36, 984, 640, 60)},
    'webcam': {'cam': (60, 150, 1260, 709), 'chat': (1360, 150, 500, 709)},
    'tela': {'chat': (1360, 150, 500, 780)},
}


def sc(v):
    return int(round(v * S))


def new_layer():
    return Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))


def glow(layer: Image.Image, radius: int) -> Image.Image:
    """Camada + cópia borrada por baixo (brilho)."""
    blurred = layer.filter(ImageFilter.GaussianBlur(sc(radius)))
    out = Image.new('RGBA', layer.size, (0, 0, 0, 0))
    out.alpha_composite(blurred)
    out.alpha_composite(blurred)
    out.alpha_composite(layer)
    return out


def background(seed: int, pyramid_center: tuple[float, float] | None, pyramid_size: float) -> Image.Image:
    """Fundo opaco: degradê azul-escuro, grade em perspectiva, circuitos, pirâmides e partículas."""
    rnd = random.Random(seed)
    img = Image.new('RGBA', (W * S, H * S), NAVY + (255,))
    d = ImageDraw.Draw(img)
    # degradê radial simples (centro mais claro)
    cx, cy = (pyramid_center or (W / 2, H / 2))
    for i in range(60, 0, -1):
        r = sc(1400 * i / 60)
        t = 1 - i / 60
        col = tuple(int(NAVY[k] + (NAVY2[k] - NAVY[k]) * t) for k in range(3)) + (255,)
        d.ellipse([sc(cx) - r, sc(cy) - r, sc(cx) + r, sc(cy) + r], fill=col)

    lines = new_layer()
    ld = ImageDraw.Draw(lines)
    # grade em perspectiva no chão
    horizon = H * 0.62
    for i in range(-24, 25):
        x0 = W / 2 + i * 40
        x1 = W / 2 + i * 260
        ld.line([sc(x0), sc(horizon), sc(x1), sc(H)], fill=BLUE + (40,), width=sc(1))
    y = horizon
    step = 6
    while y < H:
        ld.line([0, sc(y), sc(W), sc(y)], fill=BLUE + (36,), width=sc(1))
        step *= 1.25
        y += step
    # circuitos: linhas em ângulo de 45° com pontos nas pontas
    for _ in range(70):
        x, yy = rnd.uniform(0, W), rnd.uniform(0, H)
        pts = [(x, yy)]
        for _ in range(rnd.randint(2, 4)):
            dx = rnd.choice([-1, 0, 1])
            ln = rnd.uniform(30, 140)
            x += ln if dx == 0 else ln * 0.7 * dx
            yy += 0 if dx == 0 else ln * 0.7
            pts.append((x, yy))
        ld.line([(sc(a), sc(b)) for a, b in pts], fill=CYAN + (34,), width=sc(1.5))
        ex, ey = pts[-1]
        ld.ellipse([sc(ex - 3), sc(ey - 3), sc(ex + 3), sc(ey + 3)], outline=CYAN + (70,), width=sc(1))
    # pirâmides pequenas ao fundo
    for _ in range(14):
        px, py, s = rnd.uniform(0, W), rnd.uniform(H * 0.25, H * 0.75), rnd.uniform(40, 120)
        tri = [(px, py - s), (px - s, py + s * 0.55), (px + s, py + s * 0.55)]
        ld.polygon([(sc(a), sc(b)) for a, b in tri], outline=TEAL + (50,), width=sc(1.5))
    img.alpha_composite(glow(lines, 2))

    if pyramid_center:
        img.alpha_composite(big_pyramid(pyramid_center, pyramid_size))

    # partículas
    dots = new_layer()
    dd = ImageDraw.Draw(dots)
    for _ in range(260):
        x, yy, r = rnd.uniform(0, W), rnd.uniform(0, H), rnd.uniform(0.6, 2.2)
        a = rnd.randint(60, 200)
        dd.ellipse([sc(x - r), sc(yy - r), sc(x + r), sc(yy + r)], fill=CYAN + (a,))
    img.alpha_composite(glow(dots, 3))
    return img


def big_pyramid(center: tuple[float, float], size: float) -> Image.Image:
    """Pirâmide grande em 3D (duas faces visíveis), com arestas brilhantes e camadas horizontais."""
    cx, cy = center
    apex = (cx, cy - size * 0.95)
    left = (cx - size, cy + size * 0.45)
    right = (cx + size, cy + size * 0.45)
    front = (cx + size * 0.18, cy + size * 0.62)
    layer = new_layer()
    d = ImageDraw.Draw(layer)
    d.polygon([(sc(a), sc(b)) for a, b in (apex, left, front)], fill=(14, 42, 86, 150))
    d.polygon([(sc(a), sc(b)) for a, b in (apex, front, right)], fill=(10, 30, 66, 170))
    # camadas (linhas paralelas à base)
    for i in range(1, 9):
        t = i / 9
        l = (apex[0] + (left[0] - apex[0]) * t, apex[1] + (left[1] - apex[1]) * t)
        f = (apex[0] + (front[0] - apex[0]) * t, apex[1] + (front[1] - apex[1]) * t)
        r = (apex[0] + (right[0] - apex[0]) * t, apex[1] + (right[1] - apex[1]) * t)
        d.line([sc(l[0]), sc(l[1]), sc(f[0]), sc(f[1]), sc(r[0]), sc(r[1])], fill=CYAN + (70,), width=sc(1.5))
    edges = new_layer()
    e = ImageDraw.Draw(edges)
    for a, b in ((apex, left), (apex, right), (apex, front), (left, front), (front, right)):
        e.line([sc(a[0]), sc(a[1]), sc(b[0]), sc(b[1])], fill=CYAN + (255,), width=sc(3))
    # olho de luz no topo
    e.ellipse([sc(apex[0] - 7), sc(apex[1] - 7), sc(apex[0] + 7), sc(apex[1] + 7)], fill=WHITE + (255,))
    layer.alpha_composite(glow(edges, 8))
    # reflexo no chão
    refl = new_layer()
    rd = ImageDraw.Draw(refl)
    rd.ellipse([sc(cx - size * 1.3), sc(cy + size * 0.4), sc(cx + size * 1.3), sc(cy + size * 0.8)], fill=CYAN + (40,))
    layer.alpha_composite(refl.filter(ImageFilter.GaussianBlur(sc(30))))
    return layer


def frame(img: Image.Image, box, *, title_tab=False, fill_alpha=0):
    """Moldura com cantos em triângulo. fill_alpha > 0 pinta o fundo do painel."""
    x, y, w, h = box
    if fill_alpha:
        panel = new_layer()
        pd = ImageDraw.Draw(panel)
        pd.rectangle([sc(x), sc(y), sc(x + w), sc(y + h)], fill=NAVY + (fill_alpha,))
        # linhas de varredura bem fracas
        for yy in range(int(y), int(y + h), 6):
            pd.line([sc(x), sc(yy), sc(x + w), sc(yy)], fill=BLUE + (10,), width=1)
        img.alpha_composite(panel)
    lines = new_layer()
    d = ImageDraw.Draw(lines)
    m = 8  # moldura dupla: externa (fina) e interna
    d.rectangle([sc(x - m), sc(y - m), sc(x + w + m), sc(y + h + m)], outline=BLUE + (150,), width=sc(1.5))
    d.rectangle([sc(x), sc(y), sc(x + w), sc(y + h)], outline=CYAN + (230,), width=sc(2.5))
    # cantos: triângulos cheios (pirâmides) nas 4 pontas
    c = 26
    for (px, py, sx, sy) in ((x - m, y - m, 1, 1), (x + w + m, y - m, -1, 1), (x - m, y + h + m, 1, -1), (x + w + m, y + h + m, -1, -1)):
        d.polygon([(sc(px), sc(py)), (sc(px + c * sx), sc(py)), (sc(px), sc(py + c * sy))], fill=CYAN + (255,))
        d.line([sc(px + (c + 10) * sx), sc(py), sc(px + (c + 70) * sx), sc(py)], fill=CYAN + (255,), width=sc(3))
        d.line([sc(px), sc(py + (c + 10) * sy), sc(px), sc(py + (c + 50) * sy)], fill=CYAN + (255,), width=sc(3))
    # pirâmide no meio da borda de cima
    mx = x + w / 2
    d.polygon([(sc(mx), sc(y - m - 18)), (sc(mx - 22), sc(y - m + 1)), (sc(mx + 22), sc(y - m + 1))], fill=NAVY + (255,), outline=CYAN + (255,))
    d.line([sc(mx), sc(y - m - 18), sc(mx), sc(y - m)], fill=CYAN + (255,), width=sc(1.5))
    if title_tab:
        # aba em trapézio em cima à esquerda (o texto vem de um widget de texto)
        tw = 150
        d.polygon([(sc(x + 20), sc(y - m - 34)), (sc(x + 20 + tw), sc(y - m - 34)), (sc(x + 20 + tw + 22), sc(y - m)), (sc(x - 2), sc(y - m))],
                  fill=(10, 34, 72, 235), outline=CYAN + (255,))
    img.alpha_composite(glow(lines, 5))


def _min_alpha(a: Image.Image, mask: Image.Image) -> Image.Image:
    from PIL import ImageChops
    return ImageChops.darker(a, mask)


def cut(img: Image.Image, box):
    x, y, w, h = box
    hole = Image.new('L', img.size, 255)
    ImageDraw.Draw(hole).rectangle([sc(x), sc(y), sc(x + w), sc(y + h)], fill=0)
    img.putalpha(_min_alpha(img.getchannel('A'), hole))


def bar(img: Image.Image, box):
    """Faixa embaixo (para "último seguidor" etc.): trapézio com pirâmide na ponta."""
    x, y, w, h = box
    layer = new_layer()
    d = ImageDraw.Draw(layer)
    d.polygon([(sc(x), sc(y)), (sc(x + w - 30), sc(y)), (sc(x + w), sc(y + h)), (sc(x), sc(y + h))], fill=NAVY + (215,), outline=CYAN + (255,))
    d.polygon([(sc(x + 14), sc(y + h - 12)), (sc(x + 34), sc(y + 12)), (sc(x + 54), sc(y + h - 12))], fill=CYAN + (255,))
    img.alpha_composite(glow(layer, 4))


def save(img: Image.Image, name: str):
    OUT.mkdir(parents=True, exist_ok=True)
    out = img.resize((W, H), Image.LANCZOS)
    out.save(OUT / name, optimize=True)
    print('ok', OUT / name, f'{(OUT / name).stat().st_size // 1024} KB')


def main():
    # 1) jogo: transparente, só molduras e painéis
    L = LAYOUT['jogo']
    img = new_layer()
    frame(img, L['cam'])
    frame(img, L['chat'], title_tab=True, fill_alpha=150)
    bar(img, L['bar'])
    save(img, 'jogo.png')

    # 2) webcam + chat: fundo cheio, buraco da webcam transparente
    L = LAYOUT['webcam']
    img = background(7, None, 0)
    frame(img, L['chat'], title_tab=True, fill_alpha=170)
    frame(img, L['cam'])
    cut(img, L['cam'])
    save(img, 'webcam.png')

    # 3) começando / terminando: fundo cheio com a pirâmide grande
    L = LAYOUT['tela']
    img = background(11, (660, 560), 300)
    frame(img, L['chat'], title_tab=True, fill_alpha=170)
    save(img, 'tela.png')


if __name__ == '__main__':
    main()
