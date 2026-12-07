import sys, json, re, os, struct, glob
sys.path.insert(0,'/home/claude/tools')
import numpy as np
from overlay import I, FB, BPIV, TUBE, wverts, bbc, state, inst as instf
from scene import MESH
from kin import origin

# ---- groups (same as render pipeline) ----
GROUPS={
 'crankdisc':['P07_Crank_disc','P08_Crank_pin_D16'],
 'lever':['Lower Level (outer tube)','Rod pin D16','Rod-end spacer bush','Circlip DIN471-16-2'],
 'slide':['Upper lever with T-grip (inner tube)','Handle Grip'],
 'rod':['Connecting Rod','Spherical plain bearing GE16E'],
 'crank':['P09_Drive_half-axle_D25','P11_Wheel_D200-1','P11_Wheel_D200-2','S08_Hex_bolt_M10x20-1','S08_Hex_bolt_M10x20-2','S09_Large_washer_M10-1','S09_Large_washer_M10-2','P12_Axle_spacer-1','P12_Axle_spacer-2'],
 'rear':['P10_Rear_axle_D25','P11_Wheel_D200-3','P11_Wheel_D200-4','S08_Hex_bolt_M10x20-3','S08_Hex_bolt_M10x20-4','S09_Large_washer_M10-3','S09_Large_washer_M10-4','P12_Axle_spacer-3','P12_Axle_spacer-4'],
 'brake':['Brake lever with padal','Brake Shoe','Hex Bolt M6x20'],
 'brakefix':['Brake bracket','Hex Bolt M10x30','Hex Bolt M8x60','Brake return spring','Washer M8-1@B','Hex Nut M8-1@B'],
 'pillow':['S01_Pillow_block_UCP205'],
 'handlefix':['Pivot_bracket','Pivot_pin','Circlip DIN471-16-1','Hex Bolt M10x70','S05_Hex_nut_M10','S06 Washer M10'],
}
def group_of(i):
    full=i['name']; sub=i['sub']
    if sub=='SeatBox-1': return 'box'
    tag=full+('@B' if sub.startswith('Brake') else '')
    for g,keys in GROUPS.items():
        for k in keys:
            if k.endswith('@B'):
                if tag==k: return g
            elif full==k or full.startswith(k+'-'): return g
    return 'frame'

# ---- materials from each part's material tree ----
mat_by_file={}
for d in glob.glob('/home/claude/x/*.SLDPRT'):
    f=d+'/swXmlContents__MATERIALTREE'
    if not os.path.exists(f): continue
    s=open(f,'rb').read().decode('utf-16','ignore')
    m=re.findall(r'<material name="([^"]+)"',s)
    key=re.sub(r'[^a-z0-9]','',os.path.basename(d).split('_',1)[1].rsplit('.',1)[0].lower())
    mat_by_file[key]=m[0].split('|')[-1] if m else 'unknown'
def material_of(part):
    return mat_by_file.get(re.sub(r'[^a-z0-9]','',part.lower()),'unknown')

# ---- build glTF ----
nodes=[]; meshes=[]; accessors=[]; views=[]; buf=bytearray()
def add_view(data,target=None):
    while len(buf)%4: buf.append(0)
    off=len(buf); buf.extend(data); v={'buffer':0,'byteOffset':off,'byteLength':len(data)}
    if target: v['target']=target
    views.append(v); return len(views)-1
def add_acc(arr,ctype,typ,target,minmax=False):
    vi=add_view(arr.tobytes(),target); a={'bufferView':vi,'componentType':ctype,'count':int(arr.shape[0]),'type':typ}
    if minmax: a['min']=arr.min(0).tolist(); a['max']=arr.max(0).tolist()
    accessors.append(a); return len(accessors)-1
MATS=['Aluminium','AISI 1020','AISI 1045','AISI 4340','Alloy Steel','Stainless','Cast Iron','Rubber','Polyurethane','Plywood','Plain Carbon Steel']
def matclass(m):
    if m.startswith(('6061','6063','5052','1060')): return 'Aluminium'
    if 'AISI 1020' in m: return 'AISI 1020'
    if '1045' in m: return 'AISI 1045'
    if '4340' in m: return 'AISI 4340'
    if 'Alloy Steel' in m: return 'Alloy Steel'
    if 'Stainless' in m: return 'Stainless'
    if 'Cast Iron' in m: return 'Cast Iron'
    if 'Rubber' in m: return 'Rubber'
    if 'Polyurethane' in m: return 'Polyurethane'
    if 'Plywood' in m: return 'Plywood'
    if 'Carbon' in m: return 'Plain Carbon Steel'
    return 'Alloy Steel'
BASE={'Aluminium':([0.80,0.82,0.84],0.85,0.35),'AISI 1020':([0.62,0.60,0.58],0.8,0.45),'AISI 1045':([0.58,0.57,0.56],0.85,0.38),
      'AISI 4340':([0.55,0.55,0.56],0.9,0.3),'Alloy Steel':([0.70,0.69,0.68],0.9,0.3),'Stainless':([0.85,0.85,0.86],0.95,0.2),
      'Cast Iron':([0.16,0.16,0.17],0.6,0.6),'Rubber':([0.035,0.035,0.04],0.0,0.85),'Polyurethane':([0.55,0.56,0.58],0.0,0.7),
      'Plywood':([0.80,0.58,0.32],0.0,0.65),'Plain Carbon Steel':([0.5,0.52,0.53],0.85,0.45)}
def srgb2lin(c): return [((x+0.055)/1.055)**2.4 if x>0.04045 else x/12.92 for x in c]
materials=[{'name':k,'pbrMetallicRoughness':{'baseColorFactor':srgb2lin(BASE[k][0])+[1],'metallicFactor':BASE[k][1],'roughnessFactor':BASE[k][2]}} for k in MATS]
mesh_cache={}
def mesh_for(part,mclass):
    key=(part,mclass)
    if key in mesh_cache: return mesh_cache[key]
    d=np.load(f"{MESH}/{part}.npz")
    V=d['V'].astype(np.float32); N=d['N'].astype(np.float32)
    N/=np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-9)
    T=d['T'].astype(np.uint32 if len(V)>65535 else np.uint16)
    pa=add_acc(V,5126,'VEC3',34962,True); na=add_acc(N,5126,'VEC3',34962)
    ia=add_acc(T.reshape(-1),5125 if T.dtype==np.uint32 else 5123,'SCALAR',34963)
    meshes.append({'name':part,'primitives':[{'attributes':{'POSITION':pa,'NORMAL':na},'indices':ia,'material':MATS.index(mclass)}]})
    mesh_cache[key]=len(meshes)-1; return mesh_cache[key]
info=[]
for i in I:
    g=group_of(i); m=material_of(i['part']); mc=matclass(m)
    mi=mesh_for(i['part'],mc)
    M=i['M']; R=M[:3,:3]; t=M[3,:3]
    col=np.eye(4); col[:3,:3]=R.T; col[:3,3]=t     # column-vector matrix
    key=i['name']+('@Brake' if i['sub'].startswith('Brake') else '')
    nodes.append({'name':key,'mesh':mi,'matrix':col.T.reshape(-1).tolist(),
                  'extras':{'group':g,'material':m,'part':i['part'],'subassembly':i['sub']}})
    info.append((key,g,m))
gltf={'asset':{'version':'2.0','generator':'ME210 CAD display-list export'},'scene':0,
      'scenes':[{'nodes':list(range(len(nodes)))}],'nodes':nodes,'meshes':meshes,'materials':materials,
      'accessors':accessors,'bufferViews':views,'buffers':[{'byteLength':len(buf)}]}
js=json.dumps(gltf,separators=(',',':')).encode()
while len(js)%4: js+=b' '
while len(buf)%4: buf.append(0)
out='/home/claude/web/assets_src/cart_raw.glb'
with open(out,'wb') as f:
    total=12+8+len(js)+8+len(buf)
    f.write(struct.pack('<III',0x46546C67,2,total)); f.write(struct.pack('<II',len(js),0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II',len(buf),0x004E4942)); f.write(buf)
print('nodes',len(nodes),'meshes',len(meshes),'MB',os.path.getsize(out)/1e6)
from collections import Counter
print(Counter(g for _,g,_ in info))
for k,g,m in info:
    if g in('frame',) : print(' frame:',k,m)
