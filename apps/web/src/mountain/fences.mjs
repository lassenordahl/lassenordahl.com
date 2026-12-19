// Orange safety netting, rope lines on bamboo poles, and crossed closure poles:
// the things a resort marks its edges with. All painted with the same loaded
// brush as the cabins and snow guards (pigment.mjs).
import * as T from 'three'
import {brush} from './pigment.mjs'

const ORANGE=[0xff6a22,0xff7a2c,0xf8591d],DEEP=[0xe2481a,0xd84317,0xec5420],HEM=0xb53616
const BAMBOO=[0xd8a13a,0xcf9432,0xe0ad4a],POST=0x232c52

/** A set of brush buffers that becomes one mesh. */
export function painter(seed=178){
 const pos=[],rgb=[],idx=[]
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const jitter=a=>a*(2*rand()-1)
 const mark=brush(jitter,pos,rgb,idx)
 const pick=list=>list[Math.floor(rand()*list.length)]
 const tint=new T.Color()
 function vertex(x,y,z,color,wash=1){
  tint.set(color)
  pos.push(x,y,z)
  rgb.push(tint.r*wash,tint.g*wash,tint.b*wash)
  return pos.length/3-1
 }
 function quad(a,b,c,d,color){
  const w=1+jitter(.1)
  const i=vertex(...a,color,w)
  vertex(...b,color,w);vertex(...c,color,w*.96);vertex(...d,color,w*.96)
  idx.push(i,i+1,i+2,i,i+2,i+3)
 }
 function mesh(name){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.setIndex(idx)
  const m=new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}))
  m.name=name
  return m
 }
 // Rope lines painted with this brush, as [{poles:[{x,y,z}],height}]: a skier ducks under them.
 const ropes=[]
 return {mark,quad,vertex,idx,rand,jitter,pick,mesh,ropes,get empty(){return !pos.length}}
}

/** Points every `step` along a polyline of [x, z]. */
export function resample(pts,step){
 const out=[pts[0]]
 let carry=0
 for(let i=1;i<pts.length;i++){
  const [ax,az]=pts[i-1],[bx,bz]=pts[i],len=Math.hypot(bx-ax,bz-az)
  let t=step-carry
  for(;t<=len;t+=step)out.push([ax+(bx-ax)*t/len,az+(bz-az)*t/len])
  carry=len-(t-step)
 }
 const last=pts.at(-1),end=out.at(-1)
 if(Math.hypot(last[0]-end[0],last[1]-end[1])>step*.35)out.push(last)
 return out
}

/**
 * A line with openings to ski through: `width` of every `every` along it is left out,
 * the first one centred `first` from its start. Returns the pieces that are left.
 */
export function withOpenings(pts,{every=1.6,width=.4,first=every/2}={}){
 const fine=resample(pts,.03),out=[]
 let d=0,piece=[]
 for(let i=0;i<fine.length;i++){
  if(i)d+=Math.hypot(fine[i][0]-fine[i-1][0],fine[i][1]-fine[i-1][1])
  const k=((d-first+width/2)%every+every)%every
  if(d>=first-width/2&&k<width){if(piece.length>5)out.push(piece);piece=[]}
  else piece.push(fine[i])
 }
 if(piece.length>5)out.push(piece)
 return out
}

/** A closed ring opened for `width` about its highest point, where a skier comes down to it. */
export function openRing(ring,surface,width=.45){
 const fine=resample(ring,.03)
 let top=0
 for(let i=1;i<fine.length;i++)if(surface(...fine[i])>surface(...fine[top]))top=i
 const turned=fine.slice(top).concat(fine.slice(0,top)),out=[]
 let d=0,total=0
 for(let i=1;i<turned.length;i++)total+=Math.hypot(turned[i][0]-turned[i-1][0],turned[i][1]-turned[i-1][1])
 for(let i=0;i<turned.length;i++){
  if(i)d+=Math.hypot(turned[i][0]-turned[i-1][0],turned[i][1]-turned[i-1][1])
  if(d>=width/2&&d<=total-width/2)out.push(turned[i])
 }
 return {line:out,gap:turned[0]}
}

/** The edge of a run from s0 to s1, `offset` outside its groomed width on `side` (+1 or -1). */
export function runEdge(run,s0,s1,side,offset=.04,step=.1){
 const pts=[]
 for(let s=s0;s<=s1+1e-6;s+=step){
  const p=run.at(s),u=side*(p.halfWidth+offset)
  pts.push([p.x+p.dz*u,p.z-p.dx*u])
 }
 return pts
}

/** Orange netting on dark posts, about 1.1 m tall, sagging a little between them. */
export function netFence(P,surface,pts,{height=.082,spacing=.12}={}){
 const posts=resample(pts,spacing).map(([x,z])=>({x,z,y:surface(x,z)}))
 for(let i=0;i<posts.length;i++){
  const p=posts[i],q=posts[i+1]??posts[i-1]
  const across=[q.x-p.x,0,q.z-p.z]
  P.mark([p.x,p.y-.012,p.z],[p.x+P.jitter(.002),p.y+height+.01,p.z+P.jitter(.002)],across,.0026,.0026,POST,.1)
  if(i===posts.length-1)break
  // The net: two bands of orange and a darker hem, in narrow columns so it reads as mesh.
  const cols=5,rows=[[.1,HEM],[.2,null],[.58,null],[.96,null]]
  let prev
  for(let c=0;c<=cols;c++){
   const t=c/cols,x=p.x+(q.x-p.x)*t,z=p.z+(q.z-p.z)*t
   const base=surface(x,z),sag=.007*4*t*(1-t)
   const wash=1+P.jitter(.09)-(c%2?.05:0)
   const column=rows.map(([v],k)=>P.vertex(x,base+height*v-(k===3?sag:k===0?-sag*.3:0),z,
    k===0?HEM:k<2?P.pick(DEEP):P.pick(ORANGE),wash))
   if(prev)for(let k=1;k<rows.length;k++)P.idx.push(prev[k-1],column[k-1],column[k],prev[k-1],column[k],prev[k])
   prev=column
  }
 }
}

/** A rope on bamboo poles with small orange flags: a boundary, not a barrier. */
export function ropeLine(P,surface,pts,{height=.088,spacing=.26,flags=true}={}){
 const poles=resample(pts,spacing).map(([x,z])=>({x,z,y:surface(x,z)}))
 if(poles.length<2)return
 P.ropes.push({poles,height})
 for(let i=0;i<poles.length;i++){
  const p=poles[i],q=poles[i+1]??poles[i-1]
  const along=[q.x-p.x,0,q.z-p.z],lean=P.jitter(.006)
  const top=[p.x+lean,p.y+height+.014,p.z+P.jitter(.006)]
  P.mark([p.x,p.y-.012,p.z],top,along,.0018,.0018,P.pick(BAMBOO),.1)
  P.mark([top[0],top[1]-.02,top[2]],[top[0],top[1]+.001,top[2]],along,.0022,.0022,P.pick(ORANGE),.1)
  if(i===poles.length-1)break
  const a=[p.x,p.y+height,p.z],b=[q.x,q.y+height,q.z]
  const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2-.012,(a[2]+b[2])/2]
  P.mark(a,mid,[0,1,0],.0011,.0011,0xf0b428,.05)
  P.mark(mid,b,[0,1,0],.0011,.0011,0xe9a81f,.05)
  if(!flags)continue
  for(const t of [.3,.7]){
   const k=1-Math.abs(2*t-1),x=a[0]+(b[0]-a[0])*t,z=a[2]+(b[2]-a[2])*t,y=a[1]+(b[1]-a[1])*t-.012*k
   const dx=(b[0]-a[0])*.05,dz=(b[2]-a[2])*.05
   const color=P.pick(ORANGE),v=P.vertex(x-dx,y,z-dz,color)
   P.vertex(x+dx,y,z+dz,color);P.vertex(x+P.jitter(.002),y-.016,z+P.jitter(.002),HEM)
   P.idx.push(v,v+1,v+2)
  }
 }
}

/** Two bamboo poles crossed in the snow: closed beyond here. */
export function crossedPoles(P,surface,x,z,yaw){
 const y=surface(x,z),ux=Math.cos(yaw),uz=Math.sin(yaw),w=.038,h=.1
 for(const k of [-1,1]){
  const a=[x-k*ux*w,y-.01,z-k*uz*w],b=[x+k*ux*w,y+h,z+k*uz*w]
  P.mark(a,b,[-uz,0,ux],.0019,.0019,P.pick(BAMBOO),.1)
  P.mark([b[0]-k*ux*.008,b[1]-.02,b[2]-k*uz*.008],b,[-uz,0,ux],.0023,.0023,P.pick(ORANGE),.1)
 }
}
