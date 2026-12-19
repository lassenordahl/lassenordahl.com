// The playable skier on the mountain.
//
// Riding is the authored rider model (../skier/ride/rider.mjs): it owns speed,
// turning, air and landings, and the body is drawn from the pose library
// (../skier/ride/animate.mjs) with both skis parallel and both feet on the
// snow. Only when the rider says "crashed" does the Jolt ragdoll
// (../skier/physics/body/) take over, seeded from the pose the skier was in.
//
// Two unit systems meet here. The rider and the ragdoll work in the skier's
// metres; the mountain draws one of those metres as METRE of its own units.
// Rider positions are global (mountain xz / METRE); the ragdoll lives in a
// small heightfield patch that follows the skier around.

import * as THREE from 'three';
import { winter } from './winter.mjs';
import { inIce } from './chute.mjs';
import { createSnowfield } from './snowfield.mjs';
import { bakePowder } from './powder.mjs';
import { solidGrid } from './solids.mjs';
import { createSkierBody, SEGMENTS } from '../skier/physics/body/index.mjs';
import { LUMBAR_Y } from '../skier/physics/body/pose-map.mjs';
import { createSnow, SNOW } from '../skier/physics/snow/index.mjs';
import { snowSki } from '../skier/ski/index.mjs';
import { skiGeometry } from '../skier/ski/mesh-three.mjs';
import { createSkier } from '../skier/rig.mjs';
import { paintedMaterial, skiMaterial, skiWithArt } from '../skier/paint.mjs';
import { createRider } from '../skier/ride/rider.mjs';
import { createAnimator, ANKLE_HEIGHT } from '../skier/ride/animate.mjs';
import { feelDefaults } from '../skier/ride/feel.mjs';
import { SKIS, SKI_IDS, DEFAULT_SKI } from '../skier/ride/skis.mjs';
import {
  clamp, lerp, add, sub, scale, dot, cross, len, unit, qbasis, qrot,
} from '../skier/physics/body/math.mjs';

// A 1.8 m skier is 0.135 mountain units tall, so an average mature spruce
// (0.34 units) stands about 4.5 m. The rider's speeds are in these metres.
export const METRE = 0.075;
const M = METRE;

const PATCH_SIZE = 96; // ragdoll heightfield, metres across
const PATCH_HALF = PATCH_SIZE * 0.5;
const PATCH_N = 96; // 1 m grid
const RECENTER_DIST = 26; // metres from the patch centre before it is rebuilt around the skier
const DT_SUB = 1 / 480;
const GROOMED_DEPTH = 0.03; // loose snow left on a groomed run, metres
const BODY_HEIGHT = 0.85; // pelvis above the feet, for the camera and the air pivot
const BOOT_AHEAD = 0.06; // boot centre ahead of the ankle
const SAPLING = 2.4; // trees shorter than this (metres) are skied through, not hit
const SKI_BASE = 0.1125; // ski base below the ankle

// Ramp geometry constants matching apps/web/src/mountain/ramps.mjs
const RAMP_K = 1.8;
const RAMP_W = 0.19 * RAMP_K;
const RAMP_L = 0.21 * RAMP_K;

const smoothstep = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

// Snow the ragdoll falls into, in the terms of ../skier/physics/snow/types.mjs.
const RAG_GROOMED = { name: 'hardpack', H: 0.08, S: 0.16, k: 220, n: 1.3, rho0: 420, rhoF: 800, depth: 0.06, mu0: 0.04, muV: 0.01, muT: 0.2, muS: 0.1, cD: 2, temperature: -5 };
const RAG_POWDER = { name: 'powder', H: null, S: null, k: 30, n: 1.6, rho0: 110, rhoF: 500, depth: 0.4, mu0: 0.06, muV: 0.02, muT: 0.2, muS: 0.1, cD: 2, temperature: -8 };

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
  structures = null,
  cover = null, // (x, z) -> the mountain's snow cover there as the ground shader reads it (0 to 0.08); under about 0.009 shows as rock
  library = null,
  seed = 178,
}) {
  if (!library) throw new Error('The skier needs the pose library (poses.json).');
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
  const surfaceY = (mx, mz) => visualSurfaceAt(mx, mz).y;

  // --- Snow: how deep it is, and what has been done to it ---
  const powder = bakePowder({ surface: (x, z) => (x >= axisMin && x < axisMax && z >= axisMin && z < axisMax ? surface(x, z) : outer(x, z)), min: axisMin, max: axisMax, seed });
  // A phone gets a smaller window of tracks on the GPU; the tracks themselves are kept either way.
  const snowfield = createSnowfield({ metre: M, windowTiles: window.matchMedia?.('(pointer: coarse)').matches ? 16 : 24 });
  const uniforms = ground?.material?.uniforms;
  if (uniforms?.trackMap) {
    uniforms.trackMap.value = snowfield.texture;
    uniforms.trackFrame.value = snowfield.frame;
    uniforms.trackInfo.value = snowfield.info;
  }
  if (uniforms?.powderMap) {
    uniforms.powderMap.value = powder.texture;
    uniforms.powderFrame.value = powder.frame;
  }

  /** Loose snow at a point: depth in metres, how groomed, whether it is ice. */
  function bareAt(mx, mz, under) {
    const c = cover(mx, mz);
    if (c < under) return true;
    if (c >= under + 0.01) return false;
    // The slope over a few metres, so a mogul is not taken for a cliff.
    const e = 3 * M, ny = 1 / Math.hypot((surfaceY(mx + e, mz) - surfaceY(mx - e, mz)) / (2 * e), 1, (surfaceY(mx, mz + e) - surfaceY(mx, mz - e)) / (2 * e));
    const t = 1 - clamp((ny - 0.55) / 0.35, 0, 1);
    return c - 0.01 * t * t * (3 - 2 * t) < under;
  }
  function snowAt(mx, mz) {
    const { onRamp } = visualSurfaceAt(mx, mz);
    const firm = onRamp ? 1 : groomWeightAt(mx, mz);
    const ice = !onRamp && firm < 0.3 && inIce(mx, mz, chuteSite) ? 1 : 0;
    // Bare rock: where the mountain's own snow cover runs out (the same test the ground is drawn with).
    // Rock as the ground shader draws it: where the snow cover has run out, sooner on steep ground.
    const rock = !onRamp && firm < 0.3 && cover && Math.hypot(mx, mz) > 1.9 && bareAt(mx, mz, 0.009) ? 1 : 0;
    const depth = ice || rock ? 0 : lerp(powder.depthAt(mx, mz), GROOMED_DEPTH, firm);
    return { depth, firm, ice, rock };
  }

  // --- Solid things: tree trunks, hashed on a 4 m grid ---
  let solidCount = -1;
  let solidCells = new Map();
  const cellKey = (ix, iz) => ix * 65536 + iz;
  function rebuildSolids() {
    let count = 0;
    for (const group of groves.values()) count += group.length;
    if (count === solidCount) return;
    solidCount = count;
    solidCells = new Map();
    for (const group of groves.values()) {
      for (let i = 0; i < group.length; i++) {
        const t = group[i];
        const o = { x: t.x / M, z: t.z / M, r: clamp((t.h * 0.065) / M, 0.16, 0.5), y: t.y, h: t.h };
        const k = cellKey(Math.floor(o.x / 4), Math.floor(o.z / 4));
        if (!solidCells.has(k)) solidCells.set(k, []);
        solidCells.get(k).push(o);
      }
    }
  }
  // --- Solid things: whatever is built on the mountain (cabins, lift towers, fences, the snowcat, gates) ---
  const built = structures
    ? solidGrid(structures.objects, { cell: 0.4 * M, groundAt: surfaceY, body: 1.7 * M, skip: structures.skip, soft: structures.soft })
    : null;

  function collide(p, r) {
    if (built) {
      const h = built.hit(p[0] * M, p[1] * M, p[2] * M, r * M);
      // A race gate is knocked aside; anything else is a wall.
      if (h) return h.cell.soft ? { kind: 'gate', soft: true, keep: 0.97, nx: h.nx, nz: h.nz, depth: 0 } : { kind: 'wall', nx: h.nx, nz: h.nz, depth: h.depth / M };
    }
    const ix = Math.floor(p[0] / 4), iz = Math.floor(p[2] / 4);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const list = solidCells.get(cellKey(ix + dx, iz + dz));
      if (!list) continue;
      for (const o of list) {
        const ex = p[0] - o.x, ez = p[2] - o.z, d = Math.hypot(ex, ez);
        // Flying clear over the top of a small tree is allowed.
        if (d < o.r + r && p[1] * M < o.y + o.h * 0.8) return { kind: 'tree', soft: o.h < SAPLING * M, nx: ex / (d || 1), nz: ez / (d || 1), depth: o.r + r - d };
      }
    }
    return null;
  }

  // --- The rider, on the real mountain ---
  const height = (x, z) => surfaceY(x * M, z * M) / M;
  // What the rider's speed and balance feel is the hill with its bumps rounded off: legs take up
  // moguls and ripples (the feet still follow the real snow, see footLift), so a bump is something
  // to ride over rather than a wall to climb.
  const SOAK = 1.8; // metres either side that the legs average over
  const rideHeight = (x, z) => 0.3 * height(x, z)
    + 0.175 * (height(x - SOAK, z) + height(x + SOAK, z) + height(x, z - SOAK) + height(x, z + SOAK));
  const rideTerrain = {
    height: rideHeight,
    normal(x, z) {
      const e = 0.8;
      return unit([(rideHeight(x - e, z) - rideHeight(x + e, z)) / (2 * e), 1, (rideHeight(x, z - e) - rideHeight(x, z + e)) / (2 * e)]);
    },
    snow(x, z) {
      const s = snowAt(x * M, z * M);
      // What is left to sink into where the snow has already been packed, and how rutted it is ahead.
      // What earlier tracks did to the snow is read ahead of the tips: under the feet is always
      // the skier's own fresh track. Packed snow leaves less to sink into; ruts and piles jolt.
      const v = rider.state.v, vh = Math.hypot(v[0], v[2]);
      s.rough = 0;
      if (vh > 1) {
        const a = snowfield.sample((x + (v[0] / vh) * 1.5) * M, (z + (v[2] / vh) * 1.5) * M);
        s.depth *= 1 - 0.6 * a.compaction;
        s.rough = clamp(Math.abs(a.heightM) / 0.12, 0, 1);
      }
      return s;
    },
    collide,
    cover: (x, z) => (cover ? cover(x * M, z * M) : 1), // the mountain's snow cover there, for looking into rock
  };
  let feel = feelDefaults();
  let skiId = DEFAULT_SKI;
  const rider = createRider({ terrain: rideTerrain, feel, ski: SKIS[skiId] });
  const animator = createAnimator(library);

  // --- Visuals: the box skier, a pair of skis per model, shadow, spray ---
  const root = new THREE.Group();
  root.name = 'mountain-skier';
  root.visible = false;
  scene.add(root);

  const rig = createSkier();
  rig.showSkis(false); // drawn here instead, one mesh pair per ski model
  rig.showGear({ poles: true, hat: true });
  rig.showSkeleton(false); // the painted body reads on its own
  rig.group.scale.setScalar(M);
  root.add(rig.group);

  // Each model has its own painted top sheets and base; the left and right ski show their own half of the art.
  const skiGeoms = Object.fromEntries(SKI_IDS.map((id) => [id, skiGeometry(SKIS[id].preset)]));
  const skiArt = Object.fromEntries(SKI_IDS.map((id) => [id, { l: skiWithArt(skiGeoms[id], 'l'), r: skiWithArt(skiGeoms[id], 'r'), material: skiMaterial(id) }]));
  const skiMeshes = { l: new THREE.Mesh(skiArt[skiId].l, skiArt[skiId].material), r: new THREE.Mesh(skiArt[skiId].r, skiArt[skiId].material) };
  for (const m of Object.values(skiMeshes)) {
    m.matrixAutoUpdate = false;
    m.frustumCulled = false;
    rig.group.add(m);
  }

  // Loose gear after a yardsale: poles and hat, each a small Jolt body.
  const gearMat = { pole: paintedMaterial(rig.colors.pole), hat: paintedMaterial(rig.colors.hat) };
  const GEAR = [
    { name: 'lpole', kind: 'pole', box: [0.012, 0.575, 0.012], mass: 0.25, radius: 0.05 },
    { name: 'rpole', kind: 'pole', box: [0.012, 0.575, 0.012], mass: 0.25, radius: 0.05 },
    { name: 'hat', kind: 'hat', box: [0.125, 0.065, 0.135], mass: 0.15, radius: 0.14 },
  ];
  const gearMeshes = GEAR.map((g) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(g.box[0] * 2, g.box[1] * 2, g.box[2] * 2), gearMat[g.kind]);
    mesh.visible = false;
    rig.group.add(mesh);
    return mesh;
  });
  let gearBodies = null;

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
    new THREE.PlaneGeometry(1.9 * M, 2.5 * M),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  const shadowUp = new THREE.Vector3(0, 0, 1), shadowN = new THREE.Vector3();
  root.add(shadowMesh);

  // Soft circular snow-puff spray particles.
  const sprayTex = (() => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(16, 16, 1, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.55, 'rgba(244,249,255,0.52)');
    gr.addColorStop(1, 'rgba(235,244,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  })();
  const MAX_SPRAY = 520;
  const sprayPos = new Float32Array(MAX_SPRAY * 3);
  const sprayVel = new Float32Array(MAX_SPRAY * 3);
  const sprayLife = new Float32Array(MAX_SPRAY);
  const sprayGeom = new THREE.BufferGeometry();
  const sprayCol = new Float32Array(MAX_SPRAY * 3).fill(1);
  sprayGeom.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  sprayGeom.setAttribute('color', new THREE.BufferAttribute(sprayCol, 3));
  const sprayMat = new THREE.PointsMaterial({ color: 0xffffff, vertexColors: true, map: sprayTex, size: 0.6 * M, transparent: true, opacity: 0.62, depthWrite: false, sizeAttenuation: true });
  const sprayPoints = new THREE.Points(sprayGeom, sprayMat);
  sprayPoints.frustumCulled = false;
  root.add(sprayPoints);
  let sprayCursor = 0;

  function clearSpray() {
    sprayLife.fill(0);
    for (let i = 0; i < MAX_SPRAY; i++) sprayPos[i * 3 + 1] = -9999;
    sprayGeom.attributes.position.needsUpdate = true;
  }

  /** Throw `count` puffs from a point (mountain units) with a velocity (units/s). */
  function emitSpray(x, y, z, vx, vy, vz, count, spread = 3.4, grey = 1) {
    sprayGeom.attributes.color.needsUpdate = true;
    for (let k = 0; k < count; k++) {
      const i = sprayCursor;
      // Snow is white; rock chips are a spread of warm greys.
      const g = grey >= 1 ? 1 : grey * (0.7 + Math.random() * 0.6);
      sprayCol[i * 3] = g; sprayCol[i * 3 + 1] = g * (grey >= 1 ? 1 : 0.94); sprayCol[i * 3 + 2] = g * (grey >= 1 ? 1 : 0.86);
      sprayCursor = (sprayCursor + 1) % MAX_SPRAY;
      sprayPos[i * 3] = x + (Math.random() - 0.5) * 0.5 * M;
      sprayPos[i * 3 + 1] = y + Math.random() * 0.3 * M;
      sprayPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.5 * M;
      sprayVel[i * 3] = vx + (Math.random() - 0.5) * spread * M;
      sprayVel[i * 3 + 1] = vy + (1.0 + Math.random() * 2.4) * M;
      sprayVel[i * 3 + 2] = vz + (Math.random() - 0.5) * spread * M;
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
      sprayVel[i * 3 + 1] -= 6 * M * dt;
      sprayVel[i * 3] *= 1 - 1.6 * dt;
      sprayVel[i * 3 + 2] *= 1 - 1.6 * dt;
      sprayPos[i * 3] += sprayVel[i * 3] * dt;
      sprayPos[i * 3 + 1] += sprayVel[i * 3 + 1] * dt;
      sprayPos[i * 3 + 2] += sprayVel[i * 3 + 2] * dt;
    }
    if (any) sprayGeom.attributes.position.needsUpdate = true;
  }

  // --- State ---
  let mode = 'ride'; // 'ride' | 'falling' (crashed, waiting on the ragdoll patch) | 'ragdoll'
  let active = false;
  let distanceTraveledM = 0;
  let lastPos = null;
  let spawnPoint = { x: 1.676, z: 8.624, heading: null };
  let crash = null; // the crash event being played out
  let trick = null; // { text, at } the last landing worth naming
  let clock = 0;
  let joints = null; // last drawn joints, global metres: { name: [x, y, z] }
  let airPivot = [0, BODY_HEIGHT, 0];
  let landSlip = [0, 0, 0];
  let wasGrounded = true;
  const prevSki = { l: null, r: null };

  // --- Ragdoll patch: a Jolt heightfield around the skier, rebuilt as they move ---
  let origin = { x: 0, y: 0, z: 0 };
  let skier = null;
  let patchBusy = false;
  let simAccum = 0;

  function createLocalTerrain(ox, oy, oz) {
    const N = PATCH_N;
    const step = PATCH_SIZE / (N - 1);
    const heightGrid = new Float32Array(N * N);
    const firmGrid = new Float32Array(N * N);
    const iceGrid = new Float32Array(N * N);
    const depthGrid = new Float32Array(N * N);
    for (let iz = 0; iz < N; iz++) {
      const mz = oz + (-PATCH_HALF + iz * step) * M;
      for (let ix = 0; ix < N; ix++) {
        const mx = ox + (-PATCH_HALF + ix * step) * M;
        const k = iz * N + ix;
        const s = snowAt(mx, mz);
        firmGrid[k] = s.firm;
        iceGrid[k] = s.ice;
        depthGrid[k] = s.ice ? 0 : lerp(Math.min(RAG_POWDER.depth, Math.max(0.1, s.depth)), RAG_GROOMED.depth, s.firm);
        // The heightfield is the firm base; the loose snow sits on top of it.
        heightGrid[k] = (surfaceY(mx, mz) - oy) / M - depthGrid[k];
      }
    }
    function sampleGrid(grid, lx, lz) {
      const u = clamp((lx + PATCH_HALF) / step, 0, N - 1.0001);
      const v = clamp((lz + PATCH_HALF) / step, 0, N - 1.0001);
      const i = u | 0, j = v | 0, fu = u - i, fv = v - j, row = j * N + i;
      return lerp(lerp(grid[row], grid[row + 1], fu), lerp(grid[row + N], grid[row + N + 1], fu), fv);
    }
    function snowTypeAt(lx, lz) {
      if (sampleGrid(iceGrid, lx, lz) > 0.5) return SNOW.ice;
      const firm = sampleGrid(firmGrid, lx, lz);
      const base = firm >= 0.96 ? RAG_GROOMED : { ...RAG_POWDER, name: firm > 0.55 ? 'hardpack' : 'powder', k: lerp(RAG_POWDER.k, RAG_GROOMED.k, firm) };
      return { ...base, depth: Math.max(0.02, sampleGrid(depthGrid, lx, lz)) };
    }
    const heightAt = (lx, lz) => sampleGrid(heightGrid, lx, lz);
    function normalAt(lx, lz) {
      const e = step * 1.5;
      return unit([(heightAt(lx - e, lz) - heightAt(lx + e, lz)) / (2 * e), 1, (heightAt(lx, lz - e) - heightAt(lx, lz + e)) / (2 * e)]);
    }
    return { heightAt, normalAt, snowTypeAt };
  }

  function populateTreeColliders(world, ox, oy, oz) {
    const pad = PATCH_HALF * M + 0.1;
    const nearby = [];
    for (const group of groves.values()) {
      for (let i = 0; i < group.length; i++) {
        const t = group[i];
        const dx = t.x - ox, dz = t.z - oz;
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
      const hM = Math.max(2.5, (t.h / M) * 0.55);
      const radiusM = clamp((t.h * 0.065) / M, 0.16, 0.5);
      const halfH = Math.max(0.8, hM * 0.5 - radiusM);
      world.body({
        name: `tree_${i}`,
        motion: 'static',
        layer: 0,
        position: [(t.x - ox) / M, (t.y - oy) / M + halfH + radiusM * 0.3, (t.z - oz) / M],
        shapes: [{ capsule: { halfHeight: halfH, radius: radiusM } }],
        friction: 0.4,
        restitution: 0.15,
      });
    }
  }

  function populateBuiltColliders(world, ox, oy, oz) {
    if (!built) return;
    const half = built.cell / M / 2;
    built.near(ox, oz, PATCH_HALF * M, 400).forEach((c, i) => {
      const lo = (c.lo - oy) / M - 0.5, hi = (c.hi - oy) / M;
      world.body({
        name: `built_${i}`,
        motion: 'static',
        layer: 0,
        position: [(c.x - ox) / M, (lo + hi) / 2, (c.z - oz) / M],
        shapes: [{ box: [half, Math.max(0.1, (hi - lo) / 2), half] }],
        friction: 0.5,
        restitution: 0.1,
      });
    });
  }

  /** Build the ragdoll's world around (ox, oz). `carry` moves a tumbling ragdoll into it. */
  async function buildPatch(ox, oz, carry = null) {
    patchBusy = true;
    try {
      const oy = surfaceY(ox, oz);
      const terrain = createLocalTerrain(ox, oy, oz);
      const skiSpec = snowSki(SKIS[skiId].preset);
      const next = await createSkierBody({
        terrain,
        snow: createSnow({ terrain, skis: [skiSpec, skiSpec] }),
        din: 12,
        heading: 0,
        position: [0, terrain.heightAt(0, 0) + 40, 0], // parked out of the way until a crash
        maxBodies: 1024,
        gravity: [0, -feel.ragdollGravity, 0],
        terrainBox: { x0: -PATCH_HALF, z0: -PATCH_HALF, sizeX: PATCH_SIZE, sizeZ: PATCH_SIZE, n: PATCH_N },
      });
      next.setLockBindings(true);
      populateTreeColliders(next.world, ox, oy, oz);
      populateBuiltColliders(next.world, ox, oy, oz);
      let nextGear = null;
      if (carry) {
        const shift = [(carry.ox - ox) / M, (carry.oy - oy) / M, (carry.oz - oz) / M];
        for (const seg of SEGMENTS) {
          const saved = carry.segments[seg.name];
          next.bodies[seg.name].setTransform(add(saved.pos, shift), saved.rot);
          next.bodies[seg.name].setVelocity(saved.vel, saved.angVel);
        }
        for (const name in next.joints) next.joints[name].resetWarmStart();
        if (carry.released.l) next.releaseBinding('l', 'carry');
        if (carry.released.r) next.releaseBinding('r', 'carry');
        next.dropToRagdoll({ ramp: 0, protective: true });
        if (carry.gear) nextGear = carry.gear.map((g, i) => makeGear(next.world, GEAR[i], add(g.pos, shift), g.rot, g.vel, g.angVel));
      }
      if (skier) skier.destroy();
      skier = next;
      gearBodies = nextGear;
      origin = { x: ox, y: oy, z: oz };
      simAccum = 0;
    } finally {
      patchBusy = false;
    }
  }

  function makeGear(world, def, pos, rot, vel, angVel) {
    const [a, b, c] = def.box;
    const body = world.body({
      name: def.name,
      motion: 'dynamic',
      layer: 3,
      position: pos,
      rotation: rot,
      shapes: [{ box: def.box, radius: Math.min(0.01, 0.4 * Math.min(a, b, c)) }],
      mass: def.mass,
      inertia: [def.mass * (b * b + c * c) / 3, def.mass * (a * a + c * c) / 3, def.mass * (a * a + b * b) / 3],
      friction: 0.5,
      restitution: 0.2,
      linearDamping: 0.15,
      angularDamping: 0.4,
    });
    body.setVelocity(vel, angVel);
    return body;
  }

  /** Keep a ragdoll patch ready under the skier, without ever waiting on it to ride. */
  function ensurePatch() {
    if (patchBusy || mode === 'ragdoll') return;
    const p = rider.state.p;
    const dx = p[0] - origin.x / M, dz = p[2] - origin.z / M;
    if (skier && Math.hypot(dx, dz) < RECENTER_DIST) return;
    // Centre it a little ahead, where a crash would carry the skier.
    const v = rider.state.v, vh = Math.hypot(v[0], v[2]) || 1;
    const lead = Math.min(14, vh);
    buildPatch((p[0] + (v[0] / vh) * lead) * M, (p[2] + (v[2] / vh) * lead) * M).catch((e) => console.error(e));
  }

  // --- Drawing the rider ---
  const local = (g) => [g[0] - origin.x / M, g[1] - origin.y / M, g[2] - origin.z / M];

  let proud = 0;
  function poseRide(dt) {
    const s = rider.state;
    const style = skiId;
    let X, Y, Z, O;
    if (s.grounded) {
      Y = s.n;
      const h0 = [Math.sin(s.yaw), 0, Math.cos(s.yaw)];
      Z = unit(sub(h0, scale(Y, dot(h0, Y))));
      X = cross(Y, Z);
      O = add(s.p, scale(Y, ANKLE_HEIGHT - s.sink));
      // The rider follows the hill with its bumps rounded off; where a bump stands well proud of
      // that, ride up over it rather than through it.
      proud += (Math.max(0, height(s.p[0], s.p[2]) - s.p[1] - 0.22) - proud) * (1 - Math.exp(-dt / 0.05));
      O[1] += proud;
      if (!wasGrounded) {
        // Carry the last air position over, and let it settle onto the snow.
        landSlip = joints ? sub(joints.lankle.map((c, i) => (c + joints.rankle[i]) / 2), O) : [0, 0, 0];
      }
      const k = Math.exp(-dt / 0.07);
      landSlip = scale(landSlip, k);
      O = add(O, landSlip);
      airPivot = scale(Y, BODY_HEIGHT);
    } else {
      const cp = Math.cos(s.pitch), sp = Math.sin(s.pitch);
      Z = [Math.sin(s.yaw) * cp, sp, Math.cos(s.yaw) * cp];
      X = [Math.cos(s.yaw), 0, -Math.sin(s.yaw)];
      Y = cross(Z, X);
      // Turn about the middle of the body, not the feet; drift the pivot toward the snow below so landing lines up.
      const under = scale(rideTerrain.normal(s.p[0], s.p[2]), BODY_HEIGHT);
      const k = 1 - Math.exp(-dt / 0.3);
      airPivot = add(airPivot, scale(sub(under, airPivot), k));
      O = add(add(s.p, airPivot), scale(Y, ANKLE_HEIGHT - BODY_HEIGHT));
    }
    wasGrounded = s.grounded;

    const world = (v) => [
      O[0] + X[0] * v.x + Y[0] * v.y + Z[0] * v.z,
      O[1] + X[1] * v.x + Y[1] * v.y + Z[1] * v.z,
      O[2] + X[2] * v.x + Y[2] * v.y + Z[2] * v.z,
    ];
    // Each foot finds its own snow: how far the surface under it sits off the stance plane.
    const footLift = (side, a) => {
      const w = world({ x: a.x, y: 0, z: a.z });
      return (height(w[0], w[2]) - s.sink + ANKLE_HEIGHT - w[1]) * Y[1];
    };
    const { J } = animator.update(s, style, dt, footLift, [X[1], Y[1], Z[1]]);
    joints = {};
    for (const name in J) joints[name] = world(J[name]);

    rig.group.position.set(0, 0, 0);
    rig.pose({ joints }, { settled: true });
    placeSkisFromJoints();
  }

  const mat = new THREE.Matrix4();
  function placeSkisFromJoints() {
    for (const side of ['l', 'r']) {
      const ankle = joints[side + 'ankle'];
      const ahead = unit(sub(joints[side + 'toe'], ankle));
      let shin = unit(sub(joints[side + 'knee'], ankle));
      shin = unit(sub(shin, scale(ahead, dot(shin, ahead))));
      const right = cross(ahead, shin);
      const at = add(add(ankle, scale(shin, -SKI_BASE)), scale(ahead, BOOT_AHEAD));
      mat.set(
        ahead[0], shin[0], right[0], at[0],
        ahead[1], shin[1], right[1], at[1],
        ahead[2], shin[2], right[2], at[2],
        0, 0, 0, 1,
      );
      skiMeshes[side].matrix.copy(mat);
      skiMeshes[side].matrixWorldNeedsUpdate = true;
    }
  }

  // --- Marks in the snow ---
  function stampRide() {
    const s = rider.state;
    const K = SKIS[skiId];
    const wp = worldPosition();
    snowfield.recenter(wp.x, wp.z);
    if (!s.grounded || !joints) {
      prevSki.l = prevSki.r = null;
      snowfield.flush(renderer);
      return;
    }
    const soft = clamp(s.sink / 0.3, 0, 1);
    const slip = Math.abs(Math.sin(s.beta));
    // The floor of the track is where the ski's base is, so the ski sits in its own trench exactly.
    // On firm snow that is a shallow line, a little deeper under a loaded edge.
    const depthM = clamp(s.sink / Math.max(0.5, s.n[1]) + 0.012 + 0.022 * Math.abs(s.edge) * clamp(s.load, 0, 2) * (1 - soft), 0.012, 0.58);
    const halfU = lerp(K.waist, K.widest, soft) * 0.5 * M;
    const packed = clamp(0.3 + soft * 0.5 + s.skid * 0.25, 0.25, 1);
    // Snow goes to the outside of a carve, or ahead of a sliding ski; deep snow rolls off both sides.
    const out = slip > 0.15 ? Math.sign(s.beta) : Math.sign(s.edge);
    const lx = Math.cos(s.yaw) * out, lz = -Math.sin(s.yaw) * out; // the skier's left, signed
    const thrownM = clamp(s.sink * (0.25 + 0.5 * slip) + 0.1 * s.skid + 0.03 * Math.abs(s.edge) * (1 - soft), 0, 0.3);
    const box = skiGeoms[skiId].boundingBox;
    const pileHalf = Math.max(halfU * 1.4, 0.07 * M);
    for (const side of ['l', 'r']) {
      const a = joints[side + 'ankle'], t = joints[side + 'toe'];
      const hx = t[0] - a[0], hz = t[2] - a[2], hl = Math.hypot(hx, hz) || 1;
      const ax = hx / hl, az = hz / hl;
      const at = (d) => [(a[0] + ax * (BOOT_AHEAD + d)) * M, (a[2] + az * (BOOT_AHEAD + d)) * M];
      const cur = { tail: at(box.min.x), tip: at(box.max.x * 1.02), mid: at(0) }; // the whole ski, so no part of it is under unpressed snow
      const prev = prevSki[side] || cur;
      // A ski moving sideways sweeps an area: fill it in steps no wider than the ski.
      const moved = Math.max(Math.hypot(cur.tail[0] - prev.tail[0], cur.tail[1] - prev.tail[1]), Math.hypot(cur.tip[0] - prev.tip[0], cur.tip[1] - prev.tip[1]));
      const steps = clamp(Math.ceil((moved * (0.15 + slip)) / Math.max(halfU, snowfield.texelU)), 1, 14);
      for (let k = 1; k <= steps; k++) {
        const f = k / steps;
        snowfield.press(
          lerp(prev.tail[0], cur.tail[0], f), lerp(prev.tail[1], cur.tail[1], f),
          lerp(prev.tip[0], cur.tip[0], f), lerp(prev.tip[1], cur.tip[1], f),
          { halfU, depthM, compaction: packed, rough: 1 },
        );
      }
      // In deep snow the boots and shins plough their own wider groove above the skis.
      if (s.sink > 0.14) snowfield.press(prev.mid[0], prev.mid[1], cur.mid[0], cur.mid[1], { halfU: 0.1 * M, depthM: s.sink - 0.09, compaction: 0.3, rough: 1 });
      if (thrownM > 0.008) {
        const reach = halfU + pileHalf * 0.9 + slip * K.length * 0.45 * M;
        const sides = soft > 0.35 && slip < 0.25 ? [1, -0.7] : [1];
        for (const w of sides) {
          const ox = lx * reach * Math.sign(w), oz = lz * reach * Math.sign(w);
          snowfield.pile(prev.mid[0] + ox, prev.mid[1] + oz, cur.mid[0] + ox, cur.mid[1] + oz, { halfU: pileHalf, heightM: thrownM * Math.abs(w), capM: 0.12 + thrownM });
        }
      }
      prevSki[side] = cur;
    }

    // Spray: off a sliding edge, and a steady plume in deep snow.
    const amount = clamp(s.skid * 1.1 + s.slide * 0.6 + soft * 0.5 + Math.abs(s.edge) * 0.25, 0, 1.6) * clamp(s.speed / 9, 0, 1.3);
    if (amount > 0.15 && Math.random() < amount) {
      const a = joints[(out > 0 ? 'l' : 'r') + 'ankle'];
      const y = surfaceY(a[0] * M, a[2] * M) + 0.004;
      emitSpray(a[0] * M, y, a[2] * M, (s.v[0] * 0.3 + lx * 2.2 * amount) * M, (0.8 + amount * 2.2) * M, (s.v[2] * 0.3 + lz * 2.2 * amount) * M, soft > 0.4 ? 4 : 2);
    }
    // In over the boots: snow breaks round both shins and is carried along, up to the knees when it is deep.
    if (s.sink > 0.05 && s.speed > 1.5) {
      const deep = clamp(s.sink / 0.3, 0, 1), go = clamp(s.speed / 10, 0.2, 1.2);
      const vh = Math.hypot(s.v[0], s.v[2]) || 1, fx = s.v[0] / vh, fz = s.v[2] / vh;
      const sx = Math.cos(s.yaw), sz = -Math.sin(s.yaw); // the skier's left
      for (const side of ['l', 'r']) {
        if (Math.random() > 0.35 + deep * 0.65) continue;
        const a = joints[side + 'ankle'], k = joints[side + 'knee'], t = Math.random() * deep;
        const px = a[0] + (k[0] - a[0]) * t + fx * 0.25, pz = a[2] + (k[2] - a[2]) * t + fz * 0.25;
        const o = side === 'l' ? 1 : -1;
        emitSpray(px * M, (a[1] + (k[1] - a[1]) * t) * M + 0.002, pz * M,
          (s.v[0] * 0.75 + sx * o * 1.6) * M, (0.6 + deep * 2.4) * go * M, (s.v[2] * 0.75 + sz * o * 1.6) * M,
          1 + Math.round(deep * 3 * go), 2.2 + deep * 2);
      }
    }
    // Rock under the skis: chips and grit.
    if (s.snow.rock > 0.5 && s.speed > 0.5) {
      const wp = worldPosition();
      emitSpray(wp.x, surfaceY(wp.x, wp.z) + 0.004, wp.z, s.v[0] * 0.4 * M, 1.4 * M, s.v[2] * 0.4 * M, 6, 3, 0.34);
    }
    snowfield.flush(renderer);
  }

  function stampRagdoll() {
    if (!skier) return;
    const wp = worldPosition();
    snowfield.recenter(wp.x, wp.z);
    const parts = [['pelvis', 0.26], ['torso', 0.28], ['head', 0.15], ['lforearm', 0.08], ['rforearm', 0.08], ['lshin', 0.1], ['rshin', 0.1]];
    for (const [name, radius] of parts) dent(name, skier.bodies[name], radius);
    for (const side of ['l', 'r']) dent(`${side}ski`, skier.bodies[`${side}ski`], skier.bindings[side].released ? 0.16 : 0.1);
    if (gearBodies) gearBodies.forEach((b, i) => dent(GEAR[i].name, b, GEAR[i].radius));
    snowfield.flush(renderer);
  }

  /** Press a body into the snow where it touches: a dent as wide as the thing and as deep as it sits. */
  function dent(key, body, radiusM) {
    const c = body.com();
    const mx = origin.x + c[0] * M, mz = origin.z + c[2] * M;
    const depthM = (surfaceY(mx, mz) - (origin.y + c[1] * M)) / M + radiusM;
    snowfield.stampBody(key, mx, mz, radiusM * 1.1, Math.min(depthM, radiusM * 1.6), depthM > 0.01);
    if (depthM > 0.03) {
      const v = body.velocity();
      const sp = Math.hypot(v[0], v[2]);
      if (sp > 2.5 && Math.random() < 0.25) emitSpray(mx, surfaceY(mx, mz) + 0.004, mz, v[0] * 0.25 * M, (0.6 + sp * 0.08) * M, v[2] * 0.25 * M, 2, 2.4);
    }
  }

  // --- Crash: hand the body to the ragdoll in the pose it was in ---
  function seedRagdoll() {
    const s = rider.state;
    const J = Object.fromEntries(Object.entries(joints).map(([k, v]) => [k, local(v)]));
    const dir = (a, b) => unit(sub(J[a], J[b]));
    const square = (v, n) => unit(sub(v, scale(n, dot(v, n))));
    const frame = (y, xHint) => { const x = square(xHint, y); return qbasis(x, y, cross(x, y)); };

    const hipsX = dir('lhip', 'rhip');
    const spineY = dir('neck', 'pelvis');
    const shouldersX = dir('lshoulder', 'rshoulder');
    const T = {
      pelvis: { pos: J.pelvis, rot: frame(square(spineY, hipsX), hipsX) },
      torso: { pos: add(J.pelvis, scale(spineY, LUMBAR_Y)), rot: frame(spineY, shouldersX) },
      head: { pos: J.neck, rot: frame(dir('head', 'neck'), shouldersX) },
    };
    for (const side of ['l', 'r']) {
      T[side + 'upperarm'] = { pos: J[side + 'shoulder'], rot: frame(dir(side + 'shoulder', side + 'elbow'), shouldersX) };
      T[side + 'forearm'] = { pos: J[side + 'elbow'], rot: frame(dir(side + 'elbow', side + 'wrist'), shouldersX) };
      T[side + 'thigh'] = { pos: J[side + 'hip'], rot: frame(dir(side + 'hip', side + 'knee'), hipsX) };
      T[side + 'shin'] = { pos: J[side + 'knee'], rot: frame(dir(side + 'knee', side + 'ankle'), hipsX) };
      const z = dir(side + 'toe', side + 'ankle');
      const y = square(dir(side + 'knee', side + 'ankle'), z);
      const rot = qbasis(cross(y, z), y, z);
      T[side + 'foot'] = { pos: J[side + 'ankle'], rot };
      T[side + 'ski'] = { pos: add(J[side + 'ankle'], scale(y, -0.1)), rot };
    }

    // The whole body leaves at the rider's velocity, pitching over the way it fell.
    const v = [...s.v];
    const left = [Math.cos(s.yaw), 0, -Math.sin(s.yaw)];
    const fwd = [Math.sin(s.yaw), 0, Math.cos(s.yaw)];
    const speed = len(v);
    let w = [0, s.grounded ? s.yawRate : s.spinRate, 0];
    const tumble = clamp(speed * 0.35, 1, 5);
    const reason = crash?.reason;
    if (reason === 'backslap') w = add(w, scale(left, -tumble));
    else if (reason === 'sideways' || reason === 'spun') w = add(w, scale(fwd, tumble * Math.sign(s.beta || 1)));
    else if (reason === 'tree' || reason === 'wall') w = add(w, scale(left, tumble * 0.5));
    else w = add(w, scale(left, tumble));
    if (!s.grounded) w = add(w, scale(left, -s.pitchRate));
    if ((reason === 'tree' || reason === 'wall') && crash.nx != null) {
      // Bounce off the trunk, keeping a third of the speed.
      const into = v[0] * crash.nx + v[2] * crash.nz;
      v[0] = (v[0] - 1.6 * into * crash.nx) * 0.45;
      v[2] = (v[2] - 1.6 * into * crash.nz) * 0.45;
    }
    const pivot = J.pelvis;
    for (const seg of SEGMENTS) {
      const t = T[seg.name];
      const b = skier.bodies[seg.name];
      b.setTransform(t.pos, t.rot);
      b.setVelocity(add(v, cross(w, sub(t.pos, pivot))), w);
    }
    for (const name in skier.joints) skier.joints[name].resetWarmStart();
    skier.dropToRagdoll({ ramp: 0.06, protective: true });

    rig.showGear({ poles: !crash.yardsale, hat: !crash.yardsale });
    if (crash.yardsale) {
      // Everything goes: both skis, both poles, the hat, each on its own way.
      const fling = (k) => [(Math.random() - 0.5) * k, Math.random() * k * 0.8 + 1, (Math.random() - 0.5) * k];
      for (const side of ['l', 'r']) {
        skier.releaseBinding(side, 'yardsale');
        const ski = skier.bodies[side + 'ski'];
        ski.setVelocity(add(scale(v, 0.9), fling(3)), [Math.random() * 6 - 3, Math.random() * 10 - 5, Math.random() * 6 - 3]);
      }
      const up = dir('neck', 'pelvis');
      const starts = [
        { pos: add(J.lwrist, scale(up, -0.5)), rot: T.lforearm.rot },
        { pos: add(J.rwrist, scale(up, -0.5)), rot: T.rforearm.rot },
        { pos: add(J.head, scale(dir('head', 'neck'), 0.14)), rot: T.head.rot },
      ];
      gearBodies = GEAR.map((g, i) => makeGear(skier.world, g, starts[i].pos, starts[i].rot,
        add(scale(v, 0.8), fling(g.kind === 'hat' ? 2.5 : 4)), [Math.random() * 12 - 6, Math.random() * 8 - 4, Math.random() * 12 - 6]));
    } else gearBodies = null;
    mode = 'ragdoll';
    simAccum = 0;
  }

  function beginCrash(ev) {
    crash = ev;
    mode = 'falling';
    prevSki.l = prevSki.r = null;
    const s = rider.state;
    const wp = worldPosition();
    emitSpray(wp.x, surfaceY(wp.x, wp.z) + 0.01, wp.z, s.v[0] * 0.3 * M, 1.5 * M, s.v[2] * 0.3 * M, ev.yardsale ? 26 : 12, 5);
    if (ev.reason === 'rock') emitSpray(wp.x, surfaceY(wp.x, wp.z) + 0.01, wp.z, s.v[0] * 0.4 * M, 2 * M, s.v[2] * 0.4 * M, 40, 6, 0.34);
  }

  function syncRagdoll() {
    rig.group.position.set(origin.x, origin.y, origin.z);
    rig.pose({ joints: skier.joints17() }, { settled: true });
    for (const side of ['l', 'r']) {
      const b = skier.bodies[`${side}ski`];
      const p = b.position(), q = b.rotation();
      // The ski body's +z is the mesh's +x (forward), its +x the mesh's -z.
      const f = qrot(q, [0, 0, 1]), u = qrot(q, [0, 1, 0]), r = qrot(q, [-1, 0, 0]);
      mat.set(f[0], u[0], r[0], p[0], f[1], u[1], r[1], p[1], f[2], u[2], r[2], p[2], 0, 0, 0, 1);
      skiMeshes[side].matrix.copy(mat);
      skiMeshes[side].matrixWorldNeedsUpdate = true;
    }
    gearMeshes.forEach((mesh, i) => {
      const b = gearBodies?.[i];
      mesh.visible = !!b;
      if (!b) return;
      const p = b.position(), q = b.rotation();
      mesh.position.set(p[0], p[1], p[2]);
      mesh.quaternion.set(q[0], q[1], q[2], q[3]);
    });
  }

  async function recenterRagdoll() {
    if (patchBusy || !skier) return;
    const p = skier.bodies.pelvis.position();
    if (Math.hypot(p[0], p[2]) < PATCH_HALF - 14) return;
    const snap = (b) => ({ pos: b.position(), rot: b.rotation(), vel: b.velocity(), angVel: b.angularVelocity() });
    const segments = {};
    for (const seg of SEGMENTS) segments[seg.name] = snap(skier.bodies[seg.name]);
    const carry = {
      ox: origin.x, oy: origin.y, oz: origin.z, segments,
      released: { l: skier.bindings.l.released, r: skier.bindings.r.released },
      gear: gearBodies ? gearBodies.map(snap) : null,
    };
    await buildPatch(origin.x + p[0] * M, origin.z + p[2] * M, carry);
  }

  function updateShadow() {
    const wp = worldPosition();
    const y = surfaceY(wp.x, wp.z);
    const above = Math.max(0, (wp.y - y) / M - BODY_HEIGHT);
    shadowMesh.position.set(wp.x, y + 0.0016, wp.z);
    // Lie on the slope, not level: a level patch cuts into the hill above and hangs in the air below.
    const n = rideTerrain.normal(wp.x / M, wp.z / M);
    shadowMesh.quaternion.setFromUnitVectors(shadowUp, shadowN.set(n[0], n[1], n[2]));
    const sc = 1 + above * 0.18;
    shadowMesh.scale.set(sc, sc, 1);
    shadowMesh.material.opacity = clamp(1 - above / 6, 0.15, 1);
  }

  function nameTrick(ev) {
    if (ev.airTime < 0.45) return null;
    const parts = [];
    const spins = Math.round(Math.abs(ev.spinDeg) / 180) * 180;
    const flips = Math.round(Math.abs(ev.flips));
    if (flips) parts.push(`${flips > 1 ? ['', '', 'Double ', 'Triple '][Math.min(3, flips)] : ''}${ev.flips > 0 ? 'backflip' : 'frontflip'}`);
    if (spins) parts.push(String(spins));
    if (ev.switch) parts.push('to switch');
    const what = parts.length ? parts.join(' ') : 'Air';
    return `${what[0].toUpperCase()}${what.slice(1)} · ${ev.airTime.toFixed(1)} s${ev.quality === 'sketchy' ? ' · sketchy' : ''}`;
  }

  // --- Public: spawn, step, recover ---
  function place(mx, mz, heading, speed) {
    rebuildSolids();
    rider.reset({ x: mx / M, z: mz / M, yaw: heading, speed });
    animator.reset();
    mode = 'ride';
    crash = null;
    trick = null;
    joints = null;
    wasGrounded = true;
    landSlip = [0, 0, 0];
    prevSki.l = prevSki.r = null;
    rig.showGear({ poles: true, hat: true });
    for (const mesh of gearMeshes) mesh.visible = false;
    lastPos = [mx, mz];
    active = true;
    root.visible = true;
    poseRide(1 / 60);
    updateShadow();
  }

  function downhillHeadingAt(mx, mz) {
    const e = 0.04;
    const gx = surfaceY(mx - e, mz) - surfaceY(mx + e, mz);
    const gz = surfaceY(mx, mz - e) - surfaceY(mx, mz + e);
    if (Math.hypot(gx, gz) > 1e-4) return Math.atan2(gx, gz);
    return Math.atan2(mx, mz);
  }

  /** Drop the skier in at (mx, mz). Old tracks stay unless `clearTracks`. */
  async function spawn(mx, mz, opts = {}) {
    const heading = Number.isFinite(opts.heading) ? opts.heading : downhillHeadingAt(mx, mz);
    spawnPoint = { x: mx, z: mz, heading };
    // Tracks from earlier runs stay until the page is reloaded.
    if (opts.clearTracks) snowfield.clear();
    snowfield.resetStrokes();
    snowfield.recenter(mx, mz, true);
    snowfield.flush(renderer);
    clearSpray();
    distanceTraveledM = 0;
    place(mx, mz, heading, (opts.speed ?? 4.8) * 1.6); // dropped in already moving
    // The first ragdoll world loads the physics engine; wait for it so a crash in the first second works.
    if (!skier) await buildPatch(mx, mz);
  }

  const restart = () => spawn(spawnPoint.x, spawnPoint.z, { heading: spawnPoint.heading });

  /** Stand back up where the crash ended, skis on, pointed downhill. */
  function standUp() {
    if (mode === 'ride') return;
    const wp = worldPosition();
    snowfield.resetStrokes();
    place(wp.x, wp.z, downhillHeadingAt(wp.x, wp.z), 0);
  }

  function worldPosition() {
    if (mode === 'ragdoll' && skier) {
      const p = skier.bodies.pelvis.position();
      return { x: origin.x + p[0] * M, y: origin.y + p[1] * M, z: origin.z + p[2] * M };
    }
    const s = rider.state;
    const c = s.grounded ? scale(s.n, BODY_HEIGHT) : airPivot;
    return { x: (s.p[0] + c[0]) * M, y: (s.p[1] + c[1]) * M, z: (s.p[2] + c[2]) * M };
  }

  function step(dtSec, input) {
    if (!active) return;
    const dt = Math.min(dtSec, 0.05);
    clock += dt;
    stepSpray(dt);

    if (mode === 'ride') {
      rider.step(input, dt);
      for (const ev of rider.takeEvents()) {
        if (ev.type === 'land') {
          const text = nameTrick(ev);
          if (text) trick = { text, at: clock };
          const s = rider.state;
          const wp = worldPosition();
          if (ev.impact > 2) emitSpray(wp.x, surfaceY(wp.x, wp.z) + 0.006, wp.z, s.v[0] * 0.3 * M, 1.2 * M, s.v[2] * 0.3 * M, Math.min(24, Math.round(ev.impact * 2.5)), 4.5);
        } else if (ev.type === 'crash') beginCrash(ev);
      }
      if (mode === 'ride') {
        poseRide(dt);
        stampRide();
      }
      if ((clock * 2 | 0) !== ((clock - dt) * 2 | 0)) rebuildSolids();
    }
    if (mode === 'falling') {
      // The ragdoll world is nearly always ready; if it is mid-rebuild, hold the pose for those few frames.
      const p = rider.state.p;
      const near = skier && Math.hypot(p[0] - origin.x / M, p[2] - origin.z / M) < PATCH_HALF - 8;
      if (!patchBusy && skier && near) seedRagdoll();
      else if (!patchBusy) buildPatch(p[0] * M, p[2] * M).catch((e) => console.error(e));
    }
    if (mode === 'ragdoll') {
      if (!patchBusy) {
        simAccum += dt;
        let n = 0;
        while (simAccum >= DT_SUB && n++ < 24) {
          skier.stepSubstep(DT_SUB);
          simAccum -= DT_SUB;
        }
        if (n >= 24) simAccum = 0;
        stampRagdoll();
        syncRagdoll();
        recenterRagdoll();
      }
    } else ensurePatch();

    const wp = worldPosition();
    if (lastPos) {
      const dm = Math.hypot(wp.x - lastPos[0], wp.z - lastPos[1]) / M;
      if (dm < 20) distanceTraveledM += dm;
    }
    lastPos = [wp.x, wp.z];
    updateShadow();
  }

  function setSki(id) {
    if (!SKIS[id] || id === skiId) return;
    skiId = id;
    rider.setSki(SKIS[id]);
    for (const side of ['l', 'r']) {
      skiMeshes[side].geometry = skiArt[id][side];
      skiMeshes[side].material = skiArt[id].material;
    }
  }

  function setFeel(next) {
    feel = { ...feel, ...next };
    rider.setFeel(feel);
  }

  function telemetry() {
    const s = rider.state;
    const down = mode !== 'ride';
    return {
      speed: s.speed,
      kmh: s.speed * 3.6 * feel.hudScale,
      snowType: s.snow.rock ? 'rock' : s.snow.ice ? 'ice' : s.snow.firm > 0.6 ? 'groomed' : s.snow.depth > 0.3 ? 'deep powder' : 'powder',
      snowDepth: s.snow.depth,
      airborne: !s.grounded && s.airTime > 0.12,
      tuck: s.tuck,
      wobble: s.wobble,
      stumble: s.stumble > 0,
      trick: trick && clock - trick.at < 2.2 ? trick.text : null,
      wipedOut: down,
      wipeoutReason: down ? crash?.reason : null,
      yardsale: down && !!crash?.yardsale,
      ski: skiId,
    };
  }

  function setVisible(on) {
    root.visible = !!on && active;
  }

  function destroy() {
    active = false;
    if (skier) skier.destroy();
    skier = null;
    snowfield.dispose();
    powder.texture.dispose();
    scene.remove(root);
    sprayTex.dispose();
    sprayGeom.dispose();
    sprayMat.dispose();
    shadowTex.dispose();
  }

  return {
    spawn,
    restart,
    standUp,
    step,
    worldPosition,
    setVisible,
    destroy,
    setSki,
    setFeel,
    feel: () => feel,
    ski: () => skiId,
    rider,
    skiArt, // per model: the painted meshes and material (the art is material.map.image)
    terrain: rideTerrain,
    snowfield,
    powder,
    telemetry,
    distanceM: () => distanceTraveledM,
    isActive: () => active,
    isWipedOut: () => mode !== 'ride',
  };
}
