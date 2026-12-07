import sys, struct, zlib, os
MARK=b'\x14\x00\x06\x00\x08\x00'
def unswap(b): return bytes(((x>>4)|((x&15)<<4))&255 for x in b)
def sections(data):
    i=0; out=[]
    while True:
        j=data.find(MARK,i)
        if j<0: break
        try:
            h=data[j+6:j+6+20]
            u0,a,b,c,nl=struct.unpack('<5I',h)
            if nl>512: i=j+1; continue
            name=unswap(data[j+26:j+26+nl]).decode('latin1')
            p=j+26+nl
            d=zlib.decompressobj(-15)
            try:
                raw=d.decompress(data[p:p+max(a,b,c)+64])
            except Exception as e:
                raw=None
            out.append((j,name,a,b,c,raw))
        except Exception as e:
            pass
        i=j+1
    return out
if __name__=='__main__':
    data=open(sys.argv[1],'rb').read()
    for j,name,a,b,c,raw in sections(data):
        print(hex(j),name,a,b,c,None if raw is None else len(raw))
