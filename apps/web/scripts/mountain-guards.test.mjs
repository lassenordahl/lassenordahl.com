import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {guardGroups} from '../src/mountain/guard.mjs'
import {shapeWindLip} from '../src/mountain/wind-lip.mjs'
import {settle} from '../src/mountain/benches.mjs'

test('contour groups cover the same face and bury both ends of every support',()=>{
  const read=file=>readFileSync(new URL('../static/tools/mountain/'+file,import.meta.url))
  const {geometry}=unpack(read('winter.bin').buffer)
  const h=sampler(geometry)
  shapeWindLip(geometry,h)
  settle(geometry,h,JSON.parse(read('routes.json')))
  const trees=JSON.parse(read('clear.json'))
  const groups=guardGroups(h)
  assert.equal(groups.length,2)
  for(const group of groups){
    const rows=group.children
    assert.equal(rows.length,3)
    const center=rows[1].position
    assert(!trees.some(([x,,z])=>Math.hypot(center.x-x,center.z-z)<.75))
    for(const [index,row] of rows.entries()){
      const {x,z,y}=row.position,angle=row.rotation.y
      assert.equal(angle,rows[1].rotation.y)
      if(index)assert(y<rows[index-1].position.y)
      const c=Math.cos(angle),s=Math.sin(angle)
      const along=Math.abs(h(x+.2*c,z-.2*s)-h(x-.2*c,z+.2*s))
      const drop=h(x-.1*s,z-.1*c)-h(x+.1*s,z+.1*c)
      assert(drop>.1 && along<drop*.45)
      const bays=index===1?5:4
      const feet=Array.from({length:bays+1},()=>[])
      const p=row.geometry.attributes.position
      row.updateMatrixWorld()
      for(let i=0;i<p.count;i++){
        const point=new Vector3().fromBufferAttribute(p,i).applyMatrix4(row.matrixWorld)
        assert(Math.hypot(point.x-center.x,point.z-center.z)<.65)
        if(point.y>=h(point.x,point.z))continue
        const bay=p.getX(i)/5.1+bays/2
        if(Math.abs(bay-Math.round(bay))<.06)feet[Math.round(bay)].push(p.getZ(i))
      }
      for(const contacts of feet){
        assert(contacts.length>0)
        assert(Math.max(...contacts)-Math.min(...contacts)>2.6)
      }
    }
  }
  assert.equal(guardGroups(h,()=>true).length,0)
})
