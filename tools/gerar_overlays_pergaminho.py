"""Gera as imagens do pacote de overlays "Pergaminho Fantasfor" (StreamFantas 0.5.5).

Visual tirado do logo do Fantasfor (assets/img/overlays/pergaminho/logo-f.png): papel antigo com
manchas e bordas queimadas, fogo/fumaça de tinta preta (como o do F), um dragão vermelho e desenhos a
tinta feitos aqui mesmo (máscara tribal, caveira de zumbi, espada e escudo, machados cruzados, rosa
dos ventos). Nada é copiado das artes oficiais dos jogos: são desenhos próprios, só no tema.

Saída (1920x1080, PNG com transparência) em assets/img/overlays/pergaminho/:
  jogo.png    molduras para jogar (webcam no canto, painel do chat, faixa embaixo)
  webcam.png  tela cheia: webcam grande + chat (buraco da webcam transparente)
  tela.png    tela cheia para "começando" e "terminando"
As posições ficam em LAYOUT e batem com assets/js/widgets/presets.js (mudou aqui, mude lá).
Rodar: python tools/gerar_overlays_pergaminho.py
"""
from __future__ import annotations

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'img' / 'overlays' / 'pergaminho'
W, H = 1920, 1080

PAPER_LIGHT = np.array([222, 206, 168], dtype=np.float32)
PAPER_DARK = np.array([150, 118, 72], dtype=np.float32)
BURN = np.array([38, 22, 10], dtype=np.float32)
INK = (40, 26, 14)
RED = (170, 22, 24)
RED_DARK = (90, 8, 10)

LAYOUT = {
    'jogo': {'cam': (1452, 36, 432, 243), 'chat': (1452, 346, 432, 590), 'bar': (36, 984, 640, 60)},
    'webcam': {'cam': (60, 150, 1260, 709), 'chat': (1360, 150, 500, 709)},
    'tela': {'chat': (1360, 150, 500, 780)},
}


# ------------------------------------------------------------------ ruído
def noise(h, w, scale, rng):
    """Ruído suave: grade aleatória pequena ampliada (bicúbico)."""
    gh, gw = max(2, int(h / scale) + 2), max(2, int(w / scale) + 2)
    g = Image.fromarray((rng.random((gh, gw)) * 255).astype(np.uint8), 'L')
    return np.asarray(g.resize((w, h), Image.BICUBIC), dtype=np.float32) / 255.0


def fractal(h, w, rng, scales=(400, 160, 60, 20, 6), weights=(0.35, 0.25, 0.18, 0.12, 0.10)):
    out = np.zeros((h, w), np.float32)
    for s, k in zip(scales, weights):
        out += noise(h, w, s, rng) * k
    return out


# ------------------------------------------------------------------ papel
def paper_rgb(h, w, rng):
    """Textura de papel antigo (RGB float) com manchas, fibras e cantos mais escuros."""
    n = fractal(h, w, rng)
    stains = noise(h, w, 260, rng)
    t = np.clip(n * 1.1 - 0.05 + (stains - 0.5) * 0.35, 0, 1)
    rgb = PAPER_LIGHT[None, None, :] * (1 - t[..., None] * 0.55) + PAPER_DARK[None, None, :] * (t[..., None] * 0.55)
    # grão fino
    rgb += (rng.random((h, w, 1)).astype(np.float32) - 0.5) * 14
    # escurece em direção às bordas (vinheta)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.minimum.reduce([xx, w - 1 - xx, yy, h - 1 - yy]) / max(1.0, min(w, h) * 0.5)
    v = np.clip(d * 3.0, 0, 1) ** 0.6
    rgb = rgb * (0.72 + 0.28 * v[..., None])
    return np.clip(rgb, 0, 255)


def burnt_alpha(h, w, rng, edge=26, ragged=22):
    """Máscara de borda queimada: alpha (0..1) e faixa de queimado (0..1) perto da borda."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.minimum.reduce([xx, w - 1 - xx, yy, h - 1 - yy])
    jag = (fractal(h, w, rng, scales=(120, 40, 12), weights=(0.5, 0.3, 0.2)) - 0.5) * 2 * ragged
    dd = d + jag
    alpha = np.clip(dd / 3.0, 0, 1)
    burn = np.clip(1 - (dd - 2) / edge, 0, 1) ** 1.6
    return alpha, burn


def paper_panel(w, h, seed, edge=26, ragged=20, holes=None):
    """Pedaço de papel (RGBA) com borda queimada. holes: retângulos (x, y, w, h) a recortar, também queimados."""
    rng = np.random.default_rng(seed)
    rgb = paper_rgb(h, w, rng)
    alpha, burn = burnt_alpha(h, w, rng, edge, ragged)
    for hx, hy, hw, hh in holes or []:
        # buraco: queimado por dentro também
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        inside = (xx >= hx) & (xx < hx + hw) & (yy >= hy) & (yy < hy + hh)
        dx = np.minimum(np.abs(xx - hx), np.abs(xx - (hx + hw)))
        dy = np.minimum(np.abs(yy - hy), np.abs(yy - (hy + hh)))
        din = np.where(inside, np.minimum(dx, dy), 0)
        dout = np.where(inside, 0, np.hypot(np.clip(np.maximum(hx - xx, xx - (hx + hw)), 0, None),
                                             np.clip(np.maximum(hy - yy, yy - (hy + hh)), 0, None)))
        jag = (fractal(h, w, rng, scales=(90, 30, 10), weights=(0.5, 0.3, 0.2)) - 0.5) * 2 * (ragged * 0.6)
        dist = np.where(inside, -din, dout) + jag  # < 0 dentro do buraco
        alpha = np.minimum(alpha, np.clip(dist / 3.0, 0, 1))
        burn = np.maximum(burn, np.clip(1 - (dist - 2) / (edge * 0.8), 0, 1) ** 1.6)
    rgb = rgb * (1 - burn[..., None] * 0.92) + BURN[None, None, :] * (burn[..., None] * 0.92)
    out = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


# ------------------------------------------------------------------ traço de desenho (tinta)
def jitter(pts, amt, rnd):
    return [(x + rnd.uniform(-amt, amt), y + rnd.uniform(-amt, amt)) for x, y in pts]


def sketch(d, pts, color, width=2, passes=2, amt=1.2, rnd=None, closed=False):
    rnd = rnd or random.Random(1)
    if closed:
        pts = list(pts) + [pts[0]]
    for _ in range(passes):
        d.line(jitter(pts, amt, rnd), fill=color, width=width, joint='curve')


def bezier(p0, p1, p2, p3, n=40):
    out = []
    for i in range(n + 1):
        t = i / n
        a = (1 - t) ** 3
        b = 3 * (1 - t) ** 2 * t
        c = 3 * (1 - t) * t ** 2
        e = t ** 3
        out.append((a * p0[0] + b * p1[0] + c * p2[0] + e * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + e * p3[1]))
    return out


def tf(pts, ox, oy, s, flip=False, rot=0.0):
    out = []
    cr, sr = math.cos(rot), math.sin(rot)
    for x, y in pts:
        if flip:
            x = -x
        x, y = x * cr - y * sr, x * sr + y * cr
        out.append((ox + x * s, oy + y * s))
    return out


# ------------------------------------------------------------------ desenhos
def _offset_outline(path, widths):
    """Contorno de uma faixa que afina: lado de cima + lado de baixo (para pintar e contornar)."""
    up, down = [], []
    for i, (x, y) in enumerate(path):
        x0, y0 = path[max(0, i - 1)]
        x1, y1 = path[min(len(path) - 1, i + 1)]
        dx, dy = x1 - x0, y1 - y0
        n = math.hypot(dx, dy) or 1
        nx, ny = -dy / n, dx / n
        up.append((x + nx * widths[i], y + ny * widths[i]))
        down.append((x - nx * widths[i], y - ny * widths[i]))
    return up, down


def _scallop(a, c, anchor, depth=0.22, n=12):
    """Curva da borda da membrana entre duas pontas, puxada para dentro (na direção do ombro)."""
    mx, my = (a[0] + c[0]) / 2, (a[1] + c[1]) / 2
    ctrl = (mx + (anchor[0] - mx) * depth, my + (anchor[1] - my) * depth)
    return [((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * ctrl[0] + t ** 2 * c[0],
             (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * ctrl[1] + t ** 2 * c[1]) for t in np.linspace(0, 1, n)]


def _wing(d, T, S, E, R, tips, B, fill, line, lw, rnd, hatch=True):
    poly = [S, E, R]
    prev = R
    for tp in tips:
        poly += _scallop(prev, tp, S, 0.12 if prev is R else 0.3)[1:]
        prev = tp
    poly += _scallop(prev, B, S, 0.3)[1:]
    d.polygon(T(poly), fill=fill)
    sketch(d, T(poly), line, lw, 2, 0.8, rnd, closed=True)
    sketch(d, T([S, E, R]), line, lw + 2, 2, 0.6, rnd)
    for tp in tips:
        sketch(d, T([R, ((R[0] + tp[0]) / 2 + 4, (R[1] + tp[1]) / 2 + 4), tp]), line, lw, 2, 0.6, rnd)
    if hatch:
        for k in range(len(tips)):
            a, c = (R if k == 0 else tips[k - 1]), tips[k]
            for j in range(1, 7):
                t = j / 7
                p = (R[0] + (a[0] - R[0]) * (0.35 + 0.5 * t), R[1] + (a[1] - R[1]) * (0.35 + 0.5 * t))
                q = (R[0] + (c[0] - R[0]) * (0.35 + 0.5 * t), R[1] + (c[1] - R[1]) * (0.35 + 0.5 * t))
                sketch(d, T([p, ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + 3)]), line, 1, 1, 0.8, rnd)


def draw_dragon(img, ox, oy, s=1.0, flip=False, alpha=255, seed=3):
    """Dragão vermelho em voo, desenhado a tinta (desenho próprio): corpo que afina, asas com membrana
    recortada, chifres, garras, hachuras e uma chama de tinta saindo da boca."""
    rnd = random.Random(seed)
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    T = lambda pts: tf(pts, ox, oy, s, flip)
    lw = max(2, int(round(3 * s)))
    line = RED_DARK + (alpha,)
    wash = RED + (int(alpha * 0.62),)
    # asa de trás (menor e mais escura)
    _wing(d, lambda p: T([(x + 38, y - 14) for x, y in p]), (232, 140), (196, 58), (246, 0),
          [(150, -18), (96, 30), (82, 96)], (160, 150), (120, 12, 14, int(alpha * 0.55)), line, max(1, lw - 1), rnd, hatch=False)
    # corpo + pescoço
    path = bezier((-70, 250), (10, 310), (130, 120), (240, 150), 70) + bezier((240, 150), (300, 168), (300, 92), (350, 84), 40)[1:]
    nb = 70
    widths = []
    for i in range(len(path)):
        if i < nb:
            t = i / nb
            widths.append(1.5 + 24 * math.sin(math.pi * (0.15 + 0.85 * t) / 1.15) * t ** 0.5)
        else:
            t = (i - nb) / (len(path) - nb)
            widths.append(16 - 6 * t)
    up, down = _offset_outline(path, widths)
    d.polygon(T(up + down[::-1]), fill=wash)
    sketch(d, T(up), line, lw, 2, 0.7, rnd)
    sketch(d, T(down), line, lw, 2, 0.7, rnd)
    # escamas da barriga (traços curtos) e espinhos nas costas
    for i in range(10, len(path) - 6, 5):
        (x, y), (ux, uy), (lx, ly) = path[i], up[i], down[i]
        sketch(d, T([((x + lx) / 2, (y + ly) / 2), (lx, ly)]), line, 1, 1, 0.5, rnd)
    for i in range(14, len(path) - 10, 7):
        (ux, uy), (x, y) = up[i], path[i]
        nx, ny = ux - x, uy - y
        n = math.hypot(nx, ny) or 1
        tip = (ux + nx / n * 12, uy + ny / n * 12)
        base2 = up[min(len(up) - 1, i + 3)]
        d.polygon(T([(ux, uy), tip, base2]), fill=line)
    # ponta da cauda em lança
    tail = [(-70, 250), (-108, 226), (-94, 252), (-118, 280), (-62, 258)]
    d.polygon(T(tail), fill=wash)
    sketch(d, T(tail), line, lw, 2, 0.6, rnd, closed=True)
    # cabeça: focinho, mandíbula aberta, olho, chifres para trás
    upper = [(338, 70), (372, 72), (404, 84), (398, 92), (366, 90), (346, 96)]
    lower = [(348, 98), (372, 98), (398, 108), (370, 110), (346, 104)]
    for poly in (upper, lower):
        d.polygon(T(poly), fill=wash)
        sketch(d, T(poly), line, lw, 2, 0.5, rnd, closed=True)
    sketch(d, T(bezier((344, 72), (330, 50), (316, 44), (300, 44), 12)), line, lw + 1, 2, 0.5, rnd)
    sketch(d, T(bezier((354, 70), (346, 46), (334, 36), (318, 32), 12)), line, lw + 1, 2, 0.5, rnd)
    (ex, ey), = T([(372, 80)])
    r = 3.2 * s
    d.ellipse([ex - r, ey - r, ex + r, ey + r], fill=(255, 205, 80, alpha), outline=line)
    for k in range(3):  # dentes
        sketch(d, T([(378 + k * 7, 92), (381 + k * 7, 98)]), line, 1, 1, 0.3, rnd)
    # asa da frente
    _wing(d, T, (232, 138), (186, 48), (238, -22), [(128, -46), (60, 6), (34, 86)], (150, 156), wash, line, lw, rnd)
    # pernas com garras (presas ao corpo)
    for idx, kx in ((58, 1), (36, -1)):
        (bx, by) = path[idx]
        knee = (bx - 6, by + 34)
        foot = (bx + 6, by + 52)
        sketch(d, T([(bx, by + 8), knee, foot]), line, lw + 1, 2, 0.6, rnd)
        for c in (-8, 0, 8):
            sketch(d, T([foot, (foot[0] + 10 + c * 0.3, foot[1] + 6 + c * 0.4)]), line, max(1, lw - 1), 1, 0.4, rnd)
    img.alpha_composite(layer.filter(ImageFilter.GaussianBlur(0.4)))
    # chama de tinta preta com miolo vermelho saindo da boca
    mx, my = T([(404, 96)])[0]
    ink_fire(img, mx, my, direction=(1 if not flip else -1, 0.18), length=190 * s, spread=46 * s, seed=seed + 9, color=RED, strands=22)

def draw_mask(d, ox, oy, s, rnd, col):
    """Máscara tribal (tema de sobrevivência; desenho próprio)."""
    T = lambda pts: tf(pts, ox, oy, s)
    face = [(0, -90), (55, -70), (70, -10), (55, 60), (0, 100), (-55, 60), (-70, -10), (-55, -70)]
    sketch(d, T(face), col, 3, 2, 1.5, rnd, closed=True)
    for sx in (1, -1):
        sketch(d, T([(12 * sx, -25), (45 * sx, -35), (40 * sx, -10), (14 * sx, -8)]), col, 3, 2, 1.2, rnd, closed=True)
        for k in range(4):  # penas
            sketch(d, T([(60 * sx, -60 + k * 25), (105 * sx, -80 + k * 25), (70 * sx, -48 + k * 25)]), col, 2, 2, 1.5, rnd)
    sketch(d, T([(-30, 45), (-15, 30), (0, 45), (15, 30), (30, 45)]), col, 3, 2, 1.2, rnd)
    sketch(d, T([(0, -85), (0, -45)]), col, 2, 2, 1.0, rnd)
    sketch(d, T([(-40, -60), (0, -48), (40, -60)]), col, 2, 2, 1.0, rnd)


def draw_skull(d, ox, oy, s, rnd, col):
    """Caveira de zumbi (tema de apocalipse; desenho próprio)."""
    T = lambda pts: tf(pts, ox, oy, s)
    top = [(math.cos(a) * 60, math.sin(a) * 55 - 10) for a in np.linspace(math.pi * 0.95, math.pi * 2.05, 30)]
    sketch(d, T(top + [(42, 40), (30, 70), (-30, 70), (-42, 40)]), col, 3, 2, 1.4, rnd, closed=True)
    for sx in (1, -1):
        eye = [(sx * 24 + math.cos(a) * 15, 5 + math.sin(a) * 13) for a in np.linspace(0, math.pi * 2, 16)]
        sketch(d, T(eye), col, 3, 2, 1.0, rnd)
    sketch(d, T([(0, 25), (-8, 40), (8, 40)]), col, 2, 2, 1.0, rnd, closed=True)
    for k in range(-2, 3):
        sketch(d, T([(k * 10, 55), (k * 10, 70)]), col, 2, 1, 0.8, rnd)
    sketch(d, T([(-20, -55), (-8, -30), (-16, -15)]), col, 2, 2, 1.0, rnd)  # rachadura
    # ossos cruzados atrás
    for a in (0.6, -0.6):
        sketch(d, T(tf([(-110, 0), (110, 0)], 0, 95, 1, rot=a)), col, 4, 2, 1.5, rnd)


def draw_sword_shield(d, ox, oy, s, rnd, col):
    """Espada e escudo (tema de fantasia; desenho próprio)."""
    T = lambda pts: tf(pts, ox, oy, s)
    shield = [(-60, -70), (60, -70), (60, 0), (0, 80), (-60, 0)]
    sketch(d, T(shield), col, 3, 2, 1.4, rnd, closed=True)
    sketch(d, T([(-45, -55), (45, -55), (45, -2), (0, 62), (-45, -2)]), col, 2, 1, 1.2, rnd, closed=True)
    sketch(d, T([(0, -55), (0, 62)]), col, 2, 2, 1.0, rnd)
    sketch(d, T([(-45, -15), (45, -15)]), col, 2, 2, 1.0, rnd)
    blade = [(95, -120), (108, -110), (108, 60), (101, 75), (94, 60)]
    sketch(d, T(blade), col, 3, 2, 1.0, rnd, closed=True)
    sketch(d, T([(80, 60), (122, 60)]), col, 4, 2, 1.0, rnd)
    sketch(d, T([(101, 62), (101, 100)]), col, 4, 2, 1.0, rnd)
    d.ellipse(T([(95, 100)])[0] + T([(107, 112)])[0], outline=col, width=2)


def draw_axes(d, ox, oy, s, rnd, col):
    """Machados cruzados (tema de arena; desenho próprio)."""
    for a in (0.7, -0.7):
        T = lambda pts, a=a: tf(pts, ox, oy, s, rot=a)
        sketch(d, T([(0, -110), (0, 110)]), col, 4, 2, 1.2, rnd)
        blade = [(0, -100), (45, -125), (60, -85), (45, -45), (0, -70)]
        sketch(d, T(blade), col, 3, 2, 1.2, rnd, closed=True)
        sketch(d, T([(30, -110), (40, -60)]), col, 1, 1, 1.0, rnd)


def draw_compass(d, ox, oy, s, rnd, col):
    T = lambda pts: tf(pts, ox, oy, s)
    circ = [(math.cos(a) * 70, math.sin(a) * 70) for a in np.linspace(0, math.pi * 2, 40)]
    sketch(d, T(circ), col, 2, 2, 1.2, rnd)
    for k in range(8):
        a = k * math.pi / 4
        ln = 110 if k % 2 == 0 else 70
        tip = (math.cos(a) * ln, math.sin(a) * ln)
        l = (math.cos(a + 0.25) * 18, math.sin(a + 0.25) * 18)
        r = (math.cos(a - 0.25) * 18, math.sin(a - 0.25) * 18)
        sketch(d, T([l, tip, r]), col, 2, 2, 1.0, rnd)


def draw_pyramids(d, ox, oy, s, rnd, col):
    T = lambda pts: tf(pts, ox, oy, s)
    for px, sz in ((0, 90), (130, 60), (-110, 50)):
        sketch(d, T([(px - sz, 40), (px, 40 - sz * 1.2), (px + sz, 40)]), col, 2, 2, 1.2, rnd, closed=True)
        sketch(d, T([(px, 40 - sz * 1.2), (px + sz * 0.25, 40)]), col, 2, 1, 1.0, rnd)
    sketch(d, T([(-200, 40), (220, 40)]), col, 2, 2, 1.5, rnd)


def doodles(img, spots, seed, alpha=125):
    """Desenhos a tinta clarinhos espalhados (spots: lista de (função, x, y, escala))."""
    rnd = random.Random(seed)
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    col = INK + (alpha,)
    for fn, x, y, s in spots:
        fn(d, x, y, s, rnd, col)
    img.alpha_composite(layer.filter(ImageFilter.GaussianBlur(0.6)))


# ------------------------------------------------------------------ fogo / fumaça de tinta (como o do F)
def ink_fire(img, x, y, direction=(0, -1), length=160, spread=60, seed=1, color=None, strands=26):
    """Línguas de fogo em tinta preta (com miolo colorido opcional) saindo de (x, y)."""
    rnd = random.Random(seed)
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    dx, dy = direction
    nrm = math.hypot(dx, dy) or 1
    dx, dy = dx / nrm, dy / nrm
    px, py = -dy, dx  # perpendicular
    for k in range(strands):
        off = rnd.uniform(-spread, spread) * 0.9
        cx, cy = x + px * off, y + py * off
        ln = length * rnd.uniform(0.4, 1.0)
        steps = int(ln / 3)
        w0 = rnd.uniform(2.5, 6.5)
        phase = rnd.uniform(0, 6.28)
        freq = rnd.uniform(0.04, 0.09)
        amp = rnd.uniform(4, 14)
        for i in range(steps):
            t = i / max(1, steps - 1)
            wob = math.sin(phase + i * 3 * freq) * amp * t
            qx = cx + dx * i * 3 + px * (wob + off * t * 0.8)
            qy = cy + dy * i * 3 + py * (wob + off * t * 0.8)
            r = w0 * (1 - t) ** 1.3 + 0.6
            d.ellipse([qx - r, qy - r, qx + r, qy + r], fill=(12, 8, 6, 235))
        # respingos
        for _ in range(3):
            t = rnd.uniform(0.5, 1.1)
            qx = cx + dx * ln * t + px * rnd.uniform(-spread, spread) * 0.6
            qy = cy + dy * ln * t + py * rnd.uniform(-spread, spread) * 0.6
            r = rnd.uniform(1, 3.5)
            d.ellipse([qx - r, qy - r, qx + r, qy + r], fill=(12, 8, 6, 220))
    layer = layer.filter(ImageFilter.GaussianBlur(0.8))
    if color:
        core = Image.new('RGBA', img.size, (0, 0, 0, 0))
        cd = ImageDraw.Draw(core)
        for i in range(int(length * 0.5 / 3)):
            t = i / max(1, length * 0.5 / 3)
            r = spread * 0.22 * (1 - t) + 1
            qx, qy = x + dx * i * 3, y + dy * i * 3
            cd.ellipse([qx - r, qy - r, qx + r, qy + r], fill=color + (int(200 * (1 - t)),))
        layer.alpha_composite(core.filter(ImageFilter.GaussianBlur(4)))
    img.alpha_composite(layer)


# ------------------------------------------------------------------ peças
def place(img, panel, x, y):
    img.alpha_composite(panel, (int(x), int(y)))


def frame_piece(box, seed, border=34, title_tab=False):
    """Moldura de papel queimado em volta de um buraco (box = área do buraco)."""
    x, y, w, h = box
    pw, ph = w + border * 2, h + border * 2
    panel = paper_panel(pw, ph, seed, edge=20, ragged=14, holes=[(border, border, w, h)])
    return panel, x - border, y - border


def chat_piece(box, seed):
    x, y, w, h = box
    pad = 20
    panel = paper_panel(w + pad * 2, h + pad * 2, seed, edge=30, ragged=18)
    # sombra interna escura onde as mensagens ficam
    return panel, x - pad, y - pad


def save(img, name):
    OUT.mkdir(parents=True, exist_ok=True)
    img.save(OUT / name, optimize=True)
    print('ok', OUT / name, f'{(OUT / name).stat().st_size // 1024} KB')


def tab(img, x, y, seed):
    """Etiqueta de papel em cima do painel (o texto CHAT vem de um widget de texto)."""
    p = paper_panel(190, 54, seed, edge=12, ragged=8)
    place(img, p, x, y)


def full_background(seed):
    img = paper_panel(W, H, seed, edge=70, ragged=40)
    bg = Image.new('RGBA', (W, H), (20, 12, 6, 255))  # fundo atrás das bordas queimadas
    bg.alpha_composite(img)
    return bg


def main():
    # 1) jogo: transparente, só as peças de papel
    L = LAYOUT['jogo']
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    p, px, py = chat_piece(L['chat'], 21)
    place(img, p, px, py)
    tab(img, L['chat'][0] + 6, L['chat'][1] - 64, 22)
    p, px, py = frame_piece(L['cam'], 23, border=26)
    place(img, p, px, py)
    bx, by, bw, bh = L['bar']
    place(img, paper_panel(bw, bh, 24, edge=14, ragged=10), bx, by)
    ink_fire(img, L['cam'][0] - 10, L['cam'][1] + L['cam'][3] + 20, direction=(-0.4, -1), length=120, spread=40, seed=5)
    ink_fire(img, L['chat'][0] + L['chat'][2] + 12, L['chat'][1] + L['chat'][3] + 20, direction=(0.3, -1), length=150, spread=50, seed=6)
    ink_fire(img, bx + bw - 10, by + bh, direction=(0.5, -1), length=90, spread=30, seed=7)
    draw_dragon(img, 1700, 268, s=0.26, flip=False, seed=8)
    save(img, 'jogo.png')

    # 2) webcam + chat: papel inteiro, buraco da webcam recortado e queimado
    L = LAYOUT['webcam']
    rng_seed = 31
    img = full_background(rng_seed)
    doodles(img, [(draw_mask, 1170, 960, 0.6), (draw_skull, 320, 960, 0.55), (draw_axes, 760, 965, 0.45),
                  (draw_compass, 1600, 980, 0.5), (draw_sword_shield, 1050, 70, 0.4), (draw_pyramids, 1600, 60, 0.45)], 32)
    draw_dragon(img, 1060, 28, s=0.38, flip=False, seed=33)
    cx, cy, cw, ch = L['cam']
    hole = Image.new('L', (W, H), 255)
    # buraco com borda queimada: usa uma peça de moldura por cima e recorta o miolo
    frame, fx, fy = frame_piece(L['cam'], 34, border=30)
    place(img, frame, fx, fy)
    ImageDraw.Draw(hole).rectangle([cx, cy, cx + cw, cy + ch], fill=0)
    a = np.minimum(np.asarray(img.getchannel('A')), np.asarray(hole))
    img.putalpha(Image.fromarray(a))
    p, px, py = chat_piece(L['chat'], 35)
    place(img, p, px, py)
    tab(img, L['chat'][0] + 6, L['chat'][1] - 64, 36)
    ink_fire(img, cx - 6, cy + ch + 26, direction=(-0.3, -1), length=170, spread=60, seed=37)
    ink_fire(img, cx + cw + 6, cy - 20, direction=(0.4, 1), length=120, spread=40, seed=38)
    save(img, 'webcam.png')

    # 3) começando / terminando: papel inteiro, logo no meio (widget), dragão vermelho e desenhos
    L = LAYOUT['tela']
    img = full_background(41)
    doodles(img, [(draw_mask, 180, 230, 0.8), (draw_skull, 1150, 240, 0.75), (draw_sword_shield, 170, 640, 0.75),
                  (draw_axes, 1170, 640, 0.65), (draw_compass, 660, 1000, 0.55), (draw_pyramids, 1660, 1000, 0.5)], 42, alpha=105)
    draw_dragon(img, 300, 46, s=0.85, flip=False, seed=43)
    # chamas de tinta saindo da borda do logo (o logo é um widget de imagem: 400x400 em 460,300; centro 660,500)
    for k, ang in enumerate([200, 235, 270, 305, 340, 20, 160]):
        a = math.radians(ang)
        ink_fire(img, 660 + math.cos(a) * 185, 500 + math.sin(a) * 185, direction=(math.cos(a), math.sin(a) - 0.6),
                 length=110, spread=50, seed=44 + k, strands=12)
    p, px, py = chat_piece(L['chat'], 47)
    place(img, p, px, py)
    tab(img, L['chat'][0] + 6, L['chat'][1] - 64, 48)
    save(img, 'tela.png')


if __name__ == '__main__':
    main()
