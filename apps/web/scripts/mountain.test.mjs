import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {unpack} from '../src/mountain/core.mjs'
import {winter} from '../src/mountain/winter.mjs'
import {sampler} from '../src/mountain/world.mjs'
import {incise} from '../src/mountain/chute.mjs'
import {shapeWindLip} from '../src/mountain/wind-lip.mjs'
import {settle} from '../src/mountain/benches.mjs'
import {axisStrip,generate,tilesNear} from '../src/mountain/tiles.mjs'
import {coordinates,aim,landmark,railHeight} from '../src/mountain/rail.mjs'

const read=file=>readFileSync(new URL('../static/tools/mountain/'+file,import.meta.url))
const {axis,geometry}=unpack(read('winter.bin').buffer)
const H=winter()

test('packed 178 grid, wind lip, stations and carved chute',()=>{
  assert.equal(geometry.index.count,1044484*3)
  const h=sampler(geometry)
  shapeWindLip(geometry,h)
  settle(geometry,h,JSON.parse(read('routes.json')))
  const {mesh,surface}=incise(geometry,h)
  const {glacier,position}=mesh.attributes
  let cuts=0
  for(let i=0;i<glacier.count;i++)if(glacier.getX(i)>.9){
    const x=position.getX(i),z=position.getZ(i)
    assert(Math.abs(x+7.627)<2&&Math.abs(z-2.797)<2)
    if(surface(x,z)<h(x,z)-.1)cuts++
  }
  assert(cuts>100)
  assert.equal(surface(0,0),h(0,0))
})

test('world-space edges meet the original core and regenerate in either direction',()=>{
  for(const side of [-1,15]){
    const xs=axisStrip(axis,side)
    assert.equal(side<0?xs.at(-1):xs[0],side<0?axis[0]:axis.at(-1))
    const zs=axisStrip(axis,7)
    const first=generate(H,xs,zs)
    const next=generate(H,axisStrip(axis,side+1),zs)
    for(let j=0;j<zs.length;j++){
      const i=3*((j+1)*xs.length-1)
      const k=3*j*axisStrip(axis,side+1).length
      assert.deepEqual(first.positions.slice(i,i+3),next.positions.slice(k,k+3))
    }
    assert.deepEqual(generate(winter(),xs,zs),first)
  }
  assert.equal(tilesNear(axis,0,0,10).length,0)
  for(const r of [45,200,-500,5000]){
    const tiles=tilesNear(axis,r,-r,10)
    assert.equal(tiles[0].distance,0)
    assert(tiles.length<40)
  }
})

test('rail tracks the center bearing and holds distance across core and streamed slopes',()=>{
  const height=railHeight(axis,sampler(geometry))
  const camera=new T.PerspectiveCamera()
  const view=landmark('Chute')
  const direction=new T.Vector3()
  let prev
  for(let step=0;step<2400;step++){
    view.radius=step*.02
    aim(camera,view,height)
    const {x,z}=coordinates(view),y=height(x,z)
    camera.getWorldDirection(direction)
    assert(Math.abs(camera.position.distanceTo(new T.Vector3(x,y,z))-view.distance)<1e-9)
    assert(Math.abs(direction.y+Math.sin(55.7*Math.PI/180))<1e-9)
    assert(Math.abs(direction.x*z-direction.z*x)<1e-9)
    if(step)assert(direction.x*x+direction.z*z<0&&Math.abs(y-prev)<.15)
    prev=y
  }
})
