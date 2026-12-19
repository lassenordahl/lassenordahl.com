// /tools/ski/play/: the box skier moving between poses. All of the motion
// comes from ./pose/ (headless); this file is the stage, the transport and
// the graph picture.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createSkier } from "./rig.mjs";
import {
  CYCLES, between, buildGraph, buildLibrary, features, layout, mirrorKey, sample, sequence, toPositions, toVectors,
} from "./pose/index.mjs";

const $ = (s) => document.querySelector(s);
const FRAME = 1 / 30; // one frame-step, seconds of sequence time
const TRAVEL = 9; // metres of snow a second sliding under the skier
const AIR = 0.9; // metres the skier is lifted when fully off the snow
const MODES = ["cycle", "ab", "graph"];

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const other = (name) => (name[0] === "l" ? "r" + name.slice(1) : name[0] === "r" ? "l" + name.slice(1) : name);
// Joint arrays mirrored across the sagittal plane.
const mirrored = (joints) => Object.fromEntries(Object.entries(joints).map(([k, [x, y, z]]) => [other(k), [-x, y, z]]));

async function start() {
  const data = await (await fetch("../poses/poses.json")).json();
  const library = buildLibrary(data);
  const graph = buildGraph(library);
  const P = library.poses;
  const bases = library.keys.filter((k) => !k.endsWith("m"));
  $("#count").textContent = `${data.poses.length} poses · ${graph.nodes.length} nodes · ${graph.edges.length} moves`;
  const name = (key) => `${key} ${P[key].label}`;

  // ------------------------------------------------------------- state / URL
  const q = new URLSearchParams(location.search);
  const key = (v, fallback) => (P[v] ? v : fallback);
  const num = (v, fallback, lo, hi) => (v !== null && Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : fallback);
  const flag = (v, fallback) => (v === null ? fallback : v === "1");
  const state = {
    mode: MODES.includes(q.get("m")) ? q.get("m") : "cycle",
    cycle: CYCLES[q.get("c")] ? q.get("c") : "gs",
    a: key(q.get("a"), "41"),
    b: key(q.get("b"), "16"),
    seconds: num(q.get("s"), 0.8, 0.2, 2),
    at: graph.from[q.get("at")] ? q.get("at") : "41s",
    speed: num(q.get("sp"), 1, 0.1, 2),
    mirror: flag(q.get("mi"), false),
    flow: flag(q.get("fl"), true),
    skeleton: flag(q.get("sk"), true),
    block: flag(q.get("bx"), false),
    travel: flag(q.get("tr"), true),
    playing: flag(q.get("p"), true),
  };
  let t = num(q.get("t"), 0, 0, 1e4);
  let seq = null;
  let direction = 1; // A ⇄ B plays there and back
  let walk = [state.at]; // graph walk: the keys still ahead, from the one the skier is at

  let urlTimer = 0;
  function saveURL() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      const p = new URLSearchParams();
      p.set("m", state.mode);
      if (state.mode === "cycle") p.set("c", state.cycle);
      if (state.mode === "ab") { p.set("a", state.a); p.set("b", state.b); p.set("s", state.seconds.toFixed(2)); }
      if (state.mode === "graph") p.set("at", walk.at(-1));
      p.set("sp", state.speed.toFixed(2));
      for (const [k, v] of [["mi", state.mirror], ["fl", state.flow], ["sk", state.skeleton], ["bx", state.block], ["tr", state.travel], ["p", state.playing]]) p.set(k, v ? 1 : 0);
      if (!state.playing) p.set("t", t.toFixed(3));
      const eye = camera.position, look = controls.target;
      p.set("cam", [eye.x, eye.y, eye.z, look.x, look.y, look.z].map((n) => n.toFixed(2)).join(","));
      history.replaceState(null, "", "?" + p);
    }, 250);
  }

  // ------------------------------------------------------------------ stage
  const canvas = $("#gl");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x0b0b0b, 1);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404858, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(-3, 5, 4);
  scene.add(sun);

  // The snow: a dark floor with a 1 m grid, in the page's own black and white.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0x101010 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  scene.add(floor);
  const grid = new THREE.GridHelper(60, 60, 0x555555, 0x2c2c2c);
  scene.add(grid);

  const skier = createSkier();
  scene.add(skier.group);

  const camera = new THREE.PerspectiveCamera(32, 4 / 3, 0.1, 100);
  camera.position.set(-3.1, 1.5, -3.4);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.7, 0);
  controls.minDistance = 1.5;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.495;
  const cam = q.get("cam")?.split(",").map(Number);
  if (cam?.length === 6 && cam.every((n) => Number.isFinite(n) && Math.abs(n) < 50)) {
    camera.position.set(cam[0], cam[1], cam[2]);
    controls.target.set(cam[3], cam[4], cam[5]);
  }
  controls.update();
  controls.addEventListener("end", saveURL);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const ratio = renderer.getPixelRatio();
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  // --------------------------------------------------------------- sequences
  function build() {
    if (state.mode === "cycle") {
      const c = CYCLES[state.cycle];
      seq = sequence(library, c.steps, { loop: c.loop });
    } else if (state.mode === "ab") {
      seq = between(library, state.a, state.b, state.seconds);
    } else {
      seq = sequence(library, graph.timed(walk));
    }
    t = clamp(t, 0, seq.duration);
    $("#scrub").max = Math.max(seq.duration, 0.001);
    drawTrack();
    drawPanels();
    markGraph(true);
    saveURL();
  }

  function advance(dt) {
    if (!state.playing || seq.duration === 0) return;
    const step = dt * state.speed;
    if (state.mode === "ab") {
      t += direction * step;
      if (t >= seq.duration) { t = seq.duration; direction = -1; }
      if (t <= 0) { t = 0; direction = 1; }
    } else if (seq.loop) {
      t = (t + step) % seq.duration;
    } else {
      t = Math.min(t + step, seq.duration);
      // A finished walk rests on its last pose, ready for the next click.
      if (t >= seq.duration && state.mode === "graph" && walk.length > 1) {
        walk = [walk.at(-1)];
        t = 0;
        build();
      }
    }
  }

  // ------------------------------------------------------------------ frame
  let travelled = 0, lastDrawn = null;
  function draw() {
    resize();
    const s = sample(seq, t, { flow: state.flow ? 1 : 0 });
    let joints = toPositions(s);
    if (state.mirror) joints = mirrored(joints);
    skier.pose({ joints }, { settled: true });
    // Stand the lowest point of the body on the snow, then lift it by how airborne it is.
    skier.group.position.y = 0;
    skier.group.position.y = -skier.floor() + s.air * AIR;
    grid.position.z = state.travel ? -(travelled % 1) : 0;
    controls.update();
    renderer.render(scene, camera);

    const from = state.mirror ? mirrorKey(s.from) : s.from, to = state.mirror ? mirrorKey(s.to) : s.to;
    const stamp = `${from}>${to}`;
    if (stamp !== lastDrawn) {
      lastDrawn = stamp;
      drawRefs(from, to);
      drawTags(from, to);
      markGraph(false, s.from, s.to);
    }
    const pct = Math.round(s.u * 100);
    $("#now").textContent = from === to ? name(from) : `${name(from)}  →  ${name(to)}  ${pct}%`;
    const f = features(toVectors(joints));
    $("#numbers").textContent = `lean ${f.lean.toFixed(0)}°  edge ${f.edge.toFixed(0)}°  knees ${f.kneeL.toFixed(0)}°/${f.kneeR.toFixed(0)}°  pelvis ${f.height.toFixed(2)} m up  torso ${f.pitch.toFixed(0)}° forward`
      + (s.air > 0.01 ? `  air ${(s.air * 100).toFixed(0)}%` : "");
    $("#clock").textContent = `${t.toFixed(2)} / ${seq.duration.toFixed(2)} s`;
    if (document.activeElement !== $("#scrub")) $("#scrub").value = t;
    for (const el of $("#refs").children) el.classList.toggle("is-near", el.dataset.end === (s.u < 0.5 ? "from" : "to") || from === to);
    for (const el of $("#track").children) el.classList.toggle("is-on", Number(el.dataset.i) === s.index);
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const before = t;
    advance(dt);
    // The snow slides with the playhead, so scrubbing and frame-stepping move it too.
    if (state.playing) travelled += dt * state.speed * TRAVEL;
    else travelled += (t - before) * TRAVEL;
    draw();
    requestAnimationFrame(frame);
  }

  // --------------------------------------------------------------- readouts
  const frameOf = (k) => (P[k].frame ? `../${P[k].frame}` : ""); // authored poses have no frame behind them
  function drawRefs(from, to) {
    const refs = $("#refs");
    refs.replaceChildren();
    for (const [end, k] of from === to ? [["from", from]] : [["from", from], ["to", to]]) {
      const fig = document.createElement("figure");
      fig.dataset.end = end;
      const img = new Image();
      if (!frameOf(k)) img.hidden = true;
      else img.src = frameOf(k);
      img.alt = `${P[k].label}, the frame it was rigged from`;
      img.classList.toggle("is-mirrored", k.endsWith("m"));
      const cap = document.createElement("figcaption");
      cap.textContent = k + (k.endsWith("s") ? " (symmetrised)" : "");
      fig.append(img, cap);
      refs.append(fig);
    }
  }

  const describe = (k) => {
    const e = P[k], side = { L: "left", R: "right", "-": "" }[e.tag.side];
    const doubt = e.tag.out ? `left out of the graph: ${e.tag.out}` : e.doubts.join("; ");
    return `<b>${name(k)}</b>${e.style} · ${e.athlete} · ${e.tag.phase}${side ? " " + side : ""} · stands ${e.tag.up === "feet" ? "on both feet" : "flat"}`
      + (doubt ? `<br><span class="doubt">${doubt}</span>` : "");
  };
  function drawTags(from, to) {
    $("#tags").innerHTML = from === to ? describe(from) : `${describe(from)}<br>${describe(to)}`;
  }

  function drawTrack() {
    const track = $("#track");
    track.replaceChildren();
    seq.keys.forEach((k, i) => {
      if (i && seq.keys[i - 1].key === k.key) return; // a hold: one label
      const b = document.createElement("button");
      b.textContent = state.mirror ? mirrorKey(k.key) : k.key;
      b.title = P[k.key].label;
      b.dataset.i = i;
      b.style.left = `${seq.duration ? (k.t / seq.duration) * 100 : 0}%`;
      b.addEventListener("click", () => { t = k.t; pause(); });
      track.append(b);
    });
  }

  // ------------------------------------------------------------------ panels
  function drawPanels() {
    for (const chip of document.querySelectorAll("#modes .ld-chip")) chip.classList.toggle("is-on", chip.dataset.mode === state.mode);
    for (const panel of document.querySelectorAll("[data-panel]")) panel.hidden = panel.dataset.panel !== state.mode;
    for (const chip of $("#cycles").children) chip.classList.toggle("is-on", chip.dataset.cycle === state.cycle);
    const c = CYCLES[state.cycle];
    $("#cycleAbout").textContent = `${c.about} ${c.steps.map(([k]) => k).filter((k, i, all) => k !== all[i - 1]).join(" → ")}${c.loop ? " → …" : ""}`;
    const base = (k) => (k.endsWith("m") ? k.slice(0, -1) : k);
    $("#a").value = base(state.a); $("#b").value = base(state.b);
    press($("#am"), state.a.endsWith("m")); press($("#bm"), state.b.endsWith("m"));
    $("#am").disabled = state.a.endsWith("s"); $("#bm").disabled = state.b.endsWith("s");
    $("#seconds").value = state.seconds;
    $("#secondsVal").textContent = `${state.seconds.toFixed(2)} s`;
    const edge = graph.from[state.a]?.find((e) => e.to === state.b);
    $("#abAbout").textContent = edge
      ? `${state.a} → ${state.b} is a move in the graph: cost ${edge.cost.toFixed(2)}, ${edge.seconds.toFixed(2)} s.`
      : `${state.a} → ${state.b} is not a move in the graph; it blends all the same.`;
    $("#walk").textContent = walk.length > 1 ? `Queued: ${walk.join(" → ")}` : `At ${name(walk[0])}.`;
    $("#toggle").textContent = state.playing ? "Pause" : "Play";
    $("#speed").value = state.speed;
    $("#speedVal").textContent = `${state.speed.toFixed(2)}×`;
    press($("#mirror"), state.mirror); press($("#flow"), state.flow); press($("#skeleton"), state.skeleton);
    press($("#block"), state.block); press($("#travel"), state.travel);
    skier.setMode(state.block ? "block" : "segments");
    skier.showSkeleton(state.skeleton);
  }
  function press(el, on) {
    el.classList.toggle("is-on", on);
    el.setAttribute("aria-pressed", on);
  }
  function pause() {
    state.playing = false;
    drawPanels();
    saveURL();
  }

  for (const [id, c] of Object.entries(CYCLES)) {
    const chip = document.createElement("button");
    chip.className = "ld-chip";
    chip.dataset.cycle = id;
    chip.textContent = c.label;
    chip.addEventListener("click", () => { state.cycle = id; state.mode = "cycle"; state.playing = true; t = 0; build(); });
    $("#cycles").append(chip);
  }
  for (const chip of document.querySelectorAll("#modes .ld-chip")) {
    chip.addEventListener("click", () => {
      state.mode = chip.dataset.mode;
      t = 0; direction = 1;
      build();
    });
  }
  for (const select of [$("#a"), $("#b")]) {
    for (const k of bases) {
      const e = P[k];
      select.add(new Option(`${k} ${e.label}${k.endsWith("s") ? " (sym)" : ""} · ${e.tag.phase}${e.tag.out ? " · out" : ""}`, k));
    }
  }
  const pick = (which, base, mirror) => {
    state[which] = mirror && !base.endsWith("s") ? base + "m" : base;
    state.mode = "ab";
    build();
  };
  $("#a").addEventListener("change", () => pick("a", $("#a").value, state.a.endsWith("m")));
  $("#b").addEventListener("change", () => pick("b", $("#b").value, state.b.endsWith("m")));
  $("#am").addEventListener("click", () => pick("a", $("#a").value, !state.a.endsWith("m")));
  $("#bm").addEventListener("click", () => pick("b", $("#b").value, !state.b.endsWith("m")));
  $("#seconds").addEventListener("input", () => {
    const u = seq.duration ? t / seq.duration : 0;
    state.seconds = Number($("#seconds").value);
    build();
    t = u * seq.duration;
  });
  $("#speed").addEventListener("input", () => { state.speed = Number($("#speed").value); drawPanels(); saveURL(); });
  $("#scrub").addEventListener("input", () => { t = Number($("#scrub").value); pause(); });
  $("#toggle").addEventListener("click", () => {
    state.playing = !state.playing;
    // Play from the top of a one-shot that has run out.
    if (state.playing && !seq.loop && state.mode !== "ab" && t >= seq.duration) t = 0;
    drawPanels(); saveURL();
  });
  const stepBy = (frames) => {
    const next = t + frames * FRAME;
    t = seq.loop ? ((next % seq.duration) + seq.duration) % seq.duration : clamp(next, 0, seq.duration);
    pause();
  };
  $("#back").addEventListener("click", () => stepBy(-1));
  $("#fwd").addEventListener("click", () => stepBy(1));
  for (const id of ["mirror", "flow", "skeleton", "block", "travel"]) {
    $("#" + id).addEventListener("click", () => {
      state[id] = !state[id];
      lastDrawn = null;
      if (id === "mirror") drawTrack();
      drawPanels(); saveURL();
    });
  }
  $("#clear").addEventListener("click", () => {
    // Drop the queue: finish the move under way, then stop.
    const s = sample(seq, t);
    walk = s.from === s.to ? [s.from] : [s.from, s.to];
    const u = s.u;
    build();
    t = u * seq.duration;
  });
  addEventListener("keydown", (e) => {
    if (e.target.closest("select, input, button, a") && e.key === " ") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === " ") { e.preventDefault(); $("#toggle").click(); }
    else if (e.key === "ArrowLeft" && e.target.tagName !== "INPUT") { e.preventDefault(); stepBy(-1); }
    else if (e.key === "ArrowRight" && e.target.tagName !== "INPUT") { e.preventDefault(); stepBy(1); }
    else if (e.key === "m" || e.key === "M") $("#mirror").click();
  });

  // ------------------------------------------------------------------- graph
  const NS = "http://www.w3.org/2000/svg";
  const W = 1200, H = 620, PAD = { x: 40, top: 30, bottom: 36 };
  const where = layout(library, graph.nodes);
  const xy = (k) => [PAD.x + ((where[k][0] + 1) / 2) * (W - 2 * PAD.x), PAD.top + where[k][1] * (H - PAD.top - PAD.bottom)];
  const el = (tag, attrs = {}, text) => {
    const node = document.createElementNS(NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Graph of which poses lead into which" });
  svg.appendChild(el("defs")).appendChild(el("marker", { id: "tip-arrow", viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: "auto" }))
    .appendChild(el("path", { d: "M0 0 L8 4 L0 8 z", fill: "context-stroke" }));
  const bandY = PAD.top + 0.24 * (H - PAD.top - PAD.bottom);
  svg.append(el("line", { class: "band", x1: 0, x2: W, y1: bandY, y2: bandY }));
  svg.append(el("text", { class: "axis", x: 8, y: 14 }, "off the snow"));
  svg.append(el("text", { class: "axis", x: 8, y: bandY + 14 }, "tall"));
  svg.append(el("text", { class: "axis", x: 8, y: H - 26 }, "low"));
  svg.append(el("text", { class: "axis", x: PAD.x, y: H - 8 }, "← left turn"));
  svg.append(el("text", { class: "axis", x: W / 2, y: H - 8, "text-anchor": "middle" }, "flat skis"));
  svg.append(el("text", { class: "axis", x: W - PAD.x, y: H - 8, "text-anchor": "end" }, "right turn →"));

  const costs = graph.edges.map((e) => e.cost).sort((a, b) => a - b);
  const lo = costs[0], hi = costs[Math.floor(costs.length * 0.95)];
  const edgeEls = new Map();
  const edgeLayer = svg.appendChild(el("g"));
  for (const e of graph.edges) {
    const [x1, y1] = xy(e.from), [x2, y2] = xy(e.to);
    // Bow each line a little to its right, so a move and its return don't hide each other.
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, bow = Math.min(18, len * 0.12);
    const mx = (x1 + x2) / 2 - (dy / len) * bow, my = (y1 + y2) / 2 + (dx / len) * bow;
    // Stop short of the pill it points at.
    const ex = x2 - ((x2 - mx) / (Math.hypot(x2 - mx, y2 - my) || 1)) * 16, ey = y2 - ((y2 - my) / (Math.hypot(x2 - mx, y2 - my) || 1)) * 9;
    const path = el("path", {
      class: "edge", d: `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
      "stroke-opacity": (0.38 - 0.32 * clamp((e.cost - lo) / (hi - lo), 0, 1)).toFixed(3), "stroke-width": 0.8,
    });
    edgeLayer.append(path);
    edgeEls.set(`${e.from}>${e.to}`, { path, edge: e });
  }
  const nodeEls = new Map();
  const tip = $("#tip");
  for (const k of graph.nodes) {
    const [x, y] = xy(k), e = P[k];
    const g = el("g", { class: `node${k.endsWith("m") ? " is-mirror" : ""}${e.doubts.length ? " is-doubt" : ""}`, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`, tabindex: 0, role: "button", "aria-label": `Go to ${name(k)}` });
    g.append(el("rect", { x: -15, y: -8, width: 30, height: 16 }), el("text", {}, k));
    const go = () => queue(k);
    g.addEventListener("click", go);
    g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(); } });
    const show = () => {
      tip.innerHTML = `${frameOf(k) ? `<img alt="" src="${frameOf(k)}" class="${k.endsWith("m") ? "is-mirrored" : ""}">` : ""}${describe(k)}`;
      tip.hidden = false;
      const box = $("#graph").getBoundingClientRect(), scale = box.width / W;
      const left = clamp(x * scale + 20, 4, box.width - 190), top = y * scale + 14;
      tip.style.left = `${left}px`;
      tip.style.top = top + 260 > box.height ? `${Math.max(4, y * scale - 250)}px` : `${top}px`;
    };
    g.addEventListener("pointerenter", show);
    g.addEventListener("focus", show);
    g.addEventListener("pointerleave", () => { tip.hidden = true; });
    g.addEventListener("blur", () => { tip.hidden = true; });
    svg.append(g);
    nodeEls.set(k, g);
  }
  $("#graph").prepend(svg);

  function queue(target) {
    if (state.mode !== "graph") {
      // Start the walk from wherever the skier is now.
      const s = sample(seq, t);
      const here = s.u < 0.5 ? s.from : s.to;
      walk = [graph.from[here] ? here : state.at];
      state.mode = "graph";
      t = 0;
    }
    const path = graph.path(walk.at(-1), target);
    if (!path) { $("#walk").textContent = `No allowed path from ${walk.at(-1)} to ${target}.`; return; }
    walk.push(...path.slice(1));
    state.playing = true;
    build();
  }

  let marked = [];
  function markGraph(all, from, to) {
    // What the current mode lights up: the cycle's moves, the queued walk, and the move under way.
    const view = (k) => (state.mirror ? mirrorKey(k) : k);
    if (all) {
      for (const { path } of edgeEls.values()) path.classList.remove("is-cycle", "is-walk");
      for (const g of nodeEls.values()) g.classList.remove("is-queued");
      const light = (keys, cls, loop) => keys.forEach((k, i) => {
        const next = keys[i + 1] ?? (loop ? keys[0] : null);
        nodeEls.get(view(k))?.classList.add("is-queued");
        if (!next || next === k) return;
        const hit = edgeEls.get(`${view(k)}>${view(next)}`);
        if (hit) { hit.path.classList.add(cls); hit.path.setAttribute("marker-end", "url(#tip-arrow)"); edgeLayer.append(hit.path); }
      });
      for (const { path } of edgeEls.values()) path.removeAttribute("marker-end");
      if (state.mode === "cycle") light(CYCLES[state.cycle].steps.map(([k]) => k), "is-cycle", CYCLES[state.cycle].loop);
      else if (state.mode === "graph") light(walk, "is-walk", false);
      else light([state.a, state.b], "is-walk", false);
      lastDrawn = null;
      return;
    }
    for (const g of marked) g.classList.remove("is-from", "is-to", "is-at");
    marked = [];
    const a = nodeEls.get(view(from)), b = nodeEls.get(view(to));
    if (a) { a.classList.add(from === to ? "is-at" : "is-from"); marked.push(a); }
    if (b && from !== to) { b.classList.add("is-to"); marked.push(b); }
  }

  build();
  requestAnimationFrame(frame);
}

start().catch((e) => {
  console.error(e);
  document.querySelector("#count").textContent = "Could not load poses.";
});
