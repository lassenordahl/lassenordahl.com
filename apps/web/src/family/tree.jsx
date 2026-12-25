// The tree: one chart with everyone on it, always. You find your way as on the map beside it: drag to move, wheel or
// pinch to zoom, press someone to choose them. The timeline has a small one of its own (`mini`), with a `group` of people lit. The words are the page's own; paint.mjs draws the blocks and brackets.
import { Key } from "./status.jsx";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { calm, Icon, useSize } from "./bits.jsx";
import { New, useNewInTree } from "./fresh.jsx";
import { shorter, t } from "./lang.mjs";
import { directLine, first } from "./model.mjs";
import { layout, partsOf, remarkOf } from "./layout.mjs";
import { NEAR, paint, palette } from "./paint.mjs";

const HEAD = 30, MAX = 2, READ = .9, FAR = .76; // choosing someone zooms in at least to READ

// How wide a word is in a name on the chart, at the normal text size. Measured again when the typeface has come.
function useMeasure() {
  const [ready, setReady] = useState(false);
  useEffect(() => { document.fonts.load('650 14px "Schibsted Grotesk Variable"').then(() => setReady(true), () => {}); }, []);
  return useMemo(() => {
    const c = document.createElement("canvas").getContext("2d"), known = new Map();
    c.font = `650 14px ${getComputedStyle(document.documentElement).getPropertyValue("--text")}`;
    return Object.assign((word) => { if (!known.has(word)) known.set(word, c.measureText(word).width + .5); return known.get(word); }, { ready });
  }, [ready]);
}

// The same chart is wanted again by the small tree, so it is only worked out once.
const charts = new WeakMap();
function chartOf(m, direct, scale, measure) {
  if (!charts.has(m)) charts.set(m, new Map());
  const own = charts.get(m), key = `${direct} ${scale} ${measure.ready}`;
  if (!own.has(key)) own.set(key, layout(direct ? directLine(m) : m, { fs: scale, measure }));
  return own.get(key);
}

export function Tree({ m, person, place, group, wanted, setWanted, onPick, onHome, scale, mini, again }) {
  const pane = useRef(null), sheet = useRef(null), root = useRef(null), canvas = useRef(null), [W, H] = useSize(pane), measure = useMeasure();
  // Only the direct line, or everyone. Choosing a relative, or a place where one was, shows everyone, so they can be seen.
  const direct = wanted && (!person || m.gen.has(person)) && (!place || !m.folk.get(place).some((id) => !m.gen.has(id)));
  const show = (only) => { setWanted(only); if (only && (person || place) && !direct) onHome(); };
  const at = useMemo(() => chartOf(m, direct, scale, measure), [m, direct, scale, measure]);

  // The camera: how big, and where the chart's corner is in the pane. Moved without React, so it stays smooth.
  const cam = useRef(null), flight = useRef(0);
  const least = Math.min(1, W / at.W, H / at.H) || 1;
  const set = (k, x, y) => {
    k = Math.max(least, Math.min(MAX, k));
    // In the middle when all of it shows; closer up there is room to bring its edges in, but never to lose it.
    const slack = Math.max(0, Math.min(.5, (k / least - 1) * .8)), keep = (v, room, size) => { const c = (room - size) / 2; return Math.max(Math.min(c, room - size) - room * slack, Math.min(Math.max(c, 0) + room * slack, v)); };
    x = keep(x, W, at.W * k); y = keep(y, H, at.H * k);
    cam.current = { k, x, y };
    sheet.current.style.transform = `translate(${x}px,${y}px) scale(${k})`;
    const r = root.current;
    r.style.setProperty("--k", k); r.style.setProperty("--x", `${x}px`);
    r.classList.toggle("is-far", k < NEAR); r.classList.toggle("is-tiny", k < .5);
    draw.current();
  };
  // At most one drawing for each frame of the screen, however many moves come in.
  const draw = useRef(() => {}), frame = useRef(0), scene = useRef({});
  draw.current = () => { frame.current ||= requestAnimationFrame(() => {
    frame.current = 0;
    const el = canvas.current, s = scene.current, dpr = devicePixelRatio || 1;
    if (!el || !cam.current || !s.W) return;
    if (el.width !== Math.round(s.W * dpr) || el.height !== Math.round(s.H * dpr)) { el.width = Math.round(s.W * dpr); el.height = Math.round(s.H * dpr); }
    paint(el.getContext("2d"), { ...s, cam: cam.current, dpr });
  }); };
  const stop = () => cancelAnimationFrame(flight.current);
  const zoomBy = (f, px = W / 2, py = H / 2) => { const c = cam.current, k = Math.max(least, Math.min(MAX, c.k * f)), g = k / c.k; set(k, px - (px - c.x) * g, py - (py - c.y) * g); };
  const fly = (k, cx, cy, ms = 550) => {
    stop();
    k = Math.max(least, Math.min(MAX, k));
    const from = cam.current, a = from && [(W / 2 - from.x) / from.k, (H / 2 - from.y) / from.k], t0 = performance.now();
    if (!from || !ms || calm()) return set(k, W / 2 - cx * k, H / 2 - cy * k);
    const step = (now) => { const t = Math.min(1, (now - t0) / ms), e = 1 - (1 - t) ** 3, z = from.k * (k / from.k) ** e; set(z, W / 2 - (a[0] + (cx - a[0]) * e) * z, H / 2 - (a[1] + (cy - a[1]) * e) * z); if (t < 1) flight.current = requestAnimationFrame(step); };
    flight.current = requestAnimationFrame(step);
  };

  // The chosen one and their nearest.
  const kin = useMemo(() => new Set(person ? [person, ...m.parentsOf(person), ...m.spousesOf(person), ...m.childrenOf(person), ...m.siblingsOf(person)] : []), [m, person]);
  const many = group?.join();
  const path = useMemo(() => new Set(person ? m.pathHome(person) : []), [m, person]);
  const lit = useMemo(() => (person ? new Set([...kin, ...path]) : place ? new Set(m.folk.get(place)) : group ? new Set(group) : null), [m, person, place, many, kin, path]);
  const look = (id) => (id === person ? "chosen" : kin.has(id) ? "kin" : path.has(id) ? "path" : lit?.has(id) ? "lit" : "");
  const folk = useMemo(() => new Map([...m.people.values()].map((p) => [p.id, {
    first: first(p), year: p.living ? "" : p.born?.date?.match(/\d{4}/)?.[0], side: m.sideOf(p.id), maybe: m.maybesOf(p.id).length > 0, step: !!p.maybe, root: p.id === m.root, head: m.sides.find((s) => s.id === p.id)?.name,
  }])), [m]);
  // The lines that matter now: the way home, and those between the chosen one and their parents, brothers, sisters and children.
  const ways = useMemo(() => {
    const out = new Map();
    if (person) for (const id of [person, ...m.siblingsOf(person), ...m.childrenOf(person)]) out.set(id, 1);
    for (const id of path) if (m.parentsOf(id).some((x) => path.has(x))) out.set(id, 2);
    return out;
  }, [m, person, path]);
  const fresh = useNewInTree(), colours = useMemo(palette, []);
  useLayoutEffect(() => { scene.current = { at, W, H, scale, c: colours, folk, look, lit, ways, fresh }; draw.current(); });
  useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);

  // The parts of the chart where the people of a place are, when they stand too far apart to be read together.
  const views = useMemo(() => (place && !person && W && H ? partsOf(m.folk.get(place).map((id) => at.nodes.get(id)).filter(Boolean), (W - 30) / FAR, (H - HEAD - 40) / FAR) : []), [m, at, place, person, W, H]);
  const asked = `${place} ${again}`, [{ of, turn }, setTurn] = useState({ of: asked, turn: 0 });
  if (of !== asked) setTurn({ of: asked, turn: 0 });

  // A choice made anywhere on the page brings those people into view, no closer or further than it has to.
  const had = useRef(null);
  useLayoutEffect(() => {
    if (!W || !H) return;
    const l = [...(person ? kin : group ? group.slice(0, 1) : place ? m.folk.get(place) : [...at.nodes.keys()].filter((id) => { const c = at.nodes.get(id).col - at.nodes.get(m.root).col; return c >= 0 && c < 4 && (m.gen.has(id) || m.siblingsOf(id).some((x) => m.gen.has(x))); }))].map((id) => at.nodes.get(id)).filter(Boolean);
    const same = had.current?.at === at && had.current.person === person && had.current.place === place && had.current.many === many && had.current.again === again && had.current.turn === turn, now = cam.current;
    if (same) { set(now.k, now.x + (W - had.current.W) / 2, now.y + (H - had.current.H) / 2); had.current.W = W; had.current.H = H; return; }
    const ms = had.current?.at === at ? 550 : 0, me = at.nodes.get(person ?? group?.[0] ?? m.root);
    had.current = { at, person, place, many, again, turn, W, H };
    if (!l.length) return;
    const x0 = Math.min(...l.map((n) => n.x)), x1 = Math.max(...l.map((n) => n.x + n.w)), y0 = Math.min(...l.map((n) => n.y)), y1 = Math.max(...l.map((n) => n.y + n.h));
    const fit = Math.min(W / (x1 - x0 + 30), (H - HEAD) / (y1 - y0 + 40));
    if (place && !person && !group) {
      // Everyone from a place, if they can all be read at once. Otherwise the part of the chart with the most of them.
      const seen = views[turn % views.length] ?? l, a = Math.min(...seen.map((n) => n.x)), b = Math.max(...seen.map((n) => n.x + n.w)), c = Math.min(...seen.map((n) => n.y)), d = Math.max(...seen.map((n) => n.y + n.h));
      const z = Math.max(FAR, Math.min(1, W / (b - a + 30), (H - HEAD) / (d - c + 40)));
      return fly(z, (a + b) / 2, (c + d) / 2 - HEAD / 2 / z, ms);
    }
    const k = !person ? Math.max(.78, Math.min(1, W / (x1 - x0 + 30))) : Math.max(READ, Math.min(now && ms ? Math.max(READ, now.k) : 1, fit));
    // When they do not all fit, the chosen one is what matters.
    const mid = (a, b, room, p, size) => ((b - a) * k <= room ? (a + b) / 2 : Math.max(p + size - room / k / 2 + 20, Math.min(p + room / k / 2 - 20, Math.max(a + room / k / 2 - 15, Math.min(b - room / k / 2 + 15, p + size / 2)))));
    fly(k, mid(x0, x1, W, me.x, me.w), mid(y0, y1, H - HEAD, me.y, me.h) - HEAD / 2 / k, ms);
  }, [at, person, place, many, again, turn, views, W, H]);

  // Wheel, one finger or the mouse, and two fingers.
  const live = useRef(); live.current = { zoomBy, set, stop };
  const dragged = useRef(false);
  useEffect(() => {
    const el = pane.current, fingers = new Map();
    const inside = (x, y) => { const r = el.getBoundingClientRect(); return [x - r.left, y - r.top]; };
    const wheel = (e) => { e.preventDefault(); live.current.stop(); live.current.zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 20 : 1))) / (e.ctrlKey ? 80 : 260)), ...inside(e.clientX, e.clientY)); };
    let start = null;
    const down = (e) => { if (e.button) return; live.current.stop(); if (!fingers.size) { dragged.current = false; start = [e.clientX, e.clientY]; } fingers.set(e.pointerId, [e.clientX, e.clientY]); };
    const move = (e) => {
      const was = fingers.get(e.pointerId), now = [e.clientX, e.clientY];
      if (!was) return;
      // A press that wanders a little is still a press.
      if (!dragged.current && fingers.size === 1 && Math.hypot(now[0] - start[0], now[1] - start[1]) < 7) return;
      if (!dragged.current) { dragged.current = true; el.classList.add("moving"); }
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1], c = cam.current;
      fingers.set(e.pointerId, now);
      if (other) live.current.zoomBy(Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), ...inside((now[0] + other[0]) / 2, (now[1] + other[1]) / 2));
      const share = other ? .5 : 1;
      const d = cam.current ?? c; live.current.set(d.k, d.x + (now[0] - was[0]) * share, d.y + (now[1] - was[1]) * share);
    };
    const up = (e) => { fingers.delete(e.pointerId); if (!fingers.size) el.classList.remove("moving"); };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("pointerdown", down); addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    return () => { el.removeEventListener("wheel", wheel); el.removeEventListener("pointerdown", down); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
  }, []);

  // One press listener for everyone, so that the chart itself is only drawn again when a choice changes it.
  const press = (e) => { const id = e.target.closest(".who")?.dataset.id; if (id && !dragged.current) onPick(id); };
  // Someone reached with the keyboard comes into view.
  const focus = (e) => { pane.current.scrollTo(0, 0); const n = e.target.matches(":focus-visible") && at.nodes.get(e.target.dataset.id), c = cam.current; if (n && (n.x * c.k + c.x < 0 || (n.x + n.w) * c.k + c.x > W || n.y * c.k + c.y < HEAD || (n.y + n.h) * c.k + c.y > H)) fly(c.k, n.x + n.w / 2, n.y + n.h / 2, 250); };

  return (
    <section className="tree" aria-label={t("Family tree")} ref={root}>
      <div className="stage" ref={pane} onClick={press} onFocus={focus}>
        <canvas className="ground" ref={canvas} aria-hidden="true" />
        <div className="sheet-of" ref={sheet} style={{ width: at.W, height: at.H }}>
          {[...at.nodes].map(([id, n]) => <Person key={id} m={m} p={m.people.get(id)} n={n} look={look(id) || (lit ? "pale" : "")} />)}
        </div>
        <div className="gens" aria-hidden="true" style={{ "--w": `${at.w}px` }}>{at.cols.map((c, i) => <span key={i} style={{ "--at": `${c.x}px` }}>{c.name}</span>)}</div>
      </div>
      {!mini && <WhoShown direct={direct} onShow={show} />}
      {!mini && <Key fresh={fresh} />}
      {!mini && place && !person && views.length > 0 && <p className="from-place"><b>{m.placeName(place)}</b> <span>{m.folk.get(place).length === 1 ? t("{n} person", { n: 1 }) : t("{n} people", { n: m.folk.get(place).length })}</span>
        {views.length > 1 && <button className="btn" onClick={() => setTurn({ of, turn: (turn + 1) % views.length })}>{t("Show the next ones ({i} of {n})", { i: (turn % views.length) + 1, n: views.length })}</button>}</p>}
      {!mini && place && !m.folk.get(place).length && <p className="from-place">{t("Nobody in the tree is tied to this place yet.")}</p>}
      <div className="zoom">
        <button className="btn sq" aria-label={t("Zoom in on the tree")} onClick={() => { stop(); zoomBy(1.4); }}><Icon name="plus" size={18} /></button>
        <button className="btn sq" aria-label={t("Zoom out of the tree")} onClick={() => { stop(); zoomBy(1 / 1.4); }}><Icon name="minus" size={18} /></button>
      </div>
    </section>
  );
}

export const WhoShown = ({ direct, onShow }) => (
  <div className="who-shown" role="group" aria-label={t("Who is shown")}>
    {[[true, t("Direct line")], [false, t("Everyone")]].map(([v, word]) => <button key={word} className="btn" aria-pressed={direct === v} onClick={() => onShow(v)}>{word}</button>)}
  </div>
);

const Person = memo(function Person({ m, p, n, look }) {
  const remark = remarkOf(m, p.id), wed = m.spousesOf(p.id).map((x) => (m.wedding(p.id, x) ? t("married to {name} in {year}", { name: m.people.get(x).name, year: m.wedding(p.id, x) }) : t("married to {name}", { name: m.people.get(x).name })));
  const words = [p.name, m.relation(p.id), m.life(p), remark, ...wed].filter(Boolean).join(", ");
  return (
    <button className={`who ${look}`} data-id={p.id} style={{ left: n.x, top: n.y, width: n.w, height: n.h }} aria-label={words} aria-current={look === "chosen" || undefined} title={words}>
      <b lang="no">{p.name}</b>
      <small><span>{shorter(m.life(p))}</span><New of={`person:${p.id}`} glance /></small>
      {remark && <small className="remark">{remark}</small>}
    </button>
  );
});
