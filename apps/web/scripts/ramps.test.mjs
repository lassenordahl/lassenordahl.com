import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {coreRamps,rampGeometry,rampSites,rampWidth} from '../src/mountain/ramps.mjs'
import {spruceGeometry} from '../src/glade/sculpted.mjs'

test('show-sized takeoffs on open snow with downhill approaches and landings',()=>{
 const read=file=>readFileSync(new URL('../static/tools/mountain/'+file,import.meta.url))
 const {geometry}=unpack(read('winter.bin').buffer)
 const h=sampler(geometry)
 const trees=JSON.parse(read('clear.json'))
 const sites=coreRamps(geometry,trees,JSON.parse(read('routes.json')),JSON.parse(read('huts.json')))
 assert(sites.length>=5&&sites.length<60)
 const spruce=spruceGeometry()
 spruce.computeBoundingBox()
 const size=spruce.boundingBox.getSize(new T.Vector3())
 for(const site of sites){
  const {x,z,dx,dz}=site
  const d=t=>(t[0]-x)**2+(t[2]-z)**2
  const heights=trees.filter(t=>t[3]>=.34).sort((a,b)=>d(a)-d(b)).slice(0,5).map(t=>t[3])
  const crowns=rampWidth/(heights.sort()[2]*(size.x+size.z)/2)
  assert(crowns>=2.7&&crowns<=4.5)
  for(const t of trees)assert(d(t)>.19**2)
  let prev=Infinity
  for(let i=-9;i<=10;i++){
   const y=h(x+i*.09*dx,z+i*.09*dz)
   assert(y<prev)
   prev=y
  }
  const {position:p,weight}=rampGeometry(geometry,[site],true).attributes
  assert.equal(weight.getX(24*21+10),1)
  assert(weight.getX(24*21+1)<.25)
  assert(weight.getX(38*21+10)<.25)
  const center=j=>p.getY(j*21+10)
  assert(center(24)>center(23)&&center(24)>center(25))
  assert(center(24)-h(x,z)<.18)
  for(let i=0;i<p.count;i++){
   if(i<21||i>=p.count-21||i%21===0||i%21===20)
    assert(p.getY(i)<h(p.getX(i),p.getZ(i)))
  }
 }
})

test('tile ramps regenerate deterministically and respect clearance and snow',()=>{
 const g=new T.BufferGeometry(),p=[]
 for(let z=0;z<=4;z++)for(let x=0;x<=4;x++)p.push(x,-z*.3,z)
 g.setAttribute('position',new T.Float32BufferAttribute(p,3))
 g.setAttribute('snow',new T.Float32BufferAttribute(new Array(25).fill(.12),1))
 const sites=rampSites(g,[])
 assert.equal(sites.length,1)
 assert.deepEqual(rampSites(g,[]),sites)
 assert.deepEqual(rampSites(g,[],()=>true),[])
 const trees=[]
 for(let z=0;z<=4;z+=.25)for(let x=0;x<=4;x+=.25)trees.push([x,0,z,.38])
 assert.deepEqual(rampSites(g,trees),[])
 g.attributes.snow.array.fill(0)
 assert.deepEqual(rampSites(g,[]),[])
})
