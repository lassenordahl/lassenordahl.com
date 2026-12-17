import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BufferGeometry,BufferAttribute} from 'three'
import {unpack} from '../src/mountain/core.mjs'
import {gradeRuns,gradeTile,onRun} from '../src/mountain/groom.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {axisStrip,generate} from '../src/mountain/tiles.mjs'
import {winter} from '../src/mountain/winter.mjs'

const {axis,geometry}=unpack(readFileSync(new URL('../static/tools/mountain/winter.bin',import.meta.url)).buffer)

test('managed beds wind downhill and return to unchanged off-piste snow',()=>{
 const h=sampler(geometry),before=geometry.attributes.position.clone()
 const runs=gradeRuns(geometry,h)
 const {position,groom}=geometry.attributes
 for(const run of runs){
  const widths=[],turns=[]
  let last=run.at(0)
  assert.equal(last.weight,0)
  assert.equal(run.at(run.length).weight,0)
  for(let s=.05;s<run.length;s+=.05){
   const p=run.at(s)
   assert(h(p.x,p.z)<h(last.x,last.z))
   widths.push(2*p.halfWidth)
   turns.push(last.dx*p.dz-last.dz*p.dx)
   if(p.weight===1){
    const side=u=>h(p.x+u*p.dz,p.z-u*p.dx)
    assert(Math.abs(side(.32)-side(-.32))<.012)
    assert(onRun(runs,p.x,p.z))
   }
   last=p
  }
  assert(Math.min(...turns)<-.01&&Math.max(...turns)>.01)
  assert(run.length/widths.sort((a,b)=>a-b)[widths.length>>1]>=10)
 }
 for(let i=0;i<position.count;i++){
  if(Math.abs(position.getX(i))>18||Math.abs(position.getZ(i))>18){
   assert.equal(position.getY(i),before.getY(i))
   assert.equal(groom.getZ(i),0)
  }
 }
})

test('district crossing an outer tile border regenerates without a seam',()=>{
 const zs=Float32Array.from({length:61},(_,j)=>-27+j/6)
 function strip(i){
  const h=winter(),tile=generate(h,axisStrip(axis,i),zs)
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(tile.positions,3))
  g.setAttribute('snow',new BufferAttribute(tile.snow,1))
  gradeTile(g,h)
  return g.attributes
 }
 const right=strip(-3),left=strip(-4)
 let packed=0
 for(let j=0;j<zs.length;j++){
  const a=j*25+24,b=j*25
  if(left.groom.getZ(a)>.9)packed++
  for(const key of ['position','snow','groom']){
   const n=left[key].itemSize
   assert.deepEqual(left[key].array.slice(a*n,a*n+n),right[key].array.slice(b*n,b*n+n))
  }
 }
 assert(packed>0)
 const revisit=strip(-3)
 assert.deepEqual(right.position.array,revisit.position.array)
 assert.deepEqual(right.groom.array,revisit.groom.array)
})
