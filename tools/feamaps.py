from PIL import Image
import numpy as np, json
TOPV={('frame',None):60,('deck',None):45,('defl',100):0.6017,('defl',200):1.002,('defl',300):1.402}
def runs(mask):
    out=[];on=False
    for i,v in enumerate(mask):
        if v and not on: s=i;on=True
        if not v and on: out.append((s+i-1)/2);on=False
    return out
def fit(px,vals):
    A=np.vstack([px,np.ones(len(px))]).T; m,c=np.linalg.lstsq(A,np.array(vals),rcond=None)[0]; return float(m),float(c)
res={}
for kg in (100,200,300):
  for k in ('frame','deck','defl'):
    path=f'public/img/fea_{kg}_{k}.webp'
    a=np.array(Image.open(path).convert('RGB')).astype(int); H,W,_=a.shape
    dark=a.sum(2)<250
    rows=[y for y in range(H) if dark[y].sum()>W*0.5]; T,B=min(rows),max(rows)
    cols=sorted(set(x for x in range(W) if dark[:,x].sum()>H*0.5))
    # separate single border columns from filled runs: keep columns whose neighbours are not both dark-dominant
    single=[x for x in cols if not ((x-1) in cols and (x+1) in cols)]
    L=min(single); cbR,cbL,R=sorted(single)[-1],sorted(single)[-2],sorted(single)[-3]
    xt=[x for x in runs(dark[B+3,:]) if L-2<=x<=R+2]
    yt=[y for y in runs(dark[:,L-4]) if T-2<=y<=B+2]
    ct=[]
    for dx in (2,3,4):
        ct=runs(dark[:,cbR+dx])
        if len(ct)>=6: break
    # merge close tick runs
    m=[]
    for y in ct:
        if m and y-m[-1]<12: m[-1]=(m[-1]+y)/2
        else: m.append(y)
    ct=m
    topv=TOPV.get((k,None),TOPV.get((k,kg)))
    vals=list(np.linspace(0,topv,7)); ctv=sorted(ct,reverse=True)[:7]
    assert len(xt)==5 and len(yt)==7 and len(ctv)==7, (kg,k,xt,yt,ct)
    xm,xc=fit(xt,[-400,-200,0,200,400]); zm,zc=fit(yt,[300,200,100,0,-100,-200,-300]); vm,vc=fit(ctv,vals)
    # colour bands from the colourbar centre column
    cx=(cbL+cbR)//2; col=a[:,cx]; sat=(col.max(1)-col.min(1))>20
    ys=[y for y in range(H) if sat[y] and y>min(ctv)-80]
    bands=[]
    for y in ys:
        c=col[y]
        if bands and np.abs(c-bands[-1]['c']).sum()<10 and y-bands[-1]['y1']<=2: bands[-1]['y1']=y; continue
        bands.append(dict(c=c,y0=y,y1=y))
    bands=[b for b in bands if b['y1']-b['y0']>=2]
    B2=[]
    step=vals[1]/3 if k!='frame' else None    # contour plots: three filled levels per labelled tick
    for b in bands:
        v1=vm*(b['y0']-0.5)+vc; v0=vm*(b['y1']+0.5)+vc
        if step: v0=round(v0/step)*step; v1=round(v1/step)*step
        if v1-max(0,v0)>1e-6: B2.append([int(b['c'][0]),int(b['c'][1]),int(b['c'][2]),round(max(0,v0),4),round(v1,4)])
    # per-pixel band index inside the axes
    sub=a[T+2:B-1,L+2:R-1]
    pal=np.array([b[:3] for b in B2])
    d=np.sqrt(((sub[:,:,None,:]-pal[None,None,:,:])**2).sum(3))
    idx=d.argmin(2); ok=d.min(2)<22
    s=sub.max(2)-sub.min(2); ok&=(s>18)|(np.array([b[4] for b in B2])[idx]<vals[1]*0.6)
    ok&=sub.sum(2)>120
    # drop anti-aliased edge pixels: keep a pixel only if most neighbours read (nearly) the same band
    tol=3 if len(B2)>60 else 0
    I=np.where(ok,idx,-99); cnt=np.zeros_like(I)
    for dy in (-1,0,1):
        for dx in (-1,0,1):
            if dy==0 and dx==0: continue
            cnt+=(np.abs(np.roll(np.roll(I,dy,0),dx,1)-I)<=tol)
    ok&=cnt>=6
    out=np.zeros((H,W,4),np.uint8)
    out[T+2:B-1,L+2:R-1,0]=np.where(ok,idx+1,0); out[T+2:B-1,L+2:R-1,3]=np.where(ok,255,0)
    Image.fromarray(out,'RGBA').save(f'public/img/fea_{kg}_{k}_idx.png',optimize=True)
    res[f'{kg}_{k}']=dict(w=W,h=H,ax=[L,R,T,B],x=[xm,xc],z=[zm,zc],bands=[b[3:] for b in B2],cov=float(ok.mean()))
    print(kg,k,'bands',len(B2),'coverage',round(ok.mean(),3),'x',round(xm,3),round(xc,1),'z',round(zm,3),round(zc,1),'top band',B2[0][3:],'bottom',B2[-1][3:])
json.dump(res,open('src/feamaps.json','w'))
