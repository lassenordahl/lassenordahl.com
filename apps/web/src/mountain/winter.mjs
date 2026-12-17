function extendSurface(g, original, fbm) {

  const core = .31*g.radius, width = .38*g.radius;
  const ease = v => { const t = Math.min(1,Math.max(0,v)); return t*t*(3-2*t); };
  const types = [
    [1,'Knife-edge spine',.82,4.3],[2,'Powder face',.79,3.7],
    [3,'Ice chute',.61,3.5],[4,'Snow pillows',.41,2.15],
    [5,'Ice cliff',.59,2.35],[6,'Split ridge',.94,6.3],
    [7,'Tunnel approach',.58,3.4],[8,'Open bowl',1,8.6],
    [11,'Wind lip',.47,1.45],[12,'Glade terrain',.73,3.8],
    [14,'Rock steps',.53,2.35]
  ];
  // Downhill progressions: exposed forks, drainage lines and lee slopes.
  const routes=[
    [1,6,3,8,2,12], [5,14,4,2,8,12], [6,1,11,2,4,12],
    [3,7,3,8,2,11], [11,2,8,12,14,4], [14,4,2,11,5,3], [8,12,2,4,14,7]
  ];
  const relatives={1:6,6:1,2:8,8:2,3:7,7:3,4:14,14:4,11:1,5:14,12:2};
  const profiles=new Map(types.map(row=>[row[0],row]));
  const sites=new Map(), sector=Math.PI*2/routes.length;
  const axes=routes.map((_,i)=>i*sector+.16*fbm(i,17));
  function siteAt(band,lane){
    const count=band+1, total=routes.length*count;
    lane=(lane+total)%total;
    const key=band+':'+lane;
    if(sites.has(key))return sites.get(key);
    const root=Math.floor(lane/count), fork=lane%count;
    let seed=Math.imul(lane+1,0x9e3779b1)^Math.imul(band+1,0x45d9f3b)^g.seed;
    seed=Math.imul(seed^(seed>>>16),0x45d9f3b);
    seed=(seed^(seed>>>16))>>>0;
    const path=routes[root], next=(root+1)%routes.length;
    // New tributaries between main branches favor gullies and soft runouts.
    const route=fork===0?path:routes[[3,4,6][(root+fork)%3]];
    const phase=band%route.length;
    const type=route[phase];
    const variant=band>=route.length && (seed&0x80000000);
    const [id,name,size,zoom]=profiles.get(variant?relatives[type]:type);
    const d=8+7*band+((seed&255)/255-.5)*.7;
    const angle=axes[root]+(axes[next]+(next?0:Math.PI*2)-axes[root])*fork/count;
    const s=Math.cos(angle),c=Math.sin(angle),u=(((seed>>>8)&255)/255-.5)*.84;
    const tilt=(((seed>>>16)&255)/255-.5)*.36;
    const x=d*s+u*c,z=d*c-u*s;
    const site={id,name,size,zoom,seed,d,u,tilt,x,z,s,c,base:flankAt(x,z)};
    if(sites.size>=512)sites.clear();
    sites.set(key,site);
    return site;
  }
  function nearby(x,z){
    const r=Math.hypot(x,z), list=[];
    if(r<2.5)return list;
    let a=Math.atan2(z,x);
    if(a<axes[0])a+=Math.PI*2;
    let root=0;
    while(root<axes.length-1 && a>=axes[root+1])root++;
    const span=(axes[root+1]??axes[0]+Math.PI*2)-axes[root];
    const f=root+(a-axes[root])/span;
    for(let b=Math.max(0,Math.ceil((r-13.5)/7));b<=Math.floor((r-2.5)/7);b++){
      const center=Math.round(f*(b+1));
      for(let i=center-1;i<=center+1;i++){
        const site=siteAt(b,i),dx=x-site.x,dz=z-site.z;
        const radius=Math.hypot(dx,dz);
        if(radius>=5)continue;
        const t=(dx*site.s+dz*site.c)/site.size;
        const q=(dx*site.c-dz*site.s)/site.size-site.tilt*t;
        const reach=Math.min(4.5,5.25*site.size);
        const across=Math.min(3.8,4.9*site.size);
        const edge=Math.hypot(t*site.size/reach,q*site.size/across);
        const w=ease((1-edge)/.71)*ease((5-radius)/1.4);
        list.push({site,t,q,w,climate:ease((5-radius)/3.8)});
      }
    }
    return list;
  }
  function landform(site,t,q,rock,warp,spur) {
    const {size,seed}=site, d=site.d+t*size;
    const A=Math.abs, G=n=>Math.exp(-n*n);
    const local=(a,b)=>fbm(a+(seed&65535),b+(seed>>>16));
    const n=local(q*.6,t*.7), jag=local(q*2.4,t*2.2);

    const crest=0, v=q-.28*n, fine=.12*n+.055*jag;
    const blendMax=(a,b,k)=>Math.max(a,b)+k*.25*Math.max(0,1-A(a-b)/k)**2;
    const cross=q+.26*warp+.14*n;
    const snow=-.084*q*q+.105*Math.sin(1.75*q+.42*t)+.06*n+.02*jag;
    let h;
    switch(site.id){
 case 1:{
  const l=q-.39*Math.sin(t*1.1)-.23*warp-.14*n;
  h=crest+.22-(l<0?-.94*l:.38*l+.12*l*l)+.12*rock+ease(-l)*(.23*spur+.18*jag)+.13*G(l/.39);break;}
 case 2:h=snow+.12*local(q*.36+.08*t,d*.15)+.055*Math.sin(q*2.15+.55*t+.6*warp);break;
 case 3:{
  const w=1.16+.32*local(d*.5,3)+.35*ease(t/2),l=q-.42*Math.sin(t*.91)+.11*warp;
  const wall=ease((A(l)-.36*w)/(1.22*w));
  h=snow-.56+wall*(1.21+.25*rock+.12*spur+.19*Math.sign(l))*G((t-.23*l)/3.27)+.05*jag*wall;break;}
 case 4:{
  let mound=0;
  for(const [cx,cy,rx,ry,H] of [[-2,-2.3,1.2,.88,.45],[.32,-1.8,1.86,.94,.71],[2.33,-.55,1.1,.95,.62],[-1.57,-.22,1.36,1.08,.84],[-.25,.62,.81,.96,.37],[1.2,1.94,1.62,1.03,.88],[-2,2.28,1.04,1.44,.61],[.11,3.6,1.02,.84,.44]]){
   const dx=(cross-cx+.11*t)/rx,dy=(t-cy+.16*n)/ry;
   mound=blendMax(mound,1.13*H*Math.exp(-1.18*dx*dx-dy*dy*(dy>0?3.6:1.25)),.056);
  }
  let cap=0;
  for(const [cx,cy,rx,ry,H] of [[-.08,-.16,.098,.094,.026],[.19,-.24,.114,.078,.042],[.06,.024,.088,.064,.035],[-.21,.106,.108,.093,.032],[.22,.198,.099,.071,.041],[-.065,.25,.086,.082,.022]]){
   const l=(t-cy+.014*jag)/ry;
   cap=blendMax(cap,H*G((q-cx+.024*jag)/rx)*G(l*(l>0?1.67:.9)),.002);
  }
  h=snow-.12+.52*mound+.15*cap;break;}
 case 5:{
  const l=t+.27*rock+.24*Math.sin(1.9*q)+.09*jag+.16;
  const cap=G((q+.26*l)/2.03);
  h=snow+cap*(.11*G(l/1.23)-.22*ease((l+.04)/.08)*G(l/.87)+.04*jag*G(l/.15))+.08*G((l-.78)/.57);break;}
 case 6:{
  // A common crown fans out into unequal buttresses, leaving a low traverse.
  const fork=ease((t+2.68)/3.68), axis=q+.16*t-.14*n;
  const left=axis+1.88*fork+.12*Math.sin(1.4*t);
  const right=axis-1.63*fork-.15*Math.sin(.86*t);
  const a=1.19*G(left/(.68+.24*fork));
  const b=1.02*G(right/(.94+.08*fork))*G((t-.53)/2.12);
  h=crest-.56-.058*q*q+blendMax(a,b,.51)+.42*G((t-.1)/1.08)+.12*G((t+1)/.85)*G(q/.8)+fine+.1*rock+.13*spur*ease(A(q));
  break;}
 case 7:{
  const l=(cross-.96*Math.sin(t*.88))/(.78+.38*ease(A(t)/2));
  h=snow+.11-.91*G(l)*G(t/2.74)+.14*rock*ease(A(l));break;}
 case 8:{
  // Unequal cirque walls fade into an open, downhill-running outlet.
  const axis=q+.23*t-.13*Math.sin(.92*t);
  const span=1.99+.4*ease((t+1.9)/2.5);
  const l=axis/span;
  const radius=Math.hypot(l,Math.min(0,t-.27+.16*axis)/2.16);
  const arch=G((radius-1+.044*warp)/.45);
  const walls=ease((3.25-t-.32*axis)/3.3);
  const floor=-.51*ease((t+2.65)/2.54)+.29*l*l;
  h=crest+floor+.074*n+.014*jag+walls*arch*(.29+.71*ease(A(axis)/2)-.043*axis+.12*rock+.14*spur);
  break;}
 case 11:{
  const l=t+.34*Math.sin(q*1.82)+.11*warp+.28*q;
  h=snow+.14*G(l/(l<0?.93:.18))*G((v-.35)/1.54)+.035*G(l/(l<0?.21:.039))*G(v/.58);break;}
 case 12:{
  const m=ease((local(q*.48,d*.31)+.31)/.9)*ease(A(q-.57*Math.sin(.94*t))/1.23);
  h=snow+m*(.27+.018*spur)-.12+.14*G((q-1.78)/.86)*G(t/1.24);break;}
 case 14:{
  h=snow;
  for(const [cx,cy,w,drop,angle] of [[-.69,-1.12,1.43,.61,.18],[.73,-.12,1.74,.72,.36],[-.34,1.04,1.36,.77,-.08]]){
   const l=t-cy+angle*(q-cx)+.21*n+.058*jag;
   h+=G((cross-cx)/(.68*w))*G(l/.51)*drop*.24*(.58-ease((l+.039)/.078)+.12*jag*G(l/.18));
  }break;}
 }

    return site.base+size*(h-.73*t);
  }
  // A seeded tree of rays in world space, independent of view direction.
  const branches=[];
  function branch(x,z,angle,depth,key) {
    const dx=Math.cos(angle), dz=Math.sin(angle);
    branches.push({x,z,dx,dz,penalty:.12*depth});
    if(depth===3)return;
    const length=(depth?3.2:1.9)+3*(.5+.5*fbm(key,83));
    const turn=(fbm(key,43)>0?1:-1)*(.52+.27*fbm(key,66));
    branch(x+dx*length,z+dz*length,angle+turn,depth+1,key+377);
    if(depth<2)branch(x+dx*(length+1.3),z+dz*(length+1.3),angle-turn*.77,depth+1,key+183);
  }
  for(let i=0;i<7;i++)branch(0,0,axes[i],0,i);
  function flankAt(x,z,locals) {
    const r=Math.hypot(x,z);
    if(r<=core)return original(x,z);
    const warp=fbm(.24*x+4,.24*z+7), spur=fbm(.22*x-17,.22*z+6);
    const amp=ease(r/4);
    const X=x+amp*(1.66*warp+3.4*fbm(x*.069+13,z*.069));
    const Z=z+amp*(1.66*spur+3.4*fbm(x*.069,z*.069+12));
    let gap=Infinity;
    for(const b of branches){
      const u=X-b.x,v=Z-b.z,along=u*b.dx+v*b.dz;
      const distance=along<0?Math.sqrt(u*u+v*v):Math.abs(u*b.dz-v*b.dx);
      gap=Math.min(gap,distance+b.penalty);
    }
    const rock=fbm(x*g.scale+7.3,z*g.scale-2.1);
    const detail=1.3*warp+.99*spur+.47*rock-.65*Math.abs(fbm(X*.61,Z*.61));
    const flank=.677*g.height-.73*r-1.05*gap/(1+.09*gap)+g.rough*detail;
    const w=ease((r-core)/width);
    if(w<1)return original(x,z)*(1-w)+flank*w;
    if(!locals)return flank;
    let delta=0,total=0;
    for(const {site,t,q,w} of locals)if(w){
      const change=landform(site,t,q,rock,warp,spur)-flank;
      // Limit the grade introduced where a shoulder meets an existing gully.
      const limit=.78+1.65*w;
      delta+=w*limit*Math.tanh(change/limit);
      total+=w;
    }
    return flank+delta/Math.max(1,total);
  }
  function surface(x,z,locals=nearby(x,z)){
    return flankAt(x,z,locals);
  }
  surface.datum=(x,z)=>{const drop=.73*Math.hypot(x,z);return -drop*drop/(drop+.6*g.height+.001)};
  surface.core=core;
  surface.nearby=nearby;
  const landmarks=new Map();
  for(let b=0;b<2;b++)for(let i=0;i<routes.length;i++){
    const site=siteAt(b,i*(b+1));
    if(!landmarks.has(site.id))landmarks.set(site.id,site);
  }
  surface.seed=g.seed;
  surface.sites=types.map(([id])=>landmarks.get(id));
  return surface;
}

function snowSurface(grade, noise, fbm, mode) {
  const ease=x=>{const t=Math.min(1,Math.max(0,x));return t*t*(3-2*t)};
  const S=Math.sin(67*Math.PI/180), C=Math.cos(67*Math.PI/180);
  // The gap between the nearest two joint sites tapers to zero at a fracture.
  function joint(u,v,seed){
    let first=1.12,second=1.12;
    for(let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++){
      for(let i=Math.floor(u)-1;i<=Math.floor(u)+1;i++){
        const a=u-i-.06-.88*noise(i,j,seed);
        const b=v-j-.06-.88*noise(i,j,seed+1);
        const r=a*a+b*b;
        if(r<first){second=first;first=r}
        else if(r<second)second=r;
      }
    }
    return Math.sqrt(second)-Math.sqrt(first);
  }
  function ribs(q,d){
    const fold=fbm(q*.79+18,d*.62);
    const bend=fbm(q*3.6,d*2.6);
    const u=q+.29*d+.35*fold+.041*bend;
    const v=d-.21*q+.052*bend;
    const seam=joint(u*1.18,v*.54,51);
    const belt=ease((seam+.12*fold-.022)/.34);
    if(!belt)return 0;
    const block=joint(2.4*u-1.04*v+.44*fold,1.51*v+.53*u,55);
    const chip=joint(12*q+3*v+fold,8.3*d-2*u,59);
    const mass=Math.min(.26,.31*seam+.065);
    return belt*mass*(.17+.53*ease(block/.39)+.20*chip+.37*bend+.13*fbm(q*11,d*7));
  }
  // Local bedding: inclined crowns end at steep broken scarps.
  const shelves={
    4:[[-1.5,-1,1.03,.94,.67,.31],[-.26,-.84,.52,.67,.48,-.14],[1.21,-.16,.94,.86,.79,-.38],[-.64,.94,1.09,.77,.81,.21],[.05,1.53,.44,.42,.43,.63]],
    14:[[-1.44,-1.03,.94,.74,.67,.28],[.52,-.71,1.14,.62,.77,.45],[1.66,-.95,.67,.53,.51,.22],[-.64,.37,.79,.87,.86,-.29],[.48,.88,.59,.73,.47,-.12],[1.91,1.45,.96,.62,.64,.18],[-1.17,1.82,1.33,.57,.72,.41]]
  };
  const cache=new WeakMap();
  function foundation(site,t,u){
    const {s:S,c:C}=site;
    let grid=cache.get(site);
    if(!grid)cache.set(site,grid=new Map());
    function sample(t,u){
      const key=t+','+u;
      if(!grid.has(key)){
        const d=site.d+t*site.size,q=site.u+(u+site.tilt*t)*site.size;
        grid.set(key,grade(d*S+q*C,d*C-q*S));
      }
      return grid.get(key);
    }
    const kernel=s=>[(1-s)**3/6,(4-6*s*s+3*s*s*s)/6,(1+3*s+3*s*s-3*s*s*s)/6,s*s*s/6];
    const i=Math.floor(t*2),j=Math.floor(u*2),a=kernel(t*2-i),b=kernel(u*2-j);
    let h=0;
    for(let k=0;k<4;k++)for(let l=0;l<4;l++)h+=a[k]*b[l]*sample((i+k-1)/2,(j+l-1)/2);
    const fault=fbm(u*1.3+14,t*2.3);
    const split=joint(2.2*u+.43*t,1.84*t-.9*u,69);
    for(const [cx,cy,w,r,rise,tilt] of shelves[site.id]){
      const x=(u-cx+.19*fault)/w,y=(t-cy+tilt*(u-cx)+.24*fault+.05*fbm(u*7,t*6))/r;
      if(Math.abs(x)>1.55||Math.abs(y)>1.5)continue;
      const top=rise+.13*x-.22*y-.14*Math.abs(x+.43*y);
      const cut=Math.min(top,2.75*(.65-y-.16*x),1.82*(.98+y),
        2.33*(1-Math.abs(x+.28*y)),2.28*(1.04-Math.abs(.77*x-.93*y)));
      const slab=sample(cy,cx)+site.size*(cut-.28+.17*fault+.11*split);
      const margin=ease((1.55-Math.abs(x))/.52)*ease((1.5-Math.abs(y))/.57);
      h+=margin*Math.max(0,slab-h);
    }
    return h;
  }
  function rock(x,z,locals=grade.nearby(x,z),base=grade(x,z,locals)) {
    const amount=ease((Math.hypot(x,z)-3.5)/3);
    if(!amount)return base;
    const d=S*x+C*z,q=C*x-S*z;
    let strength=.82;
    for(const {site,t,q:u,w} of locals){
      if(!w)continue;
      let factor=1;
      if(shelves[site.id]){
        const local=w*ease((5.3-Math.abs(u))/1.8);
        if(local>0)base+=local*(foundation(site,t,u)-base);
        factor=1-.25*local;
      }
      if(site.id===8)factor=ease((Math.abs(u+.23*t-.13*Math.sin(.92*t))-.76)/1.34);
      if(site.id===3)factor=ease((Math.abs(u-.42*Math.sin(.91*t))-.38)/.78);
      if(site.id===6)factor=ease(Math.abs(u)/1.65);
      if(site.id===2 || site.id===11)factor=.26;
      strength+=w*(factor-strength);
    }
    return base+amount*strength*ribs(q,d);
  }
  // Smooth the bed at snow-drift scale, independent of the render grid.
  const knots=new Map(), step=.095;
  function knot(i,j) {
    let row=knots.get(j);
    if(!row)knots.set(j,row=new Map());
    if(!row.has(i))row.set(i,rock(i*step,j*step));
    return row.get(i);
  }
  function weights(t) {
    return [(1-t)**3/6,(4-6*t*t+3*t**3)/6,(1+3*t+3*t*t-3*t**3)/6,t**3/6];
  }
  function envelope(x,z) {
    const u=x/step,v=z/step,i=Math.floor(u),j=Math.floor(v);
    const a=weights(u-i),b=weights(v-j);
    let h=0;
    for(let l=0;l<4;l++)for(let k=0;k<4;k++)
      h+=a[k]*b[l]*knot(i+k-1,j+l-1);
    return h;
  }
  const crowns=new WeakMap();
  function capHeight(site,q,d,h,snow) {
    const {s:S,c:C}=site;
    if(!crowns.has(site)){
      crowns.set(site,shelves[site.id].map(([cx,cy,w,r,,tilt],i)=>{
        const a=site.u+(cx+site.tilt*cy)*site.size,b=site.d+(cy-.18*r)*site.size;
        const y=envelope(S*b+C*a,C*b-S*a);
        return {a,b,y,tilt,width:w*site.size*(.74+.22*noise(i,site.id,96)),
          length:r*site.size*.83,load:.09+.068*noise(i,site.id,95)};
      }));
    }
    let cap=snow;
    for(const {a,b,y,tilt,width,length,load} of crowns.get(site)){
      const u=(q-a)/width,v=(d-b+tilt*(q-a))/length;
      const radius=(u+.16*v)**2+v*v;
      if(radius>=1.6)continue;
      const edge=radius+.27*fbm(q*3,d*4);
      const crown=y-.38*(d-b)+.035*u+load-.086*edge;
      const supported=crown-.04*Math.log1p(Math.exp((crown-h-.19)/.04));
      const weight=ease((1.44-edge)/1.07)*ease((1.6-radius)/.4);
      cap=Math.max(cap,snow+weight*(supported-snow));
    }
    return cap;
  }
  // Snow at the same point can be fed by both a chute and its runout.
  const strippingByBiome={1:.69,3:.83,4:.58,5:1,6:.69,14:.94};
  function accumulation(id,t,q){
    const bell=v=>Math.exp(-v*v);
    switch(id){
      case 1: return -.11*bell(q)+.055*bell(q-1.2);
      case 6: return -.06+.14*bell(q)*ease((t+1)/2);
      case 11:return .12*bell(t+.55+.28*q)-.07*bell(t-.4+.28*q);
      case 3: return -.08+.20*bell((q-.42*Math.sin(.91*t))/.8)+.06*ease(t/3);
      case 7: return .12*bell(q-.96*Math.sin(t*.88));
      case 5: return -.14*bell(t/.6)+.08*bell(t-1.4);
      case 14:return -.064+.033*Math.cos(t*5+q);
      case 4: return .075+.035*Math.cos(q*3+t);
      case 8: return .16*bell((q+.23*t)/2.3);
      case 2: return .14;
      case 12:return .054+.044*Math.cos(q*2-.6*t);
    }
  }
  // Coarse snow knots follow the long grade but bridge short ripples.
  // Sample the unfiltered surface, never the output of another filter pass.
  const powderSite=grade.sites.find(site=>site.id===2);
  const powderKnots=new Map();
  function powderHeight(site,t,q){
    const knots=powderKnots;
    const along=1.65,across=1.65;
    const a=t/along,b=q/across,i=Math.floor(a),j=Math.floor(b);
    const A=weights(a-i),B=weights(b-j);
    let y=0;
    for(let k=0;k<4;k++)for(let l=0;l<4;l++){
      const u=(i+k-1)*along,v=(j+l-1)*across+site.tilt*u;
      const key=u+','+v;
      if(!knots.has(key)){
        const x=site.x+site.size*(u*site.s+v*site.c);
        const z=site.z+site.size*(u*site.c-v*site.s);
        const sample=rawLayers(x,z);
        knots.set(key,sample.bed+sample.depth);
      }
      y+=A[k]*B[l]*knots.get(key);
    }
    return y;
  }
  function powderWeight(t,q){
    return ease((4.9-Math.abs(t))/1.9)*ease((3.85-Math.abs(q))/2.05);
  }
  function layers(x,z){
    const locals=grade.nearby(x,z);
    const sample=rawLayers(x,z,locals);
    if(mode!=='winter'||sample.depth<.025)return sample;
    for(const {site,t,q,climate} of locals){
      if(site.id!==2 || site.seed!==powderSite.seed)continue;
      const w=powderWeight(t,q)*ease(climate/.12)*ease((sample.depth-.025)/.12);
      if(!w)continue;
      const target=Math.max(.025,powderHeight(site,t,q)-sample.bed);
      sample.depth+=.98*w*(target-sample.depth);
    }
    return sample;
  }
  function rawLayers(x,z,locals=grade.nearby(x,z)) {
    const base=grade(x,z,locals);
    const bed=mode==='approved'?base:rock(x,z,locals,base);
    const amount=mode==='winter'?ease((Math.hypot(x,z)-grade.core)/1.6):ease((Math.hypot(x,z)-3.5)/3);
    if(mode==='rock'||mode==='approved'||!amount)return {bed,depth:0,tone:1};
    const h=envelope(x,z),r=.135;
    const east=envelope(x+r,z),west=envelope(x-r,z);
    const north=envelope(x,z+r),south=envelope(x,z-r);
    const slope=Math.hypot(east-west,north-south)/(2*r);
    const d=x*S+z*C,q=x*C-z*S;
    let dry=0;
    for(const {site,w,q,t} of locals){
      if(site.id===14)dry+=w*.57;
      if(site.id===4)dry+=w*.4;
      if(site.id===3)dry+=w*.96*ease((Math.abs(q-.42*Math.sin(.91*t))-.4)/.52);
    }
    dry=Math.min(1,dry);
    const scour=ease((slope-.62+.24*dry)/(.92-.27*dry));
    const lee=(west-east)*C+(north-south)*S;
    const pocket=(east+west+north+south)*.25-h;
    const load=.132+.118*(noise(x*2,z*2,86)-.5)+.25*lee+.68*pocket;
    let deposit=load;
    if(dry>0) {
      const seam=noise((q+.24*d)*2.4,(d-.39*q)*3.8,55);
      const uphill=envelope(x-.23*S,z-.23*C);
      const downhill=envelope(x+.23*S,z+.23*C);
      const shoulder=ease((h-.5*(uphill+downhill)+.025)/.105);
      deposit+=dry*(.12*(seam-.5)-.085+.21*shoulder);
    }
    let snow=h+deposit*(1-scour)-.115*scour;
    for(const {site,t,w:exposure} of locals){
      if(!exposure)continue;
      const {s:S,c:C}=site, q=x*C-z*S,d=x*S+z*C;
      if(site.id===14 || site.id===4) snow+=exposure*(capHeight(site,q,d,h,snow)-snow);
      if(site.id===3){
        const axis=site.u+site.size*(site.tilt*t+.42*Math.sin(.91*t));
        const cross=q-axis,side=cross<0?-1:1;
        const floor=envelope(S*d+C*axis,C*d-S*axis);
        const drift=noise(d*1.65+side*.28,side*13,57);
        const bank=ease((Math.abs(cross)-.08)/.45);
        const fan=bank*(.36*drift-.09+.1*fbm(q*2,d*3));
        const fill=floor+.15+fan+.028*fbm(q*1.3,d*.9);
        const blend=ease((1-Math.abs(cross))/.46)*exposure;
        snow+=blend*(Math.max(fill,snow-.14*bank)-snow);
      }
    }
    if(mode!=='previous'){
      const normalY=1/Math.sqrt(1+slope*slope);
      const shelter=ease((lee+.18)/.36);
      const basin=ease((pocket+.025)/.065);
      const storm=noise(q*.79,d*.53,110);
      const hold=ease((normalY-.50+.07*shelter+.06*basin)/.32);
      const pack=.105+.06*storm+.075*shelter+.085*basin;
      let blanket=h+pack*hold-.095*(1-hold);
      if(mode==='wind'||mode==='winter'){
        const across=.52, along=.34;
        const upwind=envelope(x-across*C,z+across*S);
        const downwind=envelope(x+across*C,z-across*S);
        const above=envelope(x-along*S,z-along*C);
        const below=envelope(x+along*S,z+along*C);
        const crest=ease((h-(upwind+downwind+above+below)*.25-.025)/.18);
        const windward=ease(((downwind-upwind)/(2*across)-.04)/.58);
        const gradeLoss=ease((.87-normalY)/.34);
        const stripping=(.17*windward+.15*crest+.055*gradeLoss)*(1-.72*basin);
        const protectedToe=ease((above-h-.19)/.31);
        blanket-=stripping*.75*(1-.70*protectedToe);
      }
      snow=Math.max(snow,blanket);
      if(mode==='deep'){
        // Fill the runout below a scarp with a sloping apron, not a vertical coat.
        const rise=envelope(x-.43*S,z-.43*C)-h;
        const toe=ease((rise-.32)/.45)*ease((normalY-.49)/.34);
        const retain=ease((normalY-.43+.09*basin+.04*shelter)/.30);
        const apron=.14*toe+.035*fbm(q*1.7,d*1.1);
        snow=Math.max(snow,h+(.075+pack+apron)*retain-.105*(1-retain));
      }
    }
    if(mode==='winter'){
      const region=noise(x*.18,z*.18,113);
      const up=1/Math.sqrt(1+slope*slope);
      let drift=0,weight=0,scarp=0;
      for(const {site,t,q,climate} of locals){
        drift+=climate*accumulation(site.id,t,q);
        weight+=climate;
        scarp+=climate*(strippingByBiome[site.id]??0);
      }
      drift/=Math.max(1,weight);
      const hold=ease((up-.35+.19*(region-.5)+.07*ease(pocket/.08)+drift)/.32);
      const load=.175+.16*region+.075*ease((lee+.15)/.3)+drift;
      snow=Math.max(snow,h+load*hold-.095*(1-hold));
      // Break the deep winter blanket only on steep, exposed shoulders.
      const exposure=ease((slope-.83+.32*(noise(x*2,z*2,86)-.5))/.83);
      snow-=.45*exposure*Math.min(1,scarp)*(1-.74*ease(pocket/.06));
    }
    const depth=amount*Math.max(0,snow-bed);
    const tone=1+amount*(-.87+1.10*ease(depth/.025));
    return {bed,depth,tone};
  }
  const surface=(x,z)=>{const {bed,depth}=layers(x,z);return bed+depth};
  return Object.assign(surface,grade,{grade,layers,rawLayers,rock,powderWeight});
}

export function winter(worldSeed = 178) {
  const g = {"persp": 1, "flat": 1, "wire": 0, "base": 1, "shadows": 1, "yaw": 67, "pitch": 55.7, "zoom": 22, "fov": 32, "targetY": 0.6, "height": 4.81, "radius": 3.49, "sharp": 1.34, "rough": 0.46, "scale": 0.6, "octaves": 5, "seed": worldSeed, "terraces": 0, "size": 9, "baseDepth": 1.25, "res": 105, "az": 116, "el": 3, "sun": 3, "amb": 0.61, "soft": 1.5, "bg": 0.31, "pixel": 1}
  const seed = g.seed | 0;
  const h32 = (i, j, o) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed * 31 + o, 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const noise = (x, y, o) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = h32(i, j, o), b = h32(i + 1, j, o), c = h32(i, j + 1, o), d = h32(i + 1, j + 1, o); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const fbm = (x, y) => { let s = 0, a = .5, f = 1, n = 0; for (let o = 0; o < g.octaves; o++) { s += a * noise(x * f, y * f, o); n += a; a *= .5; f *= 2; } return s / n * 2 - 1; };
  const step = g.terraces > 0 ? g.height / g.terraces : 0;
  const original = (x, z) => {
    const r = Math.hypot(x, z) / g.radius, shape = r < 1 ? (1 - r) ** g.sharp : 0;
    let h = g.height * shape * (1 + g.rough * fbm(x * g.scale + 7.3, z * g.scale - 2.1));
    h = Math.max(0, h);
    if (step) h = Math.round(h / step) * step;
    return h;
  };
  return snowSurface(extendSurface(g, original, fbm),noise,fbm,'winter');
}
