// Things to ski in the open snow of the outer mountain: knolls, wind-lip drops, natural kickers,
// rollers and pillow fields, one every eighty metres or so, wherever the pitch is even enough. Most of
// the outer mountain is steep (forty degrees is ordinary), so each is capped at a few metres high: on
// a steep pitch a kicker is a step-down and a knoll is a roll-over to pop off.
//
// Each is a smooth lift added to the height function, found from a hashed grid of cells, so the
// tile worker (which shapes the meshes), the skier (who rides them) and the signposts all get the
// same ground from this one place. Nothing here touches the core: its mesh is baked.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
const ease=t=>{t=clamp(t);return t*t*(3-2*t)}

const CELL=4.6   // one try per cell, mountain units
const CORE=33.5  // no feature centred nearer the summit than this (the core's edge is at about 29.6)
const REACH=3.4  // nothing lifts the ground further than this from its centre
const KINDS=['Knoll','Kicker','Drop','Rollers','Pillows','Knoll','Kicker','Drop']

function hash(i,j,k){
 let a=Math.imul(i,374761393)+Math.imul(j,668265263)+Math.imul(k+1,2246822519)|0
 a=Math.imul(a^(a>>>13),1274126177)
 return ((a^(a>>>16))>>>0)/4294967296
}

// The lift of one feature at s down the fall line from its centre and q across it.
function shape(f,s,q){
 const k=f.size,g=f.grade
 if(f.kind==='Knoll'){
  // A real hill in the hill: its uphill face climbs, its far side falls away under the skis.
  const L=1.1*k,H=Math.min(.42,L*(g+.22)/1.5)
  return H*ease(1-Math.hypot(s/(s<0?L:1.25*k),q/(1.2*k)))
 }
 if(f.kind==='Kicker'){
  const L=1.3*k,H=Math.min(.4,L*(g+.25)*.5),W=.62*k
  const side=ease((W-Math.abs(q))/.3)
  if(s<=-L||s>=.5)return 0
  return side*H*(s<0?(1+s/L)**2:1-ease(s/.5))
 }
 if(f.kind==='Drop'){
  // Snow built out level over the slope, ending in a step.
  const L=2.2*k,H=Math.min(.36,.6*g*L),W=1.3*k
  const side=ease((W-Math.abs(q))/.5)
  if(s<=-L||s>=.55)return 0
  return side*H*(s<0?ease(1+s/L):1-ease(s/.55))
 }
 if(f.kind==='Rollers'){
  const L=3.3,e=(s+L/2)/L
  if(e<=0||e>=1)return 0
  return .11*k*.5*(1-Math.cos(6*Math.PI*e))*ease((1.05-Math.abs(q))/.4)
 }
 // Pillows: a handful of small rounded drifts.
 let y=0
 for(let n=0;n<6;n++){
  const a=6.2832*hash(f.i,f.j,10+n),r=.35+1.2*hash(f.i,f.j,20+n)
  y=Math.max(y,(.1+.06*hash(f.i,f.j,30+n))*ease(1-Math.hypot(s-r*Math.cos(a),q-r*Math.sin(a))/.5))
 }
 return y
}

/** h(x, z): the ungroomed snow height. Returns { lift(x, z), near(x, z, r), clear(x, z) }. */
export function wildField(h){
 const cells=new Map()
 function cell(i,j){
  const key=i*8192+j
  if(cells.has(key))return cells.get(key)
  if(cells.size>900)cells.clear()
  let f=null
  build:{
   if(hash(i,j,0)>.9)break build
   const x=(i+.25+.5*hash(i,j,1))*CELL,z=(j+.25+.5*hash(i,j,2))*CELL
   if(Math.max(Math.abs(x),Math.abs(z))<CORE)break build
   // The refined ledge on the north face keeps its own ground.
   if(z<-27&&z>-42&&x>-2.5&&x<11.5)break build
   const e=.8,gx=h(x-e,z)-h(x+e,z),gz=h(x,z-e)-h(x,z+e),d=Math.hypot(gx,gz),grade=d/(2*e)
   if(grade<.16||grade>1.15)break build
   const dx=gx/d,dz=gz/d,y0=h(x,z)
   // An even pitch above and below, or it is half buried in one place and hung in the air in another.
   for(const s of [-1.5,1.5])if(Math.abs(h(x+dx*s,z+dz*s)-(y0-grade*s))>.3+.3*grade)break build
   // And snow on it, the landing included: none of these is built on rock.
   if(h.layers){
    for(const s of [-1.2,0,1.2,2.4])if(h.layers(x+dx*s,z+dz*s).depth<.06)break build
    for(const q of [-.8,.8])if(h.layers(x+dz*q,z-dx*q).depth<.05)break build
   }
   f={kind:KINDS[Math.floor(hash(i,j,3)*KINDS.length)],x,z,dx,dz,grade,size:.8+.45*hash(i,j,4),i,j}
  }
  cells.set(key,f)
  return f
 }
 function each(x,z,r,visit){
  for(let i=Math.floor((x-r)/CELL);i<=Math.floor((x+r)/CELL);i++)for(let j=Math.floor((z-r)/CELL);j<=Math.floor((z+r)/CELL);j++){
   const f=cell(i,j)
   if(f)visit(f)
  }
 }
 const inside=(x,z)=>Math.max(Math.abs(x),Math.abs(z))<CORE-REACH
 return {
  /** How far the ground is raised at (x, z). */
  lift(x,z){
   if(inside(x,z))return 0
   let y=0
   each(x,z,REACH,f=>{
    const rx=x-f.x,rz=z-f.z
    if(rx*rx+rz*rz<REACH*REACH)y+=shape(f,rx*f.dx+rz*f.dz,rx*f.dz-rz*f.dx)
   })
   return y
  },
  /**
   * The lift as the tile meshes draw it: they sample it at their grid points (every 4/24 of a unit beyond
   * the core, on the core's own axis within its span) and draw flat triangles between. Riding this and not
   * the smooth shape keeps the skis on the drawn snow. axis: the core's grid axis.
   */
  drawn(axis){
   const lo=axis[0],hi=axis[axis.length-1],step=4/24,lift=this.lift
   const span=v=>{
    if(v>=hi){const a=hi+Math.floor((v-hi)/step)*step;return [a,a+step]}
    if(v<lo){const b=lo-Math.floor((lo-v)/step)*step;return [b-step,b]}
    let i=0,j=axis.length-1
    while(j-i>1){const m=(i+j)>>1;if(axis[m]<=v)i=m;else j=m}
    return [axis[i],axis[j]]
   }
   return (x,z)=>{
    if(inside(x,z))return 0
    const [x0,x1]=span(x),[z0,z1]=span(z),u=(x-x0)/(x1-x0),v=(z-z0)/(z1-z0)
    const b=lift(x1,z0),c=lift(x0,z1)
    if(u+v<1){const a=lift(x0,z0);return a+(b-a)*u+(c-a)*v}
    const d=lift(x1,z1)
    return d+(c-d)*(1-u)+(b-d)*(1-v)
   }
  },
  /** The features within r of (x, z): [{kind, x, z}]. */
  near(x,z,r){
   const out=[]
   each(x,z,r,f=>{if((f.x-x)**2+(f.z-z)**2<r*r)out.push(f)})
   return out
  },
  /** Is (x, z) on a feature's line: its run-in, the feature, or the landing below it? No trees there. */
  clear(x,z){
   if(inside(x,z))return false
   let hit=false
   each(x,z,REACH+2,f=>{
    const rx=x-f.x,rz=z-f.z,s=rx*f.dx+rz*f.dz,q=rx*f.dz-rz*f.dx
    if(s>-3.6&&s<4.2&&Math.abs(q)<(f.kind==='Kicker'?.75:1.3)*f.size)hit=true
   })
   return hit
  },
 }
}
