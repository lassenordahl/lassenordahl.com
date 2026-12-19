// Race gates that fold (src/mountain/gates.mjs), the slalom course (race.mjs)
// and the slalom ski that is meant to carve it.
// Run from apps/web: node --test scripts/gates.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {raceCourse,courseKind} from '../src/mountain/race.mjs'
import {createGates} from '../src/mountain/gates.mjs'
import {plane,run as ride} from '../src/skier/ride/strips.mjs'

const M=.075
// A straight piste down +z on a 16° slope, as wide as the real ones.
const piste=id=>({id,length:14,at:s=>({x:0,z:s,dx:0,dz:1,halfWidth:.44})})
const height=(x,z)=>-Math.tan(16*Math.PI/180)*z
const build=id=>{
  const mesh=raceCourse(height,piste(id))
  return {mesh,gates:createGates([mesh],{metre:M,groundAt:height})}
}
const tilt=p=>Math.hypot(p.tx,p.tz)
const skier=(pole,{u=0,back=3,speed=15,edge=0,up=0}={})=>{
  // `u` metres to the pole's right (so the pole is on the skier's left), `back` metres short of it.
  const p=[pole.px-u,pole.py+back*Math.tan(16*Math.PI/180)+up,pole.pz-back]
  return {p,v:[0,0,speed],yaw:0,edge,grounded:up===0,yawRate:0}
}
// Ski past a pole at a steady speed; returns the hits and the most the pole leaned.
function pass(gates,pole,opts){
  const s=skier(pole,opts),hits=[],dt=1/120
  let most=0,under=0
  for(let t=0;t<1.2;t+=dt){
    s.p[2]+=s.v[2]*dt
    s.p[1]=height(s.p[0],s.p[2])+(opts.up||0)
    hits.push(...gates.touch(s))
    gates.update(dt)
    most=Math.max(most,tilt(pole))
    if(Math.abs(s.p[2]-pole.pz)<.15)under=tilt(pole)
  }
  return {hits,most,under,s}
}
const settle=(gates,seconds=4)=>{for(let t=0;t<seconds;t+=1/60)gates.update(1/60)}

test('the second race piste is a slalom: single poles, closer together, the ladder through both',()=>{
  assert.equal(courseKind(piste(0)),'gs')
  assert.equal(courseKind(piste(1)),'slalom')
  const gs=raceCourse(height,piste(0)).userData,sl=raceCourse(height,piste(1)).userData
  assert(sl.spacing<gs.spacing*.85)
  assert(sl.gates.length>gs.gates.length)
  for(const [i,g] of sl.gates.entries()){
    assert.equal(g.kind,'slalom')
    assert.equal(g.poles.length,2)
    const side=i%2?1:-1,[turning,outside]=g.poles
    // Turning pole about .85 m off the line; the gate is 4 m wide and stays on the piste.
    assert(Math.abs(side*turning.x/M-.85)<.05,`turning pole ${turning.x/M}`)
    assert(Math.abs((outside.x-turning.x)*side/M-4)<.05)
    assert(Math.abs(outside.x)<.44)
    if(i)assert(Math.abs(g.s-sl.gates[i-1].s-sl.spacing)<1e-9)
  }
  // Every vertex hangs from a pole of its own course, or stays put.
  for(const u of [gs,sl]){
    const {feet,a,b,t,rest}=u.fold
    assert.equal(a.length*3,rest.length)
    assert(a.every((k,i)=>k>=-1&&k<feet.length&&b[i]>=-1&&b[i]<feet.length&&t[i]>=0&&t[i]<=1))
    assert.equal(feet.length,u.gates.length*(u.kind==='slalom'?2:4))
  }
})

test('a pole run over lies flat under the skis, then springs back and stands still',()=>{
  const {mesh,gates}=build(1)
  const pole=gates.poles.find(p=>p.turning)
  const rest=Float32Array.from(mesh.geometry.attributes.position.array)
  const {hits,most,under,s}=pass(gates,pole,{u:0})
  assert.equal(hits.length,1)
  assert.equal(hits[0].how,'over')
  assert.equal(hits[0].kind,'slalom')
  assert(hits[0].keep>.95&&hits[0].keep<1,'costs a little speed, no more')
  assert(under>1.4,`flat under the skis: ${under}`)
  assert(pole.tz>0||tilt(pole)<1e-9,'laid over the way the skier was going')
  assert(s.p[2]>pole.pz+5,'and the skier carried on')
  // The drawn pole went down with it.
  const top=i=>mesh.geometry.attributes.position.array[i*3+1]
  settle(gates)
  assert.equal(tilt(pole),0)
  assert.deepEqual(Array.from(mesh.geometry.attributes.position.array),Array.from(rest))
  assert(Number.isFinite(top(0)))
})

test('the drawn pole follows the hinge and never stretches',()=>{
  const {mesh,gates}=build(1)
  const pole=gates.poles[0],{a,rest}=mesh.userData.fold
  const mine=[...a.keys()].filter(i=>a[i]===0)
  const s=skier(pole,{u:0,back:.2})
  gates.touch(s);gates.update(1/60);gates.touch(s);gates.update(1/60)
  assert(tilt(pole)>1)
  const now=mesh.geometry.attributes.position.array
  let lowered=0
  for(const i of mine){
    const d=k=>Math.hypot(k[i*3]-pole.x,k[i*3+1]-pole.y,k[i*3+2]-pole.z)
    if(rest[i*3+1]-pole.y>.003)assert(Math.abs(d(now)-d(rest))<1e-6,'same distance from the hinge')
    if(now[i*3+1]<rest[i*3+1]-.01)lowered++
  }
  assert(lowered>mine.length/2)
})

test('carved round the turning pole it is blocked aside; wide of it nothing is touched',()=>{
  const {gates}=build(1)
  const pole=gates.poles.find(p=>p.turning)
  // Feet .7 m outside the pole, laid into a left turn: the body crosses the pole's foot.
  const blocked=pass(gates,pole,{u:.7,edge:-.9})
  assert.equal(blocked.hits.length,1)
  assert.equal(blocked.hits[0].how,'block')
  assert.equal(blocked.hits[0].left,true)
  assert(blocked.hits[0].keep>.99)
  assert(blocked.most>.9&&blocked.most<1.45,`knocked over, not pinned flat: ${blocked.most}`)
  settle(gates)
  // The same line standing upright, or leaning the other way, misses it.
  assert.equal(pass(gates,pole,{u:.7,edge:0}).hits.length,0)
  assert.equal(pass(gates,pole,{u:.7,edge:.9}).hits.length,0)
  // And 1.6 m wide is clear however far over.
  assert.equal(pass(gates,pole,{u:1.6,edge:-1}).hits.length,0)
  assert.equal(tilt(pole),0)
})

test('jumped clean over, a pole is not touched; clipped low in the air it goes down',()=>{
  const {gates}=build(1)
  const pole=gates.poles[0]
  assert.equal(pass(gates,pole,{u:0,up:pole.hm+.2}).hits.length,0)
  assert.equal(tilt(pole),0)
  const low=pass(gates,pole,{u:0,up:.6})
  assert.equal(low.hits.length,1)
  assert(low.most>1.2)
})

test('a giant slalom panel goes down as one, cloth and both poles',()=>{
  const {mesh,gates}=build(0)
  const [a,b]=gates.poles.filter(p=>p.gate===0&&p.panel===0)
  const out=gates.poles.find(p=>p.gate===0&&p.panel===1)
  const {b:bindB,a:bindA}=mesh.userData.fold
  const cloth=[...bindA.keys()].filter(i=>bindA[i]!==bindB[i]&&[bindA[i],bindB[i]].includes(0))
  assert(cloth.length>20)
  const before=Math.max(...cloth.map(i=>mesh.geometry.attributes.position.array[i*3+1]))
  const s=skier(a,{u:0,back:.1})
  for(let i=0;i<6;i++){gates.touch(s);gates.update(1/120)}
  assert(tilt(a)>1.2&&tilt(b)>1.1,'both poles of the panel')
  assert.equal(tilt(out),0,'the outside panel stands')
  const after=Math.max(...cloth.map(i=>mesh.geometry.attributes.position.array[i*3+1]))
  assert(after<before-.03,'the cloth came down with them')
  assert(mesh.geometry.attributes.position.array.every(Number.isFinite))
})

test('the body is told a pole is coming, and which side, a few tenths of a second out',()=>{
  const {gates}=build(1)
  const pole=gates.poles.find(p=>p.turning)
  const far=skier(pole,{u:.7,back:12,edge:-.8})
  assert.equal(gates.ahead(far),null)
  const near=skier(pole,{u:.7,back:5,edge:-.8})
  const cue=gates.ahead(near)
  assert(cue&&cue.t>.2&&cue.t<.4,`${cue?.t}`)
  assert.equal(cue.how,'block')
  assert.equal(cue.left,true)
  assert.equal(cue.kind,'slalom')
  assert.equal(gates.ahead(skier(pole,{u:0,back:5})).how,'over')
  assert.equal(gates.ahead(skier(pole,{u:2.5,back:5,edge:-.8})),null)
  // Upright or leaning away, a pole that far to the side is not in reach: no move to make.
  assert.equal(gates.ahead(skier(pole,{u:.7,back:5,edge:0})),null)
  assert.equal(gates.ahead(skier(pole,{u:.7,back:5,edge:.8})),null)
  // Turning away from it on the present arc, it will not be reached.
  assert.equal(gates.ahead({...near,yawRate:-1.2}),null)
})

test('the slalom ski carves the course with room to spare; the all-mountain ski cannot',()=>{
  // Rolled edge to edge at a steady rhythm: how far apart the turns come, and how far they swing.
  const arcs=(ski,T)=>{
    const pts=[]
    ride(plane(16),{seconds:24,ski,start:{speed:10},input:(t,st)=>{
      if(t>10)pts.push([st.p[0],st.p[2]])
      return {steer:Math.floor((t+T/2)/T)%2?1:-1}
    }})
    const [a,b]=[pts[0],pts.at(-1)],L=Math.hypot(b[0]-a[0],b[1]-a[1]),ux=(b[0]-a[0])/L,uz=(b[1]-a[1])/L
    const dev=pts.map(p=>[(p[0]-a[0])*ux+(p[1]-a[1])*uz,(p[0]-a[0])*uz-(p[1]-a[1])*ux])
    const ext=dev.filter((d,i)=>i>1&&i<dev.length-2&&(d[1]-dev[i-1][1])*(dev[i+1][1]-d[1])<0)
    const mean=f=>ext.slice(1).reduce((n,e,i)=>n+f(e,ext[i]),0)/(ext.length-1)
    return {spacing:mean((e,p)=>e[0]-p[0]),swing:mean((e,p)=>Math.abs(e[1]-p[1]))/2}
  }
  const {spacing,gates}=raceCourse(height,piste(1)).userData
  const gap=spacing/M, pole=Math.abs(gates[0].poles[0].x)/M
  // The feet have to pass outside the turning pole, close enough to lean across it: .3 to 1.2 m.
  const need=[pole+.3,pole+1.2]
  let best=null
  for(const T of [.5,.55,.6]){
    const r=arcs('race',T)
    if(!best||Math.abs(r.spacing-gap)<Math.abs(best.spacing-gap))best=r
  }
  assert(Math.abs(best.spacing-gap)<1,`race ski turns every ${best.spacing.toFixed(1)} m; gates every ${gap.toFixed(1)} m`)
  assert(best.swing>need[0]+.15,`race ski swings ±${best.swing.toFixed(2)} m, needs ±${need[0].toFixed(2)}`)
  // More than the course asks for at that rhythm, so there is a line to choose.
  assert(best.swing<need[1]+.6)
  for(const T of [.5,.55,.6])assert(arcs('allMountain',T).swing<need[0],'the all-mountain ski cuts inside the pole')
})

test('rope lines are left with openings to ski through',async()=>{
  const {withOpenings,openRing,painter,ropeLine}=await import('../src/mountain/fences.mjs')
  const line=Array.from({length:81},(_,i)=>[0,i*.1]) // 8 long
  const pieces=withOpenings(line,{every:1.5,width:.4,first:.8})
  assert(pieces.length>=5)
  for(let i=1;i<pieces.length;i++){
    const gap=pieces[i][0][1]-pieces[i-1].at(-1)[1]
    assert(gap>.38&&gap<.5,`opening of ${gap}`) // about 5 m
  }
  // A ring opens at its highest point and is otherwise whole.
  const ring=Array.from({length:29},(_,k)=>[Math.cos(2*Math.PI*k/28),Math.sin(2*Math.PI*k/28)])
  const {line:open,gap}=openRing(ring,(x,z)=>x,.45)
  assert(gap[0]>.99)
  assert(open.every(([x,z])=>Math.hypot(x-1,z)>.2))
  const length=open.slice(1).reduce((n,p,i)=>n+Math.hypot(p[0]-open[i][0],p[1]-open[i][1]),0)
  assert(Math.abs(length-(2*Math.PI-.45))<.1)
  // What is painted is also recorded, for the skier to duck under.
  const P=painter(1)
  for(const piece of pieces)ropeLine(P,()=>0,piece)
  assert.equal(P.ropes.length,pieces.length)
  assert(P.ropes.every(r=>r.poles.length>=2&&r.height>.05))
})
