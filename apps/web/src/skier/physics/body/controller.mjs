// Closed-loop Balance, Carving & Drift Controller for the Jolt active ragdoll.
//
// Translates simple left/right leg-push inputs (arrow keys or left/right screen
// taps) into:
//   1. Dynamic skiing poses & leg pressure via poseToTargets() (outside-leg
//      extension, angulation, unweighting pops, slight drift pivot, tuck).
//   2. A capped roll/pitch balance + carve-lean PD assist on pelvis/torso that
//      leaves yaw free for real ski-snow carving and skidding, plus a gentle
//      drift-initiation torque so turns feel swingy like Reckless Racing.
//   3. Automatic wipeout detection (binding pop, tip-over, hard body/obstacle
//      impact) that shuts off all assist so the Jolt ragdoll tumbles freely.

import {
  QID, DEG, RAD, clamp, lerp, add, sub, scale, dot, cross, len, unit,
  qmul, qconj, qaxis, qrot, qlog, qbasis,
} from "./math.mjs";

const X = [1, 0, 0];
const Y = [0, 1, 0];
const Z = [0, 0, 1];

// Built-in neutral athletic ski stance (used when no pose library is passed).
// Body frame: +x left, +y up, +z forward.
// Thigh (-30°) + Knee (+45°) + Boot restLean (-15°) = 0° so skis sit flat on
// the snow with balanced fore-aft CoP (~0 m), while spine (+18°) gives forward
// athletic posture.
const FALLBACK_STANCE = {
  local: {
    spine: qaxis(X, 18 * DEG),
    head: qaxis(X, -12 * DEG),
    lupperarm: qmul(qaxis(Z, -20 * DEG), qaxis(X, -35 * DEG)),
    rupperarm: qmul(qaxis(Z, 20 * DEG), qaxis(X, -35 * DEG)),
    lforearm: qaxis(X, -65 * DEG),
    rforearm: qaxis(X, -65 * DEG),
    lthigh: qaxis(X, -30 * DEG),
    rthigh: qaxis(X, -30 * DEG),
    lshin: qaxis(X, 45 * DEG),
    rshin: qaxis(X, 45 * DEG),
  },
};

export function createSkiController({
  skier,
  terrain,
  basePose = null,
  tuckPose = null,
  maxLeanDeg = 32,
  maxBalanceTorque = 650,
  driftAssist = 1.0,
} = {}) {
  const stancePose = basePose || FALLBACK_STANCE;

  let steer = 0;         // smoothed -1 (left) .. +1 (right)
  let prevRawSteer = 0;
  let tuck = 0;          // 0..1 when holding both left + right
  let unweight = 0;      // 0..1 rhythmic edge-switch pop
  let jumpCooldown = 0;
  let airTime = 0;
  let landGrace = 0;     // brief touchdown absorption so roller landings don't catch an edge
  let tipTimer = 0;
  let graceTimer = 0.45; // ignore fall checks right after spawn/reset
  let wipedOut = false;
  let wipeoutReason = null;
  let pendingImpact = null;

  // Live telemetry for HUD / camera / snow spray
  const telemetry = {
    steer: 0,
    tuck: 0,
    speed: 0,
    vFwd: 0,
    vLat: 0,
    driftAngleDeg: 0,
    edgeAngleDeg: 0,
    snowLoad: 0,
    airborne: false,
    snowType: "hardpack",
    wipedOut: false,
    wipeoutReason: null,
  };

  // Detect hard torso/head impacts with terrain or static obstacles (trees)
  skier.onContact((c) => {
    if (wipedOut || graceTimer > 0) return;
    const aName = c.a?.name || "";
    const bName = c.b?.name || "";
    const other = (aName === "torso" || aName === "head" || aName === "pelvis")
      ? bName
      : (bName === "torso" || bName === "head" || bName === "pelvis")
        ? aName
        : null;
    if (!other) return;
    const isObstacle = other.startsWith("tree") || other.startsWith("obstacle");
    const isTerrain = other === "terrain";
    if (!isObstacle && !isTerrain) return;

    const hitBody = (aName === "torso" || aName === "head" || aName === "pelvis") ? c.a : c.b;
    const v = hitBody.velocity();
    const impactSpeed = Math.abs(dot(v, c.normal));
    const totalSpeed = len(v);

    if (isObstacle && totalSpeed > 4.2) {
      pendingImpact = { reason: "tree", hard: totalSpeed > 8.0 };
    } else if (isTerrain && (hitBody.name === "head" || hitBody.name === "torso") && impactSpeed > 5.0) {
      pendingImpact = { reason: "impact", hard: impactSpeed > 8.5 };
    }
  });

  function triggerWipeout(reason, popBindings = false) {
    if (wipedOut) return;
    wipedOut = true;
    wipeoutReason = reason;
    telemetry.wipedOut = true;
    telemetry.wipeoutReason = reason;
    skier.dropToRagdoll({ ramp: 0.12, protective: true });
    if (popBindings) {
      // Classic yard-sale on violent tree/high-speed impact
      skier.releaseBinding("l", reason);
      skier.releaseBinding("r", reason);
    }
  }

  function reset() {
    steer = 0;
    prevRawSteer = 0;
    tuck = 0;
    unweight = 0;
    jumpCooldown = 0;
    airTime = 0;
    landGrace = 0;
    tipTimer = 0;
    graceTimer = 0.45;
    wipedOut = false;
    wipeoutReason = null;
    pendingImpact = null;
    telemetry.wipedOut = false;
    telemetry.wipeoutReason = null;
  }

  /**
   * Call once per animation frame (or every ~1/60 s) with current input:
   *   { left: 0..1, right: 0..1, jump?: boolean }
   * Updates pose targets and input smoothing.
   */
  function updatePose(input, dt) {
    const left = clamp(input?.left || 0, 0, 1);
    const right = clamp(input?.right || 0, 0, 1);
    const both = left > 0.5 && right > 0.5;
    const rawSteer = both ? 0 : clamp(right - left, -1, 1);

    // Detect edge switch or release from a hard carve -> rhythmic unweighting pop
    if ((prevRawSteer * rawSteer < -0.1) || (Math.abs(prevRawSteer) > 0.5 && Math.abs(rawSteer) < 0.1 && !both)) {
      unweight = Math.max(unweight, 0.85);
    }
    prevRawSteer = rawSteer;

    const tauSteer = Math.abs(rawSteer) > Math.abs(steer) ? 0.085 : 0.14;
    steer += (rawSteer - steer) * Math.min(1, dt / tauSteer);
    tuck += ((both ? 1 : 0) - tuck) * Math.min(1, dt / 0.12);
    unweight = Math.max(0, unweight - dt * 4.5);
    if (jumpCooldown > 0) jumpCooldown = Math.max(0, jumpCooldown - dt);

    telemetry.steer = steer;
    telemetry.tuck = tuck;

    if (wipedOut || skier.isRagdoll()) return;

    // Jump / roller pop while grounded
    if (input?.jump && jumpCooldown <= 0 && !telemetry.airborne) {
      jumpCooldown = 0.55;
      unweight = 1.0;
      const p = skier.bodies.pelvis.position();
      const n = terrain.normalAt(p[0], p[2]);
      skier.bodies.pelvis.addImpulse(scale(n, 95));
      skier.bodies.torso.addImpulse(scale(n, 165));
    }

    // Map smoothed steer into ski technique controls (pose-map.mjs):
    // Turning RIGHT (steer > 0):
    //   - outside (LEFT) leg presses into snow -> loadShare > 0
    //   - hips lean right, legs point down-left -> lean > 0, angulation > 0
    //   - subtle ski pivot right into drift -> legRotation < 0
    const spdFactor = clamp((telemetry.speed - 2) / 10, 0.25, 1.0);
    const carveMag = Math.abs(steer);
    const controls = {
      lean: -steer * 0.08 * spdFactor,
      angulation: steer * 0.28 * spdFactor,
      loadShare: steer * 1.25,
      stanceHeight: -0.07 * carveMag - 0.12 * tuck + 0.06 * unweight,
      legRotation: -steer * 0.08 * driftAssist * (0.4 + 0.6 * carveMag),
      foreAft: 0.0 + 0.05 * tuck - 0.08 * (telemetry.snowType === "powder" ? 1 : 0),
      upperBodyYaw: steer * 0.12,
    };

    skier.setPoseTarget(tuck > 0.6 && tuckPose ? tuckPose : stancePose, controls);
  }

  /**
   * Call immediately before each skier.stepSubstep(dt).
   * Applies capped roll/pitch balance + carve-lean assist and checks wipeouts.
   */
  function preSubstep(dt) {
    if (graceTimer > 0) graceTimer = Math.max(0, graceTimer - dt);

    const pelvis = skier.bodies.pelvis;
    const torso = skier.bodies.torso;
    const p = pelvis.position();
    const q = pelvis.rotation();
    const v = pelvis.velocity();
    const w = pelvis.angularVelocity();

    const nHere = terrain.normalAt(p[0], p[2]);
    // Read the slope ~1.0 m ahead of the boots so skis level smoothly into
    // concave roller transitions instead of driving the tips into the runout.
    const fwdRaw = qrot(q, Z);
    const nAhead = terrain.normalAt(p[0] + fwdRaw[0] * 1.0, p[2] + fwdRaw[2] * 1.0);
    const n = unit(add(scale(nHere, 0.55), scale(nAhead, 0.45)));
    const st = terrain.snowTypeAt ? terrain.snowTypeAt(p[0], p[2]) : null;
    const surfY = terrain.heightAt(p[0], p[2]) + (st?.depth || 0);
    const pelvisHeight = p[1] - surfY;

    const bodyFwd = qrot(q, Z);
    const bodyUp = qrot(q, Y);

    // Local downhill fall-line direction from terrain normal (works in any 360°
    // direction on a radial mountain, not only +x).
    const fallHoriz = [n[0], 0, n[2]];
    const fallLine = len(fallHoriz) > 0.02 ? unit(fallHoriz) : [1, 0, 0];

    // Project heading onto the slope plane
    let fwdSlope = sub(bodyFwd, scale(n, dot(bodyFwd, n)));
    if (len(fwdSlope) < 0.15) fwdSlope = sub(fallLine, scale(n, dot(fallLine, n)));
    fwdSlope = unit(fwdSlope);
    const leftSlope = unit(cross(n, fwdSlope));
    const rightSlope = scale(leftSlope, -1);

    const vFwd = dot(v, fwdSlope);
    const vLat = dot(v, rightSlope);
    const speed = len(v);

    const snowOut = skier.lastSnow();
    const loadL = (snowOut && !skier.bindings.l.released) ? snowOut[0].load : 0;
    const loadR = (snowOut && !skier.bindings.r.released) ? snowOut[1].load : 0;
    const snowLoad = loadL + loadR;

    const wasAirborne = airTime > 0.08;
    if (snowLoad > 40) {
      if (wasAirborne) landGrace = 0.22;
      airTime = 0;
    } else {
      airTime += dt;
    }
    if (landGrace > 0) landGrace = Math.max(0, landGrace - dt);
    const airborne = airTime > 0.08;

    telemetry.speed = speed;
    telemetry.vFwd = vFwd;
    telemetry.vLat = vLat;
    telemetry.driftAngleDeg = speed > 1.0 ? Math.atan2(vLat, Math.max(0.5, vFwd)) * RAD : 0;
    telemetry.snowLoad = snowLoad;
    telemetry.airborne = airborne;
    telemetry.snowType = st?.name || "hardpack";
    if (snowOut) {
      const eL = skier.bindings.l.released ? 0 : snowOut[0].edgeAngle;
      const eR = skier.bindings.r.released ? 0 : snowOut[1].edgeAngle;
      telemetry.edgeAngleDeg = ((eL + eR) * 0.5) * RAD;
    }

    // --- Automatic wipeout checks ---
    if (!wipedOut && graceTimer <= 0) {
      if (skier.bindings.l.released || skier.bindings.r.released) {
        triggerWipeout("binding", false);
      } else if (pendingImpact) {
        const imp = pendingImpact;
        pendingImpact = null;
        triggerWipeout(imp.reason, imp.hard);
      } else {
        const upDot = dot(bodyUp, Y);
        if (upDot < Math.cos(78 * DEG) && pelvisHeight < 0.48) {
          tipTimer += dt;
          if (tipTimer > 0.25) triggerWipeout("tip-over", false);
        } else {
          tipTimer = Math.max(0, tipTimer - dt * 2);
        }
      }
    }

    if (wipedOut || skier.isRagdoll()) return;

    // --- Closed-loop Roll/Pitch Balance + Carve-Lean PD Assist ---
    // Lateral roll MUST be measured against gravity (world +Y), not the side-
    // tilted slope normal — otherwise switching edges while traversing throws
    // the body downhill! Fore-aft pitch still follows the slope along fwdSlope.
    const speedLean = clamp((speed - 1.5) / 10, 0.25, 1.0);
    // Match lean angle to surface grip: deep carve on hardpack, flatter drift
    // on glare ice so skis slide wide instead of washing out underneath you.
    const snowLeanScale = telemetry.snowType === "ice" ? 0.52
      : telemetry.snowType === "powder" ? 0.72
      : telemetry.snowType === "crud" ? 0.80
      : 1.0;

    // Heading relative to local fall line: +rad = turned right of fall line, -rad = left.
    // Taper steering past ±45° off the fall line so holding a key carves a smooth
    // wide arc / traverse instead of spinning 180° uphill.
    const fwdHoriz = unit([fwdSlope[0], 0, fwdSlope[2]]);
    const fallHeading = Math.atan2(-cross(fallLine, fwdHoriz)[1], dot(fallLine, fwdHoriz));
    let effectiveSteer = steer;
    if (steer > 0 && fallHeading > 45 * DEG) {
      effectiveSteer *= clamp(1 - (fallHeading - 45 * DEG) / (25 * DEG), 0.1, 1);
    } else if (steer < 0 && fallHeading < -45 * DEG) {
      effectiveSteer *= clamp(1 - (-fallHeading - 45 * DEG) / (25 * DEG), 0.1, 1);
    }

    // Gentle fore-aft CoP feedback: if weight shifts onto the ski tips (+cop),
    // pull pelvis pitch slightly back so the skis stay flat over rollers/transitions.
    let copMean = 0;
    if (snowOut && snowLoad > 80) {
      copMean = ((skier.bindings.l.released ? 0 : snowOut[0].centreOfPressure * loadL)
        + (skier.bindings.r.released ? 0 : snowOut[1].centreOfPressure * loadR)) / snowLoad;
    }
    const copPitchTrim = clamp(-copMean * 14, -6, 6);

    // Lateral CoM-over-skis washout recovery: if skis slip out sideways on ice
    // or crud, reduce lean into the low side so the skier recovers into a drift.
    const skiMid = scale(add(skier.bodies.lski.position(), skier.bodies.rski.position()), 0.5);
    const latOffset = dot(sub(p, skiMid), rightSlope); // + = pelvis right of skis
    const washoutTrim = airborne ? 0 : clamp(-latOffset * 0.45, -14 * DEG, 14 * DEG);

    const landSoft = landGrace > 0 ? lerp(0.35, 1.0, 1 - landGrace / 0.22) : 1.0;
    const targetRoll = clamp(
      effectiveSteer * (maxLeanDeg * DEG) * speedLean * snowLeanScale * (airborne ? 0.35 : landSoft) + washoutTrim,
      -38 * DEG, 38 * DEG,
    );
    const targetPitch = (0 + tuck * 4 - (telemetry.snowType === "powder" ? 9 : 0) + copPitchTrim) * DEG;

    // Gravity-upright lateral frame pitched along the slope direction:
    //   fwd = fwdSlope (follows slope uphill/downhill pitch)
    //   left = unit(Y × fwd) (horizontal left, perpendicular to gravity!)
    //   up = fwd × left (upright in roll, tilted with slope pitch!)
    const leftGrav = unit(cross(Y, fwdSlope));
    const upGrav = unit(cross(fwdSlope, leftGrav));
    const qHeading = qbasis(leftGrav, upGrav, fwdSlope);
    const qTarget = qmul(qHeading, qmul(qaxis(Z, targetRoll), qaxis(X, targetPitch)));

    // Orientation error in pelvis local frame: [errPitch(X), errYaw(Y), errRoll(Z)]
    const rotErr = qlog(qmul(qconj(q), qTarget));
    const wLocal = qrot(qconj(q), w);

    const airScale = airborne ? 0.35 : 1.0;
    const kPitch = 1200 * airScale;
    const cPitch = 140 * airScale;
    const kRoll = 1350 * airScale;
    const cRoll = 155 * airScale;

    let tx = kPitch * rotErr[0] - cPitch * wLocal[0];
    let tz = kRoll * rotErr[2] - cRoll * wLocal[2];

    // Cap roll/pitch stabilizing torque so hard hits or violent edge catches
    // still overwhelm the assist and cause real falls.
    const cap = maxBalanceTorque * airScale;
    const rpMag = Math.hypot(tx, tz);
    if (rpMag > cap) {
      const s = cap / rpMag;
      tx *= s;
      tz *= s;
    }

    // Velocity-weathervane + controlled drift slip angle for yaw:
    // Real snow.step() lateral forces turn the velocity vector (tight bite on
    // hardpack, wide drift on ice, floaty carve in powder), while yaw tracks
    // velocity + a controlled slip angle into the turn so the skier gets that
    // swingy Reckless-Racing drift without spinning out backwards.
    let ty = -30 * airScale * wLocal[1];
    if (speed > 1.5) {
      // Signed angle from current fwdSlope to velocity direction around upGrav:
      // positive = velocity is to the LEFT of fwd -> rotate left (+Y) to align.
      const slipRad = Math.atan2(-vLat, Math.max(0.5, vFwd));
      // Target slip: skis point slightly into the turn on snow; square up with
      // velocity while airborne / touching down so landings stay clean.
      const slipScale = airborne ? 0 : landSoft;
      const targetSlip = effectiveSteer * (12 * DEG) * driftAssist * speedLean * slipScale;
      const yawErr = clamp(slipRad - targetSlip, -0.8, 0.8);
      const yawK = airborne ? 90 : 180;
      const yawCap = airborne ? 45 : 95;
      ty = clamp(yawK * yawErr - 32 * wLocal[1], -yawCap, yawCap);
    }

    const tauWorld = qrot(q, [tx, ty, tz]);
    pelvis.addTorque(scale(tauWorld, 0.72));
    torso.addTorque(scale(tauWorld, 0.28));
  }

  return {
    updatePose,
    preSubstep,
    reset,
    telemetry,
    isWipedOut: () => wipedOut,
    wipeoutReason: () => wipeoutReason,
    triggerWipeout,
  };
}
