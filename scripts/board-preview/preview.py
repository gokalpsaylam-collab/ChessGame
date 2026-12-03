"""
Design preview: a flat 2D board with the civilization figures, following the readability
brief (matte ivory vs charcoal teams, thin contours / rims, thin plinths, visible-height
scaling, calm board, thin frame with one small emblem, a–h / 1–8 coordinates).

  python3 -I scripts/board-preview/preview.py <out.png> [white_civ] [black_civ] [board]

Only the look is processed here; the figures themselves come from art/pieces-source and
the board colours from the civilization palette. Nothing in the game is changed.
"""
import colorsys
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

SRC = 'art/pieces-source'
SCALE = 2                      # draw at 2x, deliver 1x as well
SQ = 66 * SCALE                # square size → board 528 px + frame at 1x
FRAME = 34 * SCALE
LINE = max(1, SCALE)           # hairline weight

# civ boards: frame, dark square, light square, line, emblem image, coordinate ink
BOARDS = {
    'japanese-indigo': dict(frame=(22, 31, 54), dark=(46, 62, 104), light=(233, 227, 212), line=(170, 146, 98),
                            emblem='public/assets/boards/japanese-indigo-emblem.webp', ink=(214, 206, 188)),
}

START = ['rnbqkbnr', 'pppppppp', '', '', '', '', 'PPPPPPPP', 'RNBQKBNR']
ROLE = {'k': 'king', 'q': 'queen', 'b': 'bishop', 'n': 'knight', 'r': 'rook', 'p': 'pawn'}


# ───────── figures ─────────
def plinth_top(a):
    h = a.shape[0]
    widths = a.sum(1)
    yb = int(h * 0.8) + int(np.argmax(widths[int(h * 0.8):]))
    base, low = widths[yb], 0
    for y in range(yb, int(h * 0.5), -1):
        low = low + 1 if widths[y] < 0.86 * base else 0
        if low >= 3:
            return y + 3
    return yb


def thin_plinth(im):
    """Keep only the plinth's top rim: a thin, plain disc under the feet."""
    a = np.array(im)
    alpha = a[..., 3] > 128
    top = plinth_top(alpha)
    ph = a.shape[0] - top
    keep = top + int(ph * 0.34)
    out = a[:keep].copy()
    # soft darker lower edge so the cut reads as the disc's side
    edge = max(3, int(ph * 0.06))
    for i in range(edge):
        k = 1 - 0.35 * (i + 1) / edge
        out[keep - edge + i, :, :3] = (out[keep - edge + i, :, :3] * k).astype(np.uint8)
    ys, xs = np.nonzero(out[..., 3] > 8)
    return Image.fromarray(out[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1])


def grade(im, side):
    """Matte material: ivory/bone vs charcoal/dark bronze; gold reduced to small accents."""
    a = np.array(im).astype(np.float32) / 255
    rgb = a[..., :3]
    hsv = np.array([colorsys.rgb_to_hsv(*p) for p in rgb.reshape(-1, 3)]).reshape(rgb.shape)
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    gold = (h > 0.07) & (h < 0.16) & (s > 0.32)
    if side == 'white':
        s = np.where(gold, s * 0.5, s * 0.72)          # gold → muted bronze, ivory less yellow
        v = np.where(gold, v * 0.9, v)
        v = np.where(v > 0.86, 0.86 + (v - 0.86) * 0.45, v)   # matte: no glossy highlights
    else:
        s = np.where(gold, s * 0.5, s * 0.55)          # gold → dark bronze, cloth → charcoal
        v = np.where(gold, v * 0.62, v)
        v = 0.055 + v * 0.82                           # charcoal; folds stay visible
        v = np.where(v > 0.55, 0.55 + (v - 0.55) * 0.45, v)
    out = np.array([colorsys.hsv_to_rgb(*p) for p in np.stack([h, s, v], -1).reshape(-1, 3)]).reshape(rgb.shape)
    a[..., :3] = out
    return Image.fromarray((a * 255).clip(0, 255).astype(np.uint8))


def outline(fig, side):
    """Thin natural contour (light team) or faint light rim (dark team), drawn at final size."""
    alpha = fig.split()[3]
    ring = alpha.filter(ImageFilter.MaxFilter(3))
    ring = Image.fromarray(np.clip(np.array(ring).astype(int) - np.array(alpha).astype(int), 0, 255).astype(np.uint8))
    if side == 'white':
        col, op = (58, 42, 26), 0.75
    else:
        col, op = (205, 198, 184), 0.38
    layer = Image.new('RGBA', fig.size, col + (0,))
    layer.putalpha(ring.point(lambda v: int(v * op)))
    out = Image.new('RGBA', fig.size)
    out.alpha_composite(layer)
    out.alpha_composite(fig)
    return out


_cache = {}


def figure(civ, side, role):
    key = (civ, side, role)
    if key not in _cache:
        im = Image.open(f'{SRC}/{civ}/{side}/{ROLE[role]}.webp').convert('RGBA')
        _cache[key] = grade(thin_plinth(im), side)
    return _cache[key]


def place(board, civ, side, role, col, row, x0, y0):
    fig = figure(civ, side, role)
    target_h = SQ * (0.71 if role == 'p' else 0.84)
    s = min(target_h / fig.height, SQ * 0.9 / fig.width)          # wide figures shrink, never squeezed
    w, h = max(1, round(fig.width * s)), max(1, round(fig.height * s))
    pad = 2
    small = fig.resize((w, h), Image.LANCZOS)
    canvas = Image.new('RGBA', (w + 2 * pad, h + 2 * pad))
    canvas.alpha_composite(small, (pad, pad))
    small = outline(canvas, side)
    base_y = y0 + row * SQ + round(SQ * 0.925)                   # common foot / plinth line
    cx = x0 + col * SQ + SQ // 2
    # short, soft, faint contact shadow
    # base width = widest row of the plinth (bottom 12 % of the figure)
    al = np.array(small.split()[3]) > 128
    bw = al[int(al.shape[0] * 0.88):].sum(1).max() / SQ
    sh = Image.new('RGBA', (SQ, SQ // 4))
    ImageDraw.Draw(sh).ellipse((SQ * (0.5 - bw * 0.56), SQ * 0.09, SQ * (0.5 + bw * 0.56), SQ * 0.17), fill=(0, 0, 0, 52))
    sh = sh.filter(ImageFilter.GaussianBlur(SQ * 0.018))
    board.alpha_composite(sh, (cx - SQ // 2, base_y - round(SQ * 0.13)))
    board.alpha_composite(small, (cx - small.width // 2, base_y - small.height + pad))


# ───────── board ─────────
def grain(size, amount, seed):
    rng = np.random.default_rng(seed)
    n = rng.normal(0, 1, (size[1] // 4 + 1, size[0] // 4 + 1))
    n = np.array(Image.fromarray(((n * 40) + 128).clip(0, 255).astype(np.uint8)).resize(size, Image.BICUBIC)).astype(np.float32)
    return (n - 128) / 128 * amount


def board_image(spec):
    total = 8 * SQ + 2 * FRAME
    a = np.zeros((total, total, 3), np.float32)
    a[:] = spec['frame']
    a += grain((total, total), 3.0, 1)[..., None]
    x0 = y0 = FRAME
    for r in range(8):
        for c in range(8):
            light = (r + c) % 2 == 0                               # a8 and h1 light
            col = spec['light'] if light else spec['dark']
            a[y0 + r * SQ: y0 + (r + 1) * SQ, x0 + c * SQ: x0 + (c + 1) * SQ] = col
    g = grain((8 * SQ, 8 * SQ), 2.2, 2)
    a[y0: y0 + 8 * SQ, x0: x0 + 8 * SQ] += g[..., None]
    im = Image.fromarray(a.clip(0, 255).astype(np.uint8)).convert('RGBA')
    d = ImageDraw.Draw(im)
    # one hairline around the grid, one near the outer edge
    gap = round(FRAME * 0.14)
    d.rectangle((x0 - gap, y0 - gap, x0 + 8 * SQ + gap - 1, y0 + 8 * SQ + gap - 1), outline=spec['line'], width=LINE)
    o = round(FRAME * 0.18)
    d.rectangle((o, o, total - o - 1, total - o - 1), outline=tuple(int(v * 0.75 + f * 0.25) for v, f in zip(spec['line'], spec['frame'])), width=LINE)
    # coordinates (white's view): a–h left→right below, 1–8 bottom→top at the left
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', round(10.5 * SCALE))
    mid = (FRAME - gap) / 2
    for c, f in enumerate('abcdefgh'):
        d.text((x0 + c * SQ + SQ / 2, y0 + 8 * SQ + gap + mid * 0.95), f, fill=spec['ink'], font=font, anchor='mm')
    for r in range(8):
        d.text((x0 - gap - mid * 0.95, y0 + (7 - r) * SQ + SQ / 2), str(r + 1), fill=spec['ink'], font=font, anchor='mm')
    # one small emblem, bottom centre, between the d and e letters
    em = Image.open(spec['emblem']).convert('RGBA')
    eh = round(FRAME * 0.42)
    em = em.resize((round(em.width * eh / em.height), eh), Image.LANCZOS)
    im.alpha_composite(em, (total // 2 - em.width // 2, round(y0 + 8 * SQ + gap + mid * 0.95 - eh / 2)))
    return im, x0, y0


def main():
    out = sys.argv[1]
    wciv = sys.argv[2] if len(sys.argv) > 2 else 'japanese'
    bciv = sys.argv[3] if len(sys.argv) > 3 else wciv
    bid = sys.argv[4] if len(sys.argv) > 4 else 'japanese-indigo'
    im, x0, y0 = board_image(BOARDS[bid])
    for r, line in enumerate(START):
        for c, ch in enumerate(line):
            side, civ = ('white', wciv) if ch.isupper() else ('black', bciv)
            place(im, civ, side, ch.lower(), c, r, x0, y0)
    im = im.convert('RGB')
    im.save(out)
    im.resize((im.width // SCALE, im.height // SCALE), Image.LANCZOS).save(out.replace('.png', '-1x.png'))
    print(out, im.size)


if __name__ == '__main__':
    main()
