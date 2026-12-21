import {BufferAttribute,CatmullRomCurve3,Vector3} from 'three'

const clamp=t=>Math.max(0,Math.min(1,t))
const ease=t=>clamp(t)**2*(3-2*clamp(t))
const mix=(a,b,t)=>a+(b-a)*t
const INSET=.03 // about 40 cm

// Arc distance in the ground plane, so gates and tiller passes share one frame.
export function makeRun(id,points,width=.465){
 const curve=new CatmullRomCurve3(points.map(([x,z])=>new Vector3(x,0,z)))
 const length=curve.getLength()
 function at(s){
  const t=clamp(s/length),{x,z}=curve.getPointAt(t)
  const {x:dx,z:dz}=curve.getTangentAt(t)
  // Here and there a piste opens out into a wide apron, half as wide again or more, then necks back
  // down: one or two a run, at places that differ from run to run. Not at either end, where it meets others.
  const swell=Math.max(0,Math.sin(.4*s+id*2.3)-.5)/.5
  const apron=.95*swell*swell*(3-2*swell)*ease(s/2.5)*ease((length-s)/3)
  const halfWidth=width*(1+.08*Math.sin(1.63*s+id)+.035*Math.cos(3*s)+apron)
  const weight=ease(s)*ease((length-s)/1.8)
  return {x,z,dx,dz,halfWidth,weight}
 }
 return {id,length,at,points,width}
}

// Survey lines around the shoulders of the original seed 178 bowl.
export function planRuns(){
 return [
  makeRun(0,[[.13,6.29],[.33,7.62],[1.71,9.2],[1.68,11.81],[2.47,13.98],[2.36,16.47]]),
  makeRun(1,[[3.63,4.03],[4.19,6.29],[5.25,9.01],[5.18,10.75],[6.19,12.41],[7.02,14.22]]),
  makeRun(2,[[4.25,-1.42],[6.98,-1.76],[9.23,-3.29],[11.97,-3.18],[14.4,-4.85],[15.99,-5.17]])
 ]
}

const samples=new WeakMap()
function stations(run){
 if(!samples.has(run)){
  const n=Math.ceil(run.length/.08)
  samples.set(run,Array.from({length:n+1},(_,i)=>{
   const s=i*run.length/n
   return {...run.at(s),s}
  }))
 }
 return samples.get(run)
}

export function onRun(runs,x,z,padding=0){
 return runs.some(run=>stations(run).some(p=>p.weight>0 &&
  (x-p.x)**2+(z-p.z)**2<(p.halfWidth+padding)**2))
}

function profile(run,h){
 const line=stations(run)
 // Suppress small rolls but retain the changing pitch of the face.
 const bed=line.map(({x,z,dx,dz})=>
  (2*h(x,z)+h(x+.31*dz,z-.31*dx)+h(x-.31*dz,z+.31*dx))/4)
 const smooth=line.map((p,i)=>{
  let y=0,sum=0
  for(let j=Math.max(0,i-12);j<=Math.min(i+12,line.length-1);j++){
   const w=Math.exp(-(((j-i)/6)**2))
   y+=w*bed[j]
   sum+=w
  }
  return {...p,y:y/sum}
 })
 for(let i=1;i<smooth.length;i++){
  const a=smooth[i-1],b=smooth[i]
  b.y=Math.min(b.y,a.y-.13*(b.s-a.s))
 }
 return smooth
}

function shape(g,profiles){
 const {position:p,snow}=g.attributes
 const groom=new BufferAttribute(new Float32Array(p.count*4),4)
 g.setAttribute('groom',groom)
 for(const {id,line} of profiles){
  const xs=line.map(a=>a.x),zs=line.map(a=>a.z)
  const x0=Math.min(...xs)-1.2,x1=Math.max(...xs)+1.2
  const z0=Math.min(...zs)-1.2,z1=Math.max(...zs)+1.2
  for(let i=0;i<p.count;i++){
   const x=p.getX(i),z=p.getZ(i)
   if(x<x0||x>x1||z<z0||z>z1)continue
   let best=1.44,segment=0,t=0
   for(let j=1;j<line.length;j++){
    const a=line[j-1],b=line[j]
    if(Math.abs(x-a.x)>1.3||Math.abs(z-a.z)>1.3)continue
    const dx=b.x-a.x,dz=b.z-a.z
    const u=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz))
    const d=(x-a.x-u*dx)**2+(z-a.z-u*dz)**2
    if(d<best){best=d;segment=j;t=u}
   }
   if(!segment)continue
   const a=line[segment-1],b=line[segment]
   const s=mix(a.s,b.s,t),w=mix(a.weight,b.weight,t)
   const across=Math.sign((x-a.x)*a.dz-(z-a.z)*a.dx)*Math.sqrt(best)
   const edge=Math.abs(across)-mix(a.halfWidth,b.halfWidth,t)
   const cut=w*(1-ease(edge/.52))
   const pack=w*(1-ease((edge+.05)/.13))
   groom.setXYZW(i,across,s,pack,id)
   if(!cut)continue
   const bed=mix(a.y,b.y,t)-.016*across**2
   // The cat cuts the run a little into the slope: the bed sits below the snow either side,
   // behind a short bank at its edge (the windrow on top of that bank is berms.mjs).
   p.setY(i,mix(p.getY(i),bed,cut)-INSET*w*(1-ease((edge+.02)/.13)))
   snow.setX(i,Math.max(snow.getX(i),.052*cut))
  }
 }
}

export function gradeRuns(g,h,runs=planRuns(h)){
 shape(g,runs.map(run=>({id:run.id,line:profile(run,h)})))
 g.computeVertexNormals()
 return runs
}

// One district spans multiple streamed tiles. Sample the whole fall line from
// the procedural source, never from the partial mesh or its loading order.
function district(h,i,j){
 const x=i*22,z=j*22,r=Math.hypot(x,z)
 if(Math.max(Math.abs(i),Math.abs(j))<2||(i===0&&j===-2))return []
 const seed=Math.imul(i,73856093)^Math.imul(j,19349663)^((h.seed??178)-178)
 if((seed>>>0)%5>3)return [] // four districts in five are groomed
 const profiles=[]
 // Two lanes either side of the district's fall line. Each is tried at nearly the whole depth of the
 // district, so one run hands on to the next down the mountain, then at the shorter length that fits more ground.
 for(const [side,off] of [[-1,1.7],[1,1.7],[-1,5.6],[1,5.6]])for(const [count,mid] of [[10,4.5],[7,3]]){
  const points=Array.from({length:count},(_,k)=>{
   const along=(k-mid)*2.15
   const cross=side*off+.64*Math.sin(1.48*k+(seed%37)+side*.35+(off>3?off:0))
   return [x+(x*along+z*cross)/r,z+(z*along-x*cross)/r]
  })
  const run=makeRun((side<0)===(off<3)?4:5,points,.51)
  const probe=points.map(([x,z])=>h(x,z))
  if(probe.some((y,k)=>k&&(probe[k-1]-y<.2||probe[k-1]-y>2.55)))continue
  const line=profile(run,h)
  if(line.some(({x,z,y,dx,dz},k)=>k%4===0&&
   [-.48,0,.48].some(u=>Math.abs(h(x+u*dz,z-u*dx)-y)>.65)))continue
  profiles.push({id:run.id,line,marks:furnish(line,seed+side*7+Math.round(off))})
  break
 }
 return profiles
}

// Things built into an outer run, so the far mountain is not only corduroy: step-down kickers, benches
// that end in a drop, and sets of rollers, every fifty metres or so down each run. They are shaped into
// the run's own height profile, so the tile meshes and the skier's ground both get them from one place.
// Each station also learns how `built` the snow under it is (0..1): built snow is ridden exactly as shaped.
// Returns where they are, for the signposts: [{kind, x, y, z}].
const BUILT=[
 {kind:'Kicker',rise:.13,approach:1.3,fall:.26},
 {kind:'Rollers',rise:.04,approach:2.7,fall:.1},
 {kind:'Drop',rise:.27,approach:2.3,fall:.32},
 {kind:'Kicker',rise:.16,approach:1.6,fall:.28},
 {kind:'Knoll',rise:.2,approach:1.1,fall:.5},
 {kind:'Kicker',rise:.2,approach:1.9,fall:.3},
]
function furnish(line,seed){
 const marks=[],length=line[line.length-1].s
 const rand=k=>{const v=Math.sin((seed%9973)*12.9898+k*78.233)*43758.5453;return v-Math.floor(v)}
 const lift=new Float32Array(line.length),built=new Float32Array(line.length)
 for(let s0=3.4+rand(0)*1.5,n=1;s0<length-3.2;s0+=2.7+rand(n)*1.4,n++){
  const {kind,rise,approach,fall}=BUILT[Math.floor(rand(n+40)*BUILT.length)]
  let at=null
  for(let i=0;i<line.length;i++){
   const d=line[i].s-s0
   if(d<-approach-.4||d>fall+.4)continue
   let y=0
   if(d>=-approach&&d<=0){
    const e=(d+approach)/approach
    // A kicker steepens to its lip; a bench levels off before it falls away; rollers come three in a row.
    y=kind==='Rollers'?rise*.5*(1-Math.cos(6*Math.PI*e)):kind==='Drop'||kind==='Knoll'?rise*e*e*(3-2*e):rise*e*e
   }else if(d>0&&d<fall)y=kind==='Rollers'?0:rise*(1-ease(d/fall))
   lift[i]=Math.max(lift[i],y)
   built[i]=Math.max(built[i],ease((d+approach+.4)/.4)*ease((fall+.4-d)/.4))
   if(!at&&d>=0)at=line[i]
  }
  if(at)marks.push({kind,x:at.x,z:at.z,y:at.y+rise,weight:1})
 }
 for(let i=0;i<line.length;i++){line[i].y+=lift[i]*line[i].weight;line[i].built=built[i]*line[i].weight}
 return marks
}

// What the districts do to one point of the outer mountain, for whoever skis it: the same cut and
// pack shape() gives the tile meshes. (x, z, y: the ungroomed height) -> { y, pack }.
// Districts the tile worker has already surveyed for this page, by seed and district: a survey is tens
// of milliseconds of work, which the skier's frame cannot spare. lodge() is called as tiles arrive.
const surveyed=new Map()
export function lodge(seed,key,profiles){
 if(surveyed.size>=96)surveyed.delete(surveyed.keys().next().value)
 surveyed.set(seed+'/'+key,profiles)
}

// The runs of the outer mountain surveyed so far, as points down each: [{x, y, z}], about 13 m apart.
export function surveyedRuns(seed){
 const out=[]
 for(const [name,profiles] of surveyed){
  if(!name.startsWith(seed+'/'))continue
  for(const {line,marks=[]} of profiles){
   for(let k=6;k<line.length-12;k+=12)if(line[k].weight>.9)out.push(line[k])
   out.push(...marks)
  }
 }
 return out
}

export function districtField(h){
 const cache=new Map()
 const boxed=(i,j)=>{
  const key=i+':'+j
  if(!cache.has(key)){
   if(cache.size>=24)cache.delete(cache.keys().next().value)
   cache.set(key,(surveyed.get((h.seed??178)+'/'+key)??district(h,i,j)).map(({id,line})=>{
    const xs=line.map(a=>a.x),zs=line.map(a=>a.z)
    return {id,line,x0:Math.min(...xs)-1.2,x1:Math.max(...xs)+1.2,z0:Math.min(...zs)-1.2,z1:Math.max(...zs)+1.2}
   }))
  }
  return cache.get(key)
 }
 return (x,z,y)=>{
  let pack=0,hard=0
  for(let i=Math.ceil((x-13)/22);i<=(x+13)/22;i++)for(let j=Math.ceil((z-13)/22);j<=(z+13)/22;j++){
   for(const {line,x0,x1,z0,z1} of boxed(i,j)){
    if(x<x0||x>x1||z<z0||z>z1)continue
    let best=1.44,segment=0,t=0
    for(let k=1;k<line.length;k++){
     const a=line[k-1],b=line[k]
     if(Math.abs(x-a.x)>1.3||Math.abs(z-a.z)>1.3)continue
     const dx=b.x-a.x,dz=b.z-a.z
     const u=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz))
     const d=(x-a.x-u*dx)**2+(z-a.z-u*dz)**2
     if(d<best){best=d;segment=k;t=u}
    }
    if(!segment)continue
    const a=line[segment-1],b=line[segment]
    const w=mix(a.weight,b.weight,t)
    const across=Math.sign((x-a.x)*a.dz-(z-a.z)*a.dx)*Math.sqrt(best)
    const edge=Math.abs(across)-mix(a.halfWidth,b.halfWidth,t)
    const cut=w*(1-ease(edge/.52))
    pack=Math.max(pack,w*(1-ease((edge+.05)/.13)))
    if(cut){
     y=mix(y,mix(a.y,b.y,t)-.016*across**2,cut)-INSET*w*(1-ease((edge+.02)/.13))
     hard=Math.max(hard,cut*mix(a.built??0,b.built??0,t))
    }
   }
  }
  return {y,pack,hard}
 }
}

export function gradeTile(g,h,cache=new Map()){
 const p=g.attributes.position,profiles=[]
 for(let i=Math.ceil((p.getX(0)-9)/22);i<=(p.getX(p.count-1)+9)/22;i++){
  for(let j=Math.ceil((p.getZ(0)-9)/22);j<=(p.getZ(p.count-1)+9)/22;j++){
   const key=i+':'+j
   if(!cache.has(key)){
    if(cache.size>=32)cache.delete(cache.keys().next().value)
    cache.set(key,district(h,i,j))
   }
   profiles.push(...cache.get(key))
  }
 }
 shape(g,profiles)
}
