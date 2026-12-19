import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {coreRamps,rampGeometry,rampSites,rampWidth,K,COLS,ROWS,LIP_ROW} from '../src/mountain/ramps.mjs'
import {spruceGeometry} from '../src/glade/sculpted.mjs'

test('park-sized takeoffs on open snow with packed in-runs and downhill landings',()=>{
 const read=file=>readFileSync(new URL('../static/tools/ski/'+file,import.meta.url))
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
  assert(crowns>=4.5&&crowns<=7.6)
  for(const t of trees)assert(d(t)>.19**2)
  // The landing keeps falling away; the in-run is packed to one even fall toward the lip.
  let prev=Infinity
  for(let i=0;i<=10;i++){
   const y=h(x+i*.09*dx,z+i*.09*dz)
   assert(y<prev)
   prev=y
  }
  for(let i=1;i<site.bed.length;i++){
   assert(site.bed[i]>site.bed[i-1])
   assert(site.bed[i]>=h(x-i*.05*K*dx,z-i*.05*K*dz)-1e-6)
  }
  const {position:p,weight}=rampGeometry(geometry,[site],true).attributes
  const W=COLS+1,mid=COLS/2
  assert.equal(weight.getX(LIP_ROW*W+mid),1)
  assert(weight.getX(LIP_ROW*W+1)<.25)
  assert(weight.getX(ROWS*W+mid)<.25)
  // The in-run is packed all the way up the middle of the lane.
  assert(weight.getX((LIP_ROW-60)*W+mid)>.3)
  const center=j=>p.getY(j*W+mid)
  assert(center(LIP_ROW)>center(LIP_ROW-1)&&center(LIP_ROW)>center(LIP_ROW+1))
  const lip=center(LIP_ROW)-h(x,z)
  assert(lip>.1&&lip<.45)
  for(let i=0;i<p.count;i++){
   if(i<W||i>=p.count-W||i%W===0||i%W===COLS)
    assert(p.getY(i)<h(p.getX(i),p.getZ(i)))
  }
 }
})

test('tile ramps regenerate deterministically and respect clearance and snow',()=>{
 const g=new T.BufferGeometry(),p=[]
 // A streamed tile has to be big enough to hold a whole kicker and its clearance.
 const S=Math.ceil(2*K/4)
 for(let z=0;z<=4;z++)for(let x=0;x<=4;x++)p.push(x*S,-z*S*.3,z*S)
 g.setAttribute('position',new T.Float32BufferAttribute(p,3))
 g.setAttribute('snow',new T.Float32BufferAttribute(new Array(25).fill(.12),1))
 const sites=rampSites(g,[])
 assert.equal(sites.length,1)
 assert.deepEqual(rampSites(g,[]),sites)
 assert.deepEqual(rampSites(g,[],()=>true),[])
 const trees=[]
 for(let z=0;z<=4*S;z+=.25)for(let x=0;x<=4*S;x+=.25)trees.push([x,0,z,.38])
 assert.deepEqual(rampSites(g,trees),[])
 g.attributes.snow.array.fill(0)
 assert.deepEqual(rampSites(g,[]),[])
})
