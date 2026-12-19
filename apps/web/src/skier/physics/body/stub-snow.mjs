// Stub ski <-> snow contact (RESEARCH.md section 8.5): rigid terrain plane
// with spring-damper normal force and anisotropic Coulomb friction, behind
// the exact same interface as ../snow/index.mjs `createSnow`.
// Allows testing and running the body module standalone, while keeping the
// real snow module a drop-in replacement.

export function createStubSnow({ terrain, skis, muLong = 0.05, muLat = 0.85, stiffness = 8e4, damping = 2800 } = {}) {
  const N = 5;
  const xs = [-0.75, -0.375, 0, 0.375, 0.75];
  const kS = stiffness / N;
  const cS = damping / N;

  const makeOut = () => ({
    force: [0, 0, 0],
    torque: [0, 0, 0],
    stations: xs.map(() => ({
      point: [0, 0, 0],
      force: [0, 0, 0],
      normalForce: 0,
      lateralForce: 0,
      longitudinalForce: 0,
      penetration: 0,
      deflection: 0,
      state: "air",
    })),
    edgeAngle: 0,
    attackAngle: 0,
    centreOfPressure: 0,
    sinkDepth: 0,
    turnRadius: Infinity,
    load: 0,
    contacts: 0,
  });

  const results = (skis || [null, null]).map(makeOut);

  function step(records) {
    for (let s = 0; s < records.length; s++) {
      const rec = records[s];
      const out = results[s];
      const [Px, Py, Pz] = rec.position;
      const [qx, qy, qz, qw] = rec.orientation;
      const [Vx, Vy, Vz] = rec.linearVelocity;
      const [Wx, Wy, Wz] = rec.angularVelocity;

      // Ski frame: +x forward, +y up (base normal), +z right
      const tx = 1 - 2 * (qy * qy + qz * qz), ty = 2 * (qx * qy + qw * qz), tz = 2 * (qx * qz - qw * qy);
      const bx = 2 * (qx * qz + qw * qy), by = 2 * (qy * qz - qw * qx), bz = 1 - 2 * (qx * qx + qy * qy);

      const muBrake = rec.attached === false ? 0.40 : muLong;

      let Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0, load = 0, moment = 0, contacts = 0;
      for (let i = 0; i < N; i++) {
        const x = xs[i];
        const rx = x * tx, ry = x * ty, rz = x * tz;
        const px = Px + rx, py = Py + ry, pz = Pz + rz;
        const h = terrain.heightAt(px, pz);
        const n = terrain.normalAt(px, pz);
        const pen = (h - py) * n[1];
        const st = out.stations[i];
        st.point[0] = px; st.point[1] = py; st.point[2] = pz;

        if (pen <= 0) {
          st.force[0] = st.force[1] = st.force[2] = 0;
          st.normalForce = st.lateralForce = st.longitudinalForce = st.penetration = 0;
          st.state = "air";
          continue;
        }
        contacts++;
        const vx = Vx + Wy * rz - Wz * ry;
        const vy = Vy + Wz * rx - Wx * rz;
        const vz = Vz + Wx * ry - Wy * rx;
        const vn = vx * n[0] + vy * n[1] + vz * n[2];
        const fn = Math.max(0, kS * pen - cS * vn);

        // Project ski forward onto snow plane
        const td = tx * n[0] + ty * n[1] + tz * n[2];
        let ax = tx - td * n[0], ay = ty - td * n[1], az = tz - td * n[2];
        const al = Math.hypot(ax, ay, az) || 1;
        ax /= al; ay /= al; az /= al;
        const lx = ay * n[2] - az * n[1], ly = az * n[0] - ax * n[2], lz = ax * n[1] - ay * n[0];

        const vt = vx * ax + vy * ay + vz * az;
        const vl = vx * lx + vy * ly + vz * lz;
        // Smooth Coulomb friction (tanh regularisation near 0)
        const ft = -muBrake * fn * Math.tanh(vt / 0.15);
        const fl = -muLat * fn * Math.tanh(vl / 0.15);

        const fx = fn * n[0] + ft * ax + fl * lx;
        const fy = fn * n[1] + ft * ay + fl * ly;
        const fz = fn * n[2] + ft * az + fl * lz;
        Fx += fx; Fy += fy; Fz += fz;
        Tx += ry * fz - rz * fy; Ty += rz * fx - rx * fz; Tz += rx * fy - ry * fx;

        st.force[0] = fx; st.force[1] = fy; st.force[2] = fz;
        st.normalForce = fn; st.lateralForce = fl; st.longitudinalForce = ft;
        st.penetration = pen;
        st.state = Math.abs(vl) > 0.2 ? "skid" : "carve";
        load += fn; moment += fn * x;
      }

      out.force[0] = Fx; out.force[1] = Fy; out.force[2] = Fz;
      out.torque[0] = Tx; out.torque[1] = Ty; out.torque[2] = Tz;
      out.load = load;
      out.centreOfPressure = load > 0 ? moment / load : 0;
      out.contacts = contacts;
    }
    return results;
  }

  // Soft-snow bearing/drag for body parts in powder (matches snow/index.mjs signature)
  function bodyInSnow({ position, velocity, frontalArea = 0, footprintArea = 0, mass = 10, dt = 1 / 480 }, target) {
    const out = target || [0, 0, 0];
    out[0] = out[1] = out[2] = 0;
    const snow = terrain.snowTypeAt ? terrain.snowTypeAt(position[0], position[2]) : null;
    if (!snow || !(snow.depth > 0) || !(snow.k > 0)) return out;
    const s = terrain.normalAt(position[0], position[2]);
    const zRaw = snow.depth - (position[1] - terrain.heightAt(position[0], position[2])) * s[1];
    if (zRaw <= 0) return out;
    const zMax = snow.rhoF > snow.rho0 ? snow.depth * (1 - snow.rho0 / snow.rhoF) : snow.depth;
    const zIn = Math.min(zRaw, zMax);
    const [vx, vy, vz] = velocity;
    const vs = vx * s[0] + vy * s[1] + vz * s[2];
    const p = snow.k * 1000 * Math.pow(zIn, snow.n);
    const stiffnessLoc = (snow.n * p * footprintArea) / Math.max(zIn, 1e-4);
    // Powder compaction is plastic: resist downward motion (vs < 0) with full
    // Bekker compaction, and once stopped (vs >= 0) only support weight without
    // springing the body back out of the crater.
    const staticBearing = p * footprintArea;
    let bearing = vs < 0
      ? Math.max(0, staticBearing - 0.5 * Math.sqrt(stiffnessLoc * mass) * vs)
      : Math.min(staticBearing, mass * 9.81) * Math.max(0, 1 - 10 * vs);
    if (zRaw > zMax) {
      const kLock = (0.25 * mass) / (dt * dt);
      bearing += Math.max(0, kLock * (zRaw - zMax) - Math.sqrt(kLock * mass) * vs);
    }
    const spd = Math.hypot(vx, vy, vz);
    const drag = 0.5 * (snow.cD ?? 2) * snow.rho0 * spd * frontalArea;
    out[0] = bearing * s[0] - drag * vx;
    out[1] = bearing * s[1] - drag * vy;
    out[2] = bearing * s[2] - drag * vz;
    return out;
  }

  return {
    step,
    bodyInSnow,
    saveState: () => ({}),
    restoreState: () => {},
    reset: () => {},
  };
}
