// One page of three panes that follow one choice: the map, the tree and the side panel. Press a person or a place in
// any of them and the others go there too. The address says what is chosen: #person/<id> or #place/<id>. The timeline
// (#timeline) is the other way to see it all, in place of the three panes.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, Pic, useMedia, useSaved } from "./bits.jsx";
import { first, fold, buildModel } from "./model.mjs";
import { Fresh, useFresh } from "./fresh.jsx";
import { date, lang, t, tr } from "./lang.mjs";
import { FamilyMap } from "./map.jsx";
import { Story } from "./story.jsx";
import { Timeline } from "./timeline.jsx";
import { Tree } from "./tree.jsx";
import { Viewer } from "./viewer.jsx";

function readRoute(m) {
  let hash = location.hash.slice(1);
  try { hash = decodeURIComponent(hash); } catch { /* a stray % sign */ }
  const [what, id, sub] = hash.split("/");
  if (what === "timeline") return { timeline: true, open: id || null, sub: sub || null };
  return m.people.has(id) ? { person: id } : m.places.has(id) ? { place: id } : {};
}

const EVEN = [24, 28]; // percent for the map and for the side panel; the tree has the rest

export function App({ data, language, onLanguage }) {
  // Built again for another language: everything that is shown hangs on it.
  const m = useMemo(() => buildModel(data), [data, language]);
  const [{ person = null, place = null, timeline = false, open = null, sub = null }, setRoute] = useState(() => readRoute(m)), [tab, setTab] = useState("tree"), [look, setLook] = useState(null);
  const [room, setRoom] = useSaved("family-room", EVEN), [big, setBig] = useSaved("family-text", 0), [wanted, setWanted] = useSaved("family-direct", false), [again, setAgain] = useState(0);
  const phone = useMedia("(max-width: 700px)"), story = useRef(null);
  const scale = [1, 1.15, 1.3][big] ?? 1;
  const fresh = useFresh(m, `${person}/${place}/${look?.id}/${open}/${sub}`);
  useEffect(() => { if (look) fresh.saw([`doc:${look.id}`, `photo:${look.id}`]); }, [look, fresh]);
  useEffect(() => { document.documentElement.style.fontSize = `${16 * scale}px`; }, [scale]);

  useEffect(() => {
    // Behind the timeline the tree and the map stay as they were.
    const f = () => { const next = readRoute(m); setRoute((r) => (next.timeline ? { person: r.person, place: r.place, ...next } : next)); story.current?.scrollTo(0, 0); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, [m]);
  const to = useCallback((hash) => { setLook(null); if (location.hash.slice(1) !== hash) location.hash = hash; else setAgain((n) => n + 1); }, []);
  const go = useMemo(() => ({
    home: () => to(""),
    person: (id) => to(`person/${encodeURIComponent(id)}`),
    place: (id) => to(`place/${encodeURIComponent(id)}`),
    timeline: (open, sub) => to(["timeline", open, sub].filter(Boolean).join("/")),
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
  const divider = (n, label) => <div className={`divider d${n}`} role="separator" tabIndex={0} title={t("Drag to share out the room")} aria-label={label} aria-orientation="vertical" aria-valuenow={Math.round(room[n])} aria-valuemin={least[n]} aria-valuemax={76} onPointerDown={drag(n)} onKeyDown={slide(n)} onDoubleClick={() => setRoom(EVEN)} />;
  const chosen = m.people.get(person)?.name ?? (place && m.placeName(place)), start = first(m.people.get(m.root));
  const back = () => (person ? go.person(person) : place ? go.place(place) : go.home());
  // Someone chosen from the timeline is shown in the tree, whichever pane a phone had open.
  const fromLine = useMemo(() => ({ ...go, person: (id) => { setTab("tree"); go.person(id); } }), [go]);
  const inPanel = (what) => (id) => go.timeline(open ?? `${what}:${id}`, open && `${what}:${id}`);

  return (
    <Fresh.Provider value={fresh}><div className={`app ${phone ? "phone" : ""} ${timeline ? "on-timeline" : `tab-${tab}`}`}>
      <header className="top">
        <h1>{t("Nordahl family tree")}</h1>
        {!phone && <div className="views" role="group" aria-label={t("Views")}>
          <button className="btn" aria-pressed={!timeline} onClick={() => timeline && back()}><Icon name="tree" size={18} />{t("Tree")}</button>
          <button className="btn" aria-pressed={timeline} onClick={() => timeline || go.timeline()}><Icon name="pictures" size={18} />{t("Timeline")}</button>
        </div>}
        <Find m={m} go={go} />
        <button className="btn" onClick={go.home} aria-label={t("Back to {name}, the start", { name: m.people.get(m.root).name })}><Icon name="home" size={18} />{!phone && start}</button>
        <button className="btn sq" onClick={() => setBig((b) => (b + 1) % 3)} title={t("Text size")} aria-label={big === 2 ? t("Text size {n} of 3. Press for normal text", { n: 3 }) : t("Text size {n} of 3. Press for bigger text", { n: big + 1 })}><Icon name="text" size={21} /></button>
        <Language onChange={onLanguage} />
      </header>
      <main className="desk" inert={timeline} style={{ "--map": `${room[0]}%`, "--story": `${room[1]}%` }}>
        <FamilyMap m={m} person={person} place={place} again={again} onPlace={go.place} />
        {divider(0, t("Room for the map and the tree"))}
        <Tree m={m} person={person} place={place} onPick={go.person} onHome={go.home} scale={scale} wanted={wanted} setWanted={setWanted} again={again} />
        {divider(1, t("Room for the tree and the story"))}
        <aside className="story" ref={story} aria-label={t("Story")}><Story m={m} person={person} place={place} go={go} /></aside>
        {phone && tab !== "story" && chosen && <button className="peek" onClick={() => setTab("story")}>
          <span><b>{chosen}</b><small>{person ? m.relation(person) ?? m.life(m.people.get(person)) : t("Pictures and people from here")}</small></span>
          <em>{t("Read")}<Icon name="next" size={18} /></em>
        </button>}
        {phone && tab !== "story" && !chosen && fresh.total && <button className="peek" onClick={() => setTab("story")}>
          <span><b>{t("New since you were last here")}</b><small>{fresh.total}</small></span>
          <em>{t("See")}<Icon name="next" size={18} /></em>
        </button>}
      </main>
      {timeline && <Timeline m={m} looking={!!look} open={open} sub={sub} go={fromLine} fresh={fresh} scale={scale} phone={phone} wanted={wanted} setWanted={setWanted} />}
      {phone && <nav className="tabs" aria-label={t("Views")}>{[["map", t("Map")], ["tree", t("Tree")], ["story", t("Story")], ["timeline", t("Timeline")]].map(([k, word]) => <button key={k} aria-current={(timeline ? "timeline" : tab) === k || undefined} onClick={() => { if (k === "timeline") return go.timeline(); setTab(k); if (timeline) back(); }}><Icon name={{ story: "book", timeline: "pictures" }[k] ?? k} size={20} />{word}</button>)}</nav>}
      {look && <Viewer m={m} person={person} item={look.id} list={look.list} onItem={(id) => setLook((l) => ({ ...l, id }))} onClose={() => setLook(null)} onPerson={timeline ? inPanel("person") : go.person} onPlace={timeline ? inPanel("place") : go.place} />}
    </div></Fresh.Provider>
  );
}

// One button, with the name of the other language in that language.
export function Language({ onChange }) {
  const [busy, setBusy] = useState(false), other = lang() === "no" ? "en" : "no";
  return <button className="btn language" lang={other === "no" ? "nb" : "en"} disabled={busy} onClick={async () => { setBusy(true); await onChange(other); setBusy(false); }}>{other === "no" ? "Norsk" : "English"}</button>;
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
      [t("People"), best([...m.people.values()].filter((p) => hit(p.name, p.altNames?.map(tr))), (p) => p.name).map((p) => ({ name: p.name, sub: m.life(p), open: () => go.person(p.id) }))],
      [t("Places"), best([...m.places.values()].filter((p) => hit(m.placeName(p.id), tr(p.note))), (p) => m.placeName(p.id)).map((p) => ({ name: m.placeName(p.id), sub: tr(p.note), file: m.ranked(p.id)[0]?.file, open: () => go.place(p.id) }))],
      [t("Stories"), m.events.filter((e) => e.kind === "story" && hit(tr(e.title), tr(e.text))).map((e) => ({ name: tr(e.title), sub: [date(e.date), names(e.people)].filter(Boolean).join(", "), open: () => (e.people[0] ? go.person(e.people[0]) : e.place && go.place(e.place)) }))],
      [t("Records"), [...m.docs.values()].filter((d) => hit(tr(d.title), d.archive, d.transcription, tr(d.translationEn), names(d.people))).map((d) => ({ name: tr(d.title), sub: [date(d.date), names(d.people)].filter(Boolean).join(", "), file: d.file, open: () => go.look(d.id) }))],
      [t("Pictures"), [...m.photos.values()].filter((p) => hit(tr(p.title), m.placeName(p.place))).map((p) => ({ name: tr(p.title), sub: [date(p.year), m.placeName(p.place)].filter(Boolean).join(", "), file: p.file, open: () => go.look(p.id) }))],
    ].filter(([, l]) => l.length).map(([title, l]) => [title, l.slice(0, 30)]);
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
      <input ref={input} type="search" value={q} placeholder={t("Find a person or place")} aria-label={t("Find a person, place, record or picture")} autoComplete="off" role="combobox" aria-expanded={open && !!q} aria-controls="results" aria-activedescendant={hits.length ? `hit-${at}` : undefined} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={key} />
      {open && q.trim() && <div className="results" id="results" role="listbox">
        {groups.map(([title, l]) => <div key={title} role="group" aria-label={title}><h2>{title}</h2>{l.map((x) => { const n = ++i; return <button key={n} id={`hit-${n}`} role="option" tabIndex={-1} aria-selected={n === at} onClick={() => pick(x)}>{x.file ? <Pic file={x.file} /> : null}<span><b>{x.name}</b>{x.sub && <small>{x.sub}</small>}</span></button>; })}</div>)}
        {!hits.length && <p>{t("Nothing matches. Try fewer letters.")}</p>}
      </div>}
    </div>
  );
}
