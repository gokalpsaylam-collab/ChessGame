"""Builds the brand icons from the approved game icon public/assets/brand/piyon.png (kept as-is).

  piyon-168.png   the main-menu mark (56 css px at up to 3x density; full square, nothing cropped)
  favicon-32.png  the browser tab icon

Run: python3 -I scripts/build-brand-icons.py
"""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent / 'public' / 'assets' / 'brand'
src = Image.open(root / 'piyon.png').convert('RGB')
assert src.width == src.height, 'the game icon must be square'
for name, size in (('piyon-168.png', 168), ('favicon-32.png', 32)):
    src.resize((size, size), Image.LANCZOS).save(root / name, optimize=True)
    print(name, size)
