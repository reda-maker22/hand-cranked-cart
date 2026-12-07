import sys; sys.path.insert(0,'/home/claude/tools')
from overlay import *
BENG=float(open('/home/claude/work/brake_engage.txt').read())
def brake_points(beng=BENG):
    st=state(0,brake=beng)
    Lv=wverts('Brake lever with padal-1'); top=Lv[Lv[:,1]>Lv[:,1].max()-0.006]
    pedal=(top.min(0)+top.max(0))/2
    S=wverts('Brake Shoe-1'); A=np.r_[FB.A[:2],2.022]
    Se=move(S,'brake',st)
    zin=(Se[:,2]>A[2]-0.025)&(Se[:,2]<A[2]+0.025)
    r=np.linalg.norm(Se[zin][:,:2]-A[:2],axis=1); k=np.argmin(r); c=Se[zin][k]
    dirc=(c[:2]-A[:2])/np.linalg.norm(c[:2]-A[:2]); contact=np.r_[A[:2]+dirc*0.1, A[2]+0.0]
    return dict(pedal=move(pedal,'brake',st), pedal_rel=pedal, pivot=BPIV.copy(), bracket=bbc('Brake bracket-1'),
                shoe=move(bbc('Brake Shoe-1'),'brake',st), shoe_rel=bbc('Brake Shoe-1'), spring=bbc('Brake return spring-1'),
                contact=contact, wheel=A, lever_mid=move(bbc('Brake lever with padal-1'),'brake',st))
def handle_points(ext=0.0):
    st=state(0,ext=ext)
    n=inst('Upper lever with T-grip (inner tube)-3')['M']; o=inst('Lower Level (outer tube)-1')['M']
    holes=np.array([[0.025,y,0.0125] for y in [0.086,0.111,0.136,0.161,0.186]])@n[:3,:3]+n[3,:3]
    oh=np.array([0.015,0.600,0.0])@o[:3,:3]+o[3,:3]
    otop=np.array([0.015,0.620,0.015])@o[:3,:3]+o[3,:3]
    G=np.array([1.3324,2.0544,1.676])
    return dict(G=move(G,'slide',st),holes=move(holes,'slide',st),outer_hole=oh,outer_top=otop,
                inner_mid=move((np.array([0.0125,0.40,0.0125])@n[:3,:3]+n[3,:3]),'slide',st),
                outer_mid=np.array([0.015,0.35,0.015])@o[:3,:3]+o[3,:3], O=FB.O.copy(), bracket=bbc('Pivot_bracket-1'))
def mech_points():
    st=state(0); P=np.r_[st['P'],1.676]; Q=np.r_[st['Q'],1.676]; O=FB.O.copy(); A=np.r_[FB.A[:2],1.675]
    return dict(O=O,Q=Q,P=P,A=A,rod=(P+Q)/2,lever=(O+Q)/2+np.array([0,0,0.0]),bracket=bbc('Pivot_bracket-1'),
                disc=np.r_[FB.A[0]+0.0,FB.A[1]+0.058,1.705],axle=np.array([FB.A[0],FB.A[1]+0.012,1.52]),
                pillow=bbc('S01_Pillow_block_UCP205-2'),wheel=np.array([FB.A[0],FB.A[1]+0.1,2.022]),
                wheel_near=np.array([FB.A[0]+0.07,FB.A[1]+0.07,1.328]))
if __name__=='__main__':
    for k,v in brake_points().items(): print('brake',k,np.round(v,4))
    for k,v in handle_points().items(): print('handle',k,np.round(v,4))
