"""
Build the civilization chessboards.

  python3 -I scripts/build-boards.py

The boards are drawn flat and calm from each civilization's palette (PALETTES below):
matte frame of the same thickness on every board, one hairline around the grid and one
near the outer edge, neutral light squares, slightly muted dark squares, a barely visible
grain (a very faint tessera pattern for the Roman mosaic). The small emblem is cut from the
painted reference in art/boards/<id>.webp and drawn on its own layer in the game.

Writes public/assets/boards/<id>.webp (1024 px, used with CSS border-image),
<id>-thumb.webp (with the emblem, for the chooser), <id>-emblem.webp and
src/profile/boardArt.ts (slice insets and coordinate ink).
"""
import os

import numpy as np
from PIL import Image, ImageDraw

SRC, OUT, TS = 'art/boards', 'public/assets/boards', 'src/profile/boardArt.ts'
SIZE = 1024


def grid_edges(g, axis):
    """Outer grid edges along one axis (0 = x, 1 = y)."""
    L = g.shape[1 - axis]
    if axis == 0:
        prof = np.abs(np.diff(g[g.shape[0] // 2 - 300: g.shape[0] // 2 + 300], axis=1)).mean(0)
    else:
        prof = np.abs(np.diff(g[:, g.shape[1] // 2 - 300: g.shape[1] // 2 + 300], axis=0)).mean(1)
    found = []
    for i in np.argsort(prof)[::-1]:
        if 180 < i < L - 180 and all(abs(i - f) > 60 for f in found):
            found.append(i)
            if len(found) == 7:
                break
    found.sort()
    step = float(np.mean(np.diff(found)))

    def refine(e):
        lo = int(e) - 8
        return lo + int(np.argmax(prof[lo: lo + 17])) + 1

    return refine(found[0] - step), refine(found[-1] + step)


def cut_emblem(img, x0, x1, y1):
    """Find the emblem below the grid, return its crop and the image with it patched out."""
    a = np.array(img).astype(np.int16)
    H, W, _ = a.shape
    margin = H - y1
    r0, r1 = y1 + int(margin * 0.2), H - int(margin * 0.12)
    c0, c1 = W // 2 - margin, W // 2 + margin
    strip = a[r0:r1]
    ref = np.median(strip[:, c0 - margin: c0], axis=1)  # frame colour per row, left of centre
    diff = np.abs(strip[:, c0:c1] - ref[:, None, :]).sum(2)
    mask = diff > 45
    if mask.sum() < 30:
        return None, img
    ys, xs = np.nonzero(mask)
    pad = 6
    ey0, ey1 = r0 + ys.min() - pad, r0 + ys.max() + pad
    ex0, ex1 = c0 + xs.min() - pad, c0 + xs.max() + pad
    emblem = img.crop((ex0, ey0, ex1, ey1)).convert('RGBA')
    # transparent background: alpha from distance to the frame colour behind it
    e = np.array(emblem).astype(np.int16)
    bg = np.median(np.concatenate([e[:, :3, :3].reshape(-1, 3), e[:, -3:, :3].reshape(-1, 3)]), axis=0)
    d = np.abs(e[..., :3] - bg).sum(2)
    e[..., 3] = np.clip((d - 18) * 6, 0, 255)
    emblem = Image.fromarray(e.astype(np.uint8))
    # patch: copy the frame from just left of the emblem (horizontal lines continue)
    w = ex1 - ex0
    patched = a.copy()
    patched[ey0:ey1, ex0:ex1] = a[ey0:ey1, ex0 - w - 8: ex1 - w - 8]
    return emblem, Image.fromarray(patched.astype(np.uint8))


FRAME = 80            # frame thickness in the 1024 image (same on every board)
LINE = 3              # hairline weight

PALETTES = {
    # shared: walnut frame, light stone and warm walnut squares (charcoal figures stay readable)
    'marble-walnut': dict(frame=(52, 36, 26), dark=(122, 92, 66), light=(231, 225, 212), line=(150, 124, 86), outer=(98, 74, 54)),
    # Türks: bordo, neutral ivory, limited aged gold
    'turkish-walnut': dict(frame=(54, 36, 24), dark=(116, 36, 42), light=(231, 225, 211), line=(160, 132, 84), outer=(112, 86, 58)),
    'turkish-crimson': dict(frame=(70, 20, 26), dark=(124, 38, 44), light=(231, 225, 211), line=(164, 134, 86), outer=(120, 64, 56)),
    # Japan: indigo, warm light cream, a small red accent, limited gold
    'japanese-washi': dict(frame=(232, 225, 208), dark=(42, 58, 100), light=(236, 230, 216), line=(168, 52, 44), outer=(42, 58, 100)),
    'japanese-indigo': dict(frame=(22, 31, 54), dark=(46, 62, 104), light=(233, 227, 212), line=(170, 146, 98), outer=(96, 104, 120)),
    # Rome: charcoal, light stone, silver and bronze grey – no gold, no red
    'roman-mosaic': dict(frame=(206, 202, 194), dark=(70, 70, 72), light=(228, 224, 216), line=(118, 118, 120), outer=(150, 148, 144), tesserae=True),
    'roman-obsidian': dict(frame=(26, 26, 28), dark=(64, 65, 68), light=(226, 224, 218), line=(168, 170, 174), outer=(92, 93, 96)),
    # Egypt: petrol green, light sandstone / alabaster, small turquoise and gold accents
    'egyptian-malachite': dict(frame=(16, 52, 50), dark=(32, 88, 84), light=(233, 227, 212), line=(172, 148, 98), outer=(60, 110, 104)),
    'egyptian-sand': dict(frame=(214, 196, 162), dark=(34, 98, 98), light=(238, 232, 218), line=(34, 98, 98), outer=(150, 124, 84)),
}


def draw_board(p, seed):
    size = 1024
    sq = (size - 2 * FRAME) // 8
    grid0 = (size - 8 * sq) // 2
    rng = np.random.default_rng(seed)

    def grain(h, w, amount, cell=4):
        n = rng.normal(0, 1, (h // cell + 1, w // cell + 1)).astype(np.float32)
        n = np.array(Image.fromarray(((n * 40) + 128).clip(0, 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)).astype(np.float32)
        return (n - 128) / 128 * amount

    a = np.zeros((size, size, 3), np.float32)
    a[:] = p['frame']
    a += grain(size, size, 3)[..., None]
    for r in range(8):
        for c in range(8):
            col = p['light'] if (r + c) % 2 == 0 else p['dark']      # a8 and h1 light
            y, x = grid0 + r * sq, grid0 + c * sq
            a[y: y + sq, x: x + sq] = col
    a[grid0: grid0 + 8 * sq, grid0: grid0 + 8 * sq] += grain(8 * sq, 8 * sq, 2.2)[..., None]
    if p.get('tesserae'):
        # very faint mosaic: tiny tile joints, nearly flat from a distance
        t = 9
        yy, xx = np.mgrid[0: 8 * sq, 0: 8 * sq]
        joint = ((yy % t == 0) | ((xx + (yy // t) * 4) % t == 0)).astype(np.float32)
        a[grid0: grid0 + 8 * sq, grid0: grid0 + 8 * sq] -= joint[..., None] * 6
    im = Image.fromarray(a.clip(0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    gap = round(FRAME * 0.14)
    g1 = grid0 + 8 * sq
    d.rectangle((grid0 - gap, grid0 - gap, g1 + gap - 1, g1 + gap - 1), outline=p['line'], width=LINE)
    o = round(FRAME * 0.18)
    d.rectangle((o, o, size - o - 1, size - o - 1), outline=p['outer'], width=LINE - 1)
    return im, grid0


def main():
    os.makedirs(OUT, exist_ok=True)
    entries = []
    for i, (bid, pal) in enumerate(PALETTES.items()):
        emblem = None
        if os.path.exists(f'{SRC}/{bid}.webp'):          # civilization boards carry the emblem of their reference
            ref = Image.open(f'{SRC}/{bid}.webp').convert('RGB')
            g = np.array(ref).astype(float).mean(2)
            x0, x1 = grid_edges(g, 0)
            _, y1 = grid_edges(g, 1)
            emblem, _ = cut_emblem(ref, x0, x1, y1)
        board, grid0 = draw_board(pal, i + 1)
        board.save(f'{OUT}/{bid}.webp', quality=90, method=6)
        thumb = board.convert('RGBA')
        if emblem:
            emblem.save(f'{OUT}/{bid}-emblem.webp', quality=92, method=6)
            eh = round(FRAME * 0.5)
            e = emblem.resize((round(emblem.width * eh / emblem.height), eh), Image.LANCZOS)
            thumb.alpha_composite(e, (512 - e.width // 2, 1024 - FRAME // 2 - eh // 2))
        thumb.convert('RGB').resize((360, 360), Image.LANCZOS).save(f'{OUT}/{bid}-thumb.webp', quality=84, method=6)
        fr = np.array(pal['frame'], float)
        lum = 0.2126 * fr[0] + 0.7152 * fr[1] + 0.0722 * fr[2]
        ink = '#3a3128' if lum > 140 else '#e4ddcf'
        entries.append((bid, [grid0] * 4, ink, bool(emblem)))
        print(bid, 'grid inset', grid0, 'ink', ink, 'emblem', emblem.size if emblem else None)
    with open(TS, 'w') as fh:
        fh.write('// Generated by scripts/build-boards.py – do not edit by hand.\n')
        fh.write('/** Board images: border-image slice insets (top right bottom left, px of the 1024 image), coordinate ink, emblem. */\n')
        fh.write('export const BOARD_ART: Record<string, { slice: [number, number, number, number]; ink: string; emblem: boolean }> = {\n')
        for bid, sl, ink, em in entries:
            fh.write(f"  '{bid}': {{ slice: [{sl[0]}, {sl[1]}, {sl[2]}, {sl[3]}], ink: '{ink}', emblem: {str(em).lower()} }},\n")
        fh.write('};\n')


if __name__ == '__main__':
    main()
