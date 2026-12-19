// The pistes of the lower mountain.
//
// The surveyed runs (groom.mjs, seed-runs.mjs) all start and end high on the
// mountain, which left its lower two thirds with nothing groomed on them.
// Here each of those runs is carried on down the fall line to near the edge of
// the core, and more runs are cut on the slopes between them, so there is
// piste under the skier all the way down and on every side.
import {makeRun} from './groom.mjs'

const REACH=27.2 // how far out a run may go: the core's edge is at about 29.6
const STEP=2.25

// The way down from a point, over a few metres, as a unit vector in the ground plane.
function downhill(h,x,z){
 const e=.7,dx=h(x-e,z)-h(x+e,z),dz=h(x,z-e)-h(x,z+e),d=Math.hypot(dx,dz)||1
 return [dx/d,dz/d,d/(2*e)]
}

// Follow the fall line from a point, turning no more sharply than a groomer would cut,
// until the edge of the core, a closed place or ground that is no good for a piste.
function trace(h,x,z,dir,closed){
 const points=[]
 let y=h(x,z)
 for(let k=0;k<14;k++){
  const [gx,gz]=downhill(h,x,z)
  let dx=.6*gx+.4*dir[0],dz=.6*gz+.4*dir[1]
  const d=Math.hypot(dx,dz)||1
  dx/=d;dz/=d
  const u=x+dx*STEP,v=z+dz*STEP
  if(Math.max(Math.abs(u),Math.abs(v))>REACH||closed(u,v,.75))break
  // It has to keep going down, and not off a cliff.
  const drop=y-h(u,v)
  if(drop<.25||drop>2.5)break
  // And the ground across it has to be near level, or half the piste hangs in the air.
  const bank=Math.max(Math.abs(h(u+.48*dz,v-.48*dx)-h(u,v)),Math.abs(h(u-.48*dz,v+.48*dx)-h(u,v)))
  if(bank>.62)break
  points.push([u,v])
  x=u;z=v;y-=drop;dir=[dx,dz]
 }
 return points
}

const sample=run=>Array.from({length:Math.ceil(run.length/.5)+1},(_,i)=>run.at(Math.min(run.length,i*.5)))

/**
 * runs: [{id, points, width?}] as surveyed. closed(x, z, pad): where no piste may go.
 * Returns the runs to groom: the surveyed ones carried on down, then the new ones (ids from 7).
 */
export function lowerRuns(h,runs,closed=()=>false,{most=7}={}){
 const out=[]
 for(const {id,points,width} of runs){
  const [ax,az]=points.at(-2),[bx,bz]=points.at(-1),d=Math.hypot(bx-ax,bz-az)||1
  // Straight on if the ground allows, else bearing off to whichever side goes furthest.
  const shut=(x,z,pad)=>closed(x,z,pad)||taken(out,x,z,1.5)
  let more=[]
  for(const turn of [0,-.45,.45,-.9,.9]){
   const c=Math.cos(turn),s=Math.sin(turn),ux=(bx-ax)/d,uz=(bz-az)/d
   const tried=trace(h,bx,bz,[ux*c-uz*s,ux*s+uz*c],shut)
   if(tried.length>more.length)more=tried
   if(more.length>=4)break
  }
  out.push({id,run:makeRun(id,[...points,...more],width)})
 }
 // New runs: tried from a ring of starts round the mountain, the longest first, each clear of the others.
 const found=[]
 for(let i=0;i<40;i++){
  const a=i*Math.PI/20+.13
  for(const r of [9.5,12.5,15.5]){
   const x=r*Math.sin(a),z=r*Math.cos(a)
   const shut=(u,v,pad)=>closed(u,v,pad)||taken(out,u,v,2.1)
   if(shut(x,z,.75))continue
   const rest=trace(h,x,z,[Math.sin(a),Math.cos(a)],shut)
   if(rest.length>=4)found.push([[x,z],...rest])
  }
 }
 found.sort((p,q)=>q.length-p.length)
 let id=7
 for(const points of found){
  if(out.length>=runs.length+most)break
  if(points.some(([x,z])=>taken(out,x,z,2.6)))continue
  // A gentle weave, so it does not look ruled onto the hill.
  const woven=points.map(([x,z],k)=>{
   if(!k||k===points.length-1)return [x,z]
   const [px,pz]=points[k-1],[qx,qz]=points[k+1],d=Math.hypot(qx-px,qz-pz)||1
   const w=.34*Math.sin(1.4*k+id)
   return [x+w*(qz-pz)/d,z-w*(qx-px)/d]
  })
  out.push({id,run:makeRun(id,woven,.48)})
  id++
 }
 return out.map(o=>o.run)
}

function taken(list,x,z,gap){
 return list.some(o=>(o.near??=sample(o.run)).some(p=>(p.x-x)**2+(p.z-z)**2<gap*gap))
}
