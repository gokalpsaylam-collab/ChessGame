#!/usr/bin/env python3
"""
Extracts the civilization art from the reference sheet (art/reference-sheet.webp):
  - 24 character portraits  -> public/assets/civilizations/<civ>/<piece>.webp (512x512)
  - 4 banners (flag / logo) -> public/assets/civilizations/<civ>/banner.webp
  - 4 architecture scenes   -> public/assets/civilizations/<civ>/scene.webp
  - 4 banner cloths cut out with a transparent background (no rod, no scenery)
                            -> public/assets/civilizations/<civ>/banner-cloth.webp
Every civilization gets the identical crop size, framing and processing.
Usage: python3 -I scripts/extract-civ-assets.py   (requires Pillow)
"""
import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'art', 'reference-sheet.webp')
OUT = os.path.join(ROOT, 'public', 'assets', 'civilizations')
PIECES = ['king', 'queen', 'bishop', 'knight', 'rook', 'pawn']
ROWS = {'japanese': (0, 217), 'egyptian': (222, 439), 'roman': (444, 660), 'turkish': (665, 882)}
# Face centre of every character in the sheet (x, y), measured once by hand.
FACES = {
  'japanese': [(417,44),(625,45),(826,40),(1069,55),(1335,50),(1573,72)],
  'egyptian': [(414,276),(628,271),(828,266),(1074,266),(1345,271),(1544,281)],
  'roman':    [(419,488),(636,498),(844,498),(1060,498),(1349,498),(1569,498)],
  'turkish':  [(424,709),(644,709),(840,724),(1064,709),(1349,709),(1574,709)],
}
# Outline of each banner's cloth (incl. fringe) in banner.webp coordinates (284x424),
# traced once by hand: top-left, top-right, right shoulder, bottom tip, left shoulder.
CLOTH = {
    'japanese': [(40, 20), (250, 20), (250, 380), (145, 418), (40, 380)],
    'egyptian': [(32, 22), (255, 22), (255, 335), (147, 418), (32, 335)],
    'roman':    [(20, 22), (270, 22), (270, 345), (147, 420), (20, 345)],
    'turkish':  [(34, 22), (260, 22), (260, 315), (146, 420), (34, 315)],
}
CLOTH_SIZE = (240, 384)  # every cloth is normalised to the same canvas

SIZE, FACE_AT = 140, 0.40   # identical framing for all 24 characters


def main():
    im = Image.open(SRC).convert('RGB')
    for civ, (top, bottom) in ROWS.items():
        os.makedirs(f'{OUT}/{civ}', exist_ok=True)
        for i, piece in enumerate(PIECES):
            fx, fy = FACES[civ][i]
            y0 = max(top + 2, round(fy - FACE_AT * SIZE))
            y0 = min(y0, top + 176 - SIZE)  # stay above the KING/QUEEN… labels
            x0 = fx - SIZE // 2
            c = im.crop((x0, y0, x0 + SIZE, y0 + SIZE)).resize((512, 512), Image.LANCZOS)
            c = c.filter(ImageFilter.UnsharpMask(radius=2.2, percent=70, threshold=2))
            c.save(f'{OUT}/{civ}/{piece}.webp', 'WEBP', quality=86, method=6)
        banner = im.crop((58, top + 2, 200, top + 214)).resize((284, 424), Image.LANCZOS)
        banner.save(f'{OUT}/{civ}/banner.webp', 'WEBP', quality=86, method=6)
        mask = Image.new('L', banner.size, 0)
        ImageDraw.Draw(mask).polygon(CLOTH[civ], fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(1.2))
        cloth = banner.convert('RGBA')
        cloth.putalpha(mask)
        xs = [x for x, _ in CLOTH[civ]]
        ys = [y for _, y in CLOTH[civ]]
        cloth = cloth.crop((min(xs) - 2, min(ys), max(xs) + 2, max(ys) + 2)).resize(CLOTH_SIZE, Image.LANCZOS)
        cloth.save(f'{OUT}/{civ}/banner-cloth.webp', 'WEBP', quality=88, method=6)
        scene = im.crop((310, top, 1774, top + 176))
        scene.save(f'{OUT}/{civ}/scene.webp', 'WEBP', quality=72, method=6)
    print('civilization assets written to', OUT)


if __name__ == '__main__':
    main()
