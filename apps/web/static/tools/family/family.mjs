// Family tree. This repo is public, so the family data is only here encrypted.
// { root, people[], places[], documents[], photos[], events[] }
import { camera, fill } from "./camera.mjs";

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

// The tree is one canvas, so every zoom step is a single cheap redraw and nothing snaps between sizes.
// Clicks are looked up by position. Clear buttons over the boxes serve the keyboard and screen readers;
// they only move when the camera rests, and never form a layer of their own (a phone can't hold one that big).
let graph;
const FONT = getComputedStyle(document.body).fontFamily;
const INK = { documented: "#fff", likely: "#aaa", maybe: "#888", family: "#666" };
const smooth = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function buildTree() {
  const { at, links } = layoutTree();
  const gens = Math.max(...[...at.values()].map((a) => a.gen)) + 1;
  const rows = Math.max(...[...at.values()].map((a) => a.y)) + 1;
  const w = PAD * 2 + gens * COL - 60, ht = TOP + rows * ROW + PAD;
  const canvas = h("canvas"), ctx = canvas.getContext("2d");
  ctx.font = `100px ${FONT}`;
  const wide = () => { ctx.font = `100px ${FONT}`; return ctx.measureText("0").width / 100; };
  // Two ways to letter a box: close up, the name in full on one line; far out, only the name, as large as it fits.
  const SMALL = 11, LARGE = 22, ROOM = 196;
  function letter(p, char) {
    const fit = Math.floor(ROOM / (SMALL * char)), cut = (s) => (s.length > fit ? `${s.slice(0, fit - 1)}…` : s);
    const across = Math.floor(ROOM / (LARGE * char)), large = [];
    for (let word of p.name.split(" ")) {
      if (large.length && `${large.at(-1)} ${word}`.length <= across) { large[large.length - 1] += ` ${word}`; continue; }
      for (; word.length > across; word = word.slice(across)) large.push(word.slice(0, across));
      large.push(word);
    }
    return { name: cut(p.name), life: cut([life(p), maybesOf(p).length && count(maybesOf(p).length)].filter(Boolean).join(", ")), large: large.slice(0, 3) };
  }
  const tree = h("div", { class: "tree" });
  const nodes = [...at].map(([id, a]) => {
    const p = people.get(id);
    const node = { id, p, kind: status(p), x: PAD + a.gen * COL, y: TOP + a.y * ROW };
    node.el = h("button", { class: "node", style: `left:${node.x}px;top:${node.y}px`, title: `${p.name}, ${life(p)}`, onclick: () => go("tree", id) });
    tree.append(node.el);
    return node;
  });
  const nodeOf = new Map(nodes.map((n) => [n.id, n])), nodeAt = new Map(nodes.map((n) => [n.el, n]));
  const letterAll = () => { const char = wide(); for (const n of nodes) n.text = letter(n.p, char); };
  letterAll();
  // Free space above each box, for a first name when the box is too small to hold one.
  for (const n of nodes) n.free = Math.min(...nodes.filter((o) => o.x === n.x && o.y < n.y).map((o) => n.y - o.y - 100), 1e4);
  // The headings stay at the top and keep their size at every zoom.
  const cols = Array.from({ length: gens }, () => h("span", {}));
  const box = h("div", { class: "graph" }, canvas, tree, h("div", { class: "cols" }, cols));
  const key = h("div", { class: "key" },
    h("div", { class: "zoom" },
      h("button", { class: "ld-chip", "aria-label": "Zoom out", onclick: () => cam.zoomBy(1 / 1.6) }, "−"),
      h("button", { class: "ld-chip", "aria-label": "Zoom in", onclick: () => cam.zoomBy(1.6) }, "+"),
      h("button", { class: "ld-chip", onclick: () => fitAll() }, "Whole tree")),
    Object.entries(CONFIDENCE).filter(([k]) => data.people.some((p) => status(p) === k)).map(([k, v]) => h("span", {}, h("i", { class: k }), v)));

  let line = new Set(), chosen = null, hover = null;
  // A handwritten name is decrypted the first time its box is seen close up.
  function hand(n) {
    if (n.hand === undefined) {
      n.hand = null;
      pictureUrl(n.p.name_file).then(async (src) => { const img = new Image(); img.src = src; await img.decode(); n.hand = img; cam.repaint(); }).catch(() => {});
    }
    return n.hand;
  }
  function paint({ x, y, k }, moving) {
    const d = fill(canvas, box), [vw, vh] = cam.size(), px = Math.max(1, Math.round(d)) / d;
    // At rest, edges sit on whole pixels and look sharp. In motion they don't, or they would jitter.
    const snap = moving ? (v) => v : (v) => Math.round(v * d) / d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    if (!moving) tree.style.transform = `translate(${x}px,${y}px) scale(${k})`;

    ctx.lineWidth = px;
    const nudge = Math.round(d) % 2 ? .5 / d : 0;
    const wires = (list, color, dash) => {
      ctx.strokeStyle = color;
      ctx.setLineDash(dash ? [4 * k, 4 * k] : []);
      ctx.beginPath();
      for (const [child, parent] of list) {
        const a = nodeOf.get(child), b = nodeOf.get(parent);
        const x1 = (a.x + 220) * k + x, x2 = b.x * k + x, y1 = (a.y + 50) * k + y, y2 = (b.y + 50) * k + y;
        if (x2 < 0 || x1 > vw || Math.max(y1, y2) < 0 || Math.min(y1, y2) > vh) continue;
        const m = snap((x1 + x2) / 2) + nudge, top = snap(y1) + nudge, end = snap(y2) + nudge;
        ctx.moveTo(x1, top); ctx.lineTo(m, top); ctx.lineTo(m, end); ctx.lineTo(x2, end);
      }
      ctx.stroke();
    };
    const on = ([a, b]) => line.has(a) && line.has(b), doubt = ([, b]) => !!people.get(b).maybe;
    for (const dash of [false, true]) {
      wires(links.filter((l) => !on(l) && doubt(l) === dash), "#666", dash);
      wires(links.filter((l) => on(l) && doubt(l) === dash), "#fff", dash);
    }

    const near = smooth(k, .5, .68), far = 1 - smooth(k, .44, .6), legible = smooth(LARGE * k, 3, 6);
    const seen = nodes.filter((n) => n.x * k + x < vw && (n.x + 220) * k + x > 0 && n.y * k + y < vh && (n.y + 100) * k + y > 0);
    const dim = (n) => (line.size && !line.has(n.id) && n.id !== hover ? .45 : 1);
    for (const n of seen) {
      // Without handwriting a box is shorter close up.
      const inset = n.p.name_file ? 0 : 23 * near;
      const l = snap(n.x * k + x), t = snap((n.y + inset) * k + y), bw = snap(220 * k), bh = snap((100 - 2 * inset) * k);
      n.at = [l, t, bh];
      ctx.globalAlpha = dim(n);
      const lit = n.id === chosen || n.id === hover;
      if (lit) { ctx.fillStyle = n.id === chosen ? "#fff" : "#222"; ctx.fillRect(l, t, bw, bh); }
      else if (legible < 1) {
        // Too far out to read: the boxes fill in, so the shape of the family still shows.
        ctx.globalAlpha = dim(n) * .5 * (1 - legible);
        ctx.fillStyle = INK[n.kind];
        ctx.fillRect(l, t, bw, bh);
        ctx.globalAlpha = dim(n);
      }
      if (near && n.p.name_file) {
        const img = hand(n);
        ctx.globalAlpha = dim(n) * near;
        ctx.fillStyle = "#0d0d0d";
        ctx.fillRect(l, t, bw, 44 * k);
        if (img) ctx.drawImage(img, l, t, bw, 44 * k);
        ctx.globalAlpha = dim(n);
      }
      ctx.setLineDash(n.kind === "maybe" ? [4 * k, 4 * k] : []);
      ctx.strokeStyle = lit ? "#fff" : INK[n.kind];
      ctx.strokeRect(l + px / 2, t + px / 2, bw - px, bh - px);
    }
    ctx.textBaseline = "middle";
    if (near) {
      ctx.font = `${SMALL * k}px ${FONT}`;
      for (const n of seen) {
        const [l, t, bh] = n.at, mid = n.p.name_file ? t + 72 * k : t + bh / 2;
        ctx.globalAlpha = dim(n) * near;
        ctx.fillStyle = n.id === chosen ? "#000" : "#fff";
        ctx.fillText(n.text.name, l + 12 * k, mid - 8 * k);
        ctx.fillStyle = n.id === chosen ? "#444" : "#888";
        ctx.fillText(n.text.life, l + 12 * k, mid + 8 * k);
      }
    }
    if (far && legible) {
      ctx.font = `${LARGE * k}px ${FONT}`;
      for (const n of seen) {
        const [l, t, bh] = n.at;
        ctx.globalAlpha = dim(n) * far * legible;
        ctx.fillStyle = n.id === chosen ? "#000" : "#fff";
        n.text.large.forEach((s, i, all) => ctx.fillText(s, l + 12 * k, t + bh / 2 + (i - (all.length - 1) / 2) * 26 * k));
      }
    }
    if (legible < 1) {
      ctx.font = `10px ${FONT}`;
      // Closest generations first; a name that would cover a box or another name is left out.
      const taken = seen.map((n) => [n.at[0], n.at[1], 220 * k, n.at[2]]);
      for (const n of [...seen].sort((a, b) => a.x - b.x)) {
        const room = smooth(n.free * k, 12, 18), [l, t] = n.at, first = n.p.name.split(" ")[0];
        if (!room) continue;
        const long = ctx.measureText(first).width;
        if (taken.some(([x2, y2, w2, h2]) => l < x2 + w2 && l + long > x2 && t - 12 < y2 + h2 && t - 2 > y2)) continue;
        taken.push([l, t - 12, long + 4, 10]);
        ctx.globalAlpha = room * (1 - legible) * .7;
        ctx.fillStyle = "#000";
        ctx.fillRect(l - 1, t - 13, long + 3, 12);
        ctx.globalAlpha = dim(n) * room * (1 - legible);
        ctx.fillStyle = "#fff";
        ctx.fillText(first, l, t - 7);
      }
    }
    ctx.globalAlpha = 1;
    cols.forEach((c, g) => {
      const text = COL * k > 190 ? GENS[g] ?? `${g - 2} × great-grandparents` : COL * k > 34 ? (g < 3 ? ["You", "P", "GP"][g] : `${g - 2}×`) : "";
      if (c.textContent !== text) c.textContent = text;
      c.style.transform = `translateX(${x + (PAD + g * COL) * k}px)`;
    });
  }
  const whole = () => { const [vw, vh] = cam.size(); return Math.min(1, vw / w, vh / ht); };
  const cam = camera(box, {
    min: () => whole() * .3, max: () => 4, paint,
    // Some of the tree stays in view, however far someone drags.
    hold(c) {
      const [vw, vh] = cam.size(), gx = Math.min(120, w * c.k), gy = Math.min(120, ht * c.k);
      return { k: c.k, x: Math.min(vw - gx, Math.max(gx - w * c.k, c.x)), y: Math.min(vh - gy, Math.max(gy - ht * c.k, c.y)) };
    },
  });
  new ResizeObserver(() => { if (box.clientWidth) cam.repaint(); }).observe(box);
  document.fonts.load(`11px ${FONT}`).then(() => { letterAll(); cam.repaint(); }, () => {});
  function fitAll() {
    const [vw, vh] = cam.size(), k = whole() * .96;
    cam.fly({ k, x: (vw - w * k) / 2, y: (vh - ht * k) / 2 });
  }
  // Bring a person to the middle of the part the panel leaves free, close enough to read.
  function focus(id, now) {
    const n = nodeOf.get(id);
    if (!n) return;
    const [vw, vh] = cam.size(), room = innerWidth <= 900 && !panel.hidden ? .4 : 1, k = Math.max(1, cam.cam.k);
    cam[now ? "set" : "fly"]({ k, x: vw / 2 - (n.x + 110) * k, y: vh * room / 2 - (n.y + 50) * k });
  }
  function under(e) {
    const r = box.getBoundingClientRect(), { x, y, k } = cam.cam, wx = (e.clientX - r.left - x) / k, wy = (e.clientY - r.top - y) / k;
    return nodes.find((n) => wx >= n.x && wx <= n.x + 220 && wy >= n.y && wy <= n.y + 100)?.id ?? null;
  }
  const point = (id) => { if (id !== hover) { hover = id; box.classList.toggle("over", !!id); box.title = id ? people.get(id).name : ""; cam.repaint(); } };
  box.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !box.classList.contains("drag")) point(under(e)); });
  box.addEventListener("pointerleave", () => point(null));
  // A click from the keyboard has no position (detail 0) and goes to the button itself.
  box.addEventListener("click", (e) => { const id = e.detail && under(e); if (id) go("tree", id); });
  // Tabbing to a box off screen: move the camera there, not the clipped element's own scroll.
  box.addEventListener("focusin", (e) => {
    box.scrollTo(0, 0);
    if (e.target.matches(":focus-visible")) focus(nodeAt.get(e.target)?.id);
  });
  box.addEventListener("scroll", () => box.scrollTo(0, 0));

  // Light the whole line through a person: back to their ancestors and down to you.
  const childOf = new Map(links.map(([c, p]) => [p, c]));
  function light(id) {
    line = new Set();
    chosen = nodeOf.has(id) ? id : null;
    const up = (x) => { line.add(x); people.get(x)?.parents?.forEach(up); };
    if (chosen) {
      up(chosen);
      for (let x = chosen; x; x = childOf.get(x)) line.add(x);
    }
    cam.repaint();
  }
  // First sight: you on the left with the first generations around you. A phone is too narrow for that, so it gets all of them.
  function start() {
    const [vw, vh] = cam.size(), phone = vw < 700;
    const ys = nodes.filter((n) => n.x < PAD + 4 * COL).map((n) => n.y), top = Math.min(...ys), low = Math.max(...ys) + 100;
    const k = Math.min(1, (vh - 72) / (phone ? ht - TOP : low - top), vw / (4 * COL));
    if (phone) return cam.set({ k, x: 0, y: 48 - TOP * k });
    const near = Math.max(.35, k);
    cam.set({ k: near, x: 0, y: vh / 2 - (nodeOf.get(data.root).y + 50) * near });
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
  return { box, key, light, focus, start, near, has: (id) => at.has(id), zoomBy: cam.zoomBy, repaint: cam.repaint, fitAll };
}
// The tree only draws ancestors (and your siblings). For anyone else, the closest relative who is in it.
function spotFor(id) {
  if (!people.has(id) || graph.has(id)) return id;
  for (const queue = [id], seen = new Set(queue); queue.length;) {
    const x = queue.shift(), p = people.get(x);
    if (graph.has(x)) return x;
    for (const n of [...(p.spouses ?? []), ...(p.parents ?? []), ...data.people.filter((c) => c.parents?.includes(x) || c.spouses?.includes(x)).map((c) => c.id)])
      if (people.has(n) && !seen.has(n)) { seen.add(n); queue.push(n); }
  }
  return null;
}
let started = false;
function drawTree(id) {
  graph ??= buildTree();
  if (graph.box.parentNode !== main) main.replaceChildren(graph.box, graph.key);
  if (!started) graph.start();
  graph.light(spotFor(id));
}
function focusTree(id) {
  graph.focus(spotFor(id), !started);
  started = true;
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
let atlas, mapYear = null;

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
// Kilometres between two places.
function apart(a, b) {
  const r = Math.PI / 180, s = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

// Each outline in five levels of detail. A level is used while the points it leaves out are under a pixel apart.
const DETAIL = [1e-3, 4e-4, 1.6e-4, 6.4e-5, 0];
function outline(c) {
  const rings = c.r.map((r) => {
    let x = 0, y = 0;
    const out = [];
    for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; out.push([mx(x / 100), my(Math.min(84, y / 100))]); }
    return out;
  });
  const all = rings.flat(), edge = (i, f) => all.reduce((m, p) => f(m, p[i]), all[0][i]);
  const paths = DETAIL.map((gap) => {
    const path = new Path2D();
    for (const ring of rings) {
      const kept = [ring[0]];
      for (const p of ring) { const q = kept.at(-1); if (Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) > gap) kept.push(p); }
      if (kept.length < 3) continue;
      kept.forEach((p, i) => path[i ? "lineTo" : "moveTo"](p[0], p[1]));
      path.closePath();
    }
    return path;
  });
  return { x0: edge(0, Math.min), x1: edge(0, Math.max), y0: edge(1, Math.min), y1: edge(1, Math.max), paths };
}

async function buildMap() {
  const world = (await (await fetch("world.json")).json()).filter((c) => c.r.length).map(outline);
  const canvas = h("canvas"), ctx = canvas.getContext("2d");
  const spots = data.places.filter((p) => p.lat != null).map((p) => ({ p, id: p.id, x: mx(p.lon), y: my(p.lat), folk: linked(p.id).people }));
  const spotOf = new Map(spots.map((s) => [s.id, s]));
  const home = spots.filter((s) => s.p.lon > -30);
  let here = new Map(), who = null, chosen = new Set();

  // A town is its picture with the name beside it.
  const town = (id) => photosOf(id).find((f) => !f.people);
  const pins = h("div", { class: "pins" });
  for (const s of spots) {
    const f = town(s.id);
    s.pin = h("button", { class: "pin off", tabindex: -1, onclick: () => go("map", s.id) }, f ? picture(small(f.file), "") : h("i", {}), h("span", {}, h("b", {}), h("small", {})));
    pins.append(s.pin);
  }
  const buttons = h("div", { class: "zoom" },
    h("button", { class: "ld-chip", onclick: () => cam.fly(fit(home)) }, "Europe"),
    h("button", { class: "ld-chip", onclick: () => cam.fly(fit(spots)) }, "All"),
    h("button", { class: "ld-chip", "aria-label": "Zoom out", onclick: () => cam.zoomBy(1 / 1.8) }, "−"),
    h("button", { class: "ld-chip", "aria-label": "Zoom in", onclick: () => cam.zoomBy(1.8) }, "+"));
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
    grouped = null;
    cam.repaint();
  }
  playB.addEventListener("click", () => {
    if (timer) return pause();
    playB.textContent = "Pause";
    if (mapYear == null || mapYear >= Y1) setYear(Y0);
    timer = setInterval(() => (mapYear >= Y1 ? pause() : setYear(mapYear + 1)), 180);
  });
  allB.addEventListener("click", () => { pause(); setYear(null); });
  slide.addEventListener("input", () => { pause(); setYear(Number(slide.value)); });
  const time = h("div", { class: "time", "data-still": true }, said, h("div", {}, big, playB, allB, slide));
  buttons.dataset.still = "";
  const box = h("div", { class: "map" }, canvas, pins, buttons, time, h("div", { class: "credit" }, "Natural Earth. Today's borders."));

  // Towns that would overlap share one pin. This is worked out for steps of zoom, not for every frame,
  // so pins hold still while the map moves. What was picked always gets its own pin.
  const APART = [138, 50];
  let grouped = null;
  function group(k) {
    const step = Math.round(Math.log2(k) * 2) / 2;
    if (grouped === step) return;
    grouped = step;
    const at = 2 ** step, n = (s) => (mapYear == null ? s.folk.length : here.get(s.id) ?? 0), groups = [];
    const rank = (s) => (chosen.has(s.id) ? 1e6 : 0) + (town(s.id) ? 1e3 : 0) + n(s);
    for (const s of [...spots].sort((a, b) => rank(b) - rank(a))) {
      const into = groups.find(([g]) => Math.abs(g.x - s.x) * at < APART[0] && Math.abs(g.y - s.y) * at < APART[1]);
      if (into) into.push(s); else groups.push([s]);
    }
    const lead = new Map(groups.map((g) => [g[0], g]));
    for (const s of spots) {
      const g = lead.get(s);
      s.pin.classList.toggle("off", !g);
      s.pin.tabIndex = g ? 0 : -1;
      if (!g) continue;
      const sum = mapYear == null ? new Set(g.flatMap((x) => x.folk)).size : g.reduce((t, x) => t + n(x), 0);
      s.pin.classList.toggle("on", chosen.has(s.id));
      s.pin.classList.toggle("empty", !sum || (chosen.size > 0 && !chosen.has(s.id)));
      $("b", s.pin).textContent = s.p.name.split(",")[0] + (g.length > 1 ? ` +${g.length - 1}` : "");
      $("small", s.pin).textContent = sum ? `${sum} ${sum === 1 ? "person" : "people"}` : "";
      s.pin.title = g.map((x) => x.p.name).join("\n");
    }
  }

  function paint({ x, y, k }) {
    const d = fill(canvas, box), [vw, vh] = cam.size();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k * d, 0, 0, k * d, x * d, y * d);
    ctx.lineWidth = 1 / k;
    ctx.fillStyle = "#161616";
    ctx.strokeStyle = "#444";
    const level = DETAIL.findIndex((gap) => gap * k <= .7);
    for (const c of world) {
      if (c.x1 * k + x < 0 || c.x0 * k + x > vw || c.y1 * k + y < 0 || c.y0 * k + y > vh) continue;
      ctx.fill(c.paths[level], "evenodd");
      ctx.stroke(c.paths[level]);
    }
    // Journeys, as arcs. With a year set, the latest moves are bright and the older ones fade.
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.strokeStyle = "#fff";
    for (const m of moves) {
      if (mapYear != null && m.year > mapYear) continue;
      const a = spotOf.get(m.from), b = spotOf.get(m.to);
      const x1 = a.x * k + x, y1 = a.y * k + y, x2 = b.x * k + x, y2 = b.y * k + y, dx = x2 - x1, dy = y2 - y1;
      ctx.globalAlpha = who ? (m.id === who ? 1 : .08) : mapYear == null ? .3 : Math.max(.3, 1 - (mapYear - m.year) / 14);
      ctx.lineWidth = m.id === who ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2 + dy * .18, (y1 + y2) / 2 - dx * .18, x2, y2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    group(k);
    for (const s of spots) s.pin.style.transform = `translate(${s.x * k + x}px,${s.y * k + y}px)`;
  }
  const cam = camera(box, {
    min: () => 300, max: () => 400000, paint,
    hold(c) {
      const [vw, vh] = cam.size();
      return { k: c.k, x: Math.min(vw / 2, Math.max(vw / 2 - c.k, c.x)), y: Math.min(vh / 2, Math.max(vh / 2 - c.k, c.y)) };
    },
  });
  // On a phone the panel covers the lower part.
  const middle = () => { const [vw, vh] = cam.size(); return [vw / 2, vh * (innerWidth <= 900 && !panel.hidden ? .2 : .5)]; };
  const centre = (x, y, k) => { const [px, py] = middle(); return { k, x: px - x * k, y: py - y * k }; };
  function fit(list) {
    const xs = list.map((s) => s.x), ys = list.map((s) => s.y), [vw, vh] = cam.size(), free = middle()[1] * 2;
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.max(300, Math.min(Math.max(vw - 300, vw * .5) / Math.max(x1 - x0, 1e-6), Math.max(free - 200, free * .5) / Math.max(y1 - y0, 1e-6), 30000));
    return centre((x0 + x1) / 2, (y0 + y1) / 2, k);
  }
  // Pick a place, or a person's whole journey: light it and travel there.
  function focus(id, now) {
    const stops = [...new Set((tracks.get(id) ?? []).map((t) => spotOf.get(t.place)))], s = spotOf.get(id) ?? (stops.length === 1 ? stops[0] : null);
    who = tracks.has(id) ? id : null;
    chosen = new Set(s ? [s.id] : stops.map((t) => t.id));
    grouped = null;
    const move = now ? cam.set : cam.fly;
    if (s) {
      // Close enough that the towns around it have their own pins, or, for a lonely one, that the country around it shows.
      const need = Math.max(...spots.filter((o) => o !== s).map((o) => 1.2 * Math.min(APART[0] / Math.abs(o.x - s.x), APART[1] / Math.abs(o.y - s.y))));
      const least = Math.max(3000, Math.min(30000, need)), most = need > 6000 ? Infinity : 6000;
      move(centre(s.x, s.y, Math.min(most, Math.max(least, cam.cam.k))));
    } else if (stops.length) move(fit(stops));
    else cam.repaint();
  }
  new ResizeObserver(() => { if (box.clientWidth) cam.repaint(); }).observe(box);
  function start() { cam.set(fit(home)); setYear(null); }
  return { box, focus, start, pause, zoomBy: cam.zoomBy, repaint: cam.repaint, fitAll: () => cam.fly(fit(home)) };
}
let mapReady;
async function drawMap() {
  const built = await (mapReady ??= buildMap());
  if (route().view !== "map") return;
  if (built.box.parentNode !== main) main.replaceChildren(built.box);
  if (atlas) return;
  atlas = built;
  atlas.start();
  atlas.focus(route().id, true);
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
const names = (ids) => (ids ?? []).map((id) => people.get(id)?.name).filter(Boolean).join(", ");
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

const maybeBox = (p) => h("div", { class: "maybe-box" }, h("b", {}, p.maybe.q),
  [["For", p.maybe.for], ["Against", p.maybe.against]].filter(([, t]) => t).map(([k, t]) => h("p", {}, h("span", {}, k), t)));

// ---- Details panel
const personLinks = (title, ids) => ids?.length ? [h("h3", {}, title), ...ids.map((id) => h("button", { class: "link", onclick: () => go("tree", id) }, people.get(id).name))] : [];
const lifePlaces = (p) => [...new Set([p.born?.place, ...(p.places ?? []), p.died?.place])].filter((x) => places.has(x));

const nearby = (p) => (p.lat == null ? [] : data.places.filter((x) => x !== p && x.lat != null && apart(p, x) < 30).sort((a, b) => apart(p, a) - apart(p, b)));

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
    route().view === "tree" && spotFor(p.id) !== p.id && h("p", { class: "dim" }, `The tree only shows direct ancestors. ${people.get(spotFor(p.id))?.name ?? "Nobody"} is the closest relative in it.`),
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
    nearby(pl).length && h("h3", {}, "Close by"), ...nearby(pl).map((x) => h("button", { class: "link", onclick: () => go("map", x.id) }, x.name)),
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
const VIEWS = { tree: drawTree, map: drawMap, lives: drawLives, wall: drawWall };
const route = () => {
  const [v, id] = location.hash.slice(1).split("/");
  return { view: VIEWS[v] ? v : "tree", id: id && decodeURIComponent(id) };
};
// Picking what is already picked still moves back to it.
const go = (v, id) => {
  const hash = `#${id ? `${v}/${encodeURIComponent(id)}` : v}`;
  if (location.hash === hash) render(); else location.hash = hash;
};
let last;
function render() {
  const { view: v, id } = route();
  for (const b of document.querySelectorAll("[data-view]")) {
    b.classList.toggle("is-on", b.dataset.view === v);
    b.toggleAttribute("aria-current", b.dataset.view === v);
  }
  // The lists and map stay put while the panel changes; the tree redraws to light the line.
  if (v !== last || v === "tree") {
    atlas?.pause();
    peek(null);
    VIEWS[v](id);
    if (v !== "tree") main.scrollTo(0, 0);
  }
  last = v;
  drawPanel(v === "wall" ? null : id);
  if (v === "map") atlas?.focus(id);
  if (v === "tree") focusTree(id);
  if (v === "lives") focusLife(id);
}
function focusLife(id) {
  for (const el of document.querySelectorAll(".life")) el.classList.toggle("on", el.dataset.id === id);
  const el = $(".life.on"), bar = el && $(".span", el);
  if (!el) return;
  const top = el.offsetTop - main.scrollTop, left = bar.offsetLeft - main.scrollLeft;
  main.scrollTo({
    top: top < 60 || top > main.clientHeight - 100 ? el.offsetTop - main.clientHeight / 2 : main.scrollTop,
    left: left < 240 || left > main.clientWidth - 80 ? bar.offsetLeft - main.clientWidth / 2 : main.scrollLeft,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}
$("#views").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) go(b.dataset.view); });

// ---- Search: a list under the box. Picking someone moves to them in the view that is open.
const results = $("#results");
let hits = [], picked = 0;
function find(q) {
  const hit = (...s) => fold(s.flat().filter(Boolean).join(" ")).includes(q);
  // Names that start with the search come first.
  const rank = (s) => (s.startsWith(q) ? 0 : s.includes(` ${q}`) ? 1 : 2);
  const best = (list, name) => list.map((x, i) => [x, i, rank(fold(name(x)))]).sort((a, b) => a[2] - b[2] || a[1] - b[1]).map((x) => x[0]);
  const seeker = (p) => { const v = route().view; return (v === "map" && tracks.has(p.id)) || (v === "lives" && $(`.life[data-id="${CSS.escape(p.id)}"]`)) ? v : "tree"; };
  return [
    ["People", best(data.people.filter((p) => hit(p.name, p.altNames)), (p) => p.name).map((p) => ({ name: p.name, sub: life(p), open: () => go(seeker(p), p.id) }))],
    ["Places", best(data.places.filter((p) => hit(p.name, p.note)), (p) => p.name).map((p) => ({ name: p.name, sub: p.note, file: photosOf(p.id).find((f) => !f.people)?.file, open: () => go("map", p.id) }))],
    ["Records", (data.documents ?? []).filter((d) => hit(d.title, d.archive, d.transcription, d.translationEn, names(d.people))).map((d) => ({ name: d.title, sub: [d.date, names(d.people)].filter(Boolean).join(", "), file: d.file, open: () => openDoc(d.id) }))],
  ].filter(([, list]) => list.length);
}
function drawResults() {
  const q = fold(search.value.trim()), groups = q ? find(q) : [];
  hits = groups.flatMap(([, list]) => list);
  picked = 0;
  results.hidden = !q;
  search.setAttribute("aria-expanded", String(!!q));
  results.replaceChildren(...(hits.length ? groups.flatMap(([title, list]) => [h("h2", {}, title), ...list.map((x) =>
    (x.el = h("button", { id: `hit-${hits.indexOf(x)}`, role: "option", tabindex: -1, onclick: () => choose(x) }, x.file && picture(small(x.file), ""), h("span", {}, h("b", {}, x.name), x.sub && h("small", {}, x.sub)))))])
    : q ? [h("p", {}, "Nothing matches.")] : []));
  results.scrollTop = 0;
  mark(0);
}
function mark(i) {
  if (!hits.length) return search.removeAttribute("aria-activedescendant");
  hits[picked].el.setAttribute("aria-selected", "false");
  picked = (i + hits.length) % hits.length;
  hits[picked].el.setAttribute("aria-selected", "true");
  search.setAttribute("aria-activedescendant", `hit-${picked}`);
  if (i) hits[picked].el.scrollIntoView({ block: "nearest" });
}
const closeResults = () => { results.hidden = true; search.setAttribute("aria-expanded", "false"); };
function choose(x) {
  closeResults();
  search.value = "";
  search.blur();
  x.open();
}
search.addEventListener("input", drawResults);
search.addEventListener("focus", drawResults);
search.addEventListener("keydown", (e) => {
  if (results.hidden) return;
  if (e.key === "ArrowDown") mark(picked + 1);
  else if (e.key === "ArrowUp") mark(picked - 1);
  else if (e.key === "Enter") { if (hits.length) choose(hits[picked]); }
  else if (e.key === "Escape") { search.value = ""; closeResults(); }
  else return;
  e.preventDefault();
  e.stopPropagation();
});
addEventListener("pointerdown", (e) => { if (!e.target.closest("#results, #search")) closeResults(); });

addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !viewer.open && !panel.hidden) go(route().view);
  if (e.key === "/" && document.activeElement !== search) { e.preventDefault(); search.focus(); }
});
addEventListener("keydown", (e) => {
  const { view: v, id } = route(), on = v === "tree" ? graph : v === "map" ? atlas : null;
  if (!on || viewer.open || e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input, textarea")) return;
  if (v === "tree" && e.key.startsWith("Arrow")) { const to = graph.near(spotFor(id), e.key); if (to) go("tree", to); }
  else if (e.key === "+" || e.key === "=") on.zoomBy(1.6);
  else if (e.key === "-") on.zoomBy(1 / 1.6);
  else if (e.key === "0") on.fitAll();
  else return;
  e.preventDefault();
});
// A phone may empty a canvas while the page is in the background; draw it again on the way back.
const redraw = () => { if (!document.hidden) { graph?.repaint(); atlas?.repaint(); } };
document.addEventListener("visibilitychange", redraw);
addEventListener("pageshow", redraw);
addEventListener("focus", redraw);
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
