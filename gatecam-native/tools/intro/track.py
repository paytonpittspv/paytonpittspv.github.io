# The drawn track the walkthrough films instead of a real one. python3 track.py empty|run out.mjpeg
from PIL import Image,ImageDraw,ImageFilter
import math,io,random,sys
kind,out=sys.argv[1:3]; W,H,S=960,540,2; random.seed(11)
bg=Image.new('RGB',(W*S,H*S),(150,190,226)); d=ImageDraw.Draw(bg)
P=lambda *a:[v*S for v in a]
for y in range(170): d.line(P(0,y,W,y),fill=(150+y//4,190+y//6,226+y//12),width=S)
for i in range(46):                                   # trees
    x=random.randint(-20,W+20); y=random.randint(110,165); q=random.randint(26,58); c=random.randint(80,128)
    d.ellipse(P(x-q,y-q,x+q,y+q),fill=(c//2+8,c+14,c//2)); d.ellipse(P(x-q*.7,y-q*.85,x+q*.4,y+q*.2),fill=(c//2+20,c+30,c//2+8))
bg=bg.filter(ImageFilter.GaussianBlur(5)); d=ImageDraw.Draw(bg)
d.rectangle(P(0,178,W,262),fill=(98,152,74))
for i in range(0,W,96): d.rectangle(P(i,178,i+48,262),fill=(106,161,80))
d.rectangle(P(0,176,W,179),fill=(230,232,236))
d.rectangle(P(0,262,W,H),fill=(184,78,58))
for i in range(9000): x=random.randint(0,W*S);y=random.randint(262*S,H*S); k=random.randint(-9,9); d.point((x,y),fill=(184+k,78+k,58+k))
for y,w in((268,3),(306,3),(356,4),(420,5),(500,6)): d.line(P(0,y,W,y),fill=(244,240,236),width=w*S)
def cone(x,y,h):
    d.ellipse(P(x-h*.52,y-h*.13,x+h*.52,y+h*.15),fill=(120,48,34)); d.ellipse(P(x-h*.46,y-h*.14,x+h*.46,y+h*.1),fill=(236,112,34))
    d.polygon(P(x-h*.3,y-h*.03,x+h*.3,y-h*.03,x+h*.07,y-h,x-h*.07,y-h),fill=(250,128,42)); d.polygon(P(x-h*.21,y-h*.36,x+h*.21,y-h*.36,x+h*.15,y-h*.58,x-h*.15,y-h*.58),fill=(255,250,244))
for x in(140,820): cone(x,356,34)
for x in(140,820): cone(x,420,42)
bg=bg.filter(ImageFilter.GaussianBlur(.8))
def limb(d,a,b,w,c): d.line((*a,*b),fill=c,width=int(w)); [d.ellipse((p[0]-w/2,p[1]-w/2,p[0]+w/2,p[1]+w/2),fill=c) for p in(a,b)]
def runner(im,x,t,top):
    d=ImageDraw.Draw(im); u=S*.8; gy=392*S; ph=t*2*math.pi*2.25; bob=abs(math.sin(ph))*6*u
    hip=(x*S,gy-84*u-bob); sh=(x*S+15*u,gy-142*u-bob); skin=(134,86,58); skin2=(112,70,46); short=(30,24,44); shoe=(250,196,54)
    d.ellipse((x*S-30*u,gy-4*u,x*S+34*u,gy+6*u),fill=(140,56,42))
    def leg(k,c,sc):
        a=math.sin(ph+k)*1.05+.2; b=a-(.35+.95*max(0,math.cos(ph+k+2.7))); kn=(hip[0]+math.sin(a)*42*u,hip[1]+math.cos(a)*42*u); an=(kn[0]+math.sin(b)*42*u,min(gy-3*u,kn[1]+math.cos(b)*42*u))
        limb(d,kn,an,10*u,c); limb(d,hip,kn,15*u,c); m=(hip[0]+(kn[0]-hip[0])*.6,hip[1]+(kn[1]-hip[1])*.6); limb(d,hip,m,18*u,sc); limb(d,an,(an[0]+13*u,an[1]+1*u),8*u,shoe)
    def arm(k,c):
        a=math.sin(ph+k)*1.0-.1; el=(sh[0]+math.sin(a)*27*u,sh[1]+6*u+math.cos(a)*27*u); b=a+1.55; limb(d,(sh[0],sh[1]+6*u),el,9*u,c); limb(d,el,(el[0]+math.sin(b)*24*u,el[1]+math.cos(b)*24*u),8*u,c)
    arm(0,skin2); leg(math.pi,skin2,(24,18,36)); limb(d,(hip[0],hip[1]-4*u),(sh[0]-1*u,sh[1]+8*u),25*u,top); leg(0,skin,short); arm(math.pi,skin)
    limb(d,sh,(sh[0]+5*u,sh[1]-10*u),9*u,skin); hx,hy=sh[0]+8*u,sh[1]-22*u; d.ellipse((hx-12*u,hy-14*u,hx+12*u,hy+13*u),fill=skin); d.pieslice((hx-13*u,hy-16*u,hx+12*u,hy+10*u),165,345,fill=(28,20,24))
f=open(out,'wb'); N=30 if kind=='empty' else 660   # two people, one after the other, a flying 10 m in about 1.1 s, drawn to scale so it looks like real sprinting, after an empty stretch for typing the names
for i in range(N):
    t=i/30; im=bg
    if kind!='empty':
        for s0,dur,c in((11,1.12,(124,84,206)),(18,1.06,(24,142,196))):
            x=140+680*(t-s0)/dur
            if -80<x<W+80: im=bg.copy(); runner(im,x,t,c)
    o=io.BytesIO(); im.resize((W,H),Image.LANCZOS).save(o,'JPEG',quality=88); f.write(o.getvalue())
