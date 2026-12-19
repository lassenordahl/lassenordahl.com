// Cliff drops: bands of rock to ski off.
//
// On an even, open pitch the snow above a line is built up into a bench and the
// ground below it is left where it was, so the slope breaks in a step a few
// metres high with bare rock showing on its face. Ridden at speed the skier
// leaves the bench and lands on the pitch below; the face itself is rock.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
const ease=t=>{t=clamp(t);return t*t*(3-2*t)}

const BENCH=3.2  // how far up the hill the bench is built, mountain units
const FACE=.2    // the step itself
const HALF=1.25  // half its width across the hill
const LANDING=4  // clear pitch needed below

/** Where (x, z) sits on a cliff: s down the hill from its edge, q across. */
const frame=(site,x,z)=>{
 const rx=x-site.x,rz=z-site.z
 return [rx*site.dx+rz*site.dz,rx*site.dz-rz*site.dx]
}

/** Is (x, z) on a cliff, its bench or its landing? */
export const onCliff=(sites,x,z,pad=0)=>sites.some(site=>{
 const [s,q]=frame(site,x,z)
 return s>-BENCH-pad&&s<LANDING+pad&&Math.abs(q)<HALF+pad
})

/**
 * Even pitches with room above and below, spread round the mountain.
 * h(x, z): the ground. closed(x, z, pad): taken by something else.
 */
export function cliffSites(h,seed,closed,{most=7,reach=26}={}){
 let s=(seed^0xc11ff)>>>0
 const rand=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296)
 const found=[]
 for(let k=0;k<9000;k++){
  const a=rand()*2*Math.PI,r=7+rand()*(reach-7-LANDING)
  const x=r*Math.sin(a),z=r*Math.cos(a)
  const e=.6,gx=h(x-e,z)-h(x+e,z),gz=h(x,z-e)-h(x,z+e),d=Math.hypot(gx,gz),grade=d/(2*e)
  if(grade<.24||grade>.7)continue
  const site={x,z,dx:gx/d,dz:gz/d,grade,drop:.3+.16*rand()}
  // The pitch has to hold its line from the top of the bench to the foot of the landing, right across.
  let rough=0,ok=true
  for(let t=-BENCH;t<=LANDING&&ok;t+=.4)for(const q of [-HALF,0,HALF]){
   const u=x+t*site.dx+q*site.dz,v=z+t*site.dz-q*site.dx
   if(Math.max(Math.abs(u),Math.abs(v))>reach+1.5||closed(u,v,.7)){ok=false;break}
   rough=Math.max(rough,Math.abs(h(u,v)-(h(x,z)-grade*t)))
  }
  if(ok&&rough<1)found.push({...site,rough})
 }
 found.sort((p,q)=>p.rough-q.rough)
 const sites=[]
 for(const c of found){
  if(sites.length>=most)break
  if(sites.every(p=>Math.hypot(p.x-c.x,p.z-c.z)>6.5))sites.push(c)
 }
 return sites
}

/** Build the benches into the mesh and strip the snow from the faces. */
export function shapeCliffs(g,sites){
 if(!sites.length)return
 const p=g.attributes.position.array,snow=g.attributes.snow.array
 for(let i=0;i<snow.length;i++){
  const x=p[3*i],z=p[3*i+2]
  for(const site of sites){
   if(Math.abs(x-site.x)>BENCH+2||Math.abs(z-site.z)>BENCH+2)continue
   const [s,q]=frame(site,x,z)
   if(s<-BENCH||s>FACE)continue
   // Full height across the middle, falling away to nothing at the ends, so it can be skied round.
   const across=1-ease((Math.abs(q)-HALF+.55)/.55)
   if(!across)continue
   const rise=s<0?ease(1+s/BENCH):1-s/FACE
   p[3*i+1]+=site.drop*rise*across
   // Rock on the face: too steep to hold snow.
   if(s>-.04&&across>.5)snow[i]=Math.min(snow[i],.002)
  }
 }
 g.attributes.position.needsUpdate=true
 g.attributes.snow.needsUpdate=true
}
