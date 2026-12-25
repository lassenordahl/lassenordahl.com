// Family tree. This repo is public, so the family data is only here encrypted.
// { root, people[], places[], documents[], photos[], events[], questions[] }
const $ = (s, el = document) => el.querySelector(s);
const main = $("#main"), panel = $("#panel"), viewer = $("#viewer"), search = $("#search");

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return el;
}

// The public site only has locked/: the same data, encrypted with the family password (AES-GCM).
// data/ is the plain copy, on Lasse's machine only. Add ?locked to test the locked version there.
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname) && !location.search.includes("locked");
const bytes = (s) => new TextEncoder().encode(s);
let key;
async function makeKey(password) {
  const raw = await crypto.subtle.importKey("raw", bytes(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes("lassenordahl.com/tools/family"), iterations: 600000 },
    raw, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}
async function unlock(file, withKey = key) {
  const res = await fetch(`locked/${file}`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  const buf = await res.arrayBuffer();
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, withKey, buf.slice(12));
}
async function open(password) {
  const k = await makeKey(password.trim().toLowerCase());
  const plain = await unlock("family.enc", k);
  key = k;
  return JSON.parse(new TextDecoder().decode(plain));
}
const remember = {
  get: () => { try { return localStorage.getItem("family-password"); } catch { return null; } },
  set: (v) => { try { localStorage.setItem("family-password", v); } catch { /* private window: ask again next time */ } },
};
function askPassword() {
  document.body.classList.add("is-locked");
  return new Promise((done) => {
    const input = h("input", { id: "password", type: "password", autocomplete: "current-password", required: true });
    const note = h("p", { class: "dim", role: "status" });
    const button = h("button", { class: "ld-chip" }, "Open");
    main.replaceChildren(h("form", {
      class: "lock",
      onsubmit: async (e) => {
        e.preventDefault();
        button.disabled = true;
        note.textContent = "";
        try {
          const opened = await open(input.value);
          remember.set(input.value);
          document.body.classList.remove("is-locked");
          main.replaceChildren();
          done(opened);
        } catch (err) {
          note.textContent = err.name === "OperationError" ? "That password didn't work." : "The page couldn't load. Try again.";
          input.select();
        }
        button.disabled = false;
      },
    }, h("label", { for: "password" }, "Password"), h("div", {}, input, button), note));
    input.focus();
  });
}

let data;
if (LOCAL) data = await (await fetch("data/family.json", { cache: "no-store" })).json();
else {
  // A link can carry the password: /tools/family/#password. It leaves the address bar once used.
  const hash = decodeURIComponent(location.hash.slice(1));
  const linked = /^(tree|map|lives|wall|ask)?(\/|$)/.test(hash) ? null : hash;
  if (linked) history.replaceState(null, "", location.pathname + location.search);
  for (const password of [linked, remember.get()]) {
    if (!password || data) continue;
    data = await open(password).catch(() => null);
    if (data) remember.set(password);
  }
  data ??= await askPassword();
}
const byId = (list) => new Map((list ?? []).map((x) => [x.id, x]));
const people = byId(data.people), places = byId(data.places), docs = byId(data.documents), photos = byId(data.photos);

const CONFIDENCE = {
  documented: "Backed by records",
  likely: "Likely: the records fit, but one link is unproven",
  family: "Told by the family",
  maybe: "Maybe: depends on a link nobody has proven yet",
};
// A person's `maybe` ({ q, for, against, settle }) is a doubtful step: is this the right person?
// Everyone reached through that step is a maybe too, so collect the steps between each person and the root.
const maybes = new Map([[data.root, []]]);
for (const queue = [data.root]; queue.length;) {
  const id = queue.shift(), p = people.get(id);
  const near = [...(p.parents ?? []), ...(p.spouses ?? []), ...data.people.filter((x) => x.parents?.includes(id) || x.spouses?.includes(id)).map((x) => x.id)];
  for (const n of near) {
    if (maybes.has(n) || !people.has(n)) continue;
    maybes.set(n, people.get(n).maybe ? [...maybes.get(id), n] : maybes.get(id));
    queue.push(n);
  }
}
const maybesOf = (p) => maybes.get(p.id) ?? (p.maybe ? [p.id] : []);
const status = (p) => maybesOf(p).length ? "maybe" : p.confidence === "documented" ? "documented" : p.confidence === "probable" ? "likely" : "family";
const count = (n) => `${n} maybe${n === 1 ? "" : "s"}`;
const life = (p) => {
  if (p.living) return "Living";
  const b = p.born?.date, d = p.died?.date;
  const y = (s) => s.match(/\d{4}/)?.[0] ?? s;
  if (b && d) return `${y(b)}–${y(d)}`;
  if (b) return `Born ${y(b)}`;
  if (d) return `Died ${y(d)}`;
  return "Dates unknown";
};
const yearOf = (s) => Number(String(s ?? "").match(/\d{4}/)?.[0]) || null;
const placeName = (id) => places.get(id)?.name ?? id;
const childrenOf = (id) => data.people.filter((p) => p.parents?.includes(id));

// Every dated event, whether written out or implied by a birth or death.
const events = [...(data.events ?? [])];
for (const p of data.people) {
  if (p.living) continue;
  if (p.born?.date) events.push({ date: p.born.date, title: `${p.name} is born`, place: p.born.place, people: [p.id] });
  if (p.died?.date) events.push({ date: p.died.date, title: `${p.name} dies`, place: p.died.place, people: [p.id] });
}
for (const d of data.documents ?? []) {
  if (yearOf(d.date)) events.push({ date: d.date, title: d.title, place: d.place, people: d.people, doc: d.id });
}
const when = (s) => { const t = Date.parse(`${s} UTC`); return /\d{4}/.test(s) && !Number.isNaN(t) ? t : Date.UTC(yearOf(s), 0); };
events.sort((a, b) => when(a.date) - when(b.date));

// ---- Pictures. Each has a small copy, s-<name>, for the tree, the wall and the panel.
const urls = new Map();
function pictureUrl(file) {
  if (LOCAL) return Promise.resolve(`data/${file}`);
  if (!urls.has(file)) {
    const url = unlock(file.split("/").pop().replace(".webp", ".enc")).then((b) => URL.createObjectURL(new Blob([b], { type: "image/webp" })));
    url.catch(() => urls.delete(file));
    urls.set(file, url);
  }
  return urls.get(file);
}
const small = (file) => file.replace(/([^/]+)$/, "s-$1");
const inView = new IntersectionObserver((seen) => {
  for (const { target, isIntersecting } of seen) {
    if (!isIntersecting) continue;
    inView.unobserve(target);
    pictureUrl(target.dataset.file).then((src) => { target.src = src; }, () => target.classList.add("missing"));
  }
}, { rootMargin: "300px" });
// Pictures are decrypted when they come near the screen; size keeps their place until then.
function picture(file, alt, size) {
  const img = h("img", { alt, "data-file": file, width: size?.[0], height: size?.[1], draggable: "false" });
  img.addEventListener("load", () => img.classList.add("in"));
  inView.observe(img);
  return img;
}
// A person's own handwritten name, cut from a record.
const nameOf = (p) => p.name_file && picture(p.name_file, `${p.name}, as written in a record`);
const docsOf = (id) => (data.documents ?? []).filter((d) => d.people?.includes(id));
const portraitsOf = (p) => (data.photos ?? []).filter((x) => x.people?.includes(p.id));
const photosOf = (place) => (data.photos ?? []).filter((x) => x.place === place);

// ---- Tree: ancestors run left to right, one column per generation.
const COL = 280, ROW = 120, PAD = 24, TOP = 56;
const GENS = ["You", "Parents", "Grandparents", "Great-grandparents"];
function layoutTree() {
  const at = new Map(), links = [], seen = new Set();
  // Each family is packed against its neighbour one generation at a time, so short lines tuck in beside long ones.
  const place = (id, gen) => {
    seen.add(id);
    const edge = [], ids = [id], tops = [];
    for (const x of (people.get(id)?.parents ?? []).filter((x) => people.has(x) && !seen.has(x))) {
      const sub = place(x, gen + 1);
      let push = -Infinity;
      sub.edge.forEach((e, g) => { if (e && edge[g]) push = Math.max(push, edge[g][1] + 1 - e[0]); });
      if (push === -Infinity) push = 0;
      for (const k of sub.ids) at.get(k).y += push;
      sub.edge.forEach((e, g) => { if (e) edge[g] = [Math.min(edge[g]?.[0] ?? Infinity, e[0] + push), Math.max(edge[g]?.[1] ?? -Infinity, e[1] + push)]; });
      ids.push(...sub.ids);
      tops.push(at.get(x).y);
      links.push([id, x]);
    }
    const y = tops.length ? (Math.min(...tops) + Math.max(...tops)) / 2 : 0;
    at.set(id, { gen, y });
    edge[gen] = [y, y];
    return { edge, ids };
  };
  place(data.root, 0);
  const least = Math.min(...[...at.values()].map((a) => a.y));
  for (const a of at.values()) a.y -= least;
  const rootY = at.get(data.root).y;
  const root = people.get(data.root);
  data.people
    .filter((p) => p.id !== data.root && p.parents?.length && p.parents.every((x) => root.parents.includes(x)))
    .forEach((p, i) => {
      at.set(p.id, { gen: 0, y: rootY + 1 + i });
      p.parents.forEach((x) => links.push([p.id, x]));
    });
  return { at, links };
}

// The tree is drawn once. After that only the camera (x, y, scale k) and the lit line change.
let graph;
function buildTree() {
  const { at, links } = layoutTree();
  const gens = Math.max(...[...at.values()].map((a) => a.gen)) + 1;
  const rows = Math.max(...[...at.values()].map((a) => a.y)) + 1;
  const w = PAD * 2 + gens * COL - 60, ht = TOP + rows * ROW + PAD;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", w);
  svg.setAttribute("height", ht);
  const paths = links.map(([child, parent]) => {
    const a = at.get(child), b = at.get(parent);
    const x1 = PAD + a.gen * COL + 220, y1 = TOP + a.y * ROW + 50;
    const x2 = PAD + b.gen * COL, y2 = TOP + b.y * ROW + 50, mid = (x1 + x2) / 2;
    const el = document.createElementNS(svg.namespaceURI, "path");
    el.setAttribute("d", `M${x1} ${y1 + .5}H${mid + .5}V${y2 + .5}H${x2}`);
    if (people.get(parent).maybe) el.classList.add("maybe");
    svg.append(el);
    return { child, parent, el };
  });
  const tree = h("div", { class: "tree", style: `width:${w}px;height:${ht}px` }, svg);
  const nodes = new Map();
  for (const [id, a] of at) {
    const p = people.get(id);
    const el = h("button", {
      class: `node ${status(p)}${p.name_file ? "" : " bare"}`,
      style: `left:${PAD + a.gen * COL}px;top:${TOP + a.y * ROW}px`,
      title: p.name,
      onclick: () => go("tree", id),
    }, p.name_file && h("div", { class: "hand" }, nameOf(p)), h("div", { class: "who" }, h("b", {}, p.name), h("span", {}, [life(p), maybesOf(p).length && count(maybesOf(p).length)].filter(Boolean).join(", "))));
    nodes.set(id, el);
    tree.append(el);
  }
  // The headings stay at the top and keep their size at every zoom.
  const cols = Array.from({ length: gens }, (_, g) => h("span", {}));
  const box = h("div", { class: "graph" }, tree, h("div", { class: "cols" }, cols));
  const key = h("div", { class: "key" },
    h("div", { class: "zoom" },
      h("button", { class: "ld-chip", "aria-label": "Zoom out", onclick: () => zoomBy(1 / 1.5) }, "−"),
      h("button", { class: "ld-chip", "aria-label": "Zoom in", onclick: () => zoomBy(1.5) }, "+"),
      h("button", { class: "ld-chip", onclick: () => fitAll() }, "Whole tree")),
    Object.entries(CONFIDENCE).filter(([k]) => data.people.some((p) => status(p) === k)).map(([k, v]) => h("span", {}, h("i", { class: k }), v)));

  const MAX = 2, still = matchMedia("(prefers-reduced-motion: reduce)");
  const cam = { x: 0, y: 0, k: 1 }, to = { x: 0, y: 0, k: 1 };
  let frame = 0, then = 0;
  const size = () => [box.clientWidth, box.clientHeight];
  const whole = () => { const [vw, vh] = size(); return Math.min(1, vw / w, vh / ht); };
  function paint() {
    tree.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.k})`;
    // Lines keep at least one screen pixel, so the shape stays visible from far away.
    tree.style.setProperty("--line", `${Math.max(1, 1 / cam.k)}px`);
    // Far out, a box holds only the name, as large as it fits.
    tree.classList.toggle("far", cam.k < .62);
    cols.forEach((c, g) => {
      const text = COL * cam.k > 190 ? GENS[g] ?? `${g - 2} × great-grandparents` : COL * cam.k > 34 ? (g < 3 ? ["You", "P", "GP"][g] : `${g - 2}×`) : "";
      if (c.textContent !== text) c.textContent = text;
      c.style.transform = `translateX(${cam.x + (PAD + g * COL) * cam.k}px)`;
    });
  }
  // Keep part of the tree in view, however far someone drags.
  function hold(c) {
    const [vw, vh] = size(), mx = vw / 2, my = vh / 2;
    c.x = Math.min(mx, Math.max(mx - w * c.k, c.x));
    c.y = Math.min(my, Math.max(my - ht * c.k, c.y));
  }
  function step(now) {
    const f = 1 - Math.exp(-Math.min(50, now - then) / 70);
    then = now;
    // Move the scale by ratio and the position with it, so the point being zoomed on stays put.
    const k0 = cam.k, k1 = Math.abs(to.k / k0 - 1) < .0005 ? to.k : k0 * (to.k / k0) ** f;
    const t = Math.abs(to.k - k0) < 1e-9 ? f : (k1 - k0) / (to.k - k0);
    cam.x += (to.x - cam.x) * t;
    cam.y += (to.y - cam.y) * t;
    cam.k = k1;
    const done = cam.k === to.k && Math.hypot(to.x - cam.x, to.y - cam.y) < .3;
    if (done) Object.assign(cam, to);
    paint();
    frame = done ? 0 : requestAnimationFrame(step);
  }
  function glide(next, now) {
    Object.assign(to, next);
    hold(to);
    if (now || still.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      Object.assign(cam, to);
      paint();
    } else if (!frame) { then = performance.now(); frame = requestAnimationFrame(step); }
  }
  function zoomBy(f, px = size()[0] / 2, py = size()[1] / 2, now) {
    const k = Math.min(MAX, Math.max(whole() * .8, to.k * f)), r = k / to.k;
    glide({ k, x: px - (px - to.x) * r, y: py - (py - to.y) * r }, now);
  }
  function fitAll(now) {
    const [vw, vh] = size(), k = whole();
    glide({ k, x: (vw - w * k) / 2, y: (vh - ht * k) / 2 }, now);
  }
  // Bring a person into the part the panel leaves free, moving only if they are out of it.
  function focus(id, now) {
    const a = at.get(id);
    if (!a) return;
    const phone = innerWidth <= 900, [vw, full] = size(), vh = full * (phone && !panel.hidden ? .35 : 1);
    const k = now ? to.k : Math.max(.75, to.k);
    const wx = PAD + a.gen * COL, wy = TOP + a.y * ROW;
    const x = to.x + wx * to.k, y = to.y + wy * to.k;
    if (!now && k === to.k && x >= 24 && x + 220 * k <= vw - 24 && y >= 48 && y + 100 * k <= vh - 24) return;
    glide({ k, x: vw / 2 - (wx + 110) * k, y: vh / 2 - (wy + 50) * k }, now);
  }

  box.addEventListener("wheel", (e) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size()[1] : 1;
    const r = box.getBoundingClientRect();
    // A pinch sends many small steps and a wheel few large ones; the cap makes both feel alike.
    if (e.ctrlKey || e.metaKey) return zoomBy(Math.exp(-Math.max(-30, Math.min(30, e.deltaY * unit)) * .01), e.clientX - r.left, e.clientY - r.top);
    const side = e.shiftKey && !e.deltaX;
    glide({ k: to.k, x: to.x - (side ? e.deltaY : e.deltaX) * unit, y: to.y - (side ? 0 : e.deltaY) * unit });
  }, { passive: false });
  // Drag from anywhere, boxes included; two fingers pinch. A press that moves is not a click.
  const held = new Map();
  let moved = false, speed = [0, 0], stamp = 0;
  box.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button) return;
    if (!held.size) moved = false;
    held.set(e.pointerId, [e.clientX, e.clientY]);
    speed = [0, 0];
    glide({ ...cam }, true);
  });
  addEventListener("pointermove", (e) => {
    const was = held.get(e.pointerId);
    if (!was) return;
    const now = [e.clientX, e.clientY];
    if (!moved) {
      if (Math.hypot(now[0] - was[0], now[1] - was[1]) < 5 && held.size < 2) return;
      moved = true;
      box.classList.add("drag");
    }
    held.set(e.pointerId, now);
    const other = [...held].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const r = box.getBoundingClientRect(), d = (p) => Math.hypot(p[0] - other[0], p[1] - other[1]);
      const from = [(was[0] + other[0]) / 2, (was[1] + other[1]) / 2], mid = [(now[0] + other[0]) / 2, (now[1] + other[1]) / 2];
      glide({ k: to.k, x: to.x + mid[0] - from[0], y: to.y + mid[1] - from[1] }, true);
      return zoomBy(d(now) / Math.max(1, d(was)), mid[0] - r.left, mid[1] - r.top, true);
    }
    const dx = now[0] - was[0], dy = now[1] - was[1], dt = Math.max(1, e.timeStamp - stamp);
    stamp = e.timeStamp;
    speed = [speed[0] * .6 + dx / dt * .4, speed[1] * .6 + dy / dt * .4];
    glide({ k: to.k, x: to.x + dx, y: to.y + dy }, true);
  });
  const drop = (e) => {
    if (!held.delete(e.pointerId) || held.size) return;
    box.classList.remove("drag");
    // Let go while moving and it coasts to a stop.
    if (moved && e.type === "pointerup" && e.timeStamp - stamp < 60) glide({ k: to.k, x: to.x + speed[0] * 120, y: to.y + speed[1] * 120 });
  };
  addEventListener("pointerup", drop);
  addEventListener("pointercancel", drop);
  box.addEventListener("click", (e) => { if (moved && e.detail) { e.preventDefault(); e.stopPropagation(); } moved = false; }, true);
  // Tabbing to a box off screen: move the camera there, not the clipped element's own scroll.
  box.addEventListener("focusin", (e) => {
    box.scrollTo(0, 0);
    if (!e.target.matches(":focus-visible")) return;
    for (const [id, el] of nodes) if (el === e.target) focus(id);
  });
  box.addEventListener("scroll", () => box.scrollTo(0, 0));

  // Light the whole line through a person: back to their ancestors and down to you.
  const childOf = new Map(links.map(([c, p]) => [p, c]));
  function light(selected) {
    const line = new Set();
    const up = (id) => { line.add(id); people.get(id)?.parents?.forEach(up); };
    if (at.has(selected)) {
      up(selected);
      for (let id = selected; id; id = childOf.get(id)) line.add(id);
    }
    tree.classList.toggle("lit", line.size > 0);
    for (const [id, el] of nodes) el.classList.toggle("line", line.has(id));
    for (const { child, parent, el } of paths) el.classList.toggle("on", line.has(child) && line.has(parent));
    for (const [id, el] of nodes) el.classList.toggle("on", id === selected);
  }
  // First sight: you on the left, with the first few generations around you.
  function start() {
    const near = [...at.values()].filter((a) => a.gen < 4), ys = near.map((a) => TOP + a.y * ROW);
    const [vw, vh] = size(), top = Math.min(...ys), k = Math.min(1, Math.max(.35, Math.min(vh / (Math.max(...ys) + 100 - top + 80), vw / (4 * COL))));
    const me = TOP + at.get(data.root).y * ROW + 50;
    glide({ k, x: 0, y: vh / 2 - me * k }, true);
  }
  // Arrow keys: right to a parent, left to the child, up and down within a generation.
  function near(id, key) {
    const a = at.get(id);
    if (!a) return data.root;
    if (key === "ArrowLeft") return childOf.get(id);
    if (key === "ArrowRight") return links.find(([c]) => c === id)?.[1];
    const d = key === "ArrowUp" ? -1 : 1;
    return [...at].filter(([, b]) => b.gen === a.gen && (b.y - a.y) * d > 0).sort((p, q) => (p[1].y - q[1].y) * d)[0]?.[0];
  }
  return { box, key, light, focus, start, near, zoomBy, fitAll };
}

let treeFocus;
function drawTree(selected) {
  const first = !graph;
  graph ??= buildTree();
  if (graph.box.parentNode !== main) main.replaceChildren(graph.box, graph.key);
  graph.light(selected);
  if (first) graph.start();
  treeFocus = (id) => graph.focus(id);
}

function dragToScroll(tree) {
  tree.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button || e.target.closest("button")) return;
    const from = [e.clientX, e.clientY, main.scrollLeft, main.scrollTop];
    tree.classList.add("drag");
    tree.setPointerCapture(e.pointerId);
    const move = (m) => main.scrollTo(from[2] + from[0] - m.clientX, from[3] + from[1] - m.clientY);
    tree.addEventListener("pointermove", move);
    tree.addEventListener("lostpointercapture", () => {
      tree.removeEventListener("pointermove", move);
      tree.classList.remove("drag");
    }, { once: true });
  });
}

// ---- Map: Natural Earth outlines on a canvas, in web mercator (0..1).
const mx = (lon) => (lon + 180) / 360;
const my = (lat) => .5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
let world, view, mapStop, mapFocus, mapYear = null;

// Where each person was, by the dated records: birth, records they appear in, death.
// A move happened some time before the first record in the new place.
const tracks = new Map();
for (const p of data.people) {
  const stops = p.living ? [] : [p.born, p.died].map((f, i) => f?.place && yearOf(f.date) && { year: yearOf(f.date), place: f.place, order: i * 2 });
  for (const e of events) {
    const d = e.doc && docs.get(e.doc);
    if (e.place && yearOf(e.date) && (d ? (d.there ?? d.people) : p.living ? e.people : [])?.includes(p.id)) stops.push({ year: yearOf(e.date), place: e.place, order: 1 });
  }
  const list = stops.filter((x) => x && places.get(x.place)?.lat != null).sort((a, b) => a.year - b.year || a.order - b.order);
  if (list.length) tracks.set(p.id, list);
}
const moves = [...tracks].flatMap(([id, list]) => list.slice(1).map((b, i) => ({ id, from: list[i].place, to: b.place, year: b.year })).filter((m) => m.from !== m.to));
function whereIn(id, year) {
  const p = people.get(id), list = tracks.get(id);
  if (!p.living && year > (yearOf(p.died?.date) ?? list.at(-1).year + 5)) return null;
  return list.findLast((x) => x.year <= year)?.place;
}

async function drawMap() {
  world ??= (await (await fetch("world.json")).json()).map((c) => {
    const path = new Path2D();
    for (const r of c.r) {
      let x = 0, y = 0;
      for (let i = 0; i < r.length; i += 2) {
        x += r[i]; y += r[i + 1];
        path[i ? "lineTo" : "moveTo"](mx(x / 100), my(Math.min(84, y / 100)));
      }
      path.closePath();
    }
    return { name: c.n, x: mx(c.x), y: my(c.y), path };
  });
  if (route().view !== "map") return;

  const canvas = h("canvas"), ctx = canvas.getContext("2d");
  const box = h("div", { class: "map" }, canvas);
  const shown = data.places.filter((p) => p.lat != null);
  const total = (p) => new Set([...linked(p.id).people, ...linked(p.id).docs.map((d) => d.id)]).size;
  const home = shown.filter((p) => p.lon > -30);
  let here = new Map();
  const count = (p) => (mapYear == null ? total(p) : here.get(p.id) ?? 0);
  const pins = h("div"), pinOf = new Map();
  const buttons = h("div", { class: "zoom" },
    h("button", { class: "ld-chip", onclick: () => fit(home) }, "Europe"),
    h("button", { class: "ld-chip", onclick: () => fit(shown) }, "All"),
    h("button", { class: "ld-chip", "aria-label": "Zoom out", onclick: () => zoom(1 / 1.6) }, "−"),
    h("button", { class: "ld-chip", "aria-label": "Zoom in", onclick: () => zoom(1.6) }, "+"));
  const years = events.map((e) => yearOf(e.date)).filter(Boolean), Y0 = Math.min(...years), Y1 = Math.max(...years);
  const slide = h("input", { type: "range", min: Y0, max: Y1, step: 1, "aria-label": "Year" });
  const said = h("div", { class: "said" }), big = h("b", { class: "year" }), playB = h("button", { class: "ld-chip" }, "Play the years"), allB = h("button", { class: "ld-chip" }, "All years");
  let timer;
  const pause = () => { clearInterval(timer); timer = null; playB.textContent = "Play the years"; };
  function setYear(y) {
    mapYear = y;
    here = new Map();
    if (y != null) for (const id of tracks.keys()) { const at = whereIn(id, y); if (at) here.set(at, (here.get(at) ?? 0) + 1); }
    slide.value = y ?? Y1;
    big.textContent = y ?? `${Y0}–${Y1}`;
    allB.hidden = y == null;
    const recent = y == null ? [] : events.filter((e) => yearOf(e.date) <= y && yearOf(e.date) > y - 6).slice(-3).reverse();
    said.replaceChildren(...recent.map((e) => {
      const d = docs.get(e.doc);
      return h("button", { onclick: () => { pause(); if (d) openDoc(d.id); else go("map", e.people[0]); } }, d?.file && picture(small(d.file), ""), h("span", {}, h("b", {}, e.title), [yearOf(e.date), e.place && placeName(e.place)].filter(Boolean).join(", ")));
    }));
    draw();
  }
  playB.addEventListener("click", () => {
    if (timer) return pause();
    playB.textContent = "Pause";
    if (mapYear == null || mapYear >= Y1) setYear(Y0);
    timer = setInterval(() => (mapYear >= Y1 ? pause() : setYear(mapYear + 1)), 180);
  });
  allB.addEventListener("click", () => { pause(); setYear(null); });
  slide.addEventListener("input", () => { pause(); setYear(Number(slide.value)); });
  const time = h("div", { class: "time" }, said, h("div", {}, big, playB, allB, slide));
  box.append(pins, buttons, time, h("div", { class: "credit" }, "Natural Earth. Today's borders."));
  main.replaceChildren(box);

  let W = 0, H = 0, sized = false;
  function fit(list) {
    const xs = list.map((p) => mx(p.lon)), ys = list.map((p) => my(p.lat));
    if (!xs.length) { view = { x: .5, y: .35, k: W }; return draw(); }
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min((W - 160) / Math.max(x1 - x0, .01), (H - 260) / Math.max(y1 - y0, .01), 60000);
    view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 24 / k, k };
    draw();
  }
  function zoom(f, px = W / 2, py = H / 2) {
    const k = Math.max(300, Math.min(400000, view.k * f));
    view.x += (px - W / 2) * (1 / view.k - 1 / k);
    view.y += (py - H / 2) * (1 / view.k - 1 / k);
    view.k = k;
    draw();
  }
  function draw() {
    const dpr = devicePixelRatio;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const k = view.k * dpr;
    ctx.setTransform(k, 0, 0, k, canvas.width / 2 - view.x * k, canvas.height / 2 - view.y * k);
    ctx.lineWidth = 1 / view.k;
    ctx.fillStyle = "#161616";
    ctx.strokeStyle = "#444";
    for (const c of world) { ctx.fill(c.path, "evenodd"); ctx.stroke(c.path); }

    // Journeys, as arcs. With a year set, the latest moves are bright and the older ones fade.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const spot = (id) => { const p = places.get(id); return [(mx(p.lon) - view.x) * view.k + W / 2, (my(p.lat) - view.y) * view.k + H / 2]; };
    const who = people.has(route().id) ? route().id : null;
    for (const m of moves) {
      if (mapYear != null && m.year > mapYear) continue;
      const [x1, y1] = spot(m.from), [x2, y2] = spot(m.to), dx = x2 - x1, dy = y2 - y1;
      const age = mapYear == null ? 20 : mapYear - m.year;
      ctx.globalAlpha = who ? (m.id === who ? 1 : .08) : Math.max(.3, 1 - age / 14);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = m.id === who ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2 + dy * .18, (y1 + y2) / 2 - dx * .18, x2, y2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Pins that would overlap share one marker; it splits as you zoom in.
    const groups = [];
    for (const p of [...shown].sort((a, b) => count(b) - count(a))) {
      const x = (mx(p.lon) - view.x) * view.k + W / 2, y = (my(p.lat) - view.y) * view.k + H / 2;
      const near = groups.find((g) => Math.abs(g.x - x) < 52 && Math.abs(g.y - y) < 60);
      if (near) near.places.push(p); else groups.push({ x, y, places: [p] });
    }
    const used = new Set();
    for (const g of groups) {
      const lead = g.places.find((p) => photosOf(p.id).length) ?? g.places[0];
      const n = g.places.reduce((sum, p) => sum + count(p), 0), more = g.places.length > 1 ? ` +${g.places.length - 1}` : "";
      let pin = pinOf.get(lead.id);
      if (!pin) {
        const f = photosOf(lead.id)[0];
        pin = h("button", { class: `pin${f ? " photo" : ""}` }, f && picture(small(f.file), ""), h("i", {}), h("span", {}));
        pinOf.set(lead.id, pin);
        pins.append(pin);
      }
      used.add(lead.id);
      pin.hidden = false;
      pin.style.transform = `translate(${g.x}px,${g.y}px)`;
      pin.classList.toggle("empty", !n);
      $("i", pin).textContent = n || "";
      $("span", pin).textContent = lead.name + more;
      pin.onclick = () => (more && view.k < 200000 ? zoom(3, g.x, g.y) : go("map", lead.id));
    }
    for (const [id, pin] of pinOf) if (!used.has(id)) pin.hidden = true;
  }
  const ro = new ResizeObserver(() => {
    W = box.clientWidth; H = box.clientHeight;
    if (!W) return;
    canvas.width = W * devicePixelRatio;
    canvas.height = H * devicePixelRatio;
    if (!view) fit(home);
    setYear(mapYear);
    if (!sized) mapFocus(route().id);
    sized = true;
  });
  ro.observe(box);
  mapStop = () => { ro.disconnect(); pause(); };
  mapFocus = (id) => {
    if (!view || !W) return;
    const stops = tracks.get(id)?.map((x) => places.get(x.place));
    if (stops) return new Set(stops).size > 1 ? fit(stops) : mapFocus(stops[0].id);
    const p = places.get(id);
    if (p?.lat == null) return draw();
    view.x = mx(p.lon);
    view.y = my(p.lat) + (innerWidth <= 900 ? H * .3 / view.k : 0);
    draw();
  };

  box.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = box.getBoundingClientRect();
    zoom(Math.exp(-e.deltaY * .002), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  const touches = new Map();
  box.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    box.setPointerCapture(e.pointerId);
  });
  box.addEventListener("pointermove", (e) => {
    const was = touches.get(e.pointerId);
    if (!was) return;
    const other = [...touches].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const d = (a) => Math.hypot(a[0] - other[0], a[1] - other[1]);
      const r = box.getBoundingClientRect();
      const now = [e.clientX, e.clientY];
      zoom(d(now) / Math.max(1, d(was)), (now[0] + other[0]) / 2 - r.left, (now[1] + other[1]) / 2 - r.top);
    } else {
      view.x -= (e.clientX - was[0]) / view.k;
      view.y -= (e.clientY - was[1]) / view.k;
      draw();
    }
    touches.set(e.pointerId, [e.clientX, e.clientY]);
  });
  for (const t of ["pointerup", "pointercancel"]) box.addEventListener(t, (e) => touches.delete(e.pointerId));
}

function linked(placeId) {
  const ev = events.filter((e) => e.place === placeId);
  const ids = new Set(ev.flatMap((e) => e.people ?? []));
  for (const p of data.people) if (p.places?.includes(placeId) || p.born?.place === placeId || p.died?.place === placeId) ids.add(p.id);
  return { people: [...ids].filter((id) => people.has(id)), docs: (data.documents ?? []).filter((d) => d.place === placeId) };
}

// ---- Lists
// "sorvagen" finds Sørvågen, "boguslaw" finds Bogusław.
const PLAIN = { ø: "o", ł: "l", æ: "ae", đ: "d", ß: "ss" };
const fold = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[øłæđß]/g, (c) => PLAIN[c]);
const row = (left, title, sub, onclick) =>
  h(onclick ? "button" : "div", { class: "row", onclick }, h("span", {}, left), h("span", {}, h("b", {}, title), sub && h("span", { class: "sub" }, sub)));
const names = (ids) => (ids ?? []).map((id) => people.get(id)?.name).filter(Boolean).join(", ");
const page = (...kids) => main.replaceChildren(h("div", { class: "page" }, kids));


// ---- Lives: one bar per person on a shared scale of years, grouped by family line. A square on a bar is a record.
const WARS = [[1914, 1918, "1914–18"], [1939, 1945, "1939–45"]];
let livesZoom = 1;
// Each great-grandparent heads a line: everyone reached from them without passing back through a grandparent.
function lines() {
  const up = (ids) => ids.flatMap((id) => people.get(id)?.parents ?? []).filter((id) => people.has(id));
  const grand = up(up([data.root])), heads = up(grand), seen = new Set([data.root, ...up([data.root]), ...grand, ...heads]);
  const out = heads.map((id) => ({ name: `${people.get(id).name.split(" ")[0]}'s family`, list: [id], queue: [id] }));
  for (let busy = true; busy;) {
    busy = false;
    for (const l of out) {
      const next = [];
      for (const id of l.queue) {
        const p = people.get(id);
        for (const n of [...(p.parents ?? []), ...(p.spouses ?? []), ...data.people.filter((x) => x.parents?.includes(id) || x.spouses?.includes(id)).map((x) => x.id)])
          if (!seen.has(n) && people.has(n)) { seen.add(n); l.list.push(n); next.push(n); busy = true; }
      }
      l.queue = next;
    }
  }
  const rest = data.people.filter((p) => !p.living && !seen.has(p.id)).map((p) => p.id);
  return [...out, { name: "Other relatives", list: rest }]
    .map((l) => ({ name: l.name, people: l.list.map((id) => people.get(id)).filter((p) => !p.living && yearOf(p.born?.date)).sort((a, b) => when(a.born.date) - when(b.born.date)) }))
    .filter((l) => l.people.length);
}
function drawLives(selected) {
  const groups = lines(), all = groups.flatMap((g) => g.people);
  const START = Math.floor(Math.min(...all.map((p) => yearOf(p.born.date))) / 10) * 10, END = new Date().getFullYear();
  const ROWH = 26, NAME = innerWidth <= 900 ? 132 : 220, room = main.clientWidth - NAME - 40;
  const perYear = Math.max(room, 480) / (END - START) * livesZoom, x = (y) => NAME + (y - START) * perYear;
  const box = h("div", { class: "lives", style: `width:${Math.ceil(x(END) + 24)}px` });
  const back = h("div", { class: "back" });
  for (const [a, b, t] of WARS) back.append(h("div", { class: "war", title: t, style: `left:${x(a)}px;width:${(b - a + 1) * perYear}px` }));
  const every = perYear * 10 > 44 ? 10 : perYear * 20 > 44 ? 20 : 50, axis = h("div", { class: "axis" }, h("div", { class: "corner", style: `width:${NAME}px` }));
  for (let y = Math.ceil(START / every) * every; y < END; y += every) {
    back.append(h("div", { class: "decade", style: `left:${x(y)}px` }));
    axis.append(h("span", { style: `left:${x(y)}px` }, String(y)));
  }
  const year = h("b", {}), line = h("div", { class: "now" }), ages = [];
  axis.append(year);
  box.append(back, line, axis);
  for (const g of groups) {
    box.append(h("h2", {}, h("span", { style: `width:${NAME}px` }, g.name)));
    for (const p of g.people) {
      const b = yearOf(p.born.date), d = yearOf(p.died?.date);
      const mine = docsOf(p.id).filter((r) => yearOf(r.date) && (r.there ?? r.people).includes(p.id));
      const end = Math.max(b + 1, d ?? Math.max(b + 10, ...mine.map((r) => yearOf(r.date))));
      const age = h("i", {});
      ages.push({ b, end, age });
      box.append(h("div", { class: `life ${status(p)}${p.id === selected ? " on" : ""}`, "data-id": p.id, style: `height:${ROWH}px` },
        h("button", { class: "name", style: `width:${NAME}px`, onclick: () => go("lives", p.id) }, p.name),
        h("button", { class: `span${d ? "" : " open"}`, tabindex: -1, title: `${p.name}, ${life(p)}`, style: `left:${x(b)}px;width:${(end - b) * perYear}px`, onclick: () => go("lives", p.id) }, age),
        [...new Map(mine.map((r) => [yearOf(r.date), r])).values()].map((r) => h("button", {
          class: "bead", "aria-label": `${r.date}: ${r.title}`, style: `left:${x(yearOf(r.date))}px`, onclick: () => openDoc(r.id),
          onpointerenter: (e) => peek(e.currentTarget, r), onpointerleave: () => peek(null),
        }))));
    }
  }
  const at = (e) => Math.floor(START + (e.clientX - box.getBoundingClientRect().left - NAME) / perYear);
  const hide = () => { line.hidden = year.hidden = true; ages.forEach((a) => { a.age.textContent = ""; }); };
  hide();
  box.addEventListener("pointermove", (e) => {
    const y = at(e);
    if (y < START || y > END) return hide();
    line.hidden = year.hidden = false;
    line.style.left = year.style.left = `${x(y)}px`;
    year.textContent = y;
    for (const a of ages) {
      a.age.textContent = y >= a.b && y <= a.end ? String(y - a.b) : "";
      a.age.style.left = `${(y - a.b) * perYear + 6}px`;
    }
  });
  box.addEventListener("pointerleave", hide);
  const zoom = (f) => () => {
    const mid = (main.scrollLeft + main.clientWidth / 2 - NAME) / perYear, top = main.scrollTop;
    livesZoom = Math.min(8, Math.max(1, livesZoom * f));
    drawLives(route().id);
    const now = Math.max(room, 480) / (END - START) * livesZoom;
    main.scrollTo(NAME + mid * now - main.clientWidth / 2, top);
  };
  main.replaceChildren(box, h("div", { class: "bar" },
    h("button", { class: "ld-chip", "aria-label": "Zoom out", disabled: livesZoom <= 1, onclick: zoom(1 / 1.6) }, "−"),
    h("button", { class: "ld-chip", "aria-label": "Zoom in", onclick: zoom(1.6) }, "+"),
    h("span", { class: "dim" }, "Move across to see how old everyone was. Squares are records.")));
  dragToScroll(box);
}
// A record's picture and title, next to its square.
const tip = h("div", { class: "peek", hidden: true });
document.body.append(tip);
function peek(el, r) {
  tip.hidden = !el;
  if (!el) return;
  tip.replaceChildren(...[r.file && picture(small(r.file), "", r.size), h("b", {}, r.title), h("span", {}, r.date)].filter(Boolean));
  const b = el.getBoundingClientRect(), tall = r.file ? 230 : 60;
  tip.style.left = `${Math.min(innerWidth - 256, Math.max(8, b.left - 110))}px`;
  tip.style.top = `${b.bottom + tall > innerHeight ? b.top - tall : b.bottom + 8}px`;
}

// ---- Wall: every picture, scan and place, oldest first.
let wallKind = "all";
function wallItems() {
  const ds = (data.documents ?? []).map((d) => ({ d, year: yearOf(d.date) ?? 9999, open: () => openDoc(d.id, wallItems()) }));
  const ps = (data.photos ?? []).map((f) => ({ f, year: yearOf(f.year) ?? 9998, open: () => openPhoto(f.id, wallItems()) }));
  return [...(wallKind === "places" ? [] : ds), ...(wallKind === "records" ? [] : ps)].sort((a, b) => a.year - b.year);
}
const photoLine = (f) => [placeName(f.place), f.year].filter(Boolean).join(", ");
function tile({ d, f, open }) {
  if (f) return h("button", { class: "tile", onclick: open }, picture(small(f.file), f.title, f.size), h("span", {}, h("b", {}, f.title), photoLine(f)));
  return h("button", { class: `tile${d.file ? "" : " words"}`, onclick: open },
    d.file ? picture(small(d.file), d.title, d.size) : h("p", {}, d.translationEn),
    h("span", {}, h("b", {}, d.title), [d.date, d.place && placeName(d.place)].filter(Boolean).join(", ")));
}
function drawWall() {
  const chip = (k, t) => h("button", { class: `ld-chip${wallKind === k ? " is-on" : ""}`, onclick: () => { wallKind = k; drawWall(); main.scrollTo(0, 0); } }, t);
  main.replaceChildren(h("div", { class: "wallbar" }, chip("all", "Everything"), chip("records", "Records"), chip("places", "Places")), masonry(wallItems().map(tile), 260));
}
// Tiles go to the shortest column, so the wall still reads left to right by date.
function masonry(tiles, min) {
  const box = h("div", { class: "wall" });
  const lay = () => {
    const n = Math.max(2, Math.floor(box.clientWidth / min)), cols = Array.from({ length: n }, () => ({ el: h("div"), tall: 0 }));
    if (box.children.length === n) return;
    for (const t of tiles) {
      const img = $("img", t), c = cols.reduce((a, b) => (b.tall < a.tall - .01 ? b : a));
      c.el.append(t);
      c.tall += (img?.getAttribute("width") ? img.getAttribute("height") / img.getAttribute("width") : .5) + .25;
    }
    box.replaceChildren(...cols.map((c) => c.el));
  };
  new ResizeObserver(lay).observe(box);
  return box;
}

// ---- Ask: one question at a time, next to what we found. Answers stay in this browser until they're copied.
const answers = (() => { try { return JSON.parse(localStorage.getItem("family-answers")) ?? {}; } catch { return {}; } })();
const saveAnswers = () => { try { localStorage.setItem("family-answers", JSON.stringify(answers)); } catch { /* private window */ } };
const asks = [
  ...data.people.filter((p, i, all) => p.maybe && all.findIndex((x) => x.maybe?.q === p.maybe.q) === i).map((p) => ({ id: p.id, about: p.id, text: p.maybe.q, for: p.maybe.for, against: p.maybe.against, settle: p.maybe.settle })),
  ...(data.questions ?? []),
];
const maybeBox = (p) => h("div", { class: "maybe-box" }, h("b", {}, p.maybe.q),
  [["For", p.maybe.for], ["Against", p.maybe.against]].filter(([, t]) => t).map(([k, t]) => h("p", {}, h("span", {}, k), t)),
  h("button", { class: "ld-chip", onclick: () => go("ask", p.id) }, answers[p.id]?.pick ? `You said: ${answers[p.id].pick}` : "Answer this"));
function answerText() {
  return asks.filter((a) => answers[a.id]?.pick || answers[a.id]?.note)
    .map((a) => `${a.text}\n→ ${[answers[a.id].pick, answers[a.id].note].filter(Boolean).join(". ")}`).join("\n\n");
}
function drawAsk(id) {
  if (!asks.length) return page(h("p", {}, "No questions right now."));
  const i = Math.max(0, asks.findIndex((a) => a.id === id)), a = asks[i], mine = (answers[a.id] ??= {});
  const step = (n) => go("ask", asks[(i + n + asks.length) % asks.length].id);
  const depend = a.for && data.people.filter((p) => p.id !== a.about && maybesOf(p).includes(a.about)).length;
  const p = people.get(a.about);
  const pics = [
    ...docsOf(a.about).filter((d) => d.file).map((d) => tile({ d, open: () => openDoc(d.id) })),
    ...(a.places ?? [p?.born?.place, p?.died?.place, ...(p?.places ?? [])]).filter((x, n, all) => x && all.indexOf(x) === n).flatMap(photosOf).map((f) => tile({ f, open: () => openPhoto(f.id) })),
  ].slice(0, 6);
  const note = h("textarea", { id: "note", rows: 3, placeholder: a.hint ?? "Names, places, half-remembered stories" });
  note.value = mine.note ?? "";
  const copy = h("button", { class: "ld-chip" }, "Copy all answers");
  copy.addEventListener("click", async () => {
    const text = answerText();
    try { await navigator.clipboard.writeText(text); copy.textContent = "Copied"; } catch { copy.textContent = "Couldn't copy"; }
    setTimeout(() => { copy.textContent = "Copy all answers"; }, 1500);
  });
  const tally = h("div", { class: "tally" });
  const mark = () => {
    copy.disabled = !answerText();
    tally.replaceChildren(...asks.map((q, n) => h("button", { class: `${answers[q.id]?.pick || answers[q.id]?.note ? "done" : ""}${n === i ? " on" : ""}`, title: q.text, "aria-label": `Question ${n + 1}: ${q.text}`, onclick: () => go("ask", q.id) })));
  };
  note.addEventListener("input", () => { mine.note = note.value.trim(); saveAnswers(); mark(); });
  mark();
  main.replaceChildren(h("div", { class: `ask${pics.length ? "" : " plain"}` },
    h("div", { class: "case" },
      h("p", { class: "dim" }, [`${i + 1} of ${asks.length}`, p?.name].filter(Boolean).join(", ")),
      h("h2", {}, a.text),
      [["Why ask", a.why], ["For", a.for], ["Against", a.against]].filter(([, t]) => t).map(([k, t]) => [h("h3", {}, k), h("p", {}, t)]),
      depend > 0 && h("p", {}, `${depend} more ${depend === 1 ? "person depends" : "people depend"} on this answer.`),
      a.open ? null : h("div", { class: "picks" }, ["Yes", "No", "Not sure"].map((t) => h("button", { class: `ld-chip${mine.pick === t ? " is-on" : ""}`, "aria-pressed": String(mine.pick === t), onclick: () => { mine.pick = mine.pick === t ? null : t; saveAnswers(); drawAsk(a.id); } }, t))),
      h("label", { for: "note" }, a.open ? "What do you know?" : "Anything to add?"), note,
      h("div", { class: "picks" }, h("button", { class: "ld-chip", onclick: () => step(-1) }, "Back"), h("button", { class: "ld-chip", onclick: () => step(1) }, "Next"), copy),
      tally),
    pics.length ? masonry(pics, 220) : null));
}
function drawSearch(q) {
  const hit = (...s) => fold(s.flat().filter(Boolean).join(" ")).includes(q);
  const ps = data.people.filter((p) => hit(p.name, p.altNames));
  const pl = data.places.filter((p) => hit(p.name, p.note));
  const ds = (data.documents ?? []).filter((d) => hit(d.title, d.archive, d.transcription, d.translationEn, names(d.people)));
  const open = (v, id) => () => { search.value = ""; go(v, id); };
  page(ps.length + pl.length + ds.length ? [
    ps.length && [h("h2", {}, "People"), ...ps.map((p) => row(life(p), p.name, null, open("tree", p.id)))],
    pl.length && [h("h2", {}, "Places"), ...pl.map((p) => row("", p.name, p.note, open("map", p.id)))],
    ds.length && [h("h2", {}, "Records"), ...ds.map((d) => row(d.date ?? "Undated", d.title, names(d.people), () => openDoc(d.id)))],
  ].filter(Boolean).flat() : h("p", {}, "Nothing matches."));
}

// ---- Details panel
const personLinks = (title, ids) => ids?.length ? [h("h3", {}, title), ...ids.map((id) => h("button", { class: "link", onclick: () => go("tree", id) }, people.get(id).name))] : [];
const lifePlaces = (p) => [...new Set([p.born?.place, ...(p.places ?? []), p.died?.place])].filter((x) => places.has(x));

function drawPanel(id) {
  const p = people.get(id), pl = places.get(id);
  panel.hidden = !(p || pl);
  main.classList.toggle("with-panel", !panel.hidden);
  if (panel.hidden) return;
  const thumbs = (list) => list.length ? h("div", { class: "thumbs" }, list) : null;
  const close = h("button", { class: "ld-chip close", "aria-label": "Close details", onclick: () => go(route().view) }, "×");
  const known = (ids) => (ids ?? []).filter((x) => people.has(x));
  const fact = (label, f) => f && (f.date || f.place) && [h("h3", {}, label), h("p", {}, [f.date, f.place && placeName(f.place)].filter(Boolean).join(", "))];
  panel.replaceChildren(close, ...(p ? [
    ...portraitsOf(p).map((f) => h("button", { class: "portrait", "aria-label": `Open the photo of ${p.name}`, onclick: () => openPhoto(f.id) }, picture(f.file, p.name))),
    p.name_file && h("div", { class: "hand" }, nameOf(p)),
    h("h2", {}, p.name), h("p", { class: "dim" }, life(p)),
    p.altNames?.length && h("p", { class: "dim" }, `Also known as ${p.altNames.join(", ")}`),
    p.bio && h("p", {}, p.bio),
    tracks.has(p.id) && !p.living && route().view !== "map" && h("button", { class: "ld-chip", onclick: () => go("map", p.id) }, "Follow on the map"),
    ...(p.living ? [] : [fact("Born", p.born), fact("Died", p.died)]).filter(Boolean).flat(),
    h("h3", {}, "How sure is this?"), h("p", {}, status(p) === "maybe" ? `${count(maybesOf(p).length)} between ${p.name} and the family:` : CONFIDENCE[status(p)]),
    ...maybesOf(p).filter((x) => x !== p.id).map((x) => h("button", { class: "link", onclick: () => go("tree", x) }, people.get(x).maybe.q)),
    p.maybe && maybeBox(p), p.reasoning && h("p", {}, p.reasoning),
    ...personLinks("Parents", known(p.parents)), ...personLinks("Married", known(p.spouses)),
    ...personLinks("Children", childrenOf(p.id).map((c) => c.id)),
    docsOf(p.id).length && h("h3", {}, "Records"),
    thumbs(docsOf(p.id).map((d) => tile({ d, open: () => openDoc(d.id) }))),
    lifePlaces(p).length && h("h3", {}, "Places"),
    ...lifePlaces(p).map((x) => [h("button", { class: "link", onclick: () => go("map", x) }, placeName(x)), thumbs(photosOf(x).slice(0, 2).map((f) => tile({ f, open: () => openPhoto(f.id) })))]).flat(),
  ] : [
    h("h2", {}, pl.name), pl.note && h("p", {}, pl.note),
    thumbs(photosOf(id).map((f) => tile({ f, open: () => openPhoto(f.id) }))),
    ...personLinks("People", linked(id).people),
    linked(id).docs.length && h("h3", {}, "Records"), thumbs(linked(id).docs.map((d) => tile({ d, open: () => openDoc(d.id) }))),
  ]).filter(Boolean));
  panel.scrollTop = 0;
}

// `list` is the wall's order, so the arrows walk along it.
function show(file, title, text, mine, list, box) {
  const at = list?.findIndex((x) => (x.d ?? x.f).id === mine) ?? -1;
  const step = (n) => list[(at + n + list.length) % list.length].open();
  const pic = file && h("div", { class: "pic" }, h("div", { class: "sheet" }, picture(small(file), title), box && h("i", { class: "found", style: `left:${box[0] * 100}%;top:${box[1] * 100}%;width:${box[2] * 100}%;height:${box[3] * 100}%` })));
  viewer.onkeydown = (e) => { if (at >= 0 && e.key === "ArrowRight") step(1); if (at >= 0 && e.key === "ArrowLeft") step(-1); };
  viewer.replaceChildren(
    h("div", { class: "tools" }, at >= 0 && [h("button", { class: "ld-chip", "aria-label": "Previous", onclick: () => step(-1) }, "←"), h("button", { class: "ld-chip", "aria-label": "Next", onclick: () => step(1) }, "→")],
      h("button", { class: "ld-chip", "aria-label": "Close", onclick: () => viewer.close() }, "×")),
    h("div", { class: `in${pic ? "" : " text"}` }, pic, h("div", { class: "txt" }, h("h2", {}, title), text)));
  if (!viewer.open) viewer.showModal();
  if (!pic) return;
  const sheet = $(".sheet", pic), img = $("img", pic);
  pictureUrl(file).then((src) => { const full = new Image(); full.onload = () => { img.src = src; }; full.src = src; }, () => {});
  // Click to look closer (straight to the family's entry when we know where it is), drag to move, click to step back.
  const zoom = (k, fx, fy) => {
    sheet.style.width = `${k * 100}%`;
    pic.classList.toggle("big", k > 1);
    pic.scrollTo(fx * sheet.clientWidth - pic.clientWidth / 2, fy * sheet.clientHeight - pic.clientHeight / 2);
  };
  let from, moved;
  pic.addEventListener("pointerdown", (e) => { from = [e.clientX, e.clientY, pic.scrollLeft, pic.scrollTop]; moved = false; });
  pic.addEventListener("pointermove", (e) => {
    if (!from || e.pointerType !== "mouse") return;
    if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 4) moved = true;
    if (moved) pic.scrollTo(from[2] + from[0] - e.clientX, from[3] + from[1] - e.clientY);
  });
  for (const t of ["pointerup", "pointerleave", "pointercancel"]) pic.addEventListener(t, () => { from = null; });
  pic.addEventListener("click", (e) => {
    if (moved) return;
    if (pic.classList.contains("big")) return zoom(1, 0, 0);
    const r = sheet.getBoundingClientRect();
    zoom(3, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });
  if (box) $(".found", pic).addEventListener("click", (e) => { if (pic.classList.contains("big") || moved) return; e.stopPropagation(); zoom(Math.min(4, Math.max(1.6, .95 / box[2])), box[0] + box[2] / 2, box[1] + box[3] / 2); });
}
const block = (t, s) => s ? [h("h3", {}, t), h("p", {}, s)] : [];
const inTree = (ids) => (ids ?? []).filter((id) => people.has(id)).map((id) => h("button", { class: "link", onclick: () => { viewer.close(); go("tree", id); } }, people.get(id).name));
function openDoc(id, list) {
  const d = docs.get(id);
  show(d.file, d.title, [
    h("p", { class: "dim" }, [d.date, d.place && placeName(d.place)].filter(Boolean).join(", ")),
    block("In English", d.translationEn), block("As written", d.transcription), h("h3", {}, "People"), inTree(d.people),
    block("Source", [d.archive, d.reference, d.licence].filter(Boolean).join("\n")),
    d.url && h("p", {}, h("a", { href: d.url, target: "_blank", rel: "noreferrer" }, "Open the original"))], id, list, d.box);
}
function openPhoto(id, list) {
  const f = photos.get(id);
  show(f.file, f.title, [
    h("p", { class: "dim" }, photoLine(f)),
    ...(f.people ? [h("h3", {}, "People"), inTree(f.people)] : [h("p", {}, "A picture of the place, not of the family."), h("h3", {}, "Family here"), inTree(linked(f.place).people)]),
    block("Source", [f.author, f.licence, f.source ?? "Wikimedia Commons"].filter(Boolean).join("\n")),
    h("p", {}, h("a", { href: f.page, target: "_blank", rel: "noreferrer" }, "Open the original"))], id, list);
}
viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });

// ---- Routing: #view/id
const VIEWS = { tree: drawTree, map: drawMap, lives: drawLives, wall: drawWall, ask: drawAsk };
const route = () => {
  const [v, id] = location.hash.slice(1).split("/");
  return { view: VIEWS[v] ? v : "tree", id: id && decodeURIComponent(id) };
};
const go = (v, id) => { location.hash = id ? `${v}/${encodeURIComponent(id)}` : v; };
let last;
function render() {
  const { view: v, id } = route();
  for (const b of document.querySelectorAll("[data-view]")) {
    b.classList.toggle("is-on", b.dataset.view === v);
    b.toggleAttribute("aria-current", b.dataset.view === v);
  }
  // The lists and map stay put while the panel changes; the tree redraws to light the line.
  if (v !== last || v === "tree" || v === "ask") {
    mapStop?.();
    mapStop = null;
    peek(null);
    VIEWS[v](id);
    if (v !== "tree") main.scrollTo(0, 0);
  }
  last = v;
  drawPanel(v === "ask" || v === "wall" ? null : id);
  for (const el of document.querySelectorAll(".life")) el.classList.toggle("on", el.dataset.id === id);
  if (v === "map") mapFocus?.(id);
  if (v === "tree") treeFocus(id);
}
$("#views").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) { if (search.value) { search.value = ""; last = null; } go(b.dataset.view); render(); } });
search.addEventListener("input", () => {
  const q = fold(search.value.trim());
  last = null;
  if (q) { mapStop?.(); drawSearch(q); } else render();
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !viewer.open && !panel.hidden) go(route().view);
  if (e.key === "/" && document.activeElement !== search) { e.preventDefault(); search.focus(); }
});
addEventListener("keydown", (e) => {
  const { view: v, id } = route();
  if (v !== "tree" || !graph?.box.isConnected || viewer.open || e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input, textarea")) return;
  if (e.key.startsWith("Arrow")) { const to = graph.near(id, e.key); if (to) go("tree", to); }
  else if (e.key === "+" || e.key === "=") graph.zoomBy(1.5);
  else if (e.key === "-") graph.zoomBy(1 / 1.5);
  else if (e.key === "0") graph.fitAll();
  else return;
  e.preventDefault();
});
addEventListener("hashchange", render);
render();

// On this machine only: reload when the data file changes, so research shows up as it lands.
if (LOCAL) {
  let seen;
  setInterval(async () => {
    const res = await fetch("data/family.json", { method: "HEAD", cache: "no-store" }).catch(() => null);
    const stamp = res?.ok && res.headers.get("last-modified");
    if (!stamp) return;
    if (seen && stamp !== seen && !viewer.open && !search.value) location.reload();
    else seen ??= stamp;
  }, 5000);
}
