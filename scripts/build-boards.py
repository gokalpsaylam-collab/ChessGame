"""
Build the chessboards.

  python3 -I scripts/build-boards.py

The shared board is drawn flat and calm from its palette (PALETTES below). Each civilization's
own board (CIV_BOARDS) is cut from its match-screen reference in art/match-reference/<civ>.webp:
the empty middle ranks give the square textures (each square keeps its own grain), and the
clean top and right frame strips, mirrored, give the frame (the left and bottom strips carry
the painted coordinates, the game draws its own).

Writes public/assets/boards/<id>.webp (1024 px, used with CSS border-image),
<id>-thumb.webp (with the emblem, for the chooser), <id>-emblem.webp and
src/profile/boardArt.ts (slice insets and coordinate ink).
"""
import os

import numpy as np
from PIL import Image, ImageDraw

SRC, OUT, TS = 'art/boards', 'public/assets/boards', 'src/profile/boardArt.ts'
REF = 'art/match-reference'
UNITY = 'unity/ChessCivilizations/Assets/Resources/Art/Boards'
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


# the reference screens: board grid and outer frame (px of the 1672 x 941 image)
GX0, GX1, GY0, GY1 = 528, 1157, 97, 723
OX1, OY0 = 1180, 70
CIV_BOARDS = {
    'turkish-velvet': dict(civ='turkish', ink='#efcf95'),
    'egyptian-teal': dict(civ='egyptian', ink='#efd9a0'),
    'japanese-navy': dict(civ='japanese', ink='#efd49c'),
    'roman-silver': dict(civ='roman', ink='#e8e7e4'),
}


def cut_board(civ):
    """A civilization's board from its match-screen reference: textured squares and the mirrored clean frame."""
    ref = Image.open(f'{REF}/{civ}.webp').convert('RGB')
    sx, sy = (GX1 - GX0) / 8, (GY1 - GY0) / 8
    sq = (SIZE - 2 * FRAME) // 8
    light, dark = [], []
    for r in range(2, 6):                        # ranks 6..3 are empty
        for c in range(8):
            box = (round(GX0 + c * sx) + 2, round(GY0 + r * sy) + 2, round(GX0 + (c + 1) * sx) - 2, round(GY0 + (r + 1) * sy) - 2)
            (light if (r + c) % 2 == 0 else dark).append(ref.crop(box).resize((sq, sq), Image.LANCZOS))
    out = Image.new('RGB', (SIZE, SIZE))
    for r in range(8):
        for c in range(8):
            pool = light if (r + c) % 2 == 0 else dark      # a8 and h1 light
            tile = pool[(r * 5 + c * 3) % len(pool)]
            if (r // 2 + c) % 2:
                tile = tile.transpose(Image.FLIP_LEFT_RIGHT)
            out.paste(tile, (FRAME + c * sq, FRAME + r * sq))
    # one frame profile everywhere (the top strip), mitred at the corners, the corner ornament laid over it
    top = ref.crop((GX0 + 36, OY0, GX1 - 36, GY0)).resize((8 * sq, FRAME), Image.LANCZOS)   # ends trimmed: they hold the painted mitres
    right = top.rotate(-90, expand=True)                 # outer edge to the right
    t, rt = np.array(top), np.array(right)
    yy, xx = np.mgrid[0:FRAME, 0:FRAME]
    corner = np.where((yy <= FRAME - 1 - xx)[..., None], t[:, -FRAME:], rt[:FRAME])
    corner = Image.fromarray(corner.astype(np.uint8))
    k = round(16 * FRAME / (GY0 - OY0))                  # the ornament: outer 16 px of the reference corner
    orn = ref.crop((OX1 - 16, OY0, OX1, OY0 + 16)).resize((k, k), Image.LANCZOS)
    fade = np.minimum(np.clip(np.arange(k)[None, :] / 7, 0, 1), np.clip((k - 1 - np.arange(k))[:, None] / 7, 0, 1))
    corner.paste(orn, (FRAME - k, 0), Image.fromarray((np.clip(fade * 1.0, 0, 1) * 255).astype(np.uint8)))
    out.paste(top, (FRAME, 0))
    out.paste(top.transpose(Image.FLIP_TOP_BOTTOM), (FRAME, SIZE - FRAME))
    out.paste(right, (SIZE - FRAME, FRAME))
    out.paste(right.transpose(Image.FLIP_LEFT_RIGHT), (0, FRAME))
    out.paste(corner, (SIZE - FRAME, 0))
    out.paste(corner.transpose(Image.FLIP_LEFT_RIGHT), (0, 0))
    out.paste(corner.transpose(Image.FLIP_TOP_BOTTOM), (SIZE - FRAME, SIZE - FRAME))
    out.paste(corner.transpose(Image.ROTATE_180), (0, SIZE - FRAME))
    return out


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
    os.makedirs(UNITY, exist_ok=True)
    for bid, d in CIV_BOARDS.items():
        board = cut_board(d['civ'])
        board.save(f'{OUT}/{bid}.webp', quality=92, method=6)
        board.resize((360, 360), Image.LANCZOS).save(f'{OUT}/{bid}-thumb.webp', quality=86, method=6)
        board.save(f'{UNITY}/{bid}.png')
        board.resize((256, 256), Image.LANCZOS).save(f'{UNITY}/{bid}-thumb.png')
        entries.append((bid, [FRAME] * 4, d['ink'], False))
        print(bid, 'from', d['civ'])
    with open(TS, 'w') as fh:
        fh.write('// Generated by scripts/build-boards.py – do not edit by hand.\n')
        fh.write('/** Board images: border-image slice insets (top right bottom left, px of the 1024 image), coordinate ink, emblem. */\n')
        fh.write('export const BOARD_ART: Record<string, { slice: [number, number, number, number]; ink: string; emblem: boolean }> = {\n')
        for bid, sl, ink, em in entries:
            fh.write(f"  '{bid}': {{ slice: [{sl[0]}, {sl[1]}, {sl[2]}, {sl[3]}], ink: '{ink}', emblem: {str(em).lower()} }},\n")
        fh.write('};\n')


if __name__ == '__main__':
    main()
