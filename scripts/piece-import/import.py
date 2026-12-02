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
from cutout import BUST, CANVAS, BASE_PAD, MINI, ROLE_HEIGHT, bust, place, save_webp  # noqa: E402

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
                    keep = f'art/pieces-source/{civ}/{side}/{role}.webp'
                    if os.path.abspath(src) != os.path.abspath(keep):
                        os.makedirs(os.path.dirname(keep), exist_ok=True)
                        cv2.imwrite(keep, fig, [cv2.IMWRITE_WEBP_QUALITY, 95])
                    h, w = fig.shape[:2]
                    scale = min(ROLE_HEIGHT[role] * (CANVAS - BASE_PAD) / h, (CANVAS - 8) / w)
                    canvas, clipped = place(fig, scale)
                    base = f'public/assets/pieces/{civ}/{side}'
                    save_webp(f'{base}/{role}.webp', canvas)
                    save_webp(f'{base}/mini/{role}.webp', canvas, MINI)
                    save_webp(f'{base}/bust/{role}.webp', bust(fig), BUST)
                    done.append(f'{civ}/{side}/{role}: {w}x{h} scale {scale:.3f}{" CLIPPED" if clipped else ""}')
    print('\n'.join(done))
    print(f'\n{len(done)} pieces imported')
    if missing:
        print('missing:', ', '.join(missing))


if __name__ == '__main__':
    main()
