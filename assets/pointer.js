'use strict';
// The cursor-motion layer: headline weight, block tilt with lacquer sheen, spring-gliding time label & hairline guide,
// sign-off rise with click/tap ripple wave, now line arrival, and magnetic hero CTA. Values are described in DESIGN.md
// (Pointer). Fine-pointer effects run only with a fine pointer without reduced motion; tap waves run whenever reduced
// motion is off. One shared frame loop runs only while something is still moving.
(()=>{
 const fine=matchMedia('(hover: hover) and (pointer: fine)'),reduce=matchMedia('(prefers-reduced-motion: reduce)'),wide=matchMedia('(min-width: 861px)');
 const on=()=>fine.matches&&!reduce.matches;
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 let frame=0,last=0,px=-1e4,py=-1e4,target=null,epoch=0;
 const effects=[];
 // Exact analytical damped-harmonic-oscillator spring on {x,v}; false once it has settled on its target.
 const spring=(s,to,k,c,dt)=>{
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
  if(Math.abs(s.v)<.01&&Math.abs(x)<.01){s.x=to;s.v=0;return false;}
  return true;
 };
 const run=t=>{
  frame=0;
  const dt=last?Math.min((t-last)/1000,1/30):1/60;last=t;
  let busy=false;
  for(const e of effects)if(e.step(dt))busy=true;
  if(busy)frame=requestAnimationFrame(run);else last=0;
 };
 const wake=()=>{if(!frame)frame=requestAnimationFrame(run);};
 // Rects are cached per epoch; scroll and resize only bump it.
 const stale=()=>{epoch++;if(on()&&px>-1e3)wake();};
 addEventListener('resize',stale,{passive:true});
 addEventListener('scroll',stale,{passive:true});
 addEventListener('pointermove',event=>{
  if(event.pointerType==='touch'||!on())return;
  px=event.clientX;py=event.clientY;target=event.target;wake();
 },{passive:true});
 document.documentElement.addEventListener('pointerleave',()=>{px=py=-1e4;target=null;wake();});
 const resetAll=()=>{for(const e of effects)e.reset();};
 for(const query of [fine,reduce,wide])query.addEventListener('change',()=>{if(!on())resetAll();wake();});

 // 1. Headline under the hand: letters near the pointer grow heavier and rise, from the title's light rest weight.
 const hero=document.querySelector('.hero'),title=document.querySelector('.hero-title');
 if(hero&&title){
  const REST=parseFloat(getComputedStyle(title).fontWeight)||350,DEEP=250,REACH=300,LIFT=6;
  let letters=null,visible=false,rectEpoch=-1,splitting=false;
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;wake();}).observe(hero);
  const split=()=>{
   if(letters||splitting)return;
   splitting=true;
   (document.fonts?.ready||Promise.resolve()).then(()=>{
    const made=[];
    for(const span of title.querySelectorAll('.line>span')){
     for(const node of [...span.childNodes]){
      if(node.nodeType!==3)continue;
      const frag=document.createDocumentFragment();
      for(const ch of node.data){
       if(/\s/.test(ch)){frag.append(ch);continue;}
       const el=document.createElement('span');el.className='hl-ch';el.textContent=ch;frag.append(el);made.push(el);
      }
      node.replaceWith(frag);
     }
    }
    // Pin each letter to its width at the heaviest weight it reaches, centred, and hand the extra back as negative
    // margins: the title rests exactly as set, and a letter swelling under the hand never reflows the line.
    const em=el=>parseFloat(getComputedStyle(el).width)/parseFloat(getComputedStyle(el).fontSize);
    const rests=made.map(em);
    for(const el of made)el.style.fontVariationSettings=`'wght' ${REST+DEEP}`;
    const peaks=made.map(em);
    made.forEach((el,i)=>{el.style.fontVariationSettings='';el.style.width=peaks[i]+'em';el.style.marginInline=(rests[i]-peaks[i])/2+'em';});
    letters=made.map(el=>({el,s:{x:REST,v:0},cx:0,cy:0,lastW:REST,w:'',t:''}));
    wake();
   });
  };
  const measure=()=>{
   for(const l of letters){const r=l.el.getBoundingClientRect(),lift=l.s.x>REST?(l.s.x-REST)/DEEP*LIFT:0;l.cx=r.left+r.width/2;l.cy=r.top+r.height/2+lift;}
   rectEpoch=epoch;
  };
  const apply=l=>{
   if(l.s.x===REST){
    if(l.w!==''){l.w='';l.lastW=REST;l.el.style.fontVariationSettings='';}
   }else if(Math.abs(l.s.x-l.lastW)>.15){
    l.lastW=l.s.x;
    const w=l.s.x.toFixed(1);
    l.w=w;
    l.el.style.fontVariationSettings=`'wght' ${w}`;
   }
   const rawT=l.s.x>REST?(REST-l.s.x)/DEEP*LIFT:0;
   const t=Math.abs(rawT)>=.005?rawT.toFixed(2):'';
   if(t!==l.t){l.t=t;l.el.style.translate=t?`0 ${t}px`:'';}
  };
  effects.push({
   step(dt){
    if(!letters){if(on()&&visible&&px>-1e3)split();return false;}
    const live=on()&&visible&&px>-1e3;
    if(live&&rectEpoch!==epoch)measure();
    let busy=false;
    for(const l of letters){
     let to=REST;
     if(live){const t=clamp(Math.hypot(px-l.cx,py-l.cy)/REACH,0,1);to=REST+DEEP*(1-t*t*(3-2*t));}
     if(spring(l.s,to,170,26,dt))busy=true;
     apply(l);
    }
    return busy;
   },
   reset(){if(!letters)return;for(const l of letters){l.s.x=REST;l.s.v=0;apply(l);}}
  });
 }

 // 2. Block under the hand: 3D tilt and specular lacquer sheen spring toward the pointer; lift, scale and shadow are CSS.
 const cal=document.getElementById('calendar');
 if(cal){
  const TILT=5.5,tracked=new Map();
  let hovered=null;
  const release=el=>{
   el.classList.remove('is-tilting');
   el.style.transform='';
   el.style.removeProperty('--mx');
   el.style.removeProperty('--my');
   tracked.delete(el);
  };
  cal.addEventListener('pointerover',event=>{
   if(event.pointerType==='touch'||!on()||!wide.matches)return;
   const el=event.target.closest?.('.meeting');
   if(!el||el===hovered)return;
   hovered=el;
   if(px<-1e3){px=event.clientX;py=event.clientY;}
   const r=el.getBoundingClientRect();
   const ix=r.width?clamp((event.clientX-r.left)/r.width,0,1)*100:50;
   const iy=r.height?clamp((event.clientY-r.top)/r.height,0,1)*100:50;
   let s=tracked.get(el);
   if(!s){
    s={rx:{x:0,v:0},ry:{x:0,v:0},mx:{x:ix,v:0},my:{x:iy,v:0},rect:r,rectEpoch:epoch};
    tracked.set(el,s);
    el.classList.add('is-tilting');
   }else{
    s.mx.x=ix;s.mx.v=0;
    s.my.x=iy;s.my.v=0;
    s.rect=r;s.rectEpoch=epoch;
   }
   el.style.setProperty('--mx',`${ix.toFixed(1)}%`);
   el.style.setProperty('--my',`${iy.toFixed(1)}%`);
   wake();
  });
  cal.addEventListener('pointerout',event=>{
   if(hovered&&!hovered.contains(event.relatedTarget)){hovered=null;wake();}
  });
  effects.push({
   step(dt){
    let busy=false;
    for(const [el,s] of tracked){
     if(!el.isConnected){tracked.delete(el);continue;}
     const isHot=el===hovered&&on()&&wide.matches&&px>-1e3;
     let tx=0,ty=0,tmx=s.mx.x,tmy=s.my.x;
     if(isHot){
      if(s.rectEpoch!==epoch){s.rect=el.getBoundingClientRect();s.rectEpoch=epoch;}
      const r=s.rect;
      const ux=r.width?clamp((px-r.left)/r.width,0,1):.5;
      const uy=r.height?clamp((py-r.top)/r.height,0,1):.5;
      ty=(uy-.5)*2*TILT;
      tx=-(ux-.5)*2*TILT;
      tmx=ux*100;
      tmy=uy*100;
     }
     const a=spring(s.rx,ty,300,26,dt),b=spring(s.ry,tx,300,26,dt);
     const c=isHot?spring(s.mx,tmx,380,34,dt):false;
     const d=isHot?spring(s.my,tmy,380,34,dt):false;
     if(a||b||c||d)busy=true;
     if(a||b||c||d||el===hovered){
      el.style.transform=`perspective(700px) rotateX(${s.rx.x.toFixed(2)}deg) rotateY(${s.ry.x.toFixed(2)}deg)`;
      if(c||d){
       el.style.setProperty('--mx',`${s.mx.x.toFixed(1)}%`);
       el.style.setProperty('--my',`${s.my.x.toFixed(1)}%`);
      }
     }else release(el);
    }
    return busy;
   },
   reset(){hovered=null;for(const el of [...tracked.keys()])release(el);}
  });
 }

 // 3. Time under the hand: a spring-gliding label in the hour axis, a hairline guide, and a wash on the day column.
 if(cal){
  const pill=document.createElement('div');
  pill.className='time-pill';pill.setAttribute('aria-hidden','true');
  const guide=document.createElement('div');
  guide.className='time-guide';guide.setAttribute('aria-hidden','true');
  document.body.append(pill,guide);
  const wrap=cal.closest('#calendarWrap');
  const pillY={x:0,v:0};
  let cols=[],rects=[],ticks=[],tickCenters=[],tickDim=[],axis=null,rectEpoch=-1,colsDirty=true,hot=null,shown=false,label='';
  const clearTicks=()=>{
   for(let j=0;j<ticks.length;j++)if(tickDim[j]){ticks[j].style.opacity='';tickDim[j]=false;}
  };
  const unhot=()=>{
   if(hot){hot.classList.remove('is-hot');hot=null;}
   if(shown){shown=false;pill.classList.remove('is-on');guide.classList.remove('is-on');}
   clearTicks();
  };
  // The week is patched in place (renderSchedule), so a change anywhere inside it can resize the columns.
  new MutationObserver(()=>{colsDirty=true;rectEpoch=-1;if(on()&&target instanceof Node&&cal.contains(target))wake();}).observe(cal,{childList:true,subtree:true});
  const two=n=>String(n).padStart(2,'0');
  effects.push({
   step(dt){
    const [lo,hi]=typeof gridRange==='undefined'?[0,1]:gridRange;
    // Mid-morph the 3D week stands in for the grid: no label then.
    const real=!wrap||document.body.classList.contains('rail-open')||wrap.matches(':focus-within')||parseFloat(wrap.style.getPropertyValue('--blocks')||'1')>=.99;
    if(!on()||!wide.matches||!real||px<-1e3||!(target instanceof Node)||!cal.contains(target)||hi<=lo){unhot();return false;}
    if(colsDirty||!cols.length||rectEpoch!==epoch){
     if(colsDirty||!cols.length){
      clearTicks();
      cols=[...cal.querySelectorAll('.day-column')];
      ticks=[...cal.querySelectorAll('.time-axis .time-tick')];
      tickDim=ticks.map(()=>false);
      colsDirty=false;
     }
     rects=cols.map(c=>c.getBoundingClientRect());
     tickCenters=ticks.map(t=>{const tr=t.getBoundingClientRect();return tr.top+tr.height/2;});
     axis=cal.querySelector('.time-axis')?.getBoundingClientRect();
     rectEpoch=epoch;
    }
    const i=rects.findIndex(r=>px>=r.left&&px<r.right&&py>=r.top&&py<r.bottom);
    if(i<0||!axis){unhot();return false;}
    if(hot!==cols[i]){hot?.classList.remove('is-hot');hot=cols[i];hot.classList.add('is-hot');}
    const r=rects[i],minutes=Math.round((lo+(py-r.top)/r.height*(hi-lo))/5)*5,text=two(Math.floor(minutes/60))+':'+two(minutes%60);
    if(text!==label){label=text;pill.textContent=text;}
    let moving=false;
    if(!shown){
     shown=true;pillY.x=py;pillY.v=0;
     pill.classList.add('is-on');guide.classList.add('is-on');
    }else{
     moving=spring(pillY,py,620,46,dt);
    }
    const yStr=pillY.x.toFixed(1);
    pill.style.translate=`calc(${axis.right-6}px - 100%) calc(${yStr}px - 50%)`;
    guide.style.translate=`${r.left-1}px ${yStr}px`;
    const pyNow=pillY.x;
    for(let j=0;j<ticks.length;j++){
     const near=Math.abs(tickCenters[j]-pyNow)<=16;
     if(near!==tickDim[j]){tickDim[j]=near;ticks[j].style.opacity=near?'.14':'';}
    }
    return moving;
   },
   reset(){unhot();}
  });
 }

 // 4. Sign-off rises, leans and scales under the hand, and ripples with a click/tap wave on desktop and touch.
 const foot=document.querySelector('footer'),blocks=[...document.querySelectorAll('.sign-off b')];
 if(foot&&blocks.length){
  const RISE=26,SIGMA=120,TILT_MAX=1.5,SCALE_MAX=.032,SPEED=11;
  const states=blocks.map(el=>({el,y:{x:0,v:0},r:{x:0,v:0},sc:{x:1,v:0},cx:0,t:'',rot:'',scl:''}));
  const waves=[];
  let rectEpoch=-1,top=0,bottom=0,footVisible=false;
  new IntersectionObserver(([entry])=>{footVisible=entry.isIntersecting;if(footVisible&&on()&&px>-1e3)wake();}).observe(foot);
  const signOff=foot.querySelector('.sign-off');
  if(signOff){
   signOff.addEventListener('pointerdown',event=>{
    if(reduce.matches||event.button>0)return;
    const el=event.target.closest?.('b');
    const i=el?blocks.indexOf(el):-1;
    if(i<0)return;
    if(waves.length>=3)waves.shift();
    waves.push({index:i,t0:performance.now(),hit:new Set()});
    wake();
   },{passive:true});
  }
  const apply=b=>{
   const t=Math.abs(b.y.x)>.05?(-b.y.x).toFixed(2):'';
   if(t!==b.t){b.t=t;b.el.style.translate=t?`0 ${t}px`:'';}
   const rot=Math.abs(b.r.x)>.02?b.r.x.toFixed(2):'';
   if(rot!==b.rot){b.rot=rot;b.el.style.rotate=rot?`${rot}deg`:'';}
   const scl=Math.abs(b.sc.x-1)>.001?b.sc.x.toFixed(4):'';
   if(scl!==b.scl){b.scl=scl;b.el.style.scale=scl||'';}
  };
  effects.push({
   step(dt){
    if(reduce.matches)return false;
    let busy=false;
    if(waves.length){
     const now=performance.now();
     for(let wi=waves.length-1;wi>=0;wi--){
      const wave=waves[wi],age=(now-wave.t0)/1000;
      for(let j=0;j<states.length;j++){
       if(wave.hit.has(j))continue;
       const dist=Math.abs(j-wave.index);
       if(dist/SPEED<=age){
        wave.hit.add(j);
        const w=Math.exp(-dist*.24),b=states[j];
        b.y.v+=560*w;
        b.r.v+=(j===wave.index?0:Math.sign(j-wave.index))*65*w;
        b.sc.v+=1.4*w;
       }
      }
      if(wave.hit.size===states.length)waves.splice(wi,1);
     }
     if(waves.length)busy=true;
    }
    const live=on()&&wide.matches&&px>-1e3;
    if(live&&footVisible&&rectEpoch!==epoch){
     const f=foot.getBoundingClientRect();top=f.top-120;bottom=f.bottom;
     for(const b of states){const r=b.el.getBoundingClientRect();b.cx=r.left+r.width/2;}
     rectEpoch=epoch;
    }
    const near=live&&footVisible&&py>=top&&py<=bottom;
    for(const b of states){
     let toY=0,toR=0,toS=1;
     if(near){
      const dx=px-b.cx,g=Math.exp(-(dx*dx)/(2*SIGMA*SIGMA));
      toY=RISE*g;
      const dir=(b.cx-px)/SIGMA;
      toR=clamp(dir*Math.exp(-dir*dir*.5)*TILT_MAX*1.65,-TILT_MAX,TILT_MAX);
      toS=1+SCALE_MAX*g;
     }
     if(spring(b.y,toY,680,40,dt))busy=true;
     if(spring(b.r,toR,520,34,dt))busy=true;
     if(spring(b.sc,toS,520,34,dt))busy=true;
     apply(b);
    }
    return busy;
   },
   reset(){
    waves.length=0;
    for(const b of states){b.y.x=b.y.v=0;b.r.x=b.r.v=0;b.sc.x=1;b.sc.v=0;apply(b);}
   }
  });
 }

 // 5. The now line arrives the first time it is seen: the dot pops, then the line draws (styles.css). Not pointer-driven.
 if(cal){
  let arrived=false;
  const seen=new IntersectionObserver(entries=>{
   for(const entry of entries){
    if(!entry.isIntersecting||arrived)continue;
    arrived=true;seen.disconnect();
    entry.target.classList.replace('now-pre','now-arrive');
   }
  });
  const scan=()=>{
   if(arrived||reduce.matches)return;
   for(const line of cal.querySelectorAll('.now-line:not(.now-pre)')){line.classList.add('now-pre');seen.observe(line);}
  };
  new MutationObserver(scan).observe(cal,{childList:true});
  scan();
  reduce.addEventListener('change',()=>{
   if(reduce.matches){seen.disconnect();cal.querySelectorAll('.now-pre').forEach(line=>line.classList.remove('now-pre'));}
   else scan();
  });
 }

 // 6. Hero CTA magnetic lean with inner .cta-label parallax on analytical springs.
 const cta=document.querySelector('.hero-cta'),ctaLabel=cta?.querySelector('.cta-label');
 if(cta){
  const REACH=96,LEAN=9,LEAN_INNER=4.5;
  const toward=(d,half)=>clamp(d/(half+REACH),-1,1);
  const ox={x:0,v:0},oy={x:0,v:0},ix={x:0,v:0},iy={x:0,v:0};
  let rect=null,rectEpoch=-1,tx='',ti='';
  const apply=()=>{
   const a=Math.abs(ox.x)>.05||Math.abs(oy.x)>.05?`${ox.x.toFixed(2)}px ${oy.x.toFixed(2)}px`:'';
   if(a!==tx){tx=a;cta.style.translate=a;}
   if(ctaLabel){
    const b=Math.abs(ix.x)>.05||Math.abs(iy.x)>.05?`${ix.x.toFixed(2)}px ${iy.x.toFixed(2)}px`:'';
    if(b!==ti){ti=b;ctaLabel.style.translate=b;}
   }
  };
  effects.push({
   step(dt){
    let nx=0,ny=0,mx=0,my=0;
    if(on()&&scrollY<innerHeight&&px>-1e3){
     if(rectEpoch!==epoch||!rect){
      const r=cta.getBoundingClientRect(),hw=r.width/2,hh=r.height/2;
      rect={cx:r.left+hw-ox.x,cy:r.top+hh-oy.x,hw,hh};
      rectEpoch=epoch;
     }
     const dx=px-rect.cx,dy=py-rect.cy;
     if(Math.abs(dx)<rect.hw+REACH&&Math.abs(dy)<rect.hh+REACH){
      const u=toward(dx,rect.hw),v=toward(dy,rect.hh);
      nx=u*LEAN;ny=v*LEAN;mx=u*LEAN_INNER;my=v*LEAN_INNER;
     }
    }
    const a=spring(ox,nx,210,22,dt),b=spring(oy,ny,210,22,dt);
    const c=ctaLabel?spring(ix,mx,260,24,dt):false,d=ctaLabel?spring(iy,my,260,24,dt):false;
    apply();
    return a||b||c||d;
   },
   reset(){
    ox.x=ox.v=oy.x=oy.v=ix.x=ix.v=iy.x=iy.v=0;
    rectEpoch=-1;tx=ti='';
    cta.style.translate='';
    if(ctaLabel)ctaLabel.style.translate='';
   }
  });
 }
})();
