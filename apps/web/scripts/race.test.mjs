import test from 'node:test'
import assert from 'node:assert/strict'
import {raceCourse,racePaint,gateShadows} from '../src/mountain/race.mjs'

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
  const {gates,swing,ladder}=mesh.userData
  assert(gates.length>=8)
  // The ladder spans half the piste, and its outer rail reaches the edge.
  assert(Math.abs(2*ladder-.41)<.01)
  assert(swing+ladder>.35&&swing+ladder<.41)
  assert(gates.at(-1).s<run.length-2)
  const cat=run.at(run.length-1.1)
  for(const [i,gate] of gates.entries()){
    const {x,z,dx,dz}=run.at(gate.s)
    assert.equal(gate.color,i%2?'blue':'red')
    const lateral=p=>(p.x-x)*dz-(p.z-z)*dx
    assert.equal(gate.poles.length,4)
    for(const p of gate.poles){
      assert(Math.abs(lateral(p))<.41)
      assert.equal(p.y,height(p.x,p.z))
      assert(Math.hypot(p.x-cat.x-cat.dz*.27,p.z-cat.z+cat.dx*.27)>.19)
    }
    // The line at the apex passes between the turning and outside panels.
    const [turning,outside]=gate.panels,side=i%2?1:-1
    assert(Math.max(...turning.map(p=>side*lateral(p)))<swing)
    assert(Math.min(...outside.map(p=>side*lateral(p)))>swing)
    // Shadows fall away from the sun, onto the snow beside each pole.
    for(const {poles} of gate.shadows)for(const [[bx,bz],[tx,tz]] of poles){
      assert((tx-bx)*.9+(tz-bz)*-.44<0)
      assert(Math.hypot(tx-bx,tz-bz)>.05&&Math.hypot(tx-bx,tz-bz)<.3)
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

test('gate shadows land in their own map, dark at the pole collars',()=>{
  const course=raceCourse(height,run)
  const {texture,frame}=gateShadows([course])
  const {data,width,height:rows}=texture.image
  assert.equal(data.length,width*rows)
  for(const {poles} of course.userData.gates)for(const {x,z} of poles){
    const i=Math.floor((x-frame.x)/frame.z*width),j=Math.floor((z-frame.y)/frame.w*rows)
    assert(data[j*width+i]>150)
  }
  assert.equal(gateShadows([]).frame.z,0)
})
