// The timeline: everything there is on cards, oldest first, to scroll through. Press a card and the panel beside it
// tells all about it, with a small family tree of its own that shows who it is about. What the panel shows is in the
// address, #timeline/<card> and #timeline/<card>/<person or place>, so that the way back works. Neither the panel nor
// its tree ever moves the cards.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon, MaybeTag, Pic } from "./bits.jsx";
import { New, Within } from "./fresh.jsx";
import { date, t, tr } from "./lang.mjs";
import { useMentions } from "./marked.jsx";
import { Cutting, News, PersonStory, PlaceStory, Source } from "./story.jsx";
import { timelineOf } from "./timeline.mjs";
import { Tree, WhoShown } from "./tree.jsx";
import { About } from "./viewer.jsx";
import "./timeline.css";

const KIND = { photo: () => t("Picture"), doc: () => t("Record"), story: () => t("Story|event"), person: () => t("Life story") };

const Card = memo(function Card({ m, item, on, onOpen }) {
  const { kind, x, key } = item, face = kind === "person" ? m.faceOf(x) : null, file = kind === "person" ? face?.file : x.file;
  const people = kind === "person" ? [] : m.known(x.people), names = people.slice(0, 2).map((id) => m.people.get(id).name).join(", ") + (people.length > 2 ? ` +${people.length - 2}` : "");
  const words = kind === "person" ? tr(x.bio) : kind === "doc" ? tr(x.translationEn) : kind === "story" ? tr(x.text) : "";
  return (
    <button className={`card is-${kind} ${file ? "has-pic" : ""} ${kind === "person" ? `side-${m.sideOf(x.id)}` : ""}`} data-key={key} aria-pressed={on} onClick={() => onOpen(key)}>
      {file && <Pic file={file} />}
      <span className="card-when">{kind === "person" ? m.life(x) : date(kind === "photo" ? x.year : x.date) || t("Date unknown")}<i>{KIND[kind]()}</i></span>
      <b>{kind === "person" ? x.name : tr(x.title)} <New of={key} glance />{x.maybe && <> <MaybeTag /></>}</b>
      {words && <span className="card-words">{words}</span>}
      <small>{kind === "person" ? m.relation(x.id) : names || m.placeName(x.place)}</small>
    </button>
  );
});

const Cards = memo(function Cards({ m, parts, open, onOpen }) {
  return parts.map((part) => (
    <section key={part.id} className="era" data-id={part.id} aria-label={part.name}>
      <h2>{part.name}</h2>
      {part.news.length > 0 && <News list={part.news} />}
      <div className="cards">{part.items.map((x) => <Card key={x.key} m={m} item={x} on={x.key === open} onOpen={onOpen} />)}</div>
    </section>
  ));
});

// A record or a picture: large, and pressed to see it in the viewer.
function Look({ m, x, go, list }) {
  const names = useMentions(m, x), look = () => go.look(x.id, list);
  return (
    <article className="look-at">
      {x.file && (m.docs.has(x.id) ? <Cutting m={m} d={x} onOpen={look} /> : <button className="big" onClick={look} aria-label={t("Look closer: {title}", { title: tr(x.title) })}><Pic file={x.file} full size={x.size} alt={tr(x.title)} /></button>)}
      <About m={m} x={x} names={names} onPerson={go.person} onPlace={go.place} />
    </article>
  );
}
function Event({ m, e, go }) {
  const folk = m.known(e.people);
  return (
    <article className="look-at">
      <h2>{tr(e.title)}</h2>
      <p className="when">{date(e.date) || t("Date unknown")} {e.maybe && <MaybeTag />}</p>
      {m.places.has(e.place) && <button className="where" onClick={() => go.place(e.place)}><Icon name="pin" size={15} />{m.placeName(e.place)}</button>}
      {e.text && <p className="bio">{tr(e.text)}</p>}
      {e.maybe && e.why_maybe && <p className="note"><b>{t("Why maybe?")}</b> {tr(e.why_maybe)}</p>}
      {folk.length > 0 && <div className="folk">{folk.map((id) => <button key={id} className={`person side-${m.sideOf(id)}`} onClick={() => go.person(id)}><span><b>{m.people.get(id).name}</b><small>{m.relation(id)}</small></span><small className="yrs">{m.life(m.people.get(id))}</small></button>)}</div>}
      <Source e={e} />
    </article>
  );
}

// Where the cards were scrolled to, for when you come back from the tree.
let left = 0;

export function Timeline({ m, looking, open, sub, go, fresh, scale, phone, wanted, setWanted }) {
  const parts = useMemo(() => timelineOf(m, wanted), [m, wanted]), all = useMemo(() => new Map(parts.flatMap((p) => p.items).map((x) => [x.key, x])), [parts]);
  const pane = useRef(null), panel = useRef(null), [at, setAt] = useState(parts[0]?.id);
  // What the panel is about: the card, or someone or a place reached from it.
  const about = sub ?? open, kind = about?.slice(0, about.indexOf(":")), id = about?.slice(about.indexOf(":") + 1);
  const x = { person: m.people, place: m.places, doc: m.docs, photo: m.photos }[kind]?.get(id) ?? (kind === "story" ? m.events.find((e) => e.key === id) : undefined);
  const looks = useMemo(() => [...all.values()].filter((i) => i.x.file && (i.kind === "doc" || i.kind === "photo")).map((i) => i.x.id), [all]);

  const inside = useMemo(() => {
    const to = (s) => go.timeline(open ?? s, open ? s : null);
    return { ...go, person: (p) => to(`person:${p}`), place: (p) => to(`place:${p}`) };
  }, [go, open]);
  const openCard = useMemo(() => (key) => go.timeline(key), [go]);

  useLayoutEffect(() => {
    const el = pane.current, card = open && !left && el.querySelector(`[data-key="${CSS.escape(open)}"]`);
    if (card) card.scrollIntoView({ block: "center" }); else el.scrollTop = left;
  }, []);
  useEffect(() => { panel.current?.querySelector(".details")?.scrollTo(0, 0); }, [about]);
  useEffect(() => { if (x && kind !== "person" && kind !== "place") fresh.saw([about]); }, [about, fresh]);
  // On a phone the panel lies over the cards, so that is where the keyboard and a screen reader should be.
  useEffect(() => { if (phone && x) panel.current.querySelector("button").focus({ preventScroll: true }); }, [phone, about]);
  useEffect(() => {
    if (!x || looking) return;
    const key = (e) => { if (e.key === "Escape" && !e.target.matches?.("input")) go.timeline(); };
    // The key that closes the big picture must not close the panel under it as well.
    const soon = setTimeout(() => addEventListener("keydown", key), 200);
    return () => { clearTimeout(soon); removeEventListener("keydown", key); };
  }, [!!x, looking, go]);

  const scrolled = () => {
    const el = pane.current;
    left = el.scrollTop;
    const now = [...el.querySelectorAll(".era")].findLast((s) => s.offsetTop <= left + 80);
    setAt(now?.dataset.id ?? parts[0]?.id);
  };
  const jump = (to) => { const s = pane.current.querySelector(`.era[data-id="${to}"]`); if (s) pane.current.scrollTop = s.offsetTop - 2; };

  // Who the small tree lights up: one person with their nearest, everyone in a record, or everyone from a place.
  const folk = useMemo(() => (!x || kind === "person" ? [] : kind === "place" ? m.folk.get(id) : m.known(x.people).length ? m.known(x.people) : m.folk.get(x.place) ?? []), [m, x]);
  const one = kind === "person" ? id : folk.length === 1 ? folk[0] : null;
  return (
    <main className={`timeline ${x ? "is-open" : ""}`}>
      <div className="line">
        <div className="line-bar">
          <select value={at} aria-label={t("Go to a time")} onChange={(e) => jump(e.target.value)}>{parts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <WhoShown direct={wanted} onShow={setWanted} />
        </div>
        <div className="line-cards" ref={pane} onScroll={scrolled} tabIndex={-1}><Cards m={m} parts={parts} open={open} onOpen={openCard} /></div>
      </div>
      <aside className="panel" ref={panel} aria-label={t("Story")}>
        {!x ? <><p className="hint">{t("Press a card to read about it here.")}</p>{!phone && <div className="small-tree alone"><Tree m={m} scale={scale} onPick={inside.person} mini /></div>}</> : <>
          <div className="panel-bar">
            <button className="btn strong" onClick={() => go.timeline()}><Icon name="close" size={18} />{t("Close")}</button>
            {sub && <button className="btn" onClick={() => go.timeline(open)}><Icon name="back" size={18} />{t("Back")}</button>}
            {one && <button className="btn" onClick={() => go.person(one)}><Icon name="tree" size={18} />{t("Show in the big tree")}</button>}
          </div>
          <div className="details">
            {kind === "person" ? <Within key={about} person={id}><PersonStory m={m} id={id} go={inside} /></Within>
              : kind === "place" ? <Within key={about}><PlaceStory m={m} id={id} go={inside} /></Within>
              : kind === "story" ? <Event m={m} e={x} go={inside} /> : <Look key={about} m={m} x={x} go={inside} list={looks} />}
          </div>
          {(one || folk.length > 0) && <div className="small-tree"><Tree m={m} person={one} group={one ? null : folk} scale={scale} onPick={inside.person} mini /></div>}
        </>}
      </aside>
    </main>
  );
}
