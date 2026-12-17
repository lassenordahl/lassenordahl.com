import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {snowcat} from '../src/mountain/snowcat.mjs'

test('snowcat follows the graded shoulder with both tracks on the snow',()=>{
  const height=(x,z)=>2-.32*x-.46*z+.035*x*z
  const run={at:s=>({x:.6*s,z:.8*s,dx:.6,dz:.8,halfWidth:.48})}
  const cat=snowcat(height,[run])
  cat.updateMatrixWorld()
  const p=cat.geometry.attributes.position
  const point=new T.Vector3()
  for(let i=0;i<p.count;i++){
    cat.localToWorld(point.fromBufferAttribute(p,i))
    const offset=.8*point.x-.6*point.z
    assert(offset>.22 && offset<.48,'clear of course centre and outside bank')
  }
  for(const side of [-1,1])for(const z of [-1.6,0,1.6]){
    const start=cat.localToWorld(new T.Vector3(side*1.4,0,z))
    const snow=height(start.x,start.z)
    start.y=snow-.03
    const ray=new T.Raycaster(start,new T.Vector3(0,1,0))
    const contact=ray.intersectObject(cat)[0].point.y
    assert(contact<=snow && contact>snow-.004,'track sits just in the snow')
  }
})
