// Floodlight masts along the groomed race pistes, and the night they are for.
//
// By day a mast is just painted steel with a bank of pale lamps. At night the
// whole picture is washed down to moonlit blue (one multiply pass over the
// finished frame) and each mast lays a warm pool on the piste, with a glow at
// the lamp head. Cabins get lit windows.
import * as T from 'three'

const STEEL=0x27304f,STEEL_LIT=0x8fa2c2,HOUSING=0x171c33,LAMP=0xffecae,SNOW=0xfdf8ea

/** Paint one mast at (x, z) with its bank of lamps looking at (tx, tz); returns its lamp. */
export function mast(P,surface,x,z,tx,tz,height=.46){
 const y=surface(x,z),ty=surface(tx,tz)
 const ax=tx-x,az=tz-z,al=Math.hypot(ax,az)||1,fx=ax/al,fz=az/al
 const across=[-fz,0,fx],top=y+height
 P.mark([x,y-.02,z],[x+fx*.004,top,z+fz*.004],across,.0058,.0058,STEEL,.06)
 P.mark([x+.003,y+.03,z-.002],[x+.004,top-.03,z-.002],across,.0018,.0016,STEEL_LIT,.5)
 // A brace back into the snow, and a drift at the foot.
 P.mark([x-fx*.07,y-.01,z-fz*.07],[x,y+height*.42,z],across,.003,.003,STEEL,.1)
 P.mark([x-.03,y+.004,z-.01],[x+.035,y+.006,z+.012],[0,0,1],.02,.012,SNOW,.4)
 // The bank: a crossbar with four hooded lamps tipped down at the piste.
 const bar=.058
 P.mark([x-across[0]*bar,top-.012,z-across[2]*bar],[x+across[0]*bar,top-.012,z+across[2]*bar],[0,1,0],.004,.004,STEEL,.08)
 for(let k=0;k<4;k++){
  const o=(k-1.5)*bar*.62,bx=x+across[0]*o,bz=z+across[2]*o
  const front=[bx+fx*.022,top-.026,bz+fz*.022]
  P.mark([bx-fx*.004,top-.006,bz-fz*.004],front,across,.0105,.0095,HOUSING,.04)
  P.mark([front[0]-fx*.003,front[1]+.002,front[2]-fz*.003],[front[0]+fx*.0025,front[1]-.0015,front[2]+fz*.0025],across,.0078,.007,LAMP,.02)
 }
 return {x:x+fx*.02,y:top-.024,z:z+fz*.02,tx,ty,tz}
}

/** Paint masts along the outside of each run; returns their lamps. */
export function lightMasts(P,surface,runs,{spacing=1.9,height=.46,blocked=()=>false}={}){
 const lamps=[]
 for(const run of runs){
  let side=run.id%2?1:-1
  for(let s=1.1;s<run.length-1.3;s+=spacing,side=-side){
   const p=run.at(s)
   if(p.weight<.9)continue
   const u=side*(p.halfWidth+.15)
   const x=p.x+p.dz*u,z=p.z-p.dx*u
   if(blocked(x,z,.12))continue
   // The lamps look across at a spot just past the middle of the piste.
   lamps.push(mast(P,surface,x,z,p.x-p.dz*side*.12,p.z+p.dx*side*.12,height))
  }
 }
 return lamps
}

// The light through a day, as [hour, the wash the frame is multiplied by (r, g, b), how far the lamps are up].
// The sun itself does not move (the shadows are baked); the hour is told by colour and by the lamps.
const DAY=[
 [0,.25,.32,.55,1],[5,.25,.32,.55,1],[6,.58,.5,.64,.7],[6.75,1,.85,.74,.1],[8,1,.94,.88,0],[9.5,1,1,1,0],
 [16,1,1,1,0],[17.5,1,.85,.66,.08],[18.5,.86,.55,.54,.7],[19.5,.42,.42,.67,1],[21,.25,.32,.55,1],[24,.25,.32,.55,1],
]
/** The wash and lamp level at an hour of the day (0 to 24). */
export function lightAt(hour){
 hour=((hour%24)+24)%24
 let k=1
 while(k<DAY.length-1&&DAY[k][0]<hour)k++
 const a=DAY[k-1],b=DAY[k],t=(hour-a[0])/Math.max(1e-6,b[0]-a[0]),u=t*t*(3-2*t)
 return {tint:[1,2,3].map(i=>a[i]+(b[i]-a[i])*u),lamps:a[4]+(b[4]-a[4])*u}
}
/** What that hour is called. */
export const hourName=hour=>hour<5||hour>=21?'night':hour<6.25?'dawn':hour<7.5?'sunrise':hour<10?'morning':hour<15.5?'day':hour<17?'afternoon':hour<18?'golden hour':hour<19?'sunset':'dusk'

function glowTexture(){
 const c=document.createElement('canvas')
 c.width=c.height=64
 const g=c.getContext('2d'),r=g.createRadialGradient(32,32,0,32,32,32)
 r.addColorStop(0,'rgba(255,250,232,1)')
 r.addColorStop(.18,'rgba(255,226,160,.75)')
 r.addColorStop(.5,'rgba(255,190,110,.2)')
 r.addColorStop(1,'rgba(255,170,90,0)')
 g.fillStyle=r
 g.fillRect(0,0,64,64)
 return new T.CanvasTexture(c)
}

/**
 * Everything that only shows at night. `windows` are extra small glows
 * ([x, y, z]). The returned group's userData.setNight(0..1) turns it up.
 */
export function nightLights(lamps,surface,windows=[]){
 const group=new T.Group()
 group.name='night'
 // The wash: multiply the finished frame toward moonlight.
 const tint=new T.Vector3(1,1,1)
 const wash=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
  uniforms:{tint:{value:tint}},
  vertexShader:`void main(){gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`uniform vec3 tint;void main(){gl_FragColor=vec4(tint,1.);}`,
  transparent:true,depthTest:false,depthWrite:false,
  blending:T.CustomBlending,blendEquation:T.AddEquation,
  blendSrc:T.DstColorFactor,blendDst:T.ZeroFactor,blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,
 }))
 wash.frustumCulled=false
 wash.renderOrder=1000
 group.add(wash)
 // Pools of light, draped on the snow under each bank.
 const pos=[],fall=[],index=[],sectors=28,rings=7
 for(const lamp of lamps){
  const base=pos.length/3
  // Longer across the piste than along it: the bank is a row.
  const ax=lamp.tx-lamp.x,az=lamp.tz-lamp.z,al=Math.hypot(ax,az)||1,fx=ax/al,fz=az/al
  pos.push(lamp.tx,lamp.ty+.004,lamp.tz)
  fall.push(1)
  for(let r=1;r<=rings;r++)for(let k=0;k<sectors;k++){
   const a=2*Math.PI*k/sectors,u=Math.cos(a)*1.45*r/rings,v=Math.sin(a)*1.1*r/rings
   const x=lamp.tx+fx*u-fz*v,z=lamp.tz+fz*u+fx*v
   pos.push(x,surface(x,z)+.004,z)
   fall.push(1-r/rings)
   const i=base+1+(r-1)*sectors+k,j=base+1+(r-1)*sectors+(k+1)%sectors
   if(r===1)index.push(base,i,j)
   else index.push(i-sectors,i,j,i-sectors,j,j-sectors)
  }
 }
 const poolGeometry=new T.BufferGeometry()
 poolGeometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 poolGeometry.setAttribute('fall',new T.Float32BufferAttribute(fall,1))
 poolGeometry.setIndex(index)
 const pools=new T.Mesh(poolGeometry,new T.ShaderMaterial({
  uniforms:{night:{value:0}},
  vertexShader:`attribute float fall;varying float f;void main(){f=fall;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying float f;uniform float night;
  void main(){
   float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
   float k=f*f*(3.-2.*f);
   gl_FragColor=vec4(vec3(1.,.88,.63)*(.6*k+.2*k*k+.02*fleck*k)*night,1.);
  }`,
  transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,
  polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
 }))
 pools.renderOrder=1001
 pools.frustumCulled=false
 group.add(pools)
 // Glows: one at each lamp head, a faint haze over each pool (so a skier in it is lit too), cabin windows.
 const texture=glowTexture()
 const sprites=(points,size,strength)=>{
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points.flat(),3))
  const m=new T.Points(g,new T.PointsMaterial({map:texture,size,sizeAttenuation:true,transparent:true,opacity:0,
   depthWrite:false,blending:T.AdditiveBlending}))
  m.userData.strength=strength
  m.renderOrder=1002
  m.frustumCulled=false
  group.add(m)
  return m
 }
 const glows=[
  sprites(lamps.filter(l=>!l.dim).map(l=>[l.x,l.y,l.z]),.56,1),
  sprites(lamps.map(l=>[l.tx,l.ty+.09,l.tz]),1.2,.06),
  sprites(windows,.2,1),
 ]
 // --- Lamps that follow the skier over the outer mountain, which is streamed and has no fixed masts:
 // a fixed number of slots (pole, lamp glow, pool), filled a couple a frame from whatever is near. ---
 const CAP=96,RS=12,RR=3,PV=1+RS*RR
 const rPos=new Float32Array(CAP*PV*3).fill(-999),rFall=new Float32Array(CAP*PV),rIndex=[]
 for(let n=0;n<CAP;n++){
  const base=n*PV
  rFall[base]=1
  for(let r=1;r<=RR;r++)for(let k=0;k<RS;k++){
   rFall[base+1+(r-1)*RS+k]=1-r/RR
   const i=base+1+(r-1)*RS+k,j=base+1+(r-1)*RS+(k+1)%RS
   if(r===1)rIndex.push(base,i,j)
   else rIndex.push(i-RS,i,j,i-RS,j,j-RS)
  }
 }
 const roamGeometry=new T.BufferGeometry()
 roamGeometry.setAttribute('position',new T.BufferAttribute(rPos,3))
 roamGeometry.setAttribute('fall',new T.BufferAttribute(rFall,1))
 roamGeometry.setIndex(rIndex)
 // These pools are laid over ground sampled at a few points only, so they are not tested against the snow:
 // tested, the hill cut them into shards wherever it rose between the samples.
 const roamMaterial=pools.material.clone()
 roamMaterial.uniforms.night=pools.material.uniforms.night
 roamMaterial.depthTest=false
 const roamPools=new T.Mesh(roamGeometry,roamMaterial)
 roamPools.renderOrder=1001
 roamPools.frustumCulled=false
 const roamHeads=sprites(Array.from({length:CAP},()=>[0,-999,0]),.56,1)
 const roamHaze=sprites(Array.from({length:CAP},()=>[0,-999,0]),1.2,.06)
 const poles=new T.InstancedMesh(new T.BoxGeometry(.012,1,.012).translate(0,.5,0),new T.MeshBasicMaterial({color:STEEL}),CAP)
 poles.frustumCulled=false
 const hidden=new T.Matrix4().makeScale(0,0,0),placed=new T.Matrix4()
 for(let n=0;n<CAP;n++)poles.setMatrixAt(n,hidden)
 group.add(roamPools,poles)
 const slots=new Array(CAP).fill(null),held=new Map()
 let level=0
 function clearSlot(n){
  held.delete(slots[n])
  slots[n]=null
  for(let v=0;v<PV;v++)rPos[3*(n*PV+v)+1]=-999
  roamHeads.geometry.attributes.position.setY(n,-999)
  roamHaze.geometry.attributes.position.setY(n,-999)
  poles.setMatrixAt(n,hidden)
 }
 /**
  * wanted: [{key, x, z, tx, tz}] nearest first, a mast at (x, z) lighting the snow at (tx, tz).
  * heightAt(x, z): the snow anywhere on the mountain. Fills at most `budget` new ones a call.
  */
 group.userData.roam=(wanted,heightAt,budget=2)=>{
  if(level<=.02)return
  const keep=new Set(wanted.slice(0,CAP).map(w=>w.key))
  let changed=false
  for(let n=0;n<CAP;n++)if(slots[n]&&!keep.has(slots[n])){clearSlot(n);changed=true}
  for(const w of wanted.slice(0,CAP)){
   if(budget<=0)break
   if(held.has(w.key))continue
   const n=slots.indexOf(null)
   if(n<0)break
   budget--
   changed=true
   slots[n]=w.key
   held.set(w.key,n)
   const y=heightAt(w.x,w.z),ty=heightAt(w.tx,w.tz)
   const ax=w.tx-w.x,az=w.tz-w.z,al=Math.hypot(ax,az)||1,fx=ax/al,fz=az/al
   const put=(v,x,yy,z)=>{rPos[3*(n*PV+v)]=x;rPos[3*(n*PV+v)+1]=yy;rPos[3*(n*PV+v)+2]=z}
   put(0,w.tx,ty+.03,w.tz)
   for(let r=1;r<=RR;r++)for(let k=0;k<RS;k++){
    const a=2*Math.PI*k/RS,u=Math.cos(a)*1.45*r/RR,v=Math.sin(a)*1.1*r/RR
    const x=w.tx+fx*u-fz*v,z=w.tz+fz*u+fx*v
    put(1+(r-1)*RS+k,x,heightAt(x,z)+.03,z)
   }
   roamHeads.geometry.attributes.position.setXYZ(n,w.x,y+.46,w.z)
   roamHaze.geometry.attributes.position.setXYZ(n,w.tx,ty+.09,w.tz)
   placed.makeScale(1,.47,1).setPosition(w.x,y-.02,w.z)
   poles.setMatrixAt(n,placed)
  }
  if(changed){
   roamGeometry.attributes.position.needsUpdate=true
   roamHeads.geometry.attributes.position.needsUpdate=true
   roamHaze.geometry.attributes.position.needsUpdate=true
   poles.instanceMatrix.needsUpdate=true
  }
 }
 /** Set the hour of the day (0 to 24): the wash over the frame, and how far up the lamps are. */
 group.userData.setTime=hour=>{
  const {tint:[r,g,b],lamps:v}=lightAt(hour)
  level=v
  group.visible=v>0||r<.999||g<.999||b<.999
  tint.set(r,g,b)
  pools.material.uniforms.night.value=v
  for(const g of [...glows,roamHeads,roamHaze])g.material.opacity=v*g.userData.strength
  pools.visible=roamPools.visible=poles.visible=v>0
  poles.visible=v>0
  for(const g of [...glows,roamHeads,roamHaze])g.visible=v>0
 }
 group.userData.lamps=()=>level
 group.userData.setTime(12)
 return group
}
