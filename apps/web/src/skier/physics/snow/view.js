// Snow lab page (/tools/skier/snow/).
// Drives a pair of skis under a rigid sled on a small slope slice using the
// ski <-> snow contact module, draws per-station forces, flex, groove and
// carve arc, lets the user edit snow numbers live, and runs the validation
// scenarios in the browser.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  createSnow, SNOW, SNOW_KEYS, snowType, flat, plane, powderPit, bump, mixed,
} from "./index.mjs";
import { skiSled, standOn, launch, rotate } from "./sled.mjs";
import { scenarios, runScenario, formatValue } from "./scenarios.mjs";
import { snowSki } from "../../ski/index.mjs";

const DT = 1 / 480;
const SUBSTEPS = 8;
const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

const TERRAINS = [
  { id: "flat", label: "Flat", build: (s) => flat({ snow: s }) },
  { id: "s10", label: "10°", build: (s) => plane({ angle: 10, snow: s }) },
  { id: "s15", label: "15°", build: (s) => plane({ angle: 15, snow: s }) },
  { id: "s25", label: "25°", build: (s) => plane({ angle: 25, snow: s }) },
  { id: "pit", label: "Powder pit", build: (s) => powderPit(plane({ angle: 12, snow: s }), { x0: 6, x1: 18, z0: -4, z1: 4, depth: 0.8 }) },
  { id: "bump", label: "Bump", build: (s) => bump(plane({ angle: 15, snow: s }), { x0: 8, length: 4, height: 0.5 }) },
  { id: "mixed", label: "Mixed", build: (s) => mixed({ angle: 12, snow: s }) },
];

const CONTROLS = [
  { key: "load", label: "Load", min: 200, max: 2400, step: 10, unit: "N", fmt: (v) => `${Math.round(v)} N` },
  { key: "foreAft", label: "Fore/aft", min: -0.25, max: 0.25, step: 0.01, unit: "m", fmt: (v) => `${(v * 100).toFixed(0)} cm` },
  { key: "edge", label: "Edge", min: -65, max: 65, step: 1, unit: "°", fmt: (v) => `${v.toFixed(0)}°` },
  { key: "steer", label: "Attack", min: -45, max: 45, step: 1, unit: "°", fmt: (v) => `${v.toFixed(0)}°` },
  { key: "stance", label: "Stance", min: 0.16, max: 0.5, step: 0.02, unit: "m", fmt: (v) => `${(v * 100).toFixed(0)} cm` },
  { key: "speed", label: "Speed", min: 0, max: 25, step: 0.5, unit: "m/s", fmt: (v) => `${v.toFixed(1)}` },
];

const SNOW_FIELDS = [
  { key: "H", label: "H", step: 0.005 },
  { key: "S", label: "S", step: 0.01 },
  { key: "k", label: "k", step: 5 },
  { key: "n", label: "n", step: 0.1 },
  { key: "depth", label: "depth", step: 0.05 },
  { key: "rho0", label: "rho0", step: 10 },
  { key: "rhoF", label: "rhoF", step: 10 },
  { key: "mu0", label: "mu0", step: 0.005 },
  { key: "muV", label: "muV", step: 0.005 },
  { key: "muT", label: "muT", step: 0.01 },
  { key: "muS", label: "muS", step: 0.01 },
];

const state = {
  terrain: "s15",
  snow: "hardpack",
  load: 902,
  foreAft: 0,
  edge: 35,
  steer: 0,
  stance: 0.3,
  speed: 10,
  lockYaw: false,
  lockPitch: false,
  slow: 1,
  showArrows: true,
  showFlex: true,
  follow: true,
  running: false,
  paused: false,
};

let customSnow = { ...SNOW.hardpack };

// ---------------------------------------------------------------- URL state
function readUrl() {
  const q = new URLSearchParams(location.search);
  if (q.has("t") && TERRAINS.some((x) => x.id === q.get("t"))) state.terrain = q.get("t");
  if (q.has("s") && SNOW[q.get("s")]) state.snow = q.get("s");
  for (const c of CONTROLS) {
    if (q.has(c.key)) {
      const v = Number(q.get(c.key));
      if (Number.isFinite(v)) state[c.key] = Math.min(c.max, Math.max(c.min, v));
    }
  }
  if (q.has("ly")) state.lockYaw = q.get("ly") === "1";
  if (q.has("lp")) state.lockPitch = q.get("lp") === "1";
  if (q.has("sl")) state.slow = Number(q.get("sl")) || 1;
  customSnow = { ...SNOW[state.snow] };
}

function writeUrl() {
  const q = new URLSearchParams();
  q.set("t", state.terrain);
  q.set("s", state.snow);
  for (const c of CONTROLS) q.set(c.key, String(state[c.key]));
  if (state.lockYaw) q.set("ly", "1");
  if (state.lockPitch) q.set("lp", "1");
  if (state.slow !== 1) q.set("sl", String(state.slow));
  history.replaceState(null, "", `?${q.toString()}`);
}

readUrl();

// ----------------------------------------------------------------- Three.js
const canvas = document.getElementById("stage");
const strip = document.getElementById("strip");
const stripCtx = strip.getContext("2d");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x050505, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 16 / 10, 0.1, 400);
camera.position.set(-4, 3.2, 5.5);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

scene.add(new THREE.AmbientLight(0xffffff, 0.65));
const sun = new THREE.DirectionalLight(0xffffff, 0.9);
sun.position.set(10, 20, 12);
scene.add(sun);

// Dynamic scene groups
const terrainGroup = new THREE.Group();
scene.add(terrainGroup);

const skiGroup = new THREE.Group();
scene.add(skiGroup);

const arrowsGroup = new THREE.Group();
scene.add(arrowsGroup);

const trailGroup = new THREE.Group();
scene.add(trailGroup);

const arcLine = new THREE.Line(
  new THREE.BufferGeometry(),
  new THREE.LineBasicMaterial({ color: 0xcc99ff }),
);
scene.add(arcLine);

// Ski visuals: two ribbons (built from stations) + station dots
const skiSpec = snowSki("allMountain", 13);
const N = skiSpec.stations.length;
const COLOR_AIR = new THREE.Color(0x666666);
const COLOR_CARVE = new THREE.Color(0x7dff9b);
const COLOR_SKID = new THREE.Color(0xff6b5a);

const skiVisuals = [0, 1].map(() => {
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 2 * 3);
  const idx = [];
  for (let i = 0; i < N - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, b, c, b, d, c);
  }
  geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geom.setIndex(idx);
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshStandardMaterial({ color: 0xe6e6e6, roughness: 0.45, side: THREE.DoubleSide }),
  );
  skiGroup.add(mesh);

  const dotGeom = new THREE.SphereGeometry(0.022, 8, 6);
  const dots = Array.from({ length: N }, () => {
    const m = new THREE.Mesh(dotGeom, new THREE.MeshBasicMaterial({ color: 0x666666 }));
    skiGroup.add(m);
    return m;
  });

  // Force lines: 3 per station (normal, lateral, glide)
  const makeLine = (hex) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: hex }));
    arrowsGroup.add(l);
    return l;
  };
  const normalLines = makeLine(0xffffff);
  const lateralLines = makeLine(0xffd400);
  const glideLines = makeLine(0x4cc9ff);

  // Track behind boot
  const MAX_TRAIL = 600;
  const trailPos = new Float32Array(MAX_TRAIL * 3);
  const trailGeom = new THREE.BufferGeometry();
  trailGeom.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  trailGeom.setDrawRange(0, 0);
  const trail = new THREE.Line(trailGeom, new THREE.LineBasicMaterial({ color: 0x555555 }));
  trailGroup.add(trail);

  return { mesh, dots, normalLines, lateralLines, glideLines, trail, trailPos, trailCount: 0, MAX_TRAIL };
});

// Load block above skis
const loadBox = new THREE.Mesh(
  new THREE.BoxGeometry(0.28, 0.24, 0.42),
  new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true }),
);
skiGroup.add(loadBox);

// ------------------------------------------------------------------ terrain
let currentTerrain = null;
function rebuildTerrainMesh() {
  while (terrainGroup.children.length) {
    const ch = terrainGroup.children.pop();
    ch.geometry?.dispose();
    ch.material?.dispose();
  }
  const t = currentTerrain;
  const xMin = -6, xMax = 66, zMin = -24, zMax = 24;
  const nx = 96, nz = 64;
  const geom = new THREE.BufferGeometry();
  const verts = new Float32Array((nx + 1) * (nz + 1) * 3);
  const colors = new Float32Array((nx + 1) * (nz + 1) * 3);
  const indices = [];
  const col = new THREE.Color();

  for (let iz = 0; iz <= nz; iz++) {
    const z = zMin + (iz / nz) * (zMax - zMin);
    for (let ix = 0; ix <= nx; ix++) {
      const x = xMin + (ix / nx) * (xMax - xMin);
      const s = t.snowTypeAt(x, z);
      const y = t.heightAt(x, z) + (s.depth || 0);
      const k = iz * (nx + 1) + ix;
      verts[k * 3] = x; verts[k * 3 + 1] = y; verts[k * 3 + 2] = z;
      if (s.name === "ice") col.setHex(0x162433);
      else if (s.name === "powder") col.setHex(0x252a33);
      else if (s.name === "crud") col.setHex(0x241f1c);
      else if (s.name === "spring slush") col.setHex(0x222628);
      else col.setHex(0x161616);
      // Grid lines every 2 m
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
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }),
  ));
}

// --------------------------------------------------------------- simulation
let snow = null;
let sled = null;
let lastOut = null;
let prevTarget = new THREE.Vector3();

function buildSim() {
  const tDef = TERRAINS.find((x) => x.id === state.terrain) || TERRAINS[2];
  currentTerrain = tDef.build(customSnow);
  rebuildTerrainMesh();

  sled = skiSled({
    load: state.load,
    foreAft: state.foreAft,
    comHeight: 0.35,
    stance: state.stance,
    edge: state.edge,
    steer: state.steer,
    lock: { roll: true, yaw: state.lockYaw, pitch: state.lockPitch },
  });
  standOn(sled, currentTerrain, 0, 0, [1, 0, 0], 0.002);
  if (state.speed > 0) {
    const a = state.steer * DEG;
    launch(sled, state.speed * Math.cos(a), -state.speed * Math.sin(a));
  }
  snow = createSnow({ terrain: currentTerrain, skis: [skiSpec, skiSpec] });
  lastOut = snow.step(sled.records(DT));
  snow.reset();

  for (const v of skiVisuals) {
    v.trailCount = 0;
    v.trail.geometry.setDrawRange(0, 0);
  }
  prevTarget.set(sled.state.p[0], sled.state.p[1], sled.state.p[2]);
  controls.target.copy(prevTarget);
  camera.position.set(prevTarget.x - 4.2, prevTarget.y + 3.0, prevTarget.z + 5.2);
  state.running = false;
  state.paused = false;
  updateButtons();
  renderVisuals();
}

function stepFrame(substeps = SUBSTEPS) {
  for (let i = 0; i < substeps; i++) {
    lastOut = snow.step(sled.records(DT));
    sled.step(lastOut, DT);
  }
  for (let s = 0; s < 2; s++) {
    const v = skiVisuals[s];
    const st = lastOut[s].stations[N >> 1];
    if (v.trailCount < v.MAX_TRAIL) {
      const k = v.trailCount * 3;
      v.trailPos[k] = st.point[0];
      v.trailPos[k + 1] = st.point[1] + 0.01;
      v.trailPos[k + 2] = st.point[2];
      v.trailCount++;
      v.trail.geometry.attributes.position.needsUpdate = true;
      v.trail.geometry.setDrawRange(0, v.trailCount);
    }
  }
}

// ----------------------------------------------------------------- drawing
function setSeg(attr, i, p, vec, scale) {
  const k = i * 6;
  attr.array[k] = p[0]; attr.array[k + 1] = p[1]; attr.array[k + 2] = p[2];
  attr.array[k + 3] = p[0] + vec[0] * scale;
  attr.array[k + 4] = p[1] + vec[1] * scale;
  attr.array[k + 5] = p[2] + vec[2] * scale;
}

function renderVisuals() {
  if (!sled || !lastOut) return;
  const recs = sled.records(DT);
  const flexScale = state.showFlex ? 10 : 1;
  arrowsGroup.visible = state.showArrows;

  loadBox.position.set(sled.state.p[0], sled.state.p[1], sled.state.p[2]);
  loadBox.quaternion.set(sled.state.q[0], sled.state.q[1], sled.state.q[2], sled.state.q[3]);

  for (let s = 0; s < 2; s++) {
    const v = skiVisuals[s];
    const rec = recs[s];
    const out = lastOut[s];
    const g = snow.skis[s];
    const pos = v.mesh.geometry.attributes.position;
    const nAttr = v.normalLines.geometry.attributes.position;
    const lAttr = v.lateralLines.geometry.attributes.position;
    const gAttr = v.glideLines.geometry.attributes.position;

    const tx = rotate(rec.orientation, [1, 0, 0]);
    const ny = rotate(rec.orientation, [0, 1, 0]);
    const bz = rotate(rec.orientation, [0, 0, 1]);

    for (let i = 0; i < N; i++) {
      const st = out.stations[i];
      const x = g.x[i];
      const zz = g.z0[i] + st.deflection * flexScale;
      const hw = g.yEdge[i];
      const cx = rec.position[0] + x * tx[0] + zz * ny[0];
      const cy = rec.position[1] + x * tx[1] + zz * ny[1];
      const cz = rec.position[2] + x * tx[2] + zz * ny[2];

      const k = i * 2;
      pos.setXYZ(k, cx - hw * bz[0], cy - hw * bz[1], cz - hw * bz[2]);
      pos.setXYZ(k + 1, cx + hw * bz[0], cy + hw * bz[1], cz + hw * bz[2]);

      v.dots[i].position.set(st.point[0], st.point[1], st.point[2]);
      v.dots[i].material.color.copy(
        st.state === "carve" ? COLOR_CARVE : st.state === "skid" ? COLOR_SKID : COLOR_AIR,
      );

      const fScale = 0.002;
      setSeg(nAttr, i, st.point, [st.normal[0] * st.normalForce, st.normal[1] * st.normalForce, st.normal[2] * st.normalForce], fScale);
      setSeg(lAttr, i, st.point, [st.lateral[0] * st.lateralForce, st.lateral[1] * st.lateralForce, st.lateral[2] * st.lateralForce], fScale);
      setSeg(gAttr, i, st.point, [st.tangent[0] * st.longitudinalForce, st.tangent[1] * st.longitudinalForce, st.tangent[2] * st.longitudinalForce], fScale * 5);
    }
    pos.needsUpdate = true;
    v.mesh.geometry.computeVertexNormals();
    nAttr.needsUpdate = true;
    lAttr.needsUpdate = true;
    gAttr.needsUpdate = true;
  }

  // Carve arc from ski 0 turn radius
  const R = lastOut[0].turnRadius;
  if (Number.isFinite(R) && R < 120) {
    const rec = recs[0];
    const sign = lastOut[0].edgeAngle >= 0 ? 1 : -1;
    const fwd = rotate(rec.orientation, [1, 0, 0]);
    const nrm = currentTerrain.normalAt(rec.position[0], rec.position[2]);
    // lateral right in snow plane
    const lat = [
      fwd[1] * nrm[2] - fwd[2] * nrm[1],
      fwd[2] * nrm[0] - fwd[0] * nrm[2],
      fwd[0] * nrm[1] - fwd[1] * nrm[0],
    ];
    const ll = Math.hypot(lat[0], lat[1], lat[2]) || 1;
    lat[0] /= ll; lat[1] /= ll; lat[2] /= ll;
    const cx = rec.position[0] + sign * lat[0] * R;
    const cz = rec.position[2] + sign * lat[2] * R;
    const pts = [];
    const baseAngle = Math.atan2(rec.position[2] - cz, rec.position[0] - cx);
    const span = Math.min(Math.PI * 0.6, 10 / R);
    for (let i = -20; i <= 20; i++) {
      const a = baseAngle + (i / 20) * span;
      const px = cx + Math.cos(a) * R;
      const pz = cz + Math.sin(a) * R;
      const py = currentTerrain.heightAt(px, pz) + (currentTerrain.snowTypeAt(px, pz).depth || 0) + 0.03;
      pts.push(new THREE.Vector3(px, py, pz));
    }
    arcLine.geometry.setFromPoints(pts);
    arcLine.visible = true;
  } else {
    arcLine.visible = false;
  }

  if (state.follow) {
    const dx = sled.state.p[0] - prevTarget.x;
    const dy = sled.state.p[1] - prevTarget.y;
    const dz = sled.state.p[2] - prevTarget.z;
    controls.target.set(sled.state.p[0], sled.state.p[1], sled.state.p[2]);
    camera.position.x += dx;
    camera.position.y += dy;
    camera.position.z += dz;
    prevTarget.set(sled.state.p[0], sled.state.p[1], sled.state.p[2]);
  }

  drawStrip();
  updateReadout();
}

function drawStrip() {
  const w = strip.clientWidth || 600;
  const h = strip.clientHeight || 150;
  if (strip.width !== w * devicePixelRatio || strip.height !== h * devicePixelRatio) {
    strip.width = w * devicePixelRatio;
    strip.height = h * devicePixelRatio;
  }
  const ctx = stripCtx;
  ctx.save();
  ctx.scale(devicePixelRatio, devicePixelRatio);
  ctx.fillStyle = "#050505";
  ctx.fillRect(0, 0, w, h);

  const out = lastOut[0];
  const g = snow.skis[0];
  const pad = 28;
  const xMin = g.x[0], xMax = g.x[N - 1];
  const sx = (x) => pad + ((x - xMin) / (xMax - xMin)) * (w - 2 * pad);
  const y0 = h * 0.62;
  const yScale = 500; // 1 mm -> 0.5 px (exaggerated)

  // Snow line
  ctx.strokeStyle = "#444";
  ctx.beginPath();
  ctx.moveTo(pad, y0);
  ctx.lineTo(w - pad, y0);
  ctx.stroke();

  // Undeflected ski
  ctx.strokeStyle = "#555";
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const px = sx(g.x[i]), py = y0 - g.z0[i] * yScale;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Deflected ski + penetration bars
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const st = out.stations[i];
    const px = sx(g.x[i]);
    const py = y0 - (g.z0[i] + st.deflection) * yScale + st.penetration * yScale * 0.5;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();

  for (let i = 0; i < N; i++) {
    const st = out.stations[i];
    const px = sx(g.x[i]);
    const py = y0 - (g.z0[i] + st.deflection) * yScale + st.penetration * yScale * 0.5;
    ctx.fillStyle = st.state === "carve" ? "#7dff9b" : st.state === "skid" ? "#ff6b5a" : "#666";
    ctx.fillRect(px - 3, py - 3, 6, 6);
    if (st.normalForce > 0) {
      const fh = Math.min(48, st.normalForce * 0.12);
      ctx.strokeStyle = "#fff";
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, py - fh);
      ctx.stroke();
    }
  }

  ctx.fillStyle = "#888";
  ctx.font = "11px monospace";
  ctx.fillText("TAIL", pad, h - 8);
  ctx.fillText("TIP", w - pad - 20, h - 8);
  ctx.fillText("SKI 0 FLEX & NORMAL LOAD", pad, 16);
  ctx.restore();
}

const readoutEl = document.getElementById("readout");
const clockEl = document.getElementById("clock");

function updateReadout() {
  const o0 = lastOut[0], o1 = lastOut[1];
  const speed = Math.hypot(sled.state.v[0], sled.state.v[1], sled.state.v[2]);
  const totalLoad = o0.load + o1.load;
  const cop = totalLoad > 0 ? (o0.centreOfPressure * o0.load + o1.centreOfPressure * o1.load) / totalLoad : 0;
  const sink = 0.5 * (o0.sinkDepth + o1.sinkDepth);
  const R = o0.turnRadius;
  let carve = 0, skid = 0;
  for (const o of lastOut) for (const st of o.stations) { if (st.state === "carve") carve++; else if (st.state === "skid") skid++; }

  clockEl.textContent = `t = ${sled.state.t.toFixed(2)} s`;
  readoutEl.innerHTML = `
    <tr><th>Metric</th><th>Value</th><th>Metric</th><th>Value</th></tr>
    <tr><td>Edge angle</td><td>${(o0.edgeAngle * RAD).toFixed(1)}°</td><td>Attack angle</td><td>${(o0.attackAngle * RAD).toFixed(1)}°</td></tr>
    <tr><td>Normal load</td><td>${totalLoad.toFixed(0)} N</td><td>CoP from boot</td><td>${(cop * 100).toFixed(1)} cm</td></tr>
    <tr><td>Turn radius</td><td>${Number.isFinite(R) && R < 500 ? `${R.toFixed(1)} m` : "∞"}</td><td>Speed</td><td>${speed.toFixed(2)} m/s</td></tr>
    <tr><td>Sink depth</td><td>${(sink * 1000).toFixed(2)} mm</td><td>Stations (C/S/A)</td><td>${carve} / ${skid} / ${2 * N - carve - skid}</td></tr>
  `;
}

// ---------------------------------------------------------------------- UI
const terrainsEl = document.getElementById("terrains");
for (const t of TERRAINS) {
  const b = document.createElement("button");
  b.className = "ld-chip";
  b.textContent = t.label;
  b.dataset.id = t.id;
  b.addEventListener("click", () => {
    state.terrain = t.id;
    syncChips();
    writeUrl();
    buildSim();
  });
  terrainsEl.appendChild(b);
}

const snowsEl = document.getElementById("snows");
for (const k of SNOW_KEYS) {
  const b = document.createElement("button");
  b.className = "ld-chip";
  b.textContent = SNOW[k].name;
  b.dataset.id = k;
  b.addEventListener("click", () => {
    state.snow = k;
    customSnow = { ...SNOW[k] };
    syncChips();
    syncSnowInputs();
    writeUrl();
    buildSim();
  });
  snowsEl.appendChild(b);
}

const controlsEl = document.getElementById("controls");
for (const c of CONTROLS) {
  const lbl = document.createElement("label");
  lbl.textContent = c.label;
  const inp = document.createElement("input");
  inp.type = "range";
  inp.min = String(c.min);
  inp.max = String(c.max);
  inp.step = String(c.step);
  inp.value = String(state[c.key]);
  const out = document.createElement("output");
  out.textContent = c.fmt(state[c.key]);
  inp.addEventListener("input", () => {
    state[c.key] = Number(inp.value);
    out.textContent = c.fmt(state[c.key]);
    writeUrl();
    if (!state.running) buildSim();
    else if (c.key === "edge" || c.key === "steer") {
      sled.setMount(0, { edge: state.edge, steer: state.steer });
      sled.setMount(1, { edge: state.edge, steer: state.steer });
    }
  });
  controlsEl.append(lbl, inp, out);
}

const snowNumsEl = document.getElementById("snowNums");
const snowInputs = {};
for (const f of SNOW_FIELDS) {
  const lbl = document.createElement("label");
  lbl.textContent = f.label;
  const inp = document.createElement("input");
  inp.type = "number";
  inp.step = String(f.step);
  inp.addEventListener("change", () => {
    const raw = inp.value.trim();
    customSnow[f.key] = raw === "" ? null : Number(raw);
    buildSim();
  });
  snowInputs[f.key] = inp;
  snowNumsEl.append(lbl, inp);
}

function syncSnowInputs() {
  for (const f of SNOW_FIELDS) {
    const v = customSnow[f.key];
    snowInputs[f.key].value = v == null ? "" : String(v);
  }
}

function syncChips() {
  for (const b of terrainsEl.children) b.classList.toggle("is-active", b.dataset.id === state.terrain);
  for (const b of snowsEl.children) b.classList.toggle("is-active", b.dataset.id === state.snow);
  for (const b of document.querySelectorAll("#slows [data-slow]")) {
    b.classList.toggle("is-active", Number(b.dataset.slow) === state.slow);
  }
}

const releaseBtn = document.getElementById("release");
const pauseBtn = document.getElementById("pause");
const stepBtn = document.getElementById("step");
const resetBtn = document.getElementById("reset");
const lockYawBtn = document.getElementById("lockYaw");
const lockPitchBtn = document.getElementById("lockPitch");
const showArrowsBtn = document.getElementById("showArrows");
const showFlexBtn = document.getElementById("showFlex");
const followBtn = document.getElementById("follow");

function updateButtons() {
  releaseBtn.classList.toggle("is-active", state.running && !state.paused);
  pauseBtn.classList.toggle("is-active", state.paused);
  lockYawBtn.classList.toggle("is-active", state.lockYaw);
  lockPitchBtn.classList.toggle("is-active", state.lockPitch);
  showArrowsBtn.classList.toggle("is-active", state.showArrows);
  showFlexBtn.classList.toggle("is-active", state.showFlex);
  followBtn.classList.toggle("is-active", state.follow);
}

releaseBtn.addEventListener("click", () => { state.running = true; state.paused = false; updateButtons(); });
pauseBtn.addEventListener("click", () => { state.paused = !state.paused; updateButtons(); });
stepBtn.addEventListener("click", () => { state.running = true; state.paused = true; stepFrame(SUBSTEPS); renderVisuals(); updateButtons(); });
resetBtn.addEventListener("click", () => buildSim());
lockYawBtn.addEventListener("click", () => { state.lockYaw = !state.lockYaw; writeUrl(); buildSim(); });
lockPitchBtn.addEventListener("click", () => { state.lockPitch = !state.lockPitch; writeUrl(); buildSim(); });
showArrowsBtn.addEventListener("click", () => { state.showArrows = !state.showArrows; updateButtons(); renderVisuals(); });
showFlexBtn.addEventListener("click", () => { state.showFlex = !state.showFlex; updateButtons(); renderVisuals(); });
followBtn.addEventListener("click", () => { state.follow = !state.follow; updateButtons(); });

for (const b of document.querySelectorAll("#slows [data-slow]")) {
  b.addEventListener("click", () => { state.slow = Number(b.dataset.slow); syncChips(); writeUrl(); });
}

// ------------------------------------------------------------- tests panel
const runTestsBtn = document.getElementById("runTests");
const testSummaryEl = document.getElementById("testSummary");
const testsEl = document.getElementById("tests");

runTestsBtn.addEventListener("click", () => {
  testsEl.innerHTML = "";
  let passed = 0, total = 0;
  const t0 = performance.now();
  for (const sc of scenarios) {
    const res = runScenario(sc);
    total++;
    if (res.pass) passed++;
    const det = document.createElement("details");
    if (!res.pass) det.open = true;
    const sum = document.createElement("summary");
    sum.innerHTML = `<span class="id">${res.id}</span><span class="title">${res.title}</span><span class="${res.pass ? "pass" : "fail"}">${res.pass ? "PASS" : "FAIL"}</span>`;
    det.appendChild(sum);
    const tbl = document.createElement("table");
    tbl.innerHTML = `<tr><th>Check</th><th>Measured</th><th>Expected</th><th>Status</th><th>Note</th></tr>` +
      res.rows.map((r) => `<tr><td>${r.name}</td><td>${formatValue(r.measured)} ${r.unit || ""}</td><td>${r.expected} ${r.tolerance || ""}</td><td class="${r.pass ? "pass" : "fail"}">${r.pass ? "ok" : "fail"}</td><td class="note">${r.note || ""}</td></tr>`).join("");
    det.appendChild(tbl);
    testsEl.appendChild(det);
  }
  testSummaryEl.textContent = `${passed}/${total} passed in ${(performance.now() - t0).toFixed(0)} ms`;
});

// -------------------------------------------------------------------- loop
function resize() {
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 400;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

syncChips();
syncSnowInputs();
buildSim();

let accum = 0;
let lastTime = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dtWall = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (state.running && !state.paused) {
    accum += dtWall * state.slow;
    const stepDt = SUBSTEPS * DT;
    while (accum >= stepDt) {
      stepFrame(SUBSTEPS);
      accum -= stepDt;
    }
    renderVisuals();
  }
  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(tick);
