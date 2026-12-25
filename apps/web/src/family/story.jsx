// The reading pane: a person, a place, or the start.
import { Marked, cropOf } from "./marked.jsx";
import { Fragment, useState } from "react";
import { Disc, Icon, MaybeTag, Pic, Sure } from "./bits.jsx";
import { Fresh, New, NewList, useNewAmong, Within } from "./fresh.jsx";
import { linkOf } from "./fresh.mjs";
import { date, lang, origin, t, tr, whose } from "./lang.mjs";
import { HISTORY, landOf } from "./history.mjs";
import { CONFIDENCE, first, yearOf } from "./model.mjs";
import { Search, Sources } from "./status.jsx";

const Person = ({ m, id, note, go, link }) => {
  const p = m.people.get(id);
  return <button className={`person side-${m.sideOf(id)}`} onClick={() => go.person(id)}><Disc m={m} id={id} /><span><b>{p.name}</b> <New of={`person:${id}`} glance />{link && <New of={link} unless={`person:${id}`}>{t("Newly joined")}</New>}{note && <small>{note}</small>}</span><small className="yrs">{m.life(p)}</small></button>;
};
function Folk({ m, ids, go, note, link, most = 10 }) {
  const [all, setAll] = useState(false), shown = all ? ids : ids.slice(0, most);
  return <div className="folk">{shown.map((id) => <Person key={id} m={m} id={id} go={go} note={note?.(id)} link={link?.(id)} />)}{ids.length > shown.length && <button className="btn" onClick={() => setAll(true)}>{t("Show all {n}", { n: ids.length })}</button>}</div>;
}
export const Source = ({ e }) => (e.url ? <p className="source">{t("From")} <a href={e.url} target="_blank" rel="noreferrer">{origin(e.source) || t("the source")}</a></p> : e.source ? <p className="source">{t("From")} {origin(e.source)}</p> : null);

// The first few of a long list, and the rest when asked for.
function Some({ list, children, most = 4 }) {
  const [all, setAll] = useState(false);
  return <>{(all ? list : list.slice(0, most)).map(children)}{!all && list.length > most && <button className="btn" onClick={() => setAll(true)}>{t("Show all {n}", { n: list.length })}</button>}</>;
}

// The part of a record that is about the family, cut out of the page with some of the page around it.
export function Cutting({ m, d, person, onOpen }) {
  const [iw, ih] = d.size ?? [4, 3], [x, y, w, h] = cropOf(d, person);
  // At least a third as tall as it is wide, or the writing is too small to see.
  const tall = Math.min(1, Math.max(h * 1.25, (w * iw * .36) / ih, .1));
  const top = Math.max(0, Math.min(1 - tall, y + h / 2 - tall / 2)), cut = Math.min(tall, (w * iw * 1.1) / ih);
  return (
    <button className="cutting" onClick={onOpen} aria-label={t("Look closer: {title}", { title: tr(d.title) })} style={{ aspectRatio: `${w * iw} / ${cut * ih}` }}>
      <span style={{ width: `${100 / w}%`, left: `${-x / w * 100}%`, top: `${-top / cut * 100}%` }}>
        <Marked m={m} item={d} person={person}><Pic file={d.file} full size={d.size} alt={tr(d.title)} /></Marked>
      </span>
      <em><Icon name="zoom" size={15} />{t("Look closer")}</em>
    </button>
  );
}

function Photo({ m, f, go, list }) {
  return (
    <button className="photo" onClick={() => go.look(f.id, list)}>
      {f.file ? <Pic file={f.file} size={f.size} alt={tr(f.title)} /> : <span className="says">{tr(f.translationEn)}</span>}
      <span><New of={m.photos.has(f.id) ? `photo:${f.id}` : `doc:${f.id}`} /><b>{tr(f.title)}</b><small>{[date(f.date ?? f.year), f.modern && t("a present-day picture")].filter(Boolean).join(", ")}</small></span>
    </button>
  );
}
function Photos({ m, list, go, most = 6 }) {
  const [all, setAll] = useState(useNewAmong(list.slice(most))), ids = list.map((x) => x.id), shown = all || list.length <= most ? list : list.slice(0, most);
  if (!list.length) return null;
  return <><div className={`photos n${Math.min(3, list.length)}`}>{shown.map((f) => <Photo key={f.id} m={m} f={f} go={go} list={ids} />)}</div>{shown.length < list.length && <button className="btn" onClick={() => setAll(true)}>{t("Show all {n}", { n: list.length })}</button>}</>;
}

// One dated thing: a birth, a record, a story.
function Step({ m, e, id, go, list }) {
  const b = id && yearOf(m.people.get(id).born?.date), age = b && e.year && e.kind !== "born" ? e.year - b : null, d = e.doc;
  const others = id ? [] : m.known(e.people).slice(0, 6);
  return (
    <li className={`event ${e.maybe ? "is-maybe" : ""}`}>
      <div>
      <p className="when"><b>{date(e.date) || t("Date unknown")}</b>{age != null && age >= 0 && age < 110 && e.present !== false && <span>{e.kind === "died" ? t("aged about {n}", { n: age }) : age === 0 ? t("as a baby") : age === 1 ? t("about {n} year old", { n: 1 }) : t("about {n} years old", { n: age })}</span>}{e.maybe && <MaybeTag />}<New of={d ? `doc:${d.id}` : `story:${e.key}`} /></p>
      </div><div>
      <h4>{e.kind === "born" ? t("Born") : e.kind === "died" ? t("Died") : tr(e.title)}{(e.kind === "born" || e.kind === "died") && !id && `: ${m.people.get(e.people[0]).name}`}</h4>
      {m.places.has(e.place) && <button className="where" onClick={() => go.place(e.place)}><Icon name="pin" size={15} />{m.placeName(e.place)}</button>}
      {e.text && <p>{tr(e.text)}</p>}
      {d && e.present === false && <p className="note">{t("Named in this record, not present.")}</p>}
      {d?.translationEn && <p className="says">{tr(d.translationEn)}</p>}
      {d?.file && <Cutting m={m} d={d} person={id} onOpen={() => go.look(d.id, list)} />}
      {d && !d.file && <button className="btn" onClick={() => go.look(d.id, list)}><Icon name="book" />{t("Read the record")}</button>}
      {e.maybe && e.why_maybe && <p className="note"><b>{t("Why maybe?")}</b> {tr(e.why_maybe)}</p>}
      {others.length > 0 && !["born", "died"].includes(e.kind) && <p className="links">{others.map((x) => <button key={x} className="link" onClick={() => go.person(x)}>{m.people.get(x).name}</button>)}</p>}
      {!d && <Source e={e} />}
      </div>
    </li>
  );
}

const MaybeBox = ({ p }) => (
  <div className="maybe-box">
    <p><MaybeTag /> <b>{tr(p.maybe.q)}</b></p>
    {[[t("What speaks for it"), p.maybe.for], [t("What speaks against it"), p.maybe.against], [t("What would settle it"), p.maybe.settle]].filter(([, x]) => x).map(([k, x]) => <p key={k}><span>{k}</span>{tr(x)}</p>)}
  </div>
);
const Question = ({ m, q, go, about }) => (
  <div className={`question ${q.open === false ? "done" : ""}`}>
    <p className="ask">{tr(q.text)}</p>
    {q.why && <p>{tr(q.why)}</p>}
    {q.hint && <p className="note">{tr(q.hint)}</p>}
    {q.tried && <p className="note"><b>{t("Already tried:")}</b> {tr(q.tried)}</p>}
    {q.open === false && <p className="note"><b>{t("Answered.")}</b></p>}
    {about && m.people.has(q.about) && <Person m={m} id={q.about} go={go} />}
  </div>
);

export function PersonStory({ m, id, go }) {
  const p = m.people.get(id), s = m.sideOf(id), name = first(p), events = m.eventsOf(id);
  const span = m.spans.get(id), docs = events.filter((e) => e.doc).map((e) => e.doc.id), mine = m.picturesOf(id), face = m.faceOf(p);
  const chain = m.maybesOf(id), asks = m.questionsOf(id), groups = [[t("Parents"), m.parentsOf(id), true], [t("Married to"), m.spousesOf(id), true], [t("Children"), m.childrenOf(id), true], [t("Brothers and sisters"), m.siblingsOf(id)], [t("Related, but not known how"), m.looseOf(id)]].filter(([, l]) => l.length);
  // The world while they lived: pictures of their places from those years, what happened there, and the news.
  const spots = [...new Set([...(m.tracks.get(id) ?? []).map((t) => t.place), ...(p.places ?? [])])].filter((x) => m.places.has(x));
  const pictures = span ? spots.flatMap((x) => m.ranked(x, span).filter((f) => !m.ofPeople(f)).sort((a, b) => !!a.modern - !!b.modern).slice(0, spots.length > 3 ? 1 : 2)) : spots.flatMap((x) => m.ranked(x).filter((f) => !m.ofPeople(f)).slice(0, 1));
  const around = span ? m.events.filter((e) => e.kind === "story" && !e.people.length && spots.includes(e.place) && e.year >= span[0] && e.year <= span[1]) : [];
  const born = yearOf(p.born?.date);
  const news = span ? HISTORY.filter((h) => h.year >= span[0] && h.year <= span[1] && (!h.land || h.land === landOf(m.places.get(m.whereIn(id, h.year))))) : [];
  return (
    <article className={`side-${s}`}>
      <header className="hero">
        {face ? <button className="face" onClick={() => go.look(face.id, mine.map((f) => f.id))} aria-label={t("Open the photo of {name}", { name: p.name })}><Pic file={face.file} full size={face.size} alt={p.name} /><New of={`photo:${face.id}`} /></button> : null}
        <div>
          {m.relation(id) && <p className="kin">{m.relation(id)}</p>}
          <h2><span lang="no">{p.name}</span> <New of={`person:${id}`} /></h2>
          <p className="life">{m.life(p)} <Sure m={m} p={p} /></p>
        </div>
      </header>
      {p.name_file && <figure className="hand"><Pic file={p.name_file} size={[480, 96]} alt={t("{name}, in old handwriting", { name: p.name })} /><figcaption>{t("{whose} name, as someone wrote it in a record", { whose: whose(name) })}</figcaption></figure>}
      {p.altNames?.length > 0 && <p className="note">{t("Also known as {names}.", { names: p.altNames.map(tr).join("; ") })}</p>}
      {p.bio ? <p className="bio">{tr(p.bio)}</p> : <p className="bio quiet">{p.living ? t("{name} is living, so nothing private is written here.", { name }) : t("Nobody has written {whose} story yet.", { whose: whose(name) })}</p>}
      {chain.length > 0 && !p.maybe && <p className="note"><MaybeTag /> {t("This depends on an unproven link:")} {chain.map((x) => <button key={x} className="link" onClick={() => go.person(x)}>{tr(m.people.get(x).maybe.q)}</button>)}</p>}
      {p.maybe && <MaybeBox p={p} />}
      {(mine.length > (face ? 1 : 0) || pictures.length > 0) && <h3>{t("Pictures")}</h3>}
      <Photos m={m} list={mine.filter((f) => f !== face)} go={go} />
      {pictures.length > 0 && <><p className="note">{!span ? t("Places in {whose} life.", { whose: whose(name) }) : p.living ? t("Places {name} knew, from the years where we have them.", { name }) : t("Places {name} knew, from those years where we have them.", { name })}</p><Photos m={m} list={pictures} go={go} /></>}

      {events.length > 0 && <><h3>{t("{whose} life, step by step", { whose: whose(name) })}</h3><ol className="steps">{events.map((e) => <Step key={e.key} m={m} e={e} id={id} go={go} list={docs} />)}</ol></>}

      {groups.length > 0 && <h3>{t("Family")}</h3>}
      {groups.map(([title, l, line]) => <Fragment key={title}><h4 className="sub">{title}</h4><Folk m={m} ids={l} go={go} link={line ? (x) => linkOf(m, id, x) : null} /></Fragment>)}

      {(around.length > 0 || news.length > 0) && <h3>{t("The world in {whose} time", { whose: whose(name) })}</h3>}
      {around.length > 0 && <ol className="steps">{around.map((e) => <Step key={e.key} m={m} e={e} go={go} />)}</ol>}
      {news.length > 0 && <News list={news} note={(h) => (born ? t("{name} was about {n}", { name, n: h.year - born }) : null)} />}

      <h3>{t("How sure is this?")}</h3>
      <p>{t(CONFIDENCE[m.status(p)].long)}</p>
      {p.reasoning && <p>{tr(p.reasoning)}</p>}
      <Sources list={p.sources} />
      {asks.length > 0 && <><h3>{t("Questions for the family")}</h3>{asks.map((q) => <Question key={q.id} m={m} q={q} go={go} />)}</>}
      <Search m={m} list={m.threadsOf(id)} />
    </article>
  );
}

export const News = ({ list, note }) => (
  <ul className="news">{list.map((h) => <li key={h.year + h.text}><b>{h.year}</b><span>{t(h.text)}. {note?.(h) && <em>{note(h)}. </em>}<a href={(lang() === "no" && h.norsk) || h.url} target="_blank" rel="noreferrer">{lang() === "no" && !h.norsk ? t("Read more|in English") : t("Read more")}</a></span></li>)}</ul>
);

export function PlaceStory({ m, id, go }) {
  const pl = m.places.get(id), folk = m.folk.get(id), own = m.photosOf(id), pics = m.ranked(id), events = m.events.filter((e) => e.place === id && e.kind !== "born" && e.kind !== "died");
  const docs = events.filter((e) => e.doc).map((e) => e.doc.id);
  return (
    <article className="about">
      <header className="hero"><div><p className="kin">{t("Place")}</p><h2>{m.placeName(id)}</h2></div></header>
      {pl.note && <p className="bio">{tr(pl.note)}</p>}
      <Photos m={m} list={pics} go={go} />
      {own.length === 0 && <p className="note">{t("No pictures of this place yet.")}</p>}
      {folk.length > 0 && <><h3>{t("Family who were here")}</h3><Folk m={m} ids={[...folk].sort((a, b) => (m.spans.get(a)?.[0] ?? 9999) - (m.spans.get(b)?.[0] ?? 9999))} go={go} /></>}
      {events.length > 0 && <><h3>{t("What happened here")}</h3><ol className="steps">{events.map((e) => <Step key={e.key} m={m} e={e} go={go} list={docs} />)}</ol></>}
    </article>
  );
}

function Welcome({ m, go }) {
  const dead = [...m.people.values()].filter((p) => !p.living), richest = dead.map((p) => [p, (p.bio?.length ?? 0) / 90 + m.docsOf(p.id).length + (p.name_file ? 2 : 0) + (m.faceOf(p) ? 6 : 0) + m.eventsOf(p.id).filter((e) => e.kind === "story").length * 2]).sort((a, b) => b[1] - a[1]);
  const picks = m.sides.map((s) => richest.find(([p]) => m.sideOf(p.id) === s.n)?.[0]).filter(Boolean);
  const old = (l, year) => l.sort((a, b) => (yearOf(year(a)) ?? 9999) - (yearOf(year(b)) ?? 9999));
  const pictures = old([...m.photos.values()], (f) => f.year).sort((a, b) => !!a.modern - !!b.modern || !m.ofPeople(a) - !m.ofPeople(b)), records = old([...m.docs.values()].filter((d) => d.file), (d) => d.date);
  const asks = m.questions.filter((q) => q.open !== false), done = m.questions.filter((q) => q.open === false), maybes = [...m.people.values()].filter((p) => p.maybe);
  return (
    <article>
      <header className="hero"><div><h2>{t("Nordahl family tree")}</h2><p className="life">{t("{people} people, {records} records, {pictures} pictures", { people: m.people.size, records: m.docs.size, pictures: m.photos.size })}</p></div></header>
      <NewList go={go} />
      <Fresh.Provider value={null}>
      <p className="bio">{t("Press anyone in the tree, or a place on the map. Drag to move about, and scroll or pinch to come closer.")}</p>
      <h3>{t("Four sides of the family")}</h3>
      <div className="folk">{m.sides.map((s) => <button key={s.id} className={`person side-${s.n}`} onClick={() => go.person(s.id)}><i className="swatch" /><span><b>{s.name}</b><small>{s.person.name}</small></span><small className="yrs">{t("{n} people", { n: [...m.people.keys()].filter((id) => m.sideOf(id) === s.n).length })}</small></button>)}</div>
      <h3>{t("Pictures")}</h3><Photos m={m} list={pictures} go={go} most={9} />
      <h3>{t("Handwriting and records")}</h3><Photos m={m} list={records} go={go} most={9} />
      {picks.length > 0 && <><h3>{t("Good stories to begin with")}</h3><div className="folk">{picks.map((p) => <Person key={p.id} m={m} id={p.id} go={go} note={m.relation(p.id)} />)}</div></>}
      {asks.length > 0 && <><h3>{t("Can you help?")}</h3><p>{t("Only the family can answer these. Even a small memory helps.")}</p><Some list={asks}>{(q) => <Question key={q.id} m={m} q={q} go={go} about />}</Some></>}
      {maybes.length > 0 && <><h3>{t("Maybes")}</h3><p>{t("People we think belong in the tree, but cannot prove yet.")}</p><Some list={maybes}>{(p) => <div key={p.id} className="question"><p className="ask">{tr(p.maybe.q)}</p><Person m={m} id={p.id} go={go} /></div>}</Some></>}
      <Search m={m} list={m.threads} go={go} />
      {done.length > 0 && <><h3>{t("Answered by the family")}</h3><Some list={done}>{(q) => <Question key={q.id} m={m} q={q} go={go} about />}</Some></>}
      <h3>{t("How sure is it all?")}</h3>
      <dl className="sures">{Object.entries(CONFIDENCE).map(([k, v]) => <div key={k}><dt><span className={`sure ${k}`}>{t(v.short)}</span></dt><dd>{t(v.long)}</dd></div>)}</dl>
      </Fresh.Provider>
    </article>
  );
}

export function Story({ m, person, place, go }) {
  if (person) return <Within key={person} person={person}><PersonStory m={m} id={person} go={go} /></Within>;
  if (place) return <Within key={place}><PlaceStory m={m} id={place} go={go} /></Within>;
  return <Welcome m={m} go={go} />;
}
