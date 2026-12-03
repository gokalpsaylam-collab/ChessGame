"""
Import hand-made, already transparent piece figures into the game.

  python3 -I scripts/piece-import/import.py <folder> [<folder> ...]

Each folder holds <civ>/<white|black>/<role>.png (civ names turkish | japan | rome |
egypt are mapped to the game's ids). For every figure:

  1. stray specks (tiny alpha islands away from the figure) are dropped, the figure
     is cropped to its visible box;
  2. the source is kept as art/pieces-source/<civ>/<side>/<role>.webp (q95);
  3. the game assets are written exactly like scripts/piece-cutout does: shared
     384×384 canvas, plinth centred on a common base line, per-role height
     (ROLE_HEIGHT), plus the 96 px mini and the 256 px bust crop.

Re-running with art/pieces-source as the folder rebuilds the assets from the kept sources.
"""
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'piece-cutout'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cutout import BUST, CANVAS, MINI, bust, save_webp  # noqa: E402
from style import styled  # noqa: E402

# Visible figure height as a share of the square (the canvas is drawn square-sized in the
# game): court pieces 84 %, pawns 71 %; never wider than 90 %; all feet on one line.
ROLE_HEIGHT = {'king': 0.84, 'queen': 0.84, 'bishop': 0.84, 'knight': 0.84, 'rook': 0.84, 'pawn': 0.71}
MAX_WIDTH = 0.9
BASE_LINE = 0.925


def place(fig, scale):
    h, w = fig.shape[:2]
    nh, nw = max(1, round(h * scale)), max(1, round(w * scale))
    a = fig[..., 3:4].astype(np.float32) / 255
    pm = cv2.resize(fig[..., :3].astype(np.float32) * a, (nw, nh), interpolation=cv2.INTER_AREA)
    na = cv2.resize(a, (nw, nh), interpolation=cv2.INTER_AREA)[..., None]
    col = np.where(na > 1e-3, pm / np.maximum(na, 1e-3), 0)
    small = np.dstack([np.clip(col, 0, 255), np.clip(na * 255, 0, 255)]).astype(np.uint8)
    canvas = np.zeros((CANVAS, CANVAS, 4), np.uint8)
    top = round(CANVAS * BASE_LINE) - nh
    left = (CANVAS - nw) // 2
    canvas[top: top + nh, left: left + nw] = small
    return canvas, top < 0

CIV_IDS = {'turkish': 'turkish', 'turks': 'turkish', 'japan': 'japanese', 'japanese': 'japanese',
           'rome': 'roman', 'roman': 'roman', 'egypt': 'egyptian', 'egyptian': 'egyptian'}
SIDES = ('white', 'black')
ROLES = ('king', 'queen', 'bishop', 'knight', 'rook', 'pawn')


def clean(bgra):
    """Drop faint specks and islands that are not part of the figure, crop to it."""
    a = bgra[..., 3]
    solid = (a > 24).astype(np.uint8)
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(solid, 8)
    if n > 1:
        main = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        near = cv2.dilate((lbl == main).astype(np.uint8), np.ones((25, 25), np.uint8)).astype(bool)
        keep = np.zeros(n, bool)
        keep[main] = True
        for i in range(1, n):
            if stats[i, cv2.CC_STAT_AREA] >= 40 and (near & (lbl == i)).any():
                keep[i] = True
        mask = keep[lbl]
        # keep the soft edge pixels that belong to kept parts
        mask = cv2.dilate(mask.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        bgra = bgra.copy()
        bgra[~mask] = 0
    ys, xs = np.nonzero(bgra[..., 3] > 8)
    return bgra[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1]


def main():
    folders = sys.argv[1:]
    if not folders:
        sys.exit(__doc__)
    done, missing = [], []
    for folder in folders:
        for name in sorted(os.listdir(folder)):
            civ = CIV_IDS.get(name.lower())
            if not civ:
                continue
            for side in SIDES:
                for role in ROLES:
                    src = next((os.path.join(folder, name, side, f'{role}{ext}') for ext in ('.png', '.webp')
                                if os.path.exists(os.path.join(folder, name, side, f'{role}{ext}'))), None)
                    if not src:
                        missing.append(f'{civ}/{side}/{role}')
                        continue
                    img = cv2.imread(src, cv2.IMREAD_UNCHANGED)
                    if img is None or img.ndim != 3 or img.shape[2] != 4:
                        missing.append(f'{civ}/{side}/{role} (no alpha channel)')
                        continue
                    fig = clean(img)
                    # readability style (matte ivory / charcoal, thin plinth) on a BGRA→RGBA copy
                    from PIL import Image as _I
                    rgba = _I.fromarray(cv2.cvtColor(fig, cv2.COLOR_BGRA2RGBA))
                    styled_fig = cv2.cvtColor(np.array(styled(rgba, side)), cv2.COLOR_RGBA2BGRA)
                    keep = f'art/pieces-source/{civ}/{side}/{role}.webp'
                    if os.path.abspath(src) != os.path.abspath(keep):
                        os.makedirs(os.path.dirname(keep), exist_ok=True)
                        cv2.imwrite(keep, fig, [cv2.IMWRITE_WEBP_QUALITY, 95])
                    h, w = styled_fig.shape[:2]
                    scale = min(ROLE_HEIGHT[role] * CANVAS / h, MAX_WIDTH * CANVAS / w)
                    canvas, clipped = place(styled_fig, scale)
                    base = f'public/assets/pieces/{civ}/{side}'
                    save_webp(f'{base}/{role}.webp', canvas)
                    save_webp(f'{base}/mini/{role}.webp', canvas, MINI)
                    save_webp(f'{base}/bust/{role}.webp', bust(styled_fig), BUST)
                    done.append(f'{civ}/{side}/{role}: {w}x{h} scale {scale:.3f}{" CLIPPED" if clipped else ""}')
    print('\n'.join(done))
    print(f'\n{len(done)} pieces imported')
    if missing:
        print('missing:', ', '.join(missing))


if __name__ == '__main__':
    main()
