import test from 'node:test'
import assert from 'node:assert/strict'
import {seedCabins} from '../src/mountain/seed-cabins.mjs'

const routes=[[{x:0,z:-2},{x:0,z:0},{x:0,z:2}]]
const blocked=(x,z,pad)=>Math.abs(x)<.42+pad
const surface=(x,z)=>.06*z+Math.max(0,x)

test('seeded cabins occupy distinct clear benches near the lift',()=>{
 const place=seed=>seedCabins(surface,routes,seed,blocked)
 const first=place(42),second=place(31415)
 assert.deepEqual(place(42),first)
 assert.notDeepEqual(first,second)
 for(const huts of [first,second]){
  assert.deepEqual(huts.map(h=>h[3]),[178,179,180,181,182,183,184,185,186])
  for(const [i,[x,z,yaw]] of huts.entries()){
   assert(x<0 && !blocked(x,z,.19))
   assert(Number.isFinite(yaw))
   assert(routes[0].some(p=>Math.hypot(p.x-x,p.z-z)<=3.4))
   assert(huts.slice(0,i).every(([a,b])=>Math.hypot(x-a,z-b)>=.55))
  }
 }
})

test('skip unsafe sites rather than forcing a full inventory',()=>{
 assert.deepEqual(seedCabins(()=>0,routes,42,()=>true),[])
 assert.deepEqual(seedCabins(x=>x,routes,42,()=>false),[])
 assert.deepEqual(seedCabins(()=>NaN,routes,42,()=>false),[])
 assert.deepEqual(seedCabins(surface,[],42,blocked),[])
})
