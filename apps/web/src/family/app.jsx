// One page of three panes that follow one choice: the map, the tree and the side panel. Press a person or a place in
// any of them and the others go there too. The address says what is chosen: #person/<id> or #place/<id>.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, Pic, useMedia, useSaved } from "./bits.jsx";
import { first, fold, buildModel } from "./model.mjs";
import { Fresh, useFresh } from "./fresh.jsx";
import { FamilyMap } from "./map.jsx";
import { Story } from "./story.jsx";
import { Tree } from "./tree.jsx";
import { Viewer } from "./viewer.jsx";

// The rest are addresses from earlier versions of this page. They open the start.
export const isRoute = (hash) => /^(person|place|years|pictures|questions|tree|map|lives|wall|ask)?(\/|$)/.test(hash);
function readRoute(m) {
  let hash = location.hash.slice(1);
  try { hash = decodeURIComponent(hash); } catch { /* a stray % sign */ }
  const id = hash.split("/")[1];
  return m.people.has(id) ? { person: id } : m.places.has(id) ? { place: id } : {};
}

const EVEN = [24, 28]; // percent for the map and for the side panel; the tree has the rest

export function App({ data }) {
  const m = useMemo(() => buildModel(data), [data]);
  const [{ person = null, place = null }, setRoute] = useState(() => readRoute(m)), [tab, setTab] = useState("tree"), [look, setLook] = useState(null);
  const [room, setRoom] = useSaved("family-room", EVEN), [big, setBig] = useSaved("family-text", 0);
  const phone = useMedia("(max-width: 700px)"), story = useRef(null);
  const scale = [1, 1.15, 1.3][big] ?? 1;
  const fresh = useFresh(m, `${person}/${place}/${look?.id}`);
  useEffect(() => { if (look) fresh.saw([`doc:${look.id}`, `photo:${look.id}`]); }, [look, fresh]);
  useEffect(() => { document.documentElement.style.fontSize = `${16 * scale}px`; }, [scale]);

  useEffect(() => {
    const f = () => { setRoute(readRoute(m)); story.current?.scrollTo(0, 0); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, [m]);
  const to = useCallback((hash) => { setLook(null); if (location.hash.slice(1) !== hash) location.hash = hash; }, []);
  const go = useMemo(() => ({
    home: () => to(""),
    person: (id) => to(`person/${encodeURIComponent(id)}`),
    place: (id) => to(`place/${encodeURIComponent(id)}`),
    look: (id, list) => setLook({ id, list }),
  }), [to]);

  // The two dividers. 0 is between the map and the tree, 1 between the tree and the side panel.
  const least = [12, 20], share = (n, v) => setRoom((r) => { const o = [...r]; o[n] = Math.round(Math.max(least[n], Math.min(100 - r[1 - n] - 24, v)) * 10) / 10; return o; });
  const drag = (n) => (e) => {
    const b = e.currentTarget.parentElement.getBoundingClientRect(), el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (v) => { const x = (v.clientX - b.left) / b.width * 100; share(n, n ? 100 - x : x); };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("lostpointercapture", up); };
    el.addEventListener("pointermove", move); el.addEventListener("lostpointercapture", up);
  };
  const slide = (n) => (e) => { const d = { ArrowLeft: -3, ArrowRight: 3 }[e.key]; if (d) { e.preventDefault(); share(n, room[n] + (n ? -d : d)); } };
  const divider = (n, label) => <div className={`divider d${n}`} role="separator" tabIndex={0} title="Drag to share out the room" aria-label={label} aria-orientation="vertical" aria-valuenow={Math.round(room[n])} aria-valuemin={least[n]} aria-valuemax={76} onPointerDown={drag(n)} onKeyDown={slide(n)} onDoubleClick={() => setRoom(EVEN)} />;
  const chosen = m.people.get(person) ?? m.places.get(place);

  return (
    <Fresh.Provider value={fresh}><div className={`app ${phone ? "phone" : ""} tab-${tab}`}>
      <header className="top">
        <h1>Family tree</h1>
        <Find m={m} go={go} />
        <button className="btn" onClick={go.home} aria-label={`Back to ${m.people.get(m.root).name}, the start`}><Icon name="home" size={18} />{first(m.people.get(m.root))}</button>
        <button className="btn sq" onClick={() => setBig((b) => (b + 1) % 3)} title="Text size" aria-label={`Text size ${big + 1} of 3. Press for ${big === 2 ? "normal" : "bigger"} text`}><Icon name="text" size={21} /></button>
      </header>
      <main className="desk" style={{ "--map": `${room[0]}%`, "--story": `${room[1]}%` }}>
        <FamilyMap m={m} person={person} place={place} onPlace={go.place} />
        {divider(0, "Room for the map and the tree")}
        <Tree m={m} person={person} place={place} onPick={go.person} onHome={go.home} scale={scale} />
        {divider(1, "Room for the tree and the story")}
        <aside className="story" ref={story} aria-label="Story"><Story m={m} person={person} place={place} go={go} /></aside>
        {phone && tab !== "story" && chosen && <button className="peek" onClick={() => setTab("story")}>
          <span><b>{chosen.name}</b><small>{person ? m.relations(person)[0] ?? m.life(chosen) : "Pictures and people from here"}</small></span>
          <em>Read<Icon name="next" size={18} /></em>
        </button>}
        {phone && tab !== "story" && !chosen && fresh.total && <button className="peek" onClick={() => setTab("story")}>
          <span><b>New since you were last here</b><small>{fresh.total}</small></span>
          <em>See<Icon name="next" size={18} /></em>
        </button>}
      </main>
      {phone && <nav className="tabs" aria-label="Views">{[["map", "Map"], ["tree", "Tree"], ["story", "Story"]].map(([k, t]) => <button key={k} aria-current={tab === k || undefined} onClick={() => setTab(k)}><Icon name={k === "story" ? "book" : k} size={20} />{t}</button>)}</nav>}
      {look && <Viewer m={m} person={person} item={look.id} list={look.list} onItem={(id) => setLook((l) => ({ ...l, id }))} onClose={() => setLook(null)} onPerson={go.person} onPlace={go.place} />}
    </div></Fresh.Provider>
  );
}

function Find({ m, go }) {
  const [q, setQ] = useState(""), [open, setOpen] = useState(false), [at, setAt] = useState(0), box = useRef(null), input = useRef(null);
  const groups = useMemo(() => {
    const f = fold(q.trim());
    if (!f) return [];
    const hit = (...s) => fold(s.flat().filter(Boolean).join(" ")).includes(f), rank = (s) => (s.startsWith(f) ? 0 : s.includes(` ${f}`) ? 1 : 2);
    const best = (l, name) => l.map((x, i) => [x, i, rank(fold(name(x)))]).sort((a, b) => a[2] - b[2] || a[1] - b[1]).map((x) => x[0]);
    const names = (ids) => (ids ?? []).map((id) => m.people.get(id)?.name).filter(Boolean).join(", ");
    return [
      ["People", best([...m.people.values()].filter((p) => hit(p.name, p.altNames)), (p) => p.name).map((p) => ({ name: p.name, sub: m.life(p), open: () => go.person(p.id) }))],
      ["Places", best([...m.places.values()].filter((p) => hit(p.name, p.note)), (p) => p.name).map((p) => ({ name: p.name, sub: p.note, file: m.ranked(p.id)[0]?.file, open: () => go.place(p.id) }))],
      ["Stories", m.events.filter((e) => e.kind === "story" && hit(e.title, e.text)).map((e) => ({ name: e.title, sub: [e.date, names(e.people)].filter(Boolean).join(", "), open: () => (e.people[0] ? go.person(e.people[0]) : e.place && go.place(e.place)) }))],
      ["Records", [...m.docs.values()].filter((d) => hit(d.title, d.archive, d.transcription, d.translationEn, names(d.people))).map((d) => ({ name: d.title, sub: [d.date, names(d.people)].filter(Boolean).join(", "), file: d.file, open: () => go.look(d.id) }))],
      ["Pictures", [...m.photos.values()].filter((p) => hit(p.title, m.placeName(p.place))).map((p) => ({ name: p.title, sub: [p.year, m.placeName(p.place)].filter(Boolean).join(", "), file: p.file, open: () => go.look(p.id) }))],
    ].filter(([, l]) => l.length).map(([t, l]) => [t, l.slice(0, 30)]);
  }, [q, m, go]);
  const hits = groups.flatMap(([, l]) => l), pick = (x) => { setOpen(false); setQ(""); input.current.blur(); x.open(); };
  useEffect(() => setAt(0), [q]);
  useEffect(() => { box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [at]);
  useEffect(() => {
    const out = (e) => { if (!box.current.contains(e.target)) setOpen(false); };
    const slash = (e) => { if (e.key === "/" && !e.target.matches("input") && !document.querySelector("dialog[open]")) { e.preventDefault(); input.current.focus(); } };
    addEventListener("pointerdown", out); addEventListener("keydown", slash);
    return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", slash); };
  }, []);
  const key = (e) => {
    if (e.key === "ArrowDown") setAt((n) => (hits.length ? (n + 1) % hits.length : 0));
    else if (e.key === "ArrowUp") setAt((n) => (hits.length ? (n - 1 + hits.length) % hits.length : 0));
    else if (e.key === "Enter") { if (hits[at]) pick(hits[at]); }
    else if (e.key === "Escape") { setQ(""); setOpen(false); } else return;
    e.preventDefault();
  };
  let i = -1;
  return (
    <div className="find" ref={box}>
      <Icon name="search" size={17} />
      <input ref={input} type="search" value={q} placeholder="Find a person or place" aria-label="Find a person, place, record or picture" autoComplete="off" role="combobox" aria-expanded={open && !!q} aria-controls="results" aria-activedescendant={hits.length ? `hit-${at}` : undefined} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={key} />
      {open && q.trim() && <div className="results" id="results" role="listbox">
        {groups.map(([t, l]) => <div key={t} role="group" aria-label={t}><h2>{t}</h2>{l.map((x) => { const n = ++i; return <button key={n} id={`hit-${n}`} role="option" tabIndex={-1} aria-selected={n === at} onClick={() => pick(x)}>{x.file ? <Pic file={x.file} /> : null}<span><b>{x.name}</b>{x.sub && <small>{x.sub}</small>}</span></button>; })}</div>)}
        {!hits.length && <p>Nothing matches. Try fewer letters.</p>}
      </div>}
    </div>
  );
}
