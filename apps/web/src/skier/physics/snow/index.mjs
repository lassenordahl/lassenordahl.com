// Ski <-> snow contact model. Design: ../RESEARCH.md sections 2 and 8.
// Conventions, the station loop and how to program a snow type: ./README.md.
//
// Plain JS, no engine, no randomness, no clock. Same inputs give the same
// bits out. Output objects are reused between calls: copy what you keep.

import { DEFAULT_LAWS } from "./laws.mjs";
import { normaliseSki } from "./ski.mjs";

export { DEFAULT_LAWS } from "./laws.mjs";
export * as laws from "./laws.mjs";
export { SNOW, SNOW_KEYS, snowType } from "./types.mjs";
export { DEFAULT_SKI, defaultSki, sidecutStations, normaliseSki } from "./ski.mjs";
export * from "./terrain.mjs";

export const DEFAULT_NUMERICS = {
  stiffnessCap: 3e5,   // N/m, summed contact stiffness per ski at dtRef (RESEARCH 2.2)
  dtRef: 1 / 480,      // the cap scales as (dtRef / dt)^2
  refMass: 5,          // kg, ski + boot: the mass the damping is sized for
  dampingRatio: 0.5,   // of critical for refMass on the capped stiffness (sourced range 0.3-0.7)
  bristleRatio: 1,     // stick/slip anchor stiffness as a share of the normal cap
  relaxLength: 0.5,    // m of travel over which a lateral anchor forgets its stretch
  stickSpeed: 0.3,     // m/s, below this glide friction blends to breakaway
  grooveAttack: (5 * Math.PI) / 180, // groove memory only while the ski's attack angle is under this
  solveIterations: 16, // flex-spring / snow series solve
};

const AIR = "air", CARVE = "carve", SKID = "skid";

export function createSnow(options) {
  const terrain = options.terrain;
  const snowTypeAt = options.snowTypeAt || terrain.snowTypeAt;
  if (!terrain || !terrain.heightAt || !terrain.normalAt || !snowTypeAt) {
    throw new Error("createSnow needs terrain.heightAt, terrain.normalAt and snowTypeAt");
  }
  const num = { ...DEFAULT_NUMERICS, ...options.numerics };
  const baseLaws = { ...DEFAULT_LAWS, ...options.laws };
  const lawCache = new WeakMap(); // keyed by the snow type object; never iterated
  function lawsFor(snow) {
    if (!snow.laws) return baseLaws;
    let merged = lawCache.get(snow);
    if (!merged) lawCache.set(snow, (merged = { ...baseLaws, ...snow.laws }));
    return merged;
  }

  const skis = options.skis.map(makeSki);

  // The station context handed to the laws. One object, refilled per station.
  const c = {
    snow: null, ski: null, i: 0, x: 0, w: 0, ds: 0, dsSoft: 0, k: 0,
    theta: 0, pitch: 0, speed: 0, vt: 0, vl: 0, vs: 0, vInto: 0,
    depth: 0, zMax: 0, z: 0, e: 0, eShear: 0,
    Fn: 0, Fsoft: 0, Fmom: 0, load: 0, leading: false,
    dt: 0, kNum: 0, stickSpeed: num.stickSpeed,
  };

  function makeSki(spec) {
    const g = normaliseSki(spec);
    const N = g.N;
    const f = () => new Float64Array(N);
    return {
      g, N,
      // persistent state
      uL: f(), uT: f(), skid: new Uint8Array(N), groove: f(), deflection: f(),
      // per-step scratch
      Ff: f(), Fs: f(), Fm: f(), u: f(), z: f(), e: f(), eShear: f(), psi: f(), Y: f(),
      px: f(), py: f(), pz: f(), sx: f(), sy: f(), sz: f(), tx: f(), ty: f(), tz: f(),
      lx: f(), ly: f(), lz: f(), th: f(), nsU: f(), firm: new Uint8Array(N), touch: new Uint8Array(N),
      snow: new Array(N).fill(null),
      numDt: 0, kS: 0, cN: 0, kB: 0, cB: 0,
      out: {
        force: [0, 0, 0], torque: [0, 0, 0],
        stations: Array.from({ length: N }, () => ({
          point: [0, 0, 0], force: [0, 0, 0],
          normalForce: 0, lateralForce: 0, longitudinalForce: 0,
          penetration: 0, deflection: 0, state: AIR,
          // extras, for drawing and tests
          firmForce: 0, softForce: 0, momentumForce: 0, ploughForce: 0,
          edgeDepth: 0, softDepth: 0, numericalPenetration: 0, grooveDepth: 0,
          grip: 0, mu: 0, yaw: 0, slipAngle: 0, edgeAngle: 0, snow: null,
          normal: [0, 1, 0], tangent: [1, 0, 0], lateral: [0, 0, 1],
        })),
        edgeAngle: 0, attackAngle: 0, centreOfPressure: 0, sinkDepth: 0, turnRadius: Infinity,
        // extras
        load: 0, pitch: 0, forwardSpeed: 0, lateralSpeed: 0, contacts: 0, attached: true,
      },
    };
  }

  // Numerical stiffness per station so the *summed* series stiffness (snow
  // spring in series with each flex spring) equals the cap for this dt.
  function setNumerics(ski, dt) {
    if (ski.numDt === dt) return;
    const cap = num.stiffnessCap * (num.dtRef / dt) * (num.dtRef / dt);
    const { k } = ski.g, N = ski.N;
    const total = (kS) => {
      let sum = 0;
      for (let i = 0; i < N; i++) sum += k[i] === Infinity ? kS : (k[i] * kS) / (k[i] + kS);
      return sum;
    };
    let lo = cap / N, hi = cap;
    if (total(hi) <= cap) lo = hi;
    else for (let it = 0; it < 60; it++) { const mid = 0.5 * (lo + hi); if (total(mid) < cap) lo = mid; else hi = mid; }
    const cTotal = 2 * num.dampingRatio * Math.sqrt(cap * num.refMass);
    ski.kS = lo;
    ski.cN = cTotal / N;
    ski.kB = (num.bristleRatio * cap) / N;
    ski.cB = cTotal / N;
    ski.numDt = dt;
  }

  // ---------------------------------------------------------------- one ski
  function stepSki(ski, rec) {
    const { g, N, out } = ski;
    const dt = rec.dt;
    if (!(dt > 0)) throw new Error("ski record needs dt > 0");
    setNumerics(ski, dt);
    const kS = ski.kS;
    const [Px, Py, Pz] = rec.position;
    const [qx, qy, qz, qw] = rec.orientation;
    const [Vx, Vy, Vz] = rec.linearVelocity;
    const [Wx, Wy, Wz] = rec.angularVelocity;

    // Ski frame: t forward (local +x), n base normal (local +y), b right (local +z).
    const tx = 1 - 2 * (qy * qy + qz * qz), ty = 2 * (qx * qy + qw * qz), tz = 2 * (qx * qz - qw * qy);
    let nx = 2 * (qx * qy - qw * qz), ny = 1 - 2 * (qx * qx + qz * qz), nz = 2 * (qy * qz + qw * qx);
    let bx = 2 * (qx * qz + qw * qy), by = 2 * (qy * qz - qw * qx), bz = 1 - 2 * (qx * qx + qy * qy);

    // The snow under the boot gives the ski-level angles, and says which face is down.
    const sP = terrain.normalAt(Px, Pz);
    if (nx * sP[0] + ny * sP[1] + nz * sP[2] < 0) { nx = -nx; ny = -ny; nz = -nz; bx = -bx; by = -by; bz = -bz; }
    {
      const sx = sP[0], sy = sP[1], sz = sP[2];
      const td = tx * sx + ty * sy + tz * sz;
      let ax = tx - td * sx, ay = ty - td * sy, az = tz - td * sz;
      const len = Math.hypot(ax, ay, az);
      if (len > 1e-6) {
        ax /= len; ay /= len; az /= len;
        const lx = ay * sz - az * sy, ly = az * sx - ax * sz, lz = ax * sy - ay * sx;
        out.edgeAngle = Math.atan2(nx * lx + ny * ly + nz * lz, nx * sx + ny * sy + nz * sz);
        out.pitch = Math.asin(Math.max(-1, Math.min(1, td)));
        out.forwardSpeed = Vx * ax + Vy * ay + Vz * az;
        out.lateralSpeed = Vx * lx + Vy * ly + Vz * lz;
      } else {
        out.edgeAngle = 0; out.pitch = td > 0 ? Math.PI / 2 : -Math.PI / 2; out.forwardSpeed = 0; out.lateralSpeed = 0;
      }
      const fs = Math.abs(out.forwardSpeed), ls = Math.abs(out.lateralSpeed);
      out.attackAngle = fs + ls > 1e-3 ? Math.atan2(ls, fs) : 0;
    }
    const travel = out.forwardSpeed >= 0 ? 1 : -1;
    c.ski = g.spec; c.dt = dt; c.kNum = kS; c.speed = Math.hypot(Vx, Vy, Vz);

    // ---- pass 1: geometry and normal forces, station by station
    let leading = -1;
    for (let i = 0; i < N; i++) {
      const x = g.x[i], z0 = g.z0[i];
      const rx = x * tx + z0 * nx, ry = x * ty + z0 * ny, rz = x * tz + z0 * nz; // boot -> undeflected base centre
      const cx = Px + rx, cy = Py + ry, cz = Pz + rz;
      const yb = terrain.heightAt(cx, cz);
      const s = terrain.normalAt(cx, cz);
      const snow = snowTypeAt(cx, cz);
      const sx = s[0], sy = s[1], sz = s[2];
      ski.snow[i] = snow; ski.sx[i] = sx; ski.sy[i] = sy; ski.sz[i] = sz;
      ski.Ff[i] = 0; ski.Fs[i] = 0; ski.Fm[i] = 0; ski.u[i] = 0; ski.z[i] = 0; ski.e[i] = 0;
      ski.firm[i] = 0; ski.touch[i] = 0; ski.deflection[i] = 0; ski.psi[i] = 0;

      // Snow-plane frame under this station: ts along the ski, l to its right.
      const td = tx * sx + ty * sy + tz * sz;
      let ax = tx - td * sx, ay = ty - td * sy, az = tz - td * sz;
      const len = Math.hypot(ax, ay, az);
      if (len < 1e-6) { ski.Y[i] = 0; ski.th[i] = 0; ski.nsU[i] = 1; ski.tx[i] = tx; ski.ty[i] = ty; ski.tz[i] = tz; ski.lx[i] = bx; ski.ly[i] = by; ski.lz[i] = bz; continue; }
      ax /= len; ay /= len; az /= len;
      const lx = ay * sz - az * sy, ly = az * sx - ax * sz, lz = ax * sy - ay * sx;
      ski.tx[i] = ax; ski.ty[i] = ay; ski.tz[i] = az; ski.lx[i] = lx; ski.ly[i] = ly; ski.lz[i] = lz;

      // Signed edge angle (+ = right edge down), softened toward tip and tail by torsion.
      // The ski flexes along the body's base normal, so flex terms use the
      // body angle; the twist only turns the station's own cross-section.
      const thetaBody = Math.atan2(nx * lx + ny * ly + nz * lz, nx * sx + ny * sy + nz * sz);
      const theta = thetaBody * g.torsion[i];
      const sinT = Math.sin(Math.abs(theta)), cosT = Math.cos(theta);
      const sinB = Math.sin(Math.abs(thetaBody));
      const nsU = Math.max(0.17, Math.cos(thetaBody) * len); // height gained per metre of flex
      ski.th[i] = theta; ski.nsU[i] = nsU;

      const half = g.yEdge[i];
      const depth = snow.depth > 0 ? snow.depth : 0;
      const zMax = depth > 0 && snow.rhoF > snow.rho0 ? depth * (1 - snow.rho0 / snow.rhoF) : depth;
      const hFirm = depth - zMax;          // firm (or fully compacted) surface, above the base
      const hC0 = (cy - yb) * sy;          // undeflected base centre above the base, along s
      const edgeDrop = half * sinT;
      const u0 = hFirm - hC0 + edgeDrop;   // edge below the firm surface
      const z0raw = depth - hC0;           // base centre below the snow surface
      // Unpressed footprint, in case the station stays in the air.
      ski.Y[i] = (theta < 0 ? -1 : 1) * (half * cosT + z0 * sinB);
      if (u0 <= 0 && z0raw <= 0) continue;

      const pvx = Vx + Wy * rz - Wz * ry, pvy = Vy + Wz * rx - Wx * rz, pvz = Vz + Wx * ry - Wy * rx;
      const vs = pvx * sx + pvy * sy + pvz * sz;
      c.snow = snow; c.i = i; c.x = x; c.w = g.w[i]; c.ds = g.ds[i]; c.dsSoft = g.ds[i] * g.softScale;
      c.k = g.k[i]; c.theta = theta; c.pitch = out.pitch; c.depth = depth; c.zMax = zMax;
      c.vs = vs; c.vInto = -(pvx * nx + pvy * ny + pvz * nz);
      c.vt = pvx * ax + pvy * ay + pvz * az; c.vl = pvx * lx + pvy * ly + pvz * lz;
      c.z = 0; c.e = 0; c.eShear = 0; c.Fn = 0; c.Fsoft = 0; c.Fmom = 0; c.load = 0; c.leading = false;
      const laws = lawsFor(snow);

      // Snow spring (physical law, stiffness-capped) in series with the flex
      // spring: find the deflection where k delta = F_snow(delta).
      let Ff = 0, Fs = 0, u = 0, z = 0;
      const contact = (delta) => {
        const hC = hC0 + delta * nsU;
        u = hFirm - hC + edgeDrop;
        z = Math.min(depth - hC, zMax);
        Ff = u > 0 ? Math.min(kS * u, laws.normal(c, u)) : 0;
        Fs = z > 0 ? Math.min(kS * z, laws.soft(c, z)) : 0;
        return Ff + Fs;
      };
      let delta = 0;
      const F0 = contact(0);
      const k = g.k[i];
      if (F0 > 0 && k !== Infinity) {
        let lo = 0, hi = Math.max(u0, z0raw) / nsU, gLo = -F0, gHi = k * hi; // g = k delta - F
        for (let it = 0; it < num.solveIterations; it++) {
          let mid = (lo * gHi - hi * gLo) / (gHi - gLo); // regula falsi, Illinois variant
          if (!(mid > lo && mid < hi)) mid = 0.5 * (lo + hi);
          const gm = k * mid - contact(mid);
          if (gm > 0) { hi = mid; gHi = gm; gLo *= 0.5; } else { lo = mid; gLo = gm; gHi *= 0.5; }
          if (hi - lo < 1e-9) break;
        }
        delta = 0.5 * (lo + hi);
        contact(delta);
      }
      // Damping stands in for the snow's plasticity (the groove does not
      // spring back). No adhesion: the total never pulls.
      const spring = Ff + Fs;
      if (u > 0 || z > 0) {
        const total = Math.max(0, spring - ski.cN * vs);
        if (spring > 0) { const r = total / spring; Ff *= r; Fs *= r; }
        else if (u > 0) Ff = total; else Fs = total;
      }
      c.z = Math.max(0, z);
      const e = Ff > 0 ? physicalDepth(laws.normal, Ff, u) : 0;
      const Fm = z > 0 ? laws.momentum(c) : 0;
      ski.Ff[i] = Ff; ski.Fs[i] = Fs; ski.Fm[i] = Fm;
      ski.u[i] = Math.max(0, u); ski.z[i] = Math.max(0, z); ski.e[i] = e;
      ski.deflection[i] = delta;
      ski.firm[i] = Ff > 0 ? 1 : 0;
      ski.touch[i] = Ff > 0 || Fs > 0 || Fm !== 0 ? 1 : 0;
      if (z > 0 && (leading < 0 || travel > 0)) leading = i; // tip-most when moving forward, tail-most backward

      // Where the edge really is (numerical penetration swapped for the
      // physical one), across the snow plane: the footprint of section 2.5.
      const zeta = z0 + delta + (Ff > 0 ? (u - e) / nsU : 0);
      ski.Y[i] = (theta < 0 ? -1 : 1) * (half * cosT + zeta * sinB);

      // Contact point: centre of the pressed strip. Flat base -> centreline;
      // edged -> a third of the wetted width in from the edge.
      let off = 0;
      if (Ff > 0 && sinT > 1e-9) {
        const wS = 2 * half * sinT;
        off = u >= wS ? ((half / 3) * wS) / (2 * u - wS) : half - u / (3 * sinT);
        off *= theta < 0 ? -1 : 1;
      }
      if (Ff > 0) {
        // The damper is spread over the pressed strip too, so rolling shifts
        // the pressure toward the edge going down: roll damping c ww^2 / 12.
        const ww = sinT > 1e-9 ? Math.min(2 * half, u / sinT) : 2 * half;
        off += (ski.cN * ww * ww * (Wx * tx + Wy * ty + Wz * tz)) / (12 * Ff);
        off = Math.max(-half, Math.min(half, off)) * (Ff / (Ff + Fs));
      }
      const zz = z0 + delta;
      ski.px[i] = Px + x * tx + zz * nx + off * bx;
      ski.py[i] = Py + x * ty + zz * ny + off * by;
      ski.pz[i] = Pz + x * tz + zz * nz + off * bz;
    }

    // ---- pass 2: groove memory (2.2) and the edge footprint's local yaw (2.5)
    const carving = out.attackAngle < num.grooveAttack;
    let deepest = 0;
    for (let j = 0; j < N; j++) {
      const i = travel > 0 ? N - 1 - j : j; // front of the ski first
      if (!ski.firm[i]) { ski.eShear[i] = 0; continue; }
      const e = ski.e[i];
      ski.eShear[i] = carving && !ski.skid[i] ? Math.max(e, deepest) : e;
      if (carving) deepest = Math.max(deepest, e);
    }
    // The edge's footprint is where the pressed stations sit across the snow
    // plane. A ski bends to lie in its own groove, so the stations share one
    // arc: fit Y = a + b x + c x^2 through the pressed stations (weighted by
    // load, so a station fades in as it touches) and take each station's
    // no-slip direction from that arc. Two patches or fewer cannot hold an arc.
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0, count = 0, bite = 0;
    const xRef = g.x[N >> 1];
    for (let i = 0; i < N; i++) {
      if (!ski.firm[i]) continue;
      const wgt = ski.Ff[i], x = g.x[i] - xRef, x2 = x * x;
      s0 += wgt; s1 += wgt * x; s2 += wgt * x2; s3 += wgt * x2 * x; s4 += wgt * x2 * x2;
      t0 += wgt * ski.Y[i]; t1 += wgt * x * ski.Y[i]; t2 += wgt * x2 * ski.Y[i];
      // Both edges are in the snow while the whole base is: fade the sidecut in with the wedge.
      bite += wgt * Math.min(1, (2 * g.yEdge[i] * Math.sin(Math.abs(ski.th[i]))) / Math.max(ski.u[i], 1e-9));
      count++;
    }
    let radius = Infinity;
    if (count >= 2 && s0 > 0) {
      bite /= s0;
      let slope = 0, curve = 0;
      const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
      if (count >= 3 && Math.abs(det) > 1e-12 * s0 * s2 * s4) {
        slope = (s0 * (t1 * s4 - s3 * t2) - t0 * (s1 * s4 - s3 * s2) + s2 * (s1 * t2 - t1 * s2)) / det;
        curve = (s0 * (s2 * t2 - t1 * s3) - s1 * (s1 * t2 - t1 * s2) + t0 * (s1 * s3 - s2 * s2)) / det;
      } else {
        const d2 = s0 * s2 - s1 * s1;
        if (Math.abs(d2) > 1e-12 * s0 * s2) slope = (s0 * t1 - s1 * t0) / d2;
      }
      for (let i = 0; i < N; i++) if (ski.firm[i]) ski.psi[i] = bite * (slope + 2 * curve * (g.x[i] - xRef));
      const kappa = 2 * curve * bite;
      if (Math.abs(kappa) > 1e-5) radius = 1 / Math.abs(kappa);
    }
    out.turnRadius = radius;

    // ---- pass 3: stick/slip along and across each station, then the wrench
    let Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0;
    let load = 0, moment = 0, sink = 0, contacts = 0;
    for (let i = 0; i < N; i++) {
      const st = out.stations[i];
      const snow = ski.snow[i];
      st.snow = snow; st.deflection = ski.deflection[i]; st.edgeAngle = ski.th[i]; st.yaw = ski.psi[i];
      st.normal[0] = ski.sx[i]; st.normal[1] = ski.sy[i]; st.normal[2] = ski.sz[i];
      if (!ski.touch[i]) {
        ski.uL[i] = 0; ski.uT[i] = 0; ski.skid[i] = 0; ski.groove[i] = 0;
        const x = g.x[i], z0 = g.z0[i];
        st.point[0] = Px + x * tx + z0 * nx; st.point[1] = Py + x * ty + z0 * ny; st.point[2] = Pz + x * tz + z0 * nz;
        st.force[0] = st.force[1] = st.force[2] = 0;
        st.normalForce = st.lateralForce = st.longitudinalForce = 0;
        st.firmForce = st.softForce = st.momentumForce = st.ploughForce = 0;
        st.penetration = st.edgeDepth = st.softDepth = st.numericalPenetration = st.grooveDepth = 0;
        st.grip = st.mu = st.slipAngle = 0; st.state = AIR;
        continue;
      }
      contacts++;
      const Ff = ski.Ff[i], Fs = ski.Fs[i], Fm = ski.Fm[i];
      const sx = ski.sx[i], sy = ski.sy[i], sz = ski.sz[i];
      // Local edge tangent: the snow-plane ski axis yawed by psi (+ = toward the right).
      const cp = Math.cos(ski.psi[i]), sp = Math.sin(ski.psi[i]);
      const ax = ski.tx[i] * cp + ski.lx[i] * sp, ay = ski.ty[i] * cp + ski.ly[i] * sp, az = ski.tz[i] * cp + ski.lz[i] * sp;
      const lx = ski.lx[i] * cp - ski.tx[i] * sp, ly = ski.ly[i] * cp - ski.ty[i] * sp, lz = ski.lz[i] * cp - ski.tz[i] * sp;
      const rx = ski.px[i] - Px, ry = ski.py[i] - Py, rz = ski.pz[i] - Pz;
      const pvx = Vx + Wy * rz - Wz * ry, pvy = Vy + Wz * rx - Wx * rz, pvz = Vz + Wx * ry - Wy * rx;
      const vt = pvx * ax + pvy * ay + pvz * az, vl = pvx * lx + pvy * ly + pvz * lz;

      c.snow = snow; c.i = i; c.x = g.x[i]; c.w = g.w[i]; c.ds = g.ds[i]; c.dsSoft = g.ds[i] * g.softScale;
      c.k = g.k[i]; c.theta = ski.th[i]; c.pitch = out.pitch;
      c.depth = snow.depth > 0 ? snow.depth : 0; c.z = ski.z[i]; c.e = ski.e[i]; c.eShear = ski.eShear[i];
      c.vt = vt; c.vl = vl; c.vs = pvx * sx + pvy * sy + pvz * sz; c.vInto = -(pvx * nx + pvy * ny + pvz * nz);
      c.Fn = Ff; c.Fsoft = Fs; c.Fmom = Fm; c.load = Ff + Fs; c.leading = i === leading;
      const laws = lawsFor(snow);
      const gripR = laws.edge(c, 1), gripL = laws.edge(c, -1);
      const mu = laws.glide(c);
      const drag = laws.plough(c);
      const gripT = mu * (Ff + Fs) + drag;

      // Anchors (bristles): a spring from the station to a point stuck in the
      // snow, dragged along when the spring would exceed what the snow can give.
      // The lateral anchor is left behind as the ski runs onto fresh snow, so
      // it relaxes over relaxLength of travel: a brush, stiff at a standstill,
      // a slip-angle spring at speed.
      let uL = (ski.uL[i] + vl * dt) / (1 + (Math.abs(vt) * dt) / num.relaxLength);
      let fl = -ski.kB * uL - ski.cB * vl, skid = 0;
      if (fl > gripR) { fl = gripR; uL = -fl / ski.kB; skid = 1; }
      else if (fl < -gripL) { fl = -gripL; uL = -fl / ski.kB; skid = 1; }
      let uT = ski.uT[i] + vt * dt;
      let ft = -ski.kB * uT - ski.cB * vt;
      if (ft > gripT) { ft = gripT; uT = -ft / ski.kB; } else if (ft < -gripT) { ft = -gripT; uT = -ft / ski.kB; }
      ski.uL[i] = uL; ski.uT[i] = uT; ski.skid[i] = skid; ski.groove[i] = ski.eShear[i];

      const an = Fs + Fm; // along the base normal
      const fx = Ff * sx + an * nx + fl * lx + ft * ax;
      const fy = Ff * sy + an * ny + fl * ly + ft * ay;
      const fz = Ff * sz + an * nz + fl * lz + ft * az;
      Fx += fx; Fy += fy; Fz += fz;
      Tx += ry * fz - rz * fy; Ty += rz * fx - rx * fz; Tz += rx * fy - ry * fx;

      st.point[0] = ski.px[i]; st.point[1] = ski.py[i]; st.point[2] = ski.pz[i];
      st.force[0] = fx; st.force[1] = fy; st.force[2] = fz;
      st.tangent[0] = ax; st.tangent[1] = ay; st.tangent[2] = az;
      st.lateral[0] = lx; st.lateral[1] = ly; st.lateral[2] = lz;
      st.normalForce = Ff + Fs + Fm; st.lateralForce = fl; st.longitudinalForce = ft;
      st.firmForce = Ff; st.softForce = Fs; st.momentumForce = Fm; st.ploughForce = drag;
      st.edgeDepth = ski.e[i]; st.softDepth = ski.z[i]; st.penetration = ski.z[i] + ski.e[i];
      st.numericalPenetration = ski.u[i]; st.grooveDepth = ski.eShear[i];
      st.grip = fl >= 0 ? gripR : gripL; st.mu = mu;
      st.slipAngle = Math.abs(vt) + Math.abs(vl) > 1e-3 ? Math.atan2(Math.abs(vl), Math.abs(vt)) : 0;
      st.state = skid ? SKID : CARVE;

      const nf = Ff + Fs + Math.max(0, Fm);
      load += nf; moment += nf * g.x[i];
      const half = g.yEdge[i];
      sink += ski.z[i] + Math.max(0, ski.e[i] - half * Math.sin(Math.abs(ski.th[i])));
    }
    out.force[0] = Fx; out.force[1] = Fy; out.force[2] = Fz;
    out.torque[0] = Tx; out.torque[1] = Ty; out.torque[2] = Tz;
    out.load = load;
    out.centreOfPressure = load > 0 ? moment / load : 0;
    out.sinkDepth = sink / N;
    out.contacts = contacts;
    out.attached = rec.attached !== false;
    return out;
  }

  // Physical penetration that carries force F under a firm law (2.2 step 2).
  function physicalDepth(law, F, uNumerical) {
    if (law.inverse) return law.inverse(c, F);
    let lo = 0, hi = Math.max(uNumerical, 1e-6);
    for (let it = 0; it < 40 && law(c, hi) < F; it++) hi *= 2;
    for (let it = 0; it < 30; it++) { const mid = 0.5 * (lo + hi); if (law(c, mid) < F) lo = mid; else hi = mid; }
    return 0.5 * (lo + hi);
  }

  // ------------------------------------------------------------ public API
  const results = skis.map((s) => s.out);

  /** One substep. records[i] matches skis[i]; returns one result per ski (reused objects). */
  function step(records) {
    for (let i = 0; i < skis.length; i++) stepSki(skis[i], records[i]);
    return results;
  }

  /**
   * Force on a non-ski body part in the soft layer (RESEARCH 8.2, 2.7, 2.8):
   * bearing on footprintArea, plough drag on frontalArea (pass the area that
   * is in the snow). Zero on a piste: the engine's own contact handles firm
   * snow. Optional mass and dt size the damping and the hard stop where the
   * layer is fully compacted.
   */
  function bodyInSnow({ position, velocity, frontalArea = 0, footprintArea = 0, mass = 10, dt = num.dtRef }, target) {
    const outF = target || [0, 0, 0];
    outF[0] = outF[1] = outF[2] = 0;
    const [x, y, z] = position;
    const snow = snowTypeAt(x, z);
    const depth = snow.depth > 0 ? snow.depth : 0;
    if (!(depth > 0) || !(snow.k > 0)) return outF;
    const s = terrain.normalAt(x, z);
    const zRaw = depth - (y - terrain.heightAt(x, z)) * s[1];
    if (zRaw <= 0) return outF;
    const zMax = snow.rhoF > snow.rho0 ? depth * (1 - snow.rho0 / snow.rhoF) : depth;
    const zIn = Math.min(zRaw, zMax);
    const [vx, vy, vz] = velocity;
    const vs = vx * s[0] + vy * s[1] + vz * s[2];
    const p = snow.k * 1000 * Math.pow(zIn, snow.n);
    const pm = vs < 0 && snow.rhoF > snow.rho0 ? (snow.rho0 * vs * vs) / (1 - snow.rho0 / snow.rhoF) : 0;
    const stiffness = (snow.n * p * footprintArea) / zIn;
    let bearing = Math.max(0, (p + pm) * footprintArea - 2 * Math.sqrt(stiffness * mass) * vs);
    if (zRaw > zMax) { // compacted to rhoF: a firm floor
      const kLock = (0.25 * mass) / (dt * dt);
      bearing += Math.max(0, kLock * (zRaw - zMax) - Math.sqrt(kLock * mass) * vs);
    }
    const speed = Math.hypot(vx, vy, vz);
    const drag = 0.5 * (snow.cD ?? 2) * snow.rho0 * speed * frontalArea;
    outF[0] = bearing * s[0] - drag * vx;
    outF[1] = bearing * s[1] - drag * vy;
    outF[2] = bearing * s[2] - drag * vz;
    return outF;
  }

  function saveState() {
    return { skis: skis.map((s) => ({
      uL: Array.from(s.uL), uT: Array.from(s.uT), skid: Array.from(s.skid),
      groove: Array.from(s.groove), deflection: Array.from(s.deflection),
    })) };
  }
  function restoreState(state) {
    state.skis.forEach((saved, i) => {
      const s = skis[i];
      s.uL.set(saved.uL); s.uT.set(saved.uT); s.skid.set(saved.skid);
      s.groove.set(saved.groove); s.deflection.set(saved.deflection);
    });
  }
  function reset() {
    for (const s of skis) { s.uL.fill(0); s.uT.fill(0); s.skid.fill(0); s.groove.fill(0); s.deflection.fill(0); }
  }

  return {
    step, bodyInSnow, saveState, restoreState, reset,
    skis: skis.map((s) => s.g), laws: baseLaws, numerics: num, terrain, snowTypeAt,
  };
}
