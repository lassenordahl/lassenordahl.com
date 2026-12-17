import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {cabin} from '../src/mountain/pigment.mjs'

const read=file=>readFileSync(new URL('../static/tools/mountain/'+file,import.meta.url))

test('the cedar family includes paired gables and an open arcade on snow',()=>{
  const huts=JSON.parse(read('huts.json'))
  const trees=JSON.parse(read('clear.json'))
  const h=sampler(unpack(read('winter.bin').buffer).geometry)
  const seeds=new Set(huts.map(hut=>hut[3]))
  for(let seed=178;seed<=186;seed++)assert(seeds.has(seed))
  for(const [x,z,yaw,seed] of huts){
    const house=cabin(h,x,z,yaw,seed)
    house.updateMatrixWorld()
    if(seed===185)assert(house.getObjectByName('Second ridge'))
    if(seed===186)assert(house.getObjectByName('Covered arcade'))
    if(seed<185)continue
    assert(trees.every(([a,,b])=>Math.hypot(a-x,b-z)>.32))
    const point=new Vector3()
    for(const part of house.children){
      const p=part.geometry.attributes.position
      let min=Infinity,max=-Infinity
      for(let i=0;i<p.count;i++){
        point.fromBufferAttribute(p,i).applyMatrix4(part.matrixWorld)
        assert(Math.hypot(point.x-x,point.z-z)<.19)
        const clearance=point.y-h(point.x,point.z)
        min=Math.min(min,clearance)
        max=Math.max(max,clearance)
      }
      assert(max>0)
      if(['Cedar','Log bay','Covered arcade'].includes(part.name))assert(min<0)
      else assert(min>0)
    }
  }
})
