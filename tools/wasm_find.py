import re,sys
import sys
PATH=sys.argv[1] if len(sys.argv)>1 else 'client.wasm'
d=open(PATH,'rb').read()
def leb(p):
    r=0;s=0
    while True:
        b=d[p];p+=1;r|=(b&127)<<s;s+=7
        if b<128:break
    return r,p
def sleb(p):
    r=0;s=0
    while True:
        b=d[p];p+=1;r|=(b&127)<<s;s+=7
        if b<128:
            if b&64:r-=1<<s
            break
    return r,p
def sleb_enc(v):
    o=bytearray()
    while True:
        b=v&127;v>>=7
        if (v==0 and not b&64) or (v==-1 and b&64): o.append(b);break
        o.append(b|128)
    return bytes(o)
def sections():
    p=8;out={}
    while p<len(d):
        i=d[p];p+=1;n,p=leb(p);out[i]=(p,n);p+=n
    return out
SEC=sections()
NIMP=0
def count_func_imports():
    p,n=SEC[2];c,q=leb(p);k=0
    for _ in range(c):
        l,q=leb(q);q+=l;l,q=leb(q);q+=l;t=d[q];q+=1
        if t==0:_,q=leb(q);k+=1
        elif t==1:
            q+=1;f=d[q];q+=1;_,q=leb(q)
            if f&1:_,q=leb(q)
        elif t==2:
            f=d[q];q+=1;_,q=leb(q)
            if f&1:_,q=leb(q)
        elif t==3:q+=2
    return k
NIMP=count_func_imports()
p=SEC[11][0];c,p=leb(p);segs=[]
for i in range(c):
    f,p=leb(p)
    assert f==0,f
    assert d[p]==0x41;a,p=sleb(p+1);assert d[p]==0x0b;p+=1
    n,p=leb(p);segs.append((a,p,n));p+=n
def addr(fo):
    for a,o,n in segs:
        if o<=fo<o+n:return a+fo-o
p=SEC[10][0];c,p=leb(p);funcs=[]
for i in range(c):
    n,p=leb(p);funcs.append((p,n));p+=n
names={0:'unreachable',1:'nop',0x0f:'return',0x1a:'drop',0x1b:'select',0x45:'i32.eqz',0x46:'i32.eq',0x47:'i32.ne',0x48:'i32.lt_s',0x49:'i32.lt_u',0x4a:'i32.gt_s',0x4b:'i32.gt_u',0x4c:'i32.le_s',0x4d:'i32.le_u',0x4e:'i32.ge_s',0x4f:'i32.ge_u',0x6a:'i32.add',0x6b:'i32.sub',0x6c:'i32.mul',0x6d:'i32.div_s',0x6e:'i32.div_u',0x6f:'i32.rem_s',0x70:'i32.rem_u',0x71:'i32.and',0x72:'i32.or',0x73:'i32.xor',0x74:'i32.shl',0x75:'i32.shr_s',0x76:'i32.shr_u',0x77:'i32.rotl',0x78:'i32.rotr',0xa7:'i32.wrap_i64',0xac:'i64.extend_i32_s',0xad:'i64.extend_i32_u',0x50:'i64.eqz',0x51:'i64.eq',0x52:'i64.ne',0x7c:'i64.add',0x83:'i64.and',0x84:'i64.or',0x86:'i64.shl',0x88:'i64.shr_u'}
mem={0x28:'i32.load',0x29:'i64.load',0x2a:'f32.load',0x2b:'f64.load',0x2c:'i32.load8_s',0x2d:'i32.load8_u',0x2e:'i32.load16_s',0x2f:'i32.load16_u',0x36:'i32.store',0x37:'i64.store',0x38:'f32.store',0x39:'f64.store',0x3a:'i32.store8',0x3b:'i32.store16'}
def dis(i,maxlines=400):
    s,n=funcs[i-NIMP];p=s;end=s+n
    out=[]
    nl,p=leb(p)
    loc=[]
    for _ in range(nl):
        c,p=leb(p);loc.append((c,d[p]));p+=1
    out.append(f'func {i} locals {loc}')
    depth=1
    while p<end and len(out)<maxlines:
        o=d[p];p+=1;ind='  '*depth
        if o in(2,3,4):
            bt=d[p]
            if bt in(0x40,0x7f,0x7d,0x7c):p+=1
            else: _,p=sleb(p)
            out.append(f'{ind}{["","","block","loop","if"][o]}');depth+=1
        elif o==5:out.append('  '*(depth-1)+'else')
        elif o==0x0b:
            depth-=1;out.append('  '*depth+'end')
        elif o in(0xc,0xd):v,p=leb(p);out.append(f'{ind}{"br" if o==0xc else "br_if"} {v}')
        elif o==0xe:
            c,p=leb(p);t=[]
            for _ in range(c+1):v,p=leb(p);t.append(v)
            out.append(f'{ind}br_table {t}')
        elif o==0x10:v,p=leb(p);out.append(f'{ind}call {v}')
        elif o==0x11:v,p=leb(p);_,p=leb(p);out.append(f'{ind}call_indirect type{v}')
        elif o in(0x20,0x21,0x22,0x23,0x24):v,p=leb(p);out.append(f'{ind}{["local.get","local.set","local.tee","global.get","global.set"][o-0x20]} {v}')
        elif o in mem:
            a,p=leb(p);off,p=leb(p);out.append(f'{ind}{mem[o]} +{off}')
        elif o in(0x3f,0x40):p+=1;out.append(f'{ind}memory.{"size" if o==0x3f else "grow"}')
        elif o==0x41:v,p=sleb(p);out.append(f'{ind}i32.const {v}')
        elif o==0x42:v,p=sleb(p);out.append(f'{ind}i64.const {v}')
        elif o==0x43:out.append(f'{ind}f32.const');p+=4
        elif o==0x44:out.append(f'{ind}f64.const');p+=8
        elif o==0xfc:
            v,p=leb(p)
            if v==10:p+=2
            elif v==11:p+=1
            out.append(f'{ind}fc.{v}')
        elif o in names:out.append(f'{ind}{names[o]}')
        else:out.append(f'{ind}op_{o:02x}')
    return out
if __name__=='__main__':
    cmd=sys.argv[2] if len(sys.argv)>2 else 'help'
    if cmd=='str':
        for m in re.finditer(re.escape(sys.argv[3].encode()),d):
            a=addr(m.start());pat=b'\x41'+sleb_enc(a)
            print('data addr',a,'refs:',[i+NIMP for i,(s,n) in enumerate(funcs) if pat in d[s:s+n]])
    elif cmd=='addr':
        pat=b'\x41'+sleb_enc(int(sys.argv[3]))
        print([i+NIMP for i,(s,n) in enumerate(funcs) if pat in d[s:s+n]])
    elif cmd=='dis':
        ml=int(sys.argv[3]) if len(sys.argv)>4 else 100000
        print('\n'.join(dis(int(sys.argv[2+1]),ml)))
    elif cmd=='strings':
        for m in re.finditer(rb'[\x20-\x7e]{3,}',d[SEC[11][0]:]):
            s=m.group()
            if sys.argv[3].encode() in s: print(addr(SEC[11][0]+m.start()), s.decode())
    else: print('usage: wasm_find.py <wasm> str|addr|dis|strings <arg>')