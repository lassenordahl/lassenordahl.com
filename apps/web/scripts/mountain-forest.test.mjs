import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {plantCore,plantBatches,treeForms,stands} from '../src/mountain/trees.mjs'
import {unpack} from '../src/mountain/core.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {incise} from '../src/mountain/chute.mjs'
import {shapeWindLip} from '../src/mountain/wind-lip.mjs'
import {settle} from '../src/mountain/benches.mjs'
import {axisStrip,generate} from '../src/mountain/tiles.mjs'
import {winter} from '../src/mountain/winter.mjs'

const read=file=>readFileSync(new URL('../static/tools/mountain/'+file,import.meta.url))
const {axis,geometry}=unpack(read('winter.bin').buffer)
const forms=['mature','young','wind','pine','larch']

test('Mountain plants the full catalog on the final surface and respects exclusions',()=>{
 const height=sampler(geometry)
 shapeWindLip(geometry,height)
 settle(geometry,height,JSON.parse(read('routes.json')))
 const {surface}=incise(geometry,height)
 const sites=JSON.parse(read('clear.json'))
 const core=plantCore(sites,surface)
 assert.deepEqual(Object.keys(treeForms).sort(),[...forms].sort())
 for(const form of forms)assert(core.some(tree=>tree.form===form))
 for(const {x,y,z,h,sink} of core){
  assert.equal(y,surface(x,z))
  assert(h>0&&sink>0&&sink<.12)
 }
 const cleared=plantCore(sites,surface,(x,z,pad)=>Math.abs(x-z)<.5+pad)
 assert.deepEqual(cleared,core.filter(({x,z})=>Math.abs(x-z)>=.64))
 assert(cleared.length<core.length)

 const scene=new T.Scene(),groves=new Map()
 const draw=plantBatches(scene,groves,core.length)
 const camera=new T.PerspectiveCamera(32,.6,.01,150)
 for(const form of forms){
  const tree=core.find(site=>site.form===form)
  const {x,y,z,h}=tree
  groves.set('core',[tree])
  const near=scene.getObjectByName('forest/'+form+'/near')
  const far=scene.getObjectByName('forest/'+form+'/far')
  const matrix=new T.Matrix4()
  for(const distance of [9,14,17.999,18.001,25]){
   for(const a of [0,1,2,3]){
    camera.position.set(x+h*distance*Math.sin(a),y+.45*h,z+h*distance*Math.cos(a))
    camera.lookAt(x,y+.45*h,z)
    draw(camera)
    assert.equal(near.count+far.count,1)
    const active=distance<18?near:far
    assert.equal(active.count,1)
    if(distance===9&&a===0)active.getMatrixAt(0,matrix)
    const actual=new T.Matrix4()
    active.getMatrixAt(0,actual)
    assert(matrix.equals(actual))
    assert(Math.abs(actual.elements[13]-(y-tree.sink*h))<1e-5)
   }
  }
  // The last frame of the morph and the simplified mesh have the same silhouette.
  const target=near.geometry.attributes.low_position
  const points=a=>new Set(Array.from({length:a.count},(_,i)=>[a.getX(i),a.getY(i),a.getZ(i)].join()))
  assert.deepEqual(points(target),points(far.geometry.attributes.position))
  assert(far.geometry.index.count<near.geometry.index.count)
 }
})

test('streamed stands regenerate at tile vertices without duplicate border roots',()=>{
 const H=winter()
 const all=[]
 for(let j=6;j<=8;j++){
  const {positions,snow,indices}=generate(H,axisStrip(axis,-1),axisStrip(axis,j))
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(positions,3))
  g.setAttribute('snow',new T.BufferAttribute(snow,1))
  g.setIndex(new T.BufferAttribute(indices,1))
  g.computeVertexNormals()
  const trees=stands(g)
  assert.deepEqual(trees,stands(g))
  all.push(...trees)
 }
 assert(all.length>0)
 assert.equal(new Set(all.map(({x,z})=>[x,z].join())).size,all.length)
 for(const tree of all)assert(forms.includes(tree.form))
})
