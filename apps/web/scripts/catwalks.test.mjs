import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {gradeCatwalks,turnArcs} from '../src/mountain/catwalks.mjs'

const run = (id, x, weight = 1) => ({
  id, length: 4,
  at: z => ({x, z, dx: 0, dz: 1, halfWidth: .45, weight})
})
const hill = (x, z) => -.5*z
const pair = [run(0, 0), run(1, 2.5)]

test('no bench to a mogul field, distant or faded run, across a ravine or uphill wall', () => {
  for (const other of [run(2, 2.5), run(1, 5), run(1, 2.5, .2)])
    assert.deepEqual(gradeCatwalks(null, hill, [pair[0], other]), [])
  for (const h of [(x,z) => hill(x,z) - (Math.abs(x-1.25)<.2 ? 1 : 0), x => x])
    assert.deepEqual(gradeCatwalks(null, h, pair), [])
})

test('one downhill bench ties into two groomed shoulders without changing the surrounding hill', () => {
  const g = new T.PlaneGeometry(4, 4, 80, 80).rotateX(-Math.PI/2).translate(1.25, 0, 2)
  const {position} = g.attributes
  for (let i = 0; i < position.count; i++)
    position.setY(i, hill(position.getX(i), position.getZ(i)))
  g.setAttribute('snow', new T.BufferAttribute(new Float32Array(position.count), 1))
  g.setAttribute('groom', new T.BufferAttribute(new Float32Array(position.count*4), 4))
  const original = position.clone()
  const walks = gradeCatwalks(g, hill, pair)
  assert.equal(walks.length, 1)
  const [walk] = walks
  for (const [s,id] of [[0,walk.from], [walk.length,walk.to]]) {
    const p = walk.at(s), runPoint = pair[id].at(p.z)
    assert(Math.abs(p.x-runPoint.x) + p.halfWidth < runPoint.halfWidth)
    assert.equal(p.weight, 0)
  }
  const a = walk.at(0)
  let bed = 0
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i)-a.x, v = position.getZ(i)-a.z
    const q = Math.abs(a.dx*v-a.dz*u), s = a.dx*u+a.dz*v
    if (s <= 0 || s >= walk.length || q > .36)
      assert.equal(position.getY(i), original.getY(i))
    if (s > .35 && s < walk.length-.35 && q < .08) {
      assert(Math.abs(position.getY(i) - (hill(a.x,a.z)-walk.grade*s)) < 1e-6)
      assert.equal(g.attributes.groom.getW(i), walk.id)
      assert(g.attributes.snow.getX(i) > .04)
      bed++
    }
  }
  assert(bed > 50)
})

test('a convex shoulder bends the connector and its clearance follows the curve', () => {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(), 3))
  const [walk] = gradeCatwalks(g, (x,z) => hill(x,z) + .11*x*(2.5-x), pair)
  assert(Math.abs(walk.at(0).dz-walk.at(walk.length).dz) > .3)
  for (let s = 0; s <= walk.length; s += .05) {
    const p = walk.at(s)
    for (const q of [-p.halfWidth, 0, p.halfWidth])
      assert(Math.abs(walk.distance(p.x+p.dz*q, p.z-p.dx*q)-s) < 1e-6)
  }
})

test('each catwalk end turns up and down its run on arcs tangent to both', () => {
  const g = new T.PlaneGeometry(4, 4, 40, 40).rotateX(-Math.PI/2).translate(1.25, 0, 2)
  const {position} = g.attributes
  for (let i = 0; i < position.count; i++) position.setY(i, hill(position.getX(i), position.getZ(i)))
  g.setAttribute('snow', new T.BufferAttribute(new Float32Array(position.count), 1))
  g.setAttribute('groom', new T.BufferAttribute(new Float32Array(position.count*4), 4))
  const links = gradeCatwalks(g, hill, pair)
  const glsl = turnArcs(links, pair)
  assert(!glsl.includes('NaN') && !glsl.includes('--'))
  assert.equal(glsl.match(/vec2 d=q-vec2/g).length, 4)
  assert.equal(turnArcs([], pair).match(/vec2 d=q-vec2/g), null)
})
