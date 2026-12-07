import struct, numpy as np, sys
sys.path.insert(0,'/home/claude/tools')
from swsec import sections
HF=b'\x0c\x00\x00\x00\x64\x00\x00\x00\x02\x00\x00\x00'
HI=b'\x04\x00\x00\x00\x08\x00\x00\x00\x02\x00\x00\x00'
def faces_from_buf(b):
    """yield (vertices Nx3, normals Nx3, strip_lengths) for each tessellated face"""
    out=[]; i=0
    while True:
        j=b.find(HF,i)
        if j<0: break
        n=struct.unpack_from('<I',b,j+12)[0]
        end=j+16+12*n
        if not(0<n<5_000_000 and end+16<=len(b) and b[end:end+12]==HF and struct.unpack_from('<I',b,end+12)[0]==n):
            i=j+1; continue
        V=np.frombuffer(b,'<f4',3*n,j+16).reshape(-1,3).astype(float)
        N=np.frombuffer(b,'<f4',3*n,end+16).reshape(-1,3).astype(float)
        # find strip lengths: search backwards for HI header with sum == n
        strips=None
        k=b.rfind(HI,max(0,j-4096),j)
        while k>=0:
            K=struct.unpack_from('<I',b,k+12)[0]
            if 0<K<100000 and k+16+4*K==j:
                L=list(struct.unpack_from(f'<{K}I',b,k+16))
                if sum(L)==n: strips=L
                break
            k=b.rfind(HI,max(0,j-4096),k)
        out.append((V,N,strips,j))
        i=end+16+12*n
    return out
def tris(V,strips,mode='strip'):
    T=[];s=0
    for L in strips:
        for t in range(L-2):
            a,b_,c=s+t,s+t+1,s+t+2
            if mode=='fan': a,b_,c=s,s+t+1,s+t+2
            elif t%2: a,b_=b_,a
            T.append((a,b_,c))
        s+=L
    return np.array(T,int).reshape(-1,3)
def part_mesh(path, stream='Contents/DisplayLists'):
    data=open(path,'rb').read()
    bufs=[raw for (_,name,a,b,c,raw) in sections(data) if name==stream and raw]
    return bufs
