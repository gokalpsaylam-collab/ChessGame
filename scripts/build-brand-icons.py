"""Builds the brand icons from the approved game icon public/assets/brand/piyon.png (kept as-is).

  piyon-mark.png  the main-menu mark: the pawn cut out of its anthracite ground (transparent around it),
                  square, 168 px (56 css px at up to 3x density)
  favicon-32.png  the browser tab icon (the full icon, anthracite ground included)

The cut-out: the ground is a flat dark grey, but the shaded side of the bronze is nearly as dark, so a
plain threshold eats into it. The pawn is a solid of revolution, so the silhouette found by the threshold
is mirrored about the pawn's axis and every row is filled as one span; the edge is then pulled in a few
pixels (drops the dark rim and the contact shadow) and softened.

Run: python3 -I scripts/build-brand-icons.py   (needs Pillow, numpy, opencv-python)
"""
from pathlib import Path
import numpy as np
import cv2
from PIL import Image

root = Path(__file__).resolve().parent.parent / 'public' / 'assets' / 'brand'
src = Image.open(root / 'piyon.png').convert('RGB')
assert src.width == src.height, 'the game icon must be square'

src.resize((32, 32), Image.LANCZOS).save(root / 'favicon-32.png', optimize=True)

a = np.asarray(src).astype(np.float32)
h, w = a.shape[:2]
ground = np.median(a[:, : w // 10].reshape(-1, 3), 0)
dist = cv2.GaussianBlur(np.abs(a - ground).max(2), (5, 5), 0)
n, lab, stats, _ = cv2.connectedComponentsWithStats((dist > 22).astype(np.uint8), 8)
piece = lab == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
ys, _ = np.nonzero(piece)
top, bottom = ys.min(), ys.max()
cols = np.nonzero(piece[top : top + (bottom - top) // 5].any(0))[0]  # the ball sets the axis
axis = (cols.min() + cols.max()) / 2
mirror = np.clip(np.round(2 * axis - np.arange(w)).astype(int), 0, w - 1)
both = piece | piece[:, mirror]
solid = np.zeros((h, w), np.uint8)
for y in range(h):
    xs = np.nonzero(both[y])[0]
    if len(xs):
        solid[y, xs.min() : xs.max() + 1] = 1
solid = cv2.erode(cv2.morphologyEx(solid, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)), np.ones((9, 9), np.uint8))
alpha = cv2.GaussianBlur(solid.astype(np.float32), (0, 0), 1.2)
cut = Image.fromarray(np.dstack([a, alpha * 255]).clip(0, 255).astype(np.uint8), 'RGBA')
l, t, r, b = cut.getbbox()
side = max(r - l, b - t) + 8
square = Image.new('RGBA', (side, side), (0, 0, 0, 0))
square.alpha_composite(cut.crop((l, t, r, b)), ((side - (r - l)) // 2, (side - (b - t)) // 2))
square.resize((168, 168), Image.LANCZOS).save(root / 'piyon-mark.png', optimize=True)
print('favicon-32.png 32, piyon-mark.png 168 (transparent)')
