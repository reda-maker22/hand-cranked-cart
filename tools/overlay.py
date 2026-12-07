import json, numpy as np, sys
sys.path.insert(0,'/home/claude/tools')
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scene import load_flex, MESH, xf
from kin import FourBar, origin

SW2B=np.array([[1,0,0],[0,0,1],[0,-1,0]],float)
def sw2b(p): return np.asarray(p,float)@SW2B

# ---------------- camera ----------------
class Cam:
    def __init__(s, path):
        d=json.load(open(path)); s.d=d
        s.M=np.array(d['matrix_world']); s.Mi=np.linalg.inv(s.M)
        s.W,s.H=d['W'],d['H']; s.lens=d['lens']; s.sensor=d['sensor']; s.ortho=d.get('ortho')
        if 'shift' in d: s.sx,s.sy=d['shift']
        else: s._solve_shift()
    def _raw(s,pb):
        P=np.c_[np.atleast_2d(pb),np.ones(len(np.atleast_2d(pb)))]@s.Mi.T
        if s.ortho: k=s.W/s.ortho; u=s.W/2+P[:,0]*k; v=s.H/2-P[:,1]*k
        else:
            fx=s.lens/s.sensor*s.W; u=s.W/2+fx*P[:,0]/(-P[:,2]); v=s.H/2-fx*P[:,1]/(-P[:,2])
        return u,v
    def _solve_shift(s):
        du=[];dv=[]
        for p,uv in s.d['check']:
            u,v=s._raw(np.array(p)); du.append(uv[0]-u[0]); dv.append(uv[1]-v[0])
        s.sx=-np.mean(du)/s.W; s.sy=np.mean(dv)/s.W
    def proj_b(s,pb):
        u,v=s._raw(pb); return np.c_[u-s.sx*s.W, v+s.sy*s.W]
    def proj(s,psw): return s.proj_b(sw2b(np.atleast_2d(psw)))
    def check(s):
        return [ (np.round(s.proj_b(np.array(p))[0],2).tolist(), uv) for p,uv in s.d['check']]

# ---------------- kinematic model (numpy, SW coords) ----------------
I=load_flex(); FB=FourBar(I)
def inst(n): return [i for i in I if i['name']==n][0]
def wverts(n): i=inst(n); return xf(np.load(f"{MESH}/{i['part']}.npz")['V'],i['M'])
def bbc(n): V=wverts(n); return (V.min(0)+V.max(0))/2
BPIV=origin(I,'Hex Bolt M10x30-1')
TUBE=np.array([0,1,0])@inst('Lower Level (outer tube)-1')['M'][:3,:3]
def rotz(p,c,a):
    p=np.array(p,float); d=p[...,:2]-c[:2]; ca,sa=np.cos(a),np.sin(a)
    q=p.copy(); q[...,0]=c[0]+ca*d[...,0]-sa*d[...,1]; q[...,1]=c[1]+sa*d[...,0]+ca*d[...,1]; return q
def state(theta=0.0, brake=0.0, ext=0.0):
    FB.branch=None; FB.solve(FB.th0)          # lock branch at modelled pose
    ph,P,Q=FB.solve(FB.th0+theta)
    return dict(theta=theta,brake=brake,ext=ext,dph=ph-FB.ph0,P=P,Q=Q,psi=np.arctan2(Q[1]-P[1],Q[0]-P[0]),
                psi0=np.arctan2(*(FB.Q0-FB.P0)[1::-1]))
def move(p, group, st):
    p=np.array(p,float)
    if group=='crank': return rotz(p,FB.A,st['theta'])
    if group=='rear':  return rotz(p,FB.Ar,st['theta'])
    if group=='lever': return rotz(p,FB.O,st['dph'])
    if group=='slide': return rotz(p+TUBE*st['ext'],FB.O,st['dph'])
    if group=='rod':
        q=rotz(p,FB.P0,st['psi']-st['psi0']); q[...,0]+=st['P'][0]-FB.P0[0]; q[...,1]+=st['P'][1]-FB.P0[1]; return q
    if group=='brake': return rotz(p,BPIV,st['brake'])
    return p

# ---------------- drawing ----------------
FONT_DIR='/usr/share/fonts/opentype/inter/'
def font(sz,w='SemiBold'): return ImageFont.truetype(FONT_DIR+f'Inter-{w}.otf',int(sz))
def hx(h,a=255): h=h.lstrip('#'); return (int(h[0:2],16),int(h[2:4],16),int(h[4:6],16),a)

class Canvas:
    def __init__(s,W,H,ss=2):
        s.W,s.H,s.ss=W,H,ss; s.im=Image.new('RGBA',(W*ss,H*ss),(0,0,0,0)); s.dr=ImageDraw.Draw(s.im)
    def S(s,p): return (float(p[0])*s.ss,float(p[1])*s.ss)
    def polyline(s,pts,col,w,alpha=255,dash=None):
        P=[s.S(p) for p in pts]; c=hx(col,alpha); W=int(w*s.ss)
        if dash:
            # dashed by arc length
            seg=[];acc=0;on=True;L=dash[0]*s.ss;G=dash[1]*s.ss
            for a,b in zip(P[:-1],P[1:]):
                a=np.array(a);b=np.array(b);d=np.linalg.norm(b-a);t=0
                while t<d:
                    lim=(L if on else G)-acc; step=min(lim,d-t)
                    q0=a+(b-a)*t/d; q1=a+(b-a)*(t+step)/d
                    if on: s.dr.line([tuple(q0),tuple(q1)],fill=c,width=W)
                    t+=step; acc+=step
                    if acc>=(L if on else G)-1e-6: acc=0; on=not on
            return
        s.dr.line(P,fill=c,width=W,joint='curve')
        r=W/2
        for p in (P[0],P[-1]): s.dr.ellipse([p[0]-r,p[1]-r,p[0]+r,p[1]+r],fill=c)
    def head(s,tip,direction,col,size,alpha=255):
        d=np.array(direction,float); d/=np.linalg.norm(d)+1e-9; n=np.array([-d[1],d[0]])
        t=np.array(s.S(tip)); L=size*s.ss
        pts=[tuple(t),tuple(t-d*L+n*L*0.55),tuple(t-d*L*0.72),tuple(t-d*L-n*L*0.55)]
        s.dr.polygon(pts,fill=hx(col,alpha))
    def arrow(s,pts,col,w,head=None,both=False,alpha=255):
        pts=[np.array(p,float) for p in pts]
        hs=head or w*3.2
        # trim line so it doesn't poke through head
        def trim(a,b,L):
            d=b-a; n=np.linalg.norm(d); return b-d/n*L if n>L else a
        P=list(pts)
        P[-1]=trim(P[-2],P[-1],hs*0.7)
        if both: P[0]=trim(P[1],P[0],hs*0.7)
        s.polyline(P,col,w,alpha)
        s.head(pts[-1],pts[-1]-pts[-2],col,hs,alpha)
        if both: s.head(pts[0],pts[0]-pts[1],col,hs,alpha)
    def dot(s,p,col,r,alpha=255,ring=None):
        x,y=s.S(p); R=r*s.ss
        if ring: s.dr.ellipse([x-R-ring*s.ss,y-R-ring*s.ss,x+R+ring*s.ss,y+R+ring*s.ss],fill=(255,255,255,235))
        s.dr.ellipse([x-R,y-R,x+R,y+R],fill=hx(col,alpha))
    def text(s,p,txt,f,col,anchor='la'):
        x,y=s.S(p); F=ImageFont.truetype(f.path,int(f.size*s.ss))
        s.dr.text((x,y),txt,font=F,fill=hx(col),anchor=anchor)
    def textsize(s,txt,f):
        b=f.getbbox(txt); return b[2]-b[0], b[3]-b[1]
    def label(s,anchor,pos,title,sub=None,col='#1D2530',accent=None,align='l',scale=1.0,dot=True,lead_col='#3A4452'):
        """leader from anchor to box at pos (pos = left/right-middle of box depending on align)"""
        ft=font(46*scale,'SemiBold'); fs=font(34*scale,'Regular')
        tw,th=s.textsize(title,ft); sw,sh=(s.textsize(sub,fs) if sub else (0,0))
        pad=20*scale; gap=10*scale if sub else 0
        bw=max(tw,sw)+2*pad+(14*scale if accent else 0); bh=th+sh+gap+2*pad+6*scale
        x,y=pos
        if align=='l': x0=x
        elif align=='r': x0=x-bw
        else: x0=x-bw/2
        y0=y-bh/2
        # leader: from anchor to nearest box edge point
        ex = x0 if anchor[0]<x0 else (x0+bw if anchor[0]>x0+bw else anchor[0])
        ey = y if (anchor[0]<x0 or anchor[0]>x0+bw) else (y0 if anchor[1]<y0 else y0+bh)
        s.polyline([anchor,(ex,ey)],lead_col,3.2*scale)
        if dot: s.dot(anchor,lead_col,8*scale,ring=3*scale)
        X0,Y0=s.S((x0,y0)); X1,Y1=s.S((x0+bw,y0+bh))
        s.dr.rounded_rectangle([X0,Y0,X1,Y1],radius=14*scale*s.ss,fill=(255,255,255,238),outline=hx('#CDD3DA'),width=int(2*s.ss))
        tx=x0+pad
        if accent:
            s.dr.rounded_rectangle([X0+pad*s.ss*0.6,Y0+pad*s.ss,X0+(pad*0.6+7*scale)*s.ss,Y1-pad*s.ss],radius=3*s.ss,fill=hx(accent))
            tx+=14*scale
        s.text((tx,y0+pad),title,ft,col)
        if sub: s.text((tx,y0+pad+th+gap+4*scale),sub,fs,'#55606E')
        return (x0,y0,bw,bh)
    def pill(s,p,txt,col='#1D2530',size=34,anchor='mm',bg=(255,255,255,235)):
        f=font(size,'SemiBold'); tw,th=s.textsize(txt,f); padx,pady=16,10
        x,y=p
        if anchor=='mm': x0,y0=x-tw/2-padx,y-th/2-pady
        elif anchor=='lm': x0,y0=x,y-th/2-pady
        else: x0,y0=x-tw-2*padx,y-th/2-pady
        X0,Y0=s.S((x0,y0)); X1,Y1=s.S((x0+tw+2*padx,y0+th+2*pady+6))
        s.dr.rounded_rectangle([X0,Y0,X1,Y1],radius=(Y1-Y0)/2,fill=bg,outline=hx('#CDD3DA'),width=int(1.5*s.ss))
        s.text((x0+padx,y0+pady),txt,f,col)
    def badge(s,p,n,col,r=34,txtcol='#FFFFFF'):
        x,y=s.S(p); R=r*s.ss
        s.dr.ellipse([x-R-5*s.ss,y-R-5*s.ss,x+R+5*s.ss,y+R+5*s.ss],fill=(255,255,255,245))
        s.dr.ellipse([x-R,y-R,x+R,y+R],fill=hx(col))
        F=ImageFont.truetype(FONT_DIR+'Inter-Bold.otf',int(r*1.15*s.ss))
        s.dr.text((x,y+1*s.ss),str(n),font=F,fill=hx(txtcol),anchor='mm')
    def arc2d(s,pts,col,w,both=False,alpha=255,head=None):
        s.arrow(pts,col,w,head=head,both=both,alpha=alpha)
    def result(s): return s.im.resize((s.W,s.H),Image.LANCZOS)

def circle3d(center_sw, radius, a0, a1, n=64, axis='z'):
    a=np.linspace(a0,a1,n)
    c=np.array(center_sw,float)
    return np.c_[c[0]+radius*np.cos(a), c[1]+radius*np.sin(a), np.full(n,c[2])]

def composite(base_png, layer_png=None, layer_alpha=0.25, layer_under=False):
    B=Image.open(base_png).convert('RGBA')
    if layer_png:
        L=Image.open(layer_png).convert('RGBA')
        a=L.split()[3].point(lambda x:int(x*layer_alpha)); L.putalpha(a)
        if layer_under:
            out=Image.new('RGBA',B.size,(0,0,0,0)); out.alpha_composite(L); out.alpha_composite(B); return out
        B.alpha_composite(L)
    return B
