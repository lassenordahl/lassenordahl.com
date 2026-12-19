// Playable physics skier on the procedural snow mountain.
//
// Bridges:
//   - Jolt 13-segment active ragdoll driven by the real Ligety/Eder pose library
//   - Two-layer Bekker/Mossner ski-snow contact physics (snow/index.mjs)
//   - Persistent writable 3D snowpack deformation field (snowfield.mjs) feeding
//     both the mountain shader (carved trenches, dark recessed troughs, raised
//     sunlit berms) and physics track read-back
//   - Exact unsmoothed terrain height matching visual surface(mx, mz) + kickers
//     + static tree trunk colliders.

import * as THREE from 'three';
import { winter } from './winter.mjs';
import { inIce } from './chute.mjs';
import { createSnowfield } from './snowfield.mjs';
import { createSnowTracks3D } from './snowtracks3d.mjs';
import { createSkierBody, SEGMENTS } from '../skier/physics/body/index.mjs';
import { createSkiController } from '../skier/physics/body/controller.mjs';
import { LENGTHS } from '../skier/pose/skeleton.mjs';
import { createSnow, SNOW } from '../skier/physics/snow/index.mjs';
import { snowSki } from '../skier/ski/index.mjs';
import { skiGeometry } from '../skier/ski/mesh-three.mjs';
import { createSkier } from '../skier/rig.mjs';
import {
  clamp, lerp, sub, scale, dot, cross, len, unit, qbasis,
} from '../skier/physics/body/math.mjs';

export const METRE = 0.075; // stylized alpine scale so the 1.8 m skier reads clearly against gates, trees & cam distance 11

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

// Real snow/types.mjs-compatible snowpack layers for the mountain:
// - Groomed runs have a thin compressible top crust (0.06 m) over firm corduroy
//   so skis press into the surface and carve crisp twin 3D trenches.
// - Off-piste powder is genuinely deep (0.44 m) compressible Bekker snow where
//   skis sink 16-26 cm, plough snow aside into raised berms, and feel real drag.
const MOUNTAIN_GROOMED = {
  name: 'hardpack',
  H: 0.08, S: 0.16,
  k: 220, n: 1.3,
  rho0: 420, rhoF: 800,
  depth: 0.06,
  mu0: 0.04, muV: 0.01, muT: 0.2, muS: 0.1,
  cD: 2, temperature: -5,
};

const MOUNTAIN_POWDER = {
  name: 'powder',
  H: null, S: null,
  k: 30, n: 1.6,
  rho0: 110, rhoF: 500,
  depth: 0.44,
  mu0: 0.06, muV: 0.02, muT: 0.2, muS: 0.1,
  cD: 2, temperature: -8,
};

// Blend two real snow/types.mjs presets cleanly (preserving Bekker k/n & Mössner H/S).
function blendSnow(a, b, t) {
  if (t <= 0.01) return a;
  if (t >= 0.99) return b;
  const lerpOpt = (u, v) => {
    if (u == null && v == null) return null;
    if (u == null) return v * t;
    if (v == null) return u * (1 - t);
    return lerp(u, v, t);
  };
  return {
    name: t > 0.55 ? b.name : a.name,
    H: lerpOpt(a.H, b.H),
    S: lerpOpt(a.S, b.S),
    k: lerpOpt(a.k, b.k),
    n: lerpOpt(a.n, b.n),
    rho0: lerp(a.rho0, b.rho0, t),
    rhoF: lerp(a.rhoF, b.rhoF, t),
    depth: lerp(a.depth, b.depth, t),
    mu0: lerp(a.mu0, b.mu0, t),
    muV: lerp(a.muV, b.muV, t),
    muT: lerp(a.muT, b.muT, t),
    muS: lerp(a.muS, b.muS, t),
    cD: lerp(a.cD, b.cD, t),
    temperature: lerp(a.temperature, b.temperature, t),
  };
}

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

export function createMountainSkier({
  scene,
  renderer,
  ground,
  axis,
  surface,
  groves,
  runs,
  links,
  ramps,
  library = null,
  seed = 178,
}) {
  const outer = winter(seed);
  const chuteSite = seed === 178 ? undefined : outer.sites.find((p) => p.id === 3);
  const groomWeightAt = buildRunLookup(runs, links);
  const axisMin = axis[0];
  const axisMax = axis[axis.length - 1];

  // --- Persistent snowpack physics field + real 3D extruded dual-ski tracks ---
  const snowfield = createSnowfield();
  const tracks3d = createSnowTracks3D(scene);
  if (ground?.material?.uniforms?.trackMap) {
    ground.material.uniforms.trackMap.value = snowfield.texture;
    ground.material.uniforms.trackFrame.value = snowfield.frame;
  }

  function visualSurfaceAt(mx, mz) {
    const inside = mx >= axisMin && mx < axisMax && mz >= axisMin && mz < axisMax;
    const baseY = inside ? surface(mx, mz) : outer(mx, mz);
    return rampHeightAt(mx, mz, baseY, ramps);
  }
  const surfaceYOnly = (mx, mz) => visualSurfaceAt(mx, mz).y;

  // --- Visual meshes (1.8 m box skier scaled by METRE) ---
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
  const skiGeom = skiGeometry('slalom');
  skiGeom.rotateY(-Math.PI / 2); // align ski +x forward to Jolt body +z forward
  const skiMeshes = {
    l: new THREE.Mesh(skiGeom, skiMatAttached),
    r: new THREE.Mesh(skiGeom, skiMatAttached),
  };
  skiMeshes.l.scale.setScalar(METRE);
  skiMeshes.r.scale.setScalar(METRE);
  root.add(skiMeshes.l, skiMeshes.r);

  // Soft ground contact shadow under the skier so airborne jumps read clearly.
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sctx = shadowCanvas.getContext('2d');
  const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(32, 54, 92, 0.52)');
  grad.addColorStop(0.55, 'rgba(32, 54, 92, 0.22)');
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

  // --- Soft circular snow-puff spray particles ---
  const sprayTex = (() => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(16, 16, 1, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.55, 'rgba(244,249,255,0.52)');
    grad.addColorStop(1, 'rgba(235,244,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  })();
  const MAX_SPRAY = 260;
  const sprayPos = new Float32Array(MAX_SPRAY * 3);
  const sprayVel = new Float32Array(MAX_SPRAY * 3);
  const sprayLife = new Float32Array(MAX_SPRAY);
  const sprayGeom = new THREE.BufferGeometry();
  sprayGeom.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const sprayMat = new THREE.PointsMaterial({
    color: 0xffffff,
    map: sprayTex,
    size: 0.72 * METRE,
    transparent: true,
    opacity: 0.62,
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
      sprayPos[i * 3] = x + (Math.random() - 0.5) * 0.6 * METRE;
      sprayPos[i * 3 + 1] = y + Math.random() * 0.4 * METRE;
      sprayPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.6 * METRE;
      sprayVel[i * 3] = vx + (Math.random() - 0.5) * 3.4 * METRE;
      sprayVel[i * 3 + 1] = vy + (1.5 + Math.random() * 3.2) * METRE;
      sprayVel[i * 3 + 2] = vz + (Math.random() - 0.5) * 3.4 * METRE;
      sprayLife[i] = 0.34 + Math.random() * 0.42;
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
      sprayVel[i * 3] *= 1 - 1.6 * dt;
      sprayVel[i * 3 + 2] *= 1 - 1.6 * dt;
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

  // Build local terrain with EXACT unsmoothed base height matching visual surface(mx, mz)
  // minus soft snow depth (zero visual floating gap!), smooth wider-stencil normals,
  // and live track compaction read-back from snowfield.sample().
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
        const depth = isIce ? 0 : lerp(MOUNTAIN_POWDER.depth, MOUNTAIN_GROOMED.depth, gw);
        rawH[k] = (y - oy) / METRE - depth;
      }
    }

    // Light [0.15, 0.70, 0.15] crease filter removes sharp triangle edges (< 1 cm shift)
    // so skis stay flush with visual snow without bouncing off facet seams.
    const tmpH = new Float32Array(N * N);
    const heightGrid = new Float32Array(N * N);
    for (let iz = 0; iz < N; iz++) {
      const row = iz * N;
      tmpH[row] = rawH[row];
      tmpH[row + N - 1] = rawH[row + N - 1];
      for (let ix = 1; ix < N - 1; ix++) {
        tmpH[row + ix] = 0.15 * rawH[row + ix - 1] + 0.70 * rawH[row + ix] + 0.15 * rawH[row + ix + 1];
      }
    }
    for (let ix = 0; ix < N; ix++) {
      heightGrid[ix] = tmpH[ix];
      heightGrid[(N - 1) * N + ix] = tmpH[(N - 1) * N + ix];
      for (let iz = 1; iz < N - 1; iz++) {
        heightGrid[iz * N + ix] = 0.15 * tmpH[(iz - 1) * N + ix] + 0.70 * tmpH[iz * N + ix] + 0.15 * tmpH[(iz + 1) * N + ix];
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
      const base = groomW >= 0.96
        ? MOUNTAIN_GROOMED
        : blendSnow(MOUNTAIN_POWDER, MOUNTAIN_GROOMED, groomW);

      // Physics read-back from persistent snowfield: riding over an already-carved
      // compacted track gives firmer Bekker support and less remaining uncompressed sink.
      const mx = ox + lx * METRE;
      const mz = oz + lz * METRE;
      const sf = snowfield.sample(mx, mz);
      if (sf.compaction > 0.08 && base.depth > 0.02 && base.k != null) {
        const comp = sf.compaction;
        return {
          ...base,
          k: base.k * (1 + 2.0 * comp),
          depth: Math.max(0.02, base.depth * (1 - 0.45 * comp)),
          mu0: Math.max(0.035, base.mu0 * (1 - 0.15 * comp)),
        };
      }
      return base;
    }

    function heightAt(lx, lz) {
      return sampleGrid(heightGrid, lx, lz);
    }

    // Wider 1.5-cell stencil keeps slope normals smooth over mesh triangles
    // without lifting or lowering the contact surface away from visual snow.
    function normalAt(lx, lz) {
      const e = step * 1.5;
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

    const skiSpec = snowSki('slalom');
    const snow = createSnow({ terrain, skis: [skiSpec, skiSpec] });
    const startSt = terrain.snowTypeAt(startOffsetL[0], startOffsetL[1]);
    const startVisY = terrain.heightAt(startOffsetL[0], startOffsetL[1]) + (startSt.depth || 0);
    const nStart = terrain.normalAt(startOffsetL[0], startOffsetL[1]);
    // Place skis right on the snow top (minimal 2 cm clearance so he immediately sinks into soft snow)
    const spawnPos = [startOffsetL[0], startVisY + FOOT_DROP / Math.max(0.55, nStart[1]) + 0.02, startOffsetL[1]];

    const nextSkier = await createSkierBody({
      terrain,
      snow,
      din: 12,
      bindingHoldTime: 0.25,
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
    // Lock bindings against spurious roller spikes during clean carving;
    // real tree/slam crashes still pop both bindings via triggerWipeout(..., true).
    nextSkier.setLockBindings(true);

    populateTreeColliders(nextSkier.world, ox, oy, oz);

    const nextCtrl = createSkiController({
      skier: nextSkier,
      terrain,
      library,
      maxLeanDeg: 28,
      maxBalanceTorque: 850,
      driftAssist: 1.05,
    });

    if (carryState) {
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
      const leadM = 28;
      const ox = mx + Math.sin(heading) * leadM * METRE;
      const oz = mz + Math.cos(heading) * leadM * METRE;
      const lx0 = (mx - ox) / METRE;
      const lz0 = (mz - oz) / METRE;
      if (opts.clearTracks !== false) {
        snowfield.clear(mx, mz);
        tracks3d.clear();
      } else {
        snowfield.resetStrokes();
        snowfield.recenter(mx, mz);
        tracks3d.breakAll();
      }
      snowfield.flush(renderer);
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
      tracks3d.group.visible = true;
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
    // Keep the crash tracks you just left behind when standing back up!
    await spawn(pos.x, pos.z, { heading, speed: 3.5, clearTracks: false });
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

  function stampSnowpack() {
    if (!skier) return;
    const wp = worldPosition();
    snowfield.recenter(wp.x, wp.z);

    // 1. Stamp real per-station ski contact into both physics snowfield & 3D dual-rail track ribbons
    const snowOut = skier.lastSnow();
    const tel = controller ? controller.telemetry : null;
    const inPowder = tel && tel.snowType === 'powder';
    if (snowOut) {
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? 'l' : 'r';
        const out = snowOut[i];
        const b = skier.bodies[`${s}ski`];
        const bp = b.position();
        const bv = b.velocity();
        const mx = origin.x + bp[0] * METRE;
        const mz = origin.z + bp[2] * METRE;

        if (skier.bindings[s].released) {
          snowfield.stampSki(i, null, origin, METRE);
          tracks3d.ribbons[s].breakStroke();
          const my = origin.y + bp[1] * METRE;
          const surfY = visualSurfaceAt(mx, mz).y;
          const depthM = (surfY - my) / METRE + 0.08;
          snowfield.stampBody(`free_${s}ski`, mx, mz, 0.14, depthM, METRE, depthM > 0.01);
        } else {
          snowfield.stampSki(i, out, origin, METRE);
          const grounded = out && out.contacts > 0 && out.load > 20;
          if (grounded) {
            const vHoriz = Math.hypot(bv[0], bv[2]);
            const dirX = vHoriz > 0.4 ? bv[0] / vHoriz : Math.sin(spawnPoint.heading || 0);
            const dirZ = vHoriz > 0.4 ? bv[2] / vHoriz : Math.cos(spawnPoint.heading || 0);
            const sink = out.sinkDepth || 0;
            const skidFrac = clamp(Math.abs(out.lateralSpeed || 0) / 5.0, 0, 1);
            const pushSide = (out.lateralSpeed || 0) >= 0 ? 1 : -1;
            // Two distinct, slight 3D ski grooves on hardpack; deeper pushed-up 3D snow berms in powder/skids!
            const halfGroove = inPowder
              ? (0.0040 + sink * 0.006 + skidFrac * 0.0020)
              : (0.0026 + skidFrac * 0.0014);
            const bigBerm = (inPowder ? 0.012 + sink * 0.028 : 0.0055) + skidFrac * 0.012;
            const smallBerm = inPowder ? 0.0055 + sink * 0.012 : 0.0024;
            const depthVis = clamp(
              (inPowder ? 0.52 + sink * 1.1 : 0.36) + skidFrac * 0.24 + clamp(out.load / 900, 0, 0.16),
              0.30,
              0.85,
            );
            // +side in snowtracks3d is left of travel; push bigger 3D snow berm to outside of turn
            const bermOut = pushSide < 0 ? bigBerm : smallBerm;
            const bermIn = pushSide > 0 ? bigBerm : smallBerm;
            tracks3d.ribbons[s].addPoint(mx, mz, dirX, dirZ, surfaceYOnly, {
              halfGroove,
              bermOut,
              bermIn,
              depth: depthVis,
              alphaScale: inPowder ? 0.92 : 0.84,
            });
          } else {
            tracks3d.ribbons[s].breakStroke();
          }
        }
      }
    }

    // 2. Stamp ragdoll body crash furrow whenever torso/pelvis/head plough snow
    const wiped = controller && controller.isWipedOut();
    if (wiped) {
      const tb = skier.bodies.torso;
      const tp = tb.com();
      const tv = tb.velocity();
      const mx = origin.x + tp[0] * METRE;
      const mz = origin.z + tp[2] * METRE;
      const my = origin.y + tp[1] * METRE;
      const surfY = visualSurfaceAt(mx, mz).y;
      const depthM = (surfY - my) / METRE + 0.28;
      if (depthM > 0.02 && Math.hypot(tv[0], tv[2]) > 0.5) {
        tracks3d.ribbons.crash.addPoint(mx, mz, tv[0], tv[2], surfaceYOnly, {
          halfGroove: 0.022,
          bermOut: 0.016,
          bermIn: 0.016,
          depth: 0.68,
          alphaScale: 0.85,
        });
      } else {
        tracks3d.ribbons.crash.breakStroke();
      }
    } else {
      tracks3d.ribbons.crash.breakStroke();
    }
    for (const part of ['pelvis', 'torso', 'head']) {
      const b = skier.bodies[part];
      const bp = b.com();
      const mx = origin.x + bp[0] * METRE;
      const mz = origin.z + bp[2] * METRE;
      const my = origin.y + bp[1] * METRE;
      const surfY = visualSurfaceAt(mx, mz).y;
      const radiusM = part === 'head' ? 0.16 : 0.28;
      const depthM = (surfY - my) / METRE + radiusM;
      snowfield.stampBody(part, mx, mz, radiusM * 1.15, depthM, METRE, wiped && depthM > 0.02);
    }

    snowfield.flush(renderer);
  }

  function syncVisuals() {
    if (!skier) return;
    // Update box skier rig with settled: true so boots/limbs match exact Jolt skeleton!
    rig.group.position.set(origin.x, origin.y, origin.z);
    rig.pose({ joints: skier.joints17() }, { settled: true });

    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 'l' : 'r';
      const body = skier.bodies[`${s}ski`];
      const mesh = skiMeshes[s];
      const p = body.position();
      const q = body.rotation();
      mesh.position.set(
        origin.x + p[0] * METRE,
        origin.y + p[1] * METRE,
        origin.z + p[2] * METRE,
      );
      mesh.quaternion.set(q[0], q[1], q[2], q[3]);
      mesh.material = skier.bindings[s].released ? skiMatReleased : skiMatAttached;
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

    // Emit snow spray rooster-tail proportional to carve drift & deep powder ploughing.
    if (controller && !controller.isWipedOut()) {
      const tel = controller.telemetry;
      if (!tel.airborne && tel.speed > 3.2 && tel.snowLoad > 100) {
        const driftFactor = clamp(Math.abs(tel.driftAngleDeg) / 24, 0, 1.1);
        const powBonus = tel.snowType === 'powder' ? 0.65 : 0.12;
        const intensity = clamp(driftFactor * 0.9 + powBonus, 0, 1.4) * clamp(tel.speed / 11, 0.3, 1.3);
        if (intensity > 0.18 && Math.random() < Math.min(1, intensity * 0.95)) {
          const outside = tel.steer >= 0 ? 'l' : 'r';
          const sp = skier.bodies[`${outside}ski`].position();
          const sv = skier.bodies[`${outside}ski`].velocity();
          const smx = origin.x + sp[0] * METRE;
          const smz = origin.z + sp[2] * METRE;
          const smy = visualSurfaceAt(smx, smz).y + 0.006;
          emitSpray(
            smx, smy, smz,
            sv[0] * METRE * 0.32,
            (1.2 + intensity * 3.0) * METRE,
            sv[2] * METRE * 0.32,
            tel.snowType === 'powder' ? 4 : 2,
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

    stampSnowpack();
    syncVisuals();
    maybeRecenter();
  }

  function setVisible(on) {
    root.visible = !!on && active;
    tracks3d.group.visible = !!on && active;
  }

  function destroy() {
    active = false;
    if (skier) {
      skier.destroy();
      skier = null;
    }
    snowfield.dispose();
    tracks3d.dispose();
    scene.remove(root);
    sprayTex.dispose();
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
    snowfield,
    telemetry: () => (controller ? controller.telemetry : null),
    distanceM: () => distanceTraveledM,
    isActive: () => active,
    isWipedOut: () => (controller ? controller.isWipedOut() : false),
  };
}
