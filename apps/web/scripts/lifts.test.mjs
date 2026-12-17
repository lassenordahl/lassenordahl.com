import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {lifts} from '../src/mountain/lifts.mjs'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {shapeWindLip} from '../src/mountain/wind-lip.mjs'
import {settle} from '../src/mountain/benches.mjs'

function triangles(g,count=g.index.count){
  const result=[]
  for(let i=0;i<count;i+=3){
    const tri=new T.Triangle().setFromAttributeAndIndices(g.attributes.position,...g.index.array.subarray(i,i+3))
    const bounds=new T.Box3().setFromPoints([tri.a,tri.b,tri.c])
    result.push({tri,bounds})
  }
  return result
}

test('seed 178: suspended carriers clear both stations and towers through the wrap',()=>{
  const read=file=>readFileSync(new URL('../static/tools/mountain/'+file,import.meta.url))
  const {geometry}=unpack(read('winter.bin').buffer)
  const h=sampler(geometry),routes=JSON.parse(read('routes.json'))
  shapeWindLip(geometry,h)
  settle(geometry,h,routes)
  for(const p of routes.flat())p.y=h(p.x,p.z)
  const {group,animate,chairs}=lifts(h,178,routes)
  group.updateMatrixWorld()
  assert.equal(chairs.length,2)
  for(const seats of chairs){
    const line=seats.parent,g=line.geometry,period=seats.userData.period
    const solids=triangles(g,g.userData.solidCount)
    const pieces=triangles(seats.geometry)
    const body=new T.Box3().setFromBufferAttribute(seats.geometry.attributes.position)
    const pose=new T.Matrix4(),prev=new T.Matrix4(),point=new T.Vector3()
    const ends=routes[chairs.indexOf(seats)]
    const span=Math.hypot(ends.at(-1).x-ends[0].x,ends.at(-1).z-ends[0].z)
    let low=false,high=false,near=[]
    animate(0)
    const start=seats.instanceMatrix.array.slice()
    for(let i=0;i<=6000;i++){
      animate(i*period/6000)
      seats.getMatrixAt(0,pose)
      const z=pose.elements[14]
      if(z<-.08)low=true
      if(z>span+.08)high=true
      if(i){
        const speed=point.setFromMatrixPosition(pose).distanceTo(new T.Vector3().setFromMatrixPosition(prev))*6000/period
        assert(speed>.09&&speed<.14)
        assert(Math.abs(pose.elements[0]-prev.elements[0])<.05)
      }
      prev.copy(pose)
      for(const x of [body.min.x,0,body.max.x])for(const dz of [body.min.z,0,body.max.z]){
        point.set(x,body.min.y,dz).applyMatrix4(pose).applyMatrix4(line.matrixWorld)
        assert(point.y>h(point.x,point.z))
      }
      // Cull distant solids in blocks, then test each painted triangle's
      // envelope against the structure, excluding intentional grip/rope contact.
      if(i%30===0)near=solids.filter(({bounds})=>bounds.max.z>=z-.2&&bounds.min.z<=z+.2)
      const swept=body.clone().applyMatrix4(pose).expandByScalar(.003)
      for(const {tri,bounds} of near){
        if(!swept.intersectsBox(bounds)||!swept.intersectsTriangle(tri))continue
        for(const piece of pieces){
          assert(!piece.bounds.clone().applyMatrix4(pose).expandByScalar(.002).intersectsTriangle(tri),
            'blocked carrier at '+pose.elements.slice(12,15))
        }
      }
    }
    assert(low&&high)
    assert(seats.instanceMatrix.array.every((v,i)=>Math.abs(v-start[i])<1e-5))
  }
})
