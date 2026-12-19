const ease = t => {
  t = Math.max(0, Math.min(1, t))
  return t * t * (3 - 2 * t)
}

function entries(run, h) {
  const points = []
  for (let s = .4; s < run.length - .4; s += .14) {
    const p = run.at(s)
    if (p.weight < .95) continue
    // Start inside the groomed shoulder, clear of the race line.
    for (const side of [-1, 1]) {
      const nx = -side * p.dz, nz = side * p.dx
      const x = p.x + .48 * p.halfWidth * nx
      const z = p.z + .48 * p.halfWidth * nz
      points.push({x, z, nx, nz, y: h(x, z), id: run.id})
    }
  }
  return points
}

// Circular arc in the chord frame. Both the carving pass and exclusion
// queries use horizontal arc distance, even where the traverse curves.
function traverse(a, b, h, bend, reach = 4.1) {
  const chord = Math.hypot(b.x - a.x, b.z - a.z)
  if (chord < 1.2 || chord > reach) return
  const dx = (b.x - a.x) / chord, dz = (b.z - a.z) / chord
  if (dx * a.nx + dz * a.nz < .7 || dx * b.nx + dz * b.nz > -.7) return
  const radius = bend ? chord / (2 * Math.sin(bend)) : 0
  const length = bend ? 2 * bend * radius : chord
  const grade = (a.y - b.y) / length
  if (grade < .045 || grade > .19) return

  const halfWidth = .13
  function at(s) {
    const angle = bend ? s / radius - bend : 0
    const sin = Math.sin(angle), cos = Math.cos(angle)
    const u = bend ? chord/2 + radius*sin : s
    const v = bend ? radius*(Math.cos(bend) - cos) : 0
    return {
      x: a.x + dx*u - dz*v, z: a.z + dz*u + dx*v,
      dx: dx*cos - dz*sin, dz: dz*cos + dx*sin, halfWidth,
      weight: ease(Math.min(s, length - s) / .34)
    }
  }
  function distance(x, z) {
    const u = dx*(x-a.x) + dz*(z-a.z)
    const v = dx*(z-a.z) - dz*(x-a.x)
    if (!bend) return u
    return radius * (bend + Math.atan2((u-chord/2)/radius, Math.cos(bend)-v/radius))
  }

  // Prefer a short contour crossing with little cut or fill on either bank.
  let peak = 0, total = 0, previous = a.y
  const steps = Math.ceil(length / .07)
  for (let i = 1; i < steps; i++) {
    const s = i * length / steps
    const p = at(s)
    for (const q of [-halfWidth, 0, halfWidth]) {
      const y = h(p.x - p.dz*q, p.z + p.dx*q)
      const change = Math.abs(y - (a.y - grade*s))
      // A long traverse is allowed a deeper cut into the bank than the short one between the race pistes.
      if (!(change < (q ? .32 : .19) * (reach > 5 ? 1.9 : 1))) return
      if (!q) {
        const center = y + p.weight * (a.y - grade*s - y)
        if (center > previous) return
        previous = center
      }
      peak = Math.max(peak, change)
      total += change
    }
  }
  if (b.y > previous) return
  const score = peak + total / steps + .06 * length + Math.abs(grade - .1)
  return {score, grade, y: a.y, id: 3, kind: 'catwalk', from: a.id, to: b.id, length, at, distance}
}

// The best traverse between two runs, or nothing. `coarse` thins the places tried.
function between(first, second, h, coarse = 1, reach = 4.1) {
  const thin = list => coarse > 1 ? list.filter((_, i) => (i >> 1) % coarse === 0) : list
  const right = thin(entries(second, h))
  let best
  for (const a of thin(entries(first, h))) for (const b of right) {
    if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) continue
    for (const bend of [0, -.2, .2, -.4, .4]) {
      const candidate = a.y > b.y ? traverse(a, b, h, bend, reach) : traverse(b, a, h, bend, reach)
      if (candidate && (!best || candidate.score < best.score)) best = candidate
    }
  }
  return best
}

function cut(g, best) {
  const {position, snow, groom} = g.attributes
  const start = best.at(0)
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i)
    if (Math.abs(x-start.x) > best.length+.4 || Math.abs(z-start.z) > best.length+.4) continue
    const s = best.distance(x, z)
    if (s <= 0 || s >= best.length) continue
    const p = best.at(s)
    const q = p.dz*(x-p.x) - p.dx*(z-p.z)
    const {weight, halfWidth} = p
    if (Math.abs(q) >= halfWidth + .23) continue
    const blend = weight * ease((halfWidth + .23 - Math.abs(q)) / .23)
    const old = position.getY(i)
    position.setY(i, old + blend * (best.y - best.grade*s - old))
    snow.setX(i, Math.max(snow.getX(i), .05 * blend))
    const compact = weight * ease((halfWidth + .05 - Math.abs(q)) / .09)
    if (compact > groom.getZ(i) || !groom.getZ(i)) groom.setXYZW(i, q, s, compact, best.id)
  }
}

// Catwalks: the connection between the two race pistes first, as there has always been, then traverses
// between other neighbouring runs, each well clear of the ones already cut. Run 2 is a mogul field and
// the parks (6) are fenced, so neither is joined.
export function gradeCatwalks(g, h, runs, most = 4) {
  const links = []
  const open = runs.filter(run => run.id !== 2 && run.id !== 6)
  const pairs = []
  for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) pairs.push([open[i], open[j]])
  // The two race pistes lead.
  pairs.sort((a, b) => (a[0].id + a[1].id === 1 ? -1 : 0) - (b[0].id + b[1].id === 1 ? -1 : 0))
  const middle = link => link.at(link.length / 2)
  for (const [first, second] of pairs) {
    if (links.length >= most) break
    const lead = first.id + second.id === 1 && Math.min(first.id, second.id) === 0
    // Runs further apart than the race pistes are joined by a longer traverse.
    const best = between(first, second, h, lead ? 1 : 3, lead ? 4.1 : 9)
    if (!best) continue
    const m = middle(best)
    if (links.some(link => { const o = middle(link); return Math.hypot(o.x - m.x, o.z - m.z) < 5 })) continue
    cut(g, best)
    links.push(best)
  }
  if (links.length) g.computeVertexNormals()
  return links
}

// Where a catwalk meets a run the cat does not stop square: it swings down
// or up the run, so each end gets two turning arcs (fillets) whose passes
// curve from the catwalk heading into the run's. Returns GLSL that gives the
// strongest arc under a point as (across, along, weight, 0).
export function turnArcs(links, runs) {
  const arcs = []
  for (const link of links) {
    for (const [s, id, back] of [[0, link.from, 1], [link.length, link.to, -1]]) {
      const run = runs.find(r => r.id === id)
      if (!run) continue
      const p = link.at(s)
      const r1 = [back * p.dx, back * p.dz]
      let best = Infinity, tangent
      for (let t = 0; t <= run.length; t += .02) {
        const q = run.at(t), d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2
        if (d < best) { best = d; tangent = [q.dx, q.dz] }
      }
      for (const sign of [1, -1]) {
        const r2 = [sign * tangent[0], sign * tangent[1]]
        const theta = Math.acos(Math.max(-1, Math.min(1, r1[0] * r2[0] + r1[1] * r2[1])))
        if (theta < .35 || theta > Math.PI - .2) continue
        // Tighter where the cat would have to reach far up the run to turn.
        const radius = Math.min(.34, .46 * Math.tan(theta / 2))
        const reach = radius / Math.tan(theta / 2), offset = radius / Math.sin(theta / 2)
        const bx = r1[0] + r2[0], bz = r1[1] + r2[1], bl = Math.hypot(bx, bz)
        const cx = p.x + bx / bl * offset, cz = p.z + bz / bl * offset
        const t1 = [p.x + r1[0] * reach - cx, p.z + r1[1] * reach - cz]
        const t2 = [p.x + r2[0] * reach - cx, p.z + r2[1] * reach - cz]
        const turn = Math.sign(t1[0] * t2[1] - t1[1] * t2[0]) || 1
        arcs.push({cx, cz, radius, ax: t1[0] / radius, az: t1[1] / radius, turn, sweep: Math.PI - theta})
      }
    }
  }
  const f = v => `(${v.toFixed(5)})`
  return `
  vec4 catTurn(vec2 q){
    vec4 best=vec4(0.);
    ${arcs.map(a => `{
      vec2 d=q-vec2(${f(a.cx)},${f(a.cz)});
      float ang=atan(${f(a.turn)}*(${f(a.ax)}*d.y-${f(a.az)}*d.x),${f(a.ax)}*d.x+${f(a.az)}*d.y);
      float u=length(d)-${f(a.radius)};
      float w=(1.-smoothstep(.11,.15,abs(u)))*smoothstep(-.02,${f(.3 * a.sweep)},ang)*(1.-smoothstep(${f(.7 * a.sweep)},${f(a.sweep + .02)},ang));
      if(w>best.z)best=vec4(u,ang*${f(a.radius)},w,0.);
    }`).join('\n')}
    return best;
  }`
}
