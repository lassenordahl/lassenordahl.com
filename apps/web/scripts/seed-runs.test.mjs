import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {seedRuns} from '../src/mountain/seed-runs.mjs'
import {gradeRuns} from '../src/mountain/groom.mjs'
import {gradeCatwalks} from '../src/mountain/catwalks.mjs'
import {raceCourse} from '../src/mountain/race.mjs'
import {shapeMoguls} from '../src/mountain/moguls.mjs'
import {snowcat} from '../src/mountain/snowcat.mjs'

const blocked=(x,z,pad)=>Math.hypot(x+7.6,z-2.8)<1.75+pad||
 Math.hypot(x+7,z+3.6)<1.75+pad||Math.abs(x)<pad+.23&&z<0

for(const seed of [42,31415])test('alternate run network '+seed,()=>{
 const {geometry:g}=unpack(readFileSync(new URL('../static/tools/mountain/winter.bin',import.meta.url)).buffer)
 const p=g.attributes.position
 // A repeatable rolling face on the actual mesh spacing.
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),z=p.getZ(i)
  p.setY(i,-.54*Math.hypot(x,z)+.08*Math.sin(x+seed)*Math.cos(z))
 }
 const h=sampler(g)
 const runs=seedRuns(h,seed,blocked)
 const stations=lines=>lines.map(run=>run.at(3))
 assert.deepEqual(stations(runs),stations(seedRuns(h,seed,blocked)))
 assert.notDeepEqual(stations(runs),stations(seedRuns(h,seed+1,blocked)))
 assert.deepEqual(runs.map(run=>run.id),[0,1,2])
 gradeRuns(g,h,runs)
 assert.equal(gradeCatwalks(g,h,runs).length,1)
 for(const run of runs){
  let last=Infinity
  for(let s=0;s<run.length;s+=.1){
   const {x,z}=run.at(s)
   assert(!blocked(x,z,1.05))
   assert(h(x,z)<last)
   last=h(x,z)
  }
  if(run.id<2)assert(raceCourse(h,run).userData.gates.length>=8)
 }
 assert(snowcat(h,runs).isMesh)
 assert.notEqual(shapeMoguls(g,runs,h),h)
})
