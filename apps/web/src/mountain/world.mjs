import {winter} from './winter.mjs'
import {forestSites,guardSites,liftPlan} from './placements.mjs'
import {seedRuns} from './seed-runs.mjs'
import {lowerRuns} from './lower-runs.mjs'
import {seedCabins} from './seed-cabins.mjs'
import {plantCore,contacts} from './trees.mjs'
import {coreRamps,rampMesh} from './ramps.mjs'
import {incise} from './chute.mjs'
import {gradeCatwalks,turnArcs} from './catwalks.mjs'
import {shapeMoguls} from './moguls.mjs'
import {raceCourse,racePaint,gateShadows} from './race.mjs'
import {snowcat} from './snowcat.mjs'
import {gradeRuns,planRuns,onRun} from './groom.mjs'
import {shapeWindLip} from './wind-lip.mjs'
import {settle,outcrops} from './benches.mjs'
import * as T from 'three'
import {smoothNormals,rimNormals,coverTexture,apronCover,coverScale,axisIndex,gridSize} from './core.mjs'
import {lifts,fitSupports,extraRoutes} from './lifts.mjs'
import {cabin} from './pigment.mjs'
import {guardGroups,originalGuards} from './guard.mjs'
import {buildBerms,bermTexture} from './berms.mjs'
import {debrisSites,debrisMeshes} from './debris.mjs'
import {deckAt} from './ramps.mjs'
import {inIce} from './chute.mjs'
import {pondSites,shapePonds,pondField,pondMeshes,shoreRing} from './ponds.mjs'
import {planPark,buildPark,joinParks} from './park.mjs'
import {cliffSites,shapeCliffs,onCliff} from './cliffs.mjs'
import {painter,netFence,ropeLine,runEdge,crossedPoles,openRing} from './fences.mjs'
import {lightMasts,mast,nightLights} from './lights.mjs'
import {rampWidth} from './ramps.mjs'
import {animalTracks} from './tracks.mjs'

export function sampler(g){
 const p=g.attributes.position.array, idx=g.index.array
 const xs=[...new Set(Array.from({length:idx.length/12},(_,i)=>p[3*idx[12*i]]))].sort((a,b)=>a-b)
 const cells=new Uint32Array(xs.length**2),keys=new Map(xs.map((x,i)=>[x,i]))
 for(let i=0;i<idx.length;i+=12)cells[keys.get(p[3*idx[i]])+xs.length*keys.get(p[3*idx[i]+2])]=i
 function lower(x){
  let a=0,b=xs.length
  while(a+1<b){const m=(a+b)>>1;if(xs[m]<=x)a=m;else b=m}
  return a
 }
 return (x,z)=>{
  const i=cells[lower(x)+xs.length*lower(z)]
  const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+4],d=3*idx[i+7],m=3*idx[i+2]
  const u=(x-p[a])/(p[d]-p[a]),v=(z-p[a+2])/(p[b+2]-p[a+2])
  const base=u+v<1?p[a+1]*(1-u-v):p[c+1]*(u+v-1)
  return base+Math.max(v-u,0)*p[b+1]+Math.max(u-v,0)*p[d+1]+2*Math.min(u,v,1-u,1-v)*p[m+1]
 }
}
function bake(r,scene,size,width,slope){
 const cam=new T.OrthographicCamera(-width,width,width,-width,.1,150)
 cam.position.set(.9,slope,-.44).normalize().multiplyScalar(74)
 cam.lookAt(0,0,0)
 const rt=new T.WebGLRenderTarget(size,size)
 rt.depthTexture=new T.DepthTexture(size,size)
 scene.overrideMaterial=new T.MeshBasicMaterial({side:T.DoubleSide})
 r.setRenderTarget(rt);r.render(scene,cam);r.setRenderTarget(null)
 scene.overrideMaterial.dispose();scene.overrideMaterial=null
 return [rt.depthTexture,cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse)]
}
// Terrain shadows cast by the snow surface itself, marched on the GPU over a
// smooth height field. A depth map of the mesh traces its triangles into every
// shadow edge; here each ray instead widens a penumbra with distance, so
// shadow edges are soft and follow the ground, not the triangulation.
function horizonShadow(r,mesh,axis,H){
 const n=axis.length,w=n+2
 const X=i=>i<0?2*axis[0]-axis[1]:i>=n?2*axis[n-1]-axis[n-2]:axis[i]
 const heights=new Float32Array(w*w),pos=mesh.attributes.position
 for(let j=-1;j<=n;j++)for(let i=-1;i<=n;i++)
  heights[(j+1)*w+i+1]=i>=0&&j>=0&&i<n&&j<n?pos.getY(j*n+i):(({bed,depth})=>bed+depth)(H.layers(X(i),X(j)))
 const tex=new T.DataTexture(heights,w,w,T.RedFormat,T.FloatType)
 tex.magFilter=tex.minFilter=T.NearestFilter
 tex.needsUpdate=true
 const size=1024,target=new T.WebGLRenderTarget(size,size)
 target.texture.magFilter=target.texture.minFilter=T.LinearFilter
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
  uniforms:{heights:{value:tex}},
  vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`varying vec2 st;uniform sampler2D heights;
  ${axisIndex(axis)}
  float height(vec2 q){
   vec2 f=vec2(coreIndex(q.x),coreIndex(q.y))+1.,i=floor(f),t=f-i;
   vec2 c=clamp(i,vec2(0.),vec2(${w-2}.));
   float a=texture2D(heights,(c+.5)/${w}.).r,b=texture2D(heights,(c+vec2(1,0)+.5)/${w}.).r;
   float d=texture2D(heights,(c+vec2(0,1)+.5)/${w}.).r,e=texture2D(heights,(c+vec2(1,1)+.5)/${w}.).r;
   return mix(mix(a,b,t.x),mix(d,e,t.x),t.y);
  }
  void main(){
   vec2 q=mix(vec2(${axis[0].toFixed(5)}),vec2(${axis[n-1].toFixed(5)}),st);
   vec3 L=normalize(vec3(.9,.81,-.44));
   vec2 dir=normalize(L.xz);
   float rise=L.y/length(L.xz),y0=height(q),shade=0.;
   // Leave the first stretch to the smooth N.L term; march out to 25 units.
   for(int k=0;k<150;k++){
    float d=.16+.05*float(k)*(1.+.012*float(k));
    float above=height(q+dir*d)-(y0+d*rise);
    shade=max(shade,smoothstep(-.015-.02*d,.015+.03*d,above));
   }
   gl_FragColor=vec4(shade,0.,0.,1.);
  }`
 }))
 const scene=new T.Scene(),camera=new T.Camera()
 scene.add(quad)
 r.setRenderTarget(target);r.render(scene,camera);r.setRenderTarget(null)
 quad.geometry.dispose();quad.material.dispose();tex.dispose()
 return target.texture
}

// Only the approved start uses the authored layout. Other seeds must not
// read a single placement from that checkpoint.
export async function prepareWorld(g,seed,load){
 const h=sampler(g)
 const original=seed===178
 const sites=winter(seed).sites
 const site=id=>sites.find(p=>p.id===id)
 const lip=site(11)
 const chute=original?undefined:{...site(3),floor:h(site(3).x,site(3).z)-.18}
 shapeWindLip(g,h,original?undefined:lip)
 const {routes,blocked}=original?{routes:await load('routes.json'),blocked:()=>false}:liftPlan(h,seed,lip,chute)
 settle(g,h,routes)
 // The park and the tarns take what room is left: clear of the runs, the lifts and what is already built.
 const huts=original?await load('huts.json'):null
 const surveyed=original?planRuns():seedRuns(h,seed,blocked)
 const keepClear=[...(huts??[]),...(original?originalGuards:[]),[lip.x,lip.z],[site(3).x,site(3).z]]
 const sunk=site(2)
 // More chairs on the lower mountain (lifts.mjs), clear of the surveyed runs and everything built.
 const added=extraRoutes(h,seed,(x,z,pad)=>blocked(x,z,pad)||onRun(surveyed,x,z,pad+.3)||inIce(x,z,chute)||
   keepClear.some(([u,v])=>Math.hypot(x-u,z-v)<1.4+pad)||(sunk&&Math.hypot(x-sunk.x,z-sunk.z)<4.6+pad)||Math.hypot(x-lip.x,z-lip.z)<5,routes)
 settle(g,h,added)
 for(const route of added)for(const p of route)p.y=h(p.x,p.z)
 routes.push(...added)
 const nearAdded=(x,z,pad=0)=>added.some(line=>{
  const a=line[0],b=line.at(-1),dx=b.x-a.x,dz=b.z-a.z
  const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)))
  return Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<pad+.3
 })
 const nearLift=(x,z,pad=0)=>routes.some(line=>{
  const a=line[0],b=line.at(-1),dx=b.x-a.x,dz=b.z-a.z
  const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)))
  return Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<pad+.3
 })
 const keepOut=[...(huts??[]),...(original?originalGuards:[]),[lip.x,lip.z],[site(3).x,site(3).z]]
 const powder=site(2) // the park stays off the powder field
 // Cliff drops (cliffs.mjs), on open pitches clear of the surveyed runs, the lifts and everything built.
 const cliffs=cliffSites(h,seed,(x,z,pad)=>blocked(x,z,pad)||onRun(surveyed,x,z,pad+.6)||nearLift(x,z,pad+.4)||inIce(x,z,chute)||
   keepOut.some(([u,v])=>Math.hypot(x-u,z-v)<1.6+pad)||(powder&&Math.hypot(x-powder.x,z-powder.z)<4.6+pad)||Math.hypot(x-lip.x,z-lip.z)<5)
 shapeCliffs(g,cliffs)
 const cliffy=(x,z,pad=0)=>onCliff(cliffs,x,z,pad)
 // The surveyed runs carried on down the mountain, and more cut between them (lower-runs.mjs): clear of
 // the lifts, the huts, the lip, the chute and the powder field.
 const baseRuns=lowerRuns(h,surveyed,(x,z,pad)=>blocked(x,z,pad)||cliffy(x,z,pad+.3)||nearLift(x,z,pad+.3)||inIce(x,z,chute)||
   keepOut.some(([u,v])=>Math.hypot(x-u,z-v)<1.1+pad)||(powder&&Math.hypot(x-powder.x,z-powder.z)<4.6+pad)||z<-27.5)
 // Parks: the first where it has always been found, then more further down and round the mountain, well apart.
 const parkRuns=[]
 for(let k=0;k<4;k++){
  const run=planPark(h,seed,(x,z,pad)=>blocked(x,z,pad)||cliffy(x,z,pad)||onRun(baseRuns,x,z,pad)||nearLift(x,z,pad)||
    (powder&&Math.hypot(x-powder.x,z-powder.z)<4+pad)||onRun(parkRuns,x,z,pad+6),keepOut,k?26.5:20.5)
  if(!run)break
  parkRuns.push(run)
 }
 const runs=gradeRuns(g,h,[...baseRuns,...parkRuns])
 const links=gradeCatwalks(g,h,runs)
 const managed=runs.concat(links)
 const excluded=(x,z,pad)=>onRun(managed,x,z,pad)
 const ponds=pondField(pondSites(h,seed,(x,z,pad)=>blocked(x,z,pad)||cliffy(x,z,pad)||excluded(x,z,pad)||nearLift(x,z,pad),keepOut))
 shapePonds(g,ponds.sites)
 const {mesh,surface:carved}=incise(g,h,chute)
 // The ground itself, then what is stood on: lake ice and water at their level, the park's box decks.
 const bare=shapeMoguls(mesh,runs,carved)
 const lakeLevel=(x,z)=>ponds.cap(bare(x,z),x,z)
 const park=joinParks(parkRuns.map(run=>buildPark(run,lakeLevel)))
 const surface=park?(x,z)=>park.cap(lakeLevel(x,z),x,z):lakeLevel
 for(const route of routes)for(const p of route)p.y=surface(p.x,p.z)
 fitSupports(original?added:routes,surface)
 const reserved=(x,z,pad)=>blocked(x,z,pad)||excluded(x,z,pad)||ponds.inside(x,z,pad)
 const cabins=huts??seedCabins(surface,routes,seed,reserved)
 const structures=(x,z,pad)=>reserved(x,z,pad)||cabins.some(([u,v])=>Math.hypot(x-u,z-v)<.34+pad)
 const guards=original?originalGuards:guardSites(surface,seed,structures)
 const occupied=(x,z,pad)=>structures(x,z,pad)||guards.some(([u,v])=>Math.hypot(x-u,z-v)<.52+pad)
 const candidates=original?await load('clear.json'):forestSites(g,seed,occupied)
 const trees=plantCore(candidates,surface,(x,z,pad)=>excluded(x,z,pad)||nearAdded(x,z,pad+.1)||cliffy(x,z,pad)||ponds.inside(x,z,pad-.1),chute)
 const roots=contacts(trees)
 // Kickers keep off the runs, but their packed in-runs may come off one.
 const beside=runs.flatMap(run=>Array.from({length:40},(_,i)=>run.at(i*run.length/39)))
 const ramps=coreRamps(g,candidates,routes,cabins,
  (x,z)=>ponds.inside(x,z,.4)||cliffy(x,z,.3)||(!original&&(blocked(x,z,.22)||cabins.some(([u,v])=>Math.hypot(x-u,z-v)<.56)||guards.some(([u,v])=>Math.hypot(x-u,z-v)<.74))),
  {lip,chute,guards,beside,piste:(x,z)=>excluded(x,z,.22)})
 if(park)ramps.push(...park.ramps)
 const {group,animate,chairs}=lifts(surface,seed,routes)
 const assets=new T.Scene()
 const courses=runs.slice(0,2).map(run=>raceCourse(surface,run))
 assets.add(group,...guardGroups(surface,excluded,guards),snowcat(surface,runs),...courses)
 for(const [x,z,yaw,variant] of cabins)assets.add(cabin(surface,x,z,yaw,variant))
 // Floodlight masts and orange netting along the race pistes; rope lines round open water.
 const edging=painter(431),roping=painter(432)
 const offPiste=(x,z,pad)=>onRun(links,x,z,pad)||nearLift(x,z,pad)
 const lamps=lightMasts(edging,surface,runs.slice(0,2),{blocked:offPiste})
 // Night skiing is lit all the way down: a mast every thirty metres on every other run too, one at each
 // kicker and cliff looking at its landing, two on each lake shore. Lift towers and cabins carry lamps of their own.
 for(const run of runs.slice(2))lamps.push(...lightMasts(edging,surface,[run],{spacing:2.3,
   blocked:(x,z,pad)=>offPiste(x,z,pad)||onRun(runs.filter(r=>r!==run),x,z,pad+.05)||ponds.inside(x,z,pad+.1)}))
 const lit=(x,z)=>!onRun(managed,x,z,.1)&&!nearLift(x,z,.15)&&!ponds.inside(x,z,.15)&&Math.max(Math.abs(x),Math.abs(z))<28.5
 for(const r of ramps){
  const u=rampWidth/2+.22,x=r.x-.25*r.dx+r.dz*u,z=r.z-.25*r.dz-r.dx*u
  if(lit(x,z))lamps.push(mast(edging,surface,x,z,r.x+.9*r.dx,r.z+.9*r.dz))
 }
 for(const c of cliffs){
  const x=c.x-.2*c.dx+c.dz*1.5,z=c.z-.2*c.dz-c.dx*1.5
  if(lit(x,z))lamps.push(mast(edging,surface,x,z,c.x+1.1*c.dx,c.z+1.1*c.dz))
 }
 for(const tarn of ponds.sites){
  const ring=shoreRing(tarn,1.5)
  for(const k of [Math.floor(ring.length*.2),Math.floor(ring.length*.7)]){
   const [x,z]=ring[k]
   if(lit(x,z))lamps.push(mast(edging,surface,x,z,x+.55*(tarn.x-x),z+.55*(tarn.z-z)))
  }
 }
 // No mast under these: the lamp hangs on what is already standing there.
 for(const route of routes)for(const p of route)lamps.push({x:p.x,y:surface(p.x,p.z)+.42,z:p.z,tx:p.x+.25,ty:surface(p.x+.25,p.z+.2),tz:p.z+.2})
 for(const [x,z] of cabins)lamps.push({dim:true,x,y:surface(x,z)+.06,z,tx:x+.3,ty:surface(x+.3,z+.3),tz:z+.3})
 for(const run of runs.slice(0,2))for(let s=1.7,side=run.id%2?-1:1;s<run.length-2.6;s+=2.6,side=-side){
  const line=runEdge(run,s,s+1.3,side,.05)
  if(!line.some(([x,z])=>offPiste(x,z,.12)))netFence(edging,surface,line)
 }
 for(const tarn of ponds.sites){
  if(tarn.kind==='frozen')continue
  // Roped all round but for a 6 m way in on the uphill side.
  const {line,gap}=openRing(shoreRing(tarn,1.24),surface)
  ropeLine(roping,surface,line)
  for(const k of [3,12,21]){
   const [x,z]=shoreRing(tarn,1.36)[k]
   if(Math.hypot(x-gap[0],z-gap[1])>.4)crossedPoles(roping,surface,x,z,k)
  }
 }
 const ropes=roping.mesh('Rope lines')
 assets.add(edging.mesh('Piste netting and floodlights'),ropes)
 if(park)assets.add(park.group)
 const wild=(x,z,pad)=>excluded(x,z,pad+.05)||ponds.inside(x,z,pad)||cabins.some(([u,v])=>Math.hypot(x-u,z-v)<.3+pad)
 // Rope lines are ducked under, so they are not among the things to run into.
 const resort={ponds,park,lamps,soft:park?.soft??[],skip:[ropes,...(park?.skip??[])],ropes:[...roping.ropes,...(park?.ropes??[])],
   tarns:pondMeshes(ponds.sites,bare),tracks:animalTracks(surface,trees,wild,seed)}
 const landmarks={Course:runs[0].at(3),Slalom:runs[1]?.at(3),Moguls:mesh.userData.moguls,
   Ramp:ramps.reduce((a,b)=>!a||Math.hypot(b.x,b.z)<Math.hypot(a.x,a.z)?b:a,null),
   Catwalk:links[0]?.at(links[0].length/2),Chute:site(3),Lip:lip,Lifts:routes.at(-1)?.[0],Powder:site(2),Park:park?.middle,ParkEntry:park?.entry,Pond:ponds.sites[0]}
 return {h,surface,mesh,runs,links,trees,roots,assets,chairs,animate,routes,ramps,guards,cabins,courses,landmarks,resort,chute,cliffs}
}

export async function build(r,scene,g,seed=178){
 const {h,surface,mesh,runs,links,trees,roots,assets,chairs,animate,routes,ramps,courses,landmarks,resort,cabins,guards,chute,cliffs}=
   await prepareWorld(g,seed,file=>fetch(file).then(r=>r.json()))
 const size=Math.min(r.capabilities.maxTextureSize,2048)
 // Only fixed structures belong in the baked shadow map.
 chairs.forEach(seat=>seat.visible=false)
 const [occ,light]=bake(r,assets,size,13,2.2)
 chairs.forEach(seat=>seat.visible=true)
 const H=winter(seed)
 rimNormals(mesh,H)
 smoothNormals(mesh,2)
 const ground=new T.Mesh(mesh,new T.MeshBasicMaterial())
 const stone=new T.Mesh(outcrops(h,routes),ground.material)
 stone.geometry.setAttribute('groom',new T.BufferAttribute(new Float32Array(stone.geometry.attributes.position.count*4),4))
 scene.add(ground,stone)
 if(ramps.length)scene.add(rampMesh(g,ramps,true))
 // Ramps and outcrops still cast through a depth map; the ground does not.
 ground.visible=false
 const [relief,sun]=bake(r,scene,size,28,.81)
 ground.visible=true
 const gates=gateShadows(courses)
 const axis=Float32Array.from({length:gridSize},(_,i)=>mesh.attributes.position.getX(i))
 const cover=apronCover(mesh.attributes.snow.array,axis,axis,(x,z)=>H.layers(x,z).depth)
 const horizon=horizonShadow(r,mesh,axis,H)
 // Until the skier attaches its snow field and powder map: untouched snow, no depth map.
 const emptyTrack=new T.DataTexture(new Uint8Array([128,0,0,0]),1,1,T.RGBAFormat)
 emptyTrack.needsUpdate=true
 const emptyPowder=new T.DataTexture(new Uint8Array([128,0,0,0]),1,1,T.RGBAFormat)
 emptyPowder.needsUpdate=true
 ground.material=new T.ShaderMaterial({
 uniforms:Object.fromEntries(Object.entries({occ,light,relief,sun,roots,rootFrame:new T.Vector3(0,0,64),
   gateShade:gates.texture,gateFrame:gates.frame,
   bermMap:emptyPowder,bermFrame:new T.Vector4(0,0,0,0),bermInfo:new T.Vector4(1,1,0,1),
   trackMap:emptyTrack,trackFrame:new T.Vector4(0,0,0,1),trackInfo:new T.Vector2(1,1),trackVP:new T.Matrix4(),
   powderMap:emptyPowder,powderFrame:new T.Vector4(0,0,0,1),
   coverMap:coverTexture(cover.grid,cover.w,cover.h),coverSize:new T.Vector2(cover.w,cover.h),
   coverX:new T.Vector4(1,-1,0,0),coverZ:new T.Vector4(1,-1,0,0),coverOn:1,
   rider:new T.Vector4(0,0,0,0),riderTime:0,
   horizon,horizonFrame:new T.Vector2(axis[0],axis.at(-1))}).map(([k,value])=>[k,{value}])),
 vertexShader:`attribute vec4 groom; varying vec4 piste;
 attribute float snow,glacier,shelter; varying float hollow; varying float frost;varying float cover;varying vec3 n,p;
 void main(){piste=groom;hollow=shelter;frost=glacier;cover=snow;n=normal;p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
 fragmentShader:`varying vec4 piste;
 varying float hollow;varying float frost;varying float cover;varying vec3 n,p;
 uniform sampler2D bermMap; uniform vec4 bermFrame,bermInfo;
 uniform sampler2D occ,relief,roots,gateShade,trackMap,powderMap,coverMap,horizon; uniform vec2 horizonFrame,trackInfo; uniform vec3 rootFrame; uniform vec4 gateFrame,trackFrame,powderFrame,coverX,coverZ; uniform mat4 trackVP;
 uniform vec2 coverSize; uniform float coverOn,riderTime; uniform vec4 rider; uniform mat4 light,sun;
 float hash(vec2 a){return fract(sin(dot(a,vec2(37.51,71.17)))*4567.89);}
 float noise2(vec2 v){vec2 i=floor(v),u=smoothstep(0.,1.,fract(v));return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}
 ${racePaint(runs,surface)}
 ${turnArcs(links,runs)}
 ${axisIndex(axis)}
 vec4 bspline(float t){float u=1.-t;return vec4(u*u*u,4.-6.*t*t+3.*t*t*t,1.+3.*t+3.*t*t-3.*t*t*t,t*t*t)/6.;}
 // Snow cover resampled as a smooth B-spline surface over the grid vertices,
 // its lookup warped by noise, so the rock edge curves naturally instead of
 // following triangles or grid rows.
 float coverAt(vec2 q){
  q+=.07*vec2(noise2(q*7.3)-.5,noise2(q*7.3+17.)-.5)+.025*vec2(noise2(q*23.)-.5,noise2(q*23.+5.)-.5);
  float ix=coverX.x>.5?coreIndex(q.x)-coverX.y:(q.x-coverX.z)/coverX.w;
  float iz=coverZ.x>.5?coreIndex(q.y)-coverZ.y:(q.y-coverZ.z)/coverZ.w;
  vec2 i=floor(vec2(ix,iz)),t=vec2(ix,iz)-i;
  vec4 wx=bspline(t.x),wz=bspline(t.y);
  float v=0.;
  for(int a=0;a<4;a++)for(int b=0;b<4;b++){
   vec2 c=clamp(i+vec2(float(a)-1.,float(b)-1.),vec2(0.),coverSize-1.);
   v+=wx[a]*wz[b]*texture2D(coverMap,(c+.5)/coverSize).r;
  }
  return max(v,0.)*${coverScale};
 }
 // Gradient of a varying across the ground plane, from screen derivatives.
 vec2 groundGradient(float f){
  vec2 a=dFdx(p.xz),b=dFdy(p.xz);
  float fx=dFdx(f),fy=dFdy(f),det=a.x*b.y-a.y*b.x;
  if(abs(det)<1e-14)return vec2(0.);
  return vec2(b.y*fx-a.y*fy,a.x*fy-b.x*fx)/det;
 }
 // Bedding, joints and veins in world space, shared by every bare face.
 vec3 rockFace(vec3 q,vec3 face,float recess,vec3 L){
  float along=q.x+.64*q.z;
  float layer=q.y+.24*q.x-.22*q.z+.024*sin(8.*along)+.009*sin(21.*along);
  float joint=along+.27*layer+.025*sin(17.*layer+along);
  float grain=noise2(vec2(along*159.,layer*84.));
  float plates=noise2(vec2(joint*5.,layer*10.+.24*grain));
  float sheets=noise2(vec2(along*9.,layer*61.+1.3*grain));
  float split=noise2(vec2(joint*12.+.19*sheets,layer*2.));
  float fault=smoothstep(.67,.88,split+.09*(plates-.5));
  float vein=smoothstep(.74,.92,noise2(vec2(4.*along,layer*24.+.25*grain)));
  float sunlit=clamp(.12+.72*dot(face,L)-.63*recess+.34*(plates-.5),0.,1.);
  vec3 cliff=mix(vec3(.17,.235,.335),vec3(.62,.579,.528),sunlit);
  cliff+=.12*(plates-.5)+.09*(sheets-.5)+.05*(grain-.5)-.11*fault-.075*vein;
  // Strata smear across flatter slabs; there, read blocks and cracks in plan.
  float cell=noise2(q.xz*26.),chip=noise2(q.xz*64.+3.),pits=noise2(q.xz*230.);
  float crack=1.-smoothstep(0.,.07,abs(noise2(q.xz*38.+1.4*cell)-.5));
  float hair=1.-smoothstep(0.,.05,abs(noise2(q.xz*96.-chip)-.5));
  float lit=clamp(.15+.72*dot(face,L)-.63*recess+.3*(cell-.5),0.,1.);
  vec3 slab=mix(vec3(.19,.25,.35),vec3(.61,.585,.55),lit)
    +.1*(cell-.5)+.07*(chip-.5)+.06*(pits-.5)-.13*crack-.07*hair;
  return mix(slab,cliff,1.-smoothstep(.5,.85,face.y));
 }
 // Tiller corduroy: lane tone and overlap seams carry at map scale, the ribs
 // themselves resolve up close with a lit and a shaded face.
 float corduroy(float u,float s,float laneW,float id,float footprint,float lat,float wobble){
  float pass=u/laneW+.023*wobble*sin(4.*s);
  float seam=1.-smoothstep(.012,.048+footprint*4.,abs(fract(pass+.5)-.5));
  float lane=(hash(vec2(floor(pass),floor(id+.5)))-.5)*.03;
  float far=1.-smoothstep(.015,.078,footprint);
  float P=.016,r=fract(u/P);
  float resolve=1.-smoothstep(P*.18,P*.5,footprint);
  float side=(lat<0.?-1.:1.)*max(abs(lat),.45);
  float rib=-.052*cos(6.2831853*r)*side+.014*sin(6.2831853*r);
  return (lane-.045*seam)*far+rib*resolve;
 }
 void main(){
 vec3 Ld=normalize(vec3(.90,.81,-.44));
 vec3 a=(light*vec4(p,1.)).xyz*.5+.5;
 vec3 b=(sun*vec4(p,1.)).xyz*.5+.5;
 float contact=0.,terrainShade=0.;
 // A wider, overlapping kernel keeps terrain shadows from tracing the
 // triangle edges of the mesh that cast them.
 for(int i=0;i<4;i++)for(int j=0;j<4;j++){
  vec2 d=(vec2(i,j)-1.5)/${size}.;
  float dy=150.*(a.z-texture2D(occ,a.xy+.7*d).r);
  contact+=smoothstep(.001,.012,dy)*(1.-smoothstep(.49,.68,dy))/16.;
  terrainShade+=smoothstep(.02,.1,150.*(b.z-texture2D(relief,b.xy+1.6*d).r))/16.;
 }
 if(max(abs(a.x-.5),abs(a.y-.5))>.5)contact=0.;
 terrainShade*=1.-smoothstep(22.,29.,max(abs(p.x),abs(p.z)));
 vec2 hq=(p.xz-horizonFrame.x)/(horizonFrame.y-horizonFrame.x);
 float edgeFade=1.-smoothstep(.45,.5,max(abs(hq.x-.5),abs(hq.y-.5)));
 terrainShade=max(terrainShade,texture2D(horizon,hq).r*edgeFade);
 float root=texture2D(roots,(p.xz-rootFrame.xy)/rootFrame.z+.5).r;
 vec3 faceN=normalize(cross(dFdx(p),dFdy(p)));
 vec3 N=normalize(n);
 float key=dot(N,Ld);
 float bright=smoothstep(-.36,.83,key)*(1.-.86*terrainShade);
 vec3 shade=mix(vec3(.24,.36,.56),vec3(.61,.73,.88),.31+.69*N.y);
 vec3 base=mix(shade,vec3(1.022,.993,.931),bright);
 vec3 rockN=N;
 vec3 rock=rockFace(p,rockN,hollow,Ld)*(1.-.3*terrainShade);
 float amount=smoothstep(1.0819,2.6819,length(p.xz));
 float snowCover=coverOn>.5?coverAt(p.xz):cover;
 float rim=.012*(noise2(p.xz*23.)-.5)+.003*(noise2(p.xz*61.)-.5);
 // Snow clings to benches and slides off faces: steep ground sheds it first.
 float steep=1.-smoothstep(.55,.9,N.y);
 // Ground a skier can stand on holds its snow: thin cover there is still snow, so bare rock is
 // left to faces, cliffs and outcrops and is not a flat patch to trip over.
 float c=snowCover+rim-.01*steep+.03*smoothstep(.6,.78,N.y);
 float bare=amount*(1.-smoothstep(.004,.014,c));
 // Powder caught on the flatter tops of the rock itself.
 float dusting=smoothstep(.8,.95,rockN.y+.15*(noise2(p.xz*21.)-.5))*(1.-steep);
 // Snow has thickness. Its rounded lip, just outside the rock, is lit or
 // shaded by the way it faces; where the sun is behind it, it shades the
 // band of rock just under it.
 vec2 toSnow=groundGradient(c);
 float facing=dot(toSnow/max(1e-6,length(toSnow)),normalize(Ld.xz));
 float lip=amount*smoothstep(.01,.017,c)*(1.-smoothstep(.017,.034,c));
 float under=bare*smoothstep(.002,.011,c);
 vec3 lipColor=mix(min(base*1.05,vec3(1.03)),base*vec3(.78,.85,.97),.5+.5*facing);
 base=mix(base,lipColor,lip*.85);
 vec3 rocky=rock*(1.-.4*under*clamp(facing+.25,0.,1.));
 rocky=mix(rocky,base,dusting*.8);
 base=mix(base,rocky,bare*.96);
 if(p.z < -30.56 && frost==0.){
 float patchWeight=smoothstep(30.58,31.23,-p.z)*smoothstep(-37.8,-36.85,p.z)*(1.-smoothstep(2.50,3.35,abs(p.x-4.5)));
 float exposed=1.-smoothstep(.001,.036,cover);
 vec3 cliff=rockFace(p,normalize(mix(N,faceN,.5)),hollow,Ld);
 float snowLight=smoothstep(-.52,.94,dot(N,Ld));
 vec3 powder=mix(vec3(.38,.56,.79),vec3(.994,.981,.945),snowLight*(1.-.38*hollow));
 base=mix(base,mix(powder,cliff,exposed),patchWeight);
 }
 if(frost>0.){
 float layer=p.y-.36*p.x+.016*sin(9.*p.z)+.009*sin(p.y*24.+p.x*6.);
 float along=p.z*.42-p.x*.91;
 float grain=noise2(vec2(along*282.,layer*62.));
 float sheets=noise2(vec2(along*7.,layer*115.+1.6*grain));
 float strata=.058*(sheets-.5)+.036*(grain-.5)-.092*smoothstep(.74,.98,noise2(vec2(along*4.,layer*29.+.22*grain)));
 vec3 iceN=normalize(mix(normalize(mix(N,faceN,.44)),n,.83));
 vec3 ice=mix(vec3(.30,.43,.60),vec3(.85,.91,.96),.47+.20*iceN.y+.33*key+.16*bright);
 base=mix(base,ice+strata,frost*(1.-smoothstep(.15,.67,iceN.y)));
 base+=frost*vec3(.92,1.,1.1)*(.187-.435*hollow);
 root*=1.-smoothstep(.01,.25,frost);
 }
 float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
 // Triangles that straddle two grooming frames interpolate nonsense
 // coordinates; leave them plain packed snow under the turning passes.
 float clean=(1.-smoothstep(.06,.2,fwidth(piste.y)))*(1.-smoothstep(.02,.12,abs(piste.w-floor(piste.w+.5))));
 vec4 turn=catTurn(p.xz);
 float managed=max(smoothstep(.02,.96,piste.z+.18*(noise2(p.xz*31.)-.5)*(1.-piste.z)*piste.z*4.),turn.z);
 root*=1.-smoothstep(.0,.23,max(piste.z,turn.z));
 // How deep the loose snow lies (powder.mjs). Deep snow is smooth, bright and
 // pillowed, lit on the sun side of each drift; thin snow is duller and
 // wind-rippled. Groomed runs, rock and ice are left alone.
 if(powderFrame.z>0.){
  vec2 pq=(p.xz-powderFrame.xy)*powderFrame.z;
  float pe=powderFrame.w;
  float deep=texture2D(powderMap,pq).r;
  vec2 pg=vec2(texture2D(powderMap,pq+vec2(pe,0.)).r-texture2D(powderMap,pq-vec2(pe,0.)).r,
               texture2D(powderMap,pq+vec2(0.,pe)).r-texture2D(powderMap,pq-vec2(0.,pe)).r);
  float open=(1.-bare)*(1.-managed)*(1.-smoothstep(0.,.3,frost))*step(abs(pq.x-.5),.5)*step(abs(pq.y-.5),.5);
  float soft=smoothstep(.28,.78,deep);
  float pillow=clamp(-dot(pg,normalize(Ld.xz))*5.,-1.,1.);
  vec2 wind=vec2(dot(p.xz,vec2(.8,.6)),dot(p.xz,vec2(-.6,.8)));
  float near=1.-smoothstep(.25,1.,length(fwidth(p.xz))*30.);
  float ripple=(noise2(vec2(wind.x*30.+2.*noise2(wind*3.),wind.y*5.))-.5)*near;
  base=mix(base,base*vec3(.94,.96,.99)+.04*ripple,open*(1.-soft)*.7);
  base=mix(base,min(base*1.03+.012,vec3(1.045,1.03,1.01)),open*soft);
  base+=open*(.35+.65*soft)*pillow*vec3(.075,.07,.055);
  fleck*=1.-.8*open*soft;
 }
 // The snow the skier has moved (snowfield.mjs): the surface's offset in
 // metres, how packed and how disturbed it is.
 float th=0.,tPack=0.,tRough=0.; vec2 tSlope=vec2(0.);
 float tw=1.-smoothstep(trackFrame.z-.6,trackFrame.z-.1,max(abs(p.x-trackFrame.x),abs(p.z-trackFrame.y)));
 if(tw>0.){
  vec2 tq=p.xz/(trackFrame.w*trackInfo.x);
  float te=1./trackInfo.x,tk=.6*255./127.;
  vec4 tc=texture2D(trackMap,tq);
  float hE=texture2D(trackMap,tq+vec2(te,0.)).r,hW=texture2D(trackMap,tq-vec2(te,0.)).r;
  float hS=texture2D(trackMap,tq+vec2(0.,te)).r,hN=texture2D(trackMap,tq-vec2(0.,te)).r;
  // Past a few texels to the pixel the walls of a track alias; let them fade to tone alone.
  float fine=1.-smoothstep(1.5,6.,length(fwidth(p.xz))/trackFrame.w);
  th=(tc.r-128./255.)*tk*tw;
  tSlope=vec2(hE-hW,hS-hN)*tk/(2.*trackFrame.w*trackInfo.y)*tw*fine;
  tPack=tc.g*tw; tRough=tc.b*tw;
 }
 // The snowcat's windrow along each run (berms.mjs) is snow that has been moved, like a ski's pile:
 // its slope joins the track's, so the one piece of code lights both and it stays part of the snow.
 float bermH=0.;
 if(bermFrame.z>0.){
  vec2 bq=(p.xz-bermFrame.xy)*bermFrame.zw;
  if(bq.x>0.&&bq.y>0.&&bq.x<1.&&bq.y<1.){
   vec2 be=1.5*bermInfo.xy;
   bermH=texture2D(bermMap,bq).r*bermInfo.z;
   tSlope+=1.7*vec2(texture2D(bermMap,bq+vec2(be.x,0.)).r-texture2D(bermMap,bq-vec2(be.x,0.)).r,
    texture2D(bermMap,bq+vec2(0.,be.y)).r-texture2D(bermMap,bq-vec2(0.,be.y)).r)*bermInfo.z/(3.*bermInfo.w);
  }
 }
 bool moguls=abs(piste.w-2.)<.25&&turn.z==0.;
 if(managed>0.&&!moguls){
  float walk=abs(piste.w-3.)<.25?1.:0.;
  vec2 g=groundGradient(piste.x);
  float lat=dot(g,Ld.xz)/max(1e-6,length(g));
  float marks=clean*corduroy(piste.x,piste.y,mix(.162,.13,walk),piste.w,fwidth(piste.x),lat,1.-walk);
  if(turn.z>0.){
   vec2 gt=groundGradient(turn.x);
   float latT=dot(gt,Ld.xz)/max(1e-6,length(gt));
   marks=mix(marks,corduroy(turn.x,turn.y,.13,7.,fwidth(turn.x),latT,0.),turn.z);
  }
  vec3 compact=mix(mix(shade,vec3(.80,.86,.94),.4),vec3(.965,.978,.99),bright)+marks;
  base=mix(base,compact,managed);
  fleck*=1.-.7*managed;
 }
 float touched=clamp(max(max(max(tRough,tPack),abs(th)*14.),smoothstep(0.,.005,bermH)),0.,1.)*(1.-bare);
 if(touched>.004){
  float tl=length(tSlope);
  if(tl>3.)tSlope*=3./tl;
  vec3 Nt=normalize(vec3(N.x-tSlope.x,N.y,N.z-tSlope.y));
  float lit=smoothstep(-.36,.83,dot(Nt,Ld))*(1.-.86*terrainShade);
  vec3 snowT=mix(mix(vec3(.24,.36,.56),vec3(.61,.73,.88),.31+.69*Nt.y),vec3(1.022,.993,.931),lit);
  // Packed snow is a little bluer and duller; the floor of a deep trench sees less sky.
  float sunk=smoothstep(0.,.3,-th);
  snowT=mix(snowT,snowT*vec3(.79,.865,.97),min(1.,.42*tPack+.45*sunk));
  // Thrown snow sits bright and loose on top.
  snowT+=.035*smoothstep(0.,.1,th)+.02*smoothstep(.012,.03,bermH);
  base=mix(base,snowT,touched);
  fleck*=1.-.6*tPack;
 }
 base=raceDye(base,piste);
 // Where the snow ahead of the skier climbs the way they are going, faint chevrons point up it:
 // a counter-slope, the face of a roller, a bank to jump off. They sit still on the snow and
 // a slow pulse runs up them. rider = (x, z, travel direction); all zero when nobody is skiing.
 if(rider.z!=0.||rider.w!=0.){
  vec2 rel=p.xz-rider.xy,up=-N.xz/max(.25,N.y);
  float climb=dot(up,rider.zw),dist=length(rel);
  float show=smoothstep(.1,.3,climb)*smoothstep(-.2,.25,dot(rel,rider.zw))*smoothstep(.12,.3,dist)*(1.-smoothstep(2.8,5.,dist))*(1.-bare);
  if(show>.01){
   vec2 g=normalize(up+vec2(1e-5)),q=p.xz/.17,f=fract(q)-.5;
   // Offset alternate rows so the marks do not line up into a grid.
   f.x=fract(q.x+.5*mod(floor(q.y),2.))-.5;
   float along=dot(f,g),across=dot(f,vec2(g.y,-g.x));
   float arm=abs(along-(.17-abs(across)*.95));
   float mark=(1.-smoothstep(.05,.095,arm))*(1.-smoothstep(.26,.32,abs(across)));
   float pulse=.7+.3*sin(6.2831853*(dot(p.xz,g)/.9-riderTime*.9));
   base=mix(base,vec3(.16,.4,.95),.62*show*mark*pulse);
  }
 }
 vec2 gq=(p.xz-gateFrame.xy)/max(gateFrame.zw,vec2(1e-6));
 float gate=gateFrame.z>0.&&gq.x>0.&&gq.y>0.&&gq.x<1.&&gq.y<1.?texture2D(gateShade,gq).r:0.;
 float sh=max(max(root,contact*.82),gate*.9);
 gl_FragColor=vec4(mix(base,vec3(.235,.38,.605),sh*(.55+.38*bright)*(1.+.44*fleck))+fleck*.031,1.);
 // A trench lowers the surface, so what sits in it is seen in it. A pile is only shaded: letting it raise the surface hid the skier's legs in turns.
 if(th<-.003){vec4 cq=trackVP*vec4(p.x,p.y+th/trackInfo.y,p.z,1.);gl_FragDepth=cq.z/cq.w*.5+.5;}
 else gl_FragDepth=gl_FragCoord.z;
 }`
 })
 stone.material=new T.ShaderMaterial({vertexShader:ground.material.vertexShader,fragmentShader:ground.material.fragmentShader,
   uniforms:{...ground.material.uniforms,coverOn:{value:0}}})
 ground.onBeforeRender=stone.onBeforeRender=(_r,_s,camera)=>ground.material.uniforms.trackVP.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
 // The snow cover the ground is drawn with, for the skier: the core's own per-vertex cover between
 // its grid lines, the height function's beyond. Under about 0.004 the ground shows as bare rock.
 const snowAttr=mesh.attributes.snow.array,nAxis=axis.length
 const axisAt=v=>{
  if(v<=axis[0])return 0
  if(v>=axis[nAxis-1])return nAxis-1
  let lo=0,hi=nAxis-1
  while(hi-lo>1){const mid=(lo+hi)>>1;if(axis[mid]<=v)lo=mid;else hi=mid}
  return lo+(v-axis[lo])/(axis[hi]-axis[lo])
 }
 // Smoothed exactly as the shader smooths it (a cubic B-spline over cover capped at coverScale), so
 // a lone bare vertex under a tree is not rock here either.
 const bs=t=>[(1-t)**3/6,(3*t**3-6*t*t+4)/6,(-3*t**3+3*t*t+3*t+1)/6,t**3/6]
 const coverAtJS=(x,z)=>{
  if(x<axis[0]||x>axis[nAxis-1]||z<axis[0]||z>axis[nAxis-1])return Math.min(coverScale,H.layers(x,z).depth)
  const fx=axisAt(x),fz=axisAt(z),i=Math.floor(fx),j=Math.floor(fz),wx=bs(fx-i),wz=bs(fz-j)
  let v=0
  for(let a=0;a<4;a++)for(let b=0;b<4;b++){
   const ci=Math.min(nAxis-1,Math.max(0,i+a-1)),cj=Math.min(nAxis-1,Math.max(0,j+b-1))
   v+=wx[a]*wz[b]*Math.min(coverScale,Math.max(0,snowAttr[cj*nAxis+ci]))
  }
  return v
 }
 // The windrow along each groomed run. Not on the mogul run, not across another run or a kicker's in-run.
 const cut=runs.filter(run=>run.id!==2)
 const onDeck=(x,z)=>ramps.some(site=>{const d=deckAt(site,x,z,0);return d&&(d.lane>.02||d.blend>.02)})
 const berms=buildBerms(cut,surface,(x,z,run)=>!onDeck(x,z)&&!onRun(runs.concat(links).filter(r=>r!==run),x,z,.05))
 const windrow=bermTexture(berms)
 ground.material.uniforms.bermMap.value=windrow.texture
 ground.material.uniforms.bermFrame.value=windrow.frame
 ground.material.uniforms.bermInfo.value=windrow.info
 // Things lying in the open snow: buried tree tops, branches, brush, logs (debris.mjs).
 const managed=runs.concat(links)
 const posts=routes.flat()
 const debris=debrisSites(surface,coverAtJS,(x,z)=>onRun(managed,x,z,.14)||onDeck(x,z)||inIce(x,z,chute)||resort.ponds.inside(x,z,.15)
   ||cabins.some(([u,v])=>Math.hypot(x-u,z-v)<.5)||posts.some(p=>Math.hypot(x-p.x,z-p.z)<.3)||guards.some(([u,v])=>Math.hypot(x-u,z-v)<.6),
   {reach:Math.min(24,axis.at(-1)-1,-axis[0]-1)})
 scene.add(debrisMeshes(debris.items))
 // What stands on the mountain, for the skier to run into (solids.mjs).
 // Race gates are not in that grid: they fold (gates.mjs).
 const structures={objects:assets.children.slice(),soft:resort.soft,skip:[...chairs,...resort.skip,...courses],gates:courses,ropes:resort.ropes}
 // Lakes, animal tracks and the night are drawn but never stood on, hit or baked into the shadows.
 for(const m of resort.tarns.userData.materials){
  m.uniforms.horizon.value=horizon
  m.uniforms.horizonFrame.value.set(axis[0],axis.at(-1),1)
 }
 const night=nightLights(resort.lamps,surface,cabins.map(([x,z])=>[x,surface(x,z)+.045,z]))
 scene.add(resort.tarns,resort.tracks,night)
 const features={
  at:(x,z)=>resort.park?.onBox(x,z)?'box':resort.ponds.at(x,z),
  exit:resort.ponds.exit,
  ponds:resort.ponds.sites.map(({x,z})=>({x,z})),
  parks:resort.park?.entries??[],
  // On a cliff, its bench or the landing under it.
  cliff:(x,z)=>onCliff(cliffs,x,z,.2),
  // Each cliff, from where its run-in starts.
  cliffs:cliffs.map(c=>({x:c.x-2.4*c.dx,z:c.z-2.4*c.dz,heading:Math.atan2(c.dx,c.dz),drop:c.drop})),
 }
 const tick=t=>{animate(t);resort.tarns.userData.tick(t)}
 const key=new T.DirectionalLight(0xfff3de,2.16)
 key.position.set(.9,.81,-.44)
 scene.add(new T.HemisphereLight(0xe0efff,0x9bb7d7,1.65),key,...assets.children.slice())
 return {surface,ground,trees,animate:tick,landmarks,runs,links,ramps,structures,cover:coverAtJS,berm:berms.heightAt,tips:debris.tips,features,setTime:night.userData.setTime,roamLights:night.userData.roam,lampLevel:night.userData.lamps}
}
