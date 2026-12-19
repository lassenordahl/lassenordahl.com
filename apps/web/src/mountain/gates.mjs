// Race gates that give way, as hinged poles do.
//
// A gate pole is screwed into the snow and hinged just above it. Whatever
// hits it lays it over about that hinge, the pole whips back up and shivers
// still. Nothing stops a skier: a pole is blocked aside with a hand and a
// shin, or run straight over and pinned flat under the skis until they have
// passed. A giant slalom panel is two poles tied by cloth, so both go down
// together and the cloth goes with them.
//
// race.mjs builds the gates and says which pole each vertex hangs from
// (`userData.fold`); this turns the poles and rewrites the positions. The
// skier is in metres; a metre is `metre` mountain units. Headless: no scene,
// no DOM (scripts/gates.test.mjs).

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The hinge's spring: about two swings a second, three or four before it is still.
const STIFF = 190, DAMP = 8;
const LAY_RATE = 45; // rad/s a pole is slapped down at
const FEET = 0.3; // metres either side of the line between the feet that is skis and boots
const ARM = 0.12; // what a hand reaches past the hip
const LEAN = 0.8; // how far the body hangs inside the feet at full edge, metres
const AHEAD = 0.4, BEHIND = 0.9; // metres ahead of the feet a hand meets a pole, and behind them the ski tails
// What a pole costs, as the share of speed kept: [blocked aside, run over].
const KEEP = { slalom: [0.996, 0.975], gs: [0.99, 0.95] };

/**
 * @param courses  the meshes from raceCourse (race.mjs)
 * @param metre    mountain units to a metre
 * @param groundAt (x, z) -> snow height, mountain units: how far over a pole can lie
 */
export function createGates(courses, { metre, groundAt = null }) {
  const M = metre;
  const sets = [];
  const poles = [];
  for (const mesh of courses) {
    const fold = mesh.userData?.fold;
    if (!fold) continue;
    const set = { mesh, fold, first: poles.length, awake: 0, drawn: false };
    sets.push(set);
    for (const f of fold.feet) {
      poles.push({
        set, kind: f.kind, gate: f.gate, panel: f.panel, turning: f.turning, side: f.side,
        x: f.x, y: f.y, z: f.z, h: f.h, // mountain units
        px: f.x / M, py: f.y / M, pz: f.z / M, hm: f.h / M, // metres
        mates: f.mates.map((i) => set.first + i),
        tx: 0, tz: 0, // the lean: its direction on the ground times its angle (radians)
        wx: 0, wz: 0,
        hold: 0, hx: 0, hz: 1, // while a body is on it: at least this far over, this way
        passing: false,
      });
    }
  }

  /** How far a pole can lie over toward (dx, dz) before it is on the snow. */
  function flat(pole, dx, dz) {
    if (!groundAt) return Math.PI / 2 - 0.06;
    const e = pole.h * 0.7;
    const fall = pole.y - groundAt(pole.x + dx * e, pole.z + dz * e);
    return Math.PI / 2 + Math.atan2(fall, e) - 0.06;
  }

  const zone = { a: 0, u: 0, how: null };
  /** Where a pole is against a body at p travelling along (fx, fz) and edged `edge` (+ a right turn). */
  function against(pole, p, fx, fz, edge, lean = Math.abs(edge)) {
    const rx = pole.px - p[0], rz = pole.pz - p[2];
    zone.a = rx * fx + rz * fz; // ahead
    zone.u = rx * fz - rz * fx; // to the skier's left
    zone.how = null;
    const left = FEET + ARM + (edge < 0 ? LEAN * lean : 0), right = FEET + ARM + (edge > 0 ? LEAN * lean : 0);
    if (zone.u < left && zone.u > -right) zone.how = Math.abs(zone.u) < FEET ? "over" : "block";
    return zone;
  }

  const heading = (s) => {
    const sp = Math.hypot(s.v[0], s.v[2]);
    return sp > 0.5 ? [s.v[0] / sp, s.v[2] / sp, sp] : [Math.sin(s.yaw), Math.cos(s.yaw), sp];
  };

  function lay(pole, angle, dx, dz, speed, reach) {
    if (!pole.passing && speed > 0) {
      // Struck: the pole is thrown over at the speed of whatever hit it, `reach` up from the hinge.
      const w = Math.min(LAY_RATE, speed / Math.max(0.3, reach));
      pole.wx = dx * w; pole.wz = dz * w;
    }
    pole.hold = Math.max(pole.hold, angle);
    pole.hx = dx; pole.hz = dz;
  }

  /**
   * The skier against the gates, once a frame. `s` is the rider's state
   * (p, v, yaw, edge, grounded; metres). Returns what was struck this frame:
   * { kind: 'slalom'|'gs', how: 'block'|'over', left, turning, keep }.
   */
  function touch(s) {
    const hits = [];
    const [fx, fz, speed] = heading(s);
    for (const pole of poles) {
      if (Math.abs(pole.px - s.p[0]) > 3 || Math.abs(pole.pz - s.p[2]) > 3) { pole.passing = false; continue; }
      const { a, u, how } = against(pole, s.p, fx, fz, s.edge || 0);
      if (!how || a > AHEAD || a < -BEHIND) { pole.passing = false; continue; }
      // Clear over the top in the air; otherwise whatever is in the way goes down.
      const up = s.grounded === false ? s.p[1] - (groundAt ? groundAt(s.p[0] * M, s.p[2] * M) / M : pole.py) : 0; // feet off the snow
      if (up > pole.hm * 0.9) { pole.passing = false; continue; }
      const over = how === "over" || up > 0.25;
      // Blocked: knocked on ahead and away from the body. Run over: straight down under the skis.
      const out = over ? 0 : 0.3 * Math.sign(u);
      const l = Math.hypot(fx + out * fz, fz - out * fx) || 1;
      const dx = (fx + out * fz) / l, dz = (fz - out * fx) / l;
      const most = flat(pole, dx, dz);
      // Under the skis it lies flat; beside the body it leans as far as the body is tall there.
      const angle = over ? most : Math.min(most, 1.05 + 0.3 * smooth(FEET + 0.5, FEET, Math.abs(u)));
      const fresh = !pole.passing;
      lay(pole, angle, dx, dz, speed, over ? 0.3 : 0.9);
      // Cloth ties a panel's poles: the other one follows.
      for (const m of pole.mates) if (poles[m] !== pole) { lay(poles[m], angle * (over ? 0.97 : 0.85), dx, dz, speed, over ? 0.3 : 0.9); poles[m].passing = true; }
      if (fresh) hits.push({ kind: pole.kind, how: over ? "over" : "block", left: u > 0, turning: pole.turning, keep: KEEP[pole.kind][over ? 1 : 0], x: pole.x, y: pole.y, z: pole.z });
      pole.passing = true;
    }
    return hits;
  }

  /** Anything else that sweeps through (a tumbling body): lays over the poles within `r` metres of p. */
  function sweep(p, v, r = 0.6) {
    const sp = Math.hypot(v[0], v[2]);
    if (sp < 0.3) return;
    const fx = v[0] / sp, fz = v[2] / sp;
    for (const pole of poles) {
      const d = Math.hypot(pole.px - p[0], pole.pz - p[2]);
      if (d > r || p[1] - pole.py > pole.hm) continue;
      lay(pole, flat(pole, fx, fz), fx, fz, sp, 0.4);
      pole.passing = true;
    }
  }

  /**
   * The next pole the skier is about to meet, for the body to get ready:
   * { t: seconds away, kind, how, left, turning } or null. The path is carried
   * on along its present arc.
   */
  function ahead(s, within = 0.5) {
    const [fx, fz, speed] = heading(s);
    if (speed < 3) return null;
    let best = null;
    const edge = s.edge || 0;
    for (const pole of poles) {
      if (Math.abs(pole.px - s.p[0]) > 14 || Math.abs(pole.pz - s.p[2]) > 14) continue;
      if (pole.passing || Math.hypot(pole.tx, pole.tz) > 0.5) continue;
      const z = against(pole, s.p, fx, fz, 0);
      const t = (z.a - AHEAD) / speed;
      if (t < 0 || t > within || (best && t >= best.t)) continue;
      // Sideways the skis carry on round their arc: yaw grows to the left.
      const u = z.u - 0.5 * speed * (s.yawRate || 0) * t * t;
      // Laid into the turn that goes round it, the body will be further over by the time it arrives.
      // Upright, or leaning away, only the feet and a hand are in its way.
      const inside = u * edge < 0 && Math.abs(edge) > 0.15;
      const reach = FEET + ARM + (inside ? LEAN * Math.max(0.7, Math.abs(edge)) : 0);
      if (Math.abs(u) > reach) continue;
      best = { t, kind: pole.kind, how: Math.abs(u) < FEET ? "over" : "block", left: u > 0, turning: pole.turning };
    }
    return best;
  }

  /** Let the hinges work, and redraw the gates that moved. */
  function update(dt) {
    const h = Math.min(dt, 1 / 30);
    for (const set of sets) set.awake = 0;
    for (const pole of poles) {
      const still = pole.tx === 0 && pole.tz === 0 && pole.wx === 0 && pole.wz === 0;
      if (still && !pole.hold) continue;
      // Two half steps: the spring is stiff next to a slow frame.
      for (let k = 0; k < 2; k++) {
        const e = h / 2;
        pole.wx += (-STIFF * pole.tx - DAMP * pole.wx) * e;
        pole.wz += (-STIFF * pole.tz - DAMP * pole.wz) * e;
        pole.tx += pole.wx * e;
        pole.tz += pole.wz * e;
      }
      let angle = Math.hypot(pole.tx, pole.tz);
      if (pole.hold) {
        // Pinned by a body: over at least this far, this way.
        const along = pole.tx * pole.hx + pole.tz * pole.hz;
        if (along < pole.hold) {
          const next = Math.min(pole.hold, Math.max(along, 0) + LAY_RATE * h);
          pole.tx = pole.hx * next; pole.tz = pole.hz * next;
          if (next >= pole.hold) { pole.wx = pole.wz = 0; }
          angle = next;
        }
        pole.hold = 0;
      }
      if (angle > 1e-6) {
        // On the snow: it slaps down and stays until the spring lifts it.
        const dx = pole.tx / angle, dz = pole.tz / angle, most = flat(pole, dx, dz);
        if (angle > most) {
          pole.tx = dx * most; pole.tz = dz * most;
          const out = pole.wx * dx + pole.wz * dz;
          if (out > 0) { pole.wx -= dx * out * 1.15; pole.wz -= dz * out * 1.15; }
        }
      }
      if (Math.hypot(pole.tx, pole.tz) < 2e-3 && Math.hypot(pole.wx, pole.wz) < 2e-2) pole.tx = pole.tz = pole.wx = pole.wz = 0;
      pole.set.awake++;
    }
    for (const set of sets) {
      if (set.awake || set.drawn) draw(set);
      set.drawn = set.awake > 0;
    }
  }

  const turned = [0, 0, 0];
  function turn(pole, x, y, z) {
    const ry = y - pole.y;
    const angle = Math.hypot(pole.tx, pole.tz);
    // Below the hinge nothing moves.
    if (angle < 1e-6 || ry < 0.003) { turned[0] = x; turned[1] = y; turned[2] = z; return turned; }
    const dx = pole.tx / angle, dz = pole.tz / angle, c = Math.cos(angle), sn = Math.sin(angle);
    const rx = x - pole.x, rz = z - pole.z, rd = rx * dx + rz * dz;
    const nd = rd * c + ry * sn;
    turned[0] = pole.x + rx + (nd - rd) * dx;
    turned[1] = pole.y + ry * c - rd * sn;
    turned[2] = pole.z + rz + (nd - rd) * dz;
    return turned;
  }

  function draw(set) {
    const { a, b, t, rest } = set.fold;
    const attr = set.mesh.geometry.attributes.position, out = attr.array;
    for (let i = 0, j = 0; i < a.length; i++, j += 3) {
      const x = rest[j], y = rest[j + 1], z = rest[j + 2];
      if (a[i] < 0) { out[j] = x; out[j + 1] = y; out[j + 2] = z; continue; }
      const p = turn(poles[set.first + a[i]], x, y, z);
      let ox = p[0], oy = p[1], oz = p[2];
      if (b[i] !== a[i]) {
        // Cloth: carried by both its poles, by how far along it hangs.
        const q = turn(poles[set.first + b[i]], x, y, z), k = t[i];
        ox += (q[0] - ox) * k; oy += (q[1] - oy) * k; oz += (q[2] - oz) * k;
      }
      out[j] = ox; out[j + 1] = oy; out[j + 2] = oz;
    }
    attr.needsUpdate = true;
  }

  return { poles, touch, sweep, ahead, update, count: poles.length };
}
