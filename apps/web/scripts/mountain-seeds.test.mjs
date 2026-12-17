import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {parseSeed,regenerate} from '../src/mountain/terrain.mjs'

test('missing seed preserves the authored start; invalid seeds cannot silently select it',()=>{
  assert.equal(parseSeed(null),178)
  for(const n of [0,-2147483648,4294967295])assert.equal(parseSeed(String(n)),n)
  for(const value of ['', 'no', '1.1', '-2147483649', '4294967296'])assert.throws(()=>parseSeed(value))
})

test('the authored start is an exact cache of regenerated 178 terrain and snow',()=>{
  const file=readFileSync(new URL('../static/tools/mountain/winter.bin',import.meta.url))
  const buffer=file.buffer.slice(0)
  new Float32Array(buffer).fill(NaN,512)
  assert(file.equals(Buffer.from(regenerate(buffer,178))))
})

test('public smoke seed produces a complete ski area with moving chairs clear of snow',()=>{
  const report=JSON.parse(execFileSync(process.execPath,[
    fileURLToPath(new URL('./mountain-review.mjs',import.meta.url)),'42'
  ]))
  assert.equal(report.seed,42)
  assert.equal(report.clearance.length,2)
  assert(report.clearance.every(({worst})=>worst.gap>0))
  assert.equal(report.guards.length,2)
  assert.equal(report.cabins.length,9)
  assert.equal(Object.keys(report.forms).length,5)
  assert(report.landmarks.Moguls&&report.landmarks.Catwalk&&report.landmarks.Ramp)
  assert.equal(report.gates.length,2)
  assert(report.gates.every(line=>line.length>=8))
  assert(report.closest.margin>0)
})
