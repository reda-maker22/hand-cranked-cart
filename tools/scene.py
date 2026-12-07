import xml.etree.ElementTree as ET, numpy as np, os
ns='{http://www.solidworks.com/sw2003/schema}'
TREE='/home/claude/x/Assembly.SLDASM/swXmlContents__COMPINSTANCETREE'
MESH='/home/claude/work/meshes'
def M4(s):
    v=[float(x) for x in s.split()]; return np.array(v).reshape(4,4)
def load():
    t=ET.parse(TREE).getroot()
    files={f.get('id'):f.get('swPath').split('\\')[-1] for f in t.iter(ns+'swFile')}
    models={m.get('id'):m for m in t.iter(ns+'swModel')}
    top=[m for m in t.iter(ns+'swModel') if m.get('swName')=='Assem2'][0]
    inst=[]
    def walk(m,parentM,path):
        for r in m.findall(ns+'swReference'):
            if r.get('swSuppressed')=='YES' or r.get('swHidden')=='YES': continue
            M=M4(r.get('swTransform'))@parentM
            sub=models[r.get('swModelRef')]
            nm=f"{r.get('swName')}-{r.get('swReferenceNumber')}"
            if sub.find(ns+'swReference') is not None:
                walk(sub,M,path+[nm])
            else:
                fn=os.path.splitext(files[sub.get('swFileRef')])[0]
                inst.append(dict(name=nm,part=fn,sub=path[-1] if path else 'top',M=M))
    walk(top,np.eye(4),[])
    return inst
def xf(V,M): return V@M[:3,:3]+M[3,:3]

import json
GOOD_GAP=(120,200)
def load_flex():
    """component transforms with flexible-state overrides from the top-level CMgr stream"""
    cm=json.load(open('/home/claude/work/cmgr_xf.json'))
    ov={}
    for k,v in cm.items():
        if GOOD_GAP[0]<=v['moff']-v['off']<=GOOD_GAP[1]:
            M=np.eye(4); M[:3,:3]=np.array(v['R']); M[3,:3]=v['t']; ov[k]=M
    t=ET.parse(TREE).getroot()
    files={f.get('id'):f.get('swPath').split('\\')[-1] for f in t.iter(ns+'swFile')}
    models={m.get('id'):m for m in t.iter(ns+'swModel')}
    top=[m for m in t.iter(ns+'swModel') if m.get('swName')=='Assem2'][0]
    inst=[]
    def walk(m,parentM,path):
        for r in m.findall(ns+'swReference'):
            if r.get('swSuppressed')=='YES' or r.get('swHidden')=='YES': continue
            nm=f"{r.get('swName')}-{r.get('swReferenceNumber')}"
            Ml=M4(r.get('swTransform'))
            used='tree'
            if path and nm in ov and path[-1]!='SeatBox-1': Ml=ov[nm]; used='cmgr'
            M=Ml@parentM
            sub=models[r.get('swModelRef')]
            if sub.find(ns+'swReference') is not None: walk(sub,M,path+[nm])
            else:
                fn=os.path.splitext(files[sub.get('swFileRef')])[0]
                inst.append(dict(name=nm,part=fn,sub=path[-1] if path else 'top',M=M,src=used))
    walk(top,np.eye(4),[])
    return inst
