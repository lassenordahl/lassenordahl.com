// /tools/skier/ski/: pick a ski preset, edit its spec, see the shape, the
// stiffness along it, the snow stations, and a quasi-static bend under load.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  PRESETS, PRESET_NAMES, DEFAULT_PRESET, LAYUPS, MEASURED, mergeSpec, normalizeSpec, createSki, stations as stationList,
  bendSki, cantileverFrequency, torsionFactor, fitCircle, DEG,
} from "./index.mjs";
import { updateSkiGeometry } from "./mesh-three.mjs";

const $ = (s) => document.querySelector(s);
const YELLOW = "#ffd400", ORANGE = "#ff5a1f", BLUE = "#6aa0ff";

// Spec sliders. `f` converts the shown unit to SI.
const FIELDS = [
  { col: "A", group: "Planform" },
  { key: "L", label: "Length", path: "length", unit: "cm", f: 0.01, min: 120, max: 220, step: 0.5 },
  { key: "mo", label: "Mount", path: "mountOffset", unit: "cm", f: 0.01, min: -20, max: 5, step: 0.5 },
  { key: "wt", label: "Tip width", path: "width.tip", unit: "mm", f: 0.001, min: 60, max: 160, step: 0.5 },
  { key: "ww", label: "Waist", path: "width.waist", unit: "mm", f: 0.001, min: 55, max: 140, step: 0.5 },
  { key: "wl", label: "Tail width", path: "width.tail", unit: "mm", f: 0.001, min: 55, max: 155, step: 0.5 },
  { key: "rw", label: "R underfoot", path: "sidecut.waist", unit: "m", f: 1, min: 8, max: 45, step: 0.1, radius: true },
  { key: "rt", label: "R tip", path: "sidecut.tip", unit: "m", f: 1, min: 8, max: 45, step: 0.1, radius: true },
  { key: "rl", label: "R tail", path: "sidecut.tail", unit: "m", f: 1, min: 8, max: 45, step: 0.1, radius: true },
  { key: "wa", label: "Underfoot arc", path: "sidecut.waistArc", unit: "cm", f: 0.01, min: 0, max: 120, step: 1 },
  { key: "tw", label: "Tail to widest", path: "tailWidest", unit: "cm", f: 0.01, min: 1, max: 50, step: 0.5 },
  { key: "ts", label: "Tip shape", path: "tipShape", unit: "", f: 1, min: 1.5, max: 6, step: 0.1 },
  { key: "ls", label: "Tail shape", path: "tailShape", unit: "", f: 1, min: 1.5, max: 8, step: 0.1 },
  { col: "A", group: "Camber and rocker" },
  { key: "cb", label: "Camber", path: "camber", unit: "mm", f: 0.001, min: -8, max: 15, step: 0.5 },
  { key: "cp", label: "Camber peak", path: "camberPeak", unit: "cm", f: 0.01, min: -20, max: 20, step: 0.5 },
  { key: "tc", label: "Tip contact", path: "tip.contact", unit: "cm", f: 0.01, min: 5, max: 60, step: 0.5 },
  { key: "tr", label: "Tip rise", path: "tip.rise", unit: "mm", f: 0.001, min: 0, max: 130, step: 1 },
  { key: "tk", label: "Tip rocker", path: "tip.rocker", unit: "mm", f: 0.001, min: 0, max: 80, step: 1 },
  { key: "lc", label: "Tail contact", path: "tail.contact", unit: "cm", f: 0.01, min: 0, max: 60, step: 0.5 },
  { key: "lr", label: "Tail rise", path: "tail.rise", unit: "mm", f: 0.001, min: 0, max: 130, step: 1 },
  { key: "lk", label: "Tail rocker", path: "tail.rocker", unit: "mm", f: 0.001, min: 0, max: 80, step: 1 },
  { col: "B", group: "Construction" },
  { key: "hm", label: "Thickness", path: "thickness.max", unit: "mm", f: 0.001, min: 8, max: 26, step: 0.1 },
  { key: "hp", label: "Thick zone", path: "thickness.plateau", unit: "cm", f: 0.01, min: 0, max: 100, step: 1 },
  { key: "hx", label: "Taper", path: "thickness.taper", unit: "", f: 1, min: 0.5, max: 3, step: 0.05 },
  { key: "ht", label: "Tip thick", path: "thickness.tip", unit: "mm", f: 0.001, min: 2, max: 10, step: 0.1 },
  { key: "hl", label: "Tail thick", path: "thickness.tail", unit: "mm", f: 0.001, min: 2, max: 10, step: 0.1 },
  { key: "m", label: "Mass", path: "mass", unit: "kg", f: 1, min: 0.8, max: 3.5, step: 0.01 },
  { key: "bc", label: "Binding zone ±", path: "binding.clamp", unit: "cm", f: 0.01, min: 0, max: 30, step: 0.5 },
  { key: "bb", label: "Base bevel", path: "bevel.base", unit: "°", f: 1, min: 0, max: 3, step: 0.1 },
  { key: "bs", label: "Side bevel", path: "bevel.side", unit: "°", f: 1, min: 0, max: 5, step: 0.5 },
];
const LAYUP_KEYS = Object.keys(LAYUPS);

const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
function patchFor(path, value) {
  const keys = path.split(".");
  const out = {};
  let o = out;
  keys.forEach((k, i) => { o[k] = i === keys.length - 1 ? value : {}; o = o[k]; });
  return out;
}
const fmt = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : "–");

// ------------------------------------------------------------------ state

const params = new URLSearchParams(location.search);
const state = {
  preset: PRESETS[params.get("p")] ? params.get("p") : DEFAULT_PRESET,
  edits: {}, // key -> value in shown units
  layup: LAYUP_KEYS.includes(params.get("ly")) ? params.get("ly") : null,
  load: Number(params.get("load") ?? 0),
  edge: Number(params.get("edge") ?? 0),
  torsion: params.get("tor") === "1",
  topK: Number(params.get("zx") ?? 3),
  sideK: Number(params.get("zy") ?? 5),
  measured: params.get("ms") === "1",
  n: Number(params.get("n") ?? 13),
  linkR: params.get("link") !== "0",
};
for (const f of FIELDS) if (f.key && params.has(f.key)) state.edits[f.key] = Number(params.get(f.key));

function buildSpec() {
  let spec = mergeSpec(PRESETS[state.preset], {});
  spec = normalizeSpec(spec);
  for (const f of FIELDS) {
    if (!f.key || !(f.key in state.edits)) continue;
    spec = mergeSpec(spec, patchFor(f.path, state.edits[f.key] * f.f));
  }
  if (state.layup) spec = { ...spec, layup: LAYUPS[state.layup] };
  return spec;
}

function writeURL() {
  const q = new URLSearchParams();
  q.set("p", state.preset);
  for (const [k, v] of Object.entries(state.edits)) q.set(k, String(+v.toFixed(4)));
  if (state.layup) q.set("ly", state.layup);
  if (state.load) q.set("load", state.load);
  if (state.edge) q.set("edge", state.edge);
  if (state.torsion) q.set("tor", "1");
  if (state.topK !== 3) q.set("zx", state.topK);
  if (state.sideK !== 5) q.set("zy", state.sideK);
  if (state.measured) q.set("ms", "1");
  if (state.n !== 13) q.set("n", state.n);
  if (!state.linkR) q.set("link", "0");
  history.replaceState(null, "", "?" + q);
}

// ------------------------------------------------------------------ 3D

const canvas = $("#gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x0b0b0b, 1);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x404858, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(-1, 4, 3);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, 2, 0.01, 50);
camera.position.set(-1.6, 1.2, 2.6);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0.05, 0, 0);

const skiGroup = new THREE.Group();
scene.add(skiGroup);
const skiGeo = new THREE.BufferGeometry();
const skiMesh = new THREE.Mesh(skiGeo, new THREE.MeshLambertMaterial({ color: 0xf2d14b }));
skiGroup.add(skiMesh);
const boot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.1), new THREE.MeshLambertMaterial({ color: 0xcfcfcf, transparent: true, opacity: 0.35 }));
skiGroup.add(boot);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.2), new THREE.MeshLambertMaterial({ color: 0xe8eef6, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const grid = new THREE.GridHelper(3, 30, 0x555555, 0x333333);
scene.add(grid);

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}
function frame() {
  resize();
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ SVG

const W = 1000, PAD = 24;
const svg = (h, body) => `<svg viewBox="0 0 ${W} ${h}" xmlns="http://www.w3.org/2000/svg" font-family="Berkeley Mono, ui-monospace, monospace" font-size="11">${body}</svg>`;
const path = (pts, attrs) => `<path d="${pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("")}" fill="none" ${attrs}/>`;
const text = (x, y, s, attrs = "") => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="#888" ${attrs}>${s}</text>`;
const vline = (x, y0, y1, attrs) => `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${y0}" y2="${y1}" ${attrs}/>`;

function samplesOf(ski, n = 400) {
  const { tail, tip } = ski.ends;
  return Array.from({ length: n + 1 }, (_, i) => tail + ((tip - tail) * i) / n);
}

// Circles of the sidecut, fitted to the outline on each arc.
function sidecutCircles(ski) {
  const { tail, tip } = ski.widest;
  const w = ski.waistAt;
  const mF = ski.sidecut.front.m, mB = ski.sidecut.back.m;
  const ranges = ski.spec.sidecut.waistArc > 0 && mF < ski.sidecut.front.reach - 0.02 && mB < ski.sidecut.back.reach - 0.02
    ? [[tail, w - mB], [w - mB, w + mF], [w + mF, tip]]
    : [[tail, tip]];
  return ranges.map(([a, b]) => {
    const pts = Array.from({ length: 41 }, (_, i) => { const x = a + 0.01 + ((b - a - 0.02) * i) / 40; return [x, ski.halfWidth(x)]; });
    return { ...fitCircle(pts), a, b };
  });
}

function drawTop(ski, st) {
  const L = ski.ends.tip - ski.ends.tail;
  const sx = (W - 2 * PAD) / L, zs = sx * state.topK;
  const maxHW = Math.max(ski.spec.width.tip, ski.spec.width.tail) / 2;
  const H = Math.round(2 * maxHW * zs + 70);
  const mid = H / 2 + 6;
  const X = (x) => PAD + (x - ski.ends.tail) * sx;
  const xs = samplesOf(ski);
  const right = xs.map((x) => [X(x), mid - ski.halfWidth(x) * zs]);
  const left = xs.map((x) => [X(x), mid + ski.halfWidth(x) * zs]).reverse();
  let body = `<path d="M${[...right, ...left].map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join("L")}Z" fill="rgba(242,209,75,0.12)" stroke="#fff" stroke-width="1.2"/>`;
  body += `<line x1="${X(ski.ends.tail)}" x2="${X(ski.ends.tip)}" y1="${mid}" y2="${mid}" stroke="#333"/>`;
  // Sidecut circles, upper (right) edge and mirrored.
  for (const c of sidecutCircles(ski)) {
    if (!Number.isFinite(c.radius)) continue;
    for (const sgn of [1, -1]) {
      const pts = [];
      for (let x = ski.ends.tail - 0.05; x <= ski.ends.tip + 0.05; x += L / 300) {
        const d = c.radius ** 2 - (x - c.cx) ** 2;
        if (d < 0) continue;
        const hw = c.cy - Math.sqrt(d);
        const y = mid - sgn * hw * zs;
        if (y < -20 || y > H + 20) continue;
        pts.push([X(x), y]);
      }
      if (pts.length > 1) body += path(pts, `stroke="${YELLOW}" stroke-width="1" stroke-dasharray="4 4" opacity="0.8"`);
    }
    const xm = (c.a + c.b) / 2;
    body += text(X(xm) - 30, mid - ski.halfWidth(xm) * zs - 8, `R ${c.radius.toFixed(1)} m`, `fill="${YELLOW}"`);
  }
  // Marks: boot, waist, widest points, contact points, stations.
  body += vline(X(0), 4, H - 4, `stroke="#888" stroke-dasharray="2 3"`) + text(X(0) + 4, H - 6, "boot");
  body += vline(X(ski.waistAt), mid - 6, mid + 6, `stroke="#fff"`) + text(X(ski.waistAt) + 4, mid + ski.halfWidth(ski.waistAt) * zs + 14, "waist");
  for (const x of [ski.widest.tail, ski.widest.tip]) body += vline(X(x), mid - ski.halfWidth(x) * zs - 6, mid + ski.halfWidth(x) * zs + 6, `stroke="#fff" stroke-width="0.6"`);
  for (const x of [ski.contactPoints.tail, ski.contactPoints.tip]) body += `<circle cx="${X(x)}" cy="${mid}" r="3" fill="none" stroke="#fff"/>`;
  for (const s of st) body += `<circle cx="${X(s.x)}" cy="${mid}" r="2" fill="${ORANGE}"/>`;
  $("#top").innerHTML = svg(H, body);
}

function drawSide(ski, st, bend) {
  const H = 230, Y0 = H - 34;
  const L = ski.ends.tip - ski.ends.tail;
  const sx = (W - 2 * PAD) / L, ys = sx * state.sideK;
  const X = (x) => PAD + (x - ski.ends.tail) * sx, Y = (h) => Y0 - h * ys;
  const xs = samplesOf(ski);
  const v = sampledBend(bend);
  let body = `<line x1="0" x2="${W}" y1="${Y0}" y2="${Y0}" stroke="#444"/>`;
  body += path(xs.map((x) => [X(x), Y(ski.baseHeight(x) + ski.thickness(x))]), `stroke="#666" stroke-width="1"`);
  body += path(xs.map((x) => [X(x), Y(ski.baseHeight(x))]), `stroke="#fff" stroke-width="1.4"`);
  const flat = state.edge === 0;
  const shift = flat ? bend.floor : 0;
  if (state.load > 0 || state.edge > 0) body += path(xs.map((x) => [X(x), Y(ski.baseHeight(x) + v(x) - shift)]), `stroke="${YELLOW}" stroke-width="1.4"`);
  for (const x of [ski.contactPoints.tail, ski.contactPoints.tip]) body += `<circle cx="${X(x)}" cy="${Y0}" r="3" fill="none" stroke="#fff"/>`;
  for (const s of st) body += vline(X(s.x), Y0 + 4, Y0 + 12, `stroke="${ORANGE}" stroke-width="2"`);
  body += vline(X(0), 4, H - 4, `stroke="#888" stroke-dasharray="2 3"`) + text(X(0) + 4, H - 6, "boot");
  body += text(PAD, 14, `height ×${state.sideK}` + (flat ? "" : " · edged: loaded base in the ski's own frame, boot held still"));
  // Scale bar: 10 mm of height.
  body += vline(W - PAD, Y0, Y(0.01), `stroke="#888"`) + text(W - PAD - 44, Y(0.01) + 4, "10 mm");
  $("#side").innerHTML = svg(H, body);
}

function drawCurves(ski, st) {
  const H = 250, Y0 = H - 26, top = 16;
  const L = ski.ends.tip - ski.ends.tail;
  const sx = (W - 2 * PAD) / L;
  const X = (x) => PAD + (x - ski.ends.tail) * sx;
  const xs = samplesOf(ski, 300);
  const ei = xs.map(ski.EI), gj = xs.map(ski.GJ), th = xs.map(ski.thickness), ml = xs.map(ski.massPerLength);
  const ref = MEASURED.xalibu171;
  const maxS = Math.max(...ei, ...gj, ...(state.measured ? ref.EI : [])) * 1.05;
  const yS = (v) => Y0 - (v / maxS) * (Y0 - top);
  const scaled = (vals) => { const m = Math.max(...vals) * 1.05; return (v) => Y0 - (v / m) * (Y0 - top); };
  const yT = scaled(th), yM = scaled(ml);
  let body = "";
  const stepS = maxS > 800 ? 200 : 100;
  for (let g = stepS; g < maxS; g += stepS) body += `<line x1="${PAD}" x2="${W - PAD}" y1="${yS(g)}" y2="${yS(g)}" stroke="#222"/>` + text(W - PAD + 2, yS(g) + 4, g, `font-size="9"`);
  body += `<line x1="0" x2="${W}" y1="${Y0}" y2="${Y0}" stroke="#444"/>`;
  body += path(xs.map((x, i) => [X(x), yM(ml[i])]), `stroke="#666" stroke-width="1"`);
  body += path(xs.map((x, i) => [X(x), yT(th[i])]), `stroke="${BLUE}" stroke-width="1"`);
  body += path(xs.map((x, i) => [X(x), yS(gj[i])]), `stroke="${YELLOW}" stroke-width="1.4"`);
  body += path(xs.map((x, i) => [X(x), yS(ei[i])]), `stroke="#fff" stroke-width="1.6"`);
  if (state.measured) {
    ref.x.forEach((x, i) => {
      if (x < ski.ends.tail || x > ski.ends.tip) return;
      body += `<circle cx="${X(x)}" cy="${yS(ref.EI[i])}" r="2.5" fill="none" stroke="#fff"/>`;
      body += `<circle cx="${X(x)}" cy="${yS(ref.GJ[i])}" r="2.5" fill="none" stroke="${YELLOW}"/>`;
    });
  }
  for (const s of st) body += vline(X(s.x), Y0 + 4, Y0 + 12, `stroke="${ORANGE}" stroke-width="2"`);
  body += vline(X(0), top, Y0, `stroke="#888" stroke-dasharray="2 3"`);
  for (const x of [ski.contactPoints.tail, ski.contactPoints.tip]) body += `<circle cx="${X(x)}" cy="${Y0}" r="3" fill="none" stroke="#fff"/>`;
  body += text(PAD, 12, "N m² (EI, GJ)");
  $("#curves").innerHTML = svg(H, body);
  const peak = (vals) => xs[vals.indexOf(Math.max(...vals))];
  $("#curvesOut").innerHTML =
    `EI peak <b>${fmt(Math.max(...ei))}</b> N m² at ${fmt(peak(ei) * 100)} cm, mean over the contact length <b>${fmt(ski.EImean)}</b>; ` +
    `GJ peak <b>${fmt(Math.max(...gj))}</b>, mean <b>${fmt(ski.GJmean)}</b>. ` +
    `Thickness ${fmt(ski.spec.thickness.max * 1000, 1)} mm under the binding; mass per length ${fmt(Math.max(...ml), 2)} kg/m at most. ` +
    `First bending mode as a cantilever from the boot: forebody <b>${fmt(cantileverFrequency(ski, "tip"), 1)} Hz</b>, ` +
    `afterbody ${fmt(cantileverFrequency(ski, "tail"), 1)} Hz (measured forebodies 9.9-13.6 Hz). ` +
    (state.measured ? `Circles: ${ref.name}, Brousseau &amp; Lussier Desbiens 2018, digitised.` : "") +
    (ski.calibration.EI !== 1 ? ` EI scaled ×${fmt(ski.calibration.EI, 2)} to the spec's mean.` : "");
}

function sampledBend(bend) {
  const { x, v } = bend;
  return (q) => {
    if (q <= x[0]) return v[0];
    if (q >= x[x.length - 1]) return v[v.length - 1];
    let i = 0;
    while (x[i + 1] < q) i++;
    return v[i] + ((q - x[i]) / (x[i + 1] - x[i])) * (v[i + 1] - v[i]);
  };
}

function drawStations(st) {
  const head = ["#", "x cm", "width mm", "sidecut mm", "base mm", "EI", "EIeff", "k N/mm", "kT N m/rad", "mass g", ""];
  const rows = st.map((s) => [
    s.i, fmt(s.x * 100, 1), fmt(s.width * 1000, 1), fmt(s.sidecutOffset * 1000, 1), fmt(s.baseHeight * 1000, 1),
    fmt(s.EI), fmt(s.EIeff), s.clamped ? "∞" : fmt(s.k / 1000, 1), s.clamped ? "∞" : fmt(s.kTorsion), fmt(s.mass * 1000),
    s.clamped ? "binding" : s.inContact ? "contact" : "off",
  ]);
  $("#stations").innerHTML = `<tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>` + rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("");
}

// ------------------------------------------------------------------ panel

const inputs = {};
function buildPanel() {
  let col = null;
  for (const f of FIELDS) {
    if (f.group) {
      col = f.col === "A" ? $("#specA") : $("#specB");
      const g = document.createElement("div");
      g.className = "group ld-label";
      g.textContent = f.group;
      col.append(g);
      if (f.group === "Construction") {
        const lab = document.createElement("span"); lab.className = "ld-label"; lab.textContent = "Layup";
        const sel = document.createElement("select");
        sel.style.cssText = "background:#000;color:#fff;border:1px solid var(--ld-rule);font:inherit;padding:2px 4px;grid-column:2 / 4";
        sel.add(new Option("preset's", ""));
        for (const k of LAYUP_KEYS) sel.add(new Option(k, k));
        sel.value = state.layup ?? "";
        sel.addEventListener("change", () => { state.layup = sel.value || null; schedule(); });
        col.append(lab, sel);
        inputs.layup = sel;
      }
      continue;
    }
    const label = document.createElement("label");
    label.className = "ld-label";
    label.textContent = f.label;
    const input = document.createElement("input");
    Object.assign(input, { type: "range", min: f.min, max: f.max, step: f.step, id: "f-" + f.key });
    label.htmlFor = input.id;
    const out = document.createElement("output");
    input.addEventListener("input", () => {
      const val = Number(input.value);
      if (f.radius && state.linkR) {
        for (const k of ["rw", "rt", "rl"]) state.edits[k] = val;
        state.edits.wa = 0;
      } else state.edits[f.key] = val;
      schedule();
    });
    col.append(label, input, out);
    inputs[f.key] = { input, out, f };
  }
}

function syncPanel(spec, ski) {
  for (const f of FIELDS) {
    if (!f.key) continue;
    const { input, out } = inputs[f.key];
    let si = get(spec, f.path);
    if (f.key === "m" && si == null) si = ski.mass;
    const shown = si / f.f;
    if (document.activeElement !== input) input.value = shown;
    const edited = f.key in state.edits;
    out.textContent = `${fmt(shown, f.step < 0.1 ? 2 : f.step < 1 ? 1 : 0)} ${f.unit}`;
    out.style.color = edited ? YELLOW : "";
  }
  inputs.layup.value = state.layup ?? "";
}

// ------------------------------------------------------------------ update

let pending = false;
function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; update(); });
}

function update() {
  const spec = buildSpec();
  let ski;
  try {
    ski = createSki(spec);
  } catch (e) {
    $("#warnings").hidden = false;
    $("#warnings").textContent = String(e.message || e);
    return;
  }
  const edge = state.edge * DEG;
  const bend = bendSki(ski, { load: state.load, edgeAngle: edge });
  const tau = torsionFactor(ski);
  updateSkiGeometry(skiGeo, ski, {
    deflection: { x: bend.x, v: bend.v },
    twist: state.torsion ? { edgeAngle: edge, torsionFactor: tau } : null,
  });
  skiGroup.rotation.set(-edge, 0, bend.pitch);
  boot.position.set(0, ski.baseHeight(0) + ski.thickness(0) + ski.spec.binding.standHeight + 0.06, 0);
  floor.position.y = bend.floor;
  grid.position.y = bend.floor - 0.0005;

  const st = stationList(ski, state.n);
  drawTop(ski, st);
  drawSide(ski, st, bend);
  drawCurves(ski, st);
  drawStations(st);
  syncPanel(spec, ski);

  $("#model").textContent = spec.model ?? spec.name;
  $("#loadVal").textContent = `${state.load} N`;
  $("#edgeVal").textContent = `${state.edge}°`;
  const rc = ski.sidecutRadius * Math.cos(edge);
  $("#bendOut").innerHTML = state.edge === 0
    ? `Camber pressed out (boot on the floor) at <b>${fmt(bend.pressLoad)} N</b>. ` +
      (state.load > 0 ? `At ${state.load} N the forebody and afterbody carry <b>${fmt(bend.carried)} N</b>, the boot ${fmt(bend.bootContact)} N.` : "Raise the load to press the ski flat; tilt it to edge.")
    : `Edged ${state.edge}°: the edge under the boot reaches a rigid floor at <b>${fmt(bend.pressLoad)} N</b> ` +
      `(reverse camber ${fmt(ski.sidecutDepth * Math.tan(edge) * 1000, 1)} mm at the widest points). ` +
      `Edge footprint radius <b>${fmt(bend.footprintRadius, 1)} m</b>; fully pressed it tends to R cos θ = ${fmt(rc, 1)} m. ` +
      (state.torsion ? `Torsion factor ${fmt(tau, 2)}: tip and tail hold ${fmt(state.edge * (1 - tau), 0)}°.` : "");
  $("#topOut").innerHTML =
    `Length ${fmt(ski.length * 100, 1)} cm · contact length <b>${fmt(ski.contactLength * 100, 1)} cm</b> · sidecut (widest to widest) ${fmt(ski.sidecutLength * 100, 1)} cm · ` +
    `effective edge ${fmt(ski.effectiveEdge * 100, 1)} cm · waist ${fmt(ski.waistAt * 100, 1)} cm from the boot, which sits ${fmt(-ski.mountOffset * 100, 1)} cm behind the chord centre · ` +
    `sidecut radius (3-point) <b>${fmt(ski.sidecutRadius, 1)} m</b>, as FIS measure it ${Number.isFinite(ski.isoRadius) ? fmt(ski.isoRadius, 1) + " m" : "n/a (widest points inside the ISO stations)"} · ` +
    `depth ${fmt(ski.sidecutDepth * 1000, 1)} mm · mass ${fmt(ski.mass, 2)} kg${ski.spec.mass ? "" : " (laminate)"}, centre ${fmt(ski.centreOfMass * 100, 1)} cm ahead of the boot.`;
  const warn = ski.warnings.join(" ");
  $("#warnings").hidden = !warn;
  $("#warnings").textContent = warn;
  $("#json").value = JSON.stringify(spec, null, 1);
  writeURL();
}

// ------------------------------------------------------------------ wiring

function chips(container, values, current, onPick) {
  for (const el of container.querySelectorAll(".ld-chip")) {
    el.classList.toggle("is-on", Number(el.dataset.k) === current);
    el.addEventListener("click", () => {
      for (const c of container.querySelectorAll(".ld-chip")) c.classList.toggle("is-on", c === el);
      onPick(Number(el.dataset.k));
    });
  }
}

function toggle(el, on, onChange) {
  el.classList.toggle("is-on", on);
  el.setAttribute("aria-pressed", on);
  el.addEventListener("click", () => {
    on = !on;
    el.classList.toggle("is-on", on);
    el.setAttribute("aria-pressed", on);
    onChange(on);
  });
}

function start() {
  const presetBox = $("#presets");
  for (const name of PRESET_NAMES) {
    const chip = document.createElement("button");
    chip.className = "ld-chip" + (name === state.preset ? " is-on" : "");
    chip.textContent = PRESETS[name].name;
    chip.title = PRESETS[name].model;
    chip.addEventListener("click", () => {
      state.preset = name;
      state.edits = {};
      state.layup = null;
      for (const c of presetBox.children) c.classList.toggle("is-on", c === chip);
      const sc = normalizeSpec(PRESETS[name]).sidecut;
      state.linkR = sc.tip === sc.waist && sc.tail === sc.waist;
      $("#linkR").classList.toggle("is-on", state.linkR);
      schedule();
    });
    presetBox.append(chip);
  }
  buildPanel();
  const load = $("#load"), edge = $("#edge"), nst = $("#nst");
  load.value = state.load; edge.value = state.edge; nst.value = state.n;
  load.addEventListener("input", () => { state.load = Number(load.value); schedule(); });
  edge.addEventListener("input", () => { state.edge = Number(edge.value); schedule(); });
  nst.addEventListener("input", () => { state.n = Number(nst.value); $("#nstVal").textContent = state.n; schedule(); });
  $("#nstVal").textContent = state.n;
  chips($("#topScale"), null, state.topK, (k) => { state.topK = k; schedule(); });
  chips($("#sideScale"), null, state.sideK, (k) => { state.sideK = k; schedule(); });
  toggle($("#twist"), state.torsion, (on) => { state.torsion = on; schedule(); });
  toggle($("#measured"), state.measured, (on) => { state.measured = on; schedule(); });
  toggle($("#linkR"), state.linkR, (on) => { state.linkR = on; schedule(); });
  $("#reset").addEventListener("click", () => { state.edits = {}; state.layup = null; schedule(); });
  update();
  requestAnimationFrame(frame);
}

start();
