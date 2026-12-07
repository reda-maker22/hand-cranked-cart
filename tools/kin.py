import numpy as np, sys
sys.path.insert(0,'/home/claude/tools')
from scene import load_flex
def origin(I,name,sub=None):
    for i in I:
        if i['name']==name and (sub is None or i['sub'].startswith(sub)): return i['M'][3,:3].copy()
    raise KeyError(name)
def axis(I,name,local=(0,0,1),sub=None):
    for i in I:
        if i['name']==name and (sub is None or i['sub'].startswith(sub)): return np.array(local)@i['M'][:3,:3]
class FourBar:
    def __init__(s,I):
        s.A=origin(I,'P11_Wheel_D200-1')      # front (driven) axle centre
        s.Ar=origin(I,'P11_Wheel_D200-3')     # rear axle centre
        s.P0=origin(I,'P08_Crank_pin_D16-1')
        s.Q0=origin(I,'Rod pin D16-1')
        s.O=origin(I,'Pivot_pin-1')
        s.r=np.linalg.norm((s.P0-s.A)[:2]); s.L=np.linalg.norm((s.Q0-s.P0)[:2])
        s.a=np.linalg.norm((s.Q0-s.O)[:2]); s.d=np.linalg.norm((s.O-s.A)[:2])
        s.th0=np.arctan2(*(s.P0-s.A)[1::-1]); s.ph0=np.arctan2(*(s.Q0-s.O)[1::-1])
        s.branch=None
    def solve(s,th):
        """crank angle th (abs, rad) -> rocker angle phi (abs), Q, P. Circle-circle intersection."""
        P=s.A[:2]+s.r*np.array([np.cos(th),np.sin(th)])
        O=s.O[:2]; D=np.linalg.norm(O-P); a=s.a; L=s.L
        x=(L*L-a*a+D*D)/(2*D); h2=L*L-x*x
        if h2<0: return None
        h=np.sqrt(h2); e=(O-P)/D; n=np.array([-e[1],e[0]])
        sols=[P+x*e+h*n, P+x*e-h*n]
        if s.branch is None:
            k=int(np.argmin([np.linalg.norm(q-s.Q0[:2]) for q in sols])); s.branch=k
        Q=sols[s.branch]
        ph=np.arctan2(Q[1]-O[1],Q[0]-O[0])
        return ph,P,Q
