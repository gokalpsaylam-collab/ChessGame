"""
Starter piece sets (free from the first day): cuts the twelve pieces out of each reference sheet
in art/starter-sets/<set>.webp and writes the game assets in the same layout as the civilization sets:

  public/assets/pieces/<set>/<white|black>/<role>.webp        384 × 384, transparent
  public/assets/pieces/<set>/<white|black>/mini/<role>.webp    96 × 96
  public/assets/pieces/<set>/<white|black>/bust/<role>.webp   256 × 256 (upper part, round medallions)

Sheet layout: one framed panel, white pieces on the top row and black on the bottom row, in the
order king, queen, bishop, knight, rook, pawn. The flat panel colour around each piece is removed
by a flood fill from the cell borders (the pieces are closed by their outline), so the panel and
its frame never reach the game. Every set uses the same baseline and the same height per role,
so the sets stay interchangeable on the board.

  python3 scripts/build-starter-pieces.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SETS = ['ivory-ebony', 'palace-seal', 'cut-stone']
ROLES = ['king', 'queen', 'bishop', 'knight', 'rook', 'pawn']
SIZE, BASE = 384, 355                       # canvas and baseline (same as the civilization sets)
HEIGHT = {'king': 318, 'queen': 304, 'bishop': 288, 'knight': 282, 'rook': 262, 'pawn': 226}
MAX_W = 300
TOL = 34                                    # colour distance still counted as panel


def panel_colour(a: np.ndarray) -> np.ndarray:
    """Median colour of the panel just inside the frame (left and right margins)."""
    strip = np.concatenate([a[60:600, 40:110].reshape(-1, 3), a[60:600, -110:-40].reshape(-1, 3)])
    return np.median(strip, axis=0)


def cut(sheet: Image.Image):
    a = np.asarray(sheet.convert('RGB')).astype(np.float32)
    h, w, _ = a.shape
    bg = panel_colour(a)
    dist = np.sqrt(((a - bg) ** 2).sum(axis=2))
    fg = dist > TOL
    # the frame line is not a piece: drop everything outside the inner panel
    inner = np.zeros_like(fg)
    inner[24:h - 24, 24:w - 24] = True
    fg &= inner
    fg = ndimage.binary_closing(fg, iterations=2)
    fg = ndimage.binary_fill_holes(fg)
    lab, n = ndimage.label(fg)
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    keep = [i + 1 for i in np.argsort(sizes)[::-1][:40] if sizes[i] > 400]
    boxes = []
    for k in keep:
        sl = ndimage.find_objects((lab == k).astype(int))[0]
        boxes.append((k, sl))
    # group pieces into 2 rows × 6 columns by their centre; small parts (a king's cross) join the piece below/above
    rows = [[], []]
    for k, sl in boxes:
        cy = (sl[0].start + sl[0].stop) / 2
        rows[0 if cy < h / 2 else 1].append((k, sl))
    out = []
    for r in rows:
        r.sort(key=lambda x: (x[1][1].start + x[1][1].stop) / 2)
        cols: list[list] = []
        for k, sl in r:
            cx = (sl[1].start + sl[1].stop) / 2
            if cols and abs(cx - cols[-1][0]) < 110:
                cols[-1][1].append(k)
            else:
                cols.append([cx, [k]])
        assert len(cols) == 6, f'expected 6 pieces in a row, found {len(cols)}'
        out.append([ids for _, ids in cols])
    return a, dist, lab, out


def alpha_for(mask: np.ndarray, dist: np.ndarray) -> np.ndarray:
    """Hard mask with a soft 1–2 px edge from the colour distance (anti-aliased outline)."""
    inner = ndimage.binary_erosion(mask, iterations=1)
    edge = mask & ~inner
    soft = np.clip((dist - TOL * 0.6) / (TOL * 1.4), 0, 1)
    al = np.where(inner, 1.0, np.where(edge, soft, 0.0))
    return (al * 255).astype(np.uint8)


def place(piece: Image.Image, role: str) -> Image.Image:
    bb = piece.getbbox()
    piece = piece.crop(bb)
    pw, ph = piece.size
    s = HEIGHT[role] / ph
    if pw * s > MAX_W:
        s = MAX_W / pw
    piece = piece.resize((max(1, round(pw * s)), max(1, round(ph * s))), Image.LANCZOS)
    canvas = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    canvas.alpha_composite(piece, ((SIZE - piece.width) // 2, BASE - piece.height))
    return canvas


def bust(full: Image.Image) -> Image.Image:
    """Upper part of the piece on a square (round medallions show the head of the piece)."""
    bb = full.getbbox()
    top = bb[1]
    side = min(SIZE, max(bb[2] - bb[0], 200))
    cx = (bb[0] + bb[2]) // 2
    box = (max(0, cx - side // 2), max(0, top - 10), max(0, cx - side // 2) + side, max(0, top - 10) + side)
    return full.crop(box).resize((256, 256), Image.LANCZOS)


def main() -> None:
    for name in SETS:
        sheet = Image.open(ROOT / 'art' / 'starter-sets' / f'{name}.webp')
        a, dist, lab, rows = cut(sheet)
        rgb = Image.fromarray(a.astype(np.uint8))
        for side, ids_row in zip(['white', 'black'], rows):
            for role, ids in zip(ROLES, ids_row):
                mask = np.isin(lab, ids)
                al = Image.fromarray(alpha_for(mask, dist))
                piece = rgb.convert('RGBA')
                piece.putalpha(al)
                ys, xs = np.nonzero(mask)
                piece = piece.crop((xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3))
                full = place(piece, role)
                d = ROOT / 'public' / 'assets' / 'pieces' / name / side
                (d / 'mini').mkdir(parents=True, exist_ok=True)
                (d / 'bust').mkdir(parents=True, exist_ok=True)
                full.save(d / f'{role}.webp', 'WEBP', quality=90, method=6)
                full.resize((96, 96), Image.LANCZOS).save(d / 'mini' / f'{role}.webp', 'WEBP', quality=88, method=6)
                bust(full).save(d / 'bust' / f'{role}.webp', 'WEBP', quality=88, method=6)
        print(name, 'ok')


if __name__ == '__main__':
    main()
