import sys, cv2, numpy as np
sys.path.insert(0, 'scripts/piece-cutout')
from boxes import BOXES
civ, side, idxs, out = sys.argv[1], sys.argv[2], [int(i) for i in sys.argv[3].split(',')], sys.argv[4]
img = cv2.imread(f'art/piece-sheets/{civ}.webp')
tiles=[]
for i in idxs:
    x0,y0,x1,y1=BOXES[civ][side][i]; pad=12
    X0,Y0,X1,Y1=max(0,x0-pad),max(0,y0-pad),min(1536,x1+pad),min(1024,y1+pad)
    crop=img[Y0:Y1,X0:X1].copy(); mask=np.zeros(crop.shape[:2],np.uint8)
    cv2.grabCut(crop,mask,(x0-X0,y0-Y0,x1-x0,y1-y0),np.zeros((1,65)),np.zeros((1,65)),8,cv2.GC_INIT_WITH_RECT)
    m=((mask==1)|(mask==3))
    bg=np.full_like(crop,(60,160,60)); bg[(np.indices(m.shape).sum(0)//10)%2==1]=(200,60,200)
    tiles.append(np.where(m[...,None],crop,bg))
h=max(t.shape[0] for t in tiles)
cv2.imwrite(out,np.hstack([cv2.copyMakeBorder(t,0,h-t.shape[0],0,4,cv2.BORDER_CONSTANT) for t in tiles]))
