// The hero's 3D week: every meeting of the current timetable as a ceramic-capped acrylic slab on a machined floating board.
// Scrolling down, the board comes forward, turns flat and lands exactly on the planner's week grid, which then
// takes over; scrolling back up lifts it into the hero again. Phones (agenda layout) tilt it away instead.
// app.js publishes window.weekModel and fires `weekmodel`; with no meetings yet, a chrome sample week stands in.
// Build (three is tree-shaken into one file):
//   npm i three@0.186.1 esbuild
//   npx esbuild src/week3d.js --bundle --minify --format=esm --legal-comments=eof --outfile=assets/week3d.js
import {
 AdditiveBlending, BackSide, BoxGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight,
 ExtrudeGeometry, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh,
 MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, NormalBlending, NoToneMapping, PCFShadowMap,
 PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Plane, Quaternion, Raycaster, RepeatWrapping,
 SRGBColorSpace, Scene, ShaderChunk, ShadowMaterial, Shape, SphereGeometry, Vector2, Vector3, Vector4, WebGLRenderer
} from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

const canvas=document.getElementById('week3d'),stage=canvas.parentElement,hero=document.querySelector('.hero'),tip=document.getElementById('heroTip');
const planner=document.getElementById('planner'),calendarWrap=document.getElementById('calendarWrap'),emptyState=document.getElementById('emptyState');
// A 1px marker just above the docking point (placed by measure): it comes into view the moment the page scrolls back up
// off the docked planner, which wakes the sleeping week without a scroll listener.
const dockMark=Object.assign(document.createElement('div'),{className:'dock-mark'});
document.body.append(dockMark);
const root=document.documentElement,reduce=matchMedia('(prefers-reduced-motion: reduce)'),coarse=matchMedia('(pointer: coarse)'),grid=matchMedia('(min-width: 861px)');
const EASE=getComputedStyle(root).getPropertyValue('--ease').trim()||'cubic-bezier(.23,1,.32,1)';
const ac=new AbortController(),sig={signal:ac.signal},observers=[];
let domEpoch=0,contextLost=false,lastCursor='';
const bumpDom=()=>{domEpoch++;};
const DAYS=['Δευτέρα','Τρίτη','Τετάρτη','Πέμπτη','Παρασκευή'];
// Board metrics in world units: day grid width, gap between days, one hour, time axis band, day label band, outer pad, thickness.
const GRID=7.6,GAP=.06,HOUR=.46,AXIS=.82,HEAD=1.10,PAD=.26,BOARD=.24;
// Camera framing knob: how much of the target box the board's radius may fill.
const FIT=.75;
// Phones: the board's share of the viewport width, the shrink that leaves room for the perspective's near corners, and
// the height the slabs rise above the board.
const PHONE_WIDTH=.92,PHONE_FIT=.98,SLAB=.5;
// The hero pose (radians): the camera's azimuth and elevation around the board at rest.
const HERO_AZ=-.50,HERO_EL=.64;
// Shared scratch math objects (zero-GC across geometry, physics, picking, and camera framing).
const UP=new Vector3(0,1,0),v1=new Vector3(),v2=new Vector3(),v3=new Vector3(),v4=new Vector3(),v5=new Vector3(),q1=new Quaternion(),q2=new Quaternion(),m4=new Matrix4();
const sw1=new Vector3(),sw2=new Vector3(),sw3=new Vector3(),swq=new Quaternion();
const BLACK=new Color('#000000'),PINK=new Color('#ff4fa8'),CHROME_HOVER=new Color('#cfd6e4');
const quadBuf=new Float32Array(8),bufA=new Float32Array(24),bufB=new Float32Array(24);
const airList=[],floorList=[],pickList=[],hitOut=[];
// Shared pre-allocated analytical RTAO & GI radiosity state (zero GC per frame).
const MAX_GI=32;
const invWeekMatrix=new Matrix4(),giKeyDir=new Vector3(-7,13,-6).normalize();
const giBoxArr=Array.from({length:MAX_GI},()=>new Vector4());
const giColArr=Array.from({length:MAX_GI},()=>new Vector4());
const giMetaArr=Array.from({length:MAX_GI},()=>new Vector4());
const giParams=new Vector4();
let giEnabled=true;
const giShared={
 uInvWeekMatrix:{value:invWeekMatrix},
 uGiBox:{value:giBoxArr},
 uGiCol:{value:giColArr},
 uGiMeta:{value:giMetaArr},
 uGiKeyDir:{value:giKeyDir},
 uGiParams:{value:giParams},
 uGiDark:{value:0},
 uGiCount:{value:0},
 uGiStrength:{value:1}
};
const GI_GLSL=`#define MAX_GI ${MAX_GI}
uniform mat4 uInvWeekMatrix;
uniform vec4 uGiBox[MAX_GI];
uniform vec4 uGiCol[MAX_GI];
uniform vec4 uGiMeta[MAX_GI];
uniform vec3 uGiKeyDir;
uniform vec4 uGiParams;
uniform float uGiDark;
uniform int uGiCount;
uniform float uGiStrength;
vec3 sdRoundBoxGrad(vec2 p,vec2 b,float r){
 vec2 cr=max(b-vec2(r),vec2(0.001));
 vec2 s=vec2(p.x<0.0?-1.0:1.0,p.y<0.0?-1.0:1.0);
 vec2 q=abs(p)-cr;
 vec2 qp=max(q,0.0);
 float l=length(qp);
 float d=l+min(max(q.x,q.y),0.0)-r;
 vec2 g=l>1e-5?qp/l:(q.x>q.y?vec2(1.0,0.0):vec2(0.0,1.0));
 return vec3(d,g*s);
}`;
function syncGiTheme(){
 if(pal.dark){giParams.set(.62,.72,.14,.28);giShared.uGiDark.value=1;}
 else{giParams.set(.48,.56,.22,.08);giShared.uGiDark.value=0;}
}
function packGi(now,calm,pulse){
 invWeekMatrix.copy(week.matrixWorld).invert();
 giKeyDir.copy(key.position).transformDirection(invWeekMatrix).normalize();
 giShared.uGiStrength.value=giEnabled?calm:0;
 let n=0;
 const breathMod=1.45+.30*breath;
 const sr=pal.dark?.45:.68,sg=pal.dark?.49:.72,sb=pal.dark?.56:.78;
 for(const slab of slabs.values()){
  const yBase=slab.mesh.position.y;
  const selfU=slab.mesh.material.userData.selfIdx;
  if(slab.air||slab.dealt||now<slab.start||!slab.mesh.visible||yBase>1.8||n>=MAX_GI){
   if(selfU)selfU.value=-1;
   continue;
  }
  giBoxArr[n].set(slab.mesh.position.x,slab.mesh.position.z,slab.w*.5,slab.d*.5);
  let cr,cg,cb,boost;
  if(slab.e.sample){
   cr=sr;cg=sg;cb=sb;boost=.85;
  }else if(slab.glow){
   cr=lerp(slab.base.r,PINK.r,.52)*breathMod;
   cg=lerp(slab.base.g,PINK.g,.52)*breathMod;
   cb=lerp(slab.base.b,PINK.b,.52)*breathMod;
   boost=1.4;
  }else if(slab.e.conflict){
   const k=.45*pulse,m=1+.45*pulse;
   cr=lerp(slab.base.r,danger.r,k)*m;
   cg=lerp(slab.base.g,danger.g,k)*m;
   cb=lerp(slab.base.b,danger.b,k)*m;
   boost=1.15;
  }else{
   cr=slab.base.r;cg=slab.base.g;cb=slab.base.b;boost=1;
  }
  giColArr[n].set(cr,cg,cb,1);
  giMetaArr[n].set(slab.h,yBase,boost,slab.e.review?.66:1);
  if(selfU)selfU.value=n;
  n++;
 }
 giShared.uGiCount.value=n;
}
// A sample week shown before any course is chosen; rendered as chrome so it never reads as real data.
const SAMPLE=[[0,540,660],[0,720,840],[1,600,780],[1,900,1020],[2,540,720],[2,780,840],[2,1020,1140],[3,660,780],[3,960,1140],[4,600,720],[4,840,960]]
 .map(([day,start,end],i)=>({id:'sample'+i,day,start,end,lane:0,lanes:1,ects:3+(i*3)%7,sample:true}));

const renderer=new WebGLRenderer({canvas,alpha:true,antialias:devicePixelRatio<2});
renderer.setClearColor(0,0);
// Production setting: reading shader logs forces every compile to finish synchronously on the main thread.
renderer.debug.checkShaderErrors=false;
// No tone curve: the light is set so a tile's lit top comes out at its own colour, which any curve would shift.
renderer.toneMapping=NoToneMapping;
renderer.shadowMap.enabled=true;
// PCF by name: three 0.186 dropped PCFSoftShadowMap and swaps PCF in at the first shadow pass, which would make every
// shader compiled ahead of time (see the startup below) compile again, synchronously, in the first frames.
renderer.shadowMap.type=PCFShadowMap;
let pixelRatio=Math.min(devicePixelRatio,coarse.matches?1.5:1.75);
renderer.setPixelRatio(pixelRatio);
let shadowTier=coarse.matches||innerWidth<=900?1:2;
const shadowRes=()=>shadowTier>=2?2048:1024;

// Lens (vertical field of view, degrees): wide in the hero, so the near slabs loom and the far ones fall away, closing
// to a long lens as the board lands flat on the planner. The camera backs off as the lens closes (a dolly zoom), so
// the board keeps its size while its depth drains out. All framing is measured at the landing lens.
const LENS=[36,24],LAND=Math.tan(LENS[1]*Math.PI/360);
const scene=new Scene(),camera=new PerspectiveCamera(LENS[0],1,.5,200),week=new Group();
// The studio reflection is baked once at startup (see start below); the generator and room are freed after.
// The bake's shaders (the room, its background, the blur and the GGX filter) first compile in parallel, so the bake
// itself only renders instead of stalling the page on each compile. This reaches into PMREMGenerator internals
// (three 0.186.1; recheck on upgrade): the targets and filter materials are made up front, in the render state the
// bake uses (a half-float target, no tone mapping), and the bake then reuses them.
// The bake's cube face size: sharp enough for the chrome tiles to mirror the cards.
const ENV=512;
async function environment(){
 const pmrem=new PMREMGenerator(renderer),room=new RoomEnvironment(),eye=new PerspectiveCamera(90,1,.1,100),tone=renderer.toneMapping;
 const extras=[];
 const addExtra=m=>{room.add(m);extras.push(m);return m;};
 // Architectural softbox gradient texture (smooth luminance roll-off so chrome bevels catch liquid ribbons, never flat clipped boxes).
 const sCanvas=document.createElement('canvas');
 sCanvas.width=64;sCanvas.height=64;
 const sg=sCanvas.getContext('2d');
 const sGrad=sg.createRadialGradient(32,32,2,32,32,32);
 sGrad.addColorStop(0,'#ffffff');sGrad.addColorStop(.45,'#f4f7fc');sGrad.addColorStop(.82,'#50545e');sGrad.addColorStop(1,'#000000');
 sg.fillStyle=sGrad;sg.fillRect(0,0,64,64);
 const softTex=new CanvasTexture(sCanvas);softTex.colorSpace=SRGBColorSpace;
 // Studio softboxes: offset overhead ribbon (prevents flat-white clipping on horizontal chrome tops) + sculpted side kickers.
 const card=(color,power,x,y,z,w,h,d)=>{
  const m=new Mesh(new BoxGeometry(w,h,d),new MeshBasicMaterial({map:softTex,color:new Color(color).multiplyScalar(power)}));
  m.position.set(x,y,z);return addExtra(m);
 };
 card('#f8faff',6.8,-1.4,13.4,-5.2,14.5,.1,1.15);
 card('#ffffff',7.5,4.6,11.6,4.2,9.0,.1,.75);
 card('#ffffff',22,-9.6,5.8,-8.0,.35,10.2,.12);
 card('#ffffff',13,9.8,3.8,8.4,.4,7.2,.12);
 card('#ffffff',9.5,0,8.6,-9.6,11.5,.4,.12);
 card('#eef2f9',6.0,-10.6,2.4,3.6,.28,5.2,.1);
 // Neutral dark negative-fill gobos flanking the hero bevel angles + low horizon skirt for high-contrast bevel modeling.
 const gobo=(x,y,z,w,h,d)=>{
  const m=new Mesh(new BoxGeometry(w,h,d),new MeshBasicMaterial({color:'#050608'}));
  m.position.set(x,y,z);m.lookAt(0,y,0);return addExtra(m);
 };
 gobo(-11.2,4,9.2,10.5,9.5,.2);
 gobo(11.8,3,-7.2,10.5,9.5,.2);
 const skirt=new Mesh(new CylinderGeometry(16,16,3.8,24,1,true),new MeshBasicMaterial({color:'#050608',side:BackSide}));
 skirt.position.set(0,-1.3,0);addExtra(skirt);
 pmrem._setSize(ENV);
 const target=pmrem._allocateTargets(),plane=pmrem._lodMeshes[0].geometry;
 const box=pmrem._backgroundBox=new Mesh(new BoxGeometry(),new MeshBasicMaterial({name:'PMREM.Background',side:BackSide,depthWrite:false,depthTest:false}));
 renderer.setRenderTarget(target);renderer.toneMapping=NoToneMapping;
 const ready=[room,box,new Mesh(plane,pmrem._blurMaterial),new Mesh(plane,pmrem._ggxMaterial)].map(o=>renderer.compileAsync(o,eye));
 renderer.setRenderTarget(null);renderer.toneMapping=tone;
 await Promise.all(ready);
 target.dispose();
 scene.environment=pmrem.fromScene(room,.04,.1,100,{size:ENV}).texture;
 for(const m of extras){m.geometry.dispose();m.material.dispose();}
 softTex.dispose();sCanvas.width=sCanvas.height=0;
 room.dispose();pmrem.dispose();
}
// Product-shot light, all of it white so the course colours read as they do in the planner: one key from the upper
// left with a soft but defined shadow shades slab sides against their tops, a rim from behind draws the edges.
const key=new DirectionalLight('#ffffff',1.75);
key.position.set(-7,13,-6);
key.castShadow=true;
key.shadow.mapSize.set(shadowRes(),shadowRes());
key.shadow.radius=5;
key.shadow.bias=-.0003;
key.shadow.normalBias=.015;
const rim=new DirectionalLight('#ffffff',.42);
rim.position.set(7,5,-10);
const fill=new HemisphereLight('#ffffff','#8c8c8c',.22);
// A small key under the cursor: it hovers over the board where the pointer points and sweeps specular across bevels.
// Kept in the scene at zero intensity (adding or removing lights later recompiles every material) and casts no shadow.
const spot=new PointLight('#ffffff',0,5.8,2);
// The lamp inside the "now" slab: a pink-tinted point light just above it that colours its neighbours (see glow). Zero
// intensity when nothing is lit, for the same reason as the cursor light; it casts no shadow.
const lamp=new PointLight('#ff4fa8',0,3.6,2);
// The board stands on the page as on a desk: the floor (the page's own ground, so it only draws the key's shadow) lies
// just under it, and `ground` (see drawGround) lays a soft pool of light, a large soft shadow and a contact shadow there.
const floor=new Mesh(new PlaneGeometry(80,80),new ShadowMaterial({opacity:.2}));
floor.rotation.x=-Math.PI/2;
floor.position.y=-BOARD-.12;
floor.receiveShadow=true;
const ground=new Mesh(new PlaneGeometry(1,1),new MeshBasicMaterial({transparent:true,depthWrite:false,toneMapped:false}));
ground.rotation.x=-Math.PI/2;
ground.renderOrder=-1;
// Tiles off the board (flung by a hard spin, or thrown to the sky on the way back up from the planner) live in `air`.
// "Spinning the board" really swings the camera round a still board, so `air` turns with the camera's azimuth: a free
// tile then moves, and rests, in the viewer's frame, over a studio floor that stays still while the board spins.
const air=new Group();
week.add(lamp);
scene.add(key,key.target,rim,fill,spot,floor,ground,week,air);

// Procedural shared textures (created lazily once, disposed on webglcontextlost).
let brushedRoughTex=null,brushedBumpTex=null,auraTex=null;
function ensureBrushedTextures(){
 if(brushedRoughTex&&brushedBumpTex)return;
 const S=256,cR=document.createElement('canvas'),cB=document.createElement('canvas');
 cR.width=cR.height=cB.width=cB.height=S;
 const gR=cR.getContext('2d'),gB=cB.getContext('2d');
 const imR=gR.createImageData(S,S),imB=gB.createImageData(S,S),dR=imR.data,dB=imB.data;
 // Deterministic seamless horizontal brushed anodized grain + fine micro-speckle.
 const rowBase=new Float32Array(S);
 let seed=1337;
 const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 for(let y=0;y<S;y++)rowBase[y]=(rand()-.5)*.38;
 for(let y=0;y<S;y++){
  const streak=rowBase[y];
  for(let x=0;x<S;x++){
   const wave=Math.sin(x/S*Math.PI*2+y*.73)*.065+Math.sin(x/S*Math.PI*4-y*1.31)*.04;
   const micro=(rand()-.5)*.11;
   const rVal=Math.max(0,Math.min(255,Math.round(202+(streak+wave+micro)*108)));
   const bVal=Math.max(0,Math.min(255,Math.round(128+(streak*1.25+wave*.85+micro*1.15)*132)));
   const idx=(y*S+x)*4;
   dR[idx]=dR[idx+1]=dR[idx+2]=rVal;dR[idx+3]=255;
   dB[idx]=dB[idx+1]=dB[idx+2]=bVal;dB[idx+3]=255;
  }
 }
 gR.putImageData(imR,0,0);gB.putImageData(imB,0,0);
 brushedRoughTex=release(new CanvasTexture(cR));
 brushedBumpTex=release(new CanvasTexture(cB));
 brushedRoughTex.wrapS=brushedRoughTex.wrapT=brushedBumpTex.wrapS=brushedBumpTex.wrapT=RepeatWrapping;
 brushedRoughTex.repeat.set(3.5,2.8);brushedBumpTex.repeat.set(3.5,2.8);
 brushedRoughTex.anisotropy=brushedBumpTex.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
}
function ensureAuraTexture(){
 if(auraTex)return auraTex;
 const S=128,c=document.createElement('canvas');
 c.width=c.height=S;
 const g=c.getContext('2d');
 // Soft rounded-rect falloff rendered pure white into alpha via off-canvas shadowBlur so tinting produces clean shadows or neon pools.
 g.save();
 g.shadowColor='#ffffff';
 g.shadowBlur=22;
 g.shadowOffsetX=S*2;
 g.shadowOffsetY=0;
 g.fillStyle='#ffffff';
 g.beginPath();g.roundRect(24-S*2,24,80,80,22);g.fill();
 g.shadowBlur=10;
 g.beginPath();g.roundRect(26-S*2,26,76,76,20);g.fill();
 g.restore();
 auraTex=release(new CanvasTexture(c));
 return auraTex;
}

// Per-slab / scene refcounted caches.
let pal=palette(),danger=new Color(pal.danger),size={w:9,d:7},hours={min:-1,max:-1};
let board=null,labels=null,insetBed=null,bolts=null,boltPins=null,feet=null,underside=null;
const slabs=new Map(),dying=new Set(),geometries=new Map();

// Live 3D now-beam synced from #calendar .now-line: luminous optical-fiber trace + raised divider beacon + active slab status jewel.
const nowGroup=new Group();
nowGroup.visible=false;
const nowSpanW=(GRID-4*GAP)/5;
const nowBar=new Mesh(new BoxGeometry(nowSpanW,.016,.028),new MeshBasicMaterial({color:pal.accent,toneMapped:false,transparent:true,depthWrite:false,opacity:0}));
nowBar.position.y=.017;
const nowTrace=new Mesh(new BoxGeometry(GRID,.007,.012),new MeshBasicMaterial({color:pal.accent,toneMapped:false,transparent:true,depthWrite:false,opacity:0}));
nowTrace.position.y=.011;
const nowBead=new Mesh(new SphereGeometry(.048,18,14),new MeshBasicMaterial({color:pal.accent,toneMapped:false,transparent:true,depthWrite:false,opacity:0}));
nowBead.position.set(-(nowSpanW+GAP)/2,.062,0);
const nowTickR=new Mesh(new BoxGeometry(.026,.038,.076),new MeshBasicMaterial({color:pal.accent,toneMapped:false,transparent:true,depthWrite:false,opacity:0}));
nowTickR.position.set((nowSpanW+GAP)/2,.034,0);
const nowDisc=new Mesh(new PlaneGeometry(.36,.36),new MeshBasicMaterial({map:ensureAuraTexture(),color:pal.accent,toneMapped:false,transparent:true,depthWrite:false,opacity:0,blending:pal.dark?AdditiveBlending:NormalBlending}));
nowDisc.rotation.x=-Math.PI/2;
nowDisc.position.set(-(nowSpanW+GAP)/2,.008,0);
nowGroup.add(nowTrace,nowBar,nowBead,nowTickR,nowDisc);
week.add(nowGroup);
// Machined capsule LED status jewel mounted flush in a dark anodized bezel collar on the live "Now" slab's top-right corner.
function pillGeo(len,wid,ht,bevel=.004){
 const hw=len*.5-wid*.5,r=wid*.5,s=new Shape();
 s.absarc(-hw,0,r,Math.PI*.5,Math.PI*1.5,false);
 s.absarc(hw,0,r,-Math.PI*.5,Math.PI*.5,false);
 const g=new ExtrudeGeometry(s,{depth:Math.max(.002,ht-bevel),bevelEnabled:true,bevelThickness:bevel,bevelSize:bevel,bevelSegments:3,curveSegments:10});
 g.rotateX(-Math.PI/2);
 return g;
}
const nowPip=new Mesh(pillGeo(.17,.040,.012,.003),new MeshBasicMaterial({color:pal.accent,toneMapped:false,transparent:true,depthWrite:false,opacity:0}));
nowPip.visible=false;
nowPip.renderOrder=2;
const nowPipBezel=new Mesh(pillGeo(.196,.064,.008,.002),new MeshStandardMaterial({color:pal.dark?'#14161c':'#242730',metalness:.72,roughness:.36,transparent:true,depthWrite:false,opacity:0}));
nowPipBezel.position.y=-.003;
nowPipBezel.renderOrder=1;
const nowPipHalo=new Mesh(new PlaneGeometry(.32,.16),new MeshBasicMaterial({map:ensureAuraTexture(),color:pal.accent,toneMapped:false,transparent:true,depthWrite:false,opacity:0,blending:pal.dark?AdditiveBlending:NormalBlending}));
nowPipHalo.rotation.x=-Math.PI/2;
nowPipHalo.position.y=-.001;
nowPipHalo.renderOrder=1;
nowPip.add(nowPipBezel,nowPipHalo);
const nowState={visible:false,pct:.5,day:-1};

// Global diagonal glint wave (arrival finish, double-click reset, empty-week chrome wave).
const glint={active:false,t0:0,dur:.85,pos:-20};
let introGlintPending=!reduce.matches,lastChromeWave=0;
function triggerGlint(now=performance.now()){
 if(reduce.matches)return;
 glint.active=true;glint.t0=now;glint.pos=-7.5;
}

// Coupled domino impact ripple ring buffer (zero GC, 8 slots).
const RIPPLE_COUNT=8,RIPPLE_SPEED=8.5;
const ripples=Array.from({length:RIPPLE_COUNT},()=>({x:0,z:0,t0:-10,prevR:0,str:0}));
let rippleIdx=0;
function emitRipple(x,z,str=1,t=performance.now()/1000){
 if(reduce.matches)return;
 const r=ripples[rippleIdx];
 r.x=x;r.z=z;r.t0=t;r.prevR=0;r.str=str;
 rippleIdx=(rippleIdx+1)&(RIPPLE_COUNT-1);
}

// `dolly` brings the board in from deep in the studio on load, a little past its mark and back; `field` is how far the
// pointer's pull on the slabs is switched on.
const springs={intro:{x:reduce.matches?1:0,v:0},dolly:{x:reduce.matches?1:0,v:0},cx:{x:0,v:0},cy:{x:0,v:0},push:{x:0,v:0},field:{x:0,v:0},lx:{x:0,v:0},lz:{x:0,v:0}};
// Where the pointer's ray meets the board's top, in the board's own coordinates.
const field={x:0,z:0,on:false};
// The choreography follows the scroll on a critically damped spring instead of 1:1: `shown` is the progress the board,
// camera and tiles act on.
const shown={x:0,v:0};
let handover=0,handed=true;
const travel=()=>Math.max(progress(),shown.x);
let pointer={x:0,y:0,cx:0,cy:0,inside:false,dirty:false,type:'mouse'},hovered=null,raf=0,last=0,live=false,firstBuild=true;
const ray=new Raycaster(),ndc=new Vector2();
let view={w:1,h:1,dist:30,ox:0,oy:0},dock=1,docked=false,stageOp=-1,targetEl=null,targetKey='',clip='',mask='';
const sidebar=document.getElementById('courseSidebar'),drawer=matchMedia('(max-width: 1180px)');
const copy=hero.querySelector('.hero-copy');
const copyCache={epoch:-1,opacity:1,title:[],low:[],all:[]};
const heroRectCache={epoch:-1,rect:null},canvasRectCache={epoch:-1,rect:null};
const gridRectCache={epoch:-1,rect:null,cols:null};
const clipCache={epoch:-1,plannerTop:0,el:null,elTop:0,sidebarRect:null};
const getCanvasRect=()=>{if(canvasRectCache.epoch!==domEpoch||!canvasRectCache.rect){canvasRectCache.rect=canvas.getBoundingClientRect();canvasRectCache.epoch=domEpoch;}return canvasRectCache.rect;};

// Zero-allocation polygon clipping for clearance().
function clipPoly(src,srcLen,dst,axis,lo){
 // Clip against >= lo into dst.
 let n=0;
 for(let i=0;i<srcLen;i++){
  const ax=src[i*2],ay=src[i*2+1],j=(i+1)%srcLen,bx=src[j*2],by=src[j*2+1];
  const av=axis===0?ax:ay,bv=axis===0?bx:by,ia=av>=lo,ib=bv>=lo;
  if(ia){dst[n*2]=ax;dst[n*2+1]=ay;n++;}
  if(ia!==ib){const k=(lo-av)/(bv-av);dst[n*2]=ax+(bx-ax)*k;dst[n*2+1]=ay+(by-ay)*k;n++;}
 }
 // Clip against <= hi back into src? Use a dedicated caller swap so we pass src/dst cleanly.
 return n;
}
function clipPolyHi(src,srcLen,dst,axis,hi){
 let n=0;
 for(let i=0;i<srcLen;i++){
  const ax=src[i*2],ay=src[i*2+1],j=(i+1)%srcLen,bx=src[j*2],by=src[j*2+1];
  const av=axis===0?ax:ay,bv=axis===0?bx:by,ia=av<=hi,ib=bv<=hi;
  if(ia){dst[n*2]=ax;dst[n*2+1]=ay;n++;}
  if(ia!==ib){const k=(hi-av)/(bv-av);dst[n*2]=ax+(bx-ax)*k;dst[n*2+1]=ay+(by-ay)*k;n++;}
 }
 return n;
}
function clipBand(axis,lo,hi){
 const n1=clipPoly(quadBuf,4,bufA,axis,lo);
 if(!n1)return 0;
 return clipPolyHi(bufA,n1,bufB,axis,hi);
}
// Keep the copy in front at any orbit or zoom: project the board's outline and pan the camera just enough that it
// never enters the copy (right of each of its parts on wide screens, above the facts and the button on phones).
function clearance(){
 if(copyCache.epoch!==domEpoch){
  copyCache.opacity=parseFloat(getComputedStyle(copy).opacity);
  const title=[],low=[],all=[];
  for(const el of copy.querySelectorAll('.line>span,.hero-sub,.next-card,.hero-cta')){
   const b=el.getBoundingClientRect();
   if(!b.width&&!b.height)continue;
   if(el.matches('.line>span'))title.push(b);else low.push(b);
   all.push(b);
  }
  copyCache.title=title;copyCache.low=low;copyCache.all=all;
  copyCache.epoch=domEpoch;
 }
 if(copyCache.opacity<=.05)return 0;
 week.updateMatrixWorld();camera.updateMatrixWorld();
 const hw=size.w*.5+.15,hd=size.d*.5+.15;
 for(let i=0;i<4;i++){
  const sx=i===1||i===2?1:-1,sz=i>=2?1:-1;
  v1.set(sx*hw,-BOARD*.5,sz*hd).applyMatrix4(week.matrixWorld).project(camera);
  quadBuf[i*2]=(v1.x+1)*.5*view.w;
  quadBuf[i*2+1]=(1-v1.y)*.5*view.h;
 }
 if(view.stacked){
  const low=copyCache.low,title=copyCache.title;
  if(!low.length)return 0;
  let loX=Infinity,hiX=-Infinity,lowTop=Infinity;
  for(let i=0;i<low.length;i++){const b=low[i];if(b.left<loX)loX=b.left;if(b.right>hiX)hiX=b.right;if(b.top<lowTop)lowTop=b.top;}
  const nLow=clipBand(0,loX,hiX);
  if(!nLow)return 0;
  let bandMaxY=-Infinity;
  for(let i=0;i<nLow;i++){const y=bufB[i*2+1];if(y>bandMaxY)bandMaxY=y;}
  let room=Infinity;
  if(title.length){
   let tLoX=Infinity,tHiX=-Infinity,tMaxB=-Infinity;
   for(let i=0;i<title.length;i++){const b=title[i];if(b.left<tLoX)tLoX=b.left;if(b.right>tHiX)tHiX=b.right;if(b.bottom>tMaxB)tMaxB=b.bottom;}
   const nT=clipBand(0,tLoX,tHiX);
   if(nT){
    let minY=Infinity;
    for(let i=0;i<nT;i++){const y=bufB[i*2+1];if(y<minY)minY=y;}
    room=Math.max(0,minY-tMaxB-8);
   }
  }
  return Math.min(room,Math.max(0,bandMaxY-(lowTop-12)));
 }
 const boxes=copyCache.all;
 let need=0;
 for(let i=0;i<boxes.length;i++){
  const b=boxes[i],n=clipBand(1,b.top,b.bottom);
  if(!n)continue;
  let minX=Infinity;
  for(let j=0;j<n;j++){const x=bufB[j*2];if(x<minX)minX=x;}
  const push=b.right+18-minX;
  if(push>need)need=push;
 }
 return need;
}
// Free view: drag the hero board to orbit it (pinch or Ctrl+wheel zooms), double-click to reset. It glides home as soon
// as the page scrolls, so the landing on the planner always starts from the hero pose. Offsets from the hero pose:
const orbit={yaw:{x:0,v:0},pitch:{x:0,v:0},zoom:{x:1,v:0},aim:{yaw:0,pitch:0,zoom:1},drag:null,home:false};
const FREE=.002;
const PITCH=[-.4,.86],ZOOM=[.8,1.6];
const clampPitch=x=>Math.min(PITCH[1],Math.max(PITCH[0],x));
const STRETCH=.1,rubber=x=>x<PITCH[0]?PITCH[0]-STRETCH*(1-1/((PITCH[0]-x)/STRETCH+1)):x>PITCH[1]?PITCH[1]+STRETCH*(1-1/((x-PITCH[1])/STRETCH+1)):x;
const unrubber=x=>{
 if(x<PITCH[0]){const d=Math.min(STRETCH-1e-4,PITCH[0]-x);return PITCH[0]-STRETCH*d/(STRETCH-d);}
 if(x>PITCH[1]){const d=Math.min(STRETCH-1e-4,x-PITCH[1]);return PITCH[1]+STRETCH*d/(STRETCH-d);}
 return x;
};
// Physical feel: the board lifts while held and drops back with a bounce, banks into its spin and nods with its tilt.
// It also gives under every landing: `thud` is the dip, and the same blow tips it toward the slot that took it.
const feel={lift:{x:0,v:0},bank:{x:0,v:0},nod:{x:0,v:0},thud:{x:0,v:0}};
function thud(slab){
 if(reduce.matches)return;
 const blow=.5+slab.h;
 feel.thud.v-=.9*blow;feel.nod.v+=slab.home.z*.05*blow;feel.bank.v-=slab.home.x*.05*blow;
}
let suppressClick=false,down=null;

function palette(){
 const dark=root.dataset.theme==='dark';
 return{
  dark,
  board:dark?'#181a1f':'#eff1f5',
  inset:dark?'#0f1115':'#e2e5ec',
  bolt:dark?'#5c6270':'#a8b0be',
  boltPin:dark?'#0c0d10':'#767d8c',
  foot:dark?'#121318':'#c2c7d0',
  under:dark?'#20232a':'#dfe3ea',
  ink:dark?'#f2f2f2':'#0e0e0e',
  accent:dark?'#ff4fa8':'#ef1a84',
  danger:dark?'#ff5c6c':'#d61f3a',
  warning:dark?'#fbbf24':'#985200',
  shadow:dark?.54:.24,
  pool:dark?.06:.52,
  drop:dark?.88:.34,
  chrome:dark?'#d0d6e0':'#e2e6ee'
 };
}
function light(){
 key.intensity=pal.dark?1.58:1.50;
 rim.intensity=pal.dark?.72:.46;
 fill.intensity=pal.dark?.20:.28;
 scene.environmentIntensity=pal.dark?.80:.64;
 floor.material.opacity=pal.shadow;
 spot.color.set('#ffffff');
 syncGiTheme();
}
const rgba=(hex,a)=>{const c=new Color(hex);return`rgba(${Math.round(c.r*255)},${Math.round(c.g*255)},${Math.round(c.b*255)},${a})`;};
const hhmm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);};
// Five equal day columns, exactly like the planner's grid, so slabs land on their blocks.
const colW=()=>(GRID-4*GAP)/5;
function colX(day){let x=-size.w/2+AXIS;for(let d=0;d<day;d++)x+=colW(d)+GAP;return x;}
const timeZ=m=>-size.d/2+HEAD+(m-hours.min)/60*HOUR;

const SQUIRCLE=14;
function retainGeo(geo){
 const entry=geometries.get(geo?.userData.geoKey);
 if(entry)entry.users++;
 return geo;
}
function releaseGeo(geo){
 const k=geo?.userData.geoKey,entry=geometries.get(k);
 if(entry&&!--entry.users){entry.geo.dispose();geometries.delete(k);}
}
function slabGeometry(w,d,h,r){
 const id=`${w.toFixed(3)}|${d.toFixed(3)}|${h.toFixed(3)}|${r}`;
 const hit=geometries.get(id);
 if(hit)return hit.geo;
 const bevel=Math.min(.05,h/4,w/5,d/5),x=w/2-bevel,z=d/2-bevel,c=Math.max(.001,Math.min(r,x*.9,z*.9)),s=new Shape();
 // Squircle outline matching CSS `corner-shape: squircle` (|x|^4+|y|^4=1).
 for(let k=0;k<4;k++){
  const cx=(k===0||k===1?x:-x)+(k===0||k===1?-c:c),cz=(k===0||k===3?-z:z)+(k===0||k===3?c:-c),a=(k-1)*Math.PI/2;
  for(let i=0;i<=SQUIRCLE;i++){
   const t=a+(.5-.5*Math.cos(Math.PI*i/SQUIRCLE))*Math.PI/2,co=Math.cos(t),si=Math.sin(t),px=cx+c*Math.sign(co)*Math.abs(co)**.5,pz=cz+c*Math.sign(si)*Math.abs(si)**.5;
   if(k||i)s.lineTo(px,pz);else s.moveTo(px,pz);
  }
 }
 const g=new ExtrudeGeometry(s,{depth:Math.max(.001,h-2*bevel),bevelEnabled:true,bevelThickness:bevel,bevelSize:bevel,bevelSegments:6});
 // Extrusion runs along +z; turn it upright so the slab stands on y=0.
 g.rotateX(-Math.PI/2);
 g.translate(0,bevel,0);
 // Smooth rim normals using numeric spatial keys + flat typed accumulator (zero string keys or Vector3 clones).
 const pos=g.attributes.position,nor=g.attributes.normal,rim=g.groups.find(q=>q.materialIndex===1);
 const start=rim.start,count=rim.count,buckets=new Map(),slots=new Int32Array(count),acc=new Float32Array(count*3);
 let nextSlot=0;
 const keyAt=idx=>{
  const ix=Math.round(pos.getX(idx)*1e4)+131072;
  const iz=Math.round(pos.getZ(idx)*1e4)+131072;
  const iy=Math.round(pos.getY(idx)*1e4)+65536;
  return (ix*262144+iz)*131072+iy;
 };
 for(let i=0;i<count;i++){
  const k=keyAt(start+i);
  let slot=buckets.get(k);
  if(slot===undefined){slot=nextSlot++;buckets.set(k,slot);}
  slots[i]=slot;
 }
 for(let i=0;i<count;i+=3){
  v1.fromBufferAttribute(pos,start+i);
  v2.fromBufferAttribute(pos,start+i+1).sub(v1);
  v3.fromBufferAttribute(pos,start+i+2).sub(v1);
  v2.cross(v3);
  for(let j=0;j<3;j++){
   const o=slots[i+j]*3;
   acc[o]+=v2.x;acc[o+1]+=v2.y;acc[o+2]+=v2.z;
  }
 }
 for(let i=0;i<count;i++){
  const o=slots[i]*3,nx=acc[o],ny=acc[o+1],nz=acc[o+2],inv=1/(Math.hypot(nx,ny,nz)||1);
  nor.setXYZ(start+i,nx*inv,ny*inv,nz*inv);
 }
 g.userData.bevel=bevel;
 g.userData.geoKey=id;
 geometries.set(id,{geo:g,users:0});
 return g;
}

function drawLabels(){
 const k=240,cw=Math.round(size.w*k),ch=Math.round(size.d*k),canvas2d=document.createElement('canvas');
 canvas2d.width=cw;canvas2d.height=ch;
 const g=canvas2d.getContext('2d'),today=(new Date().getDay()+6)%7,font='Geologica,"Noto Sans",system-ui,sans-serif';
 const span=(hours.max-hours.min)/60;
 const left=(AXIS-.08)*k,top=HEAD*k,bottom=top+span*HOUR*k,px=x=>(x+size.w/2)*k;
 const gx0=px(colX(0)),gw=GRID*k,gh=bottom-top;
 // CNC-milled recessed tray pocket shadow aligned 1:1 with the 3D insetBed (0.05 unit perimeter margin).
 g.save();
 const rTray=.11*k;
 g.beginPath();g.roundRect(gx0-.05*k,top-.05*k,gw+.10*k,gh+.10*k,rTray);g.clip();
 // Subtle alternating 2-hour tonal bands matching the 2D planner grid.
 g.fillStyle=rgba(pal.ink,pal.dark?.034:.030);
 for(let i=0;i<span;i++){
  const hr=Math.floor(hours.min/60)+i;
  if(hr%2===0)g.fillRect(gx0-.05*k,top+i*HOUR*k,gw+.10*k,HOUR*k);
 }
 // Soft recessed shadow along the top & left pocket walls.
 const shT=g.createLinearGradient(0,top-.05*k,0,top+.22*k);
 shT.addColorStop(0,pal.dark?'rgba(0,0,0,.58)':'rgba(14,16,24,.15)');
 shT.addColorStop(1,'rgba(0,0,0,0)');
 g.fillStyle=shT;g.fillRect(gx0-.05*k,top-.05*k,gw+.10*k,.27*k);
 const shL=g.createLinearGradient(gx0-.05*k,0,gx0+.20*k,0);
 shL.addColorStop(0,pal.dark?'rgba(0,0,0,.48)':'rgba(14,16,24,.12)');
 shL.addColorStop(1,'rgba(0,0,0,0)');
 g.fillStyle=shL;g.fillRect(gx0-.05*k,top-.05*k,.25*k,gh+.10*k);
 g.restore();
 // Crisp machined pocket perimeter: dark inset rim + subtle sunlit bottom-right chamfer lip.
 g.save();
 g.lineWidth=2.4;
 g.strokeStyle=pal.dark?'rgba(255,255,255,.085)':'rgba(255,255,255,.86)';
 g.beginPath();g.roundRect(gx0-.05*k+1,top-.05*k+1,gw+.10*k,gh+.10*k,rTray);g.stroke();
 g.strokeStyle=pal.dark?'rgba(0,0,0,.64)':'rgba(18,19,24,.14)';
 g.beginPath();g.roundRect(gx0-.05*k,top-.05*k,gw+.10*k,gh+.10*k,rTray);g.stroke();
 g.restore();
 // Precision micro-engraved studio chassis mark in the upper-left corner deck (safely clear of the 0.165 corner fastener).
 const cy=HEAD*k*.30;
 g.save();
 g.fillStyle=rgba(pal.ink,pal.dark?.48:.50);
 g.font=`700 ${Math.round(k*.095)}px ${font}`;
 g.textAlign='left';g.textBaseline='middle';
 const markX=.34*k;
 g.fillText('ΤΗΜΜΥ',markX,cy);
 const mw=g.measureText('ΤΗΜΜΥ').width;
 g.fillStyle=pal.accent;
 g.beginPath();g.arc(markX+mw+k*.065,cy,k*.028,0,Math.PI*2);g.fill();
 g.restore();

 g.strokeStyle=rgba(pal.ink,pal.dark?.14:.12);g.lineWidth=2;
 for(let d=0;d<5;d++){
  const x=px(colX(d)),w=colW(d)*k;
  if(d===today){g.fillStyle=rgba(pal.accent,pal.dark?.11:.065);g.fillRect(x,top,w,bottom-top);}
  if(d){g.beginPath();g.moveTo(x-GAP*k/2,top);g.lineTo(x-GAP*k/2,bottom);g.stroke();}
  // A long name (Παρασκευή) shrinks to fit its column, with the today pill's padding and a little air either side.
  const pad=k*(d===today?.36:.12),full=Math.round(k*.17);
  g.font=`600 ${full}px ${font}`;
  g.font=`600 ${Math.floor(full*Math.min(1,(w-pad)/g.measureText(DAYS[d]).width))}px ${font}`;g.textAlign='center';g.textBaseline='middle';
  const cx=x+w/2;
  // Placed high on the expanded header band so tall 09:00 slabs never occlude day labels.
  if(d===today){
   const pw=g.measureText(DAYS[d]).width+k*.24,ph=k*.30;
   g.fillStyle=pal.accent;g.beginPath();g.roundRect(cx-pw/2,cy-ph/2,pw,ph,ph/2);g.fill();
   g.strokeStyle='rgba(255,255,255,.32)';g.lineWidth=1.5;g.beginPath();g.roundRect(cx-pw/2+1,cy-ph/2+1,pw-2,ph-2,ph/2);g.stroke();
   g.lineWidth=2;g.strokeStyle=rgba(pal.ink,pal.dark?.14:.12);
  }
  g.fillStyle=d===today?'#0e0e0e':rgba(pal.ink,pal.dark?.84:.78);
  g.fillText(DAYS[d],cx,cy);
 }
 g.fillStyle=rgba(pal.ink,pal.dark?.64:.58);g.font=`600 ${Math.round(k*.125)}px ${font}`;g.textAlign='right';
 for(let i=0;i<=span;i++){
  const y=top+i*HOUR*k;
  g.strokeStyle=rgba(pal.ink,pal.dark?.13:.12);g.lineWidth=1.8;
  g.beginPath();g.moveTo(left,y);g.lineTo((size.w-PAD*.5)*k,y);g.stroke();
  // Crisp etched hour tick right beside the label.
  g.strokeStyle=rgba(pal.ink,pal.dark?.44:.36);g.lineWidth=2.2;
  g.beginPath();g.moveTo(left-12,y);g.lineTo(left,y);g.stroke();
  g.fillText(hhmm(hours.min+i*60),left-22,y+(i===0?16:0));
  if(i<span){g.save();g.setLineDash([10,14]);g.lineWidth=1.4;g.strokeStyle=rgba(pal.ink,pal.dark?.075:.06);g.beginPath();g.moveTo(left,y+HOUR*k/2);g.lineTo((size.w-PAD*.5)*k,y+HOUR*k/2);g.stroke();g.restore();}
 }
 const texture=release(new CanvasTexture(canvas2d));
 texture.colorSpace=SRGBColorSpace;
 texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
 if(labels.material.map)labels.material.map.dispose();
 labels.material.map=texture;
 labels.material.needsUpdate=true;
}

// Precision laser-etched underside serial badge visible when orbiting beneath the board.
function drawUnderside(){
 if(!underside)return;
 const cw=640,ch=320,c=document.createElement('canvas');
 c.width=cw;c.height=ch;
 const g=c.getContext('2d'),font='Geologica,"Noto Sans",system-ui,sans-serif';
 g.fillStyle=pal.under;g.fillRect(0,0,cw,ch);
 g.strokeStyle=rgba(pal.ink,pal.dark?.18:.16);g.lineWidth=3;
 g.strokeRect(10,10,cw-20,ch-20);
 g.fillStyle=rgba(pal.ink,pal.dark?.56:.52);
 g.font=`700 34px ${font}`;g.textAlign='center';g.textBaseline='middle';
 g.fillText('ΤΗΜΜΥ · ΠΘ',cw/2,ch*.38);
 g.fillStyle=rgba(pal.ink,pal.dark?.34:.36);
 g.font=`500 18px ${font}`;
 g.fillText('ΩΡΟΛΟΓΙΟ ΠΡΟΓΡΑΜΜΑ · ΒΟΛΟΣ',cw/2,ch*.57);
 g.fillStyle=pal.accent;
 g.beginPath();g.roundRect(cw/2-28,ch*.72,56,6,3);g.fill();
 const tex=release(new CanvasTexture(c));
 tex.colorSpace=SRGBColorSpace;
 tex.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
 underside.material.map?.dispose();
 underside.material.map=tex;underside.material.needsUpdate=true;
}

// The ground under the board, drawn once per board size and theme: a soft pool of light, a wide satin floor sheen in dark
// mode, a large soft shadow cast away from the key, tight contact shadow, plus 4 subtle foot AO spots.
const SPREAD=2.6;
function drawGround(){
 const k=36,gw=size.w+2*SPREAD,gd=size.d+2*SPREAD,cw=Math.round(gw*k),ch=Math.round(gd*k),c=document.createElement('canvas');
 c.width=cw;c.height=ch;
 const g=c.getContext('2d'),bx=SPREAD*k,bz=SPREAD*k,bw=size.w*k,bd=size.d*k,r=.34*k;
 const pool=g.createRadialGradient(cw/2,ch/2,0,cw/2,ch/2,Math.max(cw,ch)/2);
 pool.addColorStop(0,rgba('#ffffff',pal.pool));pool.addColorStop(.55,rgba('#ffffff',pal.pool*.55));pool.addColorStop(1,rgba('#ffffff',0));
 g.fillStyle=pool;g.fillRect(0,0,cw,ch);
 if(pal.dark){
  const sheen=g.createRadialGradient(cw*.48,ch*.52,bw*.08,cw*.5,ch*.5,Math.max(cw,ch)*.48);
  sheen.addColorStop(0,rgba('#d6dde8',.038));sheen.addColorStop(.55,rgba('#d6dde8',.014));sheen.addColorStop(1,rgba('#d6dde8',0));
  g.fillStyle=sheen;g.fillRect(0,0,cw,ch);
 }
 const shade=(blur,alpha,dx,dz,grow)=>{
  g.save();g.shadowColor=`rgba(0,0,0,${alpha})`;g.shadowBlur=blur*k;g.shadowOffsetX=cw*2+dx*k;g.shadowOffsetY=dz*k;
  g.fillStyle='#000';g.beginPath();g.roundRect(bx-grow*k-cw*2,bz-grow*k,bw+2*grow*k,bd+2*grow*k,r+grow*k);g.fill();g.restore();
 };
 shade(2.4,pal.drop*.58,.55,-.62,.22);
 shade(.32,pal.drop,0,0,.04);
 // Crisp contact AO right under the 4 corner feet.
 const fx=(size.w/2-.55)*k,fz=(size.d/2-.55)*k;
 for(const [sx,sz] of [[-1,-1],[1,-1],[-1,1],[1,1]]){
  const cx=cw/2+sx*fx,cz=ch/2+sz*fz,fg=g.createRadialGradient(cx,cz,0,cx,cz,.44*k);
  fg.addColorStop(0,`rgba(0,0,0,${pal.dark?.72:.42})`);fg.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=fg;g.beginPath();g.arc(cx,cz,.44*k,0,Math.PI*2);g.fill();
 }
 const texture=release(new CanvasTexture(c));
 texture.colorSpace=SRGBColorSpace;
 ground.material.map?.dispose();
 ground.material.map=texture;ground.material.needsUpdate=true;
 ground.scale.set(gw,gd,1);
}

// Single-pass analytical RTAO + diffuse/specular GI radiosity shader shared by chassis, milled tray, and labels.
const BOARD_GI_FRAG=`
#include <lights_fragment_end>
float giTopMask=smoothstep(0.65,0.92,vWeekNorm.y)*uGiStrength;
if(giTopMask>0.002&&uGiCount>0){
 vec2 pXZ=vWeekPos.xz;
 vec3 V=normalize(vWeekViewDir);
 vec3 R=reflect(-V,vec3(0.0,1.0,0.0));
 float fres=mix(0.14,1.0,pow(1.0-saturate(V.y),3.2));
 float open=1.0;
 vec3 giDiff=vec3(0.0);
 vec3 giSpec=vec3(0.0);
 for(int i=0;i<MAX_GI;i++){
  if(i>=uGiCount)break;
  vec4 box=uGiBox[i];
  vec4 meta=uGiMeta[i];
  float rCorner=min(0.13,min(box.z,box.w)*0.9);
  vec3 sg=sdRoundBoxGrad(pXZ-box.xy,box.zw,rCorner);
  float d=sg.x;
  if(d>1.35)continue;
  float h=meta.x;
  float yBase=meta.y;
  float boost=meta.z;
  float wOp=meta.w;
  float yTop=yBase+h;
  vec2 outDir=sg.yz;
  float dPos=max(d,0.0);
  float faceSpan=max(0.12,2.0*abs(outDir.x)*box.w+2.0*abs(outDir.y)*box.z);
  float widthF=atan(faceSpan*0.5/max(dPos+0.08,0.06))*0.63661977;
  float sinTop=yTop/sqrt(yTop*yTop+dPos*dPos+0.0012);
  float sinBot=yBase/sqrt(yBase*yBase+dPos*dPos+0.0012);
  float wallBand=max(0.0,sinTop*sinTop-sinBot*sinBot);
  float sideOcc=wallBand*widthF*smoothstep(1.35,0.0,dPos)*uGiParams.x;
  float footprint=smoothstep(0.28,-0.04,d);
  float eqRad=sqrt(max(box.z*box.w,0.01));
  float underDisc=eqRad*eqRad/(eqRad*eqRad+yBase*yBase+0.02);
  float underOcc=footprint*underDisc*smoothstep(1.6,0.0,yBase)*uGiParams.y;
  float crease=exp(-dPos*dPos/0.0085)*exp(-yBase*2.8)*0.22*uGiParams.x;
  float occ=clamp((max(sideOcc,underOcc)+crease)*wOp,0.0,0.88);
  open*=1.0-occ;
  float keyWrap=saturate(dot(vec3(outDir.x,0.0,outDir.y),uGiKeyDir)*0.65+0.48);
  float bounceAtt=exp(-dPos*1.85)*smoothstep(1.35,0.0,dPos)*exp(-yBase*1.4)*widthF;
  vec3 col=uGiCol[i].rgb;
  giDiff+=col*((0.35+0.65*keyWrap)*wallBand*bounceAtt*boost*wOp);
  if(R.y>0.01&&d>-0.02){
   vec2 rXZ=R.xz;
   float rLen=length(rXZ);
   if(rLen>1e-4){
    vec2 rDir=rXZ/rLen;
    float facing=dot(rDir,-outDir);
    if(facing>0.02){
     float tHit=dPos/max(rLen*facing,0.08);
     float yHit=vWeekPos.y+R.y*tHit;
     float blur=0.06+dPos*0.18;
     float vMask=smoothstep(yBase-blur,yBase+blur*0.4,yHit)*(1.0-smoothstep(yTop-blur*0.35,yTop+blur,yHit));
     float align=smoothstep(0.25,0.92,facing);
     float rAtt=exp(-dPos*1.45)*smoothstep(1.35,0.0,dPos)*smoothstep(0.0,0.04,d);
     giSpec+=col*(vMask*align*rAtt*fres*boost*wOp*(0.45+0.55*keyWrap));
    }
   }
  }
 }
 float ao=mix(1.0,clamp(open,0.12,1.0),giTopMask);
 reflectedLight.directDiffuse*=ao;
 reflectedLight.indirectDiffuse*=ao;
 reflectedLight.indirectSpecular*=mix(1.0,pow(clamp(open,0.10,1.0),1.35),giTopMask);
 vec3 floorAlb=mix(material.diffuseColor,max(material.diffuseColor,vec3(0.22)),uGiDark);
 reflectedLight.indirectDiffuse+=floorAlb*giDiff*(uGiParams.z*giTopMask);
 reflectedLight.indirectSpecular+=giSpec*(uGiParams.w*uGiSpecScale*giTopMask);
}`;
function applyBoardGiShader(m,specScale,cacheKey,isChassis){
 m.userData.giSpecScale={value:specScale};
 if(isChassis){
  m.userData.fx={value:1};
  m.userData.rim={value:pal.dark?.22:.10};
 }
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,giShared);
  shader.uniforms.uGiSpecScale=m.userData.giSpecScale;
  if(isChassis){
   shader.uniforms.uFx=m.userData.fx;
   shader.uniforms.uRim=m.userData.rim;
  }
  const vDecl=isChassis
   ?'#include <common>\nuniform mat4 uInvWeekMatrix;\nvarying vec3 vBoardNorm;\nvarying vec3 vWeekPos;\nvarying vec3 vWeekNorm;\nvarying vec3 vWeekViewDir;'
   :'#include <common>\nuniform mat4 uInvWeekMatrix;\nvarying vec3 vWeekPos;\nvarying vec3 vWeekNorm;\nvarying vec3 vWeekViewDir;';
  const vBody=isChassis
   ?'#include <begin_vertex>\nvBoardNorm=normalize(objectNormal);\nvec4 wP=(uInvWeekMatrix*(modelMatrix*vec4(transformed,1.0)));\nvWeekPos=wP.xyz;\nvWeekNorm=normalize((uInvWeekMatrix*(modelMatrix*vec4(objectNormal,0.0))).xyz);\nvWeekViewDir=(uInvWeekMatrix*vec4(cameraPosition,1.0)).xyz-wP.xyz;'
   :'#include <begin_vertex>\nvec4 wP=(uInvWeekMatrix*(modelMatrix*vec4(transformed,1.0)));\nvWeekPos=wP.xyz;\nvWeekNorm=normalize((uInvWeekMatrix*(modelMatrix*vec4(objectNormal,0.0))).xyz);\nvWeekViewDir=(uInvWeekMatrix*vec4(cameraPosition,1.0)).xyz-wP.xyz;';
  shader.vertexShader=shader.vertexShader
   .replace('#include <common>',vDecl)
   .replace('#include <begin_vertex>',vBody);
  const fDecl=isChassis
   ?`#include <common>\n${GI_GLSL}\nuniform float uGiSpecScale;\nuniform float uFx;\nuniform float uRim;\nvarying vec3 vBoardNorm;\nvarying vec3 vWeekPos;\nvarying vec3 vWeekNorm;\nvarying vec3 vWeekViewDir;`
   :`#include <common>\n${GI_GLSL}\nuniform float uGiSpecScale;\nvarying vec3 vWeekPos;\nvarying vec3 vWeekNorm;\nvarying vec3 vWeekViewDir;`;
  let frag=shader.fragmentShader
   .replace('#include <common>',fDecl)
   .replace('#include <lights_fragment_end>',BOARD_GI_FRAG);
  if(isChassis){
   frag=frag
    .replace('#include <roughnessmap_fragment>',
     '#include <roughnessmap_fragment>\nfloat bBevel=smoothstep(0.18,0.62,vBoardNorm.y)*(1.0-smoothstep(0.84,0.98,vBoardNorm.y));\nroughnessFactor*=mix(1.0,0.26,bBevel*uFx);')
    .replace('#include <emissivemap_fragment>',
     '#include <emissivemap_fragment>\nfloat bFres=pow(1.0-saturate(dot(normal,normalize(vViewPosition))),2.4);\ntotalEmissiveRadiance+=vec3(0.92,0.95,1.0)*bBevel*(0.16+0.84*bFres)*uRim*uFx;');
  }
  shader.fragmentShader=frag;
 };
 m.customProgramCacheKey=()=>cacheKey;
 return m;
}
function boardShader(m){
 return applyBoardGiShader(m,1,'board-chassis',true);
}
function styleBoard(m){
 ensureBrushedTextures();
 m.color.set(pal.board);
 m.roughnessMap=brushedRoughTex;
 m.bumpMap=brushedBumpTex;
 m.bumpScale=pal.dark?.0055:.0030;
 m.clearcoat=pal.dark?.36:.24;
 m.clearcoatRoughness=.34;
 if(m.userData.rim)m.userData.rim.value=pal.dark?.18:.09;
 if(pal.dark){m.metalness=.36;m.roughness=.50;m.envMapIntensity=1.12;}
 else{m.metalness=.08;m.roughness=.66;m.envMapIntensity=.82;}
 return m;
}
function disposeBoard(){
 if(!board)return;
 week.remove(board,labels);
 releaseGeo(board.geometry);board.material.dispose();
 if(insetBed){releaseGeo(insetBed.geometry);insetBed.material.dispose();}
 if(bolts){bolts.geometry.dispose();bolts.material.dispose();}
 if(boltPins){boltPins.geometry.dispose();boltPins.material.dispose();}
 if(feet){feet.geometry.dispose();feet.material.dispose();}
 if(underside){underside.geometry.dispose();underside.material.map?.dispose();underside.material.dispose();}
 labels.geometry.dispose();labels.material.map?.dispose();labels.material.dispose();
 board=labels=insetBed=bolts=boltPins=feet=underside=null;
}
function makeBoard(model){
 hours={min:model.min,max:model.max};
 size={w:AXIS+GRID+PAD,d:HEAD+(hours.max-hours.min)/60*HOUR+PAD};
 disposeBoard();
 ensureBrushedTextures();
 // Outer anodized chassis (transparent so the board dissolves smoothly into the planner sheet).
 board=new Mesh(retainGeo(slabGeometry(size.w,size.d,BOARD,.34)),styleBoard(boardShader(new MeshPhysicalMaterial({color:pal.board,transparent:true}))));
 board.position.y=-BOARD;board.receiveShadow=board.castShadow=true;
 // Recessed milled inner grid cavity sitting flush inside the board top.
 const bedW=GRID+.10,bedD=(hours.max-hours.min)/60*HOUR+.10;
 const bedX=-size.w/2+AXIS+GRID/2,bedZ=-size.d/2+HEAD+(hours.max-hours.min)/60*HOUR/2;
 insetBed=new Mesh(retainGeo(slabGeometry(bedW,bedD,.012,.11)),applyBoardGiShader(new MeshStandardMaterial({color:pal.inset,metalness:pal.dark?.14:.02,roughness:pal.dark?.72:.86,roughnessMap:brushedRoughTex,transparent:true}),1,'board-tray',false));
 insetBed.position.set(bedX,BOARD-.0105,bedZ);insetBed.receiveShadow=true;
 board.add(insetBed);
 // 4 precision countersunk corner micro-fasteners centered between the board squircle bezel, insetBed corner, and header labels.
 const bx=size.w/2-.165,bz=size.d/2-.165;
 bolts=new InstancedMesh(new CylinderGeometry(.044,.050,.008,18),new MeshStandardMaterial({color:pal.bolt,metalness:.90,roughness:.22,transparent:true}),4);
 boltPins=new InstancedMesh(new CylinderGeometry(.019,.019,.011,12),new MeshStandardMaterial({color:pal.boltPin,metalness:.32,roughness:.52,transparent:true}),4);
 const corners=[[-bx,-bz],[bx,-bz],[-bx,bz],[bx,bz]];
 corners.forEach(([x,z],i)=>{
  m4.makeTranslation(x,BOARD+.001,z);bolts.setMatrixAt(i,m4);
  m4.makeTranslation(x,BOARD+.002,z);boltPins.setMatrixAt(i,m4);
 });
 bolts.instanceMatrix.needsUpdate=boltPins.instanceMatrix.needsUpdate=true;
 board.add(bolts,boltPins);
 // Machined corner feet (single InstancedMesh) under board bottom (local y=0 -> stick down to y=-0.06).
 const footGeo=new CylinderGeometry(.18,.20,.06,16);
 const footMat=new MeshStandardMaterial({color:pal.foot,metalness:pal.dark?.68:.38,roughness:.34,transparent:true});
 feet=new InstancedMesh(footGeo,footMat,4);
 feet.castShadow=feet.receiveShadow=true;
 const fx=size.w/2-.55,fz=size.d/2-.55;
 m4.makeTranslation(-fx,-.03,-fz);feet.setMatrixAt(0,m4);
 m4.makeTranslation(fx,-.03,-fz);feet.setMatrixAt(1,m4);
 m4.makeTranslation(-fx,-.03,fz);feet.setMatrixAt(2,m4);
 m4.makeTranslation(fx,-.03,fz);feet.setMatrixAt(3,m4);
 feet.instanceMatrix.needsUpdate=true;
 board.add(feet);
 // Laser-etched machined underside serial badge visible when orbiting below the board.
 underside=new Mesh(new PlaneGeometry(size.w*.40,size.d*.26),new MeshStandardMaterial({color:'#ffffff',metalness:pal.dark?.48:.14,roughness:.44,roughnessMap:brushedRoughTex,bumpMap:brushedBumpTex,bumpScale:.0018,transparent:true}));
 underside.rotation.x=Math.PI/2;
 underside.position.y=-.002;
 board.add(underside);
 drawUnderside();
 // Etched day labels, CNC tray pocket shadow, alternating tonal bands & hour ticks.
 labels=new Mesh(new PlaneGeometry(size.w,size.d),applyBoardGiShader(new MeshStandardMaterial({transparent:true,roughness:.92,depthWrite:false}),.25,'board-labels',false));
 labels.rotation.x=-Math.PI/2;labels.position.y=.004;labels.receiveShadow=true;
 week.add(board,labels);
 drawLabels();drawGround();
 syncNowBeam();
 const reach=Math.max(size.w,size.d)/2+1.5,shadow=key.shadow.camera;
 shadow.left=shadow.bottom=-reach;shadow.right=shadow.top=reach;shadow.near=1;shadow.far=40;shadow.updateProjectionMatrix();
}

// Dual-zone glazed ceramic + subsurface acrylic slab shader (two compiled programs total: 'slab-chrome' and 'slab-gel').
const RIM=.42;
const CHROME_PHYSICAL=ShaderChunk.lights_physical_fragment.replaceAll('0.0525','0.025');
function slabShader(m,isChrome,h){
 m.userData.rim={value:0};
 m.userData.fx={value:1};
 m.userData.slabH={value:Math.max(.01,h)};
 m.userData.glint={value:-20};
 m.userData.glow={value:0};
 m.userData.clash={value:new Color(0)};
 m.userData.review={value:0};
 m.userData.selfIdx={value:-1};
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,giShared);
  shader.uniforms.uRim=m.userData.rim;
  shader.uniforms.uFx=m.userData.fx;
  shader.uniforms.uSlabH=m.userData.slabH;
  shader.uniforms.uGlint=m.userData.glint;
  shader.uniforms.uGlow=m.userData.glow;
  shader.uniforms.uClash=m.userData.clash;
  shader.uniforms.uReview=m.userData.review;
  shader.uniforms.uSelfIdx=m.userData.selfIdx;
  shader.vertexShader=shader.vertexShader
   .replace('#include <common>','#include <common>\nuniform mat4 uInvWeekMatrix;\nvarying vec3 vSlabPos;\nvarying vec3 vSlabNorm;\nvarying vec3 vWeekPos;\nvarying vec3 vWeekNorm;')
   .replace('#include <begin_vertex>','#include <begin_vertex>\nvSlabPos=transformed;\nvSlabNorm=normalize(objectNormal);\nvWeekPos=(uInvWeekMatrix*(modelMatrix*vec4(transformed,1.0))).xyz;\nvWeekNorm=normalize((uInvWeekMatrix*(modelMatrix*vec4(objectNormal,0.0))).xyz);');
  let frag=shader.fragmentShader
   .replace('#include <common>',`#include <common>\n${GI_GLSL}\nuniform float uRim;\nuniform float uFx;\nuniform float uSlabH;\nuniform float uGlint;\nuniform float uGlow;\nuniform vec3 uClash;\nuniform float uReview;\nuniform int uSelfIdx;\nvarying vec3 vSlabPos;\nvarying vec3 vSlabNorm;\nvarying vec3 vWeekPos;\nvarying vec3 vWeekNorm;`);
  if(isChrome)frag=frag.replace('#include <lights_physical_fragment>',CHROME_PHYSICAL);
  const bleedLine=isChrome
   ?'reflectedLight.indirectSpecular+=giBleed*(0.24*giSlabMask);'
   :'reflectedLight.indirectDiffuse+=material.diffuseColor*giBleed*(0.28*giSlabMask);';
  frag=frag
   .replace('#include <roughnessmap_fragment>',
    '#include <roughnessmap_fragment>\nfloat isSide=1.0-smoothstep(0.68,0.94,vSlabNorm.y);\nfloat isBevel=smoothstep(0.20,0.62,vSlabNorm.y)*(1.0-smoothstep(0.84,0.98,vSlabNorm.y));\nfloat hNorm=clamp(vSlabPos.y/max(uSlabH,0.01),0.0,1.0);\nroughnessFactor*=mix(1.0,0.18,isBevel*uFx);')
   .replace('#include <lights_fragment_end>',
    `#include <lights_fragment_end>
float baseAO=mix(0.48,1.0,smoothstep(0.0,0.46,hNorm));
float slabOpen=1.0;
vec3 giBleed=vec3(0.0);
float giSlabMask=uFx*uGiStrength;
if(giSlabMask>0.002&&uGiCount>0){
 vec2 pXZ=vWeekPos.xz;
 float nXZLen=length(vWeekNorm.xz);
 vec2 nXZ=nXZLen>1e-4?vWeekNorm.xz/nXZLen:vec2(0.0);
 float sideW=nXZLen>1e-4?1.0:0.0;
 for(int i=0;i<MAX_GI;i++){
  if(i>=uGiCount)break;
  if(i==uSelfIdx)continue;
  vec4 box=uGiBox[i];
  vec4 meta=uGiMeta[i];
  float rCorner=min(0.13,min(box.z,box.w)*0.9);
  vec3 sg=sdRoundBoxGrad(pXZ-box.xy,box.zw,rCorner);
  float d=sg.x;
  if(d>0.72||d<-0.02)continue;
  float dPos=max(d,0.0);
  float yBase=meta.y;
  float yTop=yBase+meta.x;
  float boost=meta.z;
  float wOp=meta.w;
  vec2 outDir=sg.yz;
  float faceWall=saturate(dot(nXZ,-outDir))*sideW;
  float aboveH=max(0.0,yTop-vWeekPos.y);
  float belowH=max(0.0,vWeekPos.y-yBase);
  float vertOverlap=smoothstep(-0.08,0.04,aboveH)*smoothstep(-0.08,0.04,belowH);
  float topShadow=saturate(vWeekNorm.y)*saturate(aboveH/(dPos+0.14));
  float faceW=max(faceWall*vertOverlap,topShadow*0.45);
  float distAtt=exp(-dPos*3.2)*smoothstep(0.72,0.0,dPos);
  slabOpen*=1.0-clamp(faceW*distAtt*0.58*wOp,0.0,0.68);
  float keyWrap=saturate(dot(vec3(outDir.x,0.0,outDir.y),uGiKeyDir)*0.6+0.5);
  giBleed+=uGiCol[i].rgb*(exp(-dPos*2.6)*smoothstep(0.72,0.0,dPos)*faceW*boost*wOp*(0.40+0.60*keyWrap));
 }
}
float aoMix=mix(1.0,baseAO,isSide*uFx)*mix(1.0,clamp(slabOpen,0.28,1.0),giSlabMask);
reflectedLight.directDiffuse*=aoMix;
reflectedLight.indirectDiffuse*=aoMix;
reflectedLight.indirectSpecular*=mix(1.0,pow(clamp(slabOpen,0.28,1.0),1.25),giSlabMask);
${bleedLine}`)
   .replace('#include <emissivemap_fragment>',
    isChrome
     ?'#include <emissivemap_fragment>\nfloat cGlint=exp(-pow(((vSlabPos.x+vSlabPos.z)-uGlint)*0.95,2.0));\ntotalEmissiveRadiance+=vec3(0.95,0.97,1.0)*cGlint*(0.20+0.68*isBevel)*uFx;'
     :'#include <emissivemap_fragment>\nfloat fresnel=pow(1.0-saturate(dot(normal,normalize(vViewPosition))),2.6);\nfloat sss=smoothstep(0.0,0.75,isSide+isBevel*0.5)*(0.24+0.76*hNorm);\nfloat gBand=exp(-pow(((vSlabPos.x+vSlabPos.z)-uGlint)*1.1,2.0));\nvec3 edgeGlow=diffuseColor.rgb*uRim*(fresnel*mix(0.18,0.95,isSide)+0.16*sss)+vec3(1.0)*isBevel*fresnel*uRim*0.52;\nvec3 waveGlint=mix(diffuseColor.rgb,vec3(1.0),0.88)*gBand*(0.06+0.54*isBevel+0.14*isSide);\nfloat baseUnder=smoothstep(0.58,0.0,hNorm)*isSide;\nvec3 coreGlow=vec3(1.0,0.31,0.66)*uGlow*(0.95*baseUnder+0.36*isBevel*fresnel);\nfloat clashRim=smoothstep(0.68,0.94,hNorm)*smoothstep(0.14,0.56,isBevel+isSide*0.65);\nfloat reviewDash=smoothstep(-0.15,0.15,sin((vSlabPos.x+vSlabPos.z)*26.0))*clashRim*uReview;\nvec3 statusGlow=uClash*clashRim+vec3(0.98,0.72,0.16)*reviewDash*0.65;\ntotalEmissiveRadiance+=(edgeGlow+waveGlint+coreGlow+statusGlow)*uFx;');
  shader.fragmentShader=frag;
 };
 m.customProgramCacheKey=()=>isChrome?'slab-chrome':'slab-gel';
 return m;
}

function slabMaterial(e,h){
 if(e.sample)return slabShader(new MeshPhysicalMaterial({color:pal.chrome,metalness:1,roughness:.065,clearcoat:.95,clearcoatRoughness:.05,envMapIntensity:pal.dark?1.32:1.18}),true,h);
 // Glazed ceramic satin top over polished bevelled acrylic walls: crisp studio bevel streaks, accurate flat top hue.
 return slabShader(new MeshPhysicalMaterial({color:e.color,roughness:GLOSS,ior:1.52,specularIntensity:.76,clearcoat:pal.dark?COAT_DARK:COAT_LIGHT,clearcoatRoughness:.10,envMapIntensity:pal.dark?1.18:.92,transparent:e.review,opacity:e.review?.66:1}),false,h);
}

// The flat fill a block has in the planner (styles.css .meeting).
function flatColor(e,t){
 const hex=e.color||'#888888';
 if(t===undefined){
  const c=new Color(hex),lum=.2126*c.r+.7152*c.g+.0722*c.b;
  const keep=pal.dark?(lum>=.62?Math.round(90-Math.min(1,(lum-.62)/.30)*14):90)/100:(lum>=.55?Math.round(30+Math.min(1,(lum-.55)/.35)*46):30)/100;
  t=1-keep;
 }
 const a=parseInt(hex.slice(1),16),b=pal.dark?0x17171a:0xffffff;
 const ch=s=>Math.round(((a>>s)&255)*(1-t)+((b>>s)&255)*t);
 return new Color(`rgb(${ch(16)},${ch(8)},${ch(0)})`);
}
// As slabs land, their lit tops hand over to the exact flat fill of the planner's blocks, so the crossfade never shifts hue.
const flatFill=new Color();
function tint(slab,k,pulse){
 const m=slab.mesh.material,e=slab.e,fx=1-k;
 m.userData.fx.value=fx;
 m.userData.glint.value=glint.pos-(slab.home.x+slab.home.z);
 if(e.sample)return;
 flatFill.copy(slab.full).lerp(slab.flat,smooth((k-.65)/.35));
 const coat=pal.dark?COAT_DARK:COAT_LIGHT,envI=pal.dark?1.18:.92,rimK=pal.dark?RIM:RIM*.72;
 m.color.copy(slab.base).multiplyScalar(fx);
 m.clearcoat=coat*fx;m.envMapIntensity=envI*fx;m.specularIntensity=.76*fx;m.roughness=lerp(slab.rough,1,k);
 if(e.review)m.opacity=.66+.34*k;
 m.userData.rim.value=rimK*fx;
 m.userData.glow.value=slab.glow?(.70+.30*breath)*fx:0;
 m.userData.review.value=e.review&&!e.conflict?fx:0;
 // Precision top-bevel crimson LED rim strictly on clashing slabs (keeps slab walls true to course hue).
 if(e.conflict)m.userData.clash.value.copy(danger).multiplyScalar((.55+1.45*pulse)*fx);
 else m.userData.clash.value.setRGB(0,0,0);
 if(slab.glow){m.emissive.copy(slab.lit).lerp(flatFill,k);m.emissiveIntensity=lerp(GLOW*(1+.24*breath),1,k);}
 else{m.emissive.copy(flatFill);m.emissiveIntensity=k;}
}

const GLOSS=.36,COAT_DARK=.74,COAT_LIGHT=.58,GLOW=.09,FROST=.40;
let glowId='',glowSlab=null,breath=0;
function glow(){
 glowSlab=null;
 nowPip.removeFromParent();nowPip.visible=false;
 for(const slab of slabs.values()){
  const on=!!glowId&&slab.e.id===glowId&&!slab.e.sample&&!slab.e.conflict;
  slab.glow=on;slab.rough=on?FROST:GLOSS;
  if(on){
   // Preserve authentic course hue on top; neon-pink light lives in the bevel/under-lit channel + 3D status jewel.
   slab.lit=slab.base.clone().lerp(PINK,.05);
   glowSlab=slab;
   // Hide the corner capsule jewel on narrow/short slabs so it never collides with engraved course codes.
   if(slab.w>=.72&&slab.d>=.44){
    const b=slab.mesh.geometry.userData.bevel||.04;
    nowPip.position.set(slab.w*.5-b-.15,slab.h+.004,-(slab.d*.5-b-.09));
    nowPip.visible=true;
    slab.mesh.add(nowPip);
   }
  }
 }
 wake();
}
function marked(force){
 const el=calendarWrap.querySelector('.meeting.is-now')||calendarWrap.querySelector('.meeting.is-next'),id=el?.dataset.event||'';
 if(force||id!==glowId){glowId=id;glow();}
}
function syncNowBeam(){
 const line=calendarWrap.querySelector('.now-line');
 const day=(new Date().getDay()+6)%7;
 if(!line||line.hidden||day<0||day>4||hours.max<=hours.min){nowState.visible=false;nowGroup.visible=false;return;}
 const pct=parseFloat(line.style.top)/100;
 if(!Number.isFinite(pct)){nowState.visible=false;nowGroup.visible=false;return;}
 nowState.visible=true;nowState.pct=Math.min(1,Math.max(0,pct));nowState.day=day;
 const cw=colW(),cx=colX(day)+cw*.5,gridCenterX=-size.w/2+AXIS+GRID/2;
 nowGroup.position.set(cx,0,timeZ(hours.min+nowState.pct*(hours.max-hours.min)));
 nowTrace.position.x=gridCenterX-cx;
}
const markOf=cls=>cls.includes('is-now')?'now':cls.includes('is-next')?'next':'';
const calObserver=new MutationObserver(records=>{
 let needNow=false;
 if(records.some(r=>r.type==='childList')){gridRectCache.cols=null;bumpDom();needNow=true;}
 if(records.some(r=>r.type==='attributes'&&(r.attributeName==='hidden'||r.attributeName==='style'))){needNow=true;}
 if(records.some(r=>r.type==='childList'||markOf(r.oldValue||'')!==markOf(r.target.getAttribute('class')||'')))marked(false);
 if(needNow){syncNowBeam();wake();}
});
calObserver.observe(document.getElementById('calendar'),{childList:true,subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['class','hidden','style']});
observers.push(calObserver);
const wrapVisObserver=new MutationObserver(bumpDom);
wrapVisObserver.observe(calendarWrap,{attributes:true,attributeFilter:['hidden']});
wrapVisObserver.observe(emptyState,{attributes:true,attributeFilter:['hidden']});
observers.push(wrapVisObserver);
const copyObserver=new MutationObserver(bumpDom);
copyObserver.observe(copy,{childList:true});
observers.push(copyObserver);

// Intro approach: open right-side studio arc (stays clear of both the left headline and top header bar).
const ARC_DIR=new Vector3(.84,.34,.42).normalize();
function approach(home,out,arcOut){
 week.updateMatrixWorld();
 let far=view.dist*LAND/Math.tan(LENS[0]*Math.PI/360);
 if(camera.position.lengthSq()>=1)far=Math.max(far,camera.position.distanceTo(v4.copy(home).applyMatrix4(week.matrixWorld)));
 out.copy(ARC_DIR);
 // Perpendicular horizontal arc vector curving outward right, away from the headline.
 arcOut.crossVectors(out,UP).normalize();
 return far;
}
function makeSlab(e,order,meetings){
 const lane=colW(e.day)/e.lanes,w=lane-.08,d=Math.max(.14,(e.end-e.start)/60*HOUR-.06),h=.16+(Math.min(5,Math.max(1,meetings||1))-1)*.14;
 const mesh=new Mesh(retainGeo(slabGeometry(w,d,h,.13)),slabMaterial(e,h));
 mesh.castShadow=mesh.receiveShadow=true;
 mesh.position.set(colX(e.day)+(e.lane+.5)*lane,0,timeZ((e.start+e.end)/2));
 // Decoupled per-slab contact shadow / colored underglow pool sitting flat on the board surface.
 const aura=new Mesh(new PlaneGeometry(w*1.24,d*1.24),new MeshBasicMaterial({map:ensureAuraTexture(),color:BLACK,transparent:true,opacity:pal.dark?.52:.22,depthWrite:false,toneMapped:false}));
 aura.rotation.x=-Math.PI/2;
 aura.position.set(mesh.position.x,.0055,mesh.position.z);
 const still=reduce.matches,from=new Vector3(),arc=new Vector3(),far=approach(mesh.position,from,arc);
 const y0=still?0:Math.min(10.5+order*.15,far*.75);
 const slab={
  e,mesh,w,d,h,aura,decal:null,
  rx:{x:0,v:0},rz:{x:0,v:0},sq:{x:0,v:0},lift:{x:0,v:0},
  home:mesh.position.clone(),from,arc,y0,
  spin:{x:(Math.random()-.5)*.032,z:(Math.random()-.5)*.032},
  air:null,base:mesh.material.color.clone(),rough:GLOSS,glow:false,lit:null,
  flat:flatColor(e),full:flatColor(e,0),
  y:y0,v:still?0:-14,s:1,slip:0,dealt:false,
  start:performance.now()+(still?0:(firstBuild?360:0)+Math.min(order,16)*DEAL)
 };
 mesh.position.addScaledVector(slab.from,slab.y);
 mesh.visible=still;aura.visible=still;mesh.userData.slab=slab;
 week.add(aura,mesh);
 decal(slab);
 return slab;
}

// Once a texture is on the GPU its canvas is dead weight: free it.
function release(texture){
 texture.onUpdate=()=>{texture.image.width=texture.image.height=0;texture.onUpdate=null;};
 return texture;
}
const DECAL=380,WALL=2,SLOPE=11,engravings=new Map();
function engrave(e,W,H,k,fw,fd){
 const mask=document.createElement('canvas'),bump=document.createElement('canvas');
 mask.width=bump.width=W;mask.height=bump.height=H;
 const g=mask.getContext('2d',{willReadFrequently:true}),font='Geologica,"Noto Sans",system-ui,sans-serif';
 const rich=fw>=.98&&fd>=.68,pad=.095*k,roomW=W-2*pad,least=.105*k,most=Math.min((rich?.225:.24)*k,H-2*pad);
 const fits=(text,sz,wt=700)=>(g.font=`${wt} ${sz}px ${font}`,g.measureText(text).width<=roomW);
 let code=String(e.course),sz=most;
 while(!fits(code,sz)&&sz>least)sz*=.92;
 if(!fits(code,sz)){code=code.replace(/^\D+(?=\d)/,'');sz=most;while(!fits(code,sz)&&sz>least)sz*=.92;}
 if(most<least||!fits(code,sz))return null;
 g.fillStyle='#fff';
 if(rich){
  // Industrial keycap typographic layout: crisp micro-time top-left, engraved course code centered, subtle room foot on tall tiles.
  const micro=Math.max(13,Math.round(Math.min(.092*k,sz*.44)));
  g.globalAlpha=.78;
  g.font=`600 ${micro}px ${font}`;g.textAlign='left';g.textBaseline='top';
  g.fillText(`${hhmm(e.start)}–${hhmm(e.end)}`,pad,pad*.88);
  // Subtle geometric corner status mark top-right (hollow warning diamond on conflict, crisp micro-dot otherwise).
  if(e.conflict){
   const mx=W-pad-micro*.45,my=pad*.88+micro*.52,mr=micro*.38;
   g.globalAlpha=.92;
   g.beginPath();g.moveTo(mx,my-mr);g.lineTo(mx+mr,my);g.lineTo(mx,my+mr);g.lineTo(mx-mr,my);g.closePath();g.fill();
  }
  const hasFoot=fd>=.96&&(e.room||e.type);
  const codeY=hasFoot?H*.51:H*.55;
  g.globalAlpha=1;
  g.font=`700 ${sz}px ${font}`;g.textAlign='center';g.textBaseline='middle';
  g.fillText(code,W/2,codeY);
  if(hasFoot){
   let foot=String(e.room||e.type||'').trim();
   const fsz=Math.max(12,Math.round(micro*.94));
   g.globalAlpha=.70;
   g.font=`500 ${fsz}px ${font}`;g.textAlign='left';g.textBaseline='bottom';
   while(foot.length>4&&g.measureText(foot).width>roomW)foot=foot.slice(0,-2).trimEnd()+'…';
   if(foot)g.fillText(foot,pad,H-pad*.85);
  }
  g.globalAlpha=1;
 }else{
  g.textAlign='center';g.textBaseline='middle';
  g.font=`700 ${sz}px ${font}`;
  g.fillText(code,W/2,H/2+sz*.04);
 }
 const img=g.getImageData(0,0,W,H),id=img.data,n=W*H,a=new Float32Array(n),tmp=new Float32Array(n),span=2*WALL+1;
 for(let i=0;i<n;i++)a[i]=id[i*4+3]/255;
 for(let y=0;y<H;y++){const o=y*W;let s=0;for(let x=-WALL;x<=WALL;x++)s+=a[o+Math.min(W-1,Math.max(0,x))];for(let x=0;x<W;x++){tmp[o+x]=s/span;s+=a[o+Math.min(W-1,x+WALL+1)]-a[o+Math.max(0,x-WALL)];}}
 for(let x=0;x<W;x++){let s=0;for(let y=-WALL;y<=WALL;y++)s+=tmp[Math.min(H-1,Math.max(0,y))*W+x];for(let y=0;y<H;y++){a[y*W+x]=s/span;s+=tmp[Math.min(H-1,y+WALL+1)*W+x]-tmp[Math.max(0,y-WALL)*W+x];}}
 const normals=new ImageData(W,H),nd=normals.data;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=y*W+x,j=i*4,dx=(a[x<W-1?i+1:i]-a[x>0?i-1:i])/2,dy=(a[y<H-1?i+W:i]-a[y>0?i-W:i])/2;
  if(dx===0&&dy===0){nd[j]=nd[j+1]=128;nd[j+2]=255;}
  else{const nx=SLOPE*dx,ny=-SLOPE*dy,l=1/Math.sqrt(nx*nx+ny*ny+1);nd[j]=(nx*l*.5+.5)*255;nd[j+1]=(ny*l*.5+.5)*255;nd[j+2]=(l*.5+.5)*255;}
  nd[j+3]=255;
  // Preserve original antialiased stroke alpha so thin micro-time and room captions never get diluted by the 5x5 normal blur.
  id[j]=id[j+1]=id[j+2]=255;
 }
 g.putImageData(img,0,0);bump.getContext('2d').putImageData(normals,0,0);
 return{mask,bump};
}
function ink(hex){
 const c=new Color(hex),l=.2126*c.r+.7152*c.g+.0722*c.b;
 return(l+.05)/.0544>=1.05/(l+.05)?'#0e0e0e':'#ffffff';
}
function decal(slab){
 const e=slab.e;
 if(e.sample||slab.decal)return;
 const b=slab.mesh.geometry.userData.bevel,fw=slab.w-2*b,fd=slab.d-2*b,k=Math.min(DECAL,1024/Math.max(fw,fd)),W=Math.round(fw*k),H=Math.round(fd*k);
 const key=`${e.course}|${e.start}|${e.end}|${e.room||''}|${e.conflict?1:0}|${W}|${H}`;
 let entry=engravings.get(key);
 if(!entry){
  const art=engrave(e,W,H,k,fw,fd);
  if(!art)return;
  const map=release(new CanvasTexture(art.mask)),normalMap=release(new CanvasTexture(art.bump));
  map.anisotropy=normalMap.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  entry={map,normalMap,users:0,e,W,H,k,fw,fd};
  engravings.set(key,entry);
 }
 entry.users++;slab.engraving=key;
 slab.decal=new Mesh(new PlaneGeometry(fw,fd),new MeshStandardMaterial({color:ink(e.color),map:entry.map,normalMap:entry.normalMap,roughness:.55,metalness:0,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
 slab.decal.rotation.x=-Math.PI/2;slab.decal.position.y=slab.h+.002;slab.decal.receiveShadow=true;
 slab.mesh.add(slab.decal);
}

function retire(slab){
 if(hovered===slab)setHover(null);
 if(reduce.matches){dispose(slab);return;}
 dying.add(slab);
}
function dispose(slab){
 if(glowSlab===slab){nowPip.removeFromParent();nowPip.visible=false;glowSlab=null;}
 slab.mesh.removeFromParent();
 slab.mesh.material.dispose();
 if(slab.aura){slab.aura.removeFromParent();slab.aura.geometry.dispose();slab.aura.material.dispose();slab.aura=null;}
 if(slab.decal){slab.decal.removeFromParent();slab.decal.geometry.dispose();slab.decal.material.dispose();slab.decal=null;}
 releaseGeo(slab.mesh.geometry);
 const entry=engravings.get(slab.engraving);
 if(entry&&!--entry.users){entry.map.dispose();entry.normalMap.dispose();engravings.delete(slab.engraving);}
 dying.delete(slab);
}
function disposeAll(){
 for(const slab of [...slabs.values()])dispose(slab);
 slabs.clear();
 for(const slab of [...dying])dispose(slab);
 dying.clear();
 disposeBoard();
 nowGroup.removeFromParent();
 nowBar.geometry.dispose();nowBar.material.dispose();
 nowTrace.geometry.dispose();nowTrace.material.dispose();
 nowBead.geometry.dispose();nowBead.material.dispose();
 nowTickR.geometry.dispose();nowTickR.material.dispose();
 nowDisc.geometry.dispose();nowDisc.material.dispose();
 nowPip.removeFromParent();nowPip.geometry.dispose();nowPip.material.dispose();
 nowPipBezel.geometry.dispose();nowPipBezel.material.dispose();
 nowPipHalo.geometry.dispose();nowPipHalo.material.dispose();
 floor.geometry.dispose();floor.material.dispose();
 ground.geometry.dispose();ground.material.map?.dispose();ground.material.dispose();
 for(const entry of geometries.values())entry.geo.dispose();
 geometries.clear();
 for(const entry of engravings.values()){entry.map.dispose();entry.normalMap.dispose();}
 engravings.clear();
 brushedRoughTex?.dispose();brushedRoughTex=null;
 brushedBumpTex?.dispose();brushedBumpTex=null;
 auraTex?.dispose();auraTex=null;
 scene.environment?.dispose();scene.environment=null;
 renderer.dispose();
}

let isSampleWeek=true;
function build(skipResize){
 const m=window.weekModel,hasReal=!!m?.events?.length,model=hasReal?m:{min:540,max:1260,events:SAMPLE};
 isSampleWeek=!hasReal;
 const reset=model.min!==hours.min||model.max!==hours.max;
 const freq=new Map();
 for(const e of model.events)freq.set(e.course,(freq.get(e.course)||0)+1);
 if(reset){makeBoard(model);if(!skipResize)resize();}
 const seen=new Set();
 let order=0;
 for(const e of model.events){
  const n=e.sample?Math.ceil(e.ects/3):freq.get(e.course);
  const sKey=[e.day,e.start,e.end,e.lane,e.lanes,n,e.color,e.conflict,e.review,e.sample,hours.min,hours.max].join('|');
  seen.add(e.id);
  const old=slabs.get(e.id);
  if(old?.sig===sKey)continue;
  if(old)retire(old);
  const slab=makeSlab(e,order++,n);
  slab.sig=sKey;
  slabs.set(e.id,slab);
 }
 for(const [id,slab] of slabs)if(!seen.has(id)){retire(slab);slabs.delete(id);}
 if(firstBuild&&!reduce.matches)introGlintPending=true;
 firstBuild=false;
 bumpDom();
 marked(true);
 syncNowBeam();
 measure();
 wake();
}

function restyle(){
 pal=palette();
 light();
 danger.set(pal.danger);
 if(board){
  styleBoard(board.material);
  if(insetBed){insetBed.material.color.set(pal.inset);insetBed.material.metalness=pal.dark?.14:.02;insetBed.material.roughness=pal.dark?.72:.86;}
  if(bolts)bolts.material.color.set(pal.bolt);
  if(boltPins)boltPins.material.color.set(pal.boltPin);
  if(feet){feet.material.color.set(pal.foot);feet.material.metalness=pal.dark?.68:.38;}
  if(underside){underside.material.metalness=pal.dark?.48:.14;drawUnderside();}
  drawLabels();drawGround();
 }
 nowBar.material.color.set(pal.accent);
 nowTrace.material.color.set(pal.accent);
 nowBead.material.color.set(pal.accent);
 nowTickR.material.color.set(pal.accent);
 nowDisc.material.color.set(pal.accent);
 nowDisc.material.blending=pal.dark?AdditiveBlending:NormalBlending;
 nowPip.material.color.set(pal.accent);
 nowPipBezel.material.color.set(pal.dark?'#14161c':'#242730');
 nowPipHalo.material.color.set(pal.accent);
 nowPipHalo.material.blending=pal.dark?AdditiveBlending:NormalBlending;
 for(const slab of slabs.values()){
  if(slab.e.sample){slab.mesh.material.color.set(pal.chrome);slab.mesh.material.envMapIntensity=pal.dark?1.32:1.18;}
  slab.flat=flatColor(slab.e);slab.full=flatColor(slab.e,0);
 }
 wake();
}

// Exact analytical damped-harmonic-oscillator spring; returns true while still moving.
function spring(s,to,k,c,dt){
 const x0=s.x-to,v0=s.v,w0=Math.sqrt(k),z=c/(2*w0);
 let x,v;
 if(z<1-1e-4){
  const wd=w0*Math.sqrt(1-z*z),e=Math.exp(-z*w0*dt),co=Math.cos(wd*dt),si=Math.sin(wd*dt),B=(v0+z*w0*x0)/wd;
  x=e*(x0*co+B*si);
  v=e*((B*wd-z*w0*x0)*co-(x0*wd+z*w0*B)*si);
 }else if(z<=1+1e-4){
  const e=Math.exp(-w0*dt),B=v0+w0*x0;
  x=e*(x0+B*dt);
  v=e*(v0-w0*B*dt);
 }else{
  const sq=Math.sqrt(z*z-1),r1=-w0*(z-sq),r2=-w0*(z+sq),c1=(v0-r2*x0)/(r1-r2),c2=x0-c1,e1=Math.exp(r1*dt),e2=Math.exp(r2*dt);
  x=c1*e1+c2*e2;
  v=c1*r1*e1+c2*r2*e2;
 }
 s.x=to+x;s.v=v;
 if(Math.abs(x)<1e-4&&Math.abs(v)<1e-4){s.x=to;s.v=0;return false;}
 return true;
}
const hax={x:0,v:0},hay={x:0,v:0},haz={x:0,v:0};

// ---- Tiles in the air -------------------------------------------------------------------------------------------
const G=22,DEAL=40,GRIP=600,SLIP=.25,SKY_G=10,HOVER=.55;
const sweep=(a,b)=>a.e.day-b.e.day||a.e.start-b.e.start||a.e.lane-b.e.lane;
let sky=null,deal=null,rising=false,armed=false,topArmed=false,anyDealt=false,prevP=-1,pMoved=0,heading=0;
function anyAir(){
 for(const s of slabs.values())if(s.air)return true;
 return false;
}
function fillAir(){
 airList.length=0;
 for(const s of slabs.values())if(s.air)airList.push(s);
}
function fillFloor(){
 floorList.length=0;
 for(const s of slabs.values())if(s.air&&s.air.mode==='floor')floorList.push(s);
}
// Closed-form half vertical extent of an oriented slab box (zero allocation).
function halfY(slab,q,s){
 const x=q.x,y=q.y,z=q.z,w=q.w;
 const hx=slab.w*.5*s.x,hy=slab.h*.5*s.y,hz=slab.d*.5*s.z;
 return Math.abs(2*(x*y+w*z))*hx+Math.abs(1-2*(x*x+z*z))*hy+Math.abs(2*(y*z-w*x))*hz;
}
function slot(slab,out){
 week.localToWorld(out.copy(slab.home).setY(slab.h/2));
 return air.worldToLocal(out);
}
const slotQ=out=>out.copy(air.quaternion).invert().multiply(week.quaternion);
function takeOff(slab,kind){
 if(hovered===slab)setHover(null);
 air.attach(slab.mesh);
 const m=slab.mesh,s=m.scale.clone();
 slab.air={kind,mode:'',t0:0,c:m.position.clone().add(v1.set(0,slab.h/2*s.y,0).applyQuaternion(m.quaternion)),q:m.quaternion.clone(),s,v:new Vector3(),w:new Vector3(),rest:0,bank:0};
 return slab.air;
}
function place(slab){
 const a=slab.air,m=slab.mesh;
 m.quaternion.copy(a.q);m.scale.copy(a.s);
 m.position.copy(a.c).sub(v1.set(0,slab.h/2*a.s.y,0).applyQuaternion(a.q));
}
function seat(slab,squash=.22){
 week.add(slab.mesh);
 slab.mesh.position.copy(slab.home);slab.mesh.quaternion.identity();slab.mesh.scale.set(1,1,1);slab.mesh.visible=true;
 slab.air=null;slab.y=slab.v=0;slab.lift.x=slab.lift.v=0;slab.rx.x=slab.rx.v=slab.rz.x=slab.rz.v=0;slab.sq.x=squash;slab.sq.v=0;
 if(squash){thud(slab);emitRipple(slab.home.x,slab.home.z,.55+slab.h*.5);}
}
function dropped(slab,now){
 const a=slab.air;
 if(a?.kind!=='deal')return 1;
 return a.mode==='deal'&&now>=a.t0?Math.min(1,(now-a.t0)/200):0;
}
function settleAll(){
 fillAir();
 for(let i=0;i<airList.length;i++)seat(airList[i],0);
 sky=deal=null;
}
function stamp(slab){
 const el=calendarWrap.querySelector(`.meeting[data-event="${CSS.escape(slab.e.id)}"]`);
 if(!el)return;
 slab.dealt=anyDealt=true;slab.mesh.visible=false;
 if(slab.aura)slab.aura.visible=false;
 el.style.setProperty('--dealt','1');
 el.animate([{transform:'scale(1.1)',transformOrigin:'center'},{transform:'none',transformOrigin:'center'}],{duration:200,easing:EASE});
 el.animate([{opacity:1},{opacity:0}],{duration:200,easing:EASE,pseudoElement:'::after'});
}
function undeal(){
 anyDealt=false;
 for(const slab of slabs.values())if(slab.dealt){slab.dealt=false;slab.mesh.visible=true;}
 for(const el of calendarWrap.querySelectorAll('.meeting'))el.style.removeProperty('--dealt');
}
function hoverAt(slab,height,out){
 week.localToWorld(out.copy(slab.home).setY(0));
 out.y+=height+slab.h/2*slab.air.s.y;
 return air.worldToLocal(out);
}
function lift(now){
 const list=[];
 for(const s of slabs.values())if(!s.air&&!s.dealt)list.push(s);
 if(!list.length)return;
 list.sort(sweep);
 // Cascading orbital lift: 18ms stagger Mon->Fri with sculptural crest & banking roll during hover.
 list.forEach((slab,i)=>{const a=takeOff(slab,'deal');a.mode='hover';a.up=now+i*18;a.bank=(i%2?1:-1)*.08;a.phase=i*.22;});
 deal={phase:'hover'};
}
function edgeDistance(c,dir){
 const p=air.localToWorld(v2.copy(c)),d=v3.copy(dir).applyQuaternion(air.quaternion);
 const hx=size.w/2*week.scale.x,hz=size.d/2*week.scale.z,ox=week.position.x,oz=week.position.z;
 const t=(pos,dv,o,h)=>dv>1e-6?(o+h-pos)/dv:dv<-1e-6?(o-h-pos)/dv:Infinity;
 return Math.max(0,Math.min(t(p.x,d.x,ox,hx),t(p.z,d.z,oz,hz)));
}
function fling(slab,omega){
 const a=takeOff(slab,'fling'),c=a.c;
 const dir=v1.set(-omega*c.z,0,omega*c.x).normalize().addScaledVector(v2.set(c.x,0,c.z).normalize(),.35).setY(0).normalize().clone();
 const vy=2.6+Math.random()*1.2,T=(vy+Math.sqrt(vy*vy+2*G*Math.max(.1,c.y-floor.position.y)))/G;
 a.v.copy(dir).multiplyScalar((edgeDistance(c,dir)+.3+Math.random()*.8)/T).setY(vy);
 a.w.copy(v2.crossVectors(UP,dir).normalize()).multiplyScalar(6+Math.random()*4);
 a.mode='fly';
}
function skyward(slab,c,out,grow=1){
 const a=slab.air,s=a.s;
 out.setFromMatrixColumn(camera.matrixWorld,1).multiplyScalar(a.dy).addScaledVector(sw3.setFromMatrixColumn(camera.matrixWorld,0),a.dx).applyQuaternion(swq.copy(air.quaternion).invert());
 const w=air.localToWorld(sw1.copy(c)),ndcP=sw2.copy(w).project(camera);
 // Behind the lens it is out of sight already (and its projection is mirrored, so the sums below would never end).
 if(ndcP.z>1)return 0;
 const unit=camera.position.distanceTo(w)*Math.tan(camera.fov*Math.PI/360);
 const side=Math.abs(a.dx)>1e-3?(1.1-ndcP.x*Math.sign(a.dx))*unit*camera.aspect/Math.abs(a.dx):Infinity;
 return Math.min(side,(1.1-ndcP.y)*unit/a.dy)+Math.hypot(slab.w*s.x,slab.h*s.y,slab.d*s.z)/2*grow;
}
const eye=out=>air.worldToLocal(out.copy(camera.position));
function throwUp(now){
 undeal();
 const list=[];
 for(const s of slabs.values())if(!s.air&&s.mesh.visible&&now>=s.start)list.push(s);
 if(!list.length)return;
 list.sort(sweep);
 list.forEach((slab,i)=>{
  const a=takeOff(slab,'sky');
  // Each leaves along its own line: up and outward from its screen position so the week erupts past the lens.
  const at=air.localToWorld(v2.copy(a.c)).project(camera);
  const ax=at.x*camera.aspect*.85,ay=1+Math.max(0,at.y)*.5,al=Math.hypot(ax,ay);
  a.dx=ax/al;a.dy=ay/al;a.near=1;
  const reach=Math.max(.5,skyward(slab,a.c,v1));
  const boost=1+(Math.random()-.5)*.12;
  a.mode='up';a.t0=now+i*12;a.pace=reach/.3;
  a.v.copy(v1).multiplyScalar(reach/.3*boost+SKY_G*.15);
  a.v.addScaledVector(v2.setFromMatrixColumn(camera.matrixWorld,0).applyQuaternion(q1.copy(air.quaternion).invert()),(Math.random()-.5)*1.4);
  a.w.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize().multiplyScalar(3.4+Math.random()*2.4);
  const u=Math.min(a.s.x,a.s.z);a.pop=new Vector3(u,u,u);
 });
 sky={phase:'up',t:now};
}
function stepAir(now,dt,p,R,e){
 rising=false;
 if(reduce.matches)return false;
 let moving=false;
 if(Math.abs(p-prevP)>.2/dock){heading=Math.sign(p-prevP);prevP=p;pMoved=now;}
 const omega=orbit.yaw.v;
 if(p<=FREE&&!orbit.home&&!sky)for(const slab of slabs.values()){
  if(slab.air||now<slab.start||Math.abs(slab.y)>.02){slab.slip=0;continue;}
  const over=!!orbit.drag?.moved&&Math.abs(omega)>3&&omega*omega*(Math.hypot(slab.home.x,slab.home.z)+1.5)*(1+.8*slab.h)>GRIP;
  slab.slip=over?(slab.slip||0)+dt:0;
  if(slab.slip>SLIP){slab.slip=0;fling(slab,omega);}
 }
 if(p<=FREE&&!sky&&!deal)topArmed=true;
 if(topArmed&&heading>0&&p>.05&&R){topArmed=false;if(!anyAir())lift(now);}
 if(anyDealt&&(e<.995||R?.el!==calendarWrap))undeal();
 if(!armed&&p>=.95&&!anyAir())armed=true;
 if(armed&&R&&heading<0&&p<.9){armed=false;throwUp(now);}
 fillAir();
 if(!airList.length){sky=deal=null;return false;}
 if(deal?.phase==='hover'&&(e>=.995||now-pMoved>200&&p>FREE||heading<0||p<=FREE)){
  const dealing=airList.filter(s=>s.air.kind==='deal').sort(sweep),gap=Math.min(DEAL,240/Math.max(1,dealing.length));
  dealing.forEach((slab,i)=>{const a=slab.air;a.mode='deal';a.t0=now+i*gap;a.from=null;});
  deal.phase='deal';
 }
 let flungCount=0,allFlungFloor=true;
 for(let i=0;i<airList.length;i++){
  const a=airList[i].air;
  if(a.kind==='fling'){flungCount++;if(!(a.mode==='floor'&&now-a.rest>350))allFlungFloor=false;}
 }
 const urgent=p>FREE;
 if(flungCount&&(urgent||Math.abs(omega)<1.2&&allFlungFloor)){
  const hop=airList.filter(s=>s.air.kind==='fling'&&s.air.mode!=='hop').sort(sweep);
  hop.forEach((slab,i)=>{const a=slab.air;a.mode='hop';a.t0=now+i*(urgent?18:DEAL);a.from=null;});
 }
 if(sky?.phase==='up'&&(airList.every(s=>s.air.kind!=='sky'||s.air.mode==='wait')||now-sky.t>700))sky.phase='wait';
 if(sky?.phase==='wait'&&(now-pMoved>160||p<.25||heading>0&&p>.95)){
  const fast=heading>0&&p>.95;
  airList.filter(s=>s.air.mode==='wait').sort(sweep).forEach((slab,i)=>{const a=slab.air;a.mode='drop';a.t0=now+i*(fast?10:DEAL);a.reach=undefined;});
  sky.phase='drop';
 }
 for(let i=0;i<airList.length;i++){
  const slab=airList[i],a=slab.air,c=a.c,m=slab.mesh;
  moving=true;
  if(a.mode==='hover'||a.mode==='deal'&&now<a.t0){
   if(now<slab.start){m.visible=false;place(slab);continue;}
   m.visible=true;
   // Sculptural crest height + gentle banking roll while hovering across the orbital scroll lift.
   const crest=now>=a.up?HOVER+Math.sin(now*.0032+a.phase)*.09:0;
   const to=hoverAt(slab,crest,v2);
   hax.x=c.x;hax.v=a.v.x;hay.x=c.y;hay.v=a.v.y;haz.x=c.z;haz.v=a.v.z;
   spring(hax,to.x,240,28,dt);spring(hay,to.y,240,28,dt);spring(haz,to.z,240,28,dt);
   c.set(hax.x,hay.x,haz.x);a.v.set(hax.v,hay.v,haz.v);
   slotQ(q1);
   if(now>=a.up)q1.multiply(q2.setFromAxisAngle(UP,Math.sin(now*.0026+a.phase)*a.bank));
   a.q.slerp(q1,1-Math.exp(-dt*14));
   const u=Math.min(week.scale.x,week.scale.z);a.s.lerp(v3.set(u,u,u),1-Math.exp(-dt*14));
   place(slab);continue;
  }
  if(a.mode==='deal'){
   const to=slot(slab,v2);
   if(!a.from){a.from=c.clone();a.fq=a.q.clone();a.fs=a.s.clone();m.visible=true;}
   const u=Math.min(1,(now-a.t0)/200);
   c.lerpVectors(a.from,to,u*(.35+.65*u));
   a.q.slerpQuaternions(a.fq,slotQ(q1),smooth(u));a.s.lerpVectors(a.fs,week.scale,u);
   if(u>=1){const onPlanner=e>=.995&&R?.el===calendarWrap&&!slab.e.sample;seat(slab,onPlanner?0:.22);if(onPlanner)stamp(slab);continue;}
   place(slab);continue;
  }
  if(now<a.t0&&a.mode!=='floor'&&a.mode!=='hop')continue;
  if(a.mode==='fly'){
   a.v.y-=G*dt;c.addScaledVector(a.v,dt);
   const turn=a.w.length();if(turn>1e-4)a.q.premultiply(q1.setFromAxisAngle(v1.copy(a.w).divideScalar(turn),turn*dt));
   const half=halfY(slab,a.q,a.s);
   if(c.y-half<=floor.position.y&&a.v.y<0){
    c.y=floor.position.y+half;
    if(a.v.y<-3){a.v.y*=-.22;a.w.multiplyScalar(.45);a.v.x*=.6;a.v.z*=.6;}
    else{a.v.y=0;a.mode='floor';a.rest=now;}
   }
  }else if(a.mode==='floor'||a.mode==='hop'&&now<a.t0){
   const k=Math.exp(-dt*7);a.v.x*=k;a.v.z*=k;c.x+=a.v.x*dt;c.z+=a.v.z*dt;
   const f=v1.set(1,0,0).applyQuaternion(a.q);
   a.q.slerp(q1.setFromAxisAngle(UP,Math.atan2(-f.z,f.x)),1-Math.exp(-dt*12));
   c.y=floor.position.y+halfY(slab,a.q,a.s);
  }else if(a.mode==='hop'){
   if(!a.from){a.from=c.clone();a.fq=a.q.clone();a.fs=a.s.clone();a.dur=420+Math.min(140,a.from.distanceTo(slot(slab,v2))*30);}
   const u=Math.min(1,(now-a.t0)/a.dur),to=slot(slab,v2);
   c.lerpVectors(a.from,to,u).addScaledVector(UP,(1.2+a.from.distanceTo(to)*.12)*4*u*(1-u));
   a.q.slerpQuaternions(a.fq,slotQ(q1),smooth(u));a.s.lerpVectors(a.fs,week.scale,u);
   if(u>=1){seat(slab);continue;}
  }else if(a.mode==='up'){
   if(a.v.lengthSq()>1e-8)a.v.addScaledVector(v1.copy(a.v).normalize(),-SKY_G*dt);
   c.addScaledVector(a.v,dt);
   const turn=a.w.length();if(turn>1e-4)a.q.premultiply(q1.setFromAxisAngle(v1.copy(a.w).divideScalar(turn),turn*dt));
   a.s.lerp(a.pop,1-Math.exp(-dt*14));
   if(a.near>.3){const k=Math.exp(-dt*4.6);a.near*=k;c.lerp(eye(v2),1-k);}
   const left=skyward(slab,c,v1),short=a.pace-a.v.dot(v1);
   rising=true;
   if(short>0)a.v.addScaledVector(v1,short);
   if(left<=0){m.visible=false;if(sky?.phase==='drop'){a.mode='drop';a.t0=now;a.reach=undefined;}else a.mode='wait';}
  }else if(a.mode==='drop'){
   const to=slot(slab,v2),reach=Math.max(.5,skyward(slab,to,v3,2.2));
   if(a.reach===undefined){a.reach=reach;a.fq=a.q.clone();a.fs=a.s.clone();m.visible=true;}
   const u=Math.min(1,(now-a.t0)/300),out=1-u*(.35+.65*u);
   c.copy(to).addScaledVector(v3,a.reach*out).lerp(eye(v1),.55*out);
   a.q.slerpQuaternions(a.fq,slotQ(q1),smooth(u));a.s.lerpVectors(a.fs,week.scale,u);
   if(u>=1){seat(slab);continue;}
  }
  if(a.mode!=='wait')place(slab);
 }
 // Tiles resting on the floor nudge apart rather than overlap.
 fillFloor();
 for(let i=0;i<floorList.length;i++)for(let j=i+1;j<floorList.length;j++){
  const si=floorList[i],sj=floorList[j],a=si.air.c,b=sj.air.c;
  const min=.45*(Math.min(si.w,si.d)+Math.min(sj.w,sj.d));
  const dx=b.x-a.x,dz=b.z-a.z,dist=Math.hypot(dx,dz);
  if(dist>1e-4&&dist<min){const push=(min-dist)/2/dist;a.x-=dx*push;a.z-=dz*push;b.x+=dx*push;b.z+=dz*push;place(si);place(sj);}
 }
 fillAir();
 if(sky&&!airList.some(s=>s.air.kind==='sky'))sky=null;
 if(deal&&!airList.some(s=>s.air.kind==='deal'))deal=null;
 return moving;
}

// Scroll distance at which the planner sheet docks under the header: the morph's end point.
function measure(){
 const bar=parseFloat(getComputedStyle(root).getPropertyValue('--bar'))||76;
 dock=Math.max(1,Math.min(planner.offsetTop-bar,root.scrollHeight-innerHeight));
 dockMark.style.top=dock-1+'px';
}

let sized='';
function resize(){
 const w=stage.clientWidth,h=stage.clientHeight;
 if(!w||!h)return;
 const k=`${w}x${h}@${pixelRatio}`;
 if(k!==sized){sized=k;renderer.setSize(w,h,false);}
 camera.aspect=w/h;
 const stacked=!grid.matches,heroH=hero.offsetHeight;
 const placeEl=el=>{let l=0,t=0;for(let n=el;n&&n!==hero;n=n.offsetParent){l+=n.offsetLeft;t+=n.offsetTop;}return{l,t,r:l+el.offsetWidth,b:t+el.offsetHeight};};
 const lines=[...copy.querySelectorAll('.line>span')].map(placeEl),first=lines[0],end=lines[lines.length-1],facts=placeEl(copy.querySelector('.hero-sub'));
 let dist,cx,cy;
 if(stacked){
  const sa=Math.sin(HERO_AZ),ca=Math.cos(HERO_AZ),se=Math.sin(HERO_EL),ce=Math.cos(HERO_EL),pts=[];
  for(const y of [-BOARD,SLAB]){
   const quad=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>[i*size.w/2,j*size.d/2]);
   quad.forEach(([x0,z0],n)=>{const[x1,z1]=quad[(n+1)%4];for(let t=0;t<8;t++){const x=x0+(x1-x0)*t/8,z=z0+(z1-z0)*t/8;pts.push([x*ca-z*sa,y*ce-x*sa*se-z*ca*se]);}});
  }
  const spanX=Math.max(...pts.map(q=>q[0]))-Math.min(...pts.map(q=>q[0]));
  const topLimit=x=>(x<end.r+16?end.b:first.b)+8,fl=Math.max(end.b+90,facts.t-14);
  const room=sc=>{
   let lo=-Infinity,hi=Infinity;
   for(const[X,Y]of pts){lo=Math.max(lo,topLimit(w/2+sc*X)+sc*Y);hi=Math.min(hi,fl+sc*Y);}
   return[lo,hi];
  };
  let good=0,bad=PHONE_WIDTH*w/spanX;
  if(room(bad).reduce((l,hi)=>hi-l)>=0)good=bad;else for(let n=0;n<24;n++){const mid=(good+bad)/2,[l,hi]=room(mid);if(hi>=l)good=mid;else bad=mid;}
  const sc=Math.max(good,1e-3)*PHONE_FIT,[lo,hi]=room(sc);
  cx=.5;cy=(Number.isFinite(lo)&&hi>=lo?lo+(hi-lo)*.45:(end.b+fl)/2)/h;
  dist=h/(2*LAND*sc);
 }else{
  const left=end.r+w*.02,right=w*1.07,top=(first.t+first.b)/2,bottom=heroH*.95;
  cx=(left+right)/2/w;cy=(top+bottom)/2/h;
  const radius=Math.hypot(size.w,size.d)/2*FIT,boxW=(right-left)/w*.82,boxH=(bottom-top)/h;
  dist=Math.max(radius/(LAND*boxH),radius/(LAND*camera.aspect*boxW));
 }
 view={w,h,stacked,dist,ox:-(cx-.5)*w,oy:-(cy-.5)*h};
 bumpDom();
 measure();
 wake();
}

function progress(){
 return scrollY>=dock-1?1:Math.max(0,scrollY/dock);
}

function gridRect(){
 if(!grid.matches)return null;
 if(gridRectCache.epoch===domEpoch)return gridRectCache.rect;
 let rect=null;
 if(!calendarWrap.hidden){
  if(!gridRectCache.cols)gridRectCache.cols=calendarWrap.querySelectorAll('.day-column');
  const cols=gridRectCache.cols;
  if(cols.length>=5){
   const a=cols[0].getBoundingClientRect(),b=cols[4].getBoundingClientRect();
   if(a.height)rect={l:a.left,r:b.right,t:a.top,b:a.bottom,el:calendarWrap};
  }
 }else if(!emptyState.hidden){
  const r=emptyState.getBoundingClientRect();
  if(r.height)rect={l:r.left+24,r:r.right-24,t:r.top+24,b:r.bottom-24,el:emptyState};
 }
 gridRectCache.rect=rect;gridRectCache.epoch=domEpoch;
 return rect;
}

function landing(R){
 const hh=view.dist*LAND,hw=hh*view.w/view.h;
 const wx=px=>(px/view.w*2-1)*hw,wz=py=>(py/view.h*2-1)*hh;
 const gx0=colX(0),gx1=colX(4)+colW(4),gz0=timeZ(hours.min),gz1=timeZ(hours.max);
 const sx=(wx(R.r)-wx(R.l))/(gx1-gx0),sz=(wz(R.b)-wz(R.t))/(gz1-gz0);
 return{sx,sz,tx:wx(R.l)-gx0*sx,tz:wz(R.t)-gz0*sz};
}

// Cursor key light sweeping dramatic keynote specular across bevels.
const boardPlane=new Plane(),aim=new Vector3();
let lightIn=0;
function cursorLight(dt,calm,still){
 const want=!still&&pointer.inside&&pointer.type!=='touch'&&!coarse.matches?1:0;
 let moving=false;
 if(Math.abs(want-lightIn)<.01)lightIn=want;
 else{lightIn+=(want-lightIn)*(1-Math.exp(-dt*10));moving=true;}
 spot.intensity=(pal.dark?13:10)*lightIn*smooth(calm*1.2-.2);
 if(!lightIn)return moving;
 const rect=getCanvasRect();
 ndc.set((pointer.cx-rect.left)/rect.width*2-1,-((pointer.cy-rect.top)/rect.height)*2+1);
 ray.setFromCamera(ndc,camera);
 if(!ray.ray.intersectPlane(boardPlane.setFromNormalAndCoplanarPoint(UP,aim.set(0,0,0)).applyMatrix4(week.matrixWorld),aim))return moving;
 const lx=springs.lx,lz=springs.lz;
 if(lightIn<.05){lx.x=aim.x;lz.x=aim.z;lx.v=lz.v=0;}
 else{spring(lx,aim.x,50,12,dt);spring(lz,aim.z,50,12,dt);}
 spot.position.set(lx.x,aim.y+1.6,lz.x);
 return moving||Math.abs(aim.x-lx.x)+Math.abs(aim.z-lz.x)>.02||Math.abs(lx.v)+Math.abs(lz.v)>.05;
}

function setStage(opacity){
 const q=Math.round(opacity*100)/100;
 if(q!==stageOp){stageOp=q;stage.style.opacity=q>=1?'':String(q);}
}
function clearTarget(){
 if(!targetEl)return;
 targetEl.style.removeProperty('--chrome');targetEl.style.removeProperty('--blocks');targetEl.style.opacity='';
 targetEl=null;targetKey='';
}
function setTarget(el,chrome,blocks){
 if(targetEl!==el)clearTarget();
 if(!el)return;
 targetEl=el;
 const c=Math.round(chrome*100)/100,b=Math.round(blocks*100)/100,next=c+'|'+b;
 if(next===targetKey)return;
 targetKey=next;
 if(el===calendarWrap){el.style.setProperty('--chrome',String(c));el.style.setProperty('--blocks',String(b));}
 else el.style.opacity=b>=1?'':String(b);
}
function clipStage(R){
 const el=R?.el||null;
 if(clipCache.epoch!==domEpoch||clipCache.el!==el){
  clipCache.plannerTop=Math.round(planner.getBoundingClientRect().top);
  clipCache.el=el;
  clipCache.elTop=el?Math.round(el.getBoundingClientRect().top):0;
  clipCache.sidebarRect=el&&!drawer.matches?sidebar.getBoundingClientRect():null;
  clipCache.epoch=domEpoch;
 }
 const top=clipCache.plannerTop,W=view.w,H=view.h;
 let holes='',soft='';
 if(top<H){
  const bottom=R?Math.max(top,clipCache.elTop):H;
  soft=`linear-gradient(#000 ${top}px,#0000 ${top}px,#0000 ${bottom}px,#000 ${bottom+20}px)`;
  if(R&&!drawer.matches){const s=clipCache.sidebarRect;if(s&&s.width&&s.bottom>bottom)holes+=` M${Math.round(s.left)} ${bottom}H${Math.round(s.right)}V${Math.round(s.bottom)}H${Math.round(s.left)}Z`;}
 }
 setCut(holes?`path(evenodd,"M0 0H${W}V${H}H0Z${holes}")`:'',soft);
}
function setCut(path,band){
 if(path!==clip){clip=path;stage.style.clipPath=path;}
 if(band!==mask){mask=band;stage.style.maskImage=stage.style.webkitMaskImage=band;}
}

function setHover(slab){
 if(hovered===slab)return;
 hovered=slab;
 tip.classList.toggle('on',!!slab);
 if(!slab)return;
 const head=document.createElement('span'),dot=document.createElement('i'),code=document.createElement('span');
 head.className='tip-head';
 dot.className='tip-dot';dot.style.background=slab.e.color||'var(--accent)';
 code.className='tip-code';code.textContent=slab.e.course||'';
 head.append(dot,code);
 if(slab.glow||slab.e.conflict){
  const badge=document.createElement('span');
  badge.className=slab.e.conflict?'tip-tag is-danger':'tip-tag is-now';
  badge.textContent=slab.e.conflict?'Επικάλυψη':'Τώρα';
  head.append(badge);
 }
 const name=document.createElement('b'),when=document.createElement('span');
 name.textContent=slab.e.name;
 when.className='tip-meta';
 when.textContent=[`${DAYS[slab.e.day]} ${hhmm(slab.e.start)}–${hhmm(slab.e.end)}`,slab.e.room].filter(Boolean).join(' · ');
 tip.replaceChildren(head,name,when);
}

// Zero-allocation raycast picking.
function cast(x,y){
 const rect=getCanvasRect();
 ndc.set((x-rect.left)/rect.width*2-1,-((y-rect.top)/rect.height)*2+1);
 ray.setFromCamera(ndc,camera);
 pickList.length=0;
 if(board)pickList.push(board);
 for(const s of slabs.values())if(s.mesh.visible)pickList.push(s.mesh);
 hitOut.length=0;
 ray.intersectObjects(pickList,false,hitOut);
 const hit=hitOut[0];
 const slab=hit?.object.userData.slab;
 return{slab:slab&&!slab.e.sample&&!slab.air?slab:null,board:!!hit};
}
const pick=(x,y)=>cast(x,y).slab;
function touch(){
 const o=week.worldToLocal(v1.copy(ray.ray.origin)),d=week.worldToLocal(v2.copy(ray.ray.origin).add(ray.ray.direction)).sub(o);
 if(d.y>-1e-4)return false;
 field.x=o.x-d.x*o.y/d.y;field.z=o.z-d.z*o.y/d.y;
 return true;
}

function step(now){
 const dt=last?Math.min(.05,(now-last)/1000):1/60;
 last=now;
 const t=now/1000,still=reduce.matches;
 let moving=false;
 if(still)shown.x=shown.v=0;
 else if(spring(shown,progress(),160,25.3,dt))moving=true;
 else{shown.x=progress();shown.v=0;}
 const p=Math.min(1,Math.max(0,shown.x));
 const R=still?null:gridRect();
 const e=R?smooth((p-.04)/.84):0,tilt=R?0:smooth(p),calm=1-e;
 if(!still){
  moving=spring(springs.intro,1,26,9,dt)|spring(springs.dolly,1,34,7,dt)|moving;
  moving=spring(springs.field,field.on&&p<.3&&e<.02?1:0,120,18,dt)|spring(feel.thud,0,150,11,dt)|moving;
  const follow=pointer.inside&&!orbit.drag;
  moving=spring(springs.cx,follow?pointer.x:0,38,9,dt)|moving;
  moving=spring(springs.cy,follow?pointer.y:0,38,9,dt)|moving;
  const a=orbit.aim;
  const held=orbit.drag&&p<=FREE;
  if(held){
   moving=spring(orbit.yaw,a.yaw,170,19,dt)|spring(orbit.pitch,a.pitch,170,19,dt)|moving;
  }else if(p>FREE||orbit.home){
   orbit.yaw.x=Math.atan2(Math.sin(orbit.yaw.x),Math.cos(orbit.yaw.x));
   const going=spring(orbit.yaw,0,60,15,dt)|spring(orbit.pitch,0,60,15,dt)|spring(orbit.zoom,1,60,15,dt);
   a.yaw=orbit.yaw.x;a.pitch=orbit.pitch.x;a.zoom=orbit.zoom.x;
   if(!going)orbit.home=false;
   moving=going|moving;
  }else{
   const drag=Math.exp(-dt*3.2),grip=2.6*dt,lim=clampPitch(orbit.pitch.x);
   const slow=v=>(v*=drag,Math.abs(v)<=grip?0:v-Math.sign(v)*grip);
   orbit.yaw.x+=orbit.yaw.v*dt;orbit.yaw.v=slow(orbit.yaw.v);
   if(lim!==orbit.pitch.x)orbit.pitch.v+=(-160*(orbit.pitch.x-lim)-18*orbit.pitch.v)*dt;else orbit.pitch.v=slow(orbit.pitch.v);
   orbit.pitch.x+=orbit.pitch.v*dt;
   a.yaw=orbit.yaw.x;a.pitch=orbit.pitch.x;
   moving=(Math.abs(orbit.yaw.v)+Math.abs(orbit.pitch.v)+Math.abs(orbit.pitch.x-lim)>1e-3)|moving;
   moving=spring(orbit.zoom,a.zoom,120,18,dt)|moving;
  }
  moving=spring(feel.lift,held&&orbit.drag.moved?.24:0,held?95:150,held?15:13,dt)|moving;
  moving=spring(feel.bank,Math.max(-.16,Math.min(.16,-orbit.yaw.v*.05)),110,13,dt)|moving;
  moving=spring(feel.nod,Math.max(-.12,Math.min(.12,orbit.pitch.v*.05)),110,13,dt)|moving;
 }
 const intro=springs.intro.x;
 const awakeByInput=now-lastInput<DRIFT_FOR;
 drift+=((awakeByInput?1:0)-drift)*(1-Math.exp(-2*dt));
 // Empty-week chrome sample stadium wave + glint sweep every 3.8s ONLY while within idle budget.
 if(!still&&isSampleWeek&&awakeByInput&&!orbit.drag&&p<=FREE&&e<.02&&now-lastChromeWave>=3800){
  lastChromeWave=now;
  emitRipple(-size.w*.44,-size.d*.34,.75,t);
  triggerGlint(now);
 }
 // Advance global diagonal specular glint wave.
 if(glint.active){
  const u=(now-glint.t0)/(glint.dur*1000);
  if(u>=1){glint.active=false;glint.pos=-20;}
  else{glint.pos=lerp(-7.5,7.5,smooth(u));moving=true;}
 }
 // Advance active ripple wavefronts (zero GC shell-crossing test).
 let ripplesActive=false;
 if(!still&&calm>.1){
  for(let rI=0;rI<RIPPLE_COUNT;rI++){
   const r=ripples[rI];
   if(r.str<=0)continue;
   const currR=(t-r.t0)*RIPPLE_SPEED;
   if(currR>13){r.str=0;continue;}
   ripplesActive=true;
   moving=true;
   for(const slab of slabs.values()){
    if(slab.air||slab.dealt||now<slab.start||slab.y>.02)continue;
    const dx=slab.home.x-r.x,dz=slab.home.z-r.z,dist=Math.hypot(dx,dz);
    if(dist>.08&&dist>=r.prevR&&dist<currR){
     const att=r.str*Math.exp(-dist*.28);
     slab.lift.v+=2.4*att;
     slab.rx.v+=(dz/dist)*1.15*att;
     slab.rz.v-=(dx/dist)*1.15*att;
    }
   }
   r.prevR=currR;
  }
 }
 let px=0,py=(1-intro)*-2.6+(still?0:Math.sin(t*.8)*.05*drift)*calm,pz=0,sx=1,sy=1,sz=1;
 if(R&&e>0){const L=landing(R);px=lerp(0,L.tx,e);py=lerp(py,0,e);pz=lerp(0,L.tz,e);sx=lerp(1,L.sx,e);sz=lerp(1,L.sz,e);sy=lerp(1,.03,e);}
 week.position.set(px,py+(feel.lift.x+feel.thud.x)*calm,pz);
 week.scale.set(sx,sy,sz);
 week.rotation.set(((1-intro)*.4+feel.nod.x)*calm,(still?0:Math.sin(t*.21)*.035*drift)*calm,feel.bank.x*calm);
 if(pointer.dirty){
  pointer.dirty=false;
  const under=pointer.inside&&pointer.type!=='touch'&&!orbit.drag&&p<.3&&e<.02?cast(pointer.cx,pointer.cy):{slab:null,board:false};
  setHover(under.slab);
  field.on=under.board&&touch();
  const nextCursor=orbit.drag?.moved&&p<=FREE?'grabbing':under.slab?'pointer':under.board&&p<=FREE?'grab':'';
  if(nextCursor!==lastCursor){lastCursor=nextCursor;hero.style.cursor=nextCursor;}
  if(hovered)tip.style.translate=`${pointer.cx+16}px ${pointer.cy+16}px`;
 }else if(hovered&&(!pointer.inside||pointer.type==='touch'||orbit.drag||p>=.3||e>=.02)){
  setHover(null);
 }
 // Words fade before DOM takeover; crisp double-beat conflict pulse on sides/bevels only.
 const words=1-smooth((e-.35)/.3),flatten=still?0:smooth((e-.3)/.6);
 const ph=(t*.95)%1;
 const pulse=still?.25:.12+.88*Math.min(1,Math.exp(-Math.pow((ph-.14)/.055,2))+.72*Math.exp(-Math.pow((ph-.30)/.055,2)));
 breath=still?0:Math.sin(t*2.1);
 // Sync 3D live now-beam opacity before landing so it never doubles with DOM .now-line.
 if(nowState.visible){
  const nowOp=words*(1-smooth((e-.2)/.25));
  nowGroup.visible=nowOp>.01;
  if(nowGroup.visible){
   nowBar.material.opacity=nowOp*.95;
   nowTrace.material.opacity=nowOp*(pal.dark?.24:.18);
   nowBead.material.opacity=nowOp;
   nowTickR.material.opacity=nowOp*.88;
   nowDisc.material.opacity=nowOp*(pal.dark?.68:.38);
   nowBead.position.y=.062+(still?0:Math.sin(t*2.8)*.012);
  }
 }else nowGroup.visible=false;
 if(glowSlab&&nowPip.visible){
  const pipShow=!glowSlab.air&&!glowSlab.dealt&&now>=glowSlab.start?1:0;
  const pipOp=pipShow*words*(1-smooth((e-.2)/.25));
  nowPip.material.opacity=pipOp*(.78+.22*breath);
  nowPipBezel.material.opacity=pipOp*.92;
  nowPipHalo.material.opacity=pipOp*(pal.dark?.72:.40)*(.75+.25*breath);
 }

 let allIntroLanded=introGlintPending&&slabs.size>0;
 for(const slab of slabs.values()){
  if(now<slab.start){allIntroLanded=false;if(slab.aura)slab.aura.visible=false;continue;}
  const fall=dropped(slab,now),k=Math.min(flatten,fall);
  if(slab.decal)slab.decal.material.opacity=Math.max(words,1-fall);
  tint(slab,k,pulse);
  if(slab.air){allIntroLanded=false;if(slab.aura)slab.aura.visible=false;continue;}
  slab.mesh.visible=!slab.dealt;
  if(!still){
   if(slab.y>0||slab.v){
    allIntroLanded=false;
    slab.v-=G*dt;slab.y+=slab.v*dt;
    if(slab.y<=0){
     slab.y=slab.v=0;slab.sq.x=.22;
     thud(slab);emitRipple(slab.home.x,slab.home.z,.55+slab.h*.5,t);
    }
    moving=true;
   }
   // Magnetic hover (0.34 levitation + pointer tilt) and neighbor Gaussian lift (0.22) + outward parting lean (0.09).
   const isHov=hovered===slab;
   const dxH=slab.home.x-field.x,dzH=slab.home.z-field.z,d2H=dxH*dxH+dzH*dzH;
   const gauss=springs.field.x>.01?springs.field.x*Math.exp(-d2H/2.6):0;
   const pull=.22*gauss;
   moving=spring(slab.lift,isHov?.34:pull,240,15,dt)|moving;
   const uArc=slab.y0>0&&slab.y>0?Math.min(1,slab.y/slab.y0):0;
   slab.mesh.position.copy(slab.home).addScaledVector(slab.from,slab.y);
   if(uArc>0)slab.mesh.position.addScaledVector(slab.arc,Math.sin(uArc*Math.PI)*1.1);
   slab.mesh.position.y+=slab.lift.x;
   // Tilt: hover pointer-offset tilt, neighbor outward parting, plus spin jelly.
   const m=slab.home,r=Math.hypot(m.x,m.z)||1,give=slab.h*1.6,roll=uArc*uArc*36;
   const lean=Math.max(-.2,Math.min(.2,orbit.yaw.v*.035*give*r/4));
   let targetRx=lean*m.z/r+orbit.pitch.v*.03*give;
   let targetRz=-lean*m.x/r;
   if(isHov&&field.on){
    const ox=Math.max(-1,Math.min(1,(field.x-slab.home.x)/(slab.w*.5)));
    const oz=Math.max(-1,Math.min(1,(field.z-slab.home.z)/(slab.d*.5)));
    targetRx+=oz*.14;
    targetRz-=ox*.14;
   }else if(gauss>.02&&d2H>1e-3){
    const dLen=Math.sqrt(d2H);
    targetRx+=(dzH/dLen)*.09*gauss;
    targetRz-=(dxH/dLen)*.09*gauss;
   }
   moving=spring(slab.rx,targetRx,170,14,dt)|spring(slab.rz,targetRz,170,14,dt)|moving;
   slab.mesh.rotation.set((slab.rx.x+slab.spin.x*roll)*calm,0,(slab.rz.x+slab.spin.z*roll)*calm);
   moving=spring(slab.sq,0,260,16,dt)|moving;
   const sq=Math.max(-.2,Math.min(.3,slab.sq.x));
   slab.mesh.scale.set(1+sq*.35,(1+Math.max(-.14,Math.min(.14,feel.lift.v*.1*give))*calm)*(1-sq),1+sq*.35);
  }else{
   slab.mesh.position.copy(slab.home);
  }
  // Per-slab dynamic contact shadow & glowing underglow pool decoupled on board surface.
  const aura=slab.aura;
  if(aura){
   if(slab.dealt||calm<=.02){aura.visible=false;}
   else{
    const hLift=Math.max(0,slab.lift.x+slab.y);
    const nearBoard=Math.max(0,1-hLift/1.8);
    const isHov=hovered===slab,isGlow=slab.glow,isClash=slab.e.conflict;
    if(giEnabled&&!isHov&&!isGlow&&!isClash){
     aura.visible=false;
    }else{
     aura.visible=nearBoard>.01;
     if(aura.visible){
      const am=aura.material,aScale=1.02+Math.min(1.8,hLift)*.48;
      aura.scale.set(aScale,aScale,1);
      if(isHov||isGlow||isClash){
       am.blending=pal.dark?AdditiveBlending:NormalBlending;
       am.color.copy(isClash?danger:isGlow?PINK:slab.e.sample?CHROME_HOVER:slab.base);
       const baseOp=pal.dark?(isHov?.56:isGlow?.48:.46):(isHov?.28:isGlow?.24:.22);
       const mod=isGlow?(.76+.24*breath):isClash?(.35+.65*pulse):1;
       am.opacity=baseOp*mod*nearBoard*(.5+.5*Math.exp(-hLift*.85))*calm;
      }else{
       am.blending=NormalBlending;
       am.color.copy(BLACK);
       am.opacity=(pal.dark?.52:.22)*nearBoard*Math.exp(-hLift*1.4)*calm;
      }
     }
    }
   }
  }
 }
 if(allIntroLanded){introGlintPending=false;lastChromeWave=now;triggerGlint(now);moving=true;}
 const on=glowSlab&&glowSlab.mesh.visible&&!glowSlab.air&&now>=glowSlab.start;
 // Subtle pink rim-bounce onto neighboring bevels without blowing out the live slab's authentic top hue.
 lamp.intensity=on?(1-flatten)*(pal.dark?1.45:.75)*(1+.24*breath):0;
 if(on){lamp.color.copy(PINK);lamp.position.set(glowSlab.home.x,glowSlab.h+.92,glowSlab.home.z);}
 for(const slab of dying){
  slab.s=Math.max(0,slab.s-dt*4.5);
  slab.mesh.scale.set(1,Math.max(.001,slab.s),1);
  if(slab.decal)slab.decal.material.opacity=Math.min(slab.decal.material.opacity,slab.s);
  if(slab.aura)slab.aura.material.opacity=Math.min(slab.aura.material.opacity,slab.s*.4);
  if(slab.s<=0)dispose(slab);
  moving=true;
 }
 const dissolve=1-smooth((e-.55)/.4);
 const chrome=smooth((e-.82)/.15);
 if(board){
  board.material.opacity=dissolve;
  if(board.material.userData.fx)board.material.userData.fx.value=calm;
  if(insetBed)insetBed.material.opacity=dissolve;
  if(bolts)bolts.material.opacity=dissolve;
  if(boltPins)boltPins.material.opacity=dissolve;
  if(feet)feet.material.opacity=dissolve;
  if(underside)underside.material.opacity=dissolve;
  labels.material.opacity=words;
 }
 floor.material.opacity=pal.shadow*calm;
 // Ground shadow calibrated against rest gap 0.12 (floor at -BOARD - 0.12) so opacity is exact 1.0 at rest.
 const gap=week.position.y-BOARD*week.scale.y-floor.position.y;
 ground.position.set(week.position.x,floor.position.y,week.position.z);ground.rotation.z=week.rotation.y;
 ground.material.opacity=calm*(gap<0?0:Math.min(1,Math.exp(-Math.max(0,gap-.12)*3)));
 const az0=HERO_AZ+(springs.cx.x*.26+orbit.yaw.x)*calm,el0=Math.min(Math.PI/2-.04,Math.max(.06,HERO_EL+(orbit.pitch.x-springs.cy.x*.12)*calm));
 camera.fov=lerp(LENS[0],LENS[1],e);
 const az=R?lerp(az0,0,e):az0+.58*tilt,el=R?lerp(el0,Math.PI/2-.0015,e):el0+.76*tilt,r=view.dist*LAND/Math.tan(camera.fov*Math.PI/360)*(1+.06*tilt)*lerp(orbit.zoom.x,1,e)*(1+(1-springs.dolly.x)*1.1*calm);
 camera.setViewOffset(view.w,view.h,view.ox*calm,view.oy*calm,view.w,view.h);
 camera.updateProjectionMatrix();
 camera.position.set(r*Math.cos(el)*Math.sin(az),r*Math.sin(el),r*Math.cos(el)*Math.cos(az));
 camera.lookAt(0,0,0);
 const need=e<.99?clearance():0;
 if(still)springs.push.x=need;else{spring(springs.push,need,220,30,dt);moving=moving||Math.abs(springs.push.v)>24;}
 if(springs.push.x>.5){
  const s=springs.push.x*calm;
  camera.setViewOffset(view.w,view.h,view.ox*calm-(view.stacked?0:s),view.oy*calm+(view.stacked?s:0),view.w,view.h);
  camera.updateProjectionMatrix();
 }
 key.position.set(-7+springs.cx.x*4*calm,13,-6+springs.cy.x*3*calm);
 air.rotation.y=az;air.updateMatrixWorld();week.updateMatrixWorld();camera.updateMatrixWorld();
 moving=cursorLight(dt,calm,still)|moving;
 if(!R&&sky)settleAll();
 moving=stepAir(now,dt,p,R,e)|moving;
 packGi(now,calm,pulse);
 const want=R&&!sky&&!deal?smooth((p-.9)/.1):0;
 handover=still||Math.abs(want-handover)<.01?want:handover+(want-handover)*(1-Math.exp(-dt*16));
 handed=handover===want;
 if(!handed)moving=true;
 const land=handover;
 setTarget(R?.el||null,chrome,land);
 setStage(1-land);
 if(!still){if(rising)setCut('','');else clipStage(R);}
 return moving||ripplesActive;
}

// Stepped frame-time governor: pixelRatio -> 1, then shadowTier 2 (2048) -> 1 (1024), disabling shadows only if median > 30ms.
let samples=[],sampleNeed=120,sampleDrop=30;
function govern(ms,work){
 if(!samples||ms>100)return;
 samples.push([ms,work]);
 if(samples.length<sampleNeed)return;
 const slice=samples.slice(sampleDrop);
 const intervals=slice.map(s=>s[0]).sort((a,b)=>a-b),cpus=slice.map(s=>s[1]).sort((a,b)=>a-b);
 const mid=intervals.length>>1,median=intervals[mid],target=Math.max(intervals[Math.floor(intervals.length*.1)],1000/144),cpu=cpus[mid];
 if(median>target*1.3&&cpu<target*.75&&pixelRatio>1){
  pixelRatio=1;renderer.setPixelRatio(1);resize();
  samples=[];sampleNeed=90;sampleDrop=15;return;
 }
 if(median>30){
  if(shadowTier>1){
   shadowTier=1;
   key.shadow.map?.dispose();key.shadow.map=null;
   key.shadow.mapSize.set(1024,1024);
   samples=[];sampleNeed=90;sampleDrop=15;return;
  }
  if(giEnabled||renderer.shadowMap.enabled){
   giEnabled=false;
   giShared.uGiStrength.value=0;
   renderer.shadowMap.enabled=false;key.castShadow=false;
   scene.traverse(o=>{if(o.material)o.material.needsUpdate=true;});
  }
 }
 samples=null;
}

let compiled=false,busy=true,chain=false,lastP=-1,drift=1,lastInput=performance.now();
const DRIFT_FOR=15000;
function loop(now){
 raf=0;
 if(!compiled||contextLost)return;
 const still=reduce.matches,was=last,p=progress(),isDocked=!still&&live&&(p>=1&&shown.x>=1&&handed&&!deal||document.body.classList.contains('rail-open'));
 if(isDocked!==docked){docked=isDocked;stage.classList.toggle('docked',docked);if(!docked)flushBuild();}
 if(docked){clearTarget();last=0;chain=false;if(p>=1){armed=true;prevP=p;}fillAir();if(airList.length)settleAll();return;}
 if(p!==lastP){lastP=p;busy=true;}
 const steady=chain,t0=performance.now();
 busy=!!step(now);
 renderer.shadowMap.autoUpdate=busy||still;
 renderer.render(scene,camera);
 if(!live){live=true;stage.classList.add('live');}
 if(was&&steady)govern(now-was,performance.now()-t0);
 chain=!still;
 if(still||raf)return;
 if(!busy&&drift<.001&&now-lastInput>=DRIFT_FOR){last=0;chain=false;return;}
 raf=requestAnimationFrame(loop);
}
function wake(){
 if(contextLost)return;
 busy=true;lastInput=performance.now();
 if(!raf){chain=false;raf=requestAnimationFrame(loop);}
}
function stillMode(){
 stage.classList.toggle('still',reduce.matches);
 if(reduce.matches)setCut('','');
 if(reduce.matches){
  settleAll();glint.active=false;introGlintPending=false;
  for(let i=0;i<RIPPLE_COUNT;i++)ripples[i].str=0;
  springs.intro.x=springs.dolly.x=1;springs.field.x=feel.thud.x=0;
  for(const slab of slabs.values()){
   slab.y=slab.v=0;slab.lift.x=slab.lift.v=0;slab.start=0;
   slab.mesh.rotation.set(0,0,0);slab.mesh.position.copy(slab.home);
  }
  for(const slab of [...dying])dispose(slab);
  clearTarget();setStage(1);docked=false;stage.classList.remove('docked');
 }
 wake();
}

hero.addEventListener('pointerdown',event=>{
 down={x:event.clientX,y:event.clientY};
 if(orbit.drag||event.button!==0||event.target.closest('a,button')||!live||travel()>FREE||!cast(event.clientX,event.clientY).board)return;
 orbit.drag={id:event.pointerId,x:event.clientX,y:event.clientY,lx:event.clientX,ly:event.clientY,moved:false,touch:event.pointerType==='touch',pitch:unrubber(orbit.pitch.x)};
 orbit.home=false;orbit.aim.yaw=orbit.yaw.x;orbit.aim.pitch=orbit.pitch.x;
 if(!orbit.drag.touch)event.preventDefault();
},sig);
hero.addEventListener('pointermove',event=>{
 if(heroRectCache.epoch!==domEpoch||!heroRectCache.rect){heroRectCache.rect=hero.getBoundingClientRect();heroRectCache.epoch=domEpoch;}
 const rect=heroRectCache.rect,d=orbit.drag;
 pointer={x:(event.clientX-rect.left)/rect.width*2-1,y:(event.clientY-rect.top)/rect.height*2-1,cx:event.clientX,cy:event.clientY,inside:true,dirty:true,type:event.pointerType};
 if(d&&event.pointerId===d.id){
  if(!d.moved&&Math.hypot(event.clientX-d.x,event.clientY-d.y)>5){d.moved=true;hero.setPointerCapture?.(event.pointerId);setHover(null);}
  if(d.moved){
   d.pitch+=d.touch?0:(event.clientY-d.ly)*.006;
   orbit.aim.yaw-=(event.clientX-d.lx)*.0085;
   orbit.aim.pitch=rubber(d.pitch);
   if(reduce.matches){orbit.yaw.x=orbit.aim.yaw;orbit.pitch.x=clampPitch(orbit.aim.pitch);}
  }
  d.lx=event.clientX;d.ly=event.clientY;
 }
 wake();
},{passive:true,signal:ac.signal});
function endDrag(event){
 const d=orbit.drag;
 if(!d||event.pointerId!==d.id)return;
 orbit.drag=null;
 const cap=(v,m)=>reduce.matches?0:m*Math.tanh(v/m);
 orbit.yaw.v=cap(orbit.yaw.v,12);orbit.pitch.v=cap(orbit.pitch.v,2.8);
 if(d.moved){suppressClick=true;setTimeout(()=>suppressClick=false);}
 pointer.dirty=true;
 wake();
}
hero.addEventListener('pointerup',endDrag,sig);
hero.addEventListener('pointercancel',endDrag,sig);
hero.addEventListener('dblclick',event=>{
 if(event.target.closest('a,button')||travel()>FREE||!cast(event.clientX,event.clientY).board)return;
 orbit.home=true;
 if(reduce.matches){orbit.yaw.x=orbit.pitch.x=0;orbit.zoom.x=orbit.aim.zoom=1;orbit.home=false;}
 else{const now=performance.now();emitRipple(0,0,1.35,now/1000);triggerGlint(now);}
 wake();
},sig);
hero.addEventListener('wheel',event=>{
 if(!event.ctrlKey||travel()>FREE||!cast(event.clientX,event.clientY).board)return;
 event.preventDefault();
 orbit.aim.zoom=Math.min(ZOOM[1],Math.max(ZOOM[0],orbit.aim.zoom*Math.exp(event.deltaY*.01)));orbit.home=false;
 if(reduce.matches)orbit.zoom.x=orbit.aim.zoom;
 wake();
},{passive:false,signal:ac.signal});
hero.addEventListener('pointerleave',()=>{pointer={...pointer,inside:false,dirty:true};wake();},sig);
hero.addEventListener('click',event=>{
 if(suppressClick||event.target.closest('a,button')||travel()>=.3||down&&Math.hypot(event.clientX-down.x,event.clientY-down.y)>5)return;
 const slab=pick(event.clientX,event.clientY);
 if(slab&&typeof window.openDetail==='function')window.openDetail(slab.e.course);
},sig);
canvas.addEventListener('webglcontextlost',event=>{
 event.preventDefault();
 contextLost=true;
 stage.classList.remove('live');
 root.classList.remove('has-3d');
 ac.abort();
 for(const obs of observers)obs.disconnect();
 observers.length=0;
 clearTimeout(pendingBuild);pendingBuild=0;
 cancelAnimationFrame(raf);raf=-1;
 clearTarget();setHover(null);
 disposeAll();
},sig);
let pendingBuild=0;
function flushBuild(){if(pendingBuild){clearTimeout(pendingBuild);pendingBuild=0;build();}}
document.addEventListener('weekmodel',()=>{
 bumpDom();
 if(!docked){clearTimeout(pendingBuild);pendingBuild=0;requestAnimationFrame(()=>build(false));return;}
 clearTimeout(pendingBuild);pendingBuild=setTimeout(()=>{pendingBuild=0;build(false);},700);
},sig);
const themeObserver=new MutationObserver(restyle);
themeObserver.observe(root,{attributes:true,attributeFilter:['data-theme']});
observers.push(themeObserver);
const stageObserver=new ResizeObserver(resize);
stageObserver.observe(stage);
observers.push(stageObserver);
addEventListener('resize',bumpDom,{passive:true,signal:ac.signal});
addEventListener('scroll',()=>{bumpDom();if(!docked&&!reduce.matches)wake();},{passive:true,signal:ac.signal});
const dockObserver=new IntersectionObserver(entries=>{if(docked&&entries.some(e=>e.isIntersecting))wake();});
dockObserver.observe(dockMark);
observers.push(dockObserver);
const bodyObserver=new MutationObserver(()=>{bumpDom();if(docked)wake();});
bodyObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
observers.push(bodyObserver);
reduce.addEventListener('change',stillMode,sig);
if(document.fonts.status!=='loaded')document.fonts.ready.then(()=>{
 if(contextLost)return;
 if(labels)drawLabels();
 if(underside)drawUnderside();
 for(const entry of engravings.values()){
  const art=engrave(entry.e,entry.W,entry.H,entry.k,entry.fw,entry.fd);
  if(!art)continue;
  entry.map.image=art.mask;entry.normalMap.image=art.bump;
  release(entry.map);release(entry.normalMap);
  entry.map.needsUpdate=entry.normalMap.needsUpdate=true;
 }
 for(const slab of slabs.values())decal(slab);
 resize();
});
light();
stillMode();
const task=()=>new Promise(r=>setTimeout(r));
(async()=>{
 await task();if(contextLost)return;await environment();
 await task();if(contextLost)return;build(true);resize();shown.x=progress();
 await task();if(contextLost)return;
 try{await renderer.compileAsync(scene,camera);}catch{}
 if(contextLost)return;
 compiled=true;wake();
})();
