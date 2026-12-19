import * as T from 'three'
import {inIce} from './chute.mjs'
import {winterLip} from './wind-lip.mjs'

// Show-sized kickers: roughly three crowns of the typical .38 high spruce
// across. K scales the deck and the clearance survey together.
const K=1.8
export const rampWidth=.19*K
const length=.21*K
const ease=t=>T.MathUtils.smoothstep(t,0,1)

// The core has a fifth vertex in each cell; outer tiles use two triangles.
function grid(g,core){
 const {position:p,snow}=g.attributes
 let nx=1
 while(p.getZ(nx)===p.getZ(0))nx++
 const nz=core?nx:p.count/nx
 function lower(value,n,at){
  let i=0,j=n-1
  while(i+1<j){
   const mid=(i+j)>>1
   if(at(mid)<=value)i=mid
   else j=mid
  }
  return [i,(value-at(i))/(at(i+1)-at(i))]
 }
 const X=i=>p.getX(i),Z=j=>p.getZ(j*nx)
 function sample(x,z){
  const [i,u]=lower(x,nx,X),[j,v]=lower(z,nz,Z)
  const a=j*nx+i
  function interpolate(get){
   const m=core?Math.min(u,v,1-u,1-v):0
   const base=u+v<1?(1-u-v)*get(a):(u+v-1)*get(a+nx+1)
   return base+(Math.min(u,1-v)-m)*get(a+1)+(Math.min(v,1-u)-m)*get(a+nx)
    +(core?2*m*get(nx*nz+j*(nx-1)+i):0)
  }
  return {y:interpolate(k=>p.getY(k)),snow:interpolate(k=>snow.getX(k))}
 }
 return {sample,x0:X(0),x1:X(nx-1),z0:Z(0),z1:Z(nz-1)}
}

function point({x,z,dx,dz},s,q){
 return [x+s*dx+q*dz,z+s*dz-q*dx]
}

function fit(sample,x,z,trees,blocked){
 const dx=sample(x-.16,z).y-sample(x+.16,z).y
 const dz=sample(x,z-.16).y-sample(x,z+.16).y
 const d=Math.hypot(dx,dz),grade=d/.32
 if(grade<.14||grade>.66)return
 const site={x,z,dx:dx/d,dz:dz/d,grade,y:sample(x,z).y}
 for(const q of [0,-.09*K,.09*K]){
  let prev
  for(let i=-9;i<=10;i++){
   const s=.05*K*i,[u,v]=point(site,s,q)
   const {y,snow}=sample(u,v)
   if(snow<.018||blocked(u,v))return
   if(prev!==undefined&&(prev-y<0||prev-y>.048*K))return
   if(s>=-.3*K&&s<=.15*K&&Math.abs(y-site.y+grade*s)>.022*K)return
   prev=y
  }
 }
 for(const [tx,,tz,h] of trees){
  const a=tx-x,b=tz-z
  if(Math.abs(a*site.dz-b*site.dx)<.19*K+.2*h&&Math.abs(a*site.dx+b*site.dz)<.81*K)return
 }
 return site
}

export function rampSites(g,trees,blocked=()=>false,core=false){
 const {sample,x0,x1,z0,z1}=grid(g,core)
 const sites=[]
 // A full clearance corridor must fit inside a single tile, even at a diagonal.
 const cols=core?15:1
 for(let i=0;i<cols;i++)for(let j=0;j<cols;j++){
  const w=(x1-x0)/cols,h=(z1-z0)/cols
  const left=x0+i*w,top=z0+j*h
  if(Math.min(w,h)<1.8*K)continue
  let seed=Math.imul(Math.round(left*100),374761393)^Math.imul(Math.round(top*100),668265263)
  const next=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  if(next()>.65)continue
  for(let k=0;k<95;k++){
   const x=left+.9*K+next()*(w-1.8*K),z=top+.9*K+next()*(h-1.8*K)
   const site=fit(sample,x,z,trees,blocked)
   if(site){sites.push(site);break}
  }
 }
 return sites
}

export function coreRamps(g,trees,routes,cabins,blocked=()=>false,{lip=winterLip,chute,guards=[[-1.64,-2.85],[-4.24,-.12]]}={}){
 const obstacles=[...routes.flat(),...cabins.map(([x,z])=>({x,z})),lip,...guards.map(([x,z])=>({x,z}))]
 return rampSites(g,trees,(x,z)=>inIce(x,z,chute)||blocked(x,z)||obstacles.some(p=>(x-p.x)**2+(z-p.z)**2<(.8+.1*K)**2),true)
}

// Paint directly into the deck UVs, not a separate decal above the snow.
function paint(){
 const canvas=document.createElement('canvas')
 canvas.width=256
 canvas.height=512
 const c=canvas.getContext('2d')
 c.fillStyle='#fff'
 c.fillRect(0,0,256,512)
 c.fillStyle='#8abddd'
 c.fillRect(43,330,170,5)
 for(const x of [43,209])c.fillRect(x,134,4,196)
 c.translate(128,246)
 c.fillStyle='#ffbd27'
 c.beginPath()
 c.arc(0,0,29,0,Math.PI*2)
 c.fill()
 const bull=new Path2D('M-73 -21 Q-68 -9 -57 -13 Q-46 -19 -37 -13 Q-24 -20 -17 -8 L-13 -3 L-6 -8 L-9 0 L-2 9 L-6 14 L-17 9 L-21 6 L-24 10 L-14 18 L-8 18 L-9 22 L-19 21 L-33 13 L-32 6 L-46 4 L-54 10 L-70 10 L-77 15 L-79 12 L-72 6 L-61 4 L-60 -8 Q-73 -5 -73 -21Z')
 c.fillStyle='#d30e36'
 c.strokeStyle='#fff3bd'
 c.lineWidth=2
 for(const side of [-1,1]){
  c.save()
  c.scale(side,1)
  c.stroke(bull)
  c.fill(bull)
  c.restore()
 }
 c.textAlign='center'
 c.font='900 33px sans-serif'
 c.fillText('Red Bull',0,60,152)
 const texture=new T.CanvasTexture(canvas)
 texture.anisotropy=4
 return new T.ShaderMaterial({
  transparent:true,
  uniforms:{paint:{value:texture}},
  vertexShader:`varying float tie;varying vec2 st;varying vec3 n;
  attribute float weight;
  void main(){tie=weight;st=uv;n=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying float tie;varying vec2 st;varying vec3 n;uniform sampler2D paint;
  void main(){
   float key=dot(normalize(n),normalize(vec3(.9,.81,-.44)));
   vec3 snow=mix(vec3(.43,.58,.78),vec3(.985,.98,.965),smoothstep(-.22,1.,key));
   float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
   vec3 pigment=texture2D(paint,st).rgb;
   gl_FragColor=vec4(snow*mix(pigment,vec3(1.),.06+.11*fleck)+.035*fleck,smoothstep(.0,.67,tie+.07*fleck));
  }`
 })
}

export function rampGeometry(g,sites,core=false){
 const {sample}=grid(g,core)
 const pos=[],uv=[],weights=[],indices=[]
 for(const site of sites){
  for(let j=0;j<=42;j++)for(let i=0;i<=20;i++){
   const s=(j-24)*.01*K,q=(i-10)*rampWidth/20
   const [x,z]=point(site,s,q)
   const ground=sample(x,z).y
   const t=Math.min(1,1+s/length)
   const rise=length*(site.grade+.22)*.5*t*t
   const face=site.y-site.grade*s+rise
   // Roll the shoulders into the slope and taper the apron past the crest.
   const back=ease(1-s/(.18*K))
   const margin=rampWidth/2-.024*K*(1-back)-.01*K*(1-t)+.002*K*Math.sin(58/K*s+60/K*q)
   const blend=ease(t*2)*back*ease((margin-Math.abs(q))/(.046*K))
   weights.push(blend)
   const y=ground-.002+blend*(Math.max(ground+.001,face)-ground+.002)
   const a=pos.length/3
   pos.push(x,y,z)
   uv.push(i/20,1-j/36)
   if(i&&j)indices.push(a-22,a-1,a-21,a-1,a,a-21)
  }
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geometry.setAttribute('weight',new T.Float32BufferAttribute(weights,1))
 geometry.setIndex(indices)
 geometry.computeVertexNormals()
 return geometry
}

let material
export function rampMesh(g,sites,core=false){
 const mesh=new T.Mesh(rampGeometry(g,sites,core),material??=paint())
 mesh.userData.ramps=sites
 return mesh
}
