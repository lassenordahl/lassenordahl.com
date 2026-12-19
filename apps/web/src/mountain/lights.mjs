// Floodlight masts along the groomed race pistes, and the night they are for.
//
// By day a mast is just painted steel with a bank of pale lamps. At night the
// whole picture is washed down to moonlit blue (one multiply pass over the
// finished frame) and each mast lays a warm pool on the piste, with a glow at
// the lamp head. Cabins get lit windows.
import * as T from 'three'

const STEEL=0x27304f,STEEL_LIT=0x8fa2c2,HOUSING=0x171c33,LAMP=0xffecae,SNOW=0xfdf8ea

/** Paint masts along the outside of each run; returns their lamps. */
export function lightMasts(P,surface,runs,{spacing=1.9,height=.46,blocked=()=>false}={}){
 const lamps=[]
 for(const run of runs){
  let side=run.id%2?1:-1
  for(let s=1.1;s<run.length-1.3;s+=spacing,side=-side){
   const p=run.at(s)
   if(p.weight<.9)continue
   const u=side*(p.halfWidth+.15)
   const x=p.x+p.dz*u,z=p.z-p.dx*u,y=surface(x,z)
   if(blocked(x,z,.12))continue
   // The lamps look across at a spot just past the middle of the piste.
   const tx=p.x-p.dz*side*.12,tz=p.z+p.dx*side*.12,ty=surface(tx,tz)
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
   lamps.push({x:x+fx*.02,y:top-.024,z:z+fz*.02,tx,ty,tz})
  }
 }
 return lamps
}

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
   const a=2*Math.PI*k/sectors,u=Math.cos(a)*1.05*r/rings,v=Math.sin(a)*.8*r/rings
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
   gl_FragColor=vec4(vec3(1.,.87,.6)*(.5*k+.12*k*k+.02*fleck*k)*night,1.);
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
  sprites(lamps.map(l=>[l.x,l.y,l.z]),.42,1),
  sprites(lamps.map(l=>[l.tx,l.ty+.09,l.tz]),1.1,.06),
  sprites(windows,.14,.9),
 ]
 group.userData.setNight=v=>{
  v=Math.max(0,Math.min(1,v))
  group.visible=v>0
  tint.set(1-.74*v,1-.66*v,1-.44*v)
  pools.material.uniforms.night.value=v
  for(const g of glows)g.material.opacity=v*g.userData.strength
 }
 group.userData.setNight(0)
 return group
}
