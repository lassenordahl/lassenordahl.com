// Body <-> skis active ragdoll in Jolt Physics (RESEARCH.md sections 3, 4, 5, 6, 8).
// Talks to the snow side strictly through section 8's interface (stub snow by
// default; pass `snow` from ../snow/index.mjs for real snow).

import { createWorld, loadJolt } from "./jolt.mjs";
import {
  QID, DEG, RAD, clamp, lerp, add, sub, len, dot, qmul, qconj, qaxis, qrot, qbetween, twistAbout,
} from "./math.mjs";
import {
  SEGMENTS, SEGMENT_MAP, LUMBAR_Y, TORSO_LEN, SKI_SPEC, BOOT, GAINS, LIMITS,
  bindingThresholds, clothingFriction,
} from "./spec.mjs";
import { poseToTargets, protectiveTargets, bodiesToRigJoints } from "./pose-map.mjs";
import { applyAero, DEFAULT_AIR_DENSITY, SEGMENT_DRAG_AREA } from "./aero.mjs";
import { createStubSnow } from "./stub-snow.mjs";
import { LENGTHS } from "../../pose/skeleton.mjs";

export { loadJolt } from "./jolt.mjs";
export { createStubSnow } from "./stub-snow.mjs";
export { poseToTargets, protectiveTargets, bodiesToRigJoints } from "./pose-map.mjs";
export { SEGMENTS, SKI_SPEC, BOOT, GAINS, LIMITS, bindingThresholds } from "./spec.mjs";

const DT_SUB = 1 / 480;
const SUBSTEPS = 8;
const Q_SNOW_TO_BODY = qaxis([0, 1, 0], -Math.PI / 2); // body (+z fwd, +x left) -> snow (+x fwd, +z right)

const X = [1, 0, 0];
const Y = [0, 1, 0];
const Z = [0, 0, 1];

// Layers: 0 = terrain, 1 = body, 2 = attached skis (no collisions), 3 = released skis
const COLLIDE = [[0, 1], [1, 1], [0, 3], [1, 3], [3, 3]];

/**
 * Create a physically simulated skier in Jolt Physics.
 *
 * options:
 *   terrain      { heightAt(x,z), normalAt(x,z), snowTypeAt?(x,z) } (required)
 *   snow         optional createSnow(...) instance; defaults to createStubSnow
 *   position     [x, y, z] initial pelvis world position (default sits skis on terrain at 0,0)
 *   heading      rad yaw about +y (0 = facing +z, +pi/2 = facing +x downhill)
 *   din          binding DIN setting (default 7.0, Type II: Mz 58 N m, My 229 N m)
 *   lockBindings if true, bindings never release (test 10g)
 *   pinned       if true, pelvis is kinematic (held in place) for pose-tracking tests
 *   friction     clothing friction on terrain (default 0.40, velocity-adjusted per RESEARCH 3.7)
 *   restitution  body-terrain restitution (default 0.05)
 *   rhoAir       air density kg/m^3 (default 1.05; 0 disables aero)
 *   terrainBox   { x0, z0, sizeX, sizeZ, n } heightfield bounds
 */
export async function createSkierBody(options = {}) {
  const {
    terrain,
    snow: givenSnow,
    heading = Math.PI / 2, // default facing +x (downhill in snow/terrain.mjs)
    din = 7.0,
    lockBindings = false,
    bindingHoldTime = 0,
    pinned = false,
    friction = 0.40,
    restitution = 0.05,
    rhoAir = DEFAULT_AIR_DENSITY,
    terrainBox = { x0: -10, z0: -20, sizeX: 90, sizeZ: 40, n: 128 },
    gravity = [0, -9.81, 0],
    velocitySteps = 14,
    positionSteps = 4,
    maxBodies = 64,
  } = options;

  if (!terrain || !terrain.heightAt || !terrain.normalAt) {
    throw new Error("createSkierBody requires terrain.heightAt and terrain.normalAt");
  }

  const world = await createWorld({
    gravity,
    layers: 4,
    collide: COLLIDE,
    velocitySteps,
    positionSteps,
    groups: 24,
    maxBodies,
  });

  // Terrain heightfield (static layer 0).
  const terrainBody = world.heightfield({
    heightAt: terrain.heightAt,
    x0: terrainBox.x0,
    z0: terrainBox.z0,
    sizeX: terrainBox.sizeX,
    sizeZ: terrainBox.sizeZ,
    n: terrainBox.n,
    friction,
    restitution,
    layer: 0,
  });

  // Initial placement: skis resting just above terrain at (0, 0) unless position given.
  const qHead = qaxis(Y, heading);
  const footDrop = LENGTHS.thigh + LENGTHS.shin + 0.10; // pelvis -> ski base (~0.97 m)
  const startPos = options.position
    ? [...options.position]
    : [0, terrain.heightAt(0, 0) + footDrop + 0.015, 0];

  // Create all 15 dynamic bodies (13 human segments + 2 skis).
  const bodyMap = {};
  for (const seg of SEGMENTS) {
    const pos = add(startPos, qrot(qHead, seg.restPos));
    const b = world.body({
      name: seg.name,
      position: pos,
      rotation: qHead,
      shapes: seg.shapes,
      mass: seg.mass,
      inertia: seg.inertia,
      com: seg.com,
      layer: seg.isSki ? 2 : 1,
      friction,
      restitution,
      motion: seg.name === "pelvis" && pinned ? "kinematic" : "dynamic",
      grouped: true,
      maxLinearVelocity: 80,
      maxAngularVelocity: 40,
    });
    b.isSki = !!seg.isSki;
    b.side = seg.side || null;
    b._dragArea = SEGMENT_DRAG_AREA[seg.name] || 0.06;
    bodyMap[seg.name] = b;
  }

  // Disable collision between jointed neighbours and between attached skis & body.
  const disablePair = (a, b) => world.setCollide(bodyMap[a], bodyMap[b], false);
  disablePair("pelvis", "torso");
  disablePair("torso", "head");
  disablePair("pelvis", "lthigh");
  disablePair("pelvis", "rthigh");
  disablePair("lthigh", "rthigh");
  disablePair("torso", "lupperarm");
  disablePair("torso", "rupperarm");
  for (const s of ["l", "r"]) {
    disablePair(`${s}upperarm`, `${s}forearm`);
    disablePair(`${s}thigh`, `${s}shin`);
    disablePair(`${s}shin`, `${s}foot`);
    disablePair(`${s}foot`, `${s}ski`);
    disablePair(`${s}shin`, `${s}ski`);
    disablePair(`${s}thigh`, `${s}ski`);
  }

  // ----------------------------------------------------------------- joints
  const joints = {};
  const motorJoints = [];

  function addSwingTwist(name, parent, child, anchorA, twistA, planeA, twistB, planeB, lim, gainKey) {
    const g = GAINS.tracking[gainKey];
    const j = world.swingTwist({
      name,
      a: bodyMap[parent],
      b: bodyMap[child],
      anchorA,
      anchorB: [0, 0, 0],
      twistA,
      twistB,
      planeA,
      planeB,
      coneAboutPlane: lim.coneSagittal,
      coneAboutNormal: lim.coneFrontal,
      twistMin: lim.twistMin,
      twistMax: lim.twistMax,
      swing: { k: g.k, c: g.c, cap: g.cap },
      twist: { k: g.k * 0.6, c: g.c * 0.6, cap: g.cap * 0.6 },
    });
    j.gainKey = gainKey;
    j.kind = "swingTwist";
    j.targetQ = QID;
    j.limits = lim;
    joints[name] = j;
    motorJoints.push(j);
    return j;
  }

  function addHinge(name, parent, child, anchorA, axis, normal, lim, gainKey) {
    const g = GAINS.tracking[gainKey];
    const j = world.hinge({
      name,
      a: bodyMap[parent],
      b: bodyMap[child],
      anchorA,
      anchorB: [0, 0, 0],
      axisA: axis,
      axisB: axis,
      normalA: normal,
      normalB: normal,
      min: lim.min,
      max: lim.max,
      motor: { k: g.k, c: g.c, cap: g.cap },
    });
    j.gainKey = gainKey;
    j.kind = "hinge";
    j.targetAngle = 0;
    j.limits = lim;
    joints[name] = j;
    motorJoints.push(j);
    return j;
  }

  // Spine & neck
  addSwingTwist(
    "lumbar", "pelvis", "torso", [0, LUMBAR_Y, 0],
    qrot(qaxis(X, LIMITS.lumbar.coneTiltX), Y), X, Y, X,
    LIMITS.lumbar, "lumbar",
  );
  addSwingTwist(
    "neck", "torso", "head", [0, TORSO_LEN, 0],
    qrot(qaxis(X, LIMITS.neck.coneTiltX), Y), X, Y, X,
    LIMITS.neck, "neck",
  );

  // Arms & legs
  const ankles = {};
  const bindings = {};
  let thresh = bindingThresholds(din);

  for (const s of ["l", "r"]) {
    const sign = s === "l" ? 1 : -1;
    // Shoulder: cone tilted forward (-X) and outward (±Z)
    const shTilt = qmul(qaxis(Z, sign * LIMITS.shoulder.coneTiltZ), qaxis(X, LIMITS.shoulder.coneTiltX));
    const shLim = sign > 0 ? LIMITS.shoulder : { ...LIMITS.shoulder, twistMin: -LIMITS.shoulder.twistMax, twistMax: -LIMITS.shoulder.twistMin };
    addSwingTwist(
      `${s}shoulder`, "torso", `${s}upperarm`, [sign * LENGTHS.clavicle, TORSO_LEN, 0],
      qrot(shTilt, [0, -1, 0]), qrot(shTilt, X), [0, -1, 0], X,
      shLim, "shoulder",
    );
    addHinge(`${s}elbow`, `${s}upperarm`, `${s}forearm`, [0, -LENGTHS.upperarm, 0], X, Z, LIMITS.elbow, "elbow");

    // Hip: cone tilted forward (-X)
    const hipTilt = qaxis(X, LIMITS.hip.coneTiltX);
    const hipLim = sign > 0 ? LIMITS.hip : { ...LIMITS.hip, twistMin: -LIMITS.hip.twistMax, twistMax: -LIMITS.hip.twistMin };
    addSwingTwist(
      `${s}hip`, "pelvis", `${s}thigh`, [sign * LENGTHS.hip, 0, 0],
      qrot(hipTilt, [0, -1, 0]), qrot(hipTilt, X), [0, -1, 0], X,
      hipLim, "hip",
    );
    addHinge(`${s}knee`, `${s}thigh`, `${s}shin`, [0, -LENGTHS.thigh, 0], X, Z, LIMITS.knee, "knee");

    // Boot cuff (ankle): passive spring-loaded hinge about +X (RESEARCH 3.2)
    // Foot relative to shin: rest angle = -BOOT.restLean (shin tilted forward 15 deg over horizontal ski).
    const ankle = world.hinge({
      name: `${s}ankle`,
      a: bodyMap[`${s}shin`],
      b: bodyMap[`${s}foot`],
      anchorA: [0, -LENGTHS.shin, 0],
      anchorB: [0, 0, 0],
      axisA: X, axisB: X, normalA: Z, normalB: Z,
      min: -BOOT.restLean - BOOT.maxAngle, // shin further forward -> more negative foot-rel-shin
      max: -BOOT.restLean - BOOT.minAngle, // shin leaning back -> less negative
      motor: { k: BOOT.kForward, c: BOOT.cDamp, cap: 400 },
    });
    ankle.setTarget(-BOOT.restLean);
    ankle.setLimitSpring(3500, 120);
    ankles[s] = ankle;
    joints[`${s}ankle`] = ankle;

    // Binding (foot -> ski): SixDOF with translation & roll locked, breakable twist (Y) & forward pitch (X).
    // Forward lean of skier = foot pitches +X relative to ski = ski pitches -X relative to foot.
    const cTwist = 2 * 0.12 * Math.sqrt(thresh.kTwist * 0.71);
    const cFwd = 2 * 0.12 * Math.sqrt(thresh.kForward * 0.71);
    const bind = world.sixDof({
      name: `${s}binding`,
      a: bodyMap[`${s}foot`],
      b: bodyMap[`${s}ski`],
      anchorA: [0, -0.10, 0],
      anchorB: [0, 0, 0],
      xA: X, xB: X, yA: Y, yB: Y,
      rotation: [
        [-0.14, 0],      // X: negative = forward lean (heel lift); positive = backward lean (rigidly locked)
        [-0.16, 0.16],   // Y: twist about shank axis
        "fixed",         // Z: roll locked
      ],
      motors: [
        { k: thresh.kForward, c: cFwd, cap: 1e5 },
        { k: thresh.kTwist, c: cTwist, cap: 1e5 },
        null,
      ],
    });
    bindings[s] = {
      side: s,
      joint: bind,
      ski: bodyMap[`${s}ski`],
      foot: bodyMap[`${s}foot`],
      released: false,
      releaseTime: null,
      releaseReason: null,
      peakTwist: 0,
      peakForward: 0,
      overTwistTime: 0,
      overForwardTime: 0,
    };
    joints[`${s}binding`] = bind;
  }

  // Snow contact (real or stub)
  const snow = givenSnow || createStubSnow({ terrain, skis: [null, null] });
  const skiRecords = [0, 1].map(() => ({
    position: [0, 0, 0],
    orientation: [0, 0, 0, 1],
    linearVelocity: [0, 0, 0],
    angularVelocity: [0, 0, 0],
    attached: true,
    dt: DT_SUB,
  }));

  // State
  let simTime = 0;
  let isPinned = !!pinned;
  let gainScale = 1.0;
  let capScale = 1.0;
  let ragdollBlend = 0;       // 0 = active tracking, 1 = ragdoll
  let ragdollTarget = 0;
  let ragdollRampRate = 1 / 0.15; // 150 ms drop (RESEARCH 4.6)
  let bindingsLocked = !!lockBindings;
  let currentPoseTargets = poseToTargets(null);
  let lastSnowOut = null;
  let headImpactMax = 0;
  const softForceBuf = [0, 0, 0];
  const contactHooks = [];

  world.onContact((c) => {
    // Track peak normal-to-slope head impact speed (test 10h)
    if (c.a.name === "head" || c.b.name === "head") {
      const head = bodyMap.head;
      const v = head.velocity();
      const vn = Math.abs(dot(v, c.normal));
      if (vn > headImpactMax) headImpactMax = vn;
    }
    for (let i = 0; i < contactHooks.length; i++) contactHooks[i](c);
  });

  function applyMotorGains() {
    const t = ragdollBlend;
    for (const j of motorJoints) {
      const tr = GAINS.tracking[j.gainKey];
      const rg = GAINS.ragdoll[j.gainKey];
      const k = lerp(tr.k * gainScale, rg.k, t);
      const c = lerp(tr.c * gainScale, rg.c, t);
      const cap = lerp(tr.cap * capScale, rg.cap, t);
      if (j.kind === "swingTwist") {
        j.setMotor({ k, c, cap }, { k: k * 0.6, c: c * 0.6, cap: cap * 0.6 });
      } else {
        j.setMotor({ k, c, cap });
        if (t > 0.5) j.setLimitSpring(3000, 80);
      }
    }
  }

  function applyTargets(targets) {
    for (const j of motorJoints) {
      const val = targets[j.name];
      if (val == null) continue;
      if (j.kind === "swingTwist") {
        j.targetQ = val;
        j.setTargetBS(val);
      } else {
        j.targetAngle = val;
        j.setTarget(val);
      }
    }
    if (targets.lankle != null) ankles.l.setTarget(targets.lankle);
    if (targets.rankle != null) ankles.r.setTarget(targets.rankle);
  }

  function setPoseTarget(pose, controls = {}) {
    currentPoseTargets = poseToTargets(pose, controls);
    if (ragdollTarget < 0.5) applyTargets(currentPoseTargets);
  }

  function dropToRagdoll({ ramp = 0.15, protective = true } = {}) {
    ragdollTarget = 1;
    ragdollRampRate = ramp > 0 ? 1 / ramp : 1e6;
    if (isPinned) setPinned(false);
    if (protective) applyTargets(protectiveTargets());
  }

  function recover({ ramp = 0.4 } = {}) {
    ragdollTarget = 0;
    ragdollRampRate = ramp > 0 ? 1 / ramp : 1e6;
    applyTargets(currentPoseTargets);
  }

  function setPinned(on) {
    isPinned = !!on;
    bodyMap.pelvis.setMotion(isPinned ? "kinematic" : "dynamic");
    if (isPinned) bodyMap.pelvis.setVelocity([0, 0, 0], [0, 0, 0]);
  }

  function setDin(newDin) {
    thresh = bindingThresholds(newDin);
    const cTwist = 2 * 0.12 * Math.sqrt(thresh.kTwist * 0.71);
    const cFwd = 2 * 0.12 * Math.sqrt(thresh.kForward * 0.71);
    for (const s of ["l", "r"]) {
      const b = bindings[s];
      if (!b.released) {
        b.joint.setMotor(0, { k: thresh.kForward, c: cFwd, cap: 1e5 });
        b.joint.setMotor(1, { k: thresh.kTwist, c: cTwist, cap: 1e5 });
      }
    }
  }

  function releaseBinding(s, reason = "manual") {
    const b = bindings[s];
    if (b.released) return;
    b.released = true;
    b.releaseTime = simTime;
    b.releaseReason = reason;
    b.joint.setEnabled(false);
    b.ski.setLayer(3); // enable ski-terrain and ski-body collision
    b.ski.setFriction(0.40); // ski brake
    b.ski.setRestitution(0.15);
    world.setCollide(b.foot, b.ski, true);
    world.setCollide(bodyMap[`${s}shin`], b.ski, true);
    world.setCollide(bodyMap[`${s}thigh`], b.ski, true);
  }

  function checkBindings(dt = DT_SUB) {
    for (const s of ["l", "r"]) {
      const b = bindings[s];
      if (b.released) continue;
      const q = b.joint.rotationCS();
      // Small-angle rotation of ski relative to foot in constraint space:
      // twist about Y, forward lean = negative X.
      const twist = Math.abs(twistAbout(q, Y));
      const fwd = -twistAbout(q, X);
      if (twist > b.peakTwist) b.peakTwist = twist;
      if (fwd > b.peakForward) b.peakForward = fwd;
      if (!bindingsLocked) {
        if (twist >= thresh.phiTwist) {
          b.overTwistTime += dt;
          if (b.overTwistTime >= bindingHoldTime) releaseBinding(s, "twist");
        } else {
          b.overTwistTime = Math.max(0, b.overTwistTime - dt * 2);
        }
        if (!b.released && fwd >= thresh.phiForward) {
          b.overForwardTime += dt;
          if (b.overForwardTime >= bindingHoldTime) releaseBinding(s, "forward");
        } else {
          b.overForwardTime = Math.max(0, b.overForwardTime - dt * 2);
        }
      }
    }
  }

  function stepSubstep(dt = DT_SUB) {
    // Ramp ragdoll blend
    if (ragdollBlend !== ragdollTarget) {
      const step = ragdollRampRate * dt;
      ragdollBlend = ragdollTarget > ragdollBlend
        ? Math.min(ragdollTarget, ragdollBlend + step)
        : Math.max(ragdollTarget, ragdollBlend - step);
      applyMotorGains();
    }

    // Gather ski records for the snow module (convert body frame -> snow frame)
    const sides = ["l", "r"];
    for (let i = 0; i < 2; i++) {
      const s = sides[i];
      const ski = bodyMap[`${s}ski`];
      const rec = skiRecords[i];
      const p = ski.position();
      const q = qmul(ski.rotation(), Q_SNOW_TO_BODY);
      const v = ski.velocity();
      const w = ski.angularVelocity();
      rec.position[0] = p[0]; rec.position[1] = p[1]; rec.position[2] = p[2];
      rec.orientation[0] = q[0]; rec.orientation[1] = q[1]; rec.orientation[2] = q[2]; rec.orientation[3] = q[3];
      rec.linearVelocity[0] = v[0]; rec.linearVelocity[1] = v[1]; rec.linearVelocity[2] = v[2];
      rec.angularVelocity[0] = w[0]; rec.angularVelocity[1] = w[1]; rec.angularVelocity[2] = w[2];
      rec.attached = !bindings[s].released;
      rec.dt = dt;
    }

    lastSnowOut = snow.step(skiRecords);

    // Apply snow wrenches to attached skis only; released skis are independent
    // layer-3 Jolt rigid bodies with terrain/body collision and ski-brake friction.
    for (let i = 0; i < 2; i++) {
      const s = sides[i];
      if (bindings[s].released) continue;
      const ski = bodyMap[`${s}ski`];
      const out = lastSnowOut[i];
      if (out) {
        ski.addForceAt(out.force, skiRecords[i].position);
        ski.addTorque(out.torque);
      }
    }

    // Soft-snow bearing & drag on non-ski body parts and released skis (powder pit, test 10i)
    if (snow.bodyInSnow) {
      for (const seg of SEGMENTS) {
        if (seg.isSki && !bindings[seg.side].released) continue;
        const b = bodyMap[seg.name];
        const pos = b.com();
        const st = terrain.snowTypeAt ? terrain.snowTypeAt(pos[0], pos[2]) : null;
        const depth = st && st.depth > 0 ? st.depth : 0;
        if (depth <= 0) continue;
        const zRaw = depth - (pos[1] - terrain.heightAt(pos[0], pos[2]));
        if (zRaw <= 0) continue;
        const attachedFoot = (seg.name === "lfoot" || seg.name === "rfoot") && !bindings[seg.name[0]].released;
        const buriedFrac = clamp(zRaw / 0.35, 0, 1);
        const f = snow.bodyInSnow({
          position: pos,
          velocity: b.velocity(),
          frontalArea: b._dragArea * buriedFrac * (attachedFoot ? 0.35 : 1),
          footprintArea: attachedFoot ? 0 : b._dragArea,
          mass: b.mass,
          dt,
        }, softForceBuf);
        if (f[0] || f[1] || f[2]) b.addForce(f);
      }
    }

    // Velocity-dependent clothing friction on terrain (RESEARCH 3.7)
    if (friction === 0.40) {
      const spd = len(bodyMap.torso.velocity());
      const mu = clothingFriction(spd, friction);
      terrainBody.setFriction(mu);
    }

    // Aerodynamic drag (RESEARCH 5)
    applyAero(bodyMap, { ragdoll: ragdollBlend > 0.5, rho: rhoAir });

    world.step(dt);
    checkBindings(dt);
    simTime += dt;
  }

  function stepFrame() {
    for (let i = 0; i < SUBSTEPS; i++) stepSubstep(DT_SUB);
  }

  // Diagnostics
  function jointErrors() {
    const errs = {};
    for (const j of motorJoints) {
      if (j.kind === "swingTwist") {
        const qa = j.a.rotation();
        const qb = j.b.rotation();
        const rel = qmul(qconj(qa), qb);
        errs[j.name] = qbetween(rel, j.targetQ || QID) * RAD;
      } else {
        errs[j.name] = Math.abs(j.angle() - (j.targetAngle || 0)) * RAD;
      }
    }
    return errs;
  }

  function maxJointStretch() {
    let max = 0;
    for (const name in joints) {
      const j = joints[name];
      if (!j.enabled) continue;
      const st = j.stretch();
      if (st > max) max = st;
    }
    return max;
  }

  function energy() {
    const g = -gravity[1];
    let total = 0;
    for (const seg of SEGMENTS) {
      const b = bodyMap[seg.name];
      if (b.motion !== "dynamic") continue;
      const v = b.velocity();
      const w = qrot(qconj(b.rotation()), b.angularVelocity());
      const com = b.com();
      const ke = 0.5 * b.mass * (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
      const re = 0.5 * (b.inertia[0] * w[0] * w[0] + b.inertia[1] * w[1] * w[1] + b.inertia[2] * w[2] * w[2]);
      const pe = b.mass * g * com[1];
      total += ke + re + pe;
    }
    return total;
  }

  function placeAll(pelvisPos, pelvisRot, linearVel = [0, 0, 0], angularVel = [0, 0, 0]) {
    for (const seg of SEGMENTS) {
      const b = bodyMap[seg.name];
      const pos = add(pelvisPos, qrot(pelvisRot, seg.restPos));
      b.setTransform(pos, pelvisRot);
      b.setVelocity(linearVel, angularVel);
    }
    for (const name in joints) joints[name].resetWarmStart();
  }

  function push(impulse, bodyName = "torso") {
    const b = bodyMap[bodyName] || bodyMap.torso;
    b.addImpulse(impulse);
  }

  function trip(side = "l", torqueMag = 95) {
    // Yaw the ski outward to catch an edge / twist the toe binding
    const ski = bodyMap[`${side}ski`];
    const sign = side === "l" ? 1 : -1;
    ski.addAngularImpulse([0, sign * torqueMag * 0.08, 0]);
  }

  function saveState() {
    return {
      engine: world.saveState(),
      snow: snow.saveState ? snow.saveState() : null,
      simTime,
      ragdollBlend,
      ragdollTarget,
      bindings: {
        l: { released: bindings.l.released, releaseTime: bindings.l.releaseTime, releaseReason: bindings.l.releaseReason },
        r: { released: bindings.r.released, releaseTime: bindings.r.releaseTime, releaseReason: bindings.r.releaseReason },
      },
    };
  }

  function restoreState(snap) {
    world.restoreState(snap.engine);
    if (snow.restoreState && snap.snow) snow.restoreState(snap.snow);
    simTime = snap.simTime;
    ragdollBlend = snap.ragdollBlend;
    ragdollTarget = snap.ragdollTarget;
    for (const s of ["l", "r"]) {
      const saved = snap.bindings[s];
      bindings[s].released = saved.released;
      bindings[s].releaseTime = saved.releaseTime;
      bindings[s].releaseReason = saved.releaseReason;
      bindings[s].joint.setEnabled(!saved.released);
      bindings[s].ski.setLayer(saved.released ? 3 : 2);
    }
    applyMotorGains();
  }

  return {
    world,
    bodies: bodyMap,
    joints,
    bindings,
    ankles,
    snow,
    stepSubstep,
    stepFrame,
    setPoseTarget,
    dropToRagdoll,
    recover,
    setPinned,
    setDin,
    setGainScale(s) { gainScale = s; applyMotorGains(); },
    setCapScale(s) { capScale = s; applyMotorGains(); },
    setLockBindings(on) { bindingsLocked = !!on; },
    releaseBinding,
    placeAll,
    push,
    trip,
    joints17: () => bodiesToRigJoints(bodyMap),
    jointErrors,
    maxJointStretch,
    energy,
    contacts: () => world.contacts(),
    recordContacts: (on) => world.recordContacts(on),
    onContact: (fn) => { contactHooks.push(fn); },
    headImpactMax: () => headImpactMax,
    resetHeadImpact: () => { headImpactMax = 0; },
    lastSnow: () => lastSnowOut,
    time: () => simTime,
    isRagdoll: () => ragdollTarget > 0.5,
    saveState,
    restoreState,
    freeState: (snap) => world.freeState(snap.engine),
    destroy: () => world.destroy(),
  };
}
