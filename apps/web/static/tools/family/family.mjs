// Family tree. This repo is public, so the family data is only here encrypted.
// { root, people[], places[], documents[], events[], questions[] }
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
  const linked = /^(tree|map|timeline|records|open)?(\/|$)/.test(hash) ? null : hash;
  if (linked) history.replaceState(null, "", location.pathname + location.search);
  for (const password of [linked, remember.get()]) {
    if (!password || data) continue;
    data = await open(password).catch(() => null);
    if (data) remember.set(password);
  }
  data ??= await askPassword();
}
const byId = (list) => new Map((list ?? []).map((x) => [x.id, x]));
const people = byId(data.people), places = byId(data.places), docs = byId(data.documents);

const CONFIDENCE = {
  documented: "Proven by records",
  probable: "Probable: records fit, link not proven",
  family: "Told by the family",
};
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

// ---- Tree: ancestors run left to right, one column per generation.
const COL = 260, ROW = 76, PAD = 24, TOP = 56;
const GENS = ["You", "Parents", "Grandparents", "Great-grandparents"];
let scrollPos = null;

function layoutTree() {
  const at = new Map(), links = [];
  let next = 0;
  const place = (id, gen) => {
    const parents = (people.get(id)?.parents ?? []).filter((x) => people.has(x) && !at.has(x));
    const ys = parents.map((x) => place(x, gen + 1));
    const y = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : next++;
    at.set(id, { gen, y });
    parents.forEach((x) => links.push([id, x]));
    return y;
  };
  const rootY = place(data.root, 0);
  const root = people.get(data.root);
  data.people
    .filter((p) => p.id !== data.root && p.parents?.length && p.parents.every((x) => root.parents.includes(x)))
    .forEach((p, i) => {
      at.set(p.id, { gen: 0, y: rootY + 1 + i });
      p.parents.forEach((x) => links.push([p.id, x]));
    });
  return { at, links };
}

function drawTree(selected) {
  const { at, links } = layoutTree();
  const gens = Math.max(...[...at.values()].map((a) => a.gen)) + 1;
  const rows = Math.max(...[...at.values()].map((a) => a.y)) + 1;
  const w = PAD * 2 + gens * COL - 60, ht = TOP + rows * ROW + 64;
  const line = new Set();
  const up = (id) => { line.add(id); people.get(id)?.parents?.forEach(up); };
  if (selected && people.has(selected)) up(selected);

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", w);
  svg.setAttribute("height", ht);
  for (const [child, parent] of links) {
    const a = at.get(child), b = at.get(parent);
    const x1 = PAD + a.gen * COL + 200, y1 = TOP + a.y * ROW + 28;
    const x2 = PAD + b.gen * COL, y2 = TOP + b.y * ROW + 28, mid = (x1 + x2) / 2;
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", `M${x1} ${y1 + .5}H${mid + .5}V${y2 + .5}H${x2}`);
    if (line.has(child) && line.has(parent)) path.classList.add("on");
    svg.append(path);
  }
  const tree = h("div", { class: "tree", style: `width:${w}px;height:${ht}px;min-width:100%;min-height:100%` }, svg);
  for (let g = 0; g < gens; g++) {
    const label = GENS[g] ?? `${"Great-".repeat(g - 2)}grandparents`.replace("Great-Great", "Great-great").replace(/-Great/g, "-great");
    tree.append(h("div", { class: "col", style: `left:${PAD + g * COL}px` }, label));
  }
  for (const [id, a] of at) {
    const p = people.get(id);
    tree.append(h("button", {
      class: `node ${p.confidence ?? "family"}${id === selected ? " on" : ""}`,
      style: `left:${PAD + a.gen * COL}px;top:${TOP + a.y * ROW}px`,
      title: p.name,
      onclick: () => go("tree", id),
    }, h("b", {}, p.name), h("span", {}, life(p))));
  }
  main.replaceChildren(tree, h("div", { class: "key" },
    Object.entries(CONFIDENCE).map(([k, v]) => h("span", {}, h("i", { class: k }), v))));
  if (scrollPos) main.scrollTo(...scrollPos);
  // Bring the chosen person (or, on the first visit, you) into the part the panel leaves free.
  const a = at.get(selected) ?? (scrollPos ? null : at.get(data.root));
  if (a) {
    const phone = innerWidth <= 900;
    const vw = main.clientWidth - (selected && !phone && panel.hidden ? 360 : 0);
    const vh = main.clientHeight * (selected && phone ? .35 : 1);
    const x = PAD + a.gen * COL, y = TOP + a.y * ROW;
    const off = x < main.scrollLeft || x + 200 > main.scrollLeft + vw || y < main.scrollTop || y + 56 > main.scrollTop + vh - 48;
    if (off) main.scrollTo(x + 100 - vw / 2, y + 28 - vh / 2);
  }
  dragToScroll(tree);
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
let world, view, mapStop, mapFocus;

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
  const count = (p) => new Set([...linked(p.id).people, ...linked(p.id).docs.map((d) => d.id)]).size;
  const home = shown.filter((p) => p.lon > -30);
  const pins = h("div");
  const buttons = h("div", { class: "zoom" },
    h("button", { class: "ld-chip", onclick: () => fit(home) }, "Europe"),
    h("button", { class: "ld-chip", onclick: () => fit(shown) }, "All"),
    h("button", { class: "ld-chip", "aria-label": "Zoom out", onclick: () => zoom(1 / 1.6) }, "−"),
    h("button", { class: "ld-chip", "aria-label": "Zoom in", onclick: () => zoom(1.6) }, "+"));
  box.append(pins, buttons, h("div", { class: "credit" }, "Natural Earth. Today's borders."));
  main.replaceChildren(box);

  let W = 0, H = 0;
  function fit(list) {
    const xs = list.map((p) => mx(p.lon)), ys = list.map((p) => my(p.lat));
    if (!xs.length) { view = { x: .5, y: .35, k: W }; return draw(); }
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min((W - 160) / Math.max(x1 - x0, .01), (H - 160) / Math.max(y1 - y0, .01));
    view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k };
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

    // Pins closer than 34px share one marker; it splits as you zoom in.
    const groups = [];
    for (const p of [...shown].sort((a, b) => count(b) - count(a))) {
      const x = (mx(p.lon) - view.x) * view.k + W / 2, y = (my(p.lat) - view.y) * view.k + H / 2;
      const near = groups.find((g) => Math.hypot(g.x - x, g.y - y) < 34);
      if (near) near.places.push(p); else groups.push({ x, y, places: [p] });
    }
    pins.replaceChildren(...groups.map((g) => {
      const n = g.places.reduce((s, p) => s + count(p), 0);
      const more = g.places.length > 1 ? ` +${g.places.length - 1}` : "";
      return h("button", {
        class: "pin", style: `transform:translate(${g.x}px,${g.y}px)`,
        onclick: () => (more && view.k < 200000 ? zoom(3, g.x, g.y) : go("map", g.places[0].id)),
      }, h("i", {}, String(n || "·")), h("span", {}, g.places[0].name + more));
    }));
  }
  const ro = new ResizeObserver(() => {
    W = box.clientWidth; H = box.clientHeight;
    if (!W) return;
    canvas.width = W * devicePixelRatio;
    canvas.height = H * devicePixelRatio;
    if (view) draw(); else { fit(home); mapFocus(route().id); }
  });
  ro.observe(box);
  mapStop = () => ro.disconnect();
  mapFocus = (id) => {
    const p = places.get(id);
    if (p?.lat == null || !view) return;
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

function drawTimeline() {
  const out = [];
  let century;
  for (const e of events) {
    const c = Math.floor(yearOf(e.date) / 100) * 100;
    if (c !== century) out.push(h("h2", {}, `${(century = c)}s`));
    const click = e.doc ? () => openDoc(e.doc) : e.people?.[0] ? () => go("timeline", e.people[0]) : null;
    out.push(row(e.date, e.title, [e.place && placeName(e.place), e.note].filter(Boolean).join(". "), click));
  }
  page(out.length ? out : h("p", {}, "No dated events yet."));
}
function drawRecords() {
  const list = data.documents ?? [];
  page(h("h2", {}, `${list.length} records`),
    list.map((d) => row(d.date ?? "Undated", d.title, [names(d.people), d.archive].filter(Boolean).join(". "), () => openDoc(d.id))));
}
function drawOpen() {
  page((data.questions ?? []).flatMap((g) => [h("h2", {}, g.title),
    ...g.items.map((q) => h("div", { class: "row" }, h("span", {}, q.about ?? ""), h("span", {}, h("b", {}, q.text),
      q.why && h("span", { class: "sub" }, q.why), q.url && h("a", { href: q.url, target: "_blank", rel: "noreferrer" }, "Open the record"))))]));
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
const docLinks = (list) => list.length ? [h("h3", {}, "Records"), ...list.map((d) => h("button", { class: "link", onclick: () => openDoc(d.id) }, `${d.date ? d.date + "  " : ""}${d.title}`))] : [];

function drawPanel(id) {
  const p = people.get(id), pl = places.get(id);
  panel.hidden = !(p || pl);
  main.classList.toggle("with-panel", !panel.hidden);
  if (panel.hidden) return;
  const close = h("button", { class: "ld-chip close", "aria-label": "Close details", onclick: () => go(route().view) }, "×");
  const known = (ids) => (ids ?? []).filter((x) => people.has(x));
  const fact = (label, f) => f && (f.date || f.place) && [h("h3", {}, label), h("p", {}, [f.date, f.place && placeName(f.place)].filter(Boolean).join(", "))];
  panel.replaceChildren(close, ...(p ? [
    h("h2", {}, p.name), h("p", { class: "dim" }, life(p)),
    p.altNames?.length && h("p", { class: "dim" }, `Also known as ${p.altNames.join(", ")}`),
    p.bio && h("p", {}, p.bio),
    ...(p.living ? [] : [fact("Born", p.born), fact("Died", p.died)]).filter(Boolean).flat(),
    h("h3", {}, "How we know"), h("p", {}, CONFIDENCE[p.confidence ?? "family"]), p.reasoning && h("p", {}, p.reasoning),
    ...personLinks("Parents", known(p.parents)), ...personLinks("Married", known(p.spouses)),
    ...personLinks("Children", childrenOf(p.id).map((c) => c.id)),
    ...docLinks((data.documents ?? []).filter((d) => d.people?.includes(p.id))),
  ] : [
    h("h2", {}, pl.name), pl.note && h("p", {}, pl.note),
    ...personLinks("People", linked(id).people), ...docLinks(linked(id).docs),
  ]).filter(Boolean));
  panel.scrollTop = 0;
}

const scans = new Map();
function scanUrl(file) {
  if (LOCAL) return Promise.resolve(`data/${file}`);
  if (!scans.has(file)) {
    const url = unlock(file.replace("scans/", "").replace(".webp", ".enc")).then((b) => URL.createObjectURL(new Blob([b], { type: "image/webp" })));
    url.catch(() => scans.delete(file));
    scans.set(file, url);
  }
  return scans.get(file);
}

function openDoc(id) {
  const d = docs.get(id);
  const block = (t, s) => s ? [h("h3", {}, t), h("p", {}, s)] : [];
  const pic = d.file && h("div", { class: "pic" }, h("img", { alt: d.title }));
  if (pic) scanUrl(d.file).then((src) => { $("img", pic).src = src; }, () => pic.replaceChildren(h("p", { class: "dim" }, "The scan couldn't load.")));
  pic?.addEventListener("click", () => pic.classList.toggle("big"));
  viewer.replaceChildren(
    h("button", { class: "ld-chip close", "aria-label": "Close record", onclick: () => viewer.close() }, "×"),
    h("div", { class: `in${pic ? "" : " text"}` }, pic, h("div", { class: "txt" },
      h("h2", {}, d.title), h("p", { class: "dim" }, [d.date, d.place && placeName(d.place)].filter(Boolean).join(", ")),
      block("In English", d.translationEn), block("As written", d.transcription), block("People", names(d.people)),
      block("Source", [d.archive, d.reference, d.licence].filter(Boolean).join("\n")),
      d.url && h("p", {}, h("a", { href: d.url, target: "_blank", rel: "noreferrer" }, "Open the original")))));
  viewer.showModal();
}
viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });

// ---- Routing: #view/id
const VIEWS = { tree: drawTree, map: drawMap, timeline: drawTimeline, records: drawRecords, open: drawOpen };
const route = () => {
  const [v, id] = location.hash.slice(1).split("/");
  return { view: VIEWS[v] ? v : "tree", id: id && decodeURIComponent(id) };
};
const go = (v, id) => { location.hash = id ? `${v}/${encodeURIComponent(id)}` : v; };
let last;
function render() {
  const { view: v, id } = route();
  if (last === "tree" && main.querySelector(".tree")) scrollPos = [main.scrollLeft, main.scrollTop];
  for (const b of document.querySelectorAll("[data-view]")) {
    b.classList.toggle("is-on", b.dataset.view === v);
    b.toggleAttribute("aria-current", b.dataset.view === v);
  }
  // The lists and map stay put while the panel changes; the tree redraws to light the line.
  if (v !== last || v === "tree") {
    mapStop?.();
    mapStop = null;
    VIEWS[v](id);
    if (v !== "tree") main.scrollTo(0, 0);
  }
  last = v;
  drawPanel(id);
  if (v === "map") mapFocus?.(id);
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
