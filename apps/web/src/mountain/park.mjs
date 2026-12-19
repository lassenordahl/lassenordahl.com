// The terrain park: its own groomed lane with a fenced, gated start, two
// boxes to slide, and a line of three kickers, roped off down both sides.
//
// The lane is a run like the others (groom.mjs grades and packs it), found on
// whatever even fall line the mountain has spare. The kickers are ordinary
// ramp sites (ramps.mjs), so they are built and ridden like every other ramp.
// The boxes are part of the surface: `cap` raises the ground to their decks.
import * as T from 'three'
import {makeRun} from './groom.mjs'
import {painter,netFence,ropeLine,runEdge,crossedPoles,withOpenings} from './fences.mjs'

const LENGTH=5.6,HALF=.6
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
const ease=t=>{t=clamp(t);return t*t*(3-2*t)}

/** An even, unclaimed fall line for the park, or null if the mountain has none. */
export function planPark(h,seed,blocked,keepOut=[],reach=20.5){
 let best=1,winner=null
 for(let i=0;i<120;i++){
  const a=i*Math.PI/60+(Math.abs(seed)%13)*.004,dx=Math.sin(a),dz=Math.cos(a)
  for(let r0=4.5;r0+LENGTH<=reach;r0+=.5){
   const at=t=>[(r0+t*LENGTH)*dx,(r0+t*LENGTH)*dz]
   const y0=h(...at(0)),drop=y0-h(...at(1)),grade=drop/LENGTH
   if(grade<.2||grade>.5)continue
   const steep=1.2*Math.abs(grade-.32)
   let cost=steep
   for(let k=0;k<=16&&cost<best;k++){
    const [x,z]=at(k/16)
    if(blocked(x,z,1.1)||keepOut.some(([u,v])=>Math.hypot(u-x,v-z)<1.4)){cost=Infinity;break}
    for(const u of [-.55,0,.55])cost=Math.max(cost,Math.abs(h(x+u*dz,z-u*dx)-(y0-drop*k/16))+steep)
   }
   if(cost<best){best=cost;winner=[0,.25,.5,.75,1].map(at)}
  }
 }
 return winner&&makeRun(6,winner,HALF)
}

function banner(){
 if(typeof document==='undefined')return null
 const c=document.createElement('canvas')
 c.width=256;c.height=64
 const g=c.getContext('2d')
 g.fillStyle='#ff6a22';g.fillRect(0,0,256,64)
 g.fillStyle='#e2481a';g.fillRect(0,52,256,12)
 g.fillStyle='#fff6e2'
 g.font='900 44px Poppins, sans-serif'
 g.textAlign='center';g.textBaseline='middle'
 g.fillText('PARK',128,28)
 const t=new T.CanvasTexture(c)
 t.anisotropy=4
 return t
}

/**
 * Build the park on its graded run. `surface` is the finished ground.
 * Returns what stands there (solid), what is skied through (soft), what is
 * ridden over (decks), the kicker sites, and `cap` / `onBox` for the surface.
 */
/** Several parks as one: what world.mjs and the skier ask of a park, answered by all of them. */
export function joinParks(parks){
 if(!parks.length)return null
 if(parks.length===1)return {...parks[0],entries:[parks[0].entry]}
 const group=new T.Group()
 group.name='Terrain parks'
 for(const p of parks)group.add(p.group)
 return {
  group,soft:parks.flatMap(p=>p.soft),skip:parks.flatMap(p=>p.skip),ropes:parks.flatMap(p=>p.ropes),ramps:parks.flatMap(p=>p.ramps),
  entry:parks[0].entry,middle:parks[0].middle,entries:parks.map(p=>p.entry),
  cap:(y,x,z)=>{for(const p of parks)y=p.cap(y,x,z);return y},
  onBox:(x,z)=>parks.some(p=>p.onBox(x,z)),
 }
}

export function buildPark(run,surface){
 const solid=painter(611),soft=painter(612),deck=painter(613)
 const spot=(s,u)=>{const p=run.at(s);return {x:p.x+p.dz*u,z:p.z-p.dx*u,dx:p.dx,dz:p.dz}}

 // The start: netting down both sides, and a gate to drop in under.
 for(const side of [-1,1])netFence(solid,surface,runEdge(run,.12,1.5,side,.03))
 const gate=run.at(.5),posts=[-1,1].map(side=>{
  const u=side*(gate.halfWidth+.06),x=gate.x+gate.dz*u,z=gate.z-gate.dx*u
  return {x,z,y:surface(x,z)}
 })
 const top=Math.max(posts[0].y,posts[1].y)+.3
 for(const p of posts){
  solid.mark([p.x,p.y-.02,p.z],[p.x,top+.02,p.z],[gate.dx,0,gate.dz],.007,.007,0x27304f,.05)
  solid.mark([p.x+.003,p.y+.03,p.z],[p.x+.003,top-.02,p.z],[gate.dx,0,gate.dz],.002,.002,0x8fa2c2,.5)
  solid.mark([p.x-.03,p.y+.004,p.z],[p.x+.03,p.y+.006,p.z],[0,0,1],.02,.012,0xfdf8ea,.4)
 }
 const sign=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({map:banner(),side:T.DoubleSide,toneMapped:false}))
 const [a,b]=posts
 sign.geometry.setAttribute('position',new T.Float32BufferAttribute([a.x,top-.075,a.z,b.x,top-.075,b.z,b.x,top,b.z,a.x,top,a.z],3))
 sign.geometry.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,1,1,0,1],2))
 sign.geometry.setIndex([0,1,2,0,2,3])
 sign.name='Park banner'

 // Below the fences: rope lines to the bottom, and crossed poles where the lane ends.
 // Openings every 20 m or so, 5 m wide: ways in from the open snow either side, and out again.
 for(const side of [-1,1])for(const piece of withOpenings(runEdge(run,1.7,run.length-1.2,side,.07,.13),{every:1.5,width:.4,first:.8}))
  ropeLine(soft,surface,piece)
 for(const side of [-1,1]){
  const e=spot(run.length-1.1,side*(HALF+.08))
  crossedPoles(soft,surface,e.x,e.z,Math.atan2(e.dx,-e.dz))
 }

 // Boxes: a snow lip up to a slick deck. One flat, one rainbow.
 const boxes=[
  {s:1.7,u:-.44,len:.46,half:.05,h:.03,arch:0,side:0x1f8a9a,trim:0x136273},
  {s:1.8,u:.44,len:.5,half:.046,h:.026,arch:.03,side:0xd93a78,trim:0x9c2457},
 ].map(spec=>{
  const o=spot(spec.s,spec.u),lip=.2
  const y0=surface(o.x,o.z),y1=surface(o.x+o.dx*spec.len,o.z+o.dz*spec.len)
  const box={...spec,...o,lip,y0,y1}
  const at=(s,q,y)=>[o.x+o.dx*s+o.dz*q,y,o.z+o.dz*s-o.dx*q]
  const base=s=>y0+(y1-y0)*s/spec.len
  const deckY=s=>base(s)+spec.h+spec.arch*4*clamp(s/spec.len)*(1-clamp(s/spec.len))
  const n=12,w=spec.half
  for(let k=0;k<n;k++){
   const s0=spec.len*k/n,s1=spec.len*(k+1)/n
   // Deck, a dark coping line down each edge, and the painted sides.
   deck.quad(at(s0,-w,deckY(s0)),at(s0,w,deckY(s0)),at(s1,w,deckY(s1)),at(s1,-w,deckY(s1)),k%2?0xe6edf5:0xd4dfec)
   for(const side of [-1,1]){
    deck.quad(at(s0,side*w,deckY(s0)+.0008),at(s0,side*(w-.007),deckY(s0)+.0008),at(s1,side*(w-.007),deckY(s1)+.0008),at(s1,side*w,deckY(s1)+.0008),0x27304f)
    deck.quad(at(s0,side*w,base(s0)-.012),at(s1,side*w,base(s1)-.012),at(s1,side*w,deckY(s1)),at(s0,side*w,deckY(s0)),k%3?spec.side:spec.trim)
   }
  }
  deck.quad(at(spec.len,-w,base(spec.len)-.012),at(spec.len,w,base(spec.len)-.012),at(spec.len,w,deckY(spec.len)),at(spec.len,-w,deckY(spec.len)),spec.trim)
  // The lip: packed snow, sunlit on top and blue down its flanks.
  for(let k=0;k<6;k++){
   const s0=-lip+lip*k/6,s1=-lip+lip*(k+1)/6
   const r0=base(s0)+spec.h*ease(1+s0/lip),r1=base(s1)+spec.h*ease(1+s1/lip)
   const w0=w*1.5,w1=w*1.5
   deck.quad(at(s0,-w0,r0),at(s0,w0,r0),at(s1,w1,r1),at(s1,-w1,r1),0xeef2f8)
   for(const side of [-1,1])deck.quad(at(s0,side*w0,r0),at(s1,side*w1,r1),at(s1,side*(w1+.03),base(s1)-.004),at(s0,side*(w0+.03),base(s0)-.004),0xa9c3e3)
  }
  return box
 })
 function boxTop(x,z){
  let top=-Infinity
  for(const b of boxes){
   const rx=x-b.x,rz=z-b.z,s=rx*b.dx+rz*b.dz
   if(s<-b.lip||s>b.len)continue
   const q=rx*b.dz-rz*b.dx
   if(Math.abs(q)>(s<0?b.half*1.5:b.half))continue
   const base=b.y0+(b.y1-b.y0)*s/b.len
   const t=clamp(s/b.len)
   top=Math.max(top,s<0?base+b.h*ease(1+s/b.lip):base+b.h+b.arch*4*t*(1-t))
  }
  return top
 }

 // Two kickers down the middle, far enough apart that one's landing is clear of the next one's in-run
 // (a kicker is about .6 long with a packed lane above it, ramps.mjs). The boxes sit either side of the first in-run.
 const ramps=[[2.6,0],[4.65,0]].filter(([s])=>s<run.length-.9).map(([s,u])=>{
  const o=spot(s,u)
  const grade=(surface(o.x-.16*o.dx,o.z-.16*o.dz)-surface(o.x+.16*o.dx,o.z+.16*o.dz))/.32
  return {x:o.x,z:o.z,dx:o.dx,dz:o.dz,grade:clamp(grade,.14,.6),y:surface(o.x,o.z),park:true}
 })

 const group=new T.Group()
 group.name='Terrain park'
 const fences=solid.mesh('Park fences and gate'),ropes=soft.mesh('Park rope lines'),decks=deck.mesh('Park boxes')
 group.add(fences,sign,ropes,decks)
 const start=run.at(.25)
 return {
  group,soft:[],skip:[decks,sign,ropes],ropes:soft.ropes,ramps,
  entry:{x:start.x,z:start.z,heading:Math.atan2(start.dx,start.dz)},
  middle:run.at(run.length*.45),
  cap:(y,x,z)=>Math.max(y,boxTop(x,z)),
  onBox:(x,z)=>boxTop(x,z)>-Infinity,
 }
}
