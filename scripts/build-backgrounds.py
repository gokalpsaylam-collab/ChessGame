"""
Build hall backgrounds from art/backgrounds/<id>.webp:
  public/assets/backgrounds/<id>.webp       the painting (1672 px wide, re-encoded)
  public/assets/backgrounds/<id>-soft.webp  half size, blurred, desaturated and darkened
                                            (same recipe as the original shared backgrounds)

  python3 -I scripts/build-backgrounds.py [id ...]
"""
import os
import sys

from PIL import Image, ImageEnhance, ImageFilter

SRC, OUT = 'art/backgrounds', 'public/assets/backgrounds'
ids = sys.argv[1:] or sorted(f[:-5] for f in os.listdir(SRC) if f.endswith('.webp'))
for i in ids:
    im = Image.open(f'{SRC}/{i}.webp').convert('RGB')
    if im.width > 1672:
        im = im.resize((1672, round(im.height * 1672 / im.width)), Image.LANCZOS)
    im.save(f'{OUT}/{i}.webp', quality=82, method=6)
    soft = im.resize((im.width // 2, im.height // 2), Image.LANCZOS).filter(ImageFilter.GaussianBlur(6))
    soft = ImageEnhance.Brightness(ImageEnhance.Color(soft).enhance(0.8)).enhance(0.65)
    soft.save(f'{OUT}/{i}-soft.webp', quality=70, method=6)
    print(i, im.size, os.path.getsize(f'{OUT}/{i}.webp') // 1024, 'KB +', os.path.getsize(f'{OUT}/{i}-soft.webp') // 1024, 'KB soft')
