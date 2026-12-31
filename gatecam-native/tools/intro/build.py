# Frames filmed by capture.cjs -> phone-framed animated WebPs: python3 build.py <frames folder> <gatecam/intro> [scene ...]
import sys,glob,os,subprocess
from PIL import Image,ImageDraw
src,dst=sys.argv[1:3]; scenes=sys.argv[3:] or['setup','mark','time','review','share']; os.makedirs(dst,exist_ok=True)
FPS=11; SW,SH,BZ=880,495,17; Q=58
def phone(w,h):                                          # an all-dark phone: rounded body, thin light edge
    k=3; W,H=w+2*BZ,h+2*BZ; im=Image.new('RGBA',(W*k,H*k),(0,0,0,0)); d=ImageDraw.Draw(im)
    d.rounded_rectangle((0,0,W*k-1,H*k-1),54*k,fill=(96,88,112,255)); d.rounded_rectangle((3*k,3*k,(W-3)*k-1,(H-3)*k-1),51*k,fill=(10,8,14,255)); m=Image.new('L',(w*k,h*k),0); ImageDraw.Draw(m).rounded_rectangle((0,0,w*k-1,h*k-1),36*k,fill=255)
    return im.resize((W,H),Image.LANCZOS),m.resize((w,h),Image.LANCZOS)
def framed(ph,scr): b,m=ph; o=b.copy(); o.paste(scr.convert('RGB').resize(m.size,Image.LANCZOS),(BZ,BZ),m); return o
side=phone(SW,SH)
def grid(fs):                                            # the newest frame at each tick
    ts=[int(os.path.basename(f)[:-4]) for f in fs]; out=[]; j=0; t=0
    while t<=ts[-1]:
        while j+1<len(fs) and ts[j+1]<=t: j+=1
        out.append(fs[j]); t+=1000/FPS
    return out
def save(name,frames,hold=1100):
    out=[]; dur=[]; last=None
    for f in frames:
        b=f.tobytes()
        if b==last: dur[-1]+=round(1000/FPS)
        else: out.append(f); dur.append(round(1000/FPS)); last=b
    dur[-1]+=hold; p=f'{dst}/{name}.webp'; out[0].save(p,save_all=True,append_images=out[1:],duration=dur,loop=0,quality=Q,method=4,alpha_quality=80,minimize_size=False,kmin=9,kmax=40)
    out[0].save(f'{dst}/{name}-0.webp',quality=70) if False else None; print(name,out[0].size,len(out),'frames',sum(dur)/1000,'s',os.path.getsize(p)//1024,'KB')
for sc in scenes:
    fr=[framed(side,Image.open(f)) for f in grid(sorted(glob.glob(f'{src}/{sc}/*.jpg')))]
    if sc!='share': save(sc,fr); continue
    # the finished clip, opened full screen on the phone turned upright
    CW,CH=side[0].width,800; UH=CH-2*BZ; UW=round(UH*9/16); up=phone(UW,UH); tmp=src+'/clip'; os.makedirs(tmp,exist_ok=True)
    for f in glob.glob(tmp+'/*.png'): os.remove(f)
    subprocess.run(['ffmpeg','-v','error','-y','-i',src+'/clip.mp4','-vf',f'fps={FPS},scale={UW}:{UH}',tmp+'/%04d.png'],check=True); cl=[framed(up,Image.open(f)) for f in sorted(glob.glob(tmp+'/*.png'))]
    def on(im): o=Image.new('RGBA',(CW,CH),(0,0,0,0)); o.alpha_composite(im,((CW-im.width)//2,(CH-im.height)//2)); return o
    seq=[on(f) for f in fr]; a=fr[-1]; b=cl[0]; N=7
    for i in range(1,N+1):                               # turn it upright
        e=i/N; e=e*e*(3-2*e); W1=a.width+(b.height-a.width)*e; H1=a.height+(b.width-a.height)*e; A=a.resize((round(W1),round(H1)),Image.LANCZOS); B=b.rotate(-90,expand=True).resize((round(W1),round(H1)),Image.LANCZOS)
        x=Image.blend(A,B,e).rotate(90*e,resample=Image.BICUBIC,expand=True); z=min(1,CH/x.height,CW/x.width); x=x.resize((round(x.width*z),round(x.height*z)),Image.LANCZOS); seq.append(on(x))
    save(sc,seq+[on(f) for f in cl],1500)
