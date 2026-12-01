#!/usr/bin/env python3
"""Converts the rendered piece PNGs to transparent WebP (what the game loads) and removes the PNGs."""
import glob, os
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'assets', 'pieces')
for f in glob.glob(os.path.join(root, '**', '*.png'), recursive=True):
    Image.open(f).save(f[:-4] + '.webp', 'WEBP', quality=92, method=6)
    os.remove(f)
print('converted')
