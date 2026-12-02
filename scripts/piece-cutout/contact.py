"""Contact sheet: every cut piece of a civilization on light and dark board squares."""
import sys, cv2, numpy as np
sys.path.insert(0, 'scripts/piece-cutout')
from boxes import ROLES
civ, out = sys.argv[1], sys.argv[2]
SQ = int(sys.argv[3]) if len(sys.argv) > 3 else 192
LT, DK = np.array([214, 233, 240], np.float32), np.array([76, 62, 54], np.float32)  # BGR ivory / anthracite
rows = []
for side in ('white', 'black'):
    for shift in (0, 1):
        cells = []
        for i, role in enumerate(ROLES):
            p = cv2.imread(f'public/assets/pieces/{civ}/{side}/{role}.webp', cv2.IMREAD_UNCHANGED)
            p = cv2.resize(p, (SQ, SQ), interpolation=cv2.INTER_AREA).astype(np.float32)
            bg = LT if (i + shift) % 2 == 0 else DK
            a = p[..., 3:4] / 255
            cells.append((p[..., :3] * a + bg * (1 - a)).astype(np.uint8))
        rows.append(np.hstack(cells))
cv2.imwrite(out, np.vstack(rows))
