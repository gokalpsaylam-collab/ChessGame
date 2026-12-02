"""
Cut the civilization pieces out of the reference sheets.

  python3 scripts/piece-cutout/cutout.py [--debug DIR] [civ ...]

Input : art/piece-sheets/<civ>.webp            (1536×1024 sheets: white row, black row)
Output: public/assets/pieces/<civ>/<side>/<role>.webp       384×384, transparent
        public/assets/pieces/<civ>/<side>/mini/<role>.webp  96×96 (captured pieces, small UI)

Pipeline per character (OpenCV only):
  1. GrabCut initialised with the character's box (boxes.py).
  2. Refinement: the sheet background is a soft, blurred painting and floor, the
     figures are sharp and detailed. Pixels inside the mask whose colour matches
     the surrounding background and that have little local detail are marked as
     probable background (gaps between legs, under arms…); GrabCut runs again.
  3. Clean-up: keep the main figure (and parts touching it), drop sheet borders and
     specks, fill pin holes, soften the edge by one pixel.
  4. Edge colour decontamination: semi-transparent edge pixels take the colour of
     the nearest solid figure pixel, so no grey sheet halo shows on the board.
  5. Placement on a shared canvas: same scale for all pieces of a civilization
     (taken from the king), plinth centred and standing on a common base line.
"""
import os, sys
import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from boxes import BOXES, FLOOR, PLINTH, PLINTH_OVERRIDE, ROLES  # noqa: E402

CANVAS = 384
BASE_PAD = 6            # transparent rows under the plinth
# height of each role on the canvas – the same in every civilization, so the sets read
# alike on the board; pawns a little smaller than the court pieces
ROLE_HEIGHT = {'king': 0.97, 'queen': 0.95, 'bishop': 0.95, 'knight': 0.9, 'rook': 0.93, 'pawn': 0.85}
BUST = 256
MINI = 96


def bg_model(crop, rect_mask, k=10):
    """
    Distance to the background colours: k-means centres (Lab) of the pixels outside
    the character box, above the floor (the floor's ivory and dark squares look like
    the pieces themselves, so they are not used as background samples).
    """
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    upper = np.zeros(crop.shape[:2], bool)
    upper[: int(crop.shape[0] * 0.72)] = True
    samples = lab[(~rect_mask & upper).reshape(-1)]
    if len(samples) > 20000:
        samples = samples[np.random.default_rng(1).choice(len(samples), 20000, replace=False)]
    _, _, centers = cv2.kmeans(samples, k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5), 3, cv2.KMEANS_PP_CENTERS)
    d = np.min(np.linalg.norm(lab[:, None, :] - centers[None, :, :], axis=2), axis=1)
    return d.reshape(crop.shape[:2])


def colour_dist(crop, sample_mask, k=6):
    """Distance (Lab) of every pixel to the k-means colours of the sampled pixels."""
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    samples = lab[sample_mask.reshape(-1)]
    if len(samples) < 50:
        return None
    _, _, centers = cv2.kmeans(samples, k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5), 3, cv2.KMEANS_PP_CENTERS)
    return np.min(np.linalg.norm(lab[:, None, :] - centers[None, :, :], axis=2), axis=1).reshape(crop.shape[:2])


def detail(crop, sigma=2.0):
    """Local detail: blurred magnitude of the Laplacian (sharp figure vs soft background)."""
    g = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY).astype(np.float32)
    lap = np.abs(cv2.Laplacian(g, cv2.CV_32F, ksize=3))
    return cv2.GaussianBlur(lap, (0, 0), sigma)


def plinth_top(fg):
    """Row where the solid plinth begins (scanning up from the bottom of the mask)."""
    rows = np.nonzero(fg.any(1))[0]
    if not len(rows):
        return None
    bottom = rows.max()
    counts = fg.sum(1)
    pw = counts[max(rows.min(), bottom - 25): bottom + 1].max()
    low = 0
    for r in range(bottom, rows.min(), -1):
        low = low + 1 if counts[r] < 0.72 * pw else 0
        if low >= 3:
            return r + 3
    return None


def cut(img, box, floor_y, plinth_y, pad=14, cap_plinth=False):
    x0, y0, x1, y1 = box
    H, W = img.shape[:2]
    X0, Y0, X1, Y1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
    crop = img[Y0:Y1, X0:X1].copy()
    rect = (x0 - X0, y0 - Y0, x1 - x0, y1 - y0)
    inside = np.zeros(crop.shape[:2], bool)
    inside[rect[1]:rect[1] + rect[3], rect[0]:rect[0] + rect[2]] = True
    upper = np.zeros(crop.shape[:2], bool)       # above the checkered floor
    upper[: max(0, floor_y - Y0)] = True

    # pass 1: plain GrabCut from the box – reliable on the plinth and the floor
    # anchors: the plinth core (bottom centre) and the body axis are surely figure
    rx, ry, rw, rh = rect
    mask = np.full(crop.shape[:2], cv2.GC_BGD, np.uint8)
    mask[inside] = cv2.GC_PR_FGD
    mask[ry + int(rh * 0.84): ry + int(rh * 0.93), rx + int(rw * 0.25): rx + int(rw * 0.75)] = cv2.GC_FGD
    mask[ry + int(rh * 0.35): ry + int(rh * 0.7), rx + int(rw * 0.42): rx + int(rw * 0.58)] = cv2.GC_FGD
    bgd, fgd = np.zeros((1, 65)), np.zeros((1, 65))
    cv2.grabCut(crop, mask, None, bgd, fgd, 8, cv2.GC_INIT_WITH_MASK)
    fg = (mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)

    # pass 2: above the floor the painted background is soft while the figures are
    # sharp, so local detail gives the silhouette (heads, crowns, spear tips…)
    dist = bg_model(crop, inside)
    det = detail(crop)
    sharp = (det > 9).astype(np.uint8)
    sharp = cv2.morphologyEx(sharp, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    sharp_core = cv2.erode(sharp, np.ones((5, 5), np.uint8)).astype(bool)
    very_sharp = cv2.erode((det > 16).astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
    far_from_detail = cv2.distanceTransform((1 - sharp).astype(np.uint8), cv2.DIST_L2, 3) > 6

    m2 = np.full(crop.shape[:2], cv2.GC_PR_BGD, np.uint8)
    m2[fg] = cv2.GC_PR_FGD
    up = upper & inside
    m2[up & sharp_core] = cv2.GC_PR_FGD
    m2[up & very_sharp & (dist > 10)] = cv2.GC_FGD
    m2[up & far_from_detail & (dist < 12)] = cv2.GC_BGD
    m2[up & fg & (det < 5) & (dist < 8)] = cv2.GC_PR_BGD   # smooth background pockets GrabCut kept
    m2[up & (det < 4.5) & (dist < 10)] = cv2.GC_BGD
    # between the floor horizon and the plinth top (gaps between legs) the floor
    # shows through: smooth floor squares are background, detail is figure
    ptop = plinth_y - Y0
    fdist = None
    if ptop is not None:
        zone = np.zeros(crop.shape[:2], bool)
        zone[max(0, floor_y - Y0): max(0, ptop - 3)] = True
        zone &= inside
        m2[zone & fg & (det < 6)] = cv2.GC_PR_BGD
        m2[zone & far_from_detail] = cv2.GC_BGD
        # floor colours sampled beside the box at the same height
        band = np.zeros(crop.shape[:2], bool)
        band[max(0, floor_y - Y0): max(0, ptop)] = True
        fdist = colour_dist(crop, band & ~inside, k=6)
        if fdist is not None:
            m2[zone & (fdist < 7) & (det < 8)] = cv2.GC_BGD
        m2[zone & sharp_core] = cv2.GC_PR_FGD
    # sheet frame lines / title banners: long horizontal sharp runs near the top
    for r in range(0, min(rect[1] + 40, crop.shape[0])):
        run = sharp[r, rect[0]:rect[0] + rect[2]]
        if run.mean() > 0.85:
            m2[max(0, r - 3): r + 4] = cv2.GC_BGD
    m2[~inside] = cv2.GC_BGD
    cv2.grabCut(crop, m2, None, bgd, fgd, 6, cv2.GC_INIT_WITH_MASK)
    m = ((m2 == cv2.GC_FGD) | (m2 == cv2.GC_PR_FGD)).astype(np.uint8)

    # ── clean-up ──
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    if n > 1:
        main = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        keep = np.zeros(n, bool)
        keep[main] = True
        near = cv2.dilate((lbl == main).astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
        for i in range(1, n):
            a = stats[i, cv2.CC_STAT_AREA]
            w, h = stats[i, cv2.CC_STAT_WIDTH], stats[i, cv2.CC_STAT_HEIGHT]
            thin_line = h <= 4 and w > 40          # sheet frame lines
            if not thin_line and a >= 60 and (near & (lbl == i)).any():
                keep[i] = True
        m = keep[lbl].astype(np.uint8)
    # pockets of background / floor still enclosed by the figure (between legs)
    pocket = (m > 0) & (det < 6) & ((dist < 11) | ((fdist < 9) if fdist is not None else False))
    pocket[max(0, plinth_y - Y0 - 2):] = False
    pocket = cv2.morphologyEx(pocket.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(pocket, 8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] >= 80:
            m[cv2.dilate((lbl == i).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0] = 0
    # the plinth is symmetric: trim floor scraps sticking out on one side
    ptop2 = plinth_y - Y0 + 8
    if 0 < ptop2 < m.shape[0]:
        rows = range(ptop2, m.shape[0])
        ext = [(np.nonzero(m[r])[0].min(), np.nonzero(m[r])[0].max()) for r in rows if m[r].any()]
        if ext:
            cx = float(np.median([(a + b) / 2 for a, b in ext]))
            for r in rows:
                xs = np.nonzero(m[r])[0]
                if len(xs):
                    hw = min(cx - xs.min(), xs.max() - cx) + 1
                    cols = np.arange(m.shape[1])
                    m[r, np.abs(cols - cx) > hw] = 0
    # thin floor strips beside the plinth top (thick capes and hems survive the opening)
    band0, band1 = max(0, plinth_y - Y0 - 14), min(m.shape[0], plinth_y - Y0 + 14)
    if band1 > band0:
        rows_below = m[min(m.shape[0] - 1, plinth_y - Y0 + 20):]
        cols = np.nonzero(rows_below.any(0))[0]
        if len(cols):
            band = m[band0:band1].copy()
            opened = cv2.morphologyEx(band, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
            outside = np.ones(band.shape[1], bool)
            outside[cols.min(): cols.max() + 1] = False
            band[:, outside] = opened[:, outside]
            m[band0:band1] = band
    # mounts stand on the plinth with nothing hanging past it: cap the width of the
    # rows around the plinth top at the plinth body's width
    if cap_plinth:
        body = m[min(m.shape[0] - 1, plinth_y - Y0 + 16):]
        ext = [(np.nonzero(r)[0].min(), np.nonzero(r)[0].max()) for r in body if r.any()]
        if ext:
            left = int(np.median([a for a, _ in ext]))
            right = int(np.median([b for _, b in ext]))
            m[max(0, plinth_y - Y0 - 6):, : max(0, left - 2)] = 0
            m[max(0, plinth_y - Y0 - 6):, right + 3:] = 0
    # fill pin holes (small enclosed gaps that are not background-coloured)
    inv = (1 - m).astype(np.uint8)
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(inv, 4)
    for i in range(1, n):
        x, y, w, h, a = stats[i]
        touches = x == 0 or y == 0 or x + w >= m.shape[1] or y + h >= m.shape[0]
        if not touches and (a < 40 or (a < 400 and np.median(dist[lbl == i]) > 14)):
            m[lbl == i] = 1

    # ── soft edge + colour decontamination ──
    hard = m.astype(np.float32)
    alpha = cv2.GaussianBlur(hard, (0, 0), 0.8)
    alpha = np.clip((alpha - 0.15) / 0.7, 0, 1) * hard.clip(0, 1).max()
    alpha = np.where(cv2.dilate(m, np.ones((3, 3), np.uint8)) > 0, alpha, 0)
    solid = cv2.erode(m, np.ones((5, 5), np.uint8))
    # nearest solid pixel colour for the 2-px edge band
    _, labels = cv2.distanceTransformWithLabels((1 - solid).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(solid)
    lut = np.zeros((labels.max() + 1, 3), np.uint8)
    lut[labels[ys, xs]] = crop[ys, xs]
    edge_col = lut[labels]
    edge = (m > 0) & (solid == 0)
    rgb = crop.copy()
    rgb[edge] = (0.45 * crop[edge] + 0.55 * edge_col[edge]).astype(np.uint8)
    rgba = np.dstack([rgb, (alpha * 255).astype(np.uint8)])

    ys, xs = np.nonzero(alpha > 0.02)
    return rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def plinth_center(rgba):
    """x centre of the plinth: mean of the solid columns in the lowest 8 % of rows."""
    a = rgba[..., 3] > 128
    h = a.shape[0]
    rows = a[int(h * 0.92):]
    cols = np.nonzero(rows.any(0))[0]
    return (cols.min() + cols.max()) / 2 if len(cols) else a.shape[1] / 2


def place(rgba, scale):
    h, w = rgba.shape[:2]
    nh, nw = max(1, round(h * scale)), max(1, round(w * scale))
    # premultiplied resize to avoid dark fringes
    a = rgba[..., 3:4].astype(np.float32) / 255
    pm = rgba[..., :3].astype(np.float32) * a
    pm = cv2.resize(pm, (nw, nh), interpolation=cv2.INTER_AREA)
    na = cv2.resize(a, (nw, nh), interpolation=cv2.INTER_AREA)[..., None] if a.ndim == 3 else None
    if na.ndim == 2:
        na = na[..., None]
    col = np.where(na > 1e-3, pm / np.maximum(na, 1e-3), 0)
    small = np.dstack([np.clip(col, 0, 255), np.clip(na * 255, 0, 255)]).astype(np.uint8)
    cx = plinth_center(rgba) * scale
    canvas = np.zeros((CANVAS, CANVAS, 4), np.uint8)
    top = CANVAS - BASE_PAD - nh
    left = int(round(CANVAS / 2 - cx))
    # clip if necessary (should not happen with the chosen scale)
    sx0, sy0 = max(0, -left), max(0, -top)
    dx0, dy0 = max(0, left), max(0, top)
    w2, h2 = min(nw - sx0, CANVAS - dx0), min(nh - sy0, CANVAS - dy0)
    canvas[dy0:dy0 + h2, dx0:dx0 + w2] = small[sy0:sy0 + h2, sx0:sx0 + w2]
    clipped = (sx0, sy0) != (0, 0) or w2 < nw - sx0 or h2 < nh - sy0
    return canvas, clipped


def bust(rgba):
    """Head-and-shoulders crop for round medallions: a square around the head."""
    a = rgba[..., 3] > 128
    ys, xs = np.nonzero(a)
    top, h = ys.min(), ys.max() - ys.min()
    head_rows = a[top: top + max(4, int(h * 0.12))]
    hx = np.nonzero(head_rows.any(0))[0]
    cx = (hx.min() + hx.max()) / 2 if len(hx) else a.shape[1] / 2
    side = int(h * 0.42)
    y0 = int(top - side * 0.06)
    x0 = int(cx - side / 2)
    out = np.zeros((side, side, 4), np.uint8)
    sy0, sx0 = max(0, y0), max(0, x0)
    sy1, sx1 = min(rgba.shape[0], y0 + side), min(rgba.shape[1], x0 + side)
    out[sy0 - y0: sy1 - y0, sx0 - x0: sx1 - x0] = rgba[sy0:sy1, sx0:sx1]
    return out


def save_webp(path, bgra, size=None):
    if size:
        a = bgra[..., 3:4].astype(np.float32) / 255
        pm = cv2.resize(bgra[..., :3].astype(np.float32) * a, (size, size), interpolation=cv2.INTER_AREA)
        na = cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA)[..., None]
        col = np.where(na > 1e-3, pm / np.maximum(na, 1e-3), 0)
        bgra = np.dstack([np.clip(col, 0, 255), np.clip(na * 255, 0, 255)]).astype(np.uint8)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    cv2.imwrite(path, bgra, [cv2.IMWRITE_WEBP_QUALITY, 92])


def main():
    args = sys.argv[1:]
    debug = None
    if args[:1] == ['--debug']:
        debug, args = args[1], args[2:]
    civs = args or list(BOXES)
    report = []
    for civ in civs:
        img = cv2.imread(f'art/piece-sheets/{civ}.webp')
        cuts = {side: [cut(img, b, FLOOR[civ][side], PLINTH_OVERRIDE.get((civ, side, role), PLINTH[civ][side]), cap_plinth=role == 'knight') for b, role in zip(BOXES[civ][side], ROLES)] for side in ('white', 'black')}
        for side, pieces in cuts.items():
            for role, rgba in zip(ROLES, pieces):
                h, w = rgba.shape[:2]
                scale = min(ROLE_HEIGHT[role] * (CANVAS - BASE_PAD) / h, (CANVAS - 8) / w)
                canvas, clipped = place(rgba, scale)
                save_webp(f'public/assets/pieces/{civ}/{side}/{role}.webp', canvas)
                save_webp(f'public/assets/pieces/{civ}/{side}/mini/{role}.webp', canvas, MINI)
                save_webp(f'public/assets/pieces/{civ}/{side}/bust/{role}.webp', bust(rgba), BUST)
                report.append(f'{civ}/{side}/{role}: {w}x{h} -> scale {scale:.3f}{" CLIPPED" if clipped else ""}')
                if debug:
                    os.makedirs(debug, exist_ok=True)
                    cv2.imwrite(f'{debug}/{civ}-{side}-{role}.png', canvas)
    print('\n'.join(report))


if __name__ == '__main__':
    main()
