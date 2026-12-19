// Playable physics skier on the procedural snow mountain.
//
// Bridges the Jolt 13-segment active ragdoll + real ski-snow contact model
// (SI metres) onto /tools/mountain/ (1 mountain unit = 1 / METRE = 33.33 m).
// Uses a rolling 160 m x 160 m local Jolt heightfield + nearby static tree
// trunks so you can ski seamlessly anywhere on the core or streamed outer
// slopes, including over the graded runs, moguls, ice chute, and Red Bull
// kickers.

import * as THREE from 'three';
import { winter } from './winter.mjs';
import { inIce } from './chute.mjs';
import { createSkierBody, SEGMENTS } from '../skier/physics/body/index.mjs';
import { LENGTHS } from '../skier/pose/skeleton.mjs';
import { createSkiController } from '../skier/physics/body/controller.mjs';
import { createSnow, SNOW } from '../skier/physics/snow/index.mjs';
import { snowSki } from '../skier/ski/index.mjs';
import { skiGeometry } from '../skier/ski/mesh-three.mjs';
import { createSkier } from '../skier/rig.mjs';
import {
  clamp, lerp, add, sub, scale, dot, cross, len, unit, qaxis, qbasis,
} from '../skier/physics/body/math.mjs';

export const METRE = 0.075; // 2.5x stylized game scale so the 1.8 m skier reads clearly against gates & trees

const PATCH_SIZE = 160; // local Jolt heightfield size in metres
const PATCH_HALF = PATCH_SIZE * 0.5;
const PATCH_N = 128;    // 1.26 m grid spacing
const RECENTER_DIST = 44; // metres from patch center before rolling window shifts
const DT_SUB = 1 / 480;
const FOOT_DROP = LENGTHS.thigh + LENGTHS.shin + 0.10;

// Ramp geometry constants matching apps/web/src/mountain/ramps.mjs
const RAMP_K = 1.8;
const RAMP_W = 0.19 * RAMP_K;
const RAMP_L = 0.21 * RAMP_K;

const smoothstep = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

// Precompute run stations once for fast groomed-run distance checks.
function buildRunLookup(runs, links) {
  const items = [];
  const all = [...(runs || []), ...(links || [])];
  for (const run of all) {
    if (!run || !run.length || !run.at) continue;
    const n = Math.max(8, Math.ceil(run.length / 0.1));
    const pts = [];
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i <= n; i++) {
      const p = run.at((i * run.length) / n);
      if (p.weight <= 0.02) continue;
      pts.push(p);
      const pad = p.halfWidth + 0.4;
      if (p.x - pad < x0) x0 = p.x - pad;
      if (p.x + pad > x1) x1 = p.x + pad;
      if (p.z - pad < z0) z0 = p.z - pad;
      if (p.z + pad > z1) z1 = p.z + pad;
    }
    if (pts.length) items.push({ id: run.id, pts, x0, x1, z0, z1 });
  }
  return function groomWeightAt(mx, mz) {
    let best = 0;
    for (const item of items) {
      if (mx < item.x0 || mx > item.x1 || mz < item.z0 || mz > item.z1) continue;
      for (let i = 0; i < item.pts.length; i++) {
        const p = item.pts[i];
        const d = Math.hypot(mx - p.x, mz - p.z);
        const w = p.weight * (1 - smoothstep((d - p.halfWidth) / 0.16));
        if (w > best) best = w;
        if (best >= 0.99) return 1;
      }
    }
    return best;
  };
}

// Match rampGeometry() deck height so the skier rides up and launches off kickers.
function rampHeightAt(mx, mz, groundY, ramps) {
  if (!ramps || !ramps.length) return { y: groundY, onRamp: false };
  let y = groundY;
  let onRamp = false;
  for (let i = 0; i < ramps.length; i++) {
    const site = ramps[i];
    const rx = mx - site.x;
    const rz = mz - site.z;
    if (rx * rx + rz * rz > 0.64) continue;
    const s = rx * site.dx + rz * site.dz;
    if (s < -0.24 * RAMP_K || s > 0.18 * RAMP_K) continue;
    const q = rx * site.dz - rz * site.dx;
    if (Math.abs(q) > RAMP_W * 0.52) continue;
    const t = Math.min(1, 1 + s / RAMP_L);
    const rise = RAMP_L * (site.grade + 0.22) * 0.5 * t * t;
    const face = site.y - site.grade * s + rise;
    const back = smoothstep(1 - s / (0.18 * RAMP_K));
    const margin = RAMP_W * 0.5 - 0.024 * RAMP_K * (1 - back) - 0.01 * RAMP_K * (1 - t)
      + 0.002 * RAMP_K * Math.sin((58 / RAMP_K) * s + (60 / RAMP_K) * q);
    const blend = smoothstep(t * 2) * back * smoothstep((margin - Math.abs(q)) / (0.046 * RAMP_K));
    if (blend > 0.001) {
      const raised = groundY - 0.002 + blend * (Math.max(groundY + 0.001, face) - groundY + 0.002);
      if (raised > y) y = raised;
      if (blend > 0.15) onRamp = true;
    }
  }
  return { y, onRamp };
}

// Blend snow properties continuously between groomed hardpack and off-piste powder
// so crossing a piste boundary never creates a depth step or force spike.
function blendSnow(a, b, t) {
  if (t <= 0.001) return a;
  if (t >= 0.999) return b;
  return {
    name: t > 0.55 ? b.name : a.name,
    density: lerp(a.density, b.density, t),
    hardness: lerp(a.hardness, b.hardness, t),
    muBase: lerp(a.muBase, b.muBase, t),
    muSpeedSlope: lerp(a.muSpeedSlope, b.muSpeedSlope, t),
    shearStrength: lerp(a.shearStrength, b.shearStrength, t),
    edgeGrip: lerp(a.edgeGrip, b.edgeGrip, t),
    depth: lerp(a.depth, b.depth, t),
    buoyancy: lerp(a.buoyancy, b.buoyancy, t),
    compaction: lerp(a.compaction, b.compaction, t),
    roughness: lerp(a.roughness, b.roughness, t),
  };
}

// Slightly gentler powder depth (0.26 m) for fun mountain off-piste carving.
const MOUNTAIN_POWDER = { ...SNOW.powder, depth: 0.26 };

export function createMountainSkier({
  scene,
  axis,
  surface,
  groves,
  runs,
  links,
  ramps,
  seed = 178,
}) {
  const outer = winter(seed);
  const chuteSite = seed === 178 ? undefined : outer.sites.find((p) => p.id === 3);
  const groomWeightAt = buildRunLookup(runs, links);
  const axisMin = axis[0];
  const axisMax = axis[axis.length - 1];

  function visualSurfaceAt(mx, mz) {
    const inside = mx >= axisMin && mx < axisMax && mz >= axisMin && mz < axisMax;
    const baseY = inside ? surface(mx, mz) : outer(mx, mz);
    return rampHeightAt(mx, mz, baseY, ramps);
  }

  // --- Visual meshes (1.8 m box skier scaled by METRE = 0.03) ---
  const root = new THREE.Group();
  root.name = 'mountain-skier';
  root.visible = false;
  scene.add(root);

  const rig = createSkier();
  rig.showSkis(false); // independent Jolt rigid-body skis rendered below
  rig.group.scale.setScalar(METRE);
  root.add(rig.group);

  const skiMatAttached = new THREE.MeshLambertMaterial({ color: 0xf2d14b });
  const skiMatReleased = new THREE.MeshLambertMaterial({ color: 0xff5a45 });
  const skiGeom = skiGeometry('allMountain');
  skiGeom.rotateY(-Math.PI / 2); // align ski +x forward to Jolt body +z forward
  const skiMeshes = {
    l: new THREE.Mesh(skiGeom, skiMatAttached),
    r: new THREE.Mesh(skiGeom, skiMatAttached),
  };
  skiMeshes.l.scale.setScalar(METRE);
  skiMeshes.r.scale.setScalar(METRE);
  root.add(skiMeshes.l, skiMeshes.r);

  // Soft contact shadow right on the snow under the skier so airborne jumps read clearly.
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sctx = shadowCanvas.getContext('2d');
  const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(32, 54, 92, 0.55)');
  grad.addColorStop(0.55, 'rgba(32, 54, 92, 0.24)');
  grad.addColorStop(1, 'rgba(32, 54, 92, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 64, 64);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9 * METRE, 2.5 * METRE),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  root.add(shadowMesh);

  // --- Twin ski carve tracks (ring buffer of line segments in mountain space) ---
  const MAX_TRACK_SEGS = 900;
  const trackPositions = new Float32Array(MAX_TRACK_SEGS * 6);
  const trackGeom = new THREE.BufferGeometry();
  trackGeom.setAttribute('position', new THREE.BufferAttribute(trackPositions, 3));
  trackGeom.setDrawRange(0, 0);
  const trackMat = new THREE.LineBasicMaterial({
    color: 0x5d82b0,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const trackLines = new THREE.LineSegments(trackGeom, trackMat);
  trackLines.frustumCulled = false;
  root.add(trackLines);
  let trackHead = 0;
  let trackCount = 0;
  const prevSkiPt = { l: null, r: null };

  function clearTracks() {
    trackHead = 0;
    trackCount = 0;
    prevSkiPt.l = null;
    prevSkiPt.r = null;
    trackGeom.setDrawRange(0, 0);
  }

  function pushTrackSeg(side, x, y, z, grounded) {
    if (!grounded) {
      prevSkiPt[side] = null;
      return;
    }
    const prev = prevSkiPt[side];
    if (prev) {
      const dist = Math.hypot(x - prev[0], z - prev[2]);
      if (dist < 0.008) return; // skip tiny duplicates
      if (dist < 0.25) {
        const off = trackHead * 6;
        trackPositions[off] = prev[0];
        trackPositions[off + 1] = prev[1];
        trackPositions[off + 2] = prev[2];
        trackPositions[off + 3] = x;
        trackPositions[off + 4] = y;
        trackPositions[off + 5] = z;
        trackHead = (trackHead + 1) % MAX_TRACK_SEGS;
        if (trackCount < MAX_TRACK_SEGS) trackCount++;
        trackGeom.attributes.position.needsUpdate = true;
        trackGeom.setDrawRange(0, trackCount * 2);
      }
    }
    prevSkiPt[side] = [x, y, z];
  }

  // --- Snow spray particles ---
  const MAX_SPRAY = 220;
  const sprayPos = new Float32Array(MAX_SPRAY * 3);
  const sprayVel = new Float32Array(MAX_SPRAY * 3);
  const sprayLife = new Float32Array(MAX_SPRAY);
  const sprayGeom = new THREE.BufferGeometry();
  sprayGeom.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const sprayMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.75 * METRE,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const sprayPoints = new THREE.Points(sprayGeom, sprayMat);
  sprayPoints.frustumCulled = false;
  root.add(sprayPoints);
  let sprayCursor = 0;

  function clearSpray() {
    sprayLife.fill(0);
    for (let i = 0; i < MAX_SPRAY; i++) {
      sprayPos[i * 3 + 1] = -9999;
    }
    sprayGeom.attributes.position.needsUpdate = true;
  }

  function emitSpray(x, y, z, vx, vy, vz, count) {
    for (let k = 0; k < count; k++) {
      const i = sprayCursor;
      sprayCursor = (sprayCursor + 1) % MAX_SPRAY;
      sprayPos[i * 3] = x + (Math.random() - 0.5) * 0.5 * METRE;
      sprayPos[i * 3 + 1] = y + Math.random() * 0.35 * METRE;
      sprayPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.5 * METRE;
      sprayVel[i * 3] = vx + (Math.random() - 0.5) * 2.8 * METRE;
      sprayVel[i * 3 + 1] = vy + (1.2 + Math.random() * 2.6) * METRE;
      sprayVel[i * 3 + 2] = vz + (Math.random() - 0.5) * 2.8 * METRE;
      sprayLife[i] = 0.28 + Math.random() * 0.34;
    }
  }

  function stepSpray(dt) {
    let any = false;
    for (let i = 0; i < MAX_SPRAY; i++) {
      if (sprayLife[i] <= 0) continue;
      any = true;
      sprayLife[i] -= dt;
      if (sprayLife[i] <= 0) {
        sprayPos[i * 3 + 1] = -9999;
        continue;
      }
      sprayVel[i * 3 + 1] -= 9.81 * METRE * dt;
      sprayVel[i * 3] *= 1 - 1.8 * dt;
      sprayVel[i * 3 + 2] *= 1 - 1.8 * dt;
      sprayPos[i * 3] += sprayVel[i * 3] * dt;
      sprayPos[i * 3 + 1] += sprayVel[i * 3 + 1] * dt;
      sprayPos[i * 3 + 2] += sprayVel[i * 3 + 2] * dt;
    }
    if (any) sprayGeom.attributes.position.needsUpdate = true;
  }

  // --- Local Jolt patch state ---
  let origin = { x: 0, y: 0, z: 0 };
  let skier = null;
  let controller = null;
  let active = false;
  let recentering = false;
  let simAccum = 0;
  let distanceTraveledM = 0;
  let lastMountainPos = null;
  let spawnPoint = { x: 1.676, z: 8.624, heading: null };

  // Build local terrain backed by a pre-sampled, gently smoothed PATCH_N x PATCH_N
  // height grid so Jolt's heightfield and createSnow() agree 100% and sharp
  // mesh-triangle creases on steep faces never spike the ski tips.
  function createLocalTerrain(ox, oy, oz) {
    const N = PATCH_N;
    const step = PATCH_SIZE / (N - 1);
    const rawH = new Float32Array(N * N);
    const groomGrid = new Float32Array(N * N);
    const iceGrid = new Float32Array(N * N);

    for (let iz = 0; iz < N; iz++) {
      const lz = -PATCH_HALF + iz * step;
      const mz = oz + lz * METRE;
      for (let ix = 0; ix < N; ix++) {
        const lx = -PATCH_HALF + ix * step;
        const mx = ox + lx * METRE;
        const k = iz * N + ix;
        const { y, onRamp } = visualSurfaceAt(mx, mz);
        const gw = onRamp ? 1 : groomWeightAt(mx, mz);
        const isIce = (!onRamp && gw < 0.3 && inIce(mx, mz, chuteSite)) ? 1 : 0;
        groomGrid[k] = gw;
        iceGrid[k] = isIce;
        const depth = isIce ? 0 : (1 - gw) * MOUNTAIN_POWDER.depth;
        rawH[k] = (y - oy) / METRE - depth;
      }
    }

    // One light separable [1, 2, 1] / 4 binomial pass removes facet creases while
    // keeping rollers, chutes, moguls, and kicker lips crisp.
    const tmpH = new Float32Array(N * N);
    const heightGrid = new Float32Array(N * N);
    for (let iz = 0; iz < N; iz++) {
      const row = iz * N;
      tmpH[row] = rawH[row];
      tmpH[row + N - 1] = rawH[row + N - 1];
      for (let ix = 1; ix < N - 1; ix++) {
        tmpH[row + ix] = 0.25 * rawH[row + ix - 1] + 0.5 * rawH[row + ix] + 0.25 * rawH[row + ix + 1];
      }
    }
    for (let ix = 0; ix < N; ix++) {
      heightGrid[ix] = tmpH[ix];
      heightGrid[(N - 1) * N + ix] = tmpH[(N - 1) * N + ix];
      for (let iz = 1; iz < N - 1; iz++) {
        heightGrid[iz * N + ix] = 0.25 * tmpH[(iz - 1) * N + ix] + 0.5 * tmpH[iz * N + ix] + 0.25 * tmpH[(iz + 1) * N + ix];
      }
    }

    function sampleGrid(grid, lx, lz) {
      const u = clamp((lx + PATCH_HALF) / step, 0, N - 1.0001);
      const v = clamp((lz + PATCH_HALF) / step, 0, N - 1.0001);
      const i = u | 0;
      const j = v | 0;
      const fu = u - i;
      const fv = v - j;
      const row = j * N + i;
      const a = grid[row];
      const b = grid[row + 1];
      const c = grid[row + N];
      const d = grid[row + N + 1];
      return lerp(lerp(a, b, fu), lerp(c, d, fu), fv);
    }

    function snowTypeAt(lx, lz) {
      const iceW = sampleGrid(iceGrid, lx, lz);
      if (iceW > 0.5) return SNOW.ice;
      const groomW = sampleGrid(groomGrid, lx, lz);
      if (groomW >= 0.96) return SNOW.hardpack;
      return blendSnow(MOUNTAIN_POWDER, SNOW.hardpack, groomW);
    }

    function heightAt(lx, lz) {
      return sampleGrid(heightGrid, lx, lz);
    }

    function normalAt(lx, lz) {
      const e = step;
      const hx = (heightAt(lx + e, lz) - heightAt(lx - e, lz)) / (2 * e);
      const hz = (heightAt(lx, lz + e) - heightAt(lx, lz - e)) / (2 * e);
      return unit([-hx, 1, -hz]);
    }

    return { heightAt, normalAt, snowTypeAt };
  }

  // Add static Jolt capsule tree trunks from mountain groves inside this patch.
  function populateTreeColliders(world, ox, oy, oz) {
    const pad = PATCH_HALF * METRE + 0.1;
    const nearby = [];
    for (const group of groves.values()) {
      for (let i = 0; i < group.length; i++) {
        const t = group[i];
        const dx = t.x - ox;
        const dz = t.z - oz;
        if (Math.abs(dx) > pad || Math.abs(dz) > pad) continue;
        nearby.push({ t, d2: dx * dx + dz * dz });
      }
    }
    if (nearby.length > 320) {
      nearby.sort((a, b) => a.d2 - b.d2);
      nearby.length = 320;
    }
    for (let i = 0; i < nearby.length; i++) {
      const t = nearby[i].t;
      const lx = (t.x - ox) / METRE;
      const lz = (t.z - oz) / METRE;
      const groundY = (t.y - oy) / METRE;
      const hM = Math.max(3.5, (t.h / METRE) * 0.55);
      const radiusM = clamp((t.h * 0.065) / METRE, 0.24, 0.55);
      const halfH = Math.max(0.8, hM * 0.5 - radiusM);
      world.body({
        name: `tree_${i}`,
        motion: 'static',
        layer: 0,
        position: [lx, groundY + halfH + radiusM * 0.3, lz],
        shapes: [{ capsule: { halfHeight: halfH, radius: radiusM } }],
        friction: 0.4,
        restitution: 0.15,
      });
    }
  }

  // Compute downhill slope heading at (mx, mz) from terrain gradient (or radial outward).
  function downhillHeadingAt(mx, mz) {
    const e = 0.04;
    const gx = visualSurfaceAt(mx - e, mz).y - visualSurfaceAt(mx + e, mz).y;
    const gz = visualSurfaceAt(mx, mz - e).y - visualSurfaceAt(mx, mz + e).y;
    if (Math.hypot(gx, gz) > 1e-4) return Math.atan2(gx, gz);
    return Math.atan2(mx, mz);
  }

  async function buildPatch({ ox, oz, heading, startOffsetL = [0, 0], initialSpeed = 4.5, carryState = null }) {
    const { y: oy } = visualSurfaceAt(ox, oz);
    const terrain = createLocalTerrain(ox, oy, oz);

    const skiSpec = snowSki('allMountain');
    const snow = createSnow({ terrain, skis: [skiSpec, skiSpec] });
    const startSt = terrain.snowTypeAt(startOffsetL[0], startOffsetL[1]);
    const startVisY = terrain.heightAt(startOffsetL[0], startOffsetL[1]) + (startSt.depth || 0);
    const nStart = terrain.normalAt(startOffsetL[0], startOffsetL[1]);
    const spawnPos = [startOffsetL[0], startVisY + FOOT_DROP / Math.max(0.55, nStart[1]) + 0.04, startOffsetL[1]];

    const nextSkier = await createSkierBody({
      terrain,
      snow,
      din: 12,
      bindingHoldTime: 0.22,
      heading,
      position: spawnPos,
      maxBodies: 512,
      terrainBox: {
        x0: -PATCH_HALF,
        z0: -PATCH_HALF,
        sizeX: PATCH_SIZE,
        sizeZ: PATCH_SIZE,
        n: PATCH_N,
      },
    });

    populateTreeColliders(nextSkier.world, ox, oy, oz);

    const nextCtrl = createSkiController({
      skier: nextSkier,
      terrain,
      maxLeanDeg: 32,
      maxBalanceTorque: 680,
      driftAssist: 1.05,
    });

    if (carryState) {
      // Seamless rolling-window transfer: preserve every body's exact pose & velocity.
      const shiftX = (carryState.ox - ox) / METRE;
      const shiftY = (carryState.oy - oy) / METRE;
      const shiftZ = (carryState.oz - oz) / METRE;
      for (const seg of SEGMENTS) {
        const saved = carryState.segments[seg.name];
        const b = nextSkier.bodies[seg.name];
        b.setTransform(
          [saved.pos[0] + shiftX, saved.pos[1] + shiftY, saved.pos[2] + shiftZ],
          saved.rot,
        );
        b.setVelocity(saved.vel, saved.angVel);
      }
      for (const name in nextSkier.joints) nextSkier.joints[name].resetWarmStart();
      if (carryState.bindings.l) nextSkier.releaseBinding('l', 'carry');
      if (carryState.bindings.r) nextSkier.releaseBinding('r', 'carry');
      if (carryState.wipedOut) nextCtrl.triggerWipeout(carryState.wipeoutReason || 'wipeout', false);
      nextCtrl.updatePose(carryState.lastInput || { left: 0, right: 0 }, 1 / 60);
    } else {
      // Align initial body frame with slope pitch along heading and give a gentle push.
      const n = terrain.normalAt(startOffsetL[0], startOffsetL[1]);
      const fwdHoriz = [Math.sin(heading), 0, Math.cos(heading)];
      let fwdSlope = sub(fwdHoriz, scale(n, dot(fwdHoriz, n)));
      fwdSlope = len(fwdSlope) > 0.1 ? unit(fwdSlope) : fwdHoriz;
      const leftGrav = unit(cross([0, 1, 0], fwdSlope));
      const upGrav = unit(cross(fwdSlope, leftGrav));
      const qInit = qbasis(leftGrav, upGrav, fwdSlope);
      const vInit = scale(fwdSlope, initialSpeed);
      nextSkier.placeAll(spawnPos, qInit, vInit);
      nextCtrl.updatePose({ left: 0, right: 0 }, 1 / 60);
    }

    if (skier) skier.destroy();
    origin = { x: ox, y: oy, z: oz };
    skier = nextSkier;
    controller = nextCtrl;
    simAccum = 0;
  }

  let lastInput = { left: 0, right: 0 };

  async function spawn(mx, mz, opts = {}) {
    recentering = true;
    try {
      const heading = Number.isFinite(opts.heading) ? opts.heading : downhillHeadingAt(mx, mz);
      spawnPoint = { x: mx, z: mz, heading };
      // Shift patch center slightly downhill of spawn so the skier gets ~100 m before recentering.
      const leadM = 28;
      const ox = mx + Math.sin(heading) * leadM * METRE;
      const oz = mz + Math.cos(heading) * leadM * METRE;
      const lx0 = (mx - ox) / METRE;
      const lz0 = (mz - oz) / METRE;
      clearTracks();
      clearSpray();
      distanceTraveledM = 0;
      lastMountainPos = [mx, visualSurfaceAt(mx, mz).y, mz];
      await buildPatch({
        ox,
        oz,
        heading,
        startOffsetL: [lx0, lz0],
        initialSpeed: opts.speed ?? 4.8,
      });
      active = true;
      root.visible = true;
      syncVisuals();
    } finally {
      recentering = false;
    }
  }

  async function restart() {
    await spawn(spawnPoint.x, spawnPoint.z, { heading: spawnPoint.heading });
  }

  async function standUp() {
    if (!skier) return;
    const pos = worldPosition();
    const heading = downhillHeadingAt(pos.x, pos.z);
    await spawn(pos.x, pos.z, { heading, speed: 3.5 });
  }

  async function maybeRecenter() {
    if (recentering || !skier || !controller) return;
    const p = skier.bodies.pelvis.position();
    const dist = Math.hypot(p[0], p[2]);
    const limit = controller.isWipedOut() ? 66 : RECENTER_DIST;
    if (dist < limit) return;

    recentering = true;
    try {
      const mx = origin.x + p[0] * METRE;
      const mz = origin.z + p[2] * METRE;
      const v = skier.bodies.pelvis.velocity();
      const vHoriz = Math.hypot(v[0], v[2]);
      const dirX = vHoriz > 1 ? v[0] / vHoriz : Math.sin(downhillHeadingAt(mx, mz));
      const dirZ = vHoriz > 1 ? v[2] / vHoriz : Math.cos(downhillHeadingAt(mx, mz));
      const leadM = 28;
      const ox = mx + dirX * leadM * METRE;
      const oz = mz + dirZ * leadM * METRE;
      const heading = Math.atan2(dirX, dirZ);

      const segments = {};
      for (const seg of SEGMENTS) {
        const b = skier.bodies[seg.name];
        segments[seg.name] = {
          pos: b.position(),
          rot: b.rotation(),
          vel: b.velocity(),
          angVel: b.angularVelocity(),
        };
      }
      const carryState = {
        ox: origin.x,
        oy: origin.y,
        oz: origin.z,
        segments,
        bindings: {
          l: skier.bindings.l.released,
          r: skier.bindings.r.released,
        },
        wipedOut: controller.isWipedOut(),
        wipeoutReason: controller.telemetry.wipeoutReason,
        lastInput,
      };
      await buildPatch({ ox, oz, heading, carryState });
    } finally {
      recentering = false;
    }
  }

  function worldPosition() {
    if (!skier) return { x: spawnPoint.x, y: visualSurfaceAt(spawnPoint.x, spawnPoint.z).y, z: spawnPoint.z };
    const p = skier.bodies.pelvis.position();
    return {
      x: origin.x + p[0] * METRE,
      y: origin.y + p[1] * METRE,
      z: origin.z + p[2] * METRE,
    };
  }

  function syncVisuals() {
    if (!skier) return;
    // Update box skier rig (rig.group sits at patch origin scaled by METRE).
    rig.group.position.set(origin.x, origin.y, origin.z);
    rig.pose({ joints: skier.joints17() });

    const snowOut = skier.lastSnow();
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 'l' : 'r';
      const body = skier.bodies[`${s}ski`];
      const mesh = skiMeshes[s];
      const p = body.position();
      const q = body.rotation();
      const mx = origin.x + p[0] * METRE;
      const my = origin.y + p[1] * METRE;
      const mz = origin.z + p[2] * METRE;
      mesh.position.set(mx, my, mz);
      mesh.quaternion.set(q[0], q[1], q[2], q[3]);
      mesh.material = skier.bindings[s].released ? skiMatReleased : skiMatAttached;

      const load = snowOut && !skier.bindings[s].released ? snowOut[i].load : 0;
      const surf = visualSurfaceAt(mx, mz).y;
      pushTrackSeg(s, mx, surf + 0.0018, mz, load > 35);
    }

    // Ground contact shadow right under pelvis.
    const wp = worldPosition();
    const surfY = visualSurfaceAt(wp.x, wp.z).y;
    const heightAboveM = Math.max(0, (wp.y - surfY) / METRE - 0.85);
    const fade = clamp(1 - heightAboveM / 6, 0.15, 1);
    shadowMesh.position.set(wp.x, surfY + 0.0016, wp.z);
    const sc = 1 + heightAboveM * 0.18;
    shadowMesh.scale.set(sc, sc, 1);
    shadowMesh.material.opacity = fade;

    // Emit snow spray when carving / drifting / skiing powder.
    if (controller && !controller.isWipedOut()) {
      const tel = controller.telemetry;
      if (!tel.airborne && tel.speed > 3.5 && tel.snowLoad > 120) {
        const driftFactor = clamp(Math.abs(tel.driftAngleDeg) / 28, 0, 1);
        const powBonus = tel.snowType === 'powder' ? 0.55 : 0;
        const intensity = clamp(driftFactor * 0.85 + powBonus, 0, 1.2) * clamp(tel.speed / 12, 0.25, 1.2);
        if (intensity > 0.18 && Math.random() < intensity * 0.9) {
          const outside = tel.steer >= 0 ? 'l' : 'r';
          const sp = skier.bodies[`${outside}ski`].position();
          const sv = skier.bodies[`${outside}ski`].velocity();
          const smx = origin.x + sp[0] * METRE;
          const smz = origin.z + sp[2] * METRE;
          const smy = visualSurfaceAt(smx, smz).y + 0.005;
          emitSpray(
            smx, smy, smz,
            sv[0] * METRE * 0.35,
            (1.0 + intensity * 2.5) * METRE,
            sv[2] * METRE * 0.35,
            tel.snowType === 'powder' ? 3 : 2,
          );
        }
      }
    }
  }

  function step(dtSec, input) {
    if (!active || !skier || !controller) return;
    lastInput = input;
    const dt = Math.min(dtSec, 0.05);
    stepSpray(dt);

    if (recentering) return;

    controller.updatePose(input, dt);
    simAccum += dt;
    let steps = 0;
    const maxSteps = 24;
    while (simAccum >= DT_SUB && steps < maxSteps) {
      controller.preSubstep(DT_SUB);
      skier.stepSubstep(DT_SUB);
      simAccum -= DT_SUB;
      steps++;
    }
    if (steps === maxSteps) simAccum = 0;

    const wp = worldPosition();
    if (lastMountainPos) {
      const dm = Math.hypot(wp.x - lastMountainPos[0], wp.z - lastMountainPos[2]) / METRE;
      if (dm < 20) distanceTraveledM += dm;
    }
    lastMountainPos = [wp.x, wp.y, wp.z];

    syncVisuals();
    maybeRecenter();
  }

  function setVisible(on) {
    root.visible = !!on && active;
  }

  function destroy() {
    active = false;
    if (skier) {
      skier.destroy();
      skier = null;
    }
    scene.remove(root);
    trackGeom.dispose();
    trackMat.dispose();
    sprayGeom.dispose();
    sprayMat.dispose();
    shadowTex.dispose();
    skiMatAttached.dispose();
    skiMatReleased.dispose();
  }

  return {
    spawn,
    restart,
    standUp,
    step,
    worldPosition,
    setVisible,
    destroy,
    telemetry: () => controller ? controller.telemetry : null,
    distanceM: () => distanceTraveledM,
    isActive: () => active,
    isWipedOut: () => controller ? controller.isWipedOut() : false,
  };
}
