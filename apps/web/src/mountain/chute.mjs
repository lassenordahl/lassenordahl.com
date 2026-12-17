import * as T from 'three'

const original={x:-7.62744587659,z:2.79656447447,s:-.92684193865,c:.37545175558,floor:-3.74}
const {sin,cos,abs,exp}=Math
const ease=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v)}
const bell=v=>exp(-v*v)
function section(x,z,{x:x0,z:z0,s,c}){
 const t=(x-x0)*s+(z-z0)*c
 const q=(x-x0)*c-(z-z0)*s
 // Frozen gully thalweg, bending across the slope into the existing outlet.
 const center=.19+.73*ease((t+.89)/1.87)+.037*sin(6*t+.7)
 const u=q-center,side=Math.sign(u)
 const radius=.158+.037*sin(5*t+side)+.05*abs(t)+.022*sin(16*t+side*3)+.007*cos(39*t+side)
 const d=abs(u)-radius
 const taper=ease((t+1.48)/.68)*ease((1.24-t)/.86)
 return {t,u,d,side,taper}
}
export function inIce(x,z,site=original){
 const {d,taper}=section(x,z,site)
 return taper>.05&&d<.13
}
function carve(x,z,old,site){
 const {t,u,d,side,taper}=section(x,z,site)
 const width=.091+.026*sin(9*t+side)+.08*bell((t-.25*side)/.17)
 const floor=site.floor-.61*t+.105*t*t+.017*sin(5*t)+.04*u+.039*ease((d+.117)/.16)
 const v=ease((d+.009*sin(52*t+side)*sin(7*t)+.003*sin(124*t))/width)
 const toe=v*v*(2-v)
 const seam=bell((t-.07*toe+.12*sin(5*t+side)+.38)/.018)+bell((t+.055*toe-.04)/.016)
 const bank=old+.027*bell((d-width)/.13)+.009*sin(24*t+3*u)
 const target=floor+(bank-floor)*toe-.048*seam*toe*bell((d-width)/.093)
 const weight=taper*(1-ease((d-width)/.19))
 return [old+weight*(target-old),weight]
}
export function incise(g,height,site=original){
 const {x:x0,z:z0}=site
 const pos=Array.from(g.attributes.position.array),snow=Array.from(g.attributes.snow.array)
 const normal=g.attributes.normal.array,src=g.index.array
 const indices=[],edges=new Map()
 const near=i=>{
  const x=pos[3*i],z=pos[3*i+2]
  if(abs(x-x0)>2||abs(z-z0)>2)return false
  const {t,d}=section(x,z,site)
  return t>-1.55&&t<1.31&&d<.42
 }
 function mid(a,b,depth){
  if(depth===1&&![a,b].some(i=>{const {d}=section(pos[3*i],pos[3*i+2],site);return d>-.04&&d<.20}))return -1
  if(depth>1&&!near(a)&&!near(b))return -1
  const key=Math.min(a,b)*2**24+Math.max(a,b)
  if(edges.has(key))return edges.get(key)
  const i=snow.length
  for(let j=0;j<3;j++)pos.push((pos[3*a+j]+pos[3*b+j])*.5)
  snow.push((snow[a]+snow[b])*.5)
  edges.set(key,i)
  return i
 }
 function split(a,b,c,depth){
  if(!depth){indices.push(a,b,c);return}
  const ab=mid(a,b,depth),bc=mid(b,c,depth),ca=mid(c,a,depth)
  if(ab>=0&&bc>=0&&ca>=0){
   split(a,ab,ca,depth-1);split(ab,b,bc,depth-1)
   split(ca,bc,c,depth-1);split(ab,bc,ca,depth-1)
  }else if(ab>=0) {
   if(bc>=0){split(a,ab,c,depth-1);split(ab,bc,c,depth-1);split(ab,b,bc,depth-1)}
   else {split(a,ab,ca,depth-1);split(ab,b,c,depth-1);split(ab,c,ca,depth-1)}
  }else if(bc>=0){split(a,b,bc,depth-1);split(a,bc,ca,depth-1);split(ca,bc,c,depth-1)}
  else indices.push(a,b,c)
 }
 for(let i=0;i<src.length;i+=3){
  const a=src[i],b=src[i+1],c=src[i+2]
  if(near(a)||near(b)||near(c))split(a,b,c,4)
  else indices.push(a,b,c)
 }
 const mask=new Float32Array(snow.length),shade=new Float32Array(snow.length)
 for(let i=0;i<snow.length;i++)if(near(i)){
  const [y,w]=carve(pos[3*i],pos[3*i+2],pos[3*i+1],site)
  pos[3*i+1]=y
  mask[i]=w
  if(w>0){
   for(let dir=0;dir<8;dir++){
    const dx=cos(dir*Math.PI/4),dz=sin(dir*Math.PI/4)
    let high=0
    for(const step of [.055,.14,.26,.44]){
     const x=pos[3*i]+step*dx,z=pos[3*i+2]+step*dz
     const dy=carve(x,z,height(x,z),site)[0]-y
     high=Math.max(high,dy/Math.sqrt(step*step+dy*dy))
    }
    shade[i]+=high/8
   }
  }
  snow[i]=Math.max(snow[i],w*.05)
 }
 const mesh=new T.BufferGeometry()
 // The chute is outside the pistes; its additional vertices remain ungraded.
 if(g.attributes.groom){
  const groom=new Float32Array(snow.length*4)
  groom.set(g.attributes.groom.array)
  mesh.setAttribute('groom',new T.BufferAttribute(groom,4))
 }
 mesh.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 mesh.setAttribute('snow',new T.Float32BufferAttribute(snow,1))
 mesh.setAttribute('glacier',new T.BufferAttribute(mask,1))
 mesh.setAttribute("shelter",new T.BufferAttribute(shade,1))
 mesh.setIndex(indices)
 mesh.computeVertexNormals()
 for(let i=0;i<normal.length;i+=3)if(!near(i/3))mesh.attributes.normal.array.set(normal.subarray(i,i+3),i)
 return {mesh,surface:(x,z)=>carve(x,z,height(x,z),site)[0]}
}
