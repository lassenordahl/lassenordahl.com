import * as T from 'three'
import {inIce} from './chute.mjs'
import {winterLip} from './wind-lip.mjs'

// Park-sized kickers: about 8 m across with a lip two to three metres above
// the fall line, and a packed in-run above each. K scales the deck and the
// clearance survey together.
export const K=Number(globalThis.process?.env?.RAMP_K)||3
export const rampWidth=.19*K
const length=.21*K
// The deck mesh: rows run down the fall line, LIP_ROW is the lip.
export const ROWS=90,COLS=20,LIP_ROW=80
const RUN_IN=.8*K   // packed lane above the lip
const APRON=.1*K    // the drop behind the lip
const ease=t=>T.MathUtils.smoothstep(t,0,1)

// How much the face turns up out of the slope by the lip. On a gentle pitch
// the lip points 12 degrees above level; this mountain is mostly steeper than
// that, and there the lip eases down toward 5 degrees so the deck is not a wall.
export const kick=grade=>grade+.22-.25*Math.max(0,grade-.4)

// The deck at a point: s down the fall line from the lip, q across. Returns
// the snow height there, how much of that is deck (0 to 1), and how packed
// the in-run is. The mesh and the skier both read this, so what is drawn is
// what is ridden.
export function deck(site,s,q,ground){
 const t=Math.min(1,Math.max(0,1+s/length))
 const rise=length*kick(site.lipGrade??site.grade)*.5*t*t
 const face=bed(site,s)+rise
 // Roll the shoulders into the slope; behind the lip the deck falls away to the landing.
 const back=ease(1-s/APRON)
 const margin=rampWidth/2-.024*K*(1-back)-.01*K*(1-t)+.002*K*Math.sin(58/K*s+60/K*q)
 const blend=ease(t*2)*back*ease((margin-Math.abs(q))/(.046*K))
 const lane=ease((s+RUN_IN)/(.22*K))*back*ease((rampWidth*.46-Math.abs(q))/(.05*K))
 // The in-run is snow pushed into the hollows and packed: never below the ground, level across.
 const packed=Math.max(ground,bed(site,s))
 const base=ground+lane*(packed-ground)
 return {y:base-.002*(1-lane)+blend*(Math.max(base+.001,face)-base+.002*(1-lane)),blend,lane}
}
// The packed line under the in-run and the deck: the site's own surveyed bed
// (see pack), or the plain fall line for a site without one.
const BED_STEP=.05*K
function bed(site,s){
 const b=site.bed
 if(!b||s>=0)return site.y-site.grade*s
 const u=Math.min(b.length-1.001,-s/BED_STEP),i=u|0
 return b[i]+(b[i+1]-b[i])*(u-i)
}
// Survey the in-run: the highest snow across the lane at each step up from
// the lip, raised where needed so it always falls toward the lip, then
// rounded off. Filling to it leaves one even pitch into the deck.
function pack(site,sample){
 const n=Math.ceil(RUN_IN/BED_STEP)+2,top=new Float32Array(n)
 for(let i=0;i<n;i++){
  let y=-Infinity
  for(const q of [-.4,-.2,0,.2,.4]){
   const [u,v]=point(site,-i*BED_STEP,q*rampWidth)
   y=Math.max(y,sample(u,v).y)
  }
  top[i]=y
 }
 const b=Float32Array.from(top)
 for(let i=1;i<n;i++)b[i]=Math.max(b[i],b[i-1]+.14*BED_STEP)
 for(let pass=0;pass<6;pass++)for(let i=1;i<n-1;i++)b[i]=Math.max(top[i],b[i],(b[i-1]+b[i+1])/2)
 site.bed=b
 site.y=b[0]
 // The pitch of the packed bed where the deck stands on it: the lip turns up out of that.
 site.lipGrade=(b[4]-b[0])/(4*BED_STEP)
 let fill=0
 for(let i=0;i<n;i++)fill=Math.max(fill,b[i]-top[i])
 return fill
}
// The same, from world coordinates. Null when the point is nowhere near the ramp.
export function deckAt(site,x,z,ground){
 const rx=x-site.x,rz=z-site.z
 const s=rx*site.dx+rz*site.dz
 if(s<-RUN_IN||s>APRON)return null
 const q=rx*site.dz-rz*site.dx
 if(Math.abs(q)>rampWidth*.52)return null
 return deck(site,s,q,ground)
}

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

// A kicker wants a long even pitch: a packed in-run above, the deck, and a
// clear landing below. Survey the whole of that, not just the deck.
function fitCore(sample,x,z,trees,blocked,piste){
 const e=.3*K
 const dx=sample(x-e,z).y-sample(x+e,z).y
 const dz=sample(x,z-e).y-sample(x,z+e).y
 const d=Math.hypot(dx,dz),grade=d/(2*e)
 if(grade<.3||grade>.9)return
 const site={x,z,dx:dx/d,dz:dz/d,grade,y:sample(x,z).y}
 for(const q of [0,-.09*K,.09*K]){
  let prev
  for(let s=-RUN_IN;s<=.9*K;s+=.05*K){
   const [u,v]=point(site,s,q)
   const {y,snow}=sample(u,v)
   // The in-run may come off a groomed run; the deck and the landing may not sit on one.
   if(snow<.018||blocked(u,v)||(s>-length-.1*K&&piste(u,v)))return
   // The landing has to keep falling away; the in-run is packed smooth, so only a cliff rules it out.
   if(prev!==undefined&&s>-length&&(prev-y>.075*K||(s>0&&prev-y<-.004)))return
   prev=y
  }
 }
 for(const [tx,,tz,h] of trees){
  const a=tx-x,b=tz-z,along=a*site.dx+b*site.dz
  if(Math.abs(a*site.dz-b*site.dx)<.19*K*.5+.12+.2*h&&along>-RUN_IN-.2&&along<.9*K)return
 }
 if(pack(site,sample)>.05*K)return
 return site
}

// Seeded tries, first beside the runs (`beside`: points along them) where a
// skier will find a kicker, then over the whole core; each is kept well clear
// of the ones before it.
export function coreRamps(g,trees,routes,cabins,blocked=()=>false,{lip=winterLip,chute,guards=[[-1.64,-2.85],[-4.24,-.12]],beside=[],piste=()=>false,most=44}={}){
 const obstacles=[...routes.flat(),...cabins.map(([x,z])=>({x,z})),lip,...guards.map(([x,z])=>({x,z}))]
 const closed=(x,z)=>inIce(x,z,chute)||blocked(x,z)||obstacles.some(p=>(x-p.x)**2+(z-p.z)**2<(.8+.1*K)**2)
 const {sample,x0,x1,z0,z1}=grid(g,true)
 let seed=178*2654435761>>>0
 const next=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const found=[]
 for(let k=0;k<9000;k++){
  const x=x0+1.2*K+next()*(x1-x0-2.4*K),z=z0+1.2*K+next()*(z1-z0-2.4*K)
  if(Math.hypot(x,z)<2.2)continue
  const site=fitCore(sample,x,z,trees,closed,piste)
  if(site)found.push(site)
 }
 const sites=[]
 // A kicker has to kick: on ground too steep for it the deck's last metre still runs downhill.
 const crest=site=>{
  const at=t=>{const [u,v]=point(site,t,0);return deckAt(site,u,v,sample(u,v).y)?.y}
  const lip=at(0),before=at(-.03*K),after=at(.03*K)
  return lip>before+.002&&lip>after
 }
 const take=(site,gap)=>{
  if(sites.length<most&&sites.every(p=>(p.x-site.x)**2+(p.z-site.z)**2>gap**2)&&crest(site))sites.push(site)
 }
 for(let k=0;k<6000&&beside.length;k++){
  const p=beside[Math.floor(next()*beside.length)],a=next()*2*Math.PI,r=.9+2.2*next()
  const x=p.x+r*Math.cos(a),z=p.z+r*Math.sin(a)
  if(x<x0+1.2*K||x>x1-1.2*K||z<z0+1.2*K||z>z1-1.2*K)continue
  const site=fitCore(sample,x,z,trees,closed,piste)
  if(site)take(site,1.15*K)
 }
 for(const site of found)take(site,1.6*K)
 return sites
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
  polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
  uniforms:{paint:{value:texture}},
  vertexShader:`varying float tie,across;varying vec2 st;varying vec3 n;
  attribute vec2 weight;
  void main(){tie=weight.x;across=weight.y;st=uv;n=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying float tie,across;varying vec2 st;varying vec3 n;uniform sampler2D paint;
  void main(){
   float key=dot(normalize(n),normalize(vec3(.9,.81,-.44)));
   // Lit as the ground is (world.mjs), so the packed lane and the deck sit in the slope's own light.
   vec3 N=normalize(n);
   vec3 snow=mix(mix(vec3(.24,.36,.56),vec3(.61,.73,.88),.31+.69*N.y),vec3(1.0,.985,.94),smoothstep(-.36,.83,key));
   float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
   vec3 pigment=texture2D(paint,st).rgb;
   // Tiller ribs down the in-run and up the face, as on a groomed run. They fade where they would alias.
   float P=.016,rib=-.04*cos(6.2831853*across/P)*(1.-smoothstep(P*.18,P*.5,fwidth(across)));
   float deckA=smoothstep(.0,.67,tie+.07*fleck);
   gl_FragColor=vec4(snow*mix(pigment,vec3(1.),.06+.11*fleck)*vec3(.985,.992,1.)+rib+.035*fleck,deckA);
  }`
 })
}

export function rampGeometry(g,sites,core=false){
 const {sample}=grid(g,core)
 const pos=[],uv=[],weights=[],indices=[]
 for(const site of sites){
  for(let j=0;j<=ROWS;j++)for(let i=0;i<=COLS;i++){
   const s=(j-LIP_ROW)*.01*K,q=(i-COLS/2)*rampWidth/COLS
   const [x,z]=point(site,s,q)
   const ground=sample(x,z).y
   const {y,blend,lane}=deck(site,s,q,ground)
   // The in-run is drawn a little see-through, so the slope's own light shows in it; the deck is solid.
   const alpha=Math.max(blend,.42*lane)
   weights.push(alpha,q)
   const a=pos.length/3
   pos.push(x,y,z)
   // The paint keeps its place on the face: the lip is 12 rows from the foot of the art.
   uv.push(i/COLS,1-(j-LIP_ROW+24)/36)
   if(i&&j)indices.push(a-COLS-2,a-1,a-COLS-1,a-1,a,a-COLS-1)
  }
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geometry.setAttribute('weight',new T.Float32BufferAttribute(weights,2))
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
