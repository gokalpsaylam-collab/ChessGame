# Character boxes on the reference sheets (art/piece-sheets/<civ>.webp, 1536×1024).
# Per piece: (x0, y0, x1, y1) – a generous box around the character incl. its plinth,
# and the plinth bottom y (base line). Order: king, queen, bishop, knight, rook, pawn.
ROLES = ['king', 'queen', 'bishop', 'knight', 'rook', 'pawn']
BOXES = {
  'japanese': {
    'white': [(72, 115, 272, 466), (322, 138, 508, 466), (542, 128, 708, 462), (748, 136, 1002, 466), (1042, 138, 1258, 466), (1306, 140, 1462, 466)],
    'black': [(72, 562, 270, 922), (322, 570, 508, 922), (542, 583, 708, 922), (748, 580, 1000, 922), (1042, 588, 1258, 922), (1306, 598, 1462, 922)],
  },
  'roman': {
    'white': [(50, 120, 282, 478), (316, 134, 500, 478), (550, 146, 724, 478), (748, 146, 1006, 478), (1040, 136, 1232, 478), (1292, 144, 1470, 478)],
    'black': [(50, 568, 282, 932), (316, 578, 500, 932), (550, 588, 724, 932), (748, 591, 1012, 932), (1040, 576, 1240, 932), (1292, 586, 1462, 932)],
  },
  'egyptian': {
    'white': [(62, 108, 278, 460), (330, 132, 508, 460), (556, 140, 726, 460), (752, 136, 1004, 460), (1052, 118, 1260, 460), (1302, 152, 1476, 460)],
    'black': [(62, 548, 274, 918), (330, 566, 508, 918), (556, 574, 726, 918), (752, 568, 1018, 918), (1052, 556, 1262, 918), (1302, 588, 1476, 918)],
  },
  'turkish': {
    'white': [(82, 108, 276, 470), (320, 124, 508, 470), (548, 128, 726, 468), (768, 131, 1030, 468), (1062, 124, 1252, 470), (1316, 134, 1442, 470)],
    'black': [(86, 560, 280, 928), (320, 574, 508, 928), (548, 580, 742, 928), (768, 584, 1030, 928), (1060, 578, 1252, 928), (1316, 588, 1446, 928)],
  },
}

# y of the checkered floor's far edge (horizon) per sheet row; above it the background
# is the soft painted scene.
FLOOR = {
  'japanese': {'white': 372, 'black': 828},
  'roman': {'white': 398, 'black': 846},
  'egyptian': {'white': 392, 'black': 836},
  'turkish': {'white': 362, 'black': 812},
}

# y of the plinth tops per sheet row (all plinths of a row stand on one line).
PLINTH = {
  'japanese': {'white': 400, 'black': 852},
  'roman': {'white': 416, 'black': 864},
  'egyptian': {'white': 388, 'black': 838},
  'turkish': {'white': 396, 'black': 848},
}

# per-piece plinth tops where a piece differs from its row
PLINTH_OVERRIDE = {
}
