// Skier ragdoll & slope-slice playground (/tools/ski/ragdoll/).
// Connects the Jolt active ragdoll (body/index.mjs), the pose library
// (pose/index.mjs), the real ski-snow contact module (snow/index.mjs) or
// stub snow, and the box skier renderer (rig.mjs).

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createSkierBody, SKI_SPEC } from "./index.mjs";
import { qaxis, RAD, DEG } from "./math.mjs";
import { createSnow, flat, plane, bump, powderPit, SNOW } from "../snow/index.mjs";
import { snowSki } from "../../ski/index.mjs";
import { skiGeometry } from "../../ski/mesh-three.mjs";
import { createSkier } from "../../rig.mjs";
import { buildLibrary, CYCLES, sequence, sample } from "../../pose/index.mjs";

const TERRAINS = [
  { id: "flat", label: "Flat", build: (s) => flat({ snow: s }) },
  { id: "s15", label: "15° slab", build: (s) => plane({ angle: 15, snow: s }) },
  { id: "s25", label: "25° slab", build: (s) => plane({ angle: 25, snow: s }) },
  { id: "bump", label: "Bump 15°", build: (s) => bump(plane({ angle: 15, snow: s }), { x0: 8, length: 4, height: 0.5 }) },
  { id: "pit", label: "Powder pit", build: (s) => powderPit(plane({ angle: 12, snow: s }), { x0: 5, x1: 18, z0: -4, z1: 4, depth: 0.8 }) },
];

const SNOW_MODES = [
  { id: "hardpack", label: "Hardpack (real)", snow: SNOW.hardpack, real: true },
  { id: "ice", label: "Ice (real)", snow: SNOW.ice, real: true },
  { id: "powder", label: "Powder (real)", snow: SNOW.powder, real: true },
  { id: "stub", label: "Stub snow", snow: SNOW.hardpack, real: false },
];

const CONTROLS = [
  { key: "speed", label: "Launch", min: 0, max: 20, step: 0.5, fmt: (v) => `${v.toFixed(1)} m/s` },
  { key: "gains", label: "Gains", min: 0.1, max: 2.0, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
  { key: "caps", label: "Caps", min: 0.2, max: 2.0, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
  { key: "din", label: "DIN", min: 4, max: 12, step: 0.5, fmt: (v) => v.toFixed(1) },
];

const state = {
  terrain: "s15",
  snowMode: "hardpack",
  target: "cycle:gs",
  speed: 6,
  gains: 1.0,
  caps: 1.0,
  din: 7.0,
  pinned: false,
  paused: false,
  slow: 1,
  follow: true,
  skeleton: false,
};

function readUrl() {
  const q = new URLSearchParams(location.search);
  if (q.has("t") && TERRAINS.some((x) => x.id === q.get("t"))) state.terrain = q.get("t");
  if (q.has("sm") && SNOW_MODES.some((x) => x.id === q.get("sm"))) state.snowMode = q.get("sm");
  if (q.has("tg")) state.target = q.get("tg");
  for (const c of CONTROLS) {
    if (q.has(c.key)) {
      const v = Number(q.get(c.key));
      if (Number.isFinite(v)) state[c.key] = Math.min(c.max, Math.max(c.min, v));
    }
  }
  if (q.has("pin")) state.pinned = q.get("pin") === "1";
  if (q.has("sl")) state.slow = Number(q.get("sl")) || 1;
}

function writeUrl() {
  const q = new URLSearchParams();
  q.set("t", state.terrain);
  q.set("sm", state.snowMode);
  q.set("tg", state.target);
  for (const c of CONTROLS) q.set(c.key, String(state[c.key]));
  if (state.pinned) q.set("pin", "1");
  if (state.slow !== 1) q.set("sl", String(state.slow));
  history.replaceState(null, "", `?${q.toString()}`);
}

readUrl();

// ----------------------------------------------------------------- Three.js
const canvas = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x050505, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 16 / 10, 0.1, 400);
camera.position.set(-4.5, 3.2, 5.5);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

scene.add(new THREE.AmbientLight(0xffffff, 0.65));
const sun = new THREE.DirectionalLight(0xffffff, 0.9);
sun.position.set(10, 20, 12);
scene.add(sun);

const terrainGroup = new THREE.Group();
scene.add(terrainGroup);

// Box skier rig (for body) + independent Jolt ski meshes (yellow attached, red released)
const rig = createSkier();
rig.showSkis(false);
scene.add(rig.group);

const skiMeshMat = new THREE.MeshLambertMaterial({ color: 0xf2d14b });
const skiMeshMatRel = new THREE.MeshLambertMaterial({ color: 0xff6b5a });
const skiGeom = skiGeometry("allMountain");
// skiGeometry has +x forward, +y up, +z right; body ski frame has +z forward, +y up, +x left -> rotate -90 deg about Y
skiGeom.rotateY(-Math.PI / 2);
const freeSkiMeshes = {
  l: new THREE.Mesh(skiGeom, skiMeshMat),
  r: new THREE.Mesh(skiGeom, skiMeshMat),
};
scene.add(freeSkiMeshes.l, freeSkiMeshes.r);

// Contact point dots
const MAX_CONTACTS = 64;
const contactPos = new Float32Array(MAX_CONTACTS * 3);
const contactGeom = new THREE.BufferGeometry();
contactGeom.setAttribute("position", new THREE.BufferAttribute(contactPos, 3));
contactGeom.setDrawRange(0, 0);
const contactPoints = new THREE.Points(
  contactGeom,
  new THREE.PointsMaterial({ color: 0xffd400, size: 0.07 }),
);
scene.add(contactPoints);

function rebuildTerrainMesh(t) {
  while (terrainGroup.children.length) {
    const ch = terrainGroup.children.pop();
    ch.geometry?.dispose();
    ch.material?.dispose();
  }
  const xMin = -8, xMax = 72, zMin = -18, zMax = 18;
  const nx = 96, nz = 48;
  const geom = new THREE.BufferGeometry();
  const verts = new Float32Array((nx + 1) * (nz + 1) * 3);
  const colors = new Float32Array((nx + 1) * (nz + 1) * 3);
  const indices = [];
  const col = new THREE.Color();

  for (let iz = 0; iz <= nz; iz++) {
    const z = zMin + (iz / nz) * (zMax - zMin);
    for (let ix = 0; ix <= nx; ix++) {
      const x = xMin + (ix / nx) * (xMax - xMin);
      const s = t.snowTypeAt ? t.snowTypeAt(x, z) : SNOW.hardpack;
      const y = t.heightAt(x, z) + (s.depth || 0);
      const k = iz * (nx + 1) + ix;
      verts[k * 3] = x; verts[k * 3 + 1] = y; verts[k * 3 + 2] = z;
      col.setHex(s.name === "powder" ? 0x252a33 : s.name === "ice" ? 0x162433 : 0x161616);
      const gx = Math.abs(((x % 2) + 2) % 2 - 1);
      const gz = Math.abs(((z % 2) + 2) % 2 - 1);
      if (gx > 0.94 || gz > 0.94) col.offsetHSL(0, 0, 0.06);
      colors[k * 3] = col.r; colors[k * 3 + 1] = col.g; colors[k * 3 + 2] = col.b;
    }
  }
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * (nx + 1) + ix, b = a + 1, c = a + (nx + 1), d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  geom.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  terrainGroup.add(new THREE.Mesh(
    geom,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
  ));
}

// --------------------------------------------------------------- simulation
let library = null;
let skier = null;
let currentSeq = null;
let currentPose = null;
let prevTarget = new THREE.Vector3();

function updateTargetSelection() {
  if (!library) return;
  if (state.target.startsWith("cycle:")) {
    const key = state.target.slice(6);
    const cyc = CYCLES[key] || CYCLES.gs;
    currentSeq = sequence(library, cyc.steps, { loop: true });
    currentPose = null;
  } else {
    currentSeq = null;
    currentPose = library.get(state.target) || library.get(library.keys[0]) || null;
  }
}

async function buildSim() {
  if (skier) { skier.destroy(); skier = null; }
  const tDef = TERRAINS.find((x) => x.id === state.terrain) || TERRAINS[1];
  const sDef = SNOW_MODES.find((x) => x.id === state.snowMode) || SNOW_MODES[0];
  const terrain = tDef.build(sDef.snow);
  rebuildTerrainMesh(terrain);

  const skiSpec = snowSki("allMountain", 13);
  const snow = sDef.real ? createSnow({ terrain, skis: [skiSpec, skiSpec] }) : null;

  skier = await createSkierBody({
    terrain,
    snow,
    din: state.din,
    pinned: state.pinned,
    heading: Math.PI / 2,
    position: state.pinned ? [0, terrain.heightAt(0, 0) + 1.25, 0] : undefined,
  });
  skier.recordContacts(true);
  skier.setGainScale(state.gains);
  skier.setCapScale(state.caps);

  if (!state.pinned && state.speed > 0) {
    const a = (terrain.angle || 0) * DEG;
    const vx = state.speed * Math.cos(a);
    const vy = -state.speed * Math.sin(a);
    skier.placeAll(skier.bodies.pelvis.position(), qaxis([0, 1, 0], Math.PI / 2), [vx, vy, 0], [0, 0, 0]);
  }

  updateTargetSelection();
  applyPoseForTime(0);

  const p = skier.bodies.pelvis.position();
  prevTarget.set(p[0], p[1], p[2]);
  controls.target.copy(prevTarget);
  camera.position.set(p[0] - 4.2, p[1] + 2.4, p[2] + 5.2);
  renderSkier(true);
}

function applyPoseForTime(t) {
  if (!skier) return;
  const pose = currentSeq ? sample(currentSeq, t) : currentPose;
  if (pose) skier.setPoseTarget(pose);
}

const clockEl = document.getElementById("clock");
const readoutEl = document.getElementById("readout");
const jointTableEl = document.getElementById("jointTable");

let fpsSmoothed = 60;
let simMsSmoothed = 0;
let lastHudAt = 0;

function renderSkier(forceHud = false) {
  if (!skier) return;
  const j17 = skier.joints17();
  rig.pose({ joints: j17 }, { settled: true });
  rig.showSkeleton(state.skeleton);

  // Always render 3D ski meshes at Jolt's actual ski rigid-body transforms
  for (const s of ["l", "r"]) {
    const b = skier.bodies[`${s}ski`];
    const rel = skier.bindings[s].released;
    const m = freeSkiMeshes[s];
    const p = b.position();
    const q = b.rotation();
    m.position.set(p[0], p[1], p[2]);
    m.quaternion.set(q[0], q[1], q[2], q[3]);
    m.material = rel ? skiMeshMatRel : skiMeshMat;
  }

  // Contacts
  const cs = skier.contacts();
  const n = Math.min(cs.length, MAX_CONTACTS);
  for (let i = 0; i < n; i++) {
    contactPos[i * 3] = cs[i].point[0];
    contactPos[i * 3 + 1] = cs[i].point[1];
    contactPos[i * 3 + 2] = cs[i].point[2];
  }
  contactGeom.attributes.position.needsUpdate = true;
  contactGeom.setDrawRange(0, n);

  const p = skier.bodies.pelvis.position();
  if (state.follow) {
    const dx = p[0] - prevTarget.x, dy = p[1] - prevTarget.y, dz = p[2] - prevTarget.z;
    controls.target.set(p[0], p[1], p[2]);
    camera.position.x += dx; camera.position.y += dy; camera.position.z += dz;
    prevTarget.set(p[0], p[1], p[2]);
  }

  const nowHud = performance.now();
  if (!forceHud && nowHud - lastHudAt < 100) return;
  lastHudAt = nowHud;

  const v = skier.bodies.torso.velocity();
  const spd = Math.hypot(v[0], v[1], v[2]);
  const snowOut = skier.lastSnow();
  const load = snowOut
    ? ((skier.bindings.l.released ? 0 : snowOut[0].load) + (skier.bindings.r.released ? 0 : snowOut[1].load))
    : 0;
  const bl = skier.bindings.l, br = skier.bindings.r;
  const bText = (b) => b.released ? `<span class="warn">POP (${b.releaseReason})</span>` : `<span class="ok">ON</span>`;

  clockEl.textContent = `t = ${skier.time().toFixed(2)} s · ${skier.isRagdoll() ? "RAGDOLL" : "ACTIVE"} · ${fpsSmoothed.toFixed(0)} fps (${simMsSmoothed.toFixed(1)} ms sim)`;
  readoutEl.innerHTML = `
    <tr><th>Metric</th><th>Value</th><th>Metric</th><th>Value</th></tr>
    <tr><td>Speed</td><td>${spd.toFixed(2)} m/s</td><td>Snow load</td><td>${load.toFixed(0)} N</td></tr>
    <tr><td>L binding</td><td>${bText(bl)}</td><td>R binding</td><td>${bText(br)}</td></tr>
    <tr><td>Joint stretch</td><td>${(skier.maxJointStretch() * 1000).toFixed(2)} mm</td><td>Contacts</td><td>${cs.length}</td></tr>
  `;

  const errs = skier.jointErrors();
  jointTableEl.innerHTML = `<tr><th>Joint</th><th>Error</th></tr>` +
    Object.entries(errs).map(([k, val]) => `<tr><td>${k}</td><td>${val.toFixed(1)}°</td></tr>`).join("");
}

// ---------------------------------------------------------------------- UI
const terrainsEl = document.getElementById("terrains");
for (const t of TERRAINS) {
  const b = document.createElement("button");
  b.className = "ld-chip";
  b.textContent = t.label;
  b.dataset.id = t.id;
  b.addEventListener("click", () => { state.terrain = t.id; syncChips(); writeUrl(); buildSim(); });
  terrainsEl.appendChild(b);
}

const snowModesEl = document.getElementById("snowModes");
for (const s of SNOW_MODES) {
  const b = document.createElement("button");
  b.className = "ld-chip";
  b.textContent = s.label;
  b.dataset.id = s.id;
  b.addEventListener("click", () => { state.snowMode = s.id; syncChips(); writeUrl(); buildSim(); });
  snowModesEl.appendChild(b);
}

const controlsEl = document.getElementById("controls");
for (const c of CONTROLS) {
  const lbl = document.createElement("label");
  lbl.textContent = c.label;
  const inp = document.createElement("input");
  inp.type = "range";
  inp.min = String(c.min); inp.max = String(c.max); inp.step = String(c.step);
  inp.value = String(state[c.key]);
  const out = document.createElement("output");
  out.textContent = c.fmt(state[c.key]);
  inp.addEventListener("input", () => {
    state[c.key] = Number(inp.value);
    out.textContent = c.fmt(state[c.key]);
    writeUrl();
    if (!skier) return;
    if (c.key === "gains") skier.setGainScale(state.gains);
    else if (c.key === "caps") skier.setCapScale(state.caps);
    else if (c.key === "din") skier.setDin(state.din);
  });
  controlsEl.append(lbl, inp, out);
}

const targetSelect = document.getElementById("targetSelect");
targetSelect.addEventListener("change", () => {
  state.target = targetSelect.value;
  writeUrl();
  updateTargetSelection();
  applyPoseForTime(skier ? skier.time() : 0);
});

const pinBtn = document.getElementById("pinBtn");
const pauseBtn = document.getElementById("pauseBtn");
const followBtn = document.getElementById("followBtn");
const skelBtn = document.getElementById("skelBtn");

function syncChips() {
  for (const b of terrainsEl.children) b.classList.toggle("is-active", b.dataset.id === state.terrain);
  for (const b of snowModesEl.children) b.classList.toggle("is-active", b.dataset.id === state.snowMode);
  for (const b of document.querySelectorAll("#slows [data-slow]")) {
    b.classList.toggle("is-active", Number(b.dataset.slow) === state.slow);
  }
  pinBtn.classList.toggle("is-active", state.pinned);
  pauseBtn.classList.toggle("is-active", state.paused);
  followBtn.classList.toggle("is-active", state.follow);
  skelBtn.classList.toggle("is-active", state.skeleton);
}

document.getElementById("ragdollBtn").addEventListener("click", () => skier && skier.dropToRagdoll());
document.getElementById("recoverBtn").addEventListener("click", () => skier && skier.recover());
document.getElementById("pushBtn").addEventListener("click", () => skier && skier.push([260, 40, 120], "torso"));
document.getElementById("tripLBtn").addEventListener("click", () => skier && skier.trip("l", 140));
document.getElementById("tripRBtn").addEventListener("click", () => skier && skier.trip("r", 140));
document.getElementById("fallFwdBtn").addEventListener("click", () => {
  if (!skier) return;
  skier.push([380, -80, 0], "torso");
  skier.bodies.lski.addImpulse([-120, 0, 0]);
  skier.bodies.rski.addImpulse([-120, 0, 0]);
});
document.getElementById("releaseBtn").addEventListener("click", () => {
  if (!skier) return;
  skier.releaseBinding("l", "manual");
  skier.releaseBinding("r", "manual");
  renderSkier(true);
});
pauseBtn.addEventListener("click", () => { state.paused = !state.paused; syncChips(); });
document.getElementById("stepBtn").addEventListener("click", () => {
  if (!skier) return;
  state.paused = true; syncChips();
  applyPoseForTime(skier.time());
  skier.stepFrame();
  renderSkier(true);
});
document.getElementById("resetBtn").addEventListener("click", () => buildSim());
pinBtn.addEventListener("click", () => { state.pinned = !state.pinned; syncChips(); writeUrl(); buildSim(); });
followBtn.addEventListener("click", () => { state.follow = !state.follow; syncChips(); });
skelBtn.addEventListener("click", () => { state.skeleton = !state.skeleton; syncChips(); renderSkier(); });

for (const b of document.querySelectorAll("#slows [data-slow]")) {
  b.addEventListener("click", () => { state.slow = Number(b.dataset.slow); syncChips(); writeUrl(); });
}

function resize() {
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 400;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// Boot: load poses.json, populate selector, initialize Jolt sim
(async () => {
  try {
    const res = await fetch("/tools/ski/poses/poses.json");
  const data = await res.json();
  library = buildLibrary(data);

  const optGroupC = document.createElement("optgroup");
  optGroupC.label = "Cycles";
  for (const [k, c] of Object.entries(CYCLES)) {
    const o = document.createElement("option");
    o.value = `cycle:${k}`;
    o.textContent = `Cycle: ${c.label}`;
    optGroupC.appendChild(o);
  }
  const optGroupP = document.createElement("optgroup");
  optGroupP.label = "Poses";
  for (const k of library.keys.filter((x) => !x.endsWith("m"))) {
    const e = library.get(k);
    const o = document.createElement("option");
    o.value = k;
    o.textContent = `${k} · ${e.label}`;
    optGroupP.appendChild(o);
  }
  targetSelect.append(optGroupC, optGroupP);
  targetSelect.value = state.target;

  syncChips();
  await buildSim();

  let accum = 0;
  let last = performance.now();
  const DT_SUB = 1 / 480;
  function tick(now) {
    requestAnimationFrame(tick);
    const dtMs = Math.max(1, now - last);
    const dtWall = Math.min(0.05, dtMs / 1000);
    last = now;
    fpsSmoothed = fpsSmoothed * 0.9 + (1000 / dtMs) * 0.1;
    if (skier && !state.paused) {
      accum += dtWall * state.slow;
      const steps = Math.min(16, Math.floor(accum / DT_SUB));
      if (steps > 0) {
        const t0 = performance.now();
        applyPoseForTime(skier.time());
        for (let i = 0; i < steps; i++) skier.stepSubstep(DT_SUB);
        const simMs = performance.now() - t0;
        simMsSmoothed = simMsSmoothed * 0.9 + simMs * 0.1;
        accum -= steps * DT_SUB;
      }
      renderSkier(false);
    }
    controls.update();
    renderer.render(scene, camera);
  }
    requestAnimationFrame(tick);
  } catch (err) {
    clockEl.textContent = `ERR: ${err && err.message ? err.message : String(err)}`;
    console.error(err);
  }
})();

export { SKI_SPEC };
