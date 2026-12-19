// A sled: one rigid body carrying one or two skis, integrated with symplectic
// Euler. It is the test rig of RESEARCH.md 8.5 and what the snow lab drives;
// the real skier replaces it with the Jolt ragdoll.
//
// Body frame = ski frame convention: +x forward, +y up, +z right. The body
// origin is the centre of mass. Quaternions are [x, y, z, w], local -> world.

export const G = 9.81;
const WORLD_UP = [0, 1, 0];

export function quatMul(a, b, out = [0, 0, 0, 1]) {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}
export function quatAxis(axis, angle) {
  const h = angle / 2, s = Math.sin(h);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
}
export function rotate(q, v, out = [0, 0, 0]) {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
  return out;
}
const conj = (q) => [-q[0], -q[1], -q[2], q[3]];

/** Quaternion whose +x is `forward` (made perpendicular to `up`) and +y is `up`. */
export function frameQuat(forward, up) {
  const ul = Math.hypot(up[0], up[1], up[2]);
  const n = [up[0] / ul, up[1] / ul, up[2] / ul];
  const d = forward[0] * n[0] + forward[1] * n[1] + forward[2] * n[2];
  let t = [forward[0] - d * n[0], forward[1] - d * n[1], forward[2] - d * n[2]];
  const tl = Math.hypot(t[0], t[1], t[2]);
  t = [t[0] / tl, t[1] / tl, t[2] / tl];
  const b = [t[1] * n[2] - t[2] * n[1], t[2] * n[0] - t[0] * n[2], t[0] * n[1] - t[1] * n[0]];
  // rotation matrix columns t, n, b -> quaternion
  const m00 = t[0], m10 = t[1], m20 = t[2], m01 = n[0], m11 = n[1], m21 = n[2], m02 = b[0], m12 = b[1], m22 = b[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  return q;
}

/**
 * Mount orientation of a ski on the sled, in degrees:
 *   edge  + = right edge down (roll about the ski's long axis)
 *   steer + = tip to the right (yaw about the sled's up axis)
 *   pitch + = tip up
 */
export function mountQuat({ edge = 0, steer = 0, pitch = 0 } = {}) {
  const r = Math.PI / 180;
  const yaw = quatAxis([0, 1, 0], -steer * r);
  const pit = quatAxis([0, 0, 1], pitch * r);
  const roll = quatAxis([1, 0, 0], edge * r);
  return quatMul(yaw, quatMul(pit, roll));
}

/**
 * createSled({ mass, inertia, mounts, lock, gravity })
 *   mass     kg
 *   inertia  [roll, yaw, pitch] kg m^2 about body x, y, z
 *   mounts   [{ offset: [forward, up, right] from the centre of mass to the ski's boot point,
 *               edge, steer, pitch }]  one per ski
 *   lock     { roll, pitch, yaw }: true holds that body-axis rotation still
 */
export function createSled({ mass = 92, inertia = [8, 12, 12], mounts, lock = {}, gravity = G } = {}) {
  const state = { p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], t: 0 };
  const skis = mounts.map((m) => ({ offset: m.offset.slice(), q: mountQuat(m), edge: m.edge || 0, steer: m.steer || 0, pitch: m.pitch || 0 }));
  const records = skis.map(() => ({
    position: [0, 0, 0], orientation: [0, 0, 0, 1], linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
    attached: true, dt: 1 / 480,
  }));
  const arm = skis.map(() => [0, 0, 0]);
  const sled = {
    state, mass, inertia, lock: { ...lock }, gravity, skis,
    /** external(state) -> { force, torque? } in world axes, added every step (aero, extra load). */
    external: null,
    /** constrain(state): edit state.v / state.w after forces, before the move (rails, prescribed speed). */
    constrain: null,
    /** up(x, z) -> unit normal the roll and pitch locks hold against (standOn sets the terrain's). */
    up: null,
    /** With lock.pitch: the pitch (rad, tip up) to hold against `up`. null = just hold the rate at zero. */
    holdPitch: null,
    lastForce: [0, 0, 0], lastSnowForce: [0, 0, 0],

    setMount(i, m) { Object.assign(skis[i], { edge: m.edge ?? skis[i].edge, steer: m.steer ?? skis[i].steer, pitch: m.pitch ?? skis[i].pitch }); skis[i].q = mountQuat(skis[i]); if (m.offset) skis[i].offset = m.offset.slice(); },

    /** Put the centre of mass at p, body +x along `forward`, +y along `up`. */
    place(p, forward, up) { state.p = p.slice(); state.q = frameQuat(forward, up); return sled; },

    /** The per-ski records the snow module takes (RESEARCH 8.2). Reused objects. */
    records(dt) {
      for (let i = 0; i < skis.length; i++) {
        const r = records[i], a = rotate(state.q, skis[i].offset, arm[i]);
        r.position[0] = state.p[0] + a[0]; r.position[1] = state.p[1] + a[1]; r.position[2] = state.p[2] + a[2];
        quatMul(state.q, skis[i].q, r.orientation);
        const w = state.w;
        r.linearVelocity[0] = state.v[0] + w[1] * a[2] - w[2] * a[1];
        r.linearVelocity[1] = state.v[1] + w[2] * a[0] - w[0] * a[2];
        r.linearVelocity[2] = state.v[2] + w[0] * a[1] - w[1] * a[0];
        r.angularVelocity[0] = w[0]; r.angularVelocity[1] = w[1]; r.angularVelocity[2] = w[2];
        r.dt = dt;
      }
      return records;
    },

    /** Advance one step given the snow module's results for records(dt). */
    step(snowOut, dt) {
      let fx = 0, fy = -mass * gravity, fz = 0, tx = 0, ty = 0, tz = 0;
      let sx = 0, sy = 0, sz = 0;
      for (let i = 0; i < skis.length; i++) {
        const f = snowOut[i].force, tq = snowOut[i].torque, a = arm[i];
        sx += f[0]; sy += f[1]; sz += f[2];
        tx += tq[0] + a[1] * f[2] - a[2] * f[1];
        ty += tq[1] + a[2] * f[0] - a[0] * f[2];
        tz += tq[2] + a[0] * f[1] - a[1] * f[0];
      }
      fx += sx; fy += sy; fz += sz;
      sled.lastSnowForce[0] = sx; sled.lastSnowForce[1] = sy; sled.lastSnowForce[2] = sz;
      if (sled.external) {
        const e = sled.external(state);
        if (e) {
          if (e.force) { fx += e.force[0]; fy += e.force[1]; fz += e.force[2]; }
          if (e.torque) { tx += e.torque[0]; ty += e.torque[1]; tz += e.torque[2]; }
        }
      }
      sled.lastForce[0] = fx; sled.lastForce[1] = fy; sled.lastForce[2] = fz;
      // velocities first (symplectic Euler)
      state.v[0] += (dt * fx) / mass; state.v[1] += (dt * fy) / mass; state.v[2] += (dt * fz) / mass;
      const qc = conj(state.q);
      const wb = rotate(qc, state.w), tb = rotate(qc, [tx, ty, tz]);
      const [I0, I1, I2] = inertia;
      wb[0] += (dt * (tb[0] - (I2 - I1) * wb[1] * wb[2])) / I0;
      wb[1] += (dt * (tb[1] - (I0 - I2) * wb[2] * wb[0])) / I1;
      wb[2] += (dt * (tb[2] - (I1 - I0) * wb[0] * wb[1])) / I2;
      if (sled.lock.roll) wb[0] = 0;
      if (sled.lock.yaw) wb[1] = 0;
      if (sled.lock.pitch) wb[2] = 0;
      rotate(state.q, wb, state.w);
      if (sled.constrain) sled.constrain(state);
      // then positions
      state.p[0] += dt * state.v[0]; state.p[1] += dt * state.v[1]; state.p[2] += dt * state.v[2];
      const [wx, wy, wz] = state.w, [qx, qy, qz, qw] = state.q, h = dt / 2;
      let nx = qx + h * (wx * qw + wy * qz - wz * qy);
      let ny = qy + h * (wy * qw + wz * qx - wx * qz);
      let nz = qz + h * (wz * qw + wx * qy - wy * qx);
      let nw = qw - h * (wx * qx + wy * qy + wz * qz);
      const len = Math.hypot(nx, ny, nz, nw);
      state.q[0] = nx / len; state.q[1] = ny / len; state.q[2] = nz / len; state.q[3] = nw / len;
      // Yaw and pitch do not commute, so zeroing a body-axis rate lets the
      // locked angle drift. Square the locked axes up against the reference up.
      if (sled.lock.roll || sled.lock.pitch) {
        const up = sled.up ? sled.up(state.p[0], state.p[2]) : WORLD_UP;
        if (sled.lock.roll) {
          const r = rotate(state.q, [0, 0, 1]);
          const lean = Math.asin(Math.max(-1, Math.min(1, r[0] * up[0] + r[1] * up[1] + r[2] * up[2])));
          if (Math.abs(lean) > 1e-12) quatMul(state.q, quatAxis([1, 0, 0], lean), state.q);
        }
        if (sled.lock.pitch && sled.holdPitch != null) {
          const f = rotate(state.q, [1, 0, 0]);
          const rise = Math.asin(Math.max(-1, Math.min(1, f[0] * up[0] + f[1] * up[1] + f[2] * up[2])));
          if (Math.abs(rise - sled.holdPitch) > 1e-12) quatMul(state.q, quatAxis([0, 0, 1], sled.holdPitch - rise), state.q);
        }
      }
      state.t += dt;
    },

    /** Kinetic plus gravitational energy, J. */
    energy() {
      const wb = rotate(conj(state.q), state.w);
      return 0.5 * mass * (state.v[0] ** 2 + state.v[1] ** 2 + state.v[2] ** 2)
        + 0.5 * (inertia[0] * wb[0] ** 2 + inertia[1] * wb[1] ** 2 + inertia[2] * wb[2] ** 2)
        + mass * gravity * state.p[1];
    },
    save() { return { p: state.p.slice(), q: state.q.slice(), v: state.v.slice(), w: state.w.slice(), t: state.t }; },
    restore(s) { state.p = s.p.slice(); state.q = s.q.slice(); state.v = s.v.slice(); state.w = s.w.slice(); state.t = s.t; },
  };
  return sled;
}

/**
 * The usual rig: two skis (or one) under a load.
 *   load      N total on the skis when standing; mass = load / g unless `mass` is given,
 *             in which case the difference is a constant downward force
 *   foreAft   m, load ahead (+) of the boots
 *   comHeight m, centre of mass above the ski bases
 *   stance    m between ski centrelines
 */
export function skiSled({ load = 902, mass, foreAft = 0, comHeight = 0, stance = 0.3, edge = 0, steer = 0, pitch = 0, single = false, lock, inertia, gravity = G } = {}) {
  const m = mass ?? load / gravity;
  const sides = single ? [0] : [-stance / 2, stance / 2];
  const sled = createSled({
    mass: m, gravity, lock,
    inertia: inertia || [Math.max(2, 0.09 * m), Math.max(3, 0.13 * m), Math.max(3, 0.13 * m)],
    mounts: sides.map((z) => ({ offset: [-foreAft, -comHeight, z], edge, steer, pitch })),
  });
  const extra = load - m * gravity;
  if (Math.abs(extra) > 1e-9) sled.external = () => ({ force: [0, -extra, 0] });
  sled.comHeight = comHeight; sled.load = load;
  return sled;
}

/**
 * Stand the sled on a terrain at (x, z): body up = surface normal, forward =
 * `heading` (a world direction, projected onto the surface), skis just
 * touching the snow surface. `clearance` lifts it (m).
 */
export function standOn(sled, terrain, x, z, heading = [1, 0, 0], clearance = 0) {
  const s = terrain.normalAt(x, z).slice();
  const snow = terrain.snowTypeAt(x, z);
  const y = terrain.heightAt(x, z) + (snow.depth || 0) / Math.max(0.2, s[1]);
  sled.state.q = frameQuat(heading, s);
  sled.up = terrain.normalAt;
  // lowest point of the rolled ski below its boot point: half a width times sin(edge)
  let drop = 0;
  for (const k of sled.skis) drop = Math.max(drop, 0.065 * Math.abs(Math.sin((k.edge * Math.PI) / 180)));
  const lift = (sled.comHeight || 0) + drop + clearance;
  sled.state.p = [x + s[0] * lift, y + s[1] * lift, z + s[2] * lift];
  sled.state.v = [0, 0, 0]; sled.state.w = [0, 0, 0]; sled.state.t = 0;
  return sled;
}

/** Launch along the body's forward axis at `speed`, plus `side` to the body's right. */
export function launch(sled, speed, side = 0) {
  const f = rotate(sled.state.q, [1, 0, 0]), r = rotate(sled.state.q, [0, 0, 1]);
  sled.state.v = [f[0] * speed + r[0] * side, f[1] * speed + r[1] * side, f[2] * speed + r[2] * side];
  return sled;
}

/** Run snow + sled for `time` seconds; onStep(out, sled, t) may return false to stop. */
export function run(snow, sled, { dt = 1 / 480, time = 1, onStep } = {}) {
  const steps = Math.round(time / dt);
  let out = null;
  for (let i = 0; i < steps; i++) {
    out = snow.step(sled.records(dt));
    sled.step(out, dt);
    if (onStep && onStep(out, sled, sled.state.t) === false) break;
  }
  return out;
}
