"""Cuts the laurel ring out of a civilization portrait medallion: the face inside becomes transparent,
so the match banners can show the player's own avatar (or emblem) inside the same gold ring.
Run: python3 -I scripts/build-portrait-ring.py  ->  public/assets/ui/match/portrait-ring.webp"""
from PIL import Image, ImageDraw
SRC = 'public/assets/civilizations/turkish/portrait-woman.webp'
OUT = 'public/assets/ui/match/portrait-ring.webp'
S = 4  # supersampling for a smooth inner edge
im = Image.open(SRC).convert('RGBA')
w, h = im.size
# the face's oval, measured on the source (the ring is not centred in its canvas)
cx, cy, rx, ry = 120.5, 124.5, 93.5, 98.5
inner = rx
mask = Image.new('L', (w * S, h * S), 255)
ImageDraw.Draw(mask).ellipse([(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S], fill=0)
mask = mask.resize((w, h), Image.LANCZOS)
a = im.getchannel('A')
im.putalpha(Image.composite(a, Image.new('L', (w, h), 0), mask))
im.save(OUT, 'WEBP', quality=92, method=6)
print(OUT, im.size, 'centre', cx, cy, 'inner radius', inner)
