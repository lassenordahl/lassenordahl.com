import test from 'node:test'
import assert from 'node:assert/strict'
import {raceCourse,racePaint} from '../src/mountain/race.mjs'

const run={id:0,length:11,at(s){
  const a=s/4
  return {x:4*(1-Math.cos(a)),z:4*Math.sin(a),dx:Math.sin(a),dz:Math.cos(a),halfWidth:.41}
}}
const height=(x,z)=>-.4*x-.2*z+.05*Math.sin(5*z)

test('turns alternate on a curved slope and finish before the fade',()=>{
  const mesh=raceCourse(height,run)
  const {position,color}=mesh.geometry.attributes
  assert.equal(position.count,color.count)
  assert(position.array.every(Number.isFinite))
  assert(mesh.geometry.index.array.every(i=>i<position.count))
  const {gates}=mesh.userData
  assert(gates.length>=8)
  assert(gates.at(-1).s<run.length-2)
  const cat=run.at(3)
  for(const [i,gate] of gates.entries()){
    const {x,z,dx,dz}=run.at(gate.s)
    assert.equal(gate.color,i%2?'blue':'red')
    assert.equal(gate.poles.length,2)
    for(const p of gate.poles){
      const lateral=(p.x-x)*dz-(p.z-z)*dx
      assert.equal(Math.sign(lateral),i%2?1:-1)
      assert(Math.abs(lateral)<.13)
      assert.equal(p.y,height(p.x,p.z))
      assert(Math.hypot(p.x-cat.x-cat.dz*.27,p.z-cat.z+cat.dx*.27)>.19)
    }
  }
})

test('spray ends at the last turn and excludes other terrain types',()=>{
  const shader=racePaint([run,{...run,id:1},{...run,id:2}],height)
  const last=raceCourse(height,run).userData.gates.at(-1)
  assert(shader.includes(last.s.toFixed(5)))
  assert(!shader.includes('track.w-2.'))
  assert(!shader.includes('NaN'))
})
