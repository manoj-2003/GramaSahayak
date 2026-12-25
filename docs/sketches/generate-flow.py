o=[];t=[]
def R(x,y,w,h,r=12,f='none',c='#2b2b2b',s=2.5,d=''): o.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{f}" stroke="{c}" stroke-width="{s}" stroke-dasharray="{d}"/>')
def P(d,c='#2b2b2b',s=2.5,f='none'): o.append(f'<path d="{d}" fill="{f}" stroke="{c}" stroke-width="{s}" stroke-linecap="round" stroke-linejoin="round"/>')
def C(x,y,r,f='none',c='#2b2b2b',s=2.5,d=''): o.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{f}" stroke="{c}" stroke-width="{s}" stroke-dasharray="{d}"/>')
def T(x,y,v,z=17,c='#2b2b2b',b=400,a='start'): t.append(f'<text x="{x}" y="{y}" font-size="{z}" fill="{c}" font-weight="{b}" text-anchor="{a}">{v}</text>')
def mic(x,y,k=1,c='#2b2b2b'):
    R(x-13*k,y-32*k,26*k,42*k,13*k,'#fff',c); P(f'M{x-23*k} {y}Q{x-23*k} {y+24*k} {x} {y+24*k}T{x+23*k} {y}M{x} {y+24*k}V{y+38*k}M{x-14*k} {y+38*k}H{x+14*k}',c)
G='#2e7d4f';O='#ffd9a0';E='#d9480f';M='#666'
T(50,62,'GramaSahayak: main screen sketch',38,b=700)
T(50,98,'voice-first helper for government schemes  ·  tap → speak → listen  ·  Sarvam AI',19,M)
C(1310,65,38,O);mic(1310,60,.7)
for x in(50,530,1010): R(x,135,340,630,30,'#fff',s=3.5);P(f'M{x+135} 153H{x+205}')
# 1 home
T(75,200,'GramaSahayak',22,b=700);R(280,177,92,34,16);T(326,200,'English ▾',14,a='middle')
R(75,228,290,64,14);T(92,255,'Hello!',17,b=700);T(92,279,'What help do you need?',17)
C(220,385,62,O);C(220,385,76,s=1.5,d='7 8');mic(220,380,1.25)
T(220,490,'Tap to speak',20,b=700,a='middle')
for i,(n,f) in enumerate([('Farmers','#e4f2dc'),('Women','#fbe0e6'),('Pension','#e2ebfa'),('Health','#fdf0c8')]):
    x=75+(i%2)*150;y=512+(i//2)*70;R(x,y,140,58,12,f);T(x+70,y+36,n,18,b=600,a='middle')
R(75,662,290,68,12,d='10 8');P('M95 688H106L111 680H125L130 688H141V714H95Z');C(118,701,7);T(157,703,'Photograph a document',16,b=600)
P('M130 335L148 350M310 335L292 350M122 385H138M318 385H302',E);T(324,328,'tap!',19,E,700)
# 2 listening
T(555,200,'Listening...',22,b=700);P('M825 184L841 200M841 184L825 200')
C(700,335,58,O);C(700,335,76,c=E,s=2);C(700,335,96,c=E,s=1.5,d='6 9');mic(700,330,1.2)
for i,h in enumerate([10,22,38,20,46,30,54,26,42,18,34,14,8]): P(f'M{604+i*16} {485-h/2}V{485+h/2}',G,4)
T(555,552,'You said:',15,M);R(555,565,290,88,14,'#e4f2dc')
T(572,601,'“Which schemes are',18);T(572,630,'there for farmers?”',18)
R(600,680,200,50,24);T(700,711,'Stop',18,b=600,a='middle')
# 3 answer
P('M1048 184L1036 193L1048 202');T(1062,200,'Answer',22,b=700)
R(1035,225,290,190,14,'#e4f2dc');T(1052,257,'PM-KISAN',20,G,700)
for i,v in enumerate(['₹6,000 a year for eligible','farmer families, paid in','3 instalments to the bank.']): T(1052,287+i*25,v,17)
R(1052,357,190,42,20,'#fff',G);P('M1070 371V385H1077L1086 393V363L1077 371ZM1093 371Q1099 378 1093 385',G);T(1108,384,'Listen again',16,G,600)
T(1035,450,'Documents needed',18,b=700)
for i,v in enumerate(['Aadhaar card','Land papers','Bank passbook']): y=465+i*32;R(1037,y,20,20,4);P(f'M1041 {y+10}L1046 {y+15}L1054 {y+4}',G);T(1068,y+17,v,17)
R(1035,575,290,46,12);T(1180,605,'Am I eligible?',17,b=600,a='middle')
R(1035,632,290,46,12,G,G);T(1180,662,'How to apply',17,'#fff',700,'middle')
R(1035,694,222,46,22);T(1053,723,'Ask more...',16,M);C(1298,717,24,O);mic(1298,714,.45)
for x in(405,885): P(f'M{x} 440H{x+110}M{x+98} 430L{x+110} 440L{x+98} 450',M)
for x,v in((220,'1. Home: tap the mic'),(700,'2. Ask in your language'),(1180,'3. Voice + text answer')): T(x,803,v,21,b=700,a='middle')
T(50,858,'How it works:',21,b=700)
for i,v in enumerate(['Voice: speech to text → find matching scheme information → simple answer → text to speech',
'Document: take a photo → read the text → explain it simply → tell the next steps',
'Language: Telugu first, plus other Indian languages, switch at any time']): T(50,892+i*32,v,18,'#444')
T(50,995,'GramaSahayak  ·  rough sketch  ·  screen text shown in English for reviewers',15,'#777')
open('main-screen-flow-english.html','w',encoding='utf8').write('<!DOCTYPE html><meta charset=utf-8><style>body{margin:0;background:#f8f4e9}text{font-family:"Segoe UI",sans-serif}</style><svg width="1400" height="1020"><defs><filter id="r" filterUnits="userSpaceOnUse" x="0" y="0" width="1400" height="1020"><feTurbulence baseFrequency=".025" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter></defs><g filter="url(#r)">'+''.join(o)+'</g>'+''.join(t)+'</svg>')
