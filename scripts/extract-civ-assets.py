#!/usr/bin/env python3
"""
Extracts the civilization art from the reference sheet (art/reference-sheet.webp):
  - 24 character portraits  -> public/assets/civilizations/<civ>/<piece>.webp (512x512)
  - 4 banners (flag / logo) -> public/assets/civilizations/<civ>/banner.webp
  - 4 architecture scenes   -> public/assets/civilizations/<civ>/scene.webp
  - 4 banner cloths cut out with a transparent background (no rod, no scenery)
                            -> public/assets/civilizations/<civ>/banner-cloth.webp
  - 4 emblems (the banner's own symbol, cropped square)
                            -> public/assets/civilizations/<civ>/emblem.webp
Every civilization gets the identical crop size, framing and processing.
Usage: python3 -I scripts/extract-civ-assets.py [--sr path/to/EDSR_x4.pb]
  (requires Pillow; --sr additionally needs opencv-contrib-python-headless<5 and the
   EDSR x4 model from github.com/Saafke/EDSR_Tensorflow – banners are then 4x
   super-resolved instead of plainly resampled)
"""
import os
import sys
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
CLOTH_SIZE = (480, 816)  # every cloth is normalised to exactly the same canvas (aspect ~0.59)

SIZE, FACE_AT = 140, 0.40
# Square crop of each banner's symbol in banner-cloth coordinates (480x816).
EMBLEM = {'turkish': (70, 60, 430, 420), 'japanese': (40, 80, 440, 480), 'egyptian': (60, 80, 420, 440), 'roman': (60, 60, 420, 420)}


def upscale_banner(img, model):
    """4x banner upscale: EDSR super-resolution when a model is given, Lanczos otherwise."""
    if not model:
        return img.resize((img.width * 4, img.height * 4), Image.LANCZOS)
    import cv2
    import numpy as np
    sr = cv2.dnn_superres.DnnSuperResImpl_create()
    sr.readModel(model)
    sr.setModel('edsr', 4)
    out = sr.upsample(cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR))
    return Image.fromarray(cv2.cvtColor(out, cv2.COLOR_BGR2RGB))   # identical framing for all 24 characters


def main():
    model = sys.argv[sys.argv.index('--sr') + 1] if '--sr' in sys.argv else None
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
        # banner: 142x212 source -> 568x848 (4x); CLOTH polygons are traced at 2x
        # (skipped when hand-made banner art exists – see scripts/build-banners.py)
        hand = os.path.exists(os.path.join(ROOT, 'art', 'banners', f'{civ}.webp'))
        big = upscale_banner(im.crop((58, top + 2, 200, top + 214)), model)
        big = big.filter(ImageFilter.UnsharpMask(radius=1.4, percent=45, threshold=2))
        if not hand: big.resize((284, 424), Image.LANCZOS).save(f'{OUT}/{civ}/banner.webp', 'WEBP', quality=90, method=6)
        poly = [(x * 2, y * 2) for x, y in CLOTH[civ]]
        mask = Image.new('L', big.size, 0)
        ImageDraw.Draw(mask).polygon(poly, fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(2))
        cloth = big.convert('RGBA')
        cloth.putalpha(mask)
        xs = [x for x, _ in poly]
        ys = [y for _, y in poly]
        cloth = cloth.crop((min(xs) - 3, min(ys), max(xs) + 3, max(ys) + 3)).resize(CLOTH_SIZE, Image.LANCZOS)
        if not hand: cloth.save(f'{OUT}/{civ}/banner-cloth.webp', 'WEBP', quality=90, method=6)
        if not hand: cloth.convert('RGB').crop(EMBLEM[civ]).resize((256, 256), Image.LANCZOS).save(f'{OUT}/{civ}/emblem.webp', 'WEBP', quality=90, method=6)
        scene = im.crop((310, top, 1774, top + 176))
        scene.save(f'{OUT}/{civ}/scene.webp', 'WEBP', quality=72, method=6)
    print('civilization assets written to', OUT)


if __name__ == '__main__':
    main()
