// Asteroid pareidolia: draw a shape, find the small body that looks most like it.
//
// Everything runs in the page. The data is a few static files under /pareidolia/ (see the bake in the
// pareidolia-engine repo); the matching runs on WebGPU, or on the CPU at a smaller budget where WebGPU is
// missing. Nothing here calls a server.

import manifest from "./assets.json";
import { loadCatalogue, loadDisplayMesh } from "./engine/assets.mjs";
import { projector } from "./engine/camera.mjs";
import { createCpuBackend, silhouetteWith } from "./engine/cpu.mjs";
import { formatEval, runEval } from "./engine/evaluate.mjs";
import { bestView, dateOf, julianDate, nextClosest } from "./engine/orbits.mjs";
import { createGpuBackend } from "./engine/gpu.mjs";
import { search } from "./engine/search.mjs";
import { canonicalise, iou, resample } from "./engine/shape2d.mjs";
import { createLocator } from "./locator.js";
import { createStage } from "./stage.js";
import "./style.css";

const BASE = "/pareidolia/";
const MASK = 320; // longer side of the drawing's mask, pixels
const DEBOUNCE = 300;
const BOARD = 8;
const FLIPS = 10;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pct = (x) => `${(100 * x).toFixed(x > 0.999 ? 2 : 1)}%`;
// The baked url is the raw model file (an .obj, or a 20 MB SPICE kernel). Link people to the page that documents it.
const landingPage = (url) => {
  const damit = url.match(/^(https:\/\/damit\.cuni\.cz\/projects\/damit)\/generated_files\/open\/AsteroidModel\/(\d+)\//);
  if (damit) return `${damit[1]}/asteroid_models/view/${damit[2]}`;
  if (url.startsWith("https://sbn.psi.edu/pds/shape-models/")) return "https://sbn.psi.edu/pds/shape-models/";
  const archive = url.match(/^(https:\/\/sbnarchive\.psi\.edu\/pds[34]\/[^/]+\/[^/]+\/)/);
  if (archive) return archive[1];
  return url.slice(0, url.lastIndexOf("/") + 1);
};
const day = (d) => d.toISOString().slice(0, 10);
const minute = (d) => `${d.toISOString().slice(0, 16).replace("T", " ")} utc`;

const KINDS = [["asteroid", "asteroid", "asteroids"], ["moon", "moon", "moons"], ["comet", "comet", "comets"], ["kbo", "Kuiper belt object", "Kuiper belt objects"]];
// "99 asteroids, 19 moons, 5 comets, 1 Kuiper belt object"
const describeKinds = (bodies) =>
  KINDS.map(([kind, one, many]) => [bodies.filter((b) => b.kind === kind).length, one, many])
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
    .join(", ");

// Example drawings, in units of the stage's shorter side, centred. Each is a list of closed outlines.
const circle = (x, y, r, n = 40) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / n), y + r * Math.sin((2 * Math.PI * i) / n)]);
const oval = (x, y, a, b, tilt = 0, n = 48) =>
  Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n;
    const px = a * Math.cos(t);
    const py = b * Math.sin(t);
    return [x + px * Math.cos(tilt) - py * Math.sin(tilt), y + px * Math.sin(tilt) + py * Math.cos(tilt)];
  });
const EXAMPLES = {
  mickey: [circle(0, 0.07, 0.25), circle(-0.25, -0.2, 0.145), circle(0.25, -0.2, 0.145)],
  duck: [oval(0.02, 0.1, 0.3, 0.19, -0.08), circle(-0.2, -0.14, 0.14), oval(-0.36, -0.11, 0.08, 0.035, 0.1)],
  bone: [
    [[-0.26, -0.06], [0.26, -0.06], [0.26, 0.06], [-0.26, 0.06]],
    circle(-0.29, -0.08, 0.1), circle(-0.29, 0.08, 0.1), circle(0.29, -0.08, 0.1), circle(0.29, 0.08, 0.1),
  ],
  snowman: [circle(0, 0.12, 0.2), circle(0, -0.17, 0.13)],
};

export function mount(root) {
  // ---------------------------------------------------------------- DOM
  root.classList.add("ap");
  root.replaceChildren();
  const wrap = el("div", "ap-wrap");
  const glowCanvas = el("canvas", "ap-glow");
  const stageEl = el("div", "ap-stage");
  const drawCanvas = el("canvas", "ap-draw");
  drawCanvas.setAttribute("aria-label", "Drawing area: draw a filled shape with a finger, pen or mouse");
  const hint = el("div", "ap-hint", "draw a shape here");
  stageEl.append(drawCanvas, hint);
  wrap.append(glowCanvas, stageEl);

  const bar = el("div", "ap-bar");
  const button = (label, onClick, title) => {
    const b = el("button", "ap-btn", label);
    b.type = "button";
    if (title) b.title = title;
    b.addEventListener("click", onClick);
    return b;
  };
  const left = el("div", "ap-group");
  const right = el("div", "ap-group");
  const undoBtn = button("undo", () => undo());
  const clearBtn = button("clear", () => clear());
  const againBtn = button("search", () => startSearch(0), "search again");
  left.append(undoBtn, clearBtn, againBtn, el("span", "ap-label", "try"));
  for (const name of Object.keys(EXAMPLES)) left.append(button(name, () => example(name)));
  const orthoBtn = button("ortho", () => setMode("ortho"), "orthographic: the view the match is measured in");
  const perspBtn = button("perspective", () => setMode("perspective"));
  const shotBtn = button("screenshot", () => screenshot(), "save a picture for slides");
  right.append(orthoBtn, el("span", "ap-label", "/"), perspBtn, shotBtn);
  bar.append(left, right);

  const status = el("div", "ap-status", "");
  const result = el("div", "ap-result");
  const board = el("ol", "ap-board");
  const mapEl = el("div", "ap-locator wide"); // breaks out of the text column on wide screens
  const sources = el("div", "ap-sources");
  const cite = (text, href) => {
    const a = el("a", null, text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  };
  // filled in from the catalogue once it loads, so the count follows whatever the bake published
  const count = el("span", null, "");
  sources.append(
    count,
    "shape models: ",
    cite("NASA PDS Small Bodies Node", "https://sbn.psi.edu/pds/shape-models/"),
    " and ",
    cite("NAIF SPICE", "https://naif.jpl.nasa.gov/naif/data.html"),
    "; ESA/Rosetta/MPS for OSIRIS Team; JAXA (Hayabusa, Hayabusa2); NASA/JHUAPL (NEAR Shoemaker, DART); ",
    "NASA/JHUAPL/SwRI (New Horizons); NASA/Goddard/University of Arizona (OSIRIS-REx); NASA/JPL-Caltech/SSI (Cassini); ",
    "NASA/JPL-Caltech/UMD (Stardust, Deep Impact, EPOXI); Galileo, Voyager, Giotto, Vega, Viking and Mars Express images ",
    "(Thomas, Stooke, Gaskell); ",
    "Arecibo and Goldstone radar models (Ostro, Hudson, Benner, Busch, Brozović, Shepard, Taylor, Magri, Becker and colleagues); ",
    cite("DAMIT", "https://damit.cuni.cz/"),
    " (Ďurech et al. 2010, CC BY 4.0). meshes are simplified copies."
  );
  root.append(wrap, bar, status, result, board, mapEl, sources);
  const locator = createLocator(mapEl);

  // ---------------------------------------------------------------- state
  const stage = createStage(stageEl, glowCanvas);
  const pen = drawCanvas.getContext("2d");
  const maskCanvas = document.createElement("canvas");
  const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
  let size = { width: 1, height: 1 };
  let strokes = []; // each: points [[x, y]] in units of the stage width
  let live = null; // stroke being drawn
  let catalogue = null;
  let backend = null;
  let loading = null;
  let canon = null; // canonical drawing, in mask pixels
  let shown = null; // { entry } on the stage
  let final = null; // last finished result
  let token = 0;
  let controller = null;
  let running = Promise.resolve();
  let timer = 0;
  let disposed = false;
  const forceCpu = /[?&]cpu=1/.test(window.location.search);

  const maskScale = () => MASK / Math.max(size.width, size.height);
  const stageFrame = () => {
    const m = maskScale();
    return { cx: canon.cx / m, cy: canon.cy / m, k: canon.k / m };
  };

  // ---------------------------------------------------------------- drawing
  function trace(ctx, scale) {
    ctx.beginPath();
    for (const stroke of live ? [...strokes, live] : strokes) {
      stroke.forEach(([x, y], i) => (i ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale)));
      ctx.closePath();
    }
  }

  function paint() {
    const dpr = drawCanvas.width / size.width;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.clearRect(0, 0, size.width, size.height);
    const any = strokes.length || live;
    hint.hidden = !!any;
    if (!any) return;
    trace(pen, size.width);
    // The outline only: stroke everything, then cut the insides away so overlapping strokes read as one shape.
    pen.lineJoin = "round";
    pen.lineWidth = 3;
    pen.strokeStyle = "#fff";
    pen.stroke();
    pen.globalCompositeOperation = "destination-out";
    pen.fillStyle = "#000";
    pen.fill();
    if (!shown) {
      // Until a body is under it, the shape is filled so it reads as solid.
      pen.globalCompositeOperation = "destination-over";
      pen.fillStyle = "rgba(255,255,255,0.16)";
      pen.fill();
    }
    pen.globalCompositeOperation = "source-over";
  }

  function readMask() {
    const m = maskScale();
    const w = Math.max(8, Math.round(size.width * m));
    const h = Math.max(8, Math.round(size.height * m));
    maskCanvas.width = w;
    maskCanvas.height = h;
    maskCtx.fillStyle = "#fff";
    maskCtx.strokeStyle = "#fff";
    maskCtx.lineWidth = 2.5;
    maskCtx.lineJoin = "round";
    trace(maskCtx, size.width * m);
    maskCtx.fill();
    maskCtx.stroke();
    const px = maskCtx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) mask[i] = px[4 * i + 3] > 127 ? 1 : 0;
    return canonicalise(mask, w, h);
  }

  const point = (e) => [e.offsetX / size.width, e.offsetY / size.width];
  function onDown(e) {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    drawCanvas.setPointerCapture(e.pointerId);
    clearTimeout(timer);
    cancelSearch();
    live = [point(e)];
    ensureLoaded();
    paint();
  }
  function onMove(e) {
    if (!live) return;
    e.preventDefault();
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) {
      const p = point(ev);
      const last = live[live.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) * size.width >= 1.5) live.push(p);
    }
    paint();
  }
  function onUp(e) {
    if (!live) return;
    e.preventDefault();
    if (live.length >= 3) strokes.push(live);
    live = null;
    paint();
    startSearch(DEBOUNCE);
  }
  drawCanvas.addEventListener("pointerdown", onDown);
  drawCanvas.addEventListener("pointermove", onMove);
  drawCanvas.addEventListener("pointerup", onUp);
  drawCanvas.addEventListener("pointercancel", onUp);

  function undo() {
    strokes.pop();
    paint();
    if (strokes.length) startSearch(DEBOUNCE);
    else reset();
  }
  function clear() {
    strokes = [];
    reset();
  }
  function reset() {
    clearTimeout(timer);
    cancelSearch();
    shown = null;
    final = null;
    canon = null;
    stage.hide();
    paint();
    status.textContent = "";
    result.replaceChildren();
    board.replaceChildren();
    locator.show(null);
  }
  function example(name) {
    const unit = Math.min(size.width, size.height) / size.width;
    const cy = size.height / size.width / 2;
    strokes = EXAMPLES[name].map((outline) => outline.map(([x, y]) => [0.5 + x * unit, cy + y * unit]));
    live = null;
    paint();
    startSearch(0);
  }

  // ---------------------------------------------------------------- loading
  function ensureLoaded() {
    if (!loading) {
      loading = (async () => {
        catalogue = await loadCatalogue(BASE, manifest);
        count.textContent = `${catalogue.bodies.length} objects (${describeKinds(catalogue.bodies)}). `;
        if (!forceCpu) {
          try {
            backend = await createGpuBackend(catalogue);
          } catch (err) {
            console.info("asteroid pareidolia: WebGPU unavailable, matching on the CPU.", err && err.message);
          }
        }
        backend ||= createCpuBackend(catalogue);
        return catalogue;
      })();
      loading.catch((err) => {
        loading = null;
        status.textContent = `could not load the shape data (${err.message})`;
      });
    }
    return loading;
  }

  const matchMesh = (body) => {
    body.matchMesh ||= {
      positions: catalogue.positions.subarray(3 * body.firstVertex, 3 * (body.firstVertex + body.vertexCount)),
      indices: catalogue.indices.subarray(body.firstIndex, body.firstIndex + body.indexCount).map((i) => i - body.firstVertex),
    };
    return body.matchMesh;
  };

  // Put a body on the stage at a pose. The low-poly matching mesh is already in memory; the nicer display
  // mesh is fetched for bodies that stay on screen and swapped in when it arrives.
  function show(entry, { nice = false } = {}) {
    shown = { entry };
    if (entry.body.displayMesh) stage.show(entry.body.id, entry.body.displayMesh, true);
    else {
      stage.show(entry.body.id, matchMesh(entry.body), false);
      if (nice) {
        loadDisplayMesh(BASE, entry.body).then(
          (mesh) => {
            entry.body.displayMesh = mesh;
            if (shown && shown.entry === entry && !disposed) stage.show(entry.body.id, mesh, true);
          },
          () => {}
        );
      }
    }
    stage.setView(entry.pose, stageFrame());
    liveIou();
  }

  // ---------------------------------------------------------------- search
  function cancelSearch() {
    token++;
    if (controller) controller.abort();
    controller = null;
  }

  function startSearch(delay) {
    clearTimeout(timer);
    cancelSearch();
    if (!strokes.length) return;
    const my = token;
    timer = setTimeout(() => {
      if (my !== token || disposed) return;
      const previous = running;
      running = (async () => {
        await previous.catch(() => {});
        if (my !== token) return;
        status.textContent = catalogue ? "searching" : "loading shapes";
        try {
          await ensureLoaded();
        } catch {
          return;
        }
        if (my !== token || disposed) return;
        const next = readMask();
        if (!next) {
          status.textContent = "that is too small to match; draw something bigger";
          return;
        }
        canon = next;
        final = null;
        result.replaceChildren();
        controller = new AbortController();
        const queue = [];
        let ended = false;
        const producer = (async () => {
          try {
            for await (const event of search(catalogue, backend, canon, { signal: controller.signal })) queue.push(event);
          } finally {
            ended = true;
          }
        })();
        await play(my, queue, () => ended);
        await producer.catch((err) => {
          console.error(err);
          if (my === token) status.textContent = `the search failed (${err.message})`;
        });
      })();
    }, delay);
  }

  // Plays the search's real events at a pace the eye can follow.
  async function play(my, queue, ended) {
    const alive = () => my === token && !disposed;
    stage.setMode("ortho", true);
    markMode();
    while (alive()) {
      const event = queue.shift();
      if (!event) {
        if (ended()) return;
        await frame();
        continue;
      }
      if (event.type === "coarse") {
        status.textContent = `${catalogue.bodies.length} bodies, ${2 * catalogue.views} views each: flipping through the closest`;
        renderBoard(event.entries.slice(0, BOARD), event.entries[0].coarse);
        const flips = event.entries.slice(0, FLIPS).reverse();
        for (const entry of flips) {
          if (!alive()) return;
          show(entry);
          paint();
          await wait(70);
        }
      } else if (event.type === "iteration") {
        // Skip ahead if the search is far in front of the picture.
        if (queue.filter((e) => e.type === "iteration").length > 24) continue;
        const best = event.batch.reduce((a, e) => (e.iou > a.iou ? e : a));
        const leader = shown && shown.entry.stage !== "coarse" && shown.entry.iou >= best.iou ? shown.entry : best;
        show(leader);
        status.textContent = `refining ${Math.min(event.total, event.done + event.batch.length)} of ${event.total}: ${leader.body.name}`;
        await frame();
      } else if (event.type === "batch") {
        const seen = [...boardEntries, ...event.batch].filter((e, i, all) => all.indexOf(e) === i);
        seen.sort((a, b) => (b.stage === "coarse" ? -1 : b.iou) - (a.stage === "coarse" ? -1 : a.iou));
        renderBoard(seen.slice(0, BOARD), seen[0].iou);
      } else if (event.type === "final") {
        final = event.result;
        renderBoard(final.ranking.slice(0, BOARD), final.ranking[0].iou);
        show(final.winner, { nice: true });
        paint();
        for (const e of final.ranking.slice(1, 3)) loadDisplayMesh(BASE, e.body).then((m) => (e.body.displayMesh = m), () => {});
        renderResult(final);
        status.textContent = "";
        return;
      }
    }
  }

  // ---------------------------------------------------------------- leaderboard and result
  let boardEntries = [];
  function renderBoard(entries, top) {
    boardEntries = entries;
    board.replaceChildren(
      ...entries.map((entry, i) => {
        const row = el("li", `ap-row${entry.stage === "coarse" ? " is-rough" : ""}${shown && shown.entry === entry ? " is-shown" : ""}`);
        const pick = el("button", "ap-row-btn");
        pick.type = "button";
        pick.title = "show this body";
        const score = entry.stage === "coarse" ? entry.coarse : entry.iou;
        const barEl = el("span", "ap-bar-fill");
        barEl.style.width = `${Math.max(2, 100 * (score / Math.max(top, 1e-6)) ** 2)}%`;
        const track = el("span", "ap-bar-track");
        track.append(barEl);
        pick.append(el("span", "ap-rank", String(i + 1).padStart(2, "0")), el("span", "ap-name", entry.body.name), track, el("span", "ap-score", score.toFixed(3)));
        pick.addEventListener("click", () => {
          if (!final) return;
          show(entry, { nice: true });
          paint();
          renderBoard(boardEntries, top);
          renderResult(final, entry);
        });
        row.append(pick);
        return row;
      })
    );
  }

  function renderResult(r, picked) {
    const entry = picked || r.winner;
    const isWinner = entry === r.winner;
    const head = el("div", "ap-head");
    const name = el("div", "ap-title", entry.body.name);
    const cert = el("div", "ap-cert");
    head.append(name, cert);
    const lines = el("div", "ap-lines");
    const q = entry.pose.slice(0, 4).map((v) => v.toFixed(4)).join(", ");
    const span = 2 * entry.body.radius_km;
    const sizeText = span >= 10 ? `${span.toFixed(0)} km` : span >= 1 ? `${span.toFixed(1)} km` : `${(1000 * span).toFixed(0)} m`;
    lines.append(
      el("div", null, `${entry.body.kind}, about ${sizeText} across. ${entry.body.method} model.`),
      el("div", "ap-mono", `quaternion [${q}]`),
      el("div", "ap-mono", `overlap ${entry.iou.toFixed(3)}  ellipse ${r.ellipseIou.toFixed(3)}  ${r.bodies} bodies  ${(r.ms / 1000).toFixed(2)} s  ${r.backend === "gpu" ? "webgpu" : "cpu"}`)
    );
    // Next time it is closest to Earth (a moon: its planet's), and, when its rotation is known, the moment in
    // that pass when Earth looks at it from the matched direction.
    const near = nextClosest(entry.body, catalogue.bodies, julianDate(new Date()));
    const view = near && bestView(entry.body, catalogue.bodies, entry.pose.slice(0, 4), near.jd);
    const marks = []; // dotted Earth-to-body lines on the map
    if (near) {
      lines.append(el("div", "ap-mono", `nearest earth  ${day(dateOf(near.jd))}  ${near.au.toFixed(3)} au`));
      marks.push({ jd: near.jd, text: `nearest ${day(dateOf(near.jd))}` });
    }
    if (view) {
      lines.append(el("div", "ap-mono", `this view  ${minute(dateOf(view.jd))}  ${view.degrees.toFixed(0)}° off`));
      marks.push({ jd: view.jd, text: `view ${minute(dateOf(view.jd)).slice(5)}` });
    }
    const credit = el("div", "ap-credit");
    const link = el("a", null, "source");
    link.href = landingPage(entry.body.url);
    link.target = "_blank";
    link.rel = "noopener";
    credit.append(document.createTextNode(`${entry.body.credit} `), link);
    lines.append(credit);
    result.replaceChildren(head, lines);
    locator.show(entry.body, catalogue.bodies, marks);

    // The certainty lands last.
    if (isWinner && r.certainty != null) {
      const my = token;
      const start = performance.now();
      const tick = () => {
        if (my !== token || disposed) return;
        const t = Math.min(1, (performance.now() - start) / 700);
        cert.textContent = `certainty ${pct(r.certainty * (1 - (1 - t) ** 3))}`;
        if (t < 1) requestAnimationFrame(tick);
      };
      setTimeout(tick, 250);
    }
  }

  // ---------------------------------------------------------------- camera mode
  function markMode() {
    orthoBtn.classList.toggle("is-on", stage.mode === "ortho");
    perspBtn.classList.toggle("is-on", stage.mode === "perspective");
  }
  function setMode(mode) {
    stage.setMode(mode);
    markMode();
  }
  // Overlap of what is on screen with the drawing, so the number moves as the camera dollies.
  function liveIou() {
    if (!shown || !canon || !final || !catalogue) return;
    const res = 96;
    const f = stageFrame();
    const project = projector(shown.entry.pose, f, size, stage.fov);
    const out = [0, 0];
    const mask = silhouetteWith(catalogue, shown.entry.body, res, (x, y, z, px) => {
      project(x, y, z, out);
      px[0] = (((out[0] - f.cx) / f.k + 1) / 2) * res;
      px[1] = ((1 - (f.cy - out[1]) / f.k) / 2) * res;
    });
    const value = iou(mask, resample(canon.mask, res));
    status.textContent = stage.fov > 0 ? `perspective, ${stage.fov.toFixed(0)}° lens: overlap ${value.toFixed(3)} (the match is measured in ortho)` : "";
    return value;
  }
  stage.onFov(() => liveIou());

  // ---------------------------------------------------------------- screenshot
  function screenshot() {
    if (!final || !shown) return;
    const scale = 2;
    const pad = 20;
    const text = 86;
    const out = document.createElement("canvas");
    out.width = scale * (size.width + 2 * pad);
    out.height = scale * (size.height + 2 * pad + text);
    const ctx = out.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, out.width, out.height);
    stage.snapshot((gl) => ctx.drawImage(gl, pad, pad, size.width, size.height));
    ctx.drawImage(drawCanvas, pad, pad, size.width, size.height);
    const e = shown.entry;
    const font = getComputedStyle(root).fontFamily;
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "top";
    ctx.font = `16px ${font}`;
    let y = size.height + 2 * pad;
    ctx.fillText(e.body.name, pad, y);
    ctx.font = `11px ${font}`;
    ctx.fillStyle = "#aaa";
    const certainty = e === final.winner && final.certainty != null ? `certainty ${pct(final.certainty)}, ` : "";
    ctx.fillText(`${certainty}overlap ${e.iou.toFixed(3)}, quaternion [${e.pose.slice(0, 4).map((v) => v.toFixed(4)).join(", ")}]`, pad, (y += 26));
    ctx.fillText(stage.fov > 0 ? `perspective view, ${stage.fov.toFixed(0)}° lens (the match itself is orthographic)` : "orthographic view", pad, (y += 18));
    ctx.fillText("asteroid pareidolia, lassenordahl.com", pad, (y += 18));
    out.toBlob((blob) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `asteroid-pareidolia-${e.body.id}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
  }

  // ---------------------------------------------------------------- layout
  function layout() {
    const rect = stageEl.getBoundingClientRect();
    // offsetWidth, not the rect: in the site's 3D arm view the rect is the transformed size.
    const width = stageEl.offsetWidth || rect.width;
    const height = stageEl.offsetHeight || rect.height;
    if (!width || !height) return;
    size = { width, height };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    drawCanvas.width = Math.round(width * dpr);
    drawCanvas.height = Math.round(height * dpr);
    stage.resize(width, height);
    if (canon && strokes.length) {
      canon = readMask() || canon;
      if (shown) stage.setView(shown.entry.pose, stageFrame());
    }
    paint();
  }
  const observer = new ResizeObserver(layout);
  observer.observe(stageEl);
  layout();
  markMode();

  // Fetch the shapes once the post has settled, so the first stroke does not wait for them.
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 600));
  idle(() => !disposed && ensureLoaded().catch(() => {}));

  // A handle for the eval and the browser tests.
  window.__asteroidPareidolia = {
    ready: () => ensureLoaded().then(() => ({ backend: backend.kind, bodies: catalogue.bodies.length })),
    example,
    setMode,
    result: () => final,
    // what the locator shows (its canvas label); with an id, point the locator at that body first
    where: (id) => {
      if (id && catalogue) locator.show(catalogue.bodies.find((b) => b.id === id), catalogue.bodies);
      return locator.caption();
    },
    idle: () => running,
    evaluate: async (drawings, options) => {
      await ensureLoaded();
      const report = await runEval(catalogue, backend, drawings, options);
      return { report, text: formatEval(report) };
    },
    // Does the stage's orthographic picture reproduce the matcher's silhouette? (IoU, should be >= 0.99)
    orthoCheck: () => {
      if (!final || !shown) return null;
      const body = shown.entry.body;
      stage.setMode("ortho", true);
      stage.show(body.id, matchMesh(body), false);
      const got = stage.coverage();
      const f = stageFrame();
      const sx = got.width / size.width;
      const project = projector(shown.entry.pose, { cx: f.cx * sx, cy: f.cy * sx, k: f.k * sx }, { width: got.width, height: got.height }, 0);
      const out = [0, 0];
      // rasterise on a square that covers the buffer, then compare the shared rows
      const res = Math.max(got.width, got.height);
      const mine = silhouetteWith(catalogue, body, res, (x, y, z, px) => {
        project(x, y, z, out);
        px[0] = out[0];
        px[1] = out[1];
      });
      let inter = 0;
      let union = 0;
      for (let y = 0; y < got.height; y++) {
        for (let x = 0; x < got.width; x++) {
          const a = got.mask[y * got.width + x];
          const b = mine[y * res + x];
          inter += a & b;
          union += a | b;
        }
      }
      show(shown.entry, { nice: true });
      return union ? inter / union : 0;
    },
  };

  return () => {
    disposed = true;
    clearTimeout(timer);
    cancelSearch();
    observer.disconnect();
    locator.dispose();
    stage.dispose();
    if (backend) running.finally(() => backend.dispose());
    delete window.__asteroidPareidolia;
    root.replaceChildren();
  };
}
