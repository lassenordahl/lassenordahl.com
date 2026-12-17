import {winter} from './winter.mjs'
import {forestSites,guardSites,liftPlan} from './placements.mjs'
import {seedRuns} from './seed-runs.mjs'
import {seedCabins} from './seed-cabins.mjs'
import {plantCore,contacts} from './trees.mjs'
import {coreRamps,rampMesh} from './ramps.mjs'
import {incise} from './chute.mjs'
import {gradeCatwalks} from './catwalks.mjs'
import {shapeMoguls} from './moguls.mjs'
import {raceCourse,racePaint} from './race.mjs'
import {snowcat} from './snowcat.mjs'
import {gradeRuns,onRun} from './groom.mjs'
import {shapeWindLip} from './wind-lip.mjs'
import {settle,outcrops} from './benches.mjs'
import * as T from 'three'
import {lifts,fitSupports} from './lifts.mjs'
import {cabin} from './pigment.mjs'
import {guardGroups,originalGuards} from './guard.mjs'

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
 const runs=gradeRuns(g,h,original?undefined:seedRuns(h,seed,blocked))
 const links=gradeCatwalks(g,h,runs)
 const managed=runs.concat(links)
 const excluded=(x,z,pad)=>onRun(managed,x,z,pad)
 const {mesh,surface:carved}=incise(g,h,chute)
 const surface=shapeMoguls(mesh,runs,carved)
 for(const route of routes)for(const p of route)p.y=surface(p.x,p.z)
 if(!original)fitSupports(routes,surface)
 const reserved=(x,z,pad)=>blocked(x,z,pad)||excluded(x,z,pad)
 const cabins=original?await load('huts.json'):seedCabins(surface,routes,seed,reserved)
 const structures=(x,z,pad)=>reserved(x,z,pad)||cabins.some(([u,v])=>Math.hypot(x-u,z-v)<.34+pad)
 const guards=original?originalGuards:guardSites(surface,seed,structures)
 const occupied=(x,z,pad)=>structures(x,z,pad)||guards.some(([u,v])=>Math.hypot(x-u,z-v)<.52+pad)
 const candidates=original?await load('clear.json'):forestSites(g,seed,occupied)
 const trees=plantCore(candidates,surface,excluded,chute)
 const roots=contacts(trees)
 const ramps=coreRamps(g,candidates,routes,cabins,(x,z)=>original?excluded(x,z,.22):occupied(x,z,.22),{lip,chute,guards})
 const {group,animate,chairs}=lifts(surface,seed,routes)
 const assets=new T.Scene()
 const courses=runs.slice(0,2).map(run=>raceCourse(surface,run))
 assets.add(group,...guardGroups(surface,excluded,guards),snowcat(surface,runs),...courses)
 for(const [x,z,yaw,variant] of cabins)assets.add(cabin(surface,x,z,yaw,variant))
 const landmarks={Course:runs[0].at(3),Moguls:mesh.userData.moguls,
   Ramp:ramps.reduce((a,b)=>!a||Math.hypot(b.x,b.z)<Math.hypot(a.x,a.z)?b:a,null),
   Catwalk:links[0]?.at(links[0].length/2),Chute:site(3),Lip:lip,Lifts:routes.at(-1)?.[0],Powder:site(2)}
 return {h,surface,mesh,runs,links,trees,roots,assets,chairs,animate,routes,ramps,guards,cabins,courses,landmarks}
}

export async function build(r,scene,g,seed=178){
 const {h,surface,mesh,runs,trees,roots,assets,chairs,animate,routes,ramps,landmarks}=
   await prepareWorld(g,seed,file=>fetch(file).then(r=>r.json()))
 const size=Math.min(r.capabilities.maxTextureSize,2048)
 // Only fixed structures belong in the baked shadow map.
 chairs.forEach(seat=>seat.visible=false)
 const [occ,light]=bake(r,assets,size,13,2.2)
 chairs.forEach(seat=>seat.visible=true)
 const ground=new T.Mesh(mesh,new T.MeshBasicMaterial())
 const stone=new T.Mesh(outcrops(h,routes),ground.material)
 stone.geometry.setAttribute('groom',new T.BufferAttribute(new Float32Array(stone.geometry.attributes.position.count*4),4))
 scene.add(ground,stone)
 if(ramps.length)scene.add(rampMesh(g,ramps,true))
 const [relief,sun]=bake(r,scene,size,28,.81)
 ground.material=new T.ShaderMaterial({
 uniforms:Object.fromEntries(Object.entries({occ,light,relief,sun,roots,rootFrame:new T.Vector3(0,0,64)}).map(([k,value])=>[k,{value}])),
 vertexShader:`attribute vec4 groom; varying vec4 piste;
 attribute float snow,glacier,shelter; varying float hollow; varying float frost;varying float cover;varying vec3 n,p;
 void main(){piste=groom;hollow=shelter;frost=glacier;cover=snow;n=normal;p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
 fragmentShader:`varying vec4 piste;
 varying float hollow;varying float frost;varying float cover;varying vec3 n,p;
 uniform sampler2D occ,relief,roots; uniform vec3 rootFrame; uniform mat4 light,sun;
 float hash(vec2 a){return fract(sin(dot(a,vec2(37.51,71.17)))*4567.89);}
 float noise2(vec2 v){vec2 i=floor(v),u=smoothstep(0.,1.,fract(v));return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}
 ${racePaint(runs,surface)}
 void main(){
 vec3 a=(light*vec4(p,1.)).xyz*.5+.5;
 vec3 b=(sun*vec4(p,1.)).xyz*.5+.5;
 float contact=0.,terrainShade=0.;
 for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
  vec2 d=vec2(i,j)/${size}.;
  float dy=150.*(a.z-texture2D(occ,a.xy+d).r);
  contact+=smoothstep(.001,.012,dy)*(1.-smoothstep(.49,.68,dy))/9.;
  terrainShade+=smoothstep(.025,.085,150.*(b.z-texture2D(relief,b.xy+d).r))/9.;
 }
 if(max(abs(a.x-.5),abs(a.y-.5))>.5)contact=0.;
 terrainShade*=1.-smoothstep(22.,29.,max(abs(p.x),abs(p.z)));
 float root=texture2D(roots,(p.xz-rootFrame.xy)/rootFrame.z+.5).r;
 vec3 N=normalize(mix(normalize(n),normalize(cross(dFdx(p),dFdy(p))),.44));
 float key=dot(N,normalize(vec3(.90,.81,-.44)));
 float bright=smoothstep(-.36,.83,key)*(1.-.86*terrainShade);
 vec3 shade=mix(vec3(.24,.36,.56),vec3(.61,.73,.88),.31+.69*N.y);
 vec3 base=mix(shade,vec3(1.022,.993,.931),bright);
 vec3 rock=mix(vec3(.22,.28,.36),vec3(.58,.58,.57),bright);
 float amount=smoothstep(1.0819,2.6819,length(p.xz));
 base=mix(base,rock,amount*(1.-smoothstep(0.,.025,cover))*.86);
 if(p.z < -30.56 && frost==0.){
 float patchWeight=smoothstep(30.58,31.23,-p.z)*smoothstep(-37.8,-36.85,p.z)*(1.-smoothstep(2.50,3.35,abs(p.x-4.5)));
 float exposed=1.-smoothstep(.001,.036,cover);
 float along=p.x+.64*p.z;
 float layer=p.y+.24*p.x-.22*p.z+.024*sin(8.*along)+.009*sin(21.*along);
 float joint=along+.27*layer+.025*sin(17.*layer+along);
 float grain=noise2(vec2(along*159.,layer*84.));
 float plates=noise2(vec2(joint*5.,layer*10.+.24*grain));
 float sheets=noise2(vec2(along*9.,layer*61.+1.3*grain));
 float split=noise2(vec2(joint*12.+.19*sheets,layer*2.));
 float fault=smoothstep(.67,.88,split+.09*(plates-.5));
 float vein=smoothstep(.74,.92,noise2(vec2(4.*along,layer*24.+.25*grain)));
 float face=dot(normalize(cross(dFdx(p),dFdy(p))),normalize(vec3(.90,.81,-.44)));
 float sunlit=clamp(.12+.72*face-.63*hollow+.34*(plates-.5),0.,1.);
 vec3 cliff=mix(vec3(.145,.21,.32),vec3(.62,.579,.528),sunlit);
 cliff+=.12*(plates-.5)+.105*(sheets-.5)+.067*(grain-.5)-.125*fault-.086*vein;
 float snowLight=smoothstep(-.52,.94,dot(normalize(n),normalize(vec3(.90,.81,-.44))));
 vec3 powder=mix(vec3(.38,.56,.79),vec3(.994,.981,.945),snowLight*(1.-.38*hollow));
 base=mix(base,mix(powder,cliff,exposed),patchWeight);
 }
 if(frost>0.){
 float layer=p.y-.36*p.x+.016*sin(9.*p.z)+.009*sin(p.y*24.+p.x*6.);
 float along=p.z*.42-p.x*.91;
 float grain=noise2(vec2(along*282.,layer*62.));
 float sheets=noise2(vec2(along*7.,layer*115.+1.6*grain));
 float strata=.058*(sheets-.5)+.036*(grain-.5)-.092*smoothstep(.74,.98,noise2(vec2(along*4.,layer*29.+.22*grain)));
 N=normalize(mix(N,n,.83));
 vec3 ice=mix(vec3(.30,.43,.60),vec3(.85,.91,.96),.47+.20*N.y+.33*key+.16*bright);
 base=mix(base,ice+strata,frost*(1.-smoothstep(.15,.67,N.y)));
 base+=frost*vec3(.92,1.,1.1)*(.187-.435*hollow);
 root*=1.-smoothstep(.01,.25,frost);
 }
 float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
 // Resolve individual ribs only up close; broader overlapping tiller passes
 // survive at map scale. Neither is a second surface above the snow.
 float footprint=fwidth(piste.x);
 float managed=smoothstep(.02,.96,piste.z);
 root*=1.-smoothstep(.0,.23,piste.z);
 if(managed>0. && abs(piste.w-2.)>.25){
  float pass=piste.x/.162+.023*sin(4.*piste.y);
  float seam=1.-smoothstep(.012,.048+footprint*4.,abs(fract(pass+.5)-.5));
  float lane=(hash(vec2(floor(pass),floor(piste.w+.5)))-.5)*.032;
  float rib=cos(6.2831853*piste.x/.008)*(1.-smoothstep(.0015,.004,footprint));
  float marks=(lane-.064*seam)*(1.-smoothstep(.015,.078,footprint))+.065*rib;
  vec3 compact=mix(shade,vec3(.955,.976,.988),bright)+marks;
  base=mix(base,compact,managed);
  fleck*=1.-.7*managed;
 }
 base=raceDye(base,piste);
 float sh=max(root,contact*.82);
 gl_FragColor=vec4(mix(base,vec3(.235,.38,.605),sh*(.55+.38*bright)*(1.+.44*fleck))+fleck*.031,1.);
 }`
 })
 stone.material=ground.material
 const key=new T.DirectionalLight(0xfff3de,2.16)
 key.position.set(.9,.81,-.44)
 scene.add(new T.HemisphereLight(0xe0efff,0x9bb7d7,1.65),key,...assets.children.slice())
 return {surface,ground,trees,animate,landmarks}
}
