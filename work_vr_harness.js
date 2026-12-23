const DEG=Math.PI/180, RAD=180/Math.PI, TAU=Math.PI*2;
const clamp=(v,a,b)=>v<a?a:(v>b?b:v);
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=(t)=>t<=0?0:(t>=1?1:t*t*(3-2*t));
const fmtTime=s=>{ s=Math.max(0,Math.ceil(s)); const m=Math.floor(s/60), r=s%60; return m+':'+String(r).padStart(2,'0'); };
const num=v=>Math.round(v).toLocaleString('ko-KR');
function pick(rng,arr){ return arr[Math.floor((rng||Math.random)()*arr.length)]; }
function $id(id){ return document.getElementById(id); }

/* ----------------------- 쿼터니언 [x,y,z,w] ----------------------- */
function qAxis(ax,ay,az,rad){ const s=Math.sin(rad/2), c=Math.cos(rad/2); return [ax*s,ay*s,az*s,c]; }
function qMul(a,b){ const ax=a[0],ay=a[1],az=a[2],aw=a[3],bx=b[0],by=b[1],bz=b[2],bw=b[3];
  return [ aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz ]; }
function qInv(q){ return [-q[0],-q[1],-q[2],q[3]]; }
function qRot(q,v){ const x=q[0],y=q[1],z=q[2],w=q[3],vx=v[0],vy=v[1],vz=v[2];
  const tx=2*(y*vz-z*vy), ty=2*(z*vx-x*vz), tz=2*(x*vy-y*vx);
  return [ vx+w*tx+(y*tz-z*ty), vy+w*ty+(z*tx-x*tz), vz+w*tz+(x*ty-y*tx) ]; }
/* 기기 방향(deviceorientation) → W3C Z-X'-Y'' 올바른 쿼터니언 (Y-up 카메라 -Z 전방) */
function qFromDevice(alpha,beta,gamma,orientDeg){
  const a=(alpha||0)*DEG, b=(beta||0)*DEG, g=(gamma||0)*DEG, o=(orientDeg||0)*DEG;
  // W3C 표준: R = Rz(alpha) * Rx(beta) * Ry(gamma)
  let q=qMul(qAxis(0,0,1,a), qMul(qAxis(1,0,0,b), qAxis(0,1,0,g)));
  // Z-up 지구좌표 -> Y-up 화면좌표 보정 + 기기 화면 회전 보정
  q=qMul(qAxis(1,0,0,-Math.PI/2), q);
  q=qMul(q, qAxis(0,0,1,-o));
  return q;
}
/* v6: 기기→지구(Z-up) 쿼터니언과 카메라(Y-up) 변환 */
function gFromEuler(alpha,beta,gamma){
  return qMul(qAxis(0,0,1,(alpha||0)*DEG), qMul(qAxis(1,0,0,(beta||0)*DEG), qAxis(0,1,0,(gamma||0)*DEG)));
}
function camFromG(G, orientDeg){
  return qMul(qMul(qAxis(1,0,0,-Math.PI/2), G), qAxis(0,0,1,-(orientDeg||0)*DEG));
}
function qNorm(q){ const n=Math.hypot(q[0],q[1],q[2],q[3])||1; return [q[0]/n,q[1]/n,q[2]/n,q[3]/n]; }
/* u→v 최소 회전 쿼터니언 (각도 * k) */
function qBetween(u,v,k){
  const d=clamp(u[0]*v[0]+u[1]*v[1]+u[2]*v[2],-1,1);
  const cx=u[1]*v[2]-u[2]*v[1], cy=u[2]*v[0]-u[0]*v[2], cz=u[0]*v[1]-u[1]*v[0];
  const sn=Math.hypot(cx,cy,cz); if(sn<1e-6) return [0,0,0,1];
  return qAxis(cx/sn, cy/sn, cz/sn, Math.atan2(sn,d)*(k===undefined?1:k));
}
/* yaw>0 = 오른쪽, pitch>0 = 위. 전방 = (sin y cos p, sin p, -cos y cos p) */
function qFromYP(yaw,pitch){ return qMul(qAxis(0,1,0,-yaw), qAxis(1,0,0,pitch)); }
function qYawPitch(q){ const f=qRot(q,[0,0,-1]); return { yaw:Math.atan2(f[0],-f[2]), pitch:Math.asin(clamp(f[1],-1,1)) }; }
function dirFromYP(yaw,pitch){ const cp=Math.cos(pitch); return [Math.sin(yaw)*cp, Math.sin(pitch), -Math.cos(yaw)*cp]; }

/* ----------------------- 소리 (WebAudio 합성) ----------------------- */
const Sfx={
  ctx:null, muted:false,
  ensure(){ try{ if(!this.ctx){ const AC=window.AudioContext||window.webkitAudioContext; if(AC) this.ctx=new AC(); }
    if(this.ctx && this.ctx.state==='suspended') this.ctx.resume().catch(()=>{}); }catch(e){} },
  tone(f1,f2,dur,type,vol,delay){ if(this.muted||!this.ctx) return; try{
    const t=this.ctx.currentTime+(delay||0), o=this.ctx.createOscillator(), g=this.ctx.createGain();
    o.type=type||'sine'; o.frequency.setValueAtTime(f1,t);
    if(f2) o.frequency.exponentialRampToValueAtTime(Math.max(20,f2), t+dur);
    g.gain.setValueAtTime(vol||0.2,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur);
    o.connect(g); g.connect(this.ctx.destination); o.start(t); o.stop(t+dur+0.03); }catch(e){} },
  noise(dur,vol,delay){ if(this.muted||!this.ctx) return; try{
    const t=this.ctx.currentTime+(delay||0), n=Math.max(1,Math.floor(this.ctx.sampleRate*dur));
    const buf=this.ctx.createBuffer(1,n,this.ctx.sampleRate), d=buf.getChannelData(0);
    for(let i=0;i<n;i++) d[i]=(Math.random()*2-1)*(1-i/n);
    const s=this.ctx.createBufferSource(); s.buffer=buf; const g=this.ctx.createGain(); g.gain.value=vol||0.25;
    s.connect(g); g.connect(this.ctx.destination); s.start(t); }catch(e){} },
  shot(){ this.noise(0.09,0.3); this.tone(220,70,0.1,'square',0.15); },
  hit(){ this.tone(900,1300,0.07,'triangle',0.22); },
  kill(){ this.tone(700,1100,0.08,'sine',0.2); this.tone(1300,1700,0.12,'sine',0.18,0.06); },
  hurt(){ this.tone(150,60,0.28,'sawtooth',0.26); this.noise(0.18,0.2); },
  block(){ this.tone(300,180,0.09,'square',0.14); },
  smash(){ this.noise(0.16,0.3); this.tone(320,90,0.16,'square',0.2); },
  good(){ this.tone(660,990,0.1,'sine',0.2); },
  bad(){ this.tone(240,140,0.22,'sawtooth',0.2); },
  tick(){ this.tone(880,880,0.04,'square',0.1); },
  go(){ this.tone(523,784,0.16,'sine',0.22); },
  end(){ [784,659,523,392].forEach((f,i)=>this.tone(f,f,0.2,'triangle',0.2,i*0.16)); },
  collect(){ this.tone(990,1480,0.09,'sine',0.2); },
  // 권투 타격음 3종 — 정타(묵직), 가드(둔탁 짧게), 카운터(묵직+쨍)
  boxHit(){ this.tone(190,70,0.15,'square',0.42); this.noise(0.09,0.45); this.tone(110,55,0.2,'sine',0.5); },
  boxBlock(){ this.tone(230,160,0.07,'square',0.24,0); this.noise(0.05,0.2); },
  boxCounter(){ this.tone(150,45,0.26,'sawtooth',0.5); this.noise(0.16,0.55); this.tone(70,38,0.34,'sine',0.55); this.tone(880,1320,0.16,'triangle',0.3,0.03); },
  directional(kind, pan){ if(this.muted||!this.ctx) return; try{
    const t=this.ctx.currentTime; let dest=this.ctx.destination;
    if(this.ctx.createStereoPanner){ const p=this.ctx.createStereoPanner(); p.pan.value=clamp(pan||0,-1,1); p.connect(this.ctx.destination); dest=p; }
    const dur=0.28, o=this.ctx.createOscillator(), g=this.ctx.createGain();
    o.type='sawtooth'; o.frequency.setValueAtTime(160,t); o.frequency.exponentialRampToValueAtTime(55,t+dur);
    g.gain.setValueAtTime(0.3,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t+dur+0.02);
    const n=Math.floor(this.ctx.sampleRate*0.14), buf=this.ctx.createBuffer(1,n,this.ctx.sampleRate), d=buf.getChannelData(0);
    for(let i=0;i<n;i++) d[i]=(Math.random()*2-1)*(1-i/n);
    const sr=this.ctx.createBufferSource(); sr.buffer=buf; const ng=this.ctx.createGain(); ng.gain.value=0.28; sr.connect(ng); ng.connect(dest); sr.start(t);
  }catch(e){} }
};

/* ----------------------- 광선검 소리 (WebAudio 합성 · 무료) ----------------------- */
const SaberSfx={
  nodes:null,
  ensure(){ Sfx.ensure(); if(!Sfx.ctx || this.nodes) return; try{
    const c=Sfx.ctx; const out=c.createGain(); out.gain.value=0; out.connect(c.destination);
    const lp=c.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value=300; lp.Q.value=4; lp.connect(out);
    const o1=c.createOscillator(); o1.type='sawtooth'; o1.frequency.value=86;
    const o2=c.createOscillator(); o2.type='triangle'; o2.frequency.value=129;
    const o3=c.createOscillator(); o3.type='sine'; o3.frequency.value=172;
    const g2=c.createGain(); g2.gain.value=0.45; o2.connect(g2); g2.connect(lp);
    const g3=c.createGain(); g3.gain.value=0.25; o3.connect(g3); g3.connect(lp);
    o1.connect(lp); o1.start(); o2.start(); o3.start();
    this.nodes={o1,o2,o3,lp,out};
  }catch(e){} },
  set(on, speed){ if(Sfx.muted){ if(this.nodes) this.nodes.out.gain.value=0; return; }
    if(!this.nodes) this.ensure(); if(!this.nodes||!Sfx.ctx) return;
    try{ const t=Sfx.ctx.currentTime, v=clamp(speed||0,0,1);
      this.nodes.out.gain.setTargetAtTime(on? (0.055+0.16*v) : 0, t, 0.05);
      this.nodes.o1.frequency.setTargetAtTime(84+42*v, t, 0.045);
      this.nodes.o2.frequency.setTargetAtTime(129+62*v, t, 0.045);
      this.nodes.o3.frequency.setTargetAtTime(172+80*v, t, 0.045);
      this.nodes.lp.frequency.setTargetAtTime(280+2400*v, t, 0.05);
    }catch(e){} },
  start(){ this.ensure(); },
  stop(){ if(this.nodes && Sfx.ctx){ try{ this.nodes.out.gain.setTargetAtTime(0, Sfx.ctx.currentTime, 0.04); }catch(e){} } },
  ignite(){ if(Sfx.muted||!Sfx.ctx) return; try{ const t=Sfx.ctx.currentTime;
    const o=Sfx.ctx.createOscillator(), g=Sfx.ctx.createGain(); o.type='sawtooth'; o.frequency.setValueAtTime(55,t); o.frequency.exponentialRampToValueAtTime(420,t+0.22);
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.22,t+0.05); g.gain.exponentialRampToValueAtTime(0.001,t+0.34);
    o.connect(g); g.connect(Sfx.ctx.destination); o.start(t); o.stop(t+0.36); Sfx.noise(0.12,0.12); }catch(e){} },
  swing(power){ if(Sfx.muted||!Sfx.ctx) return; try{ const t=Sfx.ctx.currentTime, n=Math.floor(Sfx.ctx.sampleRate*0.20), buf=Sfx.ctx.createBuffer(1,n,Sfx.ctx.sampleRate), d=buf.getChannelData(0);
    for(let i=0;i<n;i++){ const k=i/n; d[i]=(Math.random()*2-1)*Math.sin(k*Math.PI)*Math.pow(k,0.6); }
    const src=Sfx.ctx.createBufferSource(); src.buffer=buf; const bp=Sfx.ctx.createBiquadFilter(); bp.type='bandpass'; bp.frequency.setValueAtTime(500,t); bp.frequency.exponentialRampToValueAtTime(1800+1200*(power||0.5),t+0.16); bp.Q.value=1.2;
    const g=Sfx.ctx.createGain(); g.gain.value=0.10+0.10*(power||0.5); src.connect(bp); bp.connect(g); g.connect(Sfx.ctx.destination); src.start(t);
  }catch(e){} },
  deflect(){ if(Sfx.muted||!Sfx.ctx) return; try{
    Sfx.noise(0.10,0.45); Sfx.tone(1500,420,0.10,'square',0.20); Sfx.tone(3200,1200,0.14,'sawtooth',0.14,0.01); Sfx.tone(220,90,0.16,'square',0.22,0.01);
  }catch(e){} },
  blaster(){ if(Sfx.muted||!Sfx.ctx) return; try{ Sfx.tone(1300,260,0.16,'sawtooth',0.16); Sfx.tone(900,200,0.12,'square',0.08); }catch(e){} },
  charge(){ if(Sfx.muted||!Sfx.ctx) return; try{ Sfx.tone(520,980,0.30,'triangle',0.06); }catch(e){} },
  explode(){ if(Sfx.muted||!Sfx.ctx) return; try{ Sfx.noise(0.34,0.5); Sfx.tone(240,50,0.30,'square',0.25); Sfx.tone(90,38,0.4,'sine',0.32); }catch(e){} },
  hurt(){ if(Sfx.muted||!Sfx.ctx) return; try{ Sfx.tone(160,50,0.32,'sawtooth',0.32); Sfx.noise(0.2,0.3); }catch(e){} }
};

/* ----------------------- 센서 v5: deviceorientation 상대 쿼터니언 + 가속도 ----------------------- */
const Sensor={
  _inited:false, hasOrient:false, hasGyro:false, hasMotion:false, abs:false, orientEvents:0, motionEvents:0, genericEvents:0, rrEvents:0,
  alpha:0, beta:0, gamma:0, quat:[0,0,0,1], rawQuat:[0,0,0,1],
  qNow:[0,0,0,1], qBase:null,
  qDev:[0,0,0,1], qDevBase:null,
  gyroG:[0,0,0,1], gyroBase:[0,0,0,1], gyroMode:false, gyroEv:0, gyroHead:0, alphaTravel:0, _lastAlpha:null, alphaNull:false, _gInit:false,
  evType:'', hz:0, _n:0, _t0:0,
  gravLP:[0,0,9.81], lin:[0,0,0], linMag:0, lastMotionTs:0,
  lean:0, tiltFwd:0, _h:0, _vy:0, _still:0,
  swingSeq:0, _lastSwing:0, stepSeq:0, _lastStep:0, _peakArm:false,
  knockSeq:0, _knockCool:0, _prevMag:0,
  keys:{down:false,left:false,right:false},
  desktop:false, dx:0, dy:0,
  baseYaw:0, basePitch:0, baseSet:false,
  _absBase:null, _sy:0, _sp:0, _absT:0, _aBaseA:null, alphaSeen:0, _alphaT:0,
  // v16: 좌우는 기기 나침반 각도(alpha)의 변화량을 직접 뽑는다 — 실기에서 alpha가 좌우에 따라 움직이는 걸 확인함
  _updAbs(q){
    if(!this._absBase){ this._absBase=q.slice(); this._sy=0; this._sp=0; this._absT=performance.now(); this._aBaseA=this.alpha; return; }
    const el=(v)=>{ const f=qRot(v,[0,0,-1]); return Math.atan2(f[1], Math.hypot(f[0],f[2])); };
    const rp=el(q)-el(this._absBase);
    let ry;
    const aFresh = this.alphaSeen>0 && this._aBaseA!=null && (performance.now()-this._alphaT)<800;
    if(!aFresh){ const R=qMul(q, qInv(this._absBase)); const rv=qRot(R,[1,0,0]); ry=Math.atan2(rv[2],rv[0]); }
    else { let d=this.alpha-this._aBaseA; while(d>180) d-=360; while(d<-180) d+=360; ry=-d*DEG; }
    // v34: 가로 회전(force-land)에서는 좌우 부호가 반대 방향과 반대라 뒤집는다
    try{ if(document.body && document.body.classList.contains('force-land')) ry=-ry; }catch(e){}
    const t=performance.now(); const dt=clamp((t-this._absT)/1000,0,0.1); this._absT=t;
    const k=1-Math.exp(-dt/0.05);
    this._sy+=(ry-this._sy)*k; this._sp+=(rp-this._sp)*k;
  },
  _orientAngle(){
    try{ if(document.body && document.body.classList.contains('force-land')) return 90; }catch(e){}
    try{ if(screen.orientation && typeof screen.orientation.angle==='number') return screen.orientation.angle; return window.orientation||0; }catch(err){ return 0; }
  },
  get hasHead(){ return this.hasOrient; },
  init(){
    if(this._inited) return; this._inited=true;
    // v5: deviceorientation 하나만!! (deviceorientationabsolute · rotationRate 적분 · RelativeOrientationSensor 안 씀)
    const onO=(e)=>{
      if(e.type!=='deviceorientation') return;
      if(e.alpha==null && e.beta==null && e.gamma==null) return;
      this.hasOrient=true; this.desktop=false; this.orientEvents++;
      this.evType='deviceorientation'; this.abs=!!e.absolute;
      if(e.alpha==null){ this.alphaNull=true; } else {
        this.alpha=e.alpha; this._alphaT=performance.now(); this.alphaSeen++;
        if(this._lastAlpha!=null){ let d=Math.abs(e.alpha-this._lastAlpha); if(d>180) d=360-d; this.alphaTravel+=d; }
        this._lastAlpha=e.alpha;
      }
      this.beta=e.beta||0; this.gamma=e.gamma||0;
      const oo=this._orientAngle();
      // v6: deviceorientation 경로(qDev)와 자이로 자세(gyroG)를 둘 다 유지
      if(!this._gInit){ this.gyroG=gFromEuler(this.alpha,this.beta,this.gamma); this._gInit=true; }
      const gDev=gFromEuler(this.alpha,this.beta,this.gamma);
      this.qDev=camFromG(gDev, oo);
      if(!this.qDevBase) this.qDevBase=this.qDev.slice();
      this.qNow=this.gyroMode ? camFromG(this.gyroG, oo) : this.qDev;
      if(!this.qBase){ this.qBase=this.qNow.slice(); this.gyroBase=this.gyroG.slice(); }
      this._updAbs(this.qNow);
      // v11: 화면 회전(Rz(-o))은 오른쪽 곱이라 델타에서 안 지워진다 → 기기 자세끼리 직접 비교(지구 Z-up 기준)
      if(!this.gBase){ this.gBase=gDev.slice(); }
      const rel=qMul(qInv(this.gBase), this.gyroMode ? this.gyroG : gDev);
      this.quat=rel; this.rawQuat=rel;
      this._n++; const t=performance.now(); if(t-this._t0>1000){ this.hz=this._n*1000/Math.max(1,t-this._t0); this._n=0; this._t0=t; }
      this._posture();
    };
    window.addEventListener('deviceorientation', onO);
    const onM=(e)=>{
      this.hasMotion=true; this.motionEvents++;
      const now=performance.now(); let dt=(now-this.lastMotionTs)/1000; this.lastMotionTs=now;
      if(!(dt>0.004 && dt<0.2)) dt=1/60;
      // v6: 자이로 적분 — W3C 스펙상 rotationRate.alpha=X축, beta=Y축, gamma=Z축 (deg/s)
      const rr=e.rotationRate;
      if(rr && (rr.alpha!=null || rr.beta!=null || rr.gamma!=null) && this._gInit){
        this.gyroEv++; this.lastRR={alpha:rr.alpha,beta:rr.beta,gamma:rr.gamma};
        const wx=(rr.alpha||0)*DEG, wy=(rr.beta||0)*DEG, wz=(rr.gamma||0)*DEG;
        const wm=Math.hypot(wx,wy,wz), ang=wm*dt;
        if(ang>1e-7){ const s2=Math.sin(ang/2)/wm; this.gyroG=qNorm(qMul(this.gyroG,[wx*s2,wy*s2,wz*s2,Math.cos(ang/2)])); }
        // 세계 수직축 회전량 기록(좌우가 deviceorientation alpha로 오는지 판정용)
        if(rr.alpha!=null){ const ww=qRot(this.gyroG,[wx,wy,wz]); this.gyroHead+=Math.abs(ww[2])*dt; }
        // 기울기만 중력 기준으로 슬로우 보정 (좌우는 자이로 값 유지)
        if(!this.desktop && this.hasOrient){
          const gd=gFromEuler(this.alpha,this.beta,this.gamma);
          const uG=qRot(qInv(this.gyroG),[0,0,1]), uD=qRot(qInv(gd),[0,0,1]);
          this.gyroG=qNorm(qMul(this.gyroG, qBetween(uG,uD,0.03)));
        }
        if(this.gyroMode && this.hasOrient){
          const oo=this._orientAngle(); this.qNow=camFromG(this.gyroG, oo);
          this._updAbs(this.qNow);
          const rel=qMul(qInv(this.gBase), this.gyroG); this.quat=rel; this.rawQuat=rel;
        }
      }
      const g=e.accelerationIncludingGravity||{x:0,y:0,z:0};
      const gx=g.x||0, gy=g.y||0, gz=g.z||0;
      const k=1-Math.exp(-dt/0.25);
      this.gravLP[0]+=(gx-this.gravLP[0])*k; this.gravLP[1]+=(gy-this.gravLP[1])*k; this.gravLP[2]+=(gz-this.gravLP[2])*k;
      let lx=gx-this.gravLP[0], ly=gy-this.gravLP[1], lz=gz-this.gravLP[2];
      if(e.acceleration && e.acceleration.x!=null){
        const ax=e.acceleration.x||0, ay=e.acceleration.y||0, az=e.acceleration.z||0;
        if(Math.hypot(lx,ly,lz)<0.6 && Math.hypot(ax,ay,az)>1.2){ lx=ax; ly=ay; lz=az; }
      }
      this.lin=[lx,ly,lz]; this.linMag=Math.hypot(lx,ly,lz);
      const aw=qRot(this.quat, this.lin);
      this._vy=clamp(this._vy+clamp(aw[1],-30,30)*dt, -4, 4)*0.985; this._h=clamp(this._h+this._vy*dt, -1.3, 0.9);
      if(this.linMag<0.9){ this._still+=dt; if(this._still>0.45){ this._h=lerp(this._h,0,0.09); this._vy*=0.7; } } else this._still=0;
      // v23: 고글 앞판을 톡 치면(o) 폰에 전해지는 순간 충격을 두드림으로 읽는다 — 화면 터치 아님
      if(this.linMag>6.0 && this._prevMag<2.0 && now-this._knockCool>450){ this._knockCool=now; this.knockSeq++; if(window.VRUI&&VRUI.onKnock) VRUI.onKnock(); }
      this._prevMag=this.linMag;
      if(this.linMag>11 && now-this._lastSwing>380){ this._lastSwing=now; this.swingSeq++; }
      if(this.linMag>3.2){ if(!this._peakArm && now-this._lastStep>360){ this._lastStep=now; this.stepSeq++; this._peakArm=true; } }
      else if(this.linMag<1.2){ this._peakArm=false; }
      this._posture();
    };
    window.addEventListener('devicemotion', onM);
    // iOS·최신 크롬: 첫 터치 때 기울기·가속도 센서 허락 받기
    const askPerm=()=>{
      try{
        if(typeof DeviceOrientationEvent!=='undefined' && typeof DeviceOrientationEvent.requestPermission==='function'){
          DeviceOrientationEvent.requestPermission().then(r=>{ if(r==='granted') this.desktop=false; }).catch(()=>{});
        }
        if(typeof DeviceMotionEvent!=='undefined' && typeof DeviceMotionEvent.requestPermission==='function'){
          DeviceMotionEvent.requestPermission().catch(()=>{});
        }
      }catch(err){}
      if(typeof Sensor!=='undefined') Sensor.desktop=false;
    };
    window.addEventListener('pointerdown', askPerm, {once:true});
    window.addEventListener('touchend', askPerm, {once:true});
    window.addEventListener('keydown', e=>{
      if(e.key==='ArrowDown'){ this.keys.down=true; e.preventDefault(); }
      if(e.key==='ArrowLeft'){ this.keys.left=true; e.preventDefault(); }
      if(e.key==='ArrowRight'){ this.keys.right=true; e.preventDefault(); }
      if(e.code==='Space'||e.key===' '){ this.swingSeq++; e.preventDefault(); }
      if(e.key==='w'||e.key==='W'){ this.stepSeq++; }
    });
    window.addEventListener('keyup', e=>{
      if(e.key==='ArrowDown') this.keys.down=false;
      if(e.key==='ArrowLeft') this.keys.left=false;
      if(e.key==='ArrowRight') this.keys.right=false;
    });
    window.addEventListener('pointermove', e=>{ if(!this.desktop) return;
      const fl=document.body && document.body.classList.contains('force-land');
      const px=fl?e.clientY/innerHeight:e.clientX/innerWidth;
      const py=fl?(1-e.clientX/innerWidth):e.clientY/innerHeight;
      this.dx=clamp((px-0.5)*1.7,-1,1); this.dy=clamp((py-0.5)*1.25,-1,1); });
    setInterval(()=>{ if(!this.hasHead && !this.desktop && performance.now()>1500) this.desktop=true; }, 500);
  },
  _posture(){
    const u=qRot(qInv(this.quat),[0,1,0]);   // 세계 위쪽을 기기 좌표로
    this.lean=Math.atan2(-u[0], Math.hypot(u[1],u[2]))*RAD;
    this.tiltFwd=Math.atan2(-u[2], Math.hypot(u[0],u[1]))*RAD;
  },
  isDucked(){ if(this.keys.down) return true; return this.tiltFwd<-20 || this._h<-0.22; },
  leanDeg(){ if(this.keys.right) return 30; if(this.keys.left) return -30; if(this.desktop) return 0; return this.lean; },
  // 최근접 기준 자세: qBase = qNow → 지금 보는 방향이 정면(0,0)
  recenter(){
    if(!this.hasOrient){ this.qBase=null; this.quat=[0,0,0,1]; this.rawQuat=[0,0,0,1]; this.baseYaw=0; this.basePitch=0; this.baseSet=true; return; } // 첫 이벤트가 기준이 됨
    // v6: 기준을 잡을 때 자이로 자세도 기울기 기준으로 새로 세운다 (드리프트 초기화)
    if(this._gInit){ const gd=gFromEuler(this.alpha,this.beta,this.gamma); this.gyroG=gd.slice(); this.gyroBase=gd.slice(); this.qDevBase=this.qDev.slice(); }
    const oo=this._orientAngle(); this.qNow=this.gyroMode ? camFromG(this.gyroG, oo) : this.qDev;
    this.qBase=this.qNow.slice(); this.gBase=(this.gyroMode ? this.gyroG : gFromEuler(this.alpha,this.beta,this.gamma)).slice();
    this._absBase=null; this._sy=0; this._sp=0; this._absT=performance.now();
    const rel=qMul(qInv(this.gBase), this.gyroMode ? this.gyroG : gFromEuler(this.alpha,this.beta,this.gamma)); this.quat=rel; this.rawQuat=rel; const yp=this.yawPitch?this.yawPitch():{yaw:0,pitch:0}; this.baseYaw=0; this.basePitch=0; this.baseSet=true; this._posture();
  },
  setBase(){
    if(this.desktop||!this.hasHead){ this.dx=0; this.dy=0; this.baseYaw=0; this.basePitch=0; this.baseSet=true; this.qBase=this.qNow.slice(); return; }
    this.recenter();
  },
  enterGyro(){
    if(this.gyroMode) return;
    const oo=this._orientAngle();
    const relOld=this.qBase? qMul(qInv(this.qBase), this.qNow) : [0,0,0,1];
    this.gyroMode=true; this._gInit=true;
    this.qNow=camFromG(this.gyroG, oo);
    // 시점이 튀지 않게: 지금 보던 방향(qRel)은 그대로 두고 기준만 바꾼다
    this.qBase=qNorm(qMul(this.qNow, qInv(relOld)));
    this.gBase=qNorm(qMul(this.gyroG, qInv(relOld)));
    this.quat=relOld; this.rawQuat=relOld; this._posture();
  },
  // v6: 400ms마다 불림 — 좌우(yaw)를 deviceorientation alpha가 못 주면 자이로로 바꾼다
  checkLive(){
    if(this.gyroMode || !this.hasOrient || this.desktop) return;
    if(this.gyroEv<8) return;
    if(this.alphaNull || (this.gyroHead>0.25 && this.alphaTravel<2)) this.enterGyro();
  },
  rel(){ return this.gBase? qMul(qInv(this.gBase), this.gyroMode ? this.gyroG : gFromEuler(this.alpha,this.beta,this.gamma)) : this.qNow; },
  // 라디안. yaw + = 오른쪽, pitch + = 위
  yawPitch(){ return { yaw:this._sy, pitch:this._sp }; },
  rollDeg(){ const r=qRot(this.quat,[1,0,0]); return -Math.asin(clamp(r[1],-1,1))*RAD; },
  rawViewQuat(){ if(this.desktop||!this.hasHead) return qFromYP(this.dx*1.15, -this.dy*0.72); return qFromYP(this._sy, this._sp); },
  viewYP(){ return qYawPitch(this.rawViewQuat()); },
  gunRawYP(){ if(this.desktop||!this.hasHead) return {yaw:0,pitch:0}; return this.yawPitch(); }
};

const VRUI = {
  active:false, screen:null, opts:{}, t:0, baseYaw:0, basePitch:0, cursorAlpha:1, _still:false, uiHidden:false, _aimed:false,
  items:[], focusId:null, dwell:0, lastHoverT:0, scroll:0, maxScroll:0,
  cursor:{x:0,y:0,wx:0,wy:0, usingMouse:false, down:false},
  pointer:{x:0,y:0, movedAt:0, downAt:0, downX:0, downY:0, dragging:false, wheel:0},
  msg:'', msgT:0, drag:false, lastTap:{id:null,t:0},
  lastSelectT:0, preview:false, stereo:false, hack:{},
  meta:{ title:'', sub:'', lines:[], bg:'gallery', anchorYaw:0, anchorPitch:0 },
  overlayOverContent:false, guardUntil:0, lastActT:0, filt:{x:0,y:0,ok:false}, _dwellRef:null, _lastFx:0, _lastFy:0, _stillHist:[], _stillT:0,

  init(){
    if(this._inited) return; this._inited=true;
    const cv=$('cv');
    window.addEventListener('pointermove', e=>{ this.onPointerMove(e); }, {passive:true});
    window.addEventListener('pointerdown', e=>{ this.onPointerDown(e); }, {passive:false});
    window.addEventListener('pointerup', e=>{ this.onPointerUp(e); }, {passive:true});
    window.addEventListener('pointercancel', e=>{ this.onPointerUp(e); }, {passive:true});
    window.addEventListener('wheel', e=>{ this.onWheel(e); }, {passive:false});
    window.addEventListener('contextmenu', e=>{ if(this.active && this.cursor.usingMouse){ e.preventDefault(); this.back(); } });
    window.addEventListener('keydown', e=>{ this.onKey(e); });
  },
  setScreen(name, opts){
    this.active=true; this.screen=name; this.opts=opts||{}; this.t=0;
    if(name!=='pause' && name!=='remote') this.overlayOverContent=false;
    // v5: 화면이 바뀔 때마다 기준 자세를 지금 고개 방향으로 다시 잡는다(qBase = qNow)
    if(window.App && App.resetLookBase) App.resetLookBase();
    const lk=window.App && App.getLook ? App.getLook() : {x:0,y:0};
    this.baseYaw = lk.x + (this.opts.anchorYaw||0); this.basePitch = lk.y + (this.opts.anchorPitch||0);
    this.dwell=0; this.focusId=null; this.focus=null; this.scroll=0; this.lastTap={id:null,t:0}; this._movedSinceScreen=false;
    this.guardUntil=performance.now()+300; this.lastActT=performance.now(); this.filt.ok=false; this._dwellRef=null; this._lastFx=0; this._lastFy=0; this._stillHist=[]; this._stillT=0; this.cursorAlpha=1; this._still=false; this.uiHidden=false; this._aimed=false;
    this.build();
  },
  hide(){ this.active=false; this.screen=null; this.items=[]; this.meta={title:'',sub:'',lines:[],bg:'none'}; },
  toast(m){ this.msg=m; this.msgT=2.2; this.msgUntil=performance.now()+2200; },
  build(){
    const S=this.screen; this.items=[]; this.meta={title:'',sub:'',lines:[],bg:'gallery'};
    if(window.VRSCREENS && VRSCREENS[S]) VRSCREENS[S](this, this.opts);
    this.maxScroll = Math.max(0, (this.meta.contentH||0) - 1);
  },
  add(it){ this.items.push(it); return it; },
  item(id,label,sub,ux,uy,hw,hh,fn,extra){ const it=Object.assign({id,label,sub,ux,uy,hw,hh,onClick:fn}, extra||{}); this.items.push(it); return it; },
  lookToRad(look){ return { x: look.x - this.baseYaw, y: look.y - this.basePitch }; },
  K(W,H){ return (H/2)/0.62; }, // 세로 반시야 0.62rad 기준 메뉴 배치 단위
  // v5: 강제 가로(force-land) 캔버스 좌표 — 캔버스는 W=innerHeight × H=innerWidth
  _local(e){
    const fl=document.body && document.body.classList.contains('force-land');
    let pt = fl ? { x: e.clientY, y: window.innerWidth - e.clientX } : { x: e.clientX, y: e.clientY };
    const A=window.App; if(A && A.zoom && A.zoom!==1){ pt.x = A.W/2 + (pt.x-A.W/2)/A.zoom; pt.y = A.H/2 + (pt.y-A.H/2)/A.zoom; }
    return pt;
  },
  _appWH(){ const A=window.App; return { W:(A&&A.W)||window.innerWidth, H:(A&&A.H)||window.innerHeight }; },
  updateCursor(W, H, look, dt){
    if(this.uiHidden){ this.focusId=null; this.focus=null; this.dwell=0; return; }
    if(this.screen==='safety'){ const rem=Math.max(0,Math.ceil((this.opts.until||0)-performance.now()/1000)); const ready=rem<=0; if(ready!==!!this._safetyReady || (rem!==this._lastRem)){ this._safetyReady=ready; this._lastRem=rem; const fk=this.focusId; this.build(); } }
    const now=performance.now();
    // v19: 고개가 멈춰 있으면 기준 자세를 현재 자세 쪽으로 천천히 끌어와 커서가 화면 가운데로 돌아온다
    { const h=this._stillHist; h.push([now, look.x, look.y]); while(h.length && now-h[0][0]>700) h.shift();
      let still=false;
      if(h.length>6){ let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; for(const e of h){ if(e[1]<x0)x0=e[1]; if(e[1]>x1)x1=e[1]; if(e[2]<y0)y0=e[2]; if(e[2]>y1)y1=e[2]; } still = (x1-x0)<2.6*D2R && (y1-y0)<2.6*D2R; }
      this._still = still;
      // v23: 자동 센터링·자동 페이드 없음. 커서는 두드려서 열 때만 보이고 두드려서 닫는다
      this.cursorAlpha=1;
    }
    // v5: 메뉴는 화면 가운데 고정. 고개 편차(look - base)로 커서가 화면을 가로질러 움직인다
    //     커서만 EMA(τ=80ms) + 0.6° 데드존 · 좌우 ±0.50rad, 상하 ±0.30rad 에서 화면 끝
    const lx0 = look.x - this.baseYaw, ly0 = look.y - this.basePitch;
    let fx=lx0, fy=ly0;
    if(dt>0){ const a=1-Math.exp(-dt/0.20); if(!this.filt.ok){ this.filt.x=lx0; this.filt.y=ly0; this.filt.ok=true; } else { this.filt.x+=(lx0-this.filt.x)*a; this.filt.y+=(ly0-this.filt.y)*a; } fx=this.filt.x; fy=this.filt.y; }
    const r=Math.hypot(fx,fy), dz=1.2*D2R; let ux=fx, uy=fy;
    if(r<dz){ ux=0; uy=0; } else if(r>0){ const k=(r-dz)/r; ux=fx*k; uy=fy*k; }
    const m=this.pointer; const staleM = (now-m.movedAt) > 4000;
    this.cursor.usingMouse = (m.movedAt>0 && !staleM) || this.hack.forceMouse;
    let cx, cy;
    if(this.cursor.usingMouse){ cx = clamp(m.x, 0, W); cy = clamp(m.y, 0, H); }
    else { // v28: 비선형 응답 — 가운데 근처에서 작은 고개 움직임에도 커서가 민감하게 따라온다
      // v34: 선형·완만 — 좌우 26°, 상하 17° 고개 돌리면 화면 끝
      cx = clamp(W/2 + clamp(ux/0.45,-1,1)*(W/2)*0.96, 2, W-2); cy = clamp(H/2 - clamp(uy/0.30,-1,1)*(H/2)*0.96, 2, H-2); }
    this.cursor.x=cx; this.cursor.y=cy; this.cursor.wx=ux; this.cursor.wy=uy;
    // hover 판정 — 그리기와 같은 스크린 좌표(가운데 고정)
    const K=this.K(W,H);
    let f=null;
    for(const it of this.items){
      if(it.hidden) continue;
      if(it.scrollRow!==undefined && (it.scrollRow<this.scroll || it.scrollRow>this.scroll+3)) continue;
      const sx = W/2 + it.ux*K, sy = H/2 - it.uy*K;
      if(cx>=sx-it.hw*K && cx<=sx+it.hw*K && cy>=sy-it.hh*K && cy<=sy+it.hh*K){ f=it; break; }
    }
    const fid=f?f.id:null;
    if(fid!==this.focusId){ this.focusId=fid; this.dwell=0; this.focusT0=now+250; this._dwellRef={x:fx,y:fy}; if(fid) Sfx2.click(); }
    this.focus=f;
    if(fid){
      if(this.cursorAlpha<0.5 || (this.cursor.usingMouse && !this._movedSinceScreen)){ this.dwell=0; }
      else {
        // 응시 리셋: 응시 시작 위치에서 2° 이상 흔들리면(또는 빠르게 돌면) 취소하고 250ms 다시 기다림
        if(this._dwellRef && Math.hypot(fx-this._dwellRef.x, fy-this._dwellRef.y) > 1.2*D2R){ this.dwell=0; this.focusT0=now+250; this._dwellRef={x:fx,y:fy}; }
        const held=(now-(this.focusT0||now))/3000;
        this.dwell=clamp(Math.max(this.dwell,held),0,1);
        if(held>=1){ this.dwell=0; this.focusT0=now+250; this._dwellRef={x:fx,y:fy}; this.select(f); }
      }
    } else { this.dwell=0; this._dwellRef=null; }
    // 7초 무조작 → 콘텐츠 위 오버레이 자동 닫기
    if(Math.hypot(fx-(this._lastFx||0), fy-(this._lastFy||0))>0.02 || this.cursor.usingMouse || m.down){ this._lastFx=fx; this._lastFy=fy; this.lastActT=now; }
    // v23: 무조작 자동 닫기 없음 — 두드려야 닫힌다
  },
  hitAt(W,H,cx,cy){
    const K=this.K(W,H);
    for(const it of this.items){ if(it.hidden) continue; if(it.scrollRow!==undefined && (it.scrollRow<this.scroll || it.scrollRow>this.scroll+3)) continue;
      const sx=W/2+it.ux*K, sy=H/2-it.uy*K; if(cx>=sx-it.hw*K && cx<=sx+it.hw*K && cy>=sy-it.hh*K && cy<=sy+it.hh*K) return it; }
    return null;
  },
  select(it){ if(!it) return; const now=performance.now();
    if(it.dbl){ if(this.lastTap.id===it.id && now-this.lastTap.t<450){ this.lastTap={id:null,t:0}; Sfx2.dwell(); it.onClick(); } else { this.lastTap={id:it.id,t:now}; Sfx2.click(); if(it.onSingle) it.onSingle(); } return; }
    this.lastTap={id:null,t:0}; Sfx2.dwell(); try{ it.onClick(); }catch(e){ console.warn(e); }
  },
  onPointerMove(e){
    if(!this.active && !(window.App && ['player','face','media'].includes(App.mode))) return;
    const m=this.pointer; const pt=this._local(e); m.x=pt.x; m.y=pt.y;
    if(!e.pointerType || e.pointerType==='mouse') m.movedAt=performance.now();
    this._movedSinceScreen=true;
    if(m.down && Math.hypot(pt.x-m.downX, pt.y-m.downY)>10){ m.dragging=true; }
    if(m.dragging && window.App && App.onDragLook){ App.onDragLook(e); }
  },
  onPointerDown(e){
    const m=this.pointer; const pt=this._local(e); m.down=true; m.downAt=performance.now(); m.downX=pt.x; m.downY=pt.y; m.dragging=false;
    if(window.App && App.mode && App.onGamePointer) { if(App.onGamePointer(e)) return; }
  },
  // v5: 콘텐츠(게임·영상) 위에 뜨는 메뉴 오버레이 — 열 때 기준 자세를 다시 잡고 커서를 가운데에서 출발
  toggleContentOverlay(){
    const App=window.App; if(!App || !App.mode) return;
    if(this.active && this.overlayOverContent){ this.closeContentOverlay(); return; }
    if(App.mode==='player'){ const P=App.player; if(!P.item || !P.el) return; P.remote=true; this.overlayOverContent=true; this.stereo=App.useStereo(); this.setScreen('remote'); return; }
    if(App.paused){ try{ App.closePause(); }catch(e){} return; }
    this.overlayOverContent=true; this.stereo=App.useStereo();
    try{ if(App.togglePause) App.togglePause(); }catch(e){}
  },
  closeContentOverlay(){
    const App=window.App; this.overlayOverContent=false;
    if(App && App.mode==='player'){ App.player.remote=false; App.player._downSince=0; this.hide(); this.active=false; return; }
    if(App && App.paused){ try{ App.closePause(); }catch(e){} return; }
    this.hide(); this.active=false;
  },
  onPointerUp(e){
    const m=this.pointer; const wasDrag=m.dragging; const now=performance.now();
    m.down=false; m.dragging=false;
    if(wasDrag) return;
    const App=window.App; const mode=App && App.mode;
    const wh=this._appWH(); const eyeW=this.stereo? wh.W/2 : wh.W;
    // 콘텐츠 위 오버레이: 탭 = 커서 위치 클릭(터치 좌표 아님 — 고글 버튼은 늘 같은 자리를 찍으므로) / 빈 곳이면 닫기
    if(this.active && this.overlayOverContent){
      if(now < this.guardUntil) return;
      let it=null;
      if(this.cursor.usingMouse){ const pt=this._local(e); const px=(this.stereo && pt.x>=eyeW)? pt.x-eyeW : pt.x; it=this.hitAt(eyeW, wh.H, px, pt.y); }
      else it=this.hitAt(eyeW, wh.H, this.cursor.x, this.cursor.y);
      if(it){ this.dwell=0; this.select(it); } else this.closeContentOverlay();
      return;
    }
    // 게임 중: 한 번 누르기 = 게임 동작(발사·펀치 등, 왼쪽 위 모서리 = 일시정지) · 길게(0.55초) 누르기 = 메뉴 오버레이
    if(App && mode && ['boxing','saber','shoot','exercise','walk','hit','course','goggle','gun','ar'].includes(mode)){
      if(now-(m.downAt||now) >= 550){ this.toggleContentOverlay(); return; }
      if(App.onGamePointerUp && App.onGamePointerUp(e)) return;
      return;
    }
    if(App && mode==='player'){ if(now < this.guardUntil) return; this.toggleContentOverlay(); return; }
    if(App && App.onGamePointerUp && App.onGamePointerUp(e)) return;
    if(this.active){
      // v21: 화면 두드리기 = 메뉴와 커서 보이기 ↔ 감추기 토글 (항목 위를 치면 선택)
      this.toggleHidden(); return;
    }
  },
  // v23: 두드림(고글 앞판 충격) = 메뉴·커서 보이기 ↔ 감추기
  onKnock(){
    const now=performance.now(); const App=window.App; const mode=App && App.mode;
    if(now<this.guardUntil) return;
    if(this.overlayOverContent){ this.closeContentOverlay(); return; }
    if(mode && ['boxing','saber','shoot','exercise','walk','hit','course','goggle','gun','ar','player'].includes(mode)){ this.toggleContentOverlay(); return; }
    if(this.active) this.toggleHidden();
  },
  toggleHidden(){
    const now=performance.now();
    if(this.uiHidden){ this.uiHidden=false; const lk=(window.App&&App.getLook)?App.getLook():{x:0,y:0}; this.baseYaw=lk.x; this.basePitch=lk.y; this.filt.ok=false; this._stillHist=[]; this.cursorAlpha=1; this.guardUntil=now+350; Sfx2.click(); }
    else { this.uiHidden=true; this.focusId=null; this.focus=null; this.dwell=0; Sfx2.back(); }
  },
  onWheel(e){
    if(!this.active && !(window.App && App.mode==='player')) return;
    e.preventDefault(); this.scroll = clamp(this.scroll + (e.deltaY>0?1:-1), 0, this.maxScroll);
    if(window.App && App.onWheelExtra) App.onWheelExtra(e);
  },
  back(){
    if(!this.active) return;
    if(this.screen!=='home'){ Sfx2.back(); this.setScreen(this.opts.back||'home'); }
  },
  onKey(e){
    const dbg = window.App && App.debug;
    if(e.key==='Escape'){ if(this.active) this.back(); else if(window.App&&App.mode&&App.togglePause) App.togglePause(); return; }
    if(!dbg) return;
    if(this.active){
      if(e.key==='ArrowDown'){ e.preventDefault(); this.scroll=clamp(this.scroll+1,0,this.maxScroll); }
      else if(e.key==='ArrowUp'){ e.preventDefault(); this.scroll=clamp(this.scroll-1,0,this.maxScroll); }
      else if(e.key==='Enter' && this.focus){ this.select(this.focus); }
    }
  }
};
window.VRUI = VRUI;
