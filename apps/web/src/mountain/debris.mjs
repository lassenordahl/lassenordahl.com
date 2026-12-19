// What pokes out of the snow between the trees: the tops of buried spruce,
// dead branches, bare willow brush, a fallen log under its cap of snow. None
// of it is solid to a skier; it is there so open snow is not empty, and so
// speed and slope read against things that stand still.
//
// Painted like the cabins: every piece is a handful of loaded brush strokes
// (pigment.mjs), a few variants each, set out as instanced meshes. The buried
// tops are real trees from the forest's own batches, sunk to their crowns.
import * as T from 'three'
import {brush} from './pigment.mjs'
import {treeSite} from './trees.mjs'

const bark=[0x4b3832,0x5c4334,0x6b4c36,0x43363a]
const willow=[0x8a4a2e,0xa35a34,0x70402c,0x94503a]
const snowLit=[0xfffaf0,0xfff6e2,0xf6f1e4],snowShade=[0xa9c3e9,0x96b3dc]

function rng(seed){
 return ()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
}
function painted(seed,draw){
 const rand=rng(seed),pos=[],rgb=[],indices=[]
 const jitter=a=>(2*rand()-1)*a,choose=a=>a[Math.floor(rand()*a.length)]
 draw(brush(jitter,pos,rgb,indices),rand,jitter,choose)
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
 g.setIndex(indices)
 return g
}
// A leaning dead branch with a couple of twigs. Sizes are mountain units: .075 is a metre.
const stick=seed=>painted(seed,(mark,rand,jitter,choose)=>{
 const lean=[jitter(.03),.05+.04*rand(),jitter(.03)]
 const ink=choose(bark)
 mark([0,-.012,0],lean,[1,0,0],.0042,.0038,ink,.75)
 for(let i=0;i<2+Math.floor(rand()*2);i++){
  const t=.35+.5*rand(),from=lean.map(v=>v*t)
  mark(from,[from[0]+jitter(.03),from[1]+.012+.02*rand(),from[2]+jitter(.03)],[0,0,1],.0022,.002,choose(bark),.85)
 }
 if(rand()<.6)mark([lean[0]*.42,lean[1]*.42+.004,lean[2]*.42],[lean[0]*.62,lean[1]*.62+.004,lean[2]*.62],[0,1,0],.0045,.0022,choose(snowLit),.6)
})
// Bare willow: a fan of thin red-brown stems.
const shrub=seed=>painted(seed,(mark,rand,jitter,choose)=>{
 const n=5+Math.floor(rand()*4)
 for(let i=0;i<n;i++){
  const a=2*Math.PI*(i+rand()*.6)/n,r=.012+.028*rand(),h=.03+.035*rand()
  const tip=[r*Math.cos(a),h,r*Math.sin(a)]
  mark([jitter(.006),-.01,jitter(.006)],tip,[Math.sin(a),0,-Math.cos(a)],.0024,.0022,choose(willow),.8)
  if(rand()<.5)mark(tip.map(v=>v*.6),[tip[0]*.6+jitter(.014),tip[1]*.6+.014,tip[2]*.6+jitter(.014)],[1,0,0],.0015,.0014,choose(willow),.9)
 }
 mark([-.012,.003,0],[.012,.004,jitter(.01)],[0,1,0],.012,.004,choose(snowLit),.5)
})
// A fallen log, half drifted in, snow lying along its top.
const log=seed=>painted(seed,(mark,rand,jitter,choose)=>{
 const l=.035+.03*rand(),tilt=jitter(.01),r=.006+.003*rand()
 mark([-l,.002-tilt,0],[l,.006+tilt,jitter(.01)],[0,0,1],r,r*.9,choose(bark),.3)
 mark([-l*.8,.002-tilt*.8+r*.85,0],[l*.72,.006+tilt*.72+r*.85,0],[0,1,0],r*.95,r*.45,choose(snowLit),.45)
 mark([-l*.7,.002+r*.2,r*.8],[l*.6,.005+r*.2,r*.8],[0,1,0],r*.4,r*.3,choose(snowShade),.6)
 const a=l*(rand()<.5?-.3:.4)
 mark([a,.006,0],[a+jitter(.012),.03+.02*rand(),jitter(.015)],[1,0,0],.003,.0028,choose(bark),.8)
})
const KINDS={stick:[stick,5,.0],shrub:[shrub,4,.0],log:[log,3,.0]}

function hash(x,z,k){
 const n=Math.sin(x*91.7+z*127.3+k*17.31)*43758.5453
 return n-Math.floor(n)
}

/**
 * Choose where things lie. `surface(x, z)` is the ground, `cover(x, z)` its snow (0 to .08),
 * `closed(x, z)` true where nothing may be put (runs, buildings, kickers, ice).
 * Returns {tips: tree sites for the forest batches (marked debris), items: [{kind, variant, x, y, z, dx, dz, yaw, scale}]}.
 */
export function debrisSites(surface,cover,closed,{reach=24,cell=.3}={}){
 const tips=[],items=[]
 const n=Math.floor(reach/cell)
 for(let j=-n;j<n;j++)for(let i=-n;i<n;i++){
  const x=(i+.15+.7*hash(i,j,1))*cell,z=(j+.15+.7*hash(i,j,2))*cell
  if(Math.hypot(x,z)<1.4)continue
  // In drifts: thick in some places, none in others.
  const drift=.5+.25*Math.sin(.83*x+Math.cos(.61*z))+.25*Math.sin(1.37*z-.7*x+2.)
  if(hash(i,j,3)>.05+.42*drift*drift)continue
  if(cover(x,z)<.03||closed(x,z))continue
  const e=.07,y=surface(x,z)
  const dx=(surface(x+e,z)-surface(x-e,z))/(2*e),dz=(surface(x,z+e)-surface(x,z-e))/(2*e)
  if(Math.hypot(dx,dz)>1.15)continue
  const pick=hash(i,j,4),u=hash(i,j,5),yaw=2*Math.PI*hash(i,j,6)
  if(pick<.4){
   // A spruce drifted in to its top third.
   const light=Math.min(1,.4+.55*Math.max(0,(-.9*dx+.81+.44*dz)/Math.hypot(dx,1,dz)))
   const site=treeSite(x,y,z,.3,yaw,light,dx,dz)
   if(site.form==='larch')site.form='young'
   site.h=.24+.14*u
   site.sink=.42+.22*hash(i,j,7)
   site.debris=true
   tips.push(site)
  }else{
   const kind=pick<.72?'stick':pick<.9?'shrub':'log'
   items.push({kind,variant:Math.floor(hash(i,j,8)*KINDS[kind][1]),x,y,z,dx,dz,yaw,scale:.75+.7*u})
  }
 }
 return {tips,items}
}

/** The instanced meshes for `items`, and a soft shadow under each. */
export function debrisMeshes(items){
 const group=new T.Group()
 group.name='debris'
 const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false})
 const M=new T.Matrix4(),shear=new T.Matrix4(),S=new T.Vector3()
 const place=(mesh,k,{x,y,z,dx,dz,yaw,scale},sy=1)=>{
  // Stand upright, with the foot following the slope.
  M.makeRotationY(yaw).scale(S.set(scale,scale*sy,scale))
  shear.set(1,0,0,0, dx,1,dz,0, 0,0,1,0, 0,0,0,1)
  mesh.setMatrixAt(k,M.premultiply(shear).setPosition(x,y,z))
 }
 for(const [kind,[make,variants]] of Object.entries(KINDS)){
  for(let v=0;v<variants;v++){
   const list=items.filter(it=>it.kind===kind&&it.variant===v)
   if(!list.length)continue
   const mesh=new T.InstancedMesh(make(1000*(v+1)+kind.length),material,list.length)
   list.forEach((it,k)=>place(mesh,k,it))
   mesh.name='debris/'+kind+'/'+v
   mesh.frustumCulled=false
   group.add(mesh)
  }
 }
 // Shadows: one blue wash under each piece, thrown away from the sun (the light comes from +x, -z).
 const blob=new T.BufferGeometry(),pos=[0,0,0],index=[],steps=10
 for(let i=0;i<steps;i++){
  const a=2*Math.PI*i/steps
  pos.push(.03*Math.cos(a)-.016,0,.017*Math.sin(a)+.008)
  index.push(0,1+i,1+(i+1)%steps)
 }
 blob.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 blob.setIndex(index)
 const wash=new T.ShaderMaterial({
  transparent:true,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
  vertexShader:`varying float d;void main(){d=position.x==0.&&position.z==0.?0.:1.;
   gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}`,
  fragmentShader:`varying float d;void main(){gl_FragColor=vec4(.235,.38,.605,.42*(1.-smoothstep(.35,1.,d)));}`
 })
 const shadows=new T.InstancedMesh(blob,wash,items.length)
 // The wash keeps its direction: only its size follows the piece.
 items.forEach((it,k)=>place(shadows,k,{...it,yaw:.46,scale:it.scale*(it.kind==='log'?1.5:1)}))
 shadows.name='debris/shadows'
 shadows.frustumCulled=false
 group.add(shadows)
 return group
}
