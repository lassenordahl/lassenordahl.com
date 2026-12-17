import * as T from 'three'
// Winter Larix decidua. Bare, rising boughs, trailing spur shoots and
// intermittent snow ridges. Uses sculpted.mjs's normalized spruce layout.
export function larchGeometry(seed = 178, snow = .68) {
  const random = () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296
  const jitter = n => n * (2 * random() - 1)
  const positions = [], paint = [], indices = [], cluster = []
  let twig = false
  const V = T.Vector3
  snow = T.MathUtils.clamp(snow, 0, 1)

  // Sweep a pressure stroke around a curved centerline with pointed ends.
  function stroke(points, radii, value, white = false, sides = 4) {
    const axis = new V(), right = new V(), up = new V()
    const ref = Math.abs(points[0].y - points.at(-1).y) > .6 ? new V(1,0,0) : new V(0,1,0)
    let prev
    const base = positions.length / 3
    for (let k = 0; k < points.length; k++) {
      const p = points[k], r = radii[k]
      axis.subVectors(points[k+1] ?? p, points[k-1] ?? p).normalize()
      right.crossVectors(ref, axis).normalize()
      up.crossVectors(axis, right)
      const start = positions.length / 3
      for (let i = 0; i < (r ? sides : 1); i++) {
        const a = i * 2 * Math.PI / sides + .24 * k
        const q = p.clone().addScaledVector(right, r*Math.cos(a))
          .addScaledVector(up, r*Math.sin(a)*(white ? .76 : 1))
        cluster.push(twig ? base : positions.length / 3)
        positions.push(q.x,q.y,q.z)
        paint.push(+white, value*(.95+.07*Math.sin(i*23+k*9)), Math.max(0,q.y)**2)
      }
      if (k) for (let i = 0; i < sides; i++) {
        const j = (i+1)%sides
        if (!r) indices.push(prev+i,prev+j,start)
        else if (k===1) indices.push(prev,start+j,start+i)
        else indices.push(prev+i,prev+j,start+i,prev+j,start+j,start+i)
      }
      prev = start
    }
  }

  const lean = jitter(.026)
  const trunk = y => new V(lean*y*y+.004*Math.sin(12*y), y, .005*Math.sin(8*y))
  stroke([-.06,.02,.24,.45,.66,.8,.94,1].map(trunk),
    [0,.013,.010,.008,.007,.005,.003,0],.78,false,7)

  function cap(at, start, end, thickness, wood) {
    const r = thickness*snow
    if (r < .002) return
    const path = [0,.2,.51,.78,1].map(t => {
      const p = at(start + t*(end-start))
      p.y += wood + r*.18*Math.sin(Math.PI*t)
      return p
    })
    stroke(path,[0,r*.82,r*1.16,r*.69,0],1.04,true,5)
  }

  let angle = random()*6
  const skirt = .17+jitter(.035)
  for (let i=0; i<49; i++) {
    angle += 2.4+jitter(.54)
    const y = skirt + (.96-skirt)*i/48 + jitter(.009)
    const span = (1-y)**.72
    const length = .204*span*(1+jitter(.24))
    const width = .0026+.0055*span
    const fall = (.32-y*.55+jitter(.21))*length
    const bend = jitter(.22)
    const at = t => trunk(y).add(new V(
      length*t*Math.cos(angle+bend*t),
      -fall*t + length*.43*t*(t-.93),
      length*t*Math.sin(angle+bend*t)))
    stroke([0,.12,.48,.8,1].map(at),[0,width,width*.78,width*.49,0],.8)
    if (random()>.12) cap(at,.03,.78+jitter(.16),width*3.5,width*.6)
    for (let j=0; j<5; j++) {
      twig = j !== 2
      const t = .26+j*.14+jitter(.05)
      const a = angle+(j%2 ? 1 : -1)*(.85+jitter(.34))
      const reach = length*(.46+jitter(.14))*(1-.45*t)
      const drop = reach*(.68+jitter(.48)-t*.65)
      const fork = u => at(t).add(new V(reach*u*Math.cos(a),
        -drop*u + reach*.46*u*(1-u),reach*u*Math.sin(a)))
      const w = width*.62
      stroke([0,.22,.78,1].map(fork),[0,w,w*.49,0],.94)
      if (random()>.4) cap(fork,0,.88,w*3.65,w*.48)
    }
    twig = false
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('paint',new T.Float32BufferAttribute(paint,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  // Collapse the fine side shoots only; retain the trunk and every primary bough.
  g.userData.cluster = cluster
  return g
}
