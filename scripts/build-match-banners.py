#!/usr/bin/env python3
"""
Plain match banners: each civilization's own banner (public/assets/civilizations/<civ>/banner-cloth.webp)
with its symbol taken off the cloth, so the match screen can hang it as the long commander banner
(rod, tabs, side poles, V band and fringe kept; symbol, portrait and texts are laid over it).

The cloth is refilled from the clean band just under the rod, mirrored downwards: the folds of the
cloth run vertically, so they continue. Only the cloth between the poles and above the V band changes.

  banner-plain.webp  600 x 960, same geometry as banner-cloth.webp (CSS border-image slices in styles.css)

Run: python3 -I scripts/build-match-banners.py
"""
import importlib.util
import os

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, 'public/assets/civilizations')
UNITY = os.path.join(ROOT, 'unity/ChessCivilizations/Assets/Resources/Art/Civ')
spec = importlib.util.spec_from_file_location('match_art', os.path.join(ROOT, 'scripts/build-match-art.py'))
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)

X0, X1 = 124, 476            # cloth between the side poles
TOP = 94                     # first clean cloth row under the tabs
MARGIN = {'japanese': -4}    # distance kept from the V band (Japan: its waves go down to the band line)
RAMP = {'japanese': 3}
SIDES = {'japanese': (119, 481)}


def v_line(x):
    """Upper edge of the V band (the same on every banner)."""
    return 674 - 0.766 * np.abs(x - 300)


def symbol_top(civ, path):
    _, mask = art.banner(civ, path)
    h, w = mask.shape
    yy, xx = np.mgrid[0:h, 0:w]
    inside = (xx > X0 + 6) & (xx < X1 - 6) & (yy > TOP) & (yy < v_line(xx) - 30)
    sym = (mask < 0.3) & inside
    rows = np.nonzero(sym.sum(1) > 20)[0]
    return int(rows[rows > TOP + 16][0])            # (shadows of the tabs just under the rod are not the symbol)


def plain(civ):
    path = os.path.join(WEB, civ, 'banner-cloth.webp')
    a = np.asarray(Image.open(path).convert('RGBA')).astype(float)
    y1 = symbol_top(civ, path) - 14
    band = a[TOP:y1, :, :3]
    hb = band.shape[0]
    out = a.copy()
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    # the light of the folds: the band's column profile (smoothed a little), continued straight down
    col = band.mean(0)
    kern = np.exp(-0.5 * (np.arange(-6, 7) / 2.5) ** 2); kern /= kern.sum()
    col = np.stack([np.convolve(col[:, c], kern, mode='same') for c in range(3)], -1)
    # the weave: fine noise, a little stronger along the threads
    rng = np.random.default_rng(7)
    n = rng.normal(0, 1, (h, w))
    n = np.asarray(Image.fromarray(((n * 30) + 128).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))).astype(float) - 128
    lum = col.mean(1)[xx]
    fill = col[xx] + (n / 30 * (2.5 + lum / 255 * 3))[..., None]
    # a soft shadow towards the V band, as on the painted cloth
    fill *= (1 - 0.12 * np.clip((yy - 380) / 260, 0, 1))[..., None]
    # where to replace: between the poles, under the clean band, above the V band (soft edges)
    x0, x1 = SIDES.get(civ, (X0, X1))
    al = np.clip((v_line(xx) - MARGIN.get(civ, 16) - yy) / RAMP.get(civ, 8), 0, 1) * np.clip((xx - x0) / 3, 0, 1) * np.clip((x1 - xx) / 3, 0, 1) * np.clip((yy - y1) / 24, 0, 1)
    al = al[..., None]
    # every trace of the symbol (tips of ears, the rim of the sun, laurel leaves) is covered too
    _, mask = art.banner(civ, path)
    sym = ((mask < 0.3) & (xx > X0) & (xx < X1) & (yy > TOP + 16) & (yy < v_line(xx) - MARGIN.get(civ, 16))).astype(np.uint8) * 255
    sym = np.asarray(Image.fromarray(sym).filter(ImageFilter.MaxFilter(13)).filter(ImageFilter.GaussianBlur(3))).astype(float) / 255
    inside = np.clip((v_line(xx) - MARGIN.get(civ, 16) - yy) / RAMP.get(civ, 8), 0, 1) * np.clip((xx - x0) / 3, 0, 1) * np.clip((x1 - xx) / 3, 0, 1)
    al = np.maximum(al, (sym * inside)[..., None])
    out[..., :3] = a[..., :3] * (1 - al) + fill * al
    return Image.fromarray(out.clip(0, 255).astype(np.uint8)), y1


if __name__ == '__main__':
    for civ in art.CIVS:
        im, y1 = plain(civ)
        im.save(os.path.join(WEB, civ, 'banner-plain.webp'), quality=90, method=6)
        im.save(os.path.join(UNITY, civ, 'banner-plain.png'))
        print(civ, 'clean band', TOP, '-', y1)
