// Tarns: small lakes sitting on benches of the mountain.
//
// A tarn is cut into the hill the way a real one sits: a headwall behind it
// where the slope was dug away, a flat floor, and a low moraine lip on the
// downhill side that holds the water in. The ground itself is reshaped (the
// same grid everything else stands on), then a flat sheet of ice or water is
// laid at the lake's level.
//
// Three states, painted from photographs of winter lakes: frozen (a white
// sheet with grey-blue wind-scoured patches toward the middle), half frozen
// (a lobed ice shelf round dark navy water, with a pale wet band at its edge),
// and open (dark water that picks up the sky at a low angle, a thin rim of
// shore ice, snow down to the edge).
import * as T from 'three'
import {brush} from './pigment.mjs'

const KINDS=['frozen','half','open']
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
const ease=t=>{t=clamp(t);return t*t*(3-2*t)}
const mix=(a,b,t)=>a+(b-a)*t
const BAND=1.0 // how far past the shore the ground is bent to meet the lake, in lake radii
const RIM=.045 // the moraine lip, mountain units

// The shore is a rounded, slightly kidney-shaped outline; `d` is 1 on it.
function shoreDistance(site,x,z){
 const ax=x-site.x,az=z-site.z,r=Math.hypot(ax,az)
 if(r<1e-6)return 0
 const a=Math.atan2(az,ax)
 return r/(site.R*(1+.16*Math.sin(2*a+site.phase)+.09*Math.sin(3*a+2.1*site.phase)+.04*Math.sin(5*a-site.phase)))
}
// Half frozen: where the open water is, in the same terms (1 on the ice edge).
function holeDistance(site,x,z){
 const ox=site.x+.26*site.R*Math.cos(site.phase*1.7),oz=site.z+.26*site.R*Math.sin(site.phase*1.7)
 const ax=x-ox,az=z-oz,a=Math.atan2(az,ax)
 return Math.hypot(ax,az)/(site.R*.5*(1+.2*Math.sin(3*a+site.phase)+.1*Math.sin(5*a-2*site.phase)))
}

/** Points round a lake at shore distance `d` (1 is the water's edge), as [x, z]. */
export function shoreRing(site,d=1.2,n=28){
 return Array.from({length:n+1},(_,k)=>{
  const a=2*Math.PI*k/n
  let r=site.R*d
  for(let it=0;it<6;it++)r*=d/Math.max(.2,shoreDistance(site,site.x+r*Math.cos(a),site.z+r*Math.sin(a)))
  return [site.x+r*Math.cos(a),site.z+r*Math.sin(a)]
 })
}

/** Flat benches clear of runs, lifts and cabins, flattest first; at most three, well apart. */
export function pondSites(h,seed,blocked,keepOut=[]){
 let s=(seed^0x51ed)>>>0
 const rand=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296)
 const found=[]
 for(let x=-26;x<=26;x+=.5)for(let z=-26;z<=26;z+=.5){
  const r=Math.hypot(x,z)
  if(r<4.5||r>26.5||blocked(x,z,1.7)||keepOut.some(([u,v])=>Math.hypot(u-x,v-z)<2))continue
  let lo=Infinity,hi=-Infinity
  for(let a=0;a<12;a++)for(const rr of [.5,1]){
   const y=h(x+rr*Math.cos(a*Math.PI/6),z+rr*Math.sin(a*Math.PI/6))
   if(y<lo)lo=y
   if(y>hi)hi=y
  }
  if(hi-lo<1.05)found.push({x,z,range:hi-lo})
 }
 found.sort((a,b)=>a.range-b.range)
 const sites=[]
 for(const c of found){
  if(sites.length>=11)break
  if(sites.some(p=>Math.hypot(p.x-c.x,p.z-c.z)<5.5))continue
  // As big as the room allows: the bent ground must stop short of anything built or groomed.
  let clear=1.7
  while(clear<3.2&&!blocked(c.x,c.z,clear+.25))clear+=.25
  const R=clamp((clear-.15)/(1.2+BAND),.72,1.25)
  const site={x:c.x,z:c.z,R,phase:rand()*6.283,kind:KINDS[sites.length%KINDS.length]}
  // The lake's level: a little under the middle of its shore, so it is cut in more than built up.
  let sum=0,min=Infinity,max=-Infinity
  for(let a=0;a<24;a++){
   const y=h(c.x+R*Math.cos(a*Math.PI/12),c.z+R*Math.sin(a*Math.PI/12))
   sum+=y;min=Math.min(min,y);max=Math.max(max,y)
  }
  site.L=sum/24-.12*(max-min)
  sites.push(site)
 }
 return sites
}

/** Bend the mountain grid into each tarn: floor, shore, moraine lip, headwall. */
export function shapePonds(g,sites){
 if(!sites.length)return
 const {position:p,snow}=g.attributes
 for(const site of sites){
  const reach=site.R*1.3*(1+BAND)+.2
  for(let i=0;i<p.count;i++){
   const x=p.getX(i),z=p.getZ(i)
   if(Math.abs(x-site.x)>reach||Math.abs(z-site.z)>reach)continue
   const d=shoreDistance(site,x,z)
   if(d>1+BAND)continue
   // Inside: a shallow dish. Outside: a beach that rises to a low lip, then lets the hill take over.
   const target=d<1?site.L-.006-.13*site.R*(1-d*d)
    :site.L+RIM*Math.sin(Math.PI*clamp((d-1)/.5))+.03*(d-1)
   const w=1-ease((d-1)/BAND)
   p.setY(i,mix(p.getY(i),target,w))
   snow.setX(i,Math.max(snow.getX(i),.06*ease(w*2)))
  }
 }
 p.needsUpdate=true
 g.computeVertexNormals()
}

/** What the skier and everything else needs to know about the lakes. */
export function pondField(sites){
 const near=(x,z)=>{
  for(const site of sites)if(Math.abs(x-site.x)<site.R*1.4&&Math.abs(z-site.z)<site.R*1.4)return site
  return null
 }
 return {
  sites,
  /** The surface to stand on: the lake's level where the ground is under it. */
  cap(y,x,z){
   const site=near(x,z)
   return site&&y<site.L&&shoreDistance(site,x,z)<1.12?site.L:y
  },
  /** 'ice', 'water' or null. */
  at(x,z){
   const site=near(x,z)
   if(!site)return null
   const d=shoreDistance(site,x,z)
   if(d>=1)return null
   if(site.kind==='frozen')return 'ice'
   if(site.kind==='half')return holeDistance(site,x,z)<.96?'water':'ice'
   return d<.86?'water':'ice'
  },
  inside:(x,z,pad=0)=>sites.some(site=>Math.hypot(x-site.x,z-site.z)<site.R*1.35+pad&&shoreDistance(site,x,z)<1.1+pad/site.R),
  /** The nearest dry ground to a point in a lake. */
  exit(x,z){
   const site=near(x,z)
   if(!site)return {x,z}
   const ax=x-site.x,az=z-site.z,r=Math.hypot(ax,az)||1,k=site.R*1.38/r
   return {x:site.x+ax*k,z:site.z+az*k}
  },
 }
}

const vertexShader=`attribute vec2 shore; varying vec2 edge; varying vec3 p;
void main(){edge=shore;p=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`
const fragmentShader=`varying vec2 edge; varying vec3 p;
uniform float kind,time; uniform vec4 site; uniform vec2 hole; uniform sampler2D horizon; uniform vec3 horizonFrame;
float hash(vec2 a){return fract(sin(dot(a,vec2(37.51,71.17)))*4567.89);}
float noise2(vec2 v){vec2 i=floor(v),u=smoothstep(0.,1.,fract(v));return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}
float fbm(vec2 q){return .5*noise2(q)+.3*noise2(q*2.1+7.)+.2*noise2(q*4.3-3.);}
void main(){
 float depth=edge.x,d=edge.y;
 vec2 q=p.xz;
 float ragged=.012*(noise2(q*37.)-.5)+.006*(noise2(q*90.)-.5);
 // The shore is the lake's own outline (smooth), not where the sheet happens to meet the ground's triangles.
 float alpha=(1.-smoothstep(.975,1.,d+1.5*ragged))*smoothstep(-.03,-.015,depth);
 if(alpha<.01)discard;
 vec3 Ld=normalize(vec3(.9,.81,-.44));
 vec3 V=normalize(cameraPosition-p);
 float shade=0.;
 if(horizonFrame.z>0.){
  vec2 hq=(q-horizonFrame.x)/(horizonFrame.y-horizonFrame.x);
  shade=texture2D(horizon,hq).r;
 }
 float bright=.97*(1.-.86*shade);
 // Snow lying on the ice: the same light as flat snow on the mountain.
 vec3 snow=mix(vec3(.61,.73,.88),vec3(1.02,1.003,.968),bright);
 // Where the open water is.
 float water=0.;
 if(kind>1.5)water=1.-smoothstep(.84,.9,d+2.5*ragged);
 else if(kind>.5){
  vec2 o=q-hole;
  float a=atan(o.y,o.x);
  float hd=length(o)/(site.z*.5*(1.+.2*sin(3.*a+site.w)+.1*sin(5.*a-2.*site.w)))+5.*ragged+.07*(noise2(q*9.)-.5);
  water=1.-smoothstep(.97,1.,hd);
  // A pale wet band where the shelf thins toward the water.
  float wet=(1.-smoothstep(1.,1.22,hd))*(1.-water);
  snow=mix(snow,vec3(.63,.76,.83)*(.75+.25*bright),.75*wet);
  snow=mix(snow,vec3(1.03,1.02,1.),(1.-smoothstep(1.,1.025,hd))*(1.-water)*.6);
 }
 // Ice blown clear of snow: soft grey-blue patches toward the middle, streaked by the wind.
 vec2 wind=vec2(dot(q,vec2(.8,.6)),dot(q,vec2(-.6,.8)));
 float patches=fbm(q*2.1/site.z+site.w)+.1*(noise2(vec2(wind.x*2.5,wind.y*11.))-.5);
 float scoured=smoothstep(.5,.66,patches)*smoothstep(.02,.5,1.-d)*(kind>1.5?0.:kind>.5?.55:1.);
 vec3 bareIce=mix(vec3(.64,.75,.84),vec3(.44,.58,.71),fbm(q*8.))*(.72+.28*bright);
 float streak=smoothstep(.3,.7,noise2(vec2(wind.x*4.,wind.y*17.)));
 vec3 ice=mix(snow,bareIce,scoured*(.72+.28*streak));
 // Pressure cracks: bright in clear ice, a faint line through snow.
 float c=abs(noise2(q*4.6+.5*noise2(q*12.))-.5);
 float crack=1.-smoothstep(.0,.008+.5*fwidth(c),c);
 ice+=crack*mix(-.035,.13,scoured)*(1.-smoothstep(.75,1.,d));
 // Drifts reach in from the shore.
 ice=mix(ice,snow,smoothstep(.8,1.,d+.12*(noise2(q*14.)-.5)));
 // Water: dark navy in the deep, green-blue over the shallows, sky at a low angle, a few brush ripples.
 vec2 rq=vec2(wind.x*11.+time*.22,wind.y*64.-time*.06);
 float ripple=noise2(rq)-.5,ripple2=noise2(rq*vec2(2.3,1.7)+9.)-.5;
 vec3 deep=mix(vec3(.15,.38,.44),vec3(.055,.15,.26),smoothstep(.0,.1,depth));
 float glance=pow(1.-max(V.y,0.),3.);
 vec3 sky=mix(vec3(.5,.65,.84),vec3(.8,.87,.95),glance);
 vec3 wet=mix(deep,sky,.1+.62*glance)+.05*ripple*(1.-shade);
 vec3 N=normalize(vec3(ripple*.5,1.,ripple2*.5));
 wet+=(1.-shade)*.55*pow(max(dot(reflect(-Ld,N),V),0.),70.)*vec3(1.,.97,.9);
 vec3 color=mix(ice,wet,water);
 float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
 gl_FragColor=vec4(color+fleck*.02*(1.-water),alpha);
}`

/** The sheets of ice and water, and a few boulders on each shore. `ground` is the uncapped surface. */
export function pondMeshes(sites,ground){
 const group=new T.Group()
 group.name='tarns'
 const materials=[]
 for(const site of sites){
  const n=80,half=site.R*1.32,pos=[],shore=[],index=[]
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
   const x=site.x+half*(2*i/n-1),z=site.z+half*(2*j/n-1)
   pos.push(x,site.L,z)
   shore.push(site.L-ground(x,z),shoreDistance(site,x,z))
   if(i&&j){
    const a=j*(n+1)+i
    index.push(a-n-2,a-1,a-n-1,a-1,a,a-n-1)
   }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('shore',new T.Float32BufferAttribute(shore,2))
  geometry.setIndex(index)
  const material=new T.ShaderMaterial({
   transparent:true,depthWrite:false,vertexShader,fragmentShader,
   uniforms:{kind:{value:KINDS.indexOf(site.kind)},time:{value:0},
    site:{value:new T.Vector4(site.x,site.z,site.R,site.phase)},
    hole:{value:new T.Vector2(site.x+.26*site.R*Math.cos(site.phase*1.7),site.z+.26*site.R*Math.sin(site.phase*1.7))},
    horizon:{value:null},horizonFrame:{value:new T.Vector3(0,1,0)}},
  })
  materials.push(material)
  const mesh=new T.Mesh(geometry,material)
  mesh.name=site.kind+' tarn'
  mesh.renderOrder=-2 // under the skier's shadow, spray and anything else see-through
  group.add(mesh)
 }
 // Boulders along the shore, snow on their tops.
 const pos=[],rgb=[],idx=[]
 let s=1789
 const rand=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296)
 const jitter=a=>a*(2*rand()-1)
 const mark=brush(jitter,pos,rgb,idx)
 const stone=[0x3a4660,0x4b5670,0x5d6478,0x2f3a55],cap=[0xfff8e8,0xf2f5fa,0xe3ecf6]
 for(const site of sites){
  const count=site.kind==='frozen'?5:11
  for(let k=0;k<count;k++){
   const a=rand()*6.283,d=1.0+rand()*.16
   // Walk out along the bearing until the shore distance is d.
   let r=site.R
   for(let it=0;it<6;it++)r*=d/Math.max(.2,shoreDistance(site,site.x+r*Math.cos(a),site.z+r*Math.sin(a)))
   const x=site.x+r*Math.cos(a),z=site.z+r*Math.sin(a),y=Math.max(site.L,ground(x,z))
   const w=.018+rand()*.03,tall=w*(.5+rand()*.35),yaw=rand()*3.14
   const ux=Math.cos(yaw)*w,uz=Math.sin(yaw)*w,across=[-Math.sin(yaw),0,Math.cos(yaw)]
   mark([x-ux,y+tall*.3,z-uz],[x+ux,y+tall*.35,z+uz],across,w*.8,tall,stone[Math.floor(rand()*4)],.3)
   mark([x-ux*.7,y+tall*.75,z-uz*.7+.004],[x+ux*.6,y+tall*.8,z+uz*.6+.004],across,w*.5,tall*.45,stone[2],.5)
   mark([x-ux*.8,y+tall*1.15,z-uz*.8],[x+ux*.75,y+tall*1.2,z+uz*.75],across,w*.72,tall*.32,cap[Math.floor(rand()*3)],.4)
  }
 }
 const rocks=new T.BufferGeometry()
 rocks.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 rocks.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
 rocks.setIndex(idx)
 const boulders=new T.Mesh(rocks,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}))
 boulders.name='shore boulders'
 group.add(boulders)
 group.userData.materials=materials
 group.userData.tick=t=>{for(const m of materials)m.uniforms.time.value=t}
 return group
}
