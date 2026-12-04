"""Match backdrop cloaks: cut the worn warrior cloak out of the approved Egyptian match reference and recolour it.

The approved reference (art/match-reference/egyptian.webp, 1672 x 941, the design grid) shows two pieces of an old,
heavy cloak entering from the top and running diagonally to the outer edges behind the long banners. This script
keeps only that cloth:
  1. alpha from the cloth's colour against the dark smoky hall (teal vs. brown), softened so frayed edges survive;
  2. the banners, small flags, rods and top buttons are masked out and the cloth (colour and alpha) is inpainted
     under them, so no UI remnants end up in the asset (those areas sit behind our own banners anyway);
  3. small specks are dropped (only the two large pieces are kept), and the pieces are padded outwards by
     reflection so wide or tall screens never show a hard cut at the edge of the design grid;
  4. one luminance (shape and weave) is recoloured per civilization with a low-saturation gradient map: the
     geometry, folds and position are identical in every theme, only the hue changes.
Output: public/assets/ui/match/cloak-{left,right}-{navy,charcoal,crimson,teal}.webp (RGBA, design-grid pixels; the
left piece starts at x = -PAD_X, y = -PAD_Y, the right piece ends at x = 1672 + PAD_X) and a preview.

Run: python3 scripts/build-match-cloaks.py [preview.png]      (needs numpy, scipy, opencv-python-headless, pillow)
"""
import sys
import numpy as np
import cv2
from PIL import Image
from scipy import ndimage as ndi

SRC = 'art/match-reference/egyptian.webp'
OUT = 'public/assets/ui/match'
PAD_X, PAD_Y = 300, 200          # reflection padding (design px) beyond the 1672 x 941 grid
SPLIT_L, SPLIT_R = 500, 1172     # the left piece lives left of SPLIT_L, the right piece right of SPLIT_R
BOTTOM = 776                     # nothing of the cloak below this line (the dock starts at 786)

img = np.asarray(Image.open(SRC).convert('RGB')).astype(np.float32)
H, W = img.shape[:2]
R, G, B = img[..., 0], img[..., 1], img[..., 2]

# 1 · cloth score: teal cloth has G,B above R; the hall's smoke is warm (R >= G >= B)
score = cv2.GaussianBlur((G + B) / 2 - R, (0, 0), 1.6)
fine = np.clip((score + 1.0) / 6.0, 0, 1)
fine = fine * fine * (3 - 2 * fine)

# the cloth lives only at the sides, above the dock
vis = np.zeros((H, W), bool)
vis[:BOTTOM, :482] = True
vis[:BOTTOM, 1190:] = True

# 2 · UI hanging over the cloth in the reference (never part of the asset)
BANNERS = [(180, 95, 438, 772), (1236, 95, 1494, 772)]          # long banner bodies with fringe
SMALL = [(130, 56, 480, 102), (1192, 56, 1542, 102),             # banner rods with finials
         (38, 88, 140, 218), (1532, 88, 1638, 218),              # small flags on their rods
         (1448, 0, 1570, 62)]                                     # settings / menu buttons
ui_big = np.zeros((H, W), bool)
ui_small = np.zeros((H, W), bool)
for x0, y0, x1, y1 in BANNERS:
    ui_big[y0:y1, x0:x1] = True
for x0, y0, x1, y1 in SMALL:
    ui_small[y0:y1, x0:x1] = True
yy, xx = np.mgrid[0:H, 0:W]
for cx in (306, 1365):            # the banners end in a V: the cloth beside the point is real
    ui_big[(yy > 600) & (np.abs(xx - cx) > 132 * (772 - yy) / 172 + 10) & (np.abs(xx - cx) < 200)] = False
ui_big = ndi.binary_dilation(ui_big, iterations=4)
ui_small = ndi.binary_dilation(ui_small, iterations=4)
hidden = ui_big | ui_small
known = vis & ~hidden

# visible cloth: fine alpha for the frayed edges, a closed and hole-filled body so dark folds stay opaque
body = (fine > 0.4) & known
body = ndi.binary_closing(body, structure=np.ones((3, 3)), iterations=10) & known
lab, n = ndi.label(body)
sizes = ndi.sum(body, lab, range(1, n + 1))
body = np.isin(lab, 1 + np.where(sizes > 2500)[0])
body = ndi.binary_fill_holes(body)
inner = cv2.GaussianBlur(ndi.binary_erosion(body, iterations=5).astype(np.float32), (0, 0), 1.5)
alpha = np.where(known, np.maximum(fine * ndi.binary_dilation(body, iterations=4), inner), 0).astype(np.float32)

# under the long banners the cloth carries on along its own diagonal (top of the rod down to the outer edge);
# these parts stay behind our banners, they only have to be plausible where a wide screen shows a sliver
def side(px, py, ax, ay, bx, by):
    return (bx - ax) * (py - ay) - (by - ay) * (px - ax)
under_l = side(xx, yy, 432, 30, 176, 520) > 0       # left of the line
under_r = side(xx, yy, 1240, 30, 1496, 540) < 0     # right of the line
diag = np.where(xx < W / 2, under_l, under_r).astype(np.float32)
diag = cv2.GaussianBlur(diag, (0, 0), 6)
alpha = np.where(ui_big & vis, diag, alpha)
# rods, flags and buttons are small: fill the alpha from the cloth around them
a8 = (alpha * 255).astype(np.uint8)
a8 = cv2.inpaint(a8, (ui_small & vis).astype(np.uint8) * 255, 9, cv2.INPAINT_TELEA)
alpha = a8.astype(np.float32) / 255 * vis

# luminance (fold shading and weave) with the UI inpainted away
lum = np.clip(0.30 * R + 0.59 * G + 0.11 * B, 0, 255).astype(np.uint8)
lum = cv2.inpaint(lum, (hidden & vis).astype(np.uint8) * 255, 15, cv2.INPAINT_TELEA).astype(np.float32)
# give the invented parts some of the cloth's own grain back
grain = lum - cv2.GaussianBlur(lum, (0, 0), 3)
rng = np.random.default_rng(3)
noise = cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 1.2) * 6
lum = np.where(hidden, lum + noise, lum)
lum = cv2.GaussianBlur(lum, (0, 0), 0.5)
lo, hi = np.percentile(lum[alpha > 0.8], [2, 99.5])
t = np.clip((lum - lo) / (hi - lo), 0, 1)

# padding: beyond the grid the cloth carries on (edge pixels repeated) and fades into the dark hall, so wide or
# tall screens never show a hard cut at the edge of the design grid
def pad(arr):
    arr = arr.copy()                       # the reference's outermost pixels are darkened: repeat from 8 px in
    arr[:, :8] = arr[:, 8:9]
    arr[:, -8:] = arr[:, -9:-8]
    arr[:8] = arr[8:9]
    return np.pad(arr, ((PAD_Y, 0), (PAD_X, PAD_X)), mode='edge')
alpha_p, t_p = pad(alpha), pad(t)
fx = np.clip((np.arange(alpha_p.shape[1]) - (PAD_X - 140)) / 140, 0, 1)
fx = np.minimum(fx, fx[::-1])
fy = np.clip((np.arange(alpha_p.shape[0]) - (PAD_Y - 90)) / 90, 0, 1)
fade = np.minimum(fx[None, :], fy[:, None])
fade = fade * fade * (3 - 2 * fade)
streak = cv2.GaussianBlur(np.random.default_rng(9).normal(0, 1, alpha_p.shape).astype(np.float32), (0, 0), 4) * 0.08
# repeated edge pixels make straight streaks: smear them across the repeat direction, more the farther out
wy = (1 - fy)[:, None] * np.ones_like(t_p)
wx = (1 - fx)[None, :] * np.ones_like(t_p)
t_p = t_p * (1 - wy) + cv2.GaussianBlur(t_p, (0, 0), sigmaX=14, sigmaY=0.1) * wy
t_p = t_p * (1 - wx) + cv2.GaussianBlur(t_p, (0, 0), sigmaX=0.1, sigmaY=14) * wx
alpha_p = alpha_p * (1 - wy) + cv2.GaussianBlur(alpha_p, (0, 0), sigmaX=10, sigmaY=0.1) * wy
alpha_p = alpha_p * (1 - wx) + cv2.GaussianBlur(alpha_p, (0, 0), sigmaX=0.1, sigmaY=10) * wx
t_p = np.clip(np.where(fade < 1, t_p * (0.55 + 0.45 * fade) + streak * (1 - fade), t_p), 0, 1)
alpha_p = alpha_p * (0.15 + 0.85 * fade) ** 1.5 * np.where(fade < 1, fade ** 0.6, 1)

# 4 · per-civilization gradient maps: shadow · mid · light (matte, faded, darker than any metal on screen)
PAL = {
    'navy':     ['#05070c', '#141c2b', '#2b3954', '#4d5a74'],   # Japan: faded dark navy
    'charcoal': ['#060606', '#171716', '#33322f', '#64625d'],   # Rome: coal black, ash grey wear
    'crimson':  ['#0b0405', '#25100f', '#4a1d1f', '#73403f'],   # Türks: faded dark bordeaux
    'teal':     ['#030a0a', '#0f2523', '#20423f', '#466a64'],   # Egypt: faded dark petrol blue
}
def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
def gradient(tt, stops):
    cs = [hexrgb(s) for s in stops]
    pos = np.linspace(0, 1, len(cs))
    out = np.zeros(tt.shape + (3,), np.float32)
    for c in range(3):
        out[..., c] = np.interp(tt, pos, [cc[c] for cc in cs])
    return out

Hp, Wp = alpha_p.shape
cut_l = PAD_X + SPLIT_L
cut_r = PAD_X + SPLIT_R
BOT = PAD_Y + BOTTOM
preview = []
for name, stops in PAL.items():
    rgb = gradient(t_p ** 1.15, stops)
    rgba = np.dstack([rgb, alpha_p * 255]).clip(0, 255).astype(np.uint8)
    Image.fromarray(rgba[:BOT, :cut_l]).save(f'{OUT}/cloak-left-{name}.webp', quality=86, method=6)
    Image.fromarray(rgba[:BOT, cut_r:]).save(f'{OUT}/cloak-right-{name}.webp', quality=86, method=6)
    preview.append(rgba)
if len(sys.argv) > 1:
    rows = []
    for rgba in preview:
        bg = np.zeros((Hp, Wp, 3), np.float32) + np.array([30, 24, 20], np.float32)
        a = rgba[..., 3:4].astype(np.float32) / 255
        rows.append((rgba[..., :3] * a + bg * (1 - a)).astype(np.uint8)[:BOT])
    Image.fromarray(np.vstack(rows)).save(sys.argv[1])
print('left', cut_l, 'x', BOT, 'right', Wp - cut_r, 'x', BOT)

# Unity draws one cover-fit image per tone: base + cloaks on the 1920 x 1080 grid (scale 1920/1672) + the same haze
UNITY = 'unity/ChessCivilizations/Assets/Resources/Art/Ui'
try:
    base = Image.open(f'{OUT}/backdrop-base.webp').convert('RGBA').resize((1920, 1080), Image.LANCZOS)
    k = 1920 / 1672
    oy = (1080 - 941 * k) / 2
    yv = np.linspace(0, 1, 1080)[:, None]
    xv = np.linspace(-1, 1, 1920)[None, :]
    top = np.clip(1 - yv / 0.22, 0, 1) * 0.42
    r = np.sqrt((xv / 0.75) ** 2 + ((yv - 0.46) * 2 / 0.70) ** 2)
    vig = np.clip((r - 0.55) / 0.45, 0, 1) * 0.5
    shade = 1 - (1 - top) * (1 - vig)
    for name in PAL:
        im = base.copy()
        for piece, gx in (('left', -PAD_X), ('right', SPLIT_R)):
            c = Image.open(f'{OUT}/cloak-{piece}-{name}.webp').convert('RGBA')
            c = c.resize((round(c.width * k), round(c.height * k)), Image.LANCZOS)
            im.alpha_composite(c, (round(gx * k), round(oy - PAD_Y * k)))
        a = np.asarray(im.convert('RGB')).astype(np.float32)
        a = a * (1 - shade[..., None]) + np.array([11, 8, 6], np.float32) * shade[..., None]
        Image.fromarray(a.clip(0, 255).astype(np.uint8)).save(f'{UNITY}/match-backdrop-{name}.png', optimize=True)
except FileNotFoundError as e:
    print('unity backdrops skipped:', e)
