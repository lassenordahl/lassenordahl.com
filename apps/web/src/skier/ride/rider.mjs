// The rider: where the skier is, how fast, which way the skis point, and
// whether they are still standing. An authored model, not a simulation:
// every behaviour reads its numbers from feel.mjs and the ski from skis.mjs.
//
// It owns the trajectory while the skier is riding. The ragdoll
// (../physics/body/) takes over only once this says `crashed`.
//
// Plain JS, no three, no DOM: it runs headless (scripts/ski-ride.test.mjs).
//
// Frame: metres, +y up; the mountain's x and z. `yaw` is the skis' heading
// about +y, 0 along +z, growing toward the skier's LEFT. `steer` is +1 for a
// RIGHT turn (so it turns yaw down).
//
// Terrain interface:
//   height(x, z)  -> y of the snow surface
//   normal(x, z)  -> unit [x, y, z]
//   snow(x, z)    -> { depth: loose metres, firm: 0..1 groomed, ice: 0|1, rough: 0..1 old ruts }
//   collide(p, r) -> null | { kind, nx, nz, depth, soft?, keep? }   (optional: solid things;
//                    soft ones are skied through and keep that share of speed)
import { feelDefaults } from "./feel.mjs";
import { SKIS, DEFAULT_SKI } from "./skis.mjs";

export const RIDE_DT = 1 / 120;
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const toward = (cur, target, dt, tau) => cur + (target - cur) * (1 - Math.exp(-dt / Math.max(1e-4, tau)));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Skis bridge small bumps: the surface they follow is the mean under their length.
const FOOT = [-0.7, -0.35, 0, 0.35, 0.7];
const FOOT_W = [0.12, 0.22, 0.32, 0.22, 0.12];

export function createRider({ terrain, feel = feelDefaults(), ski = SKIS[DEFAULT_SKI] } = {}) {
  let F = feel;
  let K = ski;
  let acc = 0;
  let events = [];

  const s = {
    t: 0,
    p: [0, 0, 0], // between the feet, on the snow surface (not sunk)
    v: [0, 0, 0],
    yaw: 0,
    yawRate: 0,
    grounded: true,
    crashed: false,
    crashReason: null,
    // inputs, smoothed
    steer: 0, slide: 0, tuck: 0, turnSign: 1,
    // ground
    edge: 0, // -1..1, + is a right turn
    skid: 0, // 0..1 skis sliding sideways
    beta: 0, // direction of travel left of the skis (rad)
    speed: 0,
    load: 1, // g-load through the legs
    sink: 0, // metres the skis sit under the surface
    sinkV: 0, sinkSide: 0, // how fast they are going down, and the edge they last sank on
    pushing: 0, // 0..1 skating
    hiking: 0, // 0..1 stepping up the hill
    skatePhase: 0,
    wobble: 0, // 0..1 chatter; 1 falls
    stumble: 0, // seconds of reduced control left
    lockT: 0, // seconds of no steering left, after a landing saved from the back seat
    nEase: null, // the tilt of the slope across the direction of travel, eased over ridges
    backseat: 0, // -1 over the tips .. +1 back seat, from the last landing
    crouchTime: 0,
    rockT: 0, poleT: 0, poling: 0, spinMomentum: 0, spinGoal: 0,
    landT: 9, // seconds since the last landing
    revertT: 0,
    spinOutT: 0,
    stallT: 0,
    // air
    airTime: 0,
    pitch: 0, // nose above the horizon (rad)
    spinRate: 0,
    pitchRate: 0,
    spinTotal: 0,
    flipTotal: 0,
    // surface under the skier, for whoever draws it
    n: [0, 1, 0],
    snow: { depth: 0, firm: 1, ice: 0, rough: 0 },
  };

  function footprint(x, z, yaw) {
    const sx = Math.sin(yaw), cz = Math.cos(yaw);
    let h = 0;
    for (let i = 0; i < FOOT.length; i++) h += FOOT_W[i] * terrain.height(x + sx * FOOT[i], z + cz * FOOT[i]);
    return h;
  }

  function slopeFrame(n, yaw) {
    const h0 = [Math.sin(yaw), 0, Math.cos(yaw)];
    const d = dot(h0, n);
    const f = unit([h0[0] - n[0] * d, h0[1] - n[1] * d, h0[2] - n[2] * d]);
    return { f, l: cross(n, f) };
  }

  // Only the tilt across the direction of travel is eased (s.nEase holds it); the pitch along it is felt
  // at once, so a kicker still kicks and a roll-over still drops away. h = 0 reads without advancing.
  function easedNormal(raw, h) {
    const tau = F.ridgeEase ?? 0;
    const vh = Math.hypot(s.v[0], s.v[2]);
    const tx = vh > 1 ? s.v[0] / vh : Math.sin(s.yaw), tz = vh > 1 ? s.v[2] / vh : Math.cos(s.yaw);
    const along = raw[0] * tx + raw[2] * tz, across = raw[0] * tz - raw[2] * tx;
    if (!(tau > 0) || s.nEase == null) { s.nEase = across; return raw; }
    const eased = h > 0 ? (s.nEase = lerp(s.nEase, across, 1 - Math.exp(-h / tau))) : s.nEase;
    return unit([tx * along + tz * eased, raw[1], tz * along - tx * eased]);
  }

  let brushed = false;
  function crash(reason, extra = {}) {
    if (s.crashed) return;
    s.crashed = true;
    s.crashReason = reason;
    const speed = len(s.v);
    events.push({
      type: "crash", reason, speed,
      yardsale: speed > F.yardsale || reason === "rock" || ((reason === "tree" || reason === "wall") && speed > F.yardsale * 0.6),
      ...extra,
    });
  }

  function solids() {
    if (!terrain.collide) return false;
    const hit = terrain.collide(s.p, 0.22);
    if (!hit) { brushed = false; return false; }
    const into = -(s.v[0] * hit.nx + s.v[2] * hit.nz);
    if (hit.soft) {
      // Something small enough to ski through: it costs speed and balance, once.
      if (!brushed && (into > 1 || (hit.depth === 0 && s.speed > 2))) {
        const keep = hit.keep ?? 1; // a sapling, a buried top, a stick: skied through
        s.v = [s.v[0] * keep, s.v[1] * keep, s.v[2] * keep];
        if (s.grounded && keep < 0.9) s.stumble = Math.max(s.stumble, F.stumbleTime * 0.6);
        events.push({ type: "brush", kind: hit.kind });
      }
      brushed = true;
      return false;
    }
    if (into > F.treeCrash) {
      crash(hit.kind || "tree", { nx: hit.nx, nz: hit.nz });
      return true;
    }
    s.p[0] += hit.nx * hit.depth;
    s.p[2] += hit.nz * hit.depth;
    if (into > 0) {
      s.v[0] += hit.nx * into;
      s.v[2] += hit.nz * into;
    }
    return false;
  }

  function beginAir(f) {
    s.grounded = false;
    s.airTime = 0;
    s.spinRate = s.yawRate * F.spinCarry;
    s.armSpin = s.armFlip = false;
    s.tricked = false;
    s.spinMomentum = 0;
    s.floaty = s.v[1] > 0.8;
    s.pitch = Math.asin(clamp(f[1], -1, 1));
    s.pitchRate = 0;
    s.spinTotal = 0;
    s.flipTotal = 0;
    s.edge *= 0.5;
    s.skid = 0;
    events.push({ type: "takeoff", speed: len(s.v) });
  }

  function ground(input, h) {
    const [x, , z] = s.p;
    // Over a ridge or a side-hill crest the slope changes in a step. The skis roll onto the new
    // pitch over a moment (ridgeEase), so a turn across one is one arc and not two with a jolt between.
    const n = easedNormal(terrain.normal(x, z), h);
    const { f, l } = slopeFrame(n, s.yaw);
    const snow = terrain.snow(x, z);
    s.n = n;
    s.snow = snow;
    // Bare rock grabs the bases: at any real speed that is the end of the run.
    if (snow.rock > 0.5) {
      s.rockT += h;
      // A scrape across the edge of an outcrop is survived; staying on it is not.
      if (s.rockT > 0.16 && len(s.v) > F.rockCrash) return crash("rock");
    } else s.rockT = 0;

    // Travel stays in the snow plane.
    let vn = dot(s.v, n);
    let vt = [s.v[0] - n[0] * vn, s.v[1] - n[1] * vn, s.v[2] - n[2] * vn];
    const vf = dot(vt, f);
    const vl = dot(vt, l);
    const speed = len(vt);
    const beta = speed > 0.3 ? Math.atan2(vl, vf) : 0;
    s.speed = speed;
    s.beta = beta;
    // Thrown into the back seat by a landing: no steering at all until the skier is back over the skis.
    const control = s.lockT > 0 ? 0 : s.stumble > 0 ? 0.5 : 1;

    // --- jump: a flick. Both legs push straight up off the snow; one leg pushes less and, being
    // off-centre, twists the body round: the spin it starts is kept until the landing (see air).
    if (input.jump && s.stumble <= 0) {
      const j = input.jump, side = j.side || 0, power = clamp(j.power ?? 1, 0.3, 1);
      const pop = F.popSpeed * K.ride.pop * power * (side ? F.oneLegPop : 1);
      s.v = [vt[0] + n[0] * pop, vt[1] + n[1] * pop, vt[2] + n[2] * pop];
      events.push({ type: "pop", power, side });
      s.crouchTime = 0;
      beginAir(f);
      s.armSpin = s.armFlip = s.floaty = true;
      if (side) {
        // How much air is there to turn in? Follow the flight ahead until it meets the snow.
        let T = 0;
        for (let t = 0.05; t < 4; t += 0.05) {
          T = t;
          if (s.p[1] + s.v[1] * t - 0.5 * F.airGravity * t * t < terrain.height(s.p[0] + s.v[0] * t, s.p[2] + s.v[2] * t)) break;
        }
        // The skier winds up for the turn the air allows: a full turn if there is room (a half
        // on skis that land switch), wound a little harder when it is tight. With no room for
        // either it is a shifty: the skis are thrown out and come back.
        const rate = F.flickSpin * K.ride.spin * (0.6 + 0.4 * power), reach = rate * 1.3 * T;
        const goal = reach > TAU * 0.9 ? TAU : K.ride.switchOk && reach > Math.PI * 0.9 ? Math.PI : 0;
        if (goal) {
          s.spinMomentum = -side * clamp(goal / (0.8 * T) / 1.3, rate * 0.5, rate * 1.5);
          s.spinRate = s.spinMomentum;
          s.spinGoal = goal;
          s.tricked = true;
        } else s.spinRate = -side * Math.min(rate, 2.6);
      }
      return;
    }

    // --- pop: crouch, then let go ---
    if (input.crouch) s.crouchTime += h;
    else if (s.crouchTime > 0) {
      const held = s.crouchTime;
      s.crouchTime = 0;
      if (held > 0.05) {
        const power = 0.4 + 0.6 * Math.min(1, held / F.popCharge);
        const pop = F.popSpeed * K.ride.pop * power;
        s.v = [vt[0] + n[0] * pop, vt[1] + n[1] * pop, vt[2] + n[2] * pop];
        events.push({ type: "pop", power });
        beginAir(f);
        s.armSpin = s.armFlip = s.floaty = true; // a jump you meant: what you are holding counts
        return;
      }
    }

    // --- edge ---
    const edgeTarget = s.steer * (1 - s.slide) * control;
    const rolling = Math.abs(edgeTarget) > Math.abs(s.edge) && edgeTarget * s.edge >= 0;
    // Asked for the other edge while still on this one: on firm snow the skis are thrown across under
    // the body in one move (the faster the tighter the last arc was), not eased flat and then rolled over.
    const crossing = edgeTarget * s.edge < 0 ? snow.firm * Math.min(1, Math.abs(edgeTarget)) : 0;
    s.edge = toward(s.edge, edgeTarget, h, lerp(rolling ? F.edgeIn / K.ride.edgeQuick : F.edgeOut, F.edgeCross / K.ride.edgeQuick, crossing));
    const engage = smooth(0.04, 0.3, Math.abs(s.edge));
    // On rails: a ski laid on its edge on packed snow, not being slid. Its sidecut alone decides the arc,
    // it does not drift off its line, and it answers at once.
    const rail = F.rails * snow.firm * engage * (1 - s.slide) * (s.stumble > 0 ? 0 : 1);
    // A race ski is laid further over than a wide one can be, so its arc tightens further below its sidecut.
    const edgeDeg = Math.min(80, F.edgeMaxDeg * (K.ride.edgeMax ?? 1));
    const radius = Math.max(2.5, K.radius * F.radiusScale * Math.cos(Math.abs(s.edge) * edgeDeg * DEG));
    // Hiking: held on purpose when nearly stopped. Lasts while it is held and the skier stays slow.
    const hiking = !!input.hike && s.stumble <= 0 && s.slide < 0.3 && speed < (s.hiking > 0.5 ? F.hikeSpeed + 2.5 : 2.2);
    // Letting go ends the climb: no skating on up the hill until the skis have come back round.
    if (!hiking && s.wasHiking) s.rest = true;
    if (f[1] <= 0) s.rest = false;
    s.wasHiking = hiking;
    s.hiking = toward(s.hiking, hiking ? 1 : 0, h, 0.12);

    // --- which way the skis turn ---
    const softness = clamp(s.sink / 0.35, 0, 1);
    // Sideways hold of the snow under an edged ski (m/s²).
    const gripSnow = snow.ice ? 0.45 : lerp(0.82, 1, snow.firm);
    const capCarve = lerp(F.gripFlat, F.gripCarve * K.ride.grip * gripSnow * lerp(1, K.ride.groomGrip ?? 1, snow.firm), engage);
    const wCarve = -Math.sign(s.edge) * engage * Math.max(0, vf) / radius;
    // On rails the arc is never tighter than the edge can hold at this speed: held hard at speed the
    // skis draw the tightest clean arc there is, rather than being wound past it and breaking away.

    const wPivot = -s.steer * control * F.pivotRate * K.ride.pivot * (1 - 0.45 * softness * (1 - 0.6 * K.ride.float))
      / (1 + (speed / F.pivotFade) ** 2) * (1 - 0.7 * rail * smooth(3, 8, speed))
      // Slow skis are not twisted round to point up the hill: only a carve with speed behind it climbs.
      * (hiking ? 1 : 1 - smooth(0.02, 0.22, f[1]) * (1 - smooth(4, 8, speed)) * (s.steer * wrap(Math.atan2(n[0], n[2]) - s.yaw) < 0 ? 0 : 1));
    const idle = (1 - Math.abs(s.steer)) * (1 - s.slide);
    let wAlign = speed > 0.5 ? beta * F.alignRate * idle * smooth(0.5, 3, speed) : 0;
    // Just landed close to straight: pulled into line.
    if (s.landT < 0.35 && Math.abs(beta) < F.assistDeg * DEG * 1.6) wAlign += beta * F.assistRate * (1 - s.slide);
    let wFall = 0;
    const slope = Math.hypot(n[0], n[2]);
    // Nearly stopped and not pointed uphill: let the skis swing down the fall line.
    if (hiking) {
      // Step round to face straight up the hill; holding a side aims somewhere else for as long as it is held.
      const off = wrap(Math.atan2(-n[0], -n[2]) - s.yaw);
      if (slope > 0.03 && Math.abs(s.steer) < 0.1) wFall = Math.sign(off) * Math.min(2.4, Math.abs(off) * 3);
    } else if (speed < 1.2 && slope > 0.03 && ((idle > 0.5 && f[1] <= 0.03) || s.stallT > 0.7 || s.rest)) {
      wFall = wrap(Math.atan2(n[0], n[2]) - s.yaw) * F.fallLineSeek * (1 - speed / 1.2) * Math.min(1, slope * 4);
    }
    const side = Math.abs(s.steer) > 0.1 ? Math.sign(s.steer) : s.turnSign;
    const betaTarget = side * s.slide * F.slideAngleDeg * DEG;
    const wSlide = speed > 0.8
      ? clamp((beta - betaTarget) * F.slideRate, -F.slideRate, F.slideRate) * K.ride.pivot
      : wPivot;
    let wTurn = wCarve + wPivot;
    // On rails the arc is never tighter than the edge can hold at this speed: held hard at speed the
    // skis draw the tightest clean arc there is, rather than being wound past it and breaking away.
    if (rail > 0 && speed > 3) {
      const most = 0.7 * capCarve * (1 + 0.3 * rail) * clamp(s.load, 0.25, 1.6) / speed;
      if (Math.abs(wTurn) > most) wTurn = lerp(wTurn, Math.sign(wTurn) * most, rail);
    }
    let wTarget = lerp(wTurn + wAlign + wFall, wSlide, smooth(0, 1, s.slide));
    if (s.wobble > 0.25) wTarget += Math.sin(s.t * 23) * Math.sin(s.t * 7.3) * (s.wobble - 0.25) * 2.4;
    s.yawRate = toward(s.yawRate, wTarget, h, F.swing * K.ride.swing * lerp(1, 0.5, rail));
    s.yaw = wrap(s.yaw + s.yawRate * h);

    // --- forces, as accelerations in the snow plane ---
    const g = F.gravity;
    const gt = [g * n[1] * n[0], -g + g * n[1] * n[1], g * n[1] * n[2]];
    // Going up, the hill takes back less than it gave: momentum carries over rollers.
    {
      const dir = speed > 0.5 ? [vt[0] / speed, vt[1] / speed, vt[2] / speed] : f;
      const up = gt[0] * dir[0] + gt[1] * dir[1] + gt[2] * dir[2];
      if (up < 0) for (let i = 0; i < 3; i++) gt[i] -= dir[i] * up * (1 - F.climbEase);
    }
    const a = [gt[0], gt[1], gt[2]];
    const load = clamp(s.load, 0.25, 1.6);

    // Sideways: an edged ski pulls travel into line; past its hold it drifts.
    const capSlide = F.slideBrake * (snow.ice ? 0.4 : 1 + 0.9 * softness);
    const cap = Math.max(lerp(capCarve, capSlide, s.slide) * (1 + 0.3 * rail) * load * (s.stumble > 0 ? 0.6 : 1), hiking ? 20 : 0); // steps hold the hill
    const want = -vl / F.gripTau;
    // A railed ski pulls back onto its line sooner; whether it has let go is judged as it always was.
    const aL = clamp(-vl / (F.gripTau * lerp(1, 0.4, rail)), -cap, cap);
    const over = clamp((Math.abs(want) - cap) / (cap + 1e-6), 0, 1);
    s.skid = toward(s.skid, over > 0 ? clamp(Math.abs(vl) / 4, 0, 1) : 0, h, 0.08);
    // A holding edge only bends the path (no speed lost); a sliding one rubs
    // across the skis and brakes. So the force swings from square to travel
    // toward square to the skis as the hold gives out.
    const rub = Math.max(s.slide, over);
    let d = l;
    if (speed > 0.5 && rub < 1) {
      const lv = cross(n, [vt[0] / speed, vt[1] / speed, vt[2] / speed]);
      d = unit([lerp(lv[0], l[0], rub), lerp(lv[1], l[1], rub), lerp(lv[2], l[2], rub)]);
    }
    a[0] += d[0] * aL; a[1] += d[1] * aL; a[2] += d[2] * aL;

    // A clean carve drives the skis forward out of the turn, as a pumped arc does.
    if (F.carveDrive > 0 && speed > 2) {
      const drive = F.carveDrive * lerp(1, K.ride.groomDrive ?? 1, snow.firm) * Math.abs(s.edge) * engage * (1 - rub) * clamp(load, 0, 1.6);
      a[0] += f[0] * drive; a[1] += f[1] * drive; a[2] += f[2] * drive;
    }

    // Along: air, and ploughing through soft snow.
    const drag = lerp(F.dragUpright, F.dragTuck, s.tuck) * speed + F.powderDrag * s.sink;
    a[0] -= vt[0] * drag; a[1] -= vt[1] * drag; a[2] -= vt[2] * drag;

    // Skating when gravity is not doing the work.
    const gf = dot(gt, f);
    // Pointed up something too steep to skate: give up and let the skis swing round.
    s.stallT = hiking ? 0 : f[1] > 0.03 && vf < 0.3 ? s.stallT + h : f[1] > 0.03 ? Math.max(0, s.stallT - h) : 0;
    if (hiking) {
      // Herringbone steps: a steady walk the way the skis point, whatever the pitch. Deep snow is slower going.
      s.skatePhase += h * TAU / 0.7;
      const pace = F.hikeSpeed * (1 - 0.45 * softness) * (0.75 + 0.25 * Math.abs(Math.sin(s.skatePhase)));
      const step = clamp((pace - vf) / 0.25, -14, 14) - gf;
      a[0] += f[0] * step; a[1] += f[1] * step; a[2] += f[2] * step;
    }
    const pushing = !hiking && !s.rest && !input.crouch && s.slide < 0.2 && s.stumble <= 0 && vf < F.skateSpeed && gf < 0.6 && s.stallT < 0.7;
    if (pushing) {
      s.skatePhase += h * TAU / 0.8;
      const push = F.skatePush * (1 - Math.max(0, vf) / F.skateSpeed) * (0.55 + 0.45 * Math.abs(Math.sin(s.skatePhase)));
      a[0] += f[0] * push; a[1] += f[1] * push; a[2] += f[2] * push;
    }
    s.pushing = toward(s.pushing, pushing || hiking ? 1 : 0, h, 0.15);
    // A double-pole push: both poles planted and driven back, a shove forward that fades with speed.
    if (input.pole && s.poleT <= 0 && s.slide < 0.3 && s.stumble <= 0) { s.poleT = 0.6; events.push({ type: "pole" }); }
    if (s.poleT > 0) {
      if (s.poleT > 0.32) {
        const shove = (F.polePush / 0.28) * Math.max(0, 1 - Math.max(0, vf) / F.poleSpeed);
        a[0] += f[0] * shove; a[1] += f[1] * shove; a[2] += f[2] * shove;
      }
      s.poleT -= h;
    }
    s.poling = toward(s.poling, s.poleT > 0.2 ? 1 : 0, h, 0.08);

    vt = [vt[0] + a[0] * h, vt[1] + a[1] * h, vt[2] + a[2] * h];

    // Glide friction, which can hold a standing skier still.
    const mu = F.glideMu * (snow.ice ? 0.6 : lerp(1.6, 1, snow.firm)) * g * n[1];
    let sp = len(vt);
    if (sp <= mu * h) {
      if (!pushing && !hiking && len(gt) < mu + (s.slide > 0.5 ? capSlide : 0.2)) vt = [0, 0, 0];
    } else {
      const k = 1 - (mu * h) / sp;
      vt = [vt[0] * k, vt[1] * k, vt[2] * k];
    }
    sp = len(vt);

    // --- losing it ---
    const vStable = F.stableSpeed * K.ride.stability * lerp(1, 0.72 + 0.28 * K.ride.float, softness);
    const fast = sp / vStable - 1;
    if (fast > 0) s.wobble += fast * F.wobbleGain * (1 + 1.5 * s.skid + 2 * (snow.rough || 0) * F.rutPull) * h;
    else s.wobble -= F.wobbleRecover * (1 - fast) * h;
    // Old ruts and piles knock the skis about as they cross them.
    const rut = (snow.rough || 0) * F.rutPull;
    if (rut > 0 && sp > 2) s.yawRate += Math.sin(s.p[0] * 7.3 + s.p[2] * 5.1) * rut * 0.5 * sp * h;
    s.wobble = clamp(s.wobble, 0, 1);
    if (s.wobble >= 1) return crash("speed");
    if (s.revertT <= 0 && sp > 6 && Math.abs(beta) > F.spinOutDeg * DEG && s.slide < 0.5) {
      s.spinOutT += h;
      if (s.spinOutT > 0.18) return crash("spun");
    } else s.spinOutT = 0;

    // --- follow the snow, or leave it ---
    // The skis leave only when the ground falls away faster than they can be pressed after it,
    // and stays away: legs soak up a ripple or a small roll, so only a real drop or a lip is air.
    const gap = (look) => s.p[1] + vt[1] * look - 0.5 * g * F.stick * look * look - footprint(x + vt[0] * look, z + vt[2] * look, s.yaw);
    if (sp > 1.5 && gap(0.05) > 0.012 && gap(0.2) > F.absorb && gap(0.12) > F.absorb * 0.5) {
      s.v = vt;
      beginAir(f);
      return;
    }
    const nx = x + vt[0] * h, nz = z + vt[2] * h;
    // The same eased slope a step on, so crossing a crest does not kick the legs.
    const n2 = easedNormal(terrain.normal(nx, nz), 0);
    const into = -dot(vt, n2);
    let v2 = [vt[0] + n2[0] * into, vt[1] + n2[1] * into, vt[2] + n2[2] * into];
    const sp2 = len(v2);
    if (sp2 > 1e-6) {
      const keep = (sp2 + (sp - sp2) * F.momentumKeep) / sp2;
      v2 = [v2[0] * keep, v2[1] * keep, v2[2] * keep];
    }
    s.load = clamp(toward(s.load, 1 + into / h / g, h, 0.09), 0, 3);
    s.p = [nx, footprint(nx, nz, s.yaw), nz];
    s.v = v2;

    // --- sink ---
    const floatK = clamp(K.ride.float * (0.3 + 0.7 * smooth(0, F.planeSpeed, sp)) * F.floatMax, 0, 0.95);
    const sinkTo = snow.depth * (1 - floatK) * clamp(s.load, 0.6, 1.5);
    // Deep snow is a spring: pressed into in a turn, it pushes back, and the skis come up through
    // the surface as the turn is let go before settling into the next one.
    const springy = F.powderBounce * smooth(0.12, 0.32, snow.depth);
    if (springy > 0.01) {
      const edgeSign = Math.abs(s.edge) > 0.12 ? Math.sign(s.edge) : 0;
      // The change of edge is the rebound.
      if (edgeSign && s.sinkSide && edgeSign !== s.sinkSide) s.sinkV -= 1.5 * springy * smooth(3, 10, sp) * Math.min(1, s.sink / 0.12);
      if (edgeSign) s.sinkSide = edgeSign;
      const k = lerp(70, 95, springy), c = lerp(17, 4.2, springy);
      s.sinkV += ((sinkTo - s.sink) * k - s.sinkV * c) * h;
      s.sink += s.sinkV * h;
    } else {
      s.sinkV = 0;
      s.sink = toward(s.sink, sinkTo, h, 0.12);
    }
    if (s.sink > snow.depth) { s.sink = snow.depth; s.sinkV = Math.min(0, s.sinkV); }
    if (s.sink < 0) { s.sink = 0; s.sinkV = Math.max(0, s.sinkV); }

    solids();
  }

  function air(input, h) {
    s.airTime += h;
    // A pop let go a moment late, just past the lip, still counts.
    if (s.crouchTime > 0 && s.airTime < 0.18) {
      if (input.crouch) s.crouchTime += h;
      else {
        const power = 0.4 + 0.6 * Math.min(1, s.crouchTime / F.popCharge);
        if (s.crouchTime > 0.05) {
          s.v[1] += F.popSpeed * K.ride.pop * power;
          events.push({ type: "pop", power, late: true });
          s.armSpin = s.armFlip = s.floaty = true;
        }
        s.crouchTime = 0;
      }
    } else s.crouchTime = 0;
    // Tricks are on purpose: a turn or a tuck held through an unplanned bit of air does nothing.
    // Letting go and pressing again in the air, or popping off the lip, is what spins and flips.
    // Only in air worth the name: a launch, or a fall that has gone on a while.
    const real = s.floaty || s.airTime > 0.6;
    if (real && Math.abs(input.steer || 0) < 0.1) s.armSpin = true;
    if (real && Math.abs(input.flip || 0) < 0.1) s.armFlip = true;
    const steering = s.armSpin && Math.abs(input.steer || 0) > 0.1;
    const flipping = s.armFlip && Math.abs(input.flip || 0) > 0.1;
    if (steering || flipping) s.tricked = true;
    const quick = 1 + 0.35 * s.tuck;
    const vh = Math.hypot(s.v[0], s.v[2]);

    if (steering) { s.spinRate = toward(s.spinRate, -s.steer * F.spinRate * K.ride.spin * quick, h, F.spinTau); s.spinMomentum = 0; }
    else if (s.spinMomentum) {
      // A spin thrown at take-off keeps turning (tucking in speeds it up) until the skis come
      // round close to the line of flight after at least most of a turn; then it is stopped there.
      let e = wrap(Math.atan2(s.v[0], s.v[2]) - s.yaw);
      if (K.ride.switchOk && Math.abs(e) > Math.PI / 2) e = wrap(e + Math.PI);
      const need = (s.spinGoal || TAU) - 40 * DEG;
      if (Math.abs(s.spinTotal) > need && Math.abs(e) < F.assistDeg * DEG) s.spinMomentum = 0;
      else s.spinRate = toward(s.spinRate, s.spinMomentum * quick, h, 0.1);
    } else {
      let e = wrap(Math.atan2(s.v[0], s.v[2]) - s.yaw);
      if (K.ride.switchOk && Math.abs(e) > Math.PI / 2) e = wrap(e + Math.PI);
      // Close to straight: pulled into line. Otherwise the spin keeps going.
      // With no trick thrown the skis simply follow the flight.
      if (vh > 1 && Math.abs(e) < (s.tricked ? F.assistDeg : 80) * DEG) s.spinRate = toward(s.spinRate, e * F.assistRate, h, 0.08);
      else s.spinRate = toward(s.spinRate, 0, h, F.spinStop);
    }

    const n = terrain.normal(s.p[0], s.p[2]);
    const slopePitch = Math.asin(clamp(slopeFrame(n, s.yaw).f[1], -1, 1));
    if (flipping) s.pitchRate = toward(s.pitchRate, input.flip * F.flipRate * quick, h, F.spinTau);
    else {
      const e = wrap(slopePitch - s.pitch);
      if (Math.abs(e) < 50 * DEG) s.pitchRate = toward(s.pitchRate, e * F.assistRate * 0.8, h, 0.1);
      else s.pitchRate = toward(s.pitchRate, 0, h, F.spinStop);
    }
    s.yaw = wrap(s.yaw + s.spinRate * h);
    s.pitch = wrap(s.pitch + s.pitchRate * h);
    s.spinTotal += s.spinRate * h;
    s.flipTotal += s.pitchRate * h;

    // A jump you launched (popped, or thrown upward by a lip) floats; rolling off a drop just falls.
    s.v[1] -= (s.floaty ? F.airGravity : F.dropGravity) * h;
    const k = 1 - F.airDrag * h;
    s.v[0] *= k; s.v[2] *= k;
    s.p = [s.p[0] + s.v[0] * h, s.p[1] + s.v[1] * h, s.p[2] + s.v[2] * h];
    s.speed = len(s.v);
    s.sink = toward(s.sink, 0, h, 0.1);
    s.load = toward(s.load, 0, h, 0.08);
    if (solids()) return;

    const hs = footprint(s.p[0], s.p[2], s.yaw);
    if (s.p[1] <= hs) land(hs);
  }

  function land(hs) {
    const [x, , z] = s.p;
    const n = terrain.normal(x, z);
    const snow = terrain.snow(x, z);
    const vn = dot(s.v, n);
    if (vn > 0.4) { s.p[1] = hs; return; } // still rising off the lip
    // The heavy pull that brings a rolled-off drop back to the snow is not how hard it lands.
    const impact = Math.max(0, -vn) * (s.floaty ? 1 : Math.sqrt(F.airGravity / F.dropGravity));
    const vt = [s.v[0] - n[0] * vn, s.v[1] - n[1] * vn, s.v[2] - n[2] * vn];
    const sp = len(vt);
    const total = len(s.v);

    let yawErr = wrap(s.yaw - Math.atan2(vt[0], vt[2]));
    let sw = false;
    if (K.ride.switchOk && Math.abs(yawErr) > Math.PI / 2) { yawErr = wrap(yawErr + Math.PI); sw = true; }
    const slopePitch = Math.asin(clamp(slopeFrame(n, s.yaw).f[1], -1, 1));
    const pitchErr = wrap(s.pitch - slopePitch);
    const cushion = 1 + 0.6 * clamp(snow.depth / 0.4, 0, 1);
    const micro = s.airTime < 0.14;

    let quality = "clean";
    let keep = sp + (total - sp) * F.landKeep;
    // A landing that used to be a crash is now, up to a point, saved: the skier is thrown into the
    // back seat, loses speed and cannot steer for a moment. Soft snow forgives the most. Only well
    // past the old limits (landSave times them, a little more in powder) is it still a fall.
    const soft = clamp(snow.depth / 0.4, 0, 1);
    const save = 1 + (F.landSave ?? 0) * (1 + 0.5 * soft);
    let saved = false;
    if (!micro) {
      const yawBad = sp > 4 ? Math.abs(yawErr) / (F.crashYawDeg * DEG) : 0;
      const pitchBad = Math.abs(pitchErr) / (F.crashPitchDeg * DEG);
      const hitBad = impact / (F.crashImpact * cushion);
      if (yawBad > Math.min(save, 85 / F.crashYawDeg)) quality = "sideways";
      else if (pitchBad > save) quality = pitchErr > 0 ? "backslap" : "faceplant";
      else if (hitBad > save) quality = "slam";
      else if (yawBad > 1 || pitchBad > 1 || hitBad > 1) { quality = "backseat"; saved = true; }
      else if ((sp > 3 && Math.abs(yawErr) > F.sketchyYawDeg * DEG) || Math.abs(pitchErr) > F.sketchyPitchDeg * DEG
        || impact > 0.68 * F.crashImpact * cushion) {
        quality = s.stumble > 0 ? "stumble" : "sketchy";
      }
    }

    s.grounded = true;
    s.p[1] = hs;
    s.landT = 0;
    s.load = clamp(1 + impact / 3, 1, 3);
    s.yawRate = s.spinRate * 0.3;
    s.n = n;
    s.nEase = null;
    const land = {
      type: "land", quality, airTime: s.airTime, switch: sw, impact,
      spinDeg: s.spinTotal / DEG, flips: s.flipTotal / TAU,
    };
    if (!micro) events.push(land);

    if (quality === "clean") {
      s.v = sp > 1e-6 ? [vt[0] * keep / sp, vt[1] * keep / sp, vt[2] * keep / sp] : vt;
    } else if (saved) {
      // Sat back on the tails: a good part of the speed goes into the snow, the skis are dragged
      // round into the direction of travel, and there is no turning until the skier is forward again.
      const worst = Math.max(sp > 4 ? Math.abs(yawErr) / (F.crashYawDeg * DEG) : 0, Math.abs(pitchErr) / (F.crashPitchDeg * DEG), impact / (F.crashImpact * cushion));
      keep = sp * clamp(0.82 - 0.22 * (worst - 1) / Math.max(0.05, save - 1), 0.55, 0.82);
      s.v = sp > 1e-6 ? [vt[0] * keep / sp, vt[1] * keep / sp, vt[2] * keep / sp] : vt;
      if (sp > 1) s.yaw = wrap(s.yaw - yawErr * 0.7);
      s.yawRate = 0;
      s.lockT = F.backseatTime ?? 0.5;
      s.stumble = s.lockT + F.stumbleTime;
      s.wobble = Math.min(0.8, s.wobble + 0.25);
      s.backseat = pitchErr < -F.sketchyPitchDeg * DEG ? -1 : 1;
      s.revertT = 1.2;
    } else if (quality === "sketchy") {
      keep = sp * (1 - 0.35 * Math.abs(Math.sin(yawErr)));
      s.v = sp > 1e-6 ? [vt[0] * keep / sp, vt[1] * keep / sp, vt[2] * keep / sp] : vt;
      s.stumble = F.stumbleTime;
      s.wobble = Math.min(0.85, s.wobble + 0.3);
      s.backseat = clamp(pitchErr / (F.crashPitchDeg * DEG), -1, 1);
    } else {
      s.v = vt.map((c, i) => c + n[i] * vn * 0.2);
      return crash(quality, { landing: land });
    }
    if (sw || Math.abs(yawErr) > 0.5) s.revertT = 1.0;
  }

  function sub(input, h) {
    s.t += h;
    const steerIn = clamp(input.steer || 0, -1, 1);
    s.steer = toward(s.steer, steerIn, h, Math.abs(steerIn) > Math.abs(s.steer) ? 0.05 : 0.08);
    s.slide = toward(s.slide, clamp(input.slide || 0, 0, 1), h, 0.07);
    s.tuck = toward(s.tuck, input.tuck || input.crouch ? 1 : 0, h, 0.12);
    if (Math.abs(steerIn) > 0.1) s.turnSign = Math.sign(steerIn);
    if (s.stumble > 0) s.stumble = Math.max(0, s.stumble - h);
    if (s.revertT > 0) s.revertT -= h;
    if (s.lockT > 0) s.lockT -= h;
    s.landT += h;
    s.backseat = toward(s.backseat, 0, h, 0.35);
    if (s.crashed) return;
    if (s.grounded) ground(input, h);
    else air(input, h);
  }

  /** Advance by dt seconds of input { steer, slide, tuck, crouch, flip, jump: {power, side} once, pole: true once }. */
  function step(input, dt) {
    acc += Math.min(dt, 0.1);
    let n = 0;
    while (acc >= RIDE_DT && n++ < 14) {
      sub(input, RIDE_DT);
      acc -= RIDE_DT;
    }
    if (n >= 14) acc = 0;
  }

  /** Stand the skier at (x, z) heading `yaw` with `speed` along the snow. */
  function reset({ x = 0, z = 0, yaw = 0, speed = 0 } = {}) {
    const n = terrain.normal(x, z);
    const { f } = slopeFrame(n, yaw);
    Object.assign(s, {
      t: 0, p: [x, footprint(x, z, yaw), z], v: [f[0] * speed, f[1] * speed, f[2] * speed],
      yaw, yawRate: 0, grounded: true, crashed: false, crashReason: null,
      steer: 0, slide: 0, tuck: 0, edge: 0, skid: 0, beta: 0, speed, load: 1, sink: 0,
      pushing: 0, hiking: 0, wobble: 0, stumble: 0, lockT: 0, nEase: null, backseat: 0, crouchTime: 0, rockT: 0, poleT: 0, poling: 0, spinMomentum: 0, rest: false, wasHiking: false, landT: 9, revertT: 0, spinOutT: 0, stallT: 0,
      airTime: 0, pitch: 0, spinRate: 0, pitchRate: 0, spinTotal: 0, flipTotal: 0, n,
    });
    acc = 0;
    events = [];
  }

  return {
    state: s,
    step,
    reset,
    /** A small jump on the spot: off the snow at `up` m/s, to land back on the skis. */
    hop(up) {
      const { f } = slopeFrame(s.n, s.yaw);
      s.v = [s.v[0], s.v[1] + up, s.v[2]];
      beginAir(f);
      s.floaty = false;
    },
    crash,
    /** Something light met on the way (a gate pole): keep this share of the speed, and shake a little. */
    knock(keep = 1, wobble = 0) {
      s.v = [s.v[0] * keep, s.v[1] * keep, s.v[2] * keep];
      if (wobble) s.wobble = Math.min(0.85, s.wobble + wobble);
    },
    setFeel(next) { F = next; },
    setSki(next) { K = next; },
    get ski() { return K; },
    get feel() { return F; },
    takeEvents() { const out = events; events = []; return out; },
  };
}
