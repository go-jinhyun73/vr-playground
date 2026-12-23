import math, json, sys
from playwright.sync_api import sync_playwright

def rotz(a):
    c,s=math.cos(a),math.sin(a); return [[c,-s,0],[s,c,0],[0,0,1]]
def rotx(a):
    c,s=math.cos(a),math.sin(a); return [[1,0,0],[0,c,-s],[0,s,c]]
def roty(a):
    c,s=math.cos(a),math.sin(a); return [[c,0,s],[0,1,0],[-s,0,c]]
def mm(A,B):
    return [[sum(A[i][k]*B[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
def tr(A): return [[A[j][i] for j in range(3)] for i in range(3)]
D=math.pi/180
def G(a,b,g): return mm(rotz(a*D), mm(rotx(b*D), roty(g*D)))
def euler(M):
    # M = Rz(a) Rx(b) Ry(g)
    sb=max(-1,min(1,M[2][1])); b=math.asin(sb)
    g=math.atan2(-M[2][0], M[2][2])
    Rz=mm(M, tr(mm(rotx(b), roty(g))))
    a=math.atan2(Rz[1][0], Rz[0][0])
    return (a/D)%360, b/D, g/D

# goggle-ish poses: phone held landscape (top edge to the right), screen facing the wearer
# try a few and see which gives horizontal forward
def fwd(a,b,g):
    M=G(a,b,g)
    P=rotx(-90*D)
    Mv=mm(P,M)
    return [-Mv[0][2], -Mv[1][2], -Mv[2][2]]
for pose in [(0,0,0),(0,90,0),(0,0,90),(0,0,-90),(90,90,0),(0,90,90),(0,60,30),(348,57,33),(36,74,-17)]:
    f=fwd(*pose)
    print("pose",pose,"fwd",[round(x,2) for x in f])

BASE=(348,57,33)
print("\nBase fwd:", [round(x,2) for x in fwd(*BASE)])
Mb=G(*BASE)
poses={}
for d in (-30,-15,15,30):
    Mt=mm(rotz(d*D), Mb)   # rotate device in world about Z by d deg
    poses[d]=euler(Mt)
    print("turn",d,"-> pose",[round(x,1) for x in poses[d]],"fwd",[round(x,2) for x in fwd(*poses[d])])
for d in (15,-15):
    Mt=mm(rotx(d*D), Mb)   # pitch: nod up/down about world X after yaw
    print("nod",d,"-> pose",[round(x,1) for x in euler(Mt)])

page=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8766/index.html'
with sync_playwright() as p:
    b=p.chromium.launch(headless=True)
    pg=b.new_page()
    logs=[]
    pg.on("console", lambda m: logs.append(m.text))
    pg.on("pageerror", lambda e: logs.append("ERR "+str(e)))
    pg.goto(page, wait_until="load")
    pg.wait_for_timeout(1500)
    def ev(a,b_,g):
        return pg.evaluate("""([a,b,g])=>{ const e=new Event('deviceorientation'); e.alpha=a; e.beta=b; e.gamma=g; e.absolute=false; window.dispatchEvent(e); }""",[a,b_,g])
    ev(*BASE); ev(*BASE); pg.wait_for_timeout(100)
    r=pg.evaluate("()=>{ if(window.VR&&VR.Sensor&&VR.Sensor.recenter) VR.Sensor.recenter(); const S=VR.Sensor; const yp=S.yawPitch(); return {yaw:yp.yaw*180/Math.PI, pitch:yp.pitch*180/Math.PI, hasHead:S.hasHead, ev:S.evType, desktop:S.desktop, hasOrient:S.hasOrient}; }")
    print("\nafter base+recenter:", r)
    for d in (-30,-15,15,30):
        a,b_,g=poses[d]
        ev(a,b_,g); pg.wait_for_timeout(60)
        r=pg.evaluate("()=>{ const yp=VR.Sensor.yawPitch(); const look=App.getLook(); return {yaw:yp.yaw*180/Math.PI, pitch:yp.pitch*180/Math.PI, lookx:look.x*180/Math.PI, looky:look.y*180/Math.PI}; }")
        print("world turn",d,"=>",{k:round(v,1) for k,v in r.items()})
    print("\nconsole:", logs[-8:])
    b.close()
