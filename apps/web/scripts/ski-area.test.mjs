import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Box3,Vector3} from 'three'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {shapeWindLip} from '../src/mountain/wind-lip.mjs'
import {settle} from '../src/mountain/benches.mjs'
import {gradeRuns,onRun} from '../src/mountain/groom.mjs'
import {raceCourse} from '../src/mountain/race.mjs'
import {snowcat} from '../src/mountain/snowcat.mjs'

const read=file=>readFileSync(new URL('../static/tools/mountain/'+file,import.meta.url))

test('race gates stay on the packed slope, clear of the cat and the exit',()=>{
  const {geometry}=unpack(read('winter.bin').buffer)
  const h=sampler(geometry)
  const lifts=JSON.parse(read('routes.json'))
  shapeWindLip(geometry,h)
  settle(geometry,h,lifts)
  const runs=gradeRuns(geometry,h)
  const cat=new Box3().setFromObject(snowcat(h,runs),true)
  for(const run of runs.slice(0,2)){
    const {gates}=raceCourse(h,run).userData
    assert(gates.length>=6)
    assert(run.length-gates.at(-1).s>2)
    for(const {s,poles} of gates){
      assert(run.at(s).weight>.95)
      for(const {x,y,z} of poles){
        assert(onRun([run],x,z,-.12))
        assert.equal(y,h(x,z))
        assert(cat.distanceToPoint(new Vector3(x,y,z))>.12)
      }
    }
  }
  for(const {x,z} of lifts.flat())assert(!onRun(runs,x,z,.35))
  for(const [x,z,,seed] of JSON.parse(read('huts.json'))){
    assert(!onRun(runs,x,z,.25),'cabin '+seed+' crowds a piste')
  }
})
