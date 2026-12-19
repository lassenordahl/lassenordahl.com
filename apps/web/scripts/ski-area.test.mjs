import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Box3,Vector3} from 'three'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {shapeWindLip} from '../src/mountain/wind-lip.mjs'
import {settle} from '../src/mountain/benches.mjs'
import {gradeRuns,onRun} from '../src/mountain/groom.mjs'
import {gradeCatwalks} from '../src/mountain/catwalks.mjs'
import {plantCore,treeForms,contacts} from '../src/mountain/trees.mjs'
import {guardGroups} from '../src/mountain/guard.mjs'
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
  const links=gradeCatwalks(geometry,h,runs)
  assert.equal(links.length,1)
  const managed=runs.concat(links)
  const excluded=(x,z,pad)=>onRun(managed,x,z,pad)
  assert.equal(guardGroups(h,excluded).length,2)
  const sites=plantCore(JSON.parse(read('clear.json')),h,excluded)
  assert.deepEqual(new Set(sites.map(t=>t.form)),new Set(Object.keys(treeForms)))
  const cat=new Box3().setFromObject(snowcat(h,runs),true)
  for(const run of runs.slice(0,2)){
    const {gates}=raceCourse(h,run).userData
    assert(gates.length>=6)
    assert(run.length-gates.at(-1).s>2)
    for(const {s,poles} of gates){
      assert(run.at(s).weight>.95)
      for(const {x,y,z} of poles){
        // Fully packed snow reaches .05 inside the groomed edge.
        assert(onRun([run],x,z,-.015))
        assert.equal(y,h(x,z))
        assert(cat.distanceToPoint(new Vector3(x,y,z))>.12)
      }
    }
  }
  for(const {x,z} of lifts.flat())assert(!excluded(x,z,.35))
  for(const [x,z,,seed] of JSON.parse(read('huts.json'))){
    assert(!excluded(x,z,.25),'cabin '+seed+' crowds a piste')
  }
})

test('adjacent forest shadow maps agree through the tile overlap',()=>{
  const tree={x:44,z:-22,h:.4,dx:.1,dz:.3,form:'pine'}
  const left=contacts([tree],320,42,-22).image.data
  const right=contacts([tree],320,46,-22).image.data
  assert(left.some(value=>value>0))
  for(let row=0;row<320;row++){
    const i=row*320
    assert.deepEqual(left.subarray(i+256,i+320),right.subarray(i,i+64))
  }
})
