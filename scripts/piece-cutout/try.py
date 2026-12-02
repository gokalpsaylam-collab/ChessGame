import sys, cv2, numpy as np
sys.path.insert(0, 'scripts/piece-cutout')
from boxes import BOXES, ROLES
civ, side, out = sys.argv[1], sys.argv[2], sys.argv[3]
img = cv2.imread(f'art/piece-sheets/{civ}.webp')
tiles=[]
for (x0,y0,x1,y1) in BOXES[civ][side]:
    pad=12
    X0,Y0,X1,Y1=max(0,x0-pad),max(0,y0-pad),min(1536,x1+pad),min(1024,y1+pad)
    crop=img[Y0:Y1,X0:X1].copy()
    mask=np.zeros(crop.shape[:2],np.uint8)
    rect=(x0-X0,y0-Y0,x1-x0,y1-y0)
    bgd=np.zeros((1,65)); fgd=np.zeros((1,65))
    cv2.grabCut(crop,mask,rect,bgd,fgd,8,cv2.GC_INIT_WITH_RECT)
    m=np.where((mask==1)|(mask==3),255,0).astype(np.uint8)
    chk=np.indices(crop.shape[:2]).sum(0)//12%2
    bg=np.where(chk[...,None]==1, np.array([255,0,255]), np.array([0,200,0])).astype(np.uint8)
    comp=np.where(m[...,None]>0, crop, bg)
    tiles.append(np.hstack([crop, comp]))
h=max(t.shape[0] for t in tiles)
row=np.hstack([cv2.copyMakeBorder(t,0,h-t.shape[0],0,4,cv2.BORDER_CONSTANT,value=(40,40,40)) for t in tiles])
cv2.imwrite(out,row)
