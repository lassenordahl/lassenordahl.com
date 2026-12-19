// What is built on the mountain that a skier can run into: cabins, lift
// towers, snow fences, the snowcat, race gates.
//
// Nothing here knows what each thing is. It reads the drawn meshes and marks,
// on a grid of 0.4 m cells, the span of height each cell's geometry covers.
// A cell is solid where that span crosses the skier's body: a lift cable
// overhead is not, the tower under it is. Race gates are `soft`: they are
// skied through and cost almost nothing.
import * as T from 'three'

/**
 * @param objects   top-level objects to read
 * @param opts.cell     cell size, mountain units
 * @param opts.groundAt (x, z) -> ground height, mountain units
 * @param opts.body     the skier's height, mountain units
 * @param opts.skip     objects to leave out (and everything under them)
 * @param opts.soft     objects that are skied through
 */
export function solidGrid(objects, {cell, groundAt, body, skip = [], soft = []}) {
  const skipSet = new Set(skip), softSet = new Set(soft)
  const cells = new Map() // key -> {lo, hi, soft}
  const key = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768)
  const mark = (x, y, z, isSoft) => {
    const k = key(Math.floor(x / cell), Math.floor(z / cell))
    const c = cells.get(k)
    if (!c) cells.set(k, {lo: y, hi: y, soft: isSoft})
    else {
      if (y < c.lo) c.lo = y
      if (y > c.hi) c.hi = y
      if (!isSoft) c.soft = false
    }
  }
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), m = new T.Matrix4(), im = new T.Matrix4()
  function triangles(mesh, matrix, isSoft) {
    const pos = mesh.geometry?.attributes?.position
    if (!pos) return
    const index = mesh.geometry.index
    const count = index ? index.count : pos.count
    for (let i = 0; i + 2 < count; i += 3) {
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(matrix)
      b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(matrix)
      c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(matrix)
      // Enough samples that no cell under the triangle is missed.
      const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))
      const n = Math.min(16, Math.max(1, Math.ceil(longest / (cell * 0.6))))
      for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
        const s = u / n, t = v / n, w = 1 - s - t
        mark(a.x * w + b.x * s + c.x * t, a.y * w + b.y * s + c.y * t, a.z * w + b.z * s + c.z * t, isSoft)
      }
    }
  }
  function visit(obj, isSoft) {
    if (skipSet.has(obj)) return
    isSoft = isSoft || softSet.has(obj)
    if (obj.isInstancedMesh) {
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, im)
        triangles(obj, m.multiplyMatrices(obj.matrixWorld, im), isSoft)
      }
    } else if (obj.isMesh) triangles(obj, obj.matrixWorld, isSoft)
    for (const child of obj.children) visit(child, isSoft)
  }
  for (const obj of objects) {
    obj.updateMatrixWorld(true)
    visit(obj, false)
  }
  // Keep what stands in the way of a body: taller than a shin, and not wholly overhead.
  for (const [k, s] of cells) {
    const ix = Math.floor(k / 65536) - 32768, iz = (k % 65536) - 32768
    const ground = groundAt((ix + .5) * cell, (iz + .5) * cell)
    if (s.hi - ground < body * .18 || s.lo - ground > body * 1.1) cells.delete(k)
    else {s.x = (ix + .5) * cell; s.z = (iz + .5) * cell; s.lo = Math.min(s.lo, ground)}
  }

  /** The nearest solid cell within `r` of (x, z) that a body standing at height y would touch. */
  function hit(x, y, z, r) {
    const reach = Math.ceil((r + cell * .5) / cell), cx = Math.floor(x / cell), cz = Math.floor(z / cell)
    let best = null, bestD = Infinity
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const s = cells.get(key(cx + dx, cz + dz))
      if (!s || y > s.hi || y + body < s.lo) continue
      const d = Math.hypot(x - s.x, z - s.z)
      if (d < r + cell * .5 && d < bestD) {best = s; bestD = d}
    }
    return best && {cell: best, d: bestD, depth: r + cell * .5 - bestD, nx: (x - best.x) / (bestD || 1), nz: (z - best.z) / (bestD || 1)}
  }

  /** Solid (not soft) cells within `range` of (x, z), nearest first, at most `max`. */
  function near(x, z, range, max) {
    const out = []
    for (const s of cells.values()) {
      if (s.soft) continue
      const d = Math.max(Math.abs(s.x - x), Math.abs(s.z - z))
      if (d < range) out.push(s)
    }
    out.sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))
    return out.slice(0, max)
  }

  return {hit, near, cell, count: cells.size}
}
