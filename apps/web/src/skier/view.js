import * as THREE from "three";
import { spruceGeometry, spruceMaterial } from "../glade/sculpted.mjs";
import { createSkier } from "./rig.mjs";

const STYLES = ["powder", "racing", "tricks", "turns", "trees", "groomer"];
const LEFT = "#ffffff", RIGHT = "#ffd400";
// Spruce as the mountain plants them (src/mountain/trees.mjs): scale h, sunk by .085h.
const TREES = [
  { name: "young", h: 0.2, args: [426, 0.58, "young"], x: -0.62 },
  { name: "wind", h: 0.29, args: [367, 0.69, "wind"], x: -0.32 },
  { name: "mature", h: 0.37, args: [], x: 0.32 },
  { name: "mature, tallest", h: 0.425, args: [], x: 0.64 },
];

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);

function light(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404858, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(-3, 5, 4);
  scene.add(sun);
}

function svgSkeleton(pose, bones) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 1 1");
  svg.setAttribute("preserveAspectRatio", "none");
  const P = pose.image;
  for (const [a, b] of bones) {
    const right = b[0] === "r"; // every right-side joint name starts with r
    for (const [stroke, width] of [["#000", 0.014], [right ? RIGHT : LEFT, 0.007]]) {
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", P[a][0]); line.setAttribute("y1", P[a][1]);
      line.setAttribute("x2", P[b][0]); line.setAttribute("y2", P[b][1]);
      line.setAttribute("stroke", stroke); line.setAttribute("stroke-width", width);
      line.setAttribute("stroke-linecap", "round");
      svg.append(line);
    }
  }
  for (const name in P) {
    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", P[name][0]); dot.setAttribute("cy", P[name][1]); dot.setAttribute("r", 0.009);
    dot.setAttribute("fill", "#ff3b30"); dot.setAttribute("stroke", "#000"); dot.setAttribute("stroke-width", 0.003);
    svg.append(dot);
  }
  return svg;
}

async function start() {
  const data = await (await fetch("./poses.json")).json();
  const poses = data.poses;
  const byId = Object.fromEntries(poses.map((p) => [p.id, p]));
  $("#count").textContent = `${poses.length} poses`;

  // ---------------------------------------------------------------- cards
  const grid = $("#grid");
  const cards = poses.map((pose) => {
    const card = document.createElement("article");
    card.className = "card";
    card.dataset.style = pose.style;
    card.innerHTML = `
      <div class="pair">
        <div class="frame${pose.frame ? "" : " is-authored"}">${pose.frame ? `<img loading="lazy" alt="${pose.label}, frame at ${pose.time}" src="./${pose.frame}">` : ""}</div>
        <div class="stage"></div>
      </div>
      <div class="title"><span>${pose.label}</span><button class="pick" type="button">use for size</button></div>
      <div class="meta"><span>${pose.style}</span><span>${pose.athlete}</span>${pose.url ? `<a href="${pose.url}" target="_blank" rel="noopener" title="${pose.source}">${pose.time}</a>` : `<span title="${pose.source}">authored, no footage</span>`}
        <span class="${pose.rig === "hand" ? "hand" : ""}">${pose.rig === "hand" ? "hand rig" : "auto rig"}</span><span>${pose.id}</span></div>`;
    card.querySelector(".frame").append(svgSkeleton(pose, data.bones));
    card.querySelector(".pick").addEventListener("click", () => pickScale(pose.id, true));
    grid.append(card);
    return { card, pose, stage: card.querySelector(".stage") };
  });

  const filters = $("#filters");
  let filter = "all";
  for (const style of ["all", ...STYLES]) {
    const n = style === "all" ? poses.length : poses.filter((p) => p.style === style).length;
    const chip = document.createElement("button");
    chip.className = "ld-chip" + (style === filter ? " is-on" : "");
    chip.textContent = `${style} ${n}`;
    chip.addEventListener("click", () => {
      filter = style;
      for (const c of filters.children) c.classList.toggle("is-on", c === chip);
      for (const c of cards) c.card.hidden = style !== "all" && c.pose.style !== style;
    });
    filters.append(chip);
  }

  let view = "camera";
  for (const chip of document.querySelectorAll("#views .ld-chip")) {
    chip.addEventListener("click", () => {
      view = chip.dataset.view;
      for (const c of document.querySelectorAll("#views .ld-chip")) c.classList.toggle("is-on", c === chip);
    });
  }

  // ---------------------------------------------------------------- 3D
  const canvas = $("#gl");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setScissorTest(true);
  renderer.setClearColor(0x0b0b0b, 1);

  const poseScene = new THREE.Scene();
  light(poseScene);
  const skier = createSkier();
  poseScene.add(skier.group);
  const poseCam = new THREE.OrthographicCamera(-1.4, 1.4, 1.4, -1.4, 0.1, 30);

  const scaleScene = new THREE.Scene();
  light(scaleScene);
  const snow = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 0.6), new THREE.MeshLambertMaterial({ color: 0xe8eef6 }));
  snow.position.y = -0.02;
  scaleScene.add(snow);
  const spruce = spruceMaterial();
  const treeTops = TREES.map((t) => {
    const g = spruceGeometry(...t.args);
    g.computeBoundingBox();
    const mesh = new THREE.Mesh(g, spruce);
    mesh.scale.setScalar(t.h);
    mesh.position.set(t.x, -0.085 * t.h, 0);
    scaleScene.add(mesh);
    const top = (g.boundingBox.max.y - 0.085) * t.h;
    return { ...t, top };
  });
  const scaleSkier = createSkier();
  const holder = new THREE.Group();
  holder.add(scaleSkier.group);
  scaleScene.add(holder);
  const scaleCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 30);
  scaleCam.position.set(0, 0.25, 6);
  scaleCam.lookAt(0, 0.2, 0);

  const stage = $("#scaleStage");
  const tags = [...treeTops.map((t) => ({ label: `${t.name} ${t.top.toFixed(2)}`, x: t.x, y: t.top })), { label: "skier", x: 0, y: 0 }]
    .map((t) => { const el = document.createElement("span"); el.className = "tag"; stage.append(el); return { ...t, el }; });

  // Size panel: the chosen pose, grounded, scaled to the height slider.
  const select = $("#scalePose");
  for (const p of poses) select.add(new Option(`${p.label} (${p.style})`, p.id));
  const height = $("#height");
  let scaleId = byId[params.get("pose")] ? params.get("pose") : poses.find((p) => p.label === "Standing")?.id ?? poses[0].id;
  height.value = params.get("h") ?? height.value;

  function fitScale() {
    const h = Number(height.value);
    const pose = byId[scaleId];
    scaleSkier.pose(pose);
    const g = scaleSkier.group;
    g.scale.setScalar(1);
    g.position.set(0, 0, 0);
    // Body height from the joints: head top to lowest point of the skis.
    const top = Math.max(...Object.values(pose.joints).map((j) => j[1])) + 0.13;
    const bottom = scaleSkier.floor();
    const k = h / Math.max(0.5, top - bottom);
    g.scale.setScalar(k);
    g.position.y = -bottom * k;
    tags.at(-1).y = h;
    tags.at(-1).label = `skier ${h.toFixed(2)}`;
    $("#heightVal").textContent = h.toFixed(2);
    const metres = 1.8 / h;
    const mature = treeTops.find((t) => t.name === "mature").top;
    $("#units").textContent =
      `At ${h.toFixed(2)}, a 1.8 m skier makes one map unit about ${metres.toFixed(1)} m, ` +
      `so an average mature spruce (${mature.toFixed(2)}) stands ${(mature * metres).toFixed(1)} m tall. ` +
      `Pose: ${pose.label}.`;
    const q = new URLSearchParams(location.search);
    q.set("h", h.toFixed(2)); q.set("pose", scaleId);
    history.replaceState(null, "", "?" + q);
  }
  function pickScale(id, scroll) {
    scaleId = id;
    select.value = id;
    for (const c of cards) c.card.classList.toggle("is-picked", c.pose.id === id);
    fitScale();
    if (scroll) stage.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  select.addEventListener("change", () => pickScale(select.value));
  height.addEventListener("input", fitScale);
  pickScale(scaleId);

  scaleSkier.showSkeleton(false);
  const bones = $("#skeleton");
  bones.addEventListener("click", () => {
    const on = !bones.classList.contains("is-on");
    bones.classList.toggle("is-on", on);
    bones.setAttribute("aria-pressed", on);
    skier.showSkeleton(on);
  });

  for (const chip of document.querySelectorAll("#modes .ld-chip[data-mode]")) {
    chip.addEventListener("click", () => {
      for (const c of document.querySelectorAll("#modes .ld-chip[data-mode]")) c.classList.toggle("is-on", c === chip);
      skier.setMode(chip.dataset.mode);
      scaleSkier.setMode(chip.dataset.mode);
      fitScale();
    });
  }

  const center = new THREE.Vector3();
  function aimAt(pose, t) {
    const js = Object.values(pose.joints);
    center.set(0, 0, 0);
    for (const j of js) center.add(new THREE.Vector3().fromArray(j));
    center.divideScalar(js.length);
    const angle = view === "side" ? Math.PI / 2 : view === "spin" ? t * 0.0006 : 0;
    poseCam.position.set(center.x + 10 * Math.sin(angle), center.y, center.z + 10 * Math.cos(angle));
    poseCam.up.set(0, 1, 0);
    poseCam.lookAt(center);
  }

  function frame(t) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio()))
      renderer.setSize(w, h, false);
    renderer.setScissor(0, 0, w, h);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.setClearColor(0x0b0b0b, 1);

    const draw = (el, scene, camera) => {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > h || r.right < 0 || r.left > w || r.width === 0) return null;
      // Keep the sticky header on top: clip at its bottom edge.
      const clipTop = Math.max(r.top, headerBottom);
      if (clipTop >= r.bottom) return null;
      renderer.setViewport(r.left, h - r.bottom, r.width, r.height);
      renderer.setScissor(r.left, h - r.bottom, r.width, r.bottom - clipTop);
      if (camera.isOrthographicCamera && camera === poseCam) {
        const a = r.width / r.height;
        camera.left = -1.4 * a; camera.right = 1.4 * a; camera.top = 1.4; camera.bottom = -1.4;
        camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
      return r;
    };
    const headerBottom = $("header").getBoundingClientRect().bottom;

    // Size panel
    const sr = stage.getBoundingClientRect();
    const aspect = sr.width / sr.height;
    const half = 0.34;
    scaleCam.left = -half * aspect; scaleCam.right = half * aspect; scaleCam.top = half; scaleCam.bottom = -half;
    scaleCam.updateProjectionMatrix();
    if (draw(stage, scaleScene, scaleCam)) {
      for (const tag of tags) {
        const p = new THREE.Vector3(tag.x, tag.y, 0).project(scaleCam);
        tag.el.style.left = `${((p.x + 1) / 2) * 100}%`;
        tag.el.style.top = `${((1 - p.y) / 2) * 100}%`;
        tag.el.textContent = tag.label;
      }
    }

    for (const c of cards) {
      if (c.card.hidden) continue;
      const r = c.stage.getBoundingClientRect();
      if (r.bottom < 0 || r.top > h) continue;
      skier.pose(c.pose);
      aimAt(c.pose, t);
      draw(c.stage, poseScene, poseCam);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

start().catch((e) => {
  console.error(e);
  $("#count").textContent = "Could not load poses.";
});
