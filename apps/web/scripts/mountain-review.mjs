// Run with Node 24. Geometry diagnostics supplement, not replace, in-map review.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {Box3,Matrix4,Vector3} from 'three'
import {parseSeed,regenerate} from '../src/mountain/terrain.mjs'
import {unpack} from '../src/mountain/core.mjs'
import {prepareWorld} from '../src/mountain/world.mjs'

const seed=parseSeed(process.argv[2])
const read=file=>readFileSync(new URL('../static/tools/ski/'+file,import.meta.url))
const hash=data=>createHash('sha256').update(data).digest('hex')
const core=read('winter.bin')
if(seed!==178)regenerate(core.buffer,seed)
const terrain=hash(core)
const {geometry}=unpack(core.buffer)
const world=await prepareWorld(geometry,seed,file=>JSON.parse(read(file)))
const {mesh,roots,runs,links,surface,trees,guards,cabins,routes,ramps,courses,chairs,animate,assets}=world
const objects=[
  ...trees.map(({x,z})=>({kind:'tree',x,z})),
  ...guards.map(([x,z])=>({kind:'guard',x,z})),
  ...cabins.map(([x,z])=>({kind:'cabin',x,z})),
  ...routes.flat().map(({x,z})=>({kind:'lift',x,z})),
  // The park's kickers are built on its own lane on purpose; every other ramp must be off the runs.
  ...ramps.filter(r=>!r.park).map(({x,z})=>({kind:'ramp',x,z}))
]
let tightest,steepest,closest
const profiles=[...runs,...links].map(run=>{
  const points=[]
  for(let i=0;i<=Math.ceil(run.length/.05);i++){
    const s=Math.min(i*.05,run.length)
    const p=run.at(s),{x,z,dx,dz,halfWidth:w}=p
    const station={id:run.id,s,x,z,y:surface(x,z)}
    points.push(station)
    if(p.weight<=0)continue
    const a=run.at(s-.05),b=run.at(s+.05)
    const turn=Math.hypot(a.dx-b.dx,a.dz-b.dz)/.1
    if(!tightest||turn>tightest.turn)tightest={...station,turn}
    for(const side of [-1,1]){
      const u=x+side*dz*w,v=z-side*dx*w
      const grade=Math.abs(surface(u,v)-surface(u+side*dz*.15,v-side*dx*.15))/.15
      if(!steepest||grade>steepest.grade)steepest={...station,x:u,z:v,grade}
    }
    for(const object of objects){
      const margin=Math.sqrt((x-object.x)**2+(z-object.z)**2)-w
      if(!closest||margin<closest.margin)closest={...station,object,margin}
    }
  }
  return {id:run.id,length:run.length,points}
})
assets.updateMatrixWorld()
const clearance=chairs.map(seats=>{
  const box=new Box3().setFromBufferAttribute(seats.geometry.attributes.position)
  const m=new Matrix4(),p=new Vector3(),period=seats.userData.period
  let worst
  for(let i=0;i<=1200;i++){
    const seconds=i*period/1200
    animate(seconds)
    seats.getMatrixAt(0,m)
    for(const x of [box.min.x,0,box.max.x])for(const z of [box.min.z,0,box.max.z]){
      p.set(x,box.min.y,z).applyMatrix4(m).applyMatrix4(seats.parent.matrixWorld)
      const gap=p.y-surface(p.x,p.z)
      if(!worst||gap<worst.gap)worst={gap,seconds,x:p.x,z:p.z}
    }
  }
  return {period,worst}
})
const forms=Object.fromEntries(Object.entries(Object.groupBy(trees,p=>p.form)).map(([k,v])=>[k,v.length]))
console.log(JSON.stringify({seed,url:'/tools/ski/?seed='+seed,terrain,
  final:hash(mesh.attributes.position.array),groom:hash(mesh.attributes.groom.array),
  forest:hash(JSON.stringify(trees)),contacts:hash(roots.image.data),forms,
  landmarks:world.landmarks,routes,clearance,cabins,guards,ramps,gates:courses.map(c=>c.userData.gates),
  longest:profiles.reduce((a,b)=>a.length>b.length?a:b).id,tightest,steepest,closest,
  joins:links.map(l=>[l.at(0),l.at(l.length)]),profiles},null,2))
