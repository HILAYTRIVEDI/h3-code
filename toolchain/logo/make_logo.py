CORAL,PETROL,LEMON,INK="#ff5b3a","#0b5a57","#f7df3e","#05282a"
H="M330 430 V1080 M650 430 V1080 M330 755 H650"
T="M900 430 H1230 L1065 675 A212 212 0 1 1 880 1000"
W,DEPTH,EDGE=170,100,64
def s(d,c,w,x=0,y=0): return f'<path d="{d}" stroke="{c}" stroke-width="{w}" transform="translate({x} {y})"/>'
o=['<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600" viewBox="0 0 1600 1600"><g transform="translate(-30 -5)" fill="none" stroke-linecap="square" stroke-linejoin="round">']
r=range(0,DEPTH+1,4)
o+=[s(d,INK,W+EDGE,i,i) for i in r for d in (H,T)]
o+=[s(d,PETROL,W,i,i) for i in reversed(r) for d in (H,T)]
o+=[s(H,CORAL,W),s(T,LEMON,W),'</g></svg>']
svg="\n".join(o); open("h3-code-logo.svg","w").write(svg)
bg=["#032b2d","#000000","#070d0e","#f4f6ee","#fdf8d6","#fff1ec"]
cells="".join(f'<div style="background:{b};width:260px;height:300px;display:inline-block;text-align:center"><img src="h3-code-logo.svg" width=220><br><img src="h3-code-logo.svg" width=40> <img src="h3-code-logo.svg" width=20></div>' for b in bg)
open("preview.html","w").write(f'<body style="margin:0;font-size:0;width:1560px">{cells}')
open("logo.html","w").write('<body style="margin:0"><img src="h3-code-logo.svg" style="display:block">')
