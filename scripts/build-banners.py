#!/usr/bin/env python3
"""
Builds the civilization banners from the hand-made banner art in art/banners/<civ>.webp
(transparent PNG/WebP, rod included):
  public/assets/civilizations/<civ>/banner-cloth.webp  600x960, identical canvas for all
  public/assets/civilizations/<civ>/banner.webp        small copy (cards, plates)
  public/assets/civilizations/<civ>/emblem.webp        256x256 crop of the banner's symbol
Usage: python3 -I scripts/build-banners.py   (requires Pillow)
"""
import os
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'art', 'banners')
OUT = os.path.join(ROOT, 'public', 'assets', 'civilizations')
CANVAS = (600, 960)
# Square crop of each symbol, in source-image pixels (1024x1536 sources).
EMBLEM = {
    'egyptian': (302, 250, 752, 700),
    'roman': (272, 280, 762, 770),
    'turkish': (280, 265, 750, 735),
    'japanese': (292, 295, 732, 735),
}


def main():
    for civ, box in EMBLEM.items():
        src = os.path.join(SRC, f'{civ}.webp')
        if not os.path.exists(src):
            continue
        im = Image.open(src).convert('RGBA')
        # tight bounds of the visible banner (ignore faint alpha noise)
        alpha = im.getchannel('A').point(lambda a: 255 if a > 24 else 0)
        tight = im.crop(alpha.getbbox())
        scale = min(CANVAS[0] / tight.width, CANVAS[1] / tight.height)
        fitted = tight.resize((round(tight.width * scale), round(tight.height * scale)), Image.LANCZOS)
        canvas = Image.new('RGBA', CANVAS, (0, 0, 0, 0))
        canvas.alpha_composite(fitted, ((CANVAS[0] - fitted.width) // 2, 0))
        os.makedirs(f'{OUT}/{civ}', exist_ok=True)
        canvas.save(f'{OUT}/{civ}/banner-cloth.webp', 'WEBP', quality=90, method=6)
        canvas.resize((300, 480), Image.LANCZOS).save(f'{OUT}/{civ}/banner.webp', 'WEBP', quality=88, method=6)
        im.crop(box).convert('RGB').resize((256, 256), Image.LANCZOS).save(f'{OUT}/{civ}/emblem.webp', 'WEBP', quality=90, method=6)
        print(civ, 'ok')


if __name__ == '__main__':
    main()
