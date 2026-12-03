#!/usr/bin/env python3
"""
Match-screen symbol of each civilization, cut from its own banner
(public/assets/civilizations/<civ>/banner-cloth.webp) in its own colours:

  symbol.webp   the banner's symbol alone (ivory wolf, gold ankh, sun and waves, silver eagle) on transparency

The same files go to the Unity project (Resources/Art/Civ/<civ>/*.png).
Run: python3 scripts/build-match-art.py
"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, 'public/assets/civilizations')
UNITY = os.path.join(ROOT, 'unity/ChessCivilizations/Assets/Resources/Art/Civ')
CIVS=['turkish','japanese','egyptian','roman']
GOLD=[(0,(34,22,12)),(0.3,(98,70,36)),(0.55,(168,132,80)),(0.75,(214,182,124)),(0.9,(238,218,170)),(1,(252,240,214))]
PLUM=np.array([52,33,32],float)   # the match banners' cloth
def ramp(l, stops):
    out=np.zeros(l.shape+(3,))
    for (a,ca),(b,cb) in zip(stops,stops[1:]):
        m=(l>=a)&(l<=b); t=((l-a)/(b-a))[...,None]
        out[m]=(np.array(ca)*(1-t)+np.array(cb)*t)[m]
    return out
def recolor(path, cloth_boxes, d0, d1, gold_gain=1.0):
    im=np.asarray(Image.open(path).convert('RGBA')).astype(float)
    rgb, a = im[...,:3], im[...,3]
    samples=np.concatenate([rgb[y0:y1,x0:x1].reshape(-1,3) for x0,y0,x1,y1 in cloth_boxes])
    cloth=np.median(samples,0)
    dist=np.sqrt(((rgb-cloth)**2).sum(-1))
    mask=1-np.clip((dist-d0)/(d1-d0),0,1)          # 1 = cloth
    lum=(0.3*rgb[...,0]+0.59*rgb[...,1]+0.11*rgb[...,2])/255
    clum=(0.3*cloth[0]+0.59*cloth[1]+0.11*cloth[2])/255
    plum=PLUM*np.clip((lum/max(clum,1e-3))**0.7,0.45,1.6)[...,None]
    g=ramp(np.clip(lum*gold_gain,0,1),GOLD)
    out=mask[...,None]*plum+(1-mask[...,None])*g
    return np.dstack([out,a]).clip(0,255).astype(np.uint8), mask

def sstep(x,a,b): return np.clip((x-a)/(b-a),0,1)
def recolor_japan(path):
    im=np.asarray(Image.open(path).convert('RGBA')).astype(float)
    rgb,a=im[...,:3],im[...,3]; r,g,b=rgb[...,0],rgb[...,1],rgb[...,2]
    lum=(0.3*r+0.59*g+0.11*b)/255
    rb=r-b; rg=r-g
    # cream cloth: warm, low chroma, light (the white foam is colder, the gold frame far more saturated)
    mask=sstep(rb,12,24)*(1-sstep(rb,85,110))*(1-sstep(rg,45,70))*sstep(lum,0.25,0.4)
    clum=0.8
    plum=PLUM*np.clip((lum/clum)**0.9,0.45,1.5)[...,None]
    val=np.max(rgb,-1)/255
    gl=np.where((rg>90)&(g<110), 0.62+0.3*val, np.where(sstep(rb,90,120)>0.5, lum**1.45, lum*1.1))   # the red sun: a solid mid-gold disc
    gcol=ramp(np.clip(gl,0,1),GOLD)
    out=mask[...,None]*plum+(1-mask[...,None])*gcol
    return np.dstack([out,a]).clip(0,255).astype(np.uint8), mask

BOXES={'turkish':[(125,110,150,250),(455,110,480,200)],'japanese':[(125,100,170,130),(430,100,475,300)],'egyptian':[(125,110,160,300),(445,110,480,300)],'roman':[(125,450,170,520),(440,560,480,600)]}
TH={'turkish':(40,90),'japanese':(30,70),'egyptian':(40,90),'roman':(35,80)}
def banner(civ, path):
    return recolor_japan(path) if civ=='japanese' else recolor(path,BOXES[civ],*TH[civ],gold_gain=0.86 if civ=='turkish' else 1.0)
def symbol(civ, path):
    """The civilization's symbol alone, in its own colours, on transparency (cut from its banner)."""
    _,mask=banner(civ,path)
    src=np.asarray(Image.open(path).convert('RGBA')).copy()
    h,w=mask.shape
    yy,xx=np.mgrid[0:h,0:w]
    # inside the cloth: between the side poles, above the V band
    vline=545+(690-545)*(1-np.abs(xx-300)/180)
    inside=sstep(xx,128,140)*(1-sstep(xx,460,472))*sstep(yy,118,130)*(1-sstep(yy,vline-30,vline-6))
    al=sstep(1-mask,0.5,0.9)*inside
    al=al*src[...,3]/255
    al=np.where(al<0.35,0,al)                          # drop faint fringe and pole remains
    src[...,3]=(al*255).astype(np.uint8)
    img=Image.fromarray(src)
    bb=img.getchannel('A').point(lambda v:255 if v>110 else 0).getbbox()
    img=img.crop(bb)
    if civ=='japanese':                                 # flat foot under the waves (the banner's V cuts them)
        img=img.crop((0,0,img.width,int(img.height*0.8)))
    return img

if __name__ == '__main__':
    for civ in CIVS:
        src = os.path.join(WEB, civ, 'banner-cloth.webp')
        s = symbol(civ, src)
        s.thumbnail((360, 480), Image.LANCZOS)
        s.save(os.path.join(WEB, civ, 'symbol.webp'), quality=92, method=6)
        os.makedirs(os.path.join(UNITY, civ), exist_ok=True)
        s.save(os.path.join(UNITY, civ, 'symbol.png'))
        print(civ, s.size)
