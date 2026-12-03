"""
Readability style for the figures (shared by the importer and the board preview):

  thin_plinth(im)  – keep only the plinth's top rim: a thin, plain disc under the feet
  grade(im, side)  – matte materials: ivory / bone (white) vs charcoal / dark bronze (black);
                     gold reduced to small bronze accents, no glossy highlights

Contours, rims and contact shadows are drawn at display size (CSS in the game), where a
hairline stays a hairline.
"""
import numpy as np
from PIL import Image


def plinth_top(alpha):
    h = alpha.shape[0]
    widths = alpha.sum(1)
    yb = int(h * 0.8) + int(np.argmax(widths[int(h * 0.8):]))
    base, low = widths[yb], 0
    for y in range(yb, int(h * 0.5), -1):
        low = low + 1 if widths[y] < 0.86 * base else 0
        if low >= 3:
            return y + 3
    return yb


def thin_plinth(im):
    a = np.array(im.convert('RGBA'))
    top = plinth_top(a[..., 3] > 128)
    ph = a.shape[0] - top
    keep = top + int(ph * 0.34)
    out = a[:keep].copy()
    edge = max(3, int(ph * 0.06))
    for i in range(edge):  # slightly darker lower edge: the cut reads as the disc's side
        k = 1 - 0.35 * (i + 1) / edge
        out[keep - edge + i, :, :3] = (out[keep - edge + i, :, :3] * k).astype(np.uint8)
    ys, xs = np.nonzero(out[..., 3] > 8)
    return Image.fromarray(out[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1])


def _rgb_to_hsv(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    rc = np.where(m, (mx - r) / np.where(m, d, 1), 0)
    gc = np.where(m, (mx - g) / np.where(m, d, 1), 0)
    bc = np.where(m, (mx - b) / np.where(m, d, 1), 0)
    h = np.where(r == mx, bc - gc, np.where(g == mx, 2 + rc - bc, 4 + gc - rc))
    h = np.where(m, (h / 6) % 1, 0)
    s = np.where(mx > 1e-6, d / np.where(mx > 1e-6, mx, 1), 0)
    return h, s, mx


def _hsv_to_rgb(h, s, v):
    i = np.floor(h * 6).astype(int) % 6
    f = h * 6 - np.floor(h * 6)
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    choices = [(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)]
    out = np.zeros(h.shape + (3,), np.float32)
    for k, (a, b, c) in enumerate(choices):
        sel = i == k
        out[sel] = np.stack([a[sel], b[sel], c[sel]], -1)
    return out


def grade(im, side):
    a = np.array(im.convert('RGBA')).astype(np.float32) / 255
    h, s, v = _rgb_to_hsv(a[..., :3])
    gold = (h > 0.07) & (h < 0.16) & (s > 0.32)
    if side == 'white':
        s = np.where(gold, s * 0.5, s * 0.72)                    # gold → muted bronze, ivory less yellow
        v = np.where(gold, v * 0.9, v)
        v = np.where(v > 0.86, 0.86 + (v - 0.86) * 0.45, v)       # matte: no glossy highlights
    else:
        s = np.where(gold, s * 0.5, s * 0.55)                    # gold → dark bronze, cloth → charcoal
        v = np.where(gold, v * 0.62, v)
        v = 0.055 + v * 0.82                                     # charcoal; folds stay visible
        v = np.where(v > 0.55, 0.55 + (v - 0.55) * 0.45, v)
    a[..., :3] = _hsv_to_rgb(h, s, v)
    return Image.fromarray((a * 255).clip(0, 255).astype(np.uint8))


def styled(im, side):
    return grade(thin_plinth(im), side)
