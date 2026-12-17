import {winter} from './winter.mjs'
import * as T from 'three'

function ease(x){
 x=Math.max(0,Math.min(1,x))
 return x*x*(3-2*x)
}
function hash(i,j){
 let a=Math.imul(i,374761393)+Math.imul(j,668265263)
 a=Math.imul(a^(a>>>13),1274126177)
 return ((a^(a>>>16))>>>0)/4294967296
}
function fracture(x,z){
 const i=Math.floor(x),j=Math.floor(z),u=x-i,v=z-j
 const a=hash(i,j),b=hash(i+1,j),c=hash(i,j+1),d=hash(i+1,j+1)
 return u+v<1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v)
}

// Local study on the north face. Interpolate the original grid at the perimeter.
function foundation(){
 const H=winter(),cache=new Map()
 function sample(i,j){
  const k=i+512*j
  if(!cache.has(k))cache.set(k,H.layers(i/5,j/5))
  return cache.get(k)
 }
 function weights(t){
  return [(1-t)**3/6,(4-6*t*t+3*t**3)/6,(1+3*t+3*t*t-3*t**3)/6,t**3/6]
 }
 return (x,z)=>{
  const i=Math.floor(x*5),j=Math.floor(z*5)
  const a=weights(x*5-i),b=weights(z*5-j)
  let height=0,pack=0
  for(let u=0;u<4;u++)for(let v=0;v<4;v++){
   const {bed,depth}=sample(i+u-1,j+v-1),weight=a[u]*b[v]
   height+=weight*(bed+depth)
   pack+=weight*Math.min(.12,depth)
  }
  return {height,pack}
 }
}
let sample
export function ledge(g){
 const {position:p,snow}=g.attributes
 if(p.getX(0)>8||p.getX(p.count-1)<1||p.getZ(0)>-30.56||p.getZ(p.count-1)<-38)return g
 let nx=1
 while(p.getZ(nx)===p.getZ(0))nx++
 const ny=p.count/nx,sx=4,sz=8,w=(nx-1)*sx+1,h=(ny-1)*sz+1
 const pos=new Float32Array(w*h*3),depth=new Float32Array(w*h),shade=new Float32Array(w*h)
 const idx=new Uint32Array(6*(w-1)*(h-1))
 let k=0
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const a=j*w+i,u=Math.min(nx-2,Math.floor(i/sx)),v=Math.min(ny-2,Math.floor(j/sz))
  const f=i/sx-u,t=j/sz-v,b=v*nx+u
  function interp(arr,n=1,m=0){
   const at=q=>arr[q*n+m]
   return Math.max(0,1-f-t)*at(b)+Math.min(f,1-t)*at(b+1)+Math.min(t,1-f)*at(b+nx)+Math.max(0,f+t-1)*at(b+nx+1)
  }
  const x=interp(p.array,3),y=interp(p.array,3,1),z=interp(p.array,3,2),cover=interp(snow.array)
  let Y=y,D=cover
  const mask=ease((3.35-Math.abs(x-4.5))/.85)*ease((-30.58-z)/.65)*ease((z+37.8)/.95)
  if(mask){
   sample??=foundation()
   const {height,pack}=sample(x,z)
   const joint=fracture(x*2.7+z*.83,z*1.65-x*.7)-.5
   const chip=fracture(11*x-3*z,6*z+2*x)-.5
   const fold=fracture(x*.74,z*.91)-.5
   const plane=-.24*x+.22*z+.29*fold
   const level=(height-plane+.375*joint+.053*chip)/.96
   const r=level-Math.floor(level)
   const wall=ease((r-.26)/.46)
   const cleft=.083*(1-ease(Math.abs(joint+.095*chip)/.105))
   const bed=height-cleft*4*wall*(1-wall)+.96*(.26*r+.74*wall-r)+.30*joint+.062*chip
   const shelf=ease((Math.abs(r-.49)-.14+.07*joint)/.19)
   const blanket=ease((pack+.041*fold-.011+.038*ease((-z-34.5)/.8)*ease((x-3.9)/.6))/.065)
   const cap=shelf*(.10+.12*fold+.05*joint)
   const drift=height+.14+.11*fold
   const rock=bed-.065*blanket
   const top=Math.max(rock+cap,drift-.53*(1-blanket))
   Y+=mask*(top-y)
   D+=mask*(top-rock-cover)
   shade[a]=.64*mask*(1-ease((r-.29)/.44))*ease((r-.07)/.22)
  }
  pos.set([x,Y,z],3*a)
  depth[a]=D
  if(i&&j){idx.set([a-w-1,a-1,a-w,a-1,a,a-w],k);k+=6}
 }
 // Keep the original tree sites and anchor their roots to the new surface.
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)p.setY(j*nx+i,pos[3*(j*sz*w+i*sx)+1])
 const mesh=new T.BufferGeometry()
 mesh.setIndex(new T.BufferAttribute(idx,1))
 mesh.setAttribute('position',new T.BufferAttribute(pos,3))
 mesh.setAttribute('groom',new T.BufferAttribute(new Float32Array(pos.length/3*4),4))
 mesh.setAttribute('snow',new T.BufferAttribute(depth,1))
 mesh.setAttribute('glacier',new T.BufferAttribute(new Float32Array(w*h),1))
 mesh.setAttribute('shelter',new T.BufferAttribute(shade,1))
 mesh.computeVertexNormals()
 return mesh
}
