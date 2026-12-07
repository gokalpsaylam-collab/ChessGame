# Builds clean menu scene layers from COPIES of the concept drafts (originals untouched).
import cv2, numpy as np, sys, os
import pathlib
HERE = pathlib.Path(__file__).resolve().parent
IMG = str(HERE) + "/"
OUT = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parents[2] / "public/assets/civilizations")
# per civ: source, crop left, mask rects (x0,y0,x1,y1) in concept coordinates
CIVS={
 'egyptian':('egypt.webp',505,[(1462,74,1635,445),(1092,135,1140,195),(1244,135,1290,195),(1140,775,1645,890)]),
 'japanese':('japan.webp',508,[(1422,74,1650,475),(1192,250,1338,528),(1140,775,1645,890)]),
 'roman':   ('rome.webp',410,[(1605,74,1671,425),(1212,250,1334,520),(1140,775,1645,890)]),
 'turkish': ('turks.webp',510,[(1480,74,1655,425),(1140,775,1645,890)]),
}
for civ,(src,left,rects) in CIVS.items():
    im=cv2.imread(IMG+src)  # read-only copy in memory
    mask=np.zeros(im.shape[:2],np.uint8)
    for x0,y0,x1,y1 in rects: mask[y0:y1,x0:x1]=255
    # inpaint at half size (smoother fill for large holes), then paste back only in masked area
    small=cv2.resize(im,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA)
    sm=cv2.resize(mask,None,fx=.5,fy=.5,interpolation=cv2.INTER_NEAREST)
    fill=cv2.inpaint(small,sm,6,cv2.INPAINT_TELEA)
    fill=cv2.resize(fill,(im.shape[1],im.shape[0]),interpolation=cv2.INTER_CUBIC)
    fill=cv2.GaussianBlur(fill,(9,9),0)
    soft=cv2.GaussianBlur(mask,(15,15),0).astype(np.float32)[...,None]/255
    out=(im*(1-soft)+fill*soft).astype(np.uint8)
    out=out[76:941,left:]
    os.makedirs(f'{OUT}/{civ}',exist_ok=True)
    cv2.imwrite(f'{OUT}/{civ}/menu-scene.webp',out,[cv2.IMWRITE_WEBP_QUALITY,86])
    print(civ,out.shape)
