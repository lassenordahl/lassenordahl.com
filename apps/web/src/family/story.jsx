// The reading pane: a person, a place, or the start.
import { Marked, cropOf } from "./marked.jsx";
import { Fragment, useState } from "react";
import { Disc, Icon, MaybeTag, Pic, Sure } from "./bits.jsx";
import { Fresh, New, NewList, useNewAmong, Within } from "./fresh.jsx";
import { linkOf } from "./fresh.mjs";
import { HISTORY, landOf } from "./history.mjs";
import { CONFIDENCE, first, whose, yearOf } from "./model.mjs";
import { Search, Sources } from "./status.jsx";

const Person = ({ m, id, note, go, link }) => {
  const p = m.people.get(id);
  return <button className={`person side-${m.sideOf(id)}`} onClick={() => go.person(id)}><Disc m={m} id={id} /><span><b>{p.name}</b> <New of={`person:${id}`} glance />{link && <New of={link} unless={`person:${id}`}>Newly joined</New>}{note && <small>{note}</small>}</span><small className="yrs">{m.life(p)}</small></button>;
};
function Folk({ m, ids, go, note, link, most = 10 }) {
  const [all, setAll] = useState(false), shown = all ? ids : ids.slice(0, most);
  return <div className="folk">{shown.map((id) => <Person key={id} m={m} id={id} go={go} note={note?.(id)} link={link?.(id)} />)}{ids.length > shown.length && <button className="btn" onClick={() => setAll(true)}>Show all {ids.length}</button>}</div>;
}
const Source = ({ e }) => (e.url ? <p className="source">From <a href={e.url} target="_blank" rel="noreferrer">{e.source || "the source"}</a></p> : e.source ? <p className="source">From {e.source}</p> : null);

// The first few of a long list, and the rest when asked for.
function Some({ list, children, most = 4 }) {
  const [all, setAll] = useState(false);
  return <>{(all ? list : list.slice(0, most)).map(children)}{!all && list.length > most && <button className="btn" onClick={() => setAll(true)}>Show all {list.length}</button>}</>;
}

// The part of a record that is about the family, cut out of the page with some of the page around it.
function Cutting({ m, d, person, onOpen }) {
  const [iw, ih] = d.size ?? [4, 3], [x, y, w, h] = cropOf(d, person);
  // At least a third as tall as it is wide, or the writing is too small to see.
  const tall = Math.min(1, Math.max(h * 1.25, (w * iw * .36) / ih, .1));
  const top = Math.max(0, Math.min(1 - tall, y + h / 2 - tall / 2)), cut = Math.min(tall, (w * iw * 1.1) / ih);
  return (
    <button className="cutting" onClick={onOpen} aria-label={`Look closer: ${d.title}`} style={{ aspectRatio: `${w * iw} / ${cut * ih}` }}>
      <span style={{ width: `${100 / w}%`, left: `${-x / w * 100}%`, top: `${-top / cut * 100}%` }}>
        <Marked m={m} item={d} person={person}><Pic file={d.file} full size={d.size} alt={d.title} /></Marked>
      </span>
      <em><Icon name="zoom" size={15} />Look closer</em>
    </button>
  );
}

function Photo({ m, f, go, list }) {
  return (
    <button className="photo" onClick={() => go.look(f.id, list)}>
      {f.file ? <Pic file={f.file} size={f.size} alt={f.title} /> : <span className="says">{f.translationEn}</span>}
      <span><New of={m.photos.has(f.id) ? `photo:${f.id}` : `doc:${f.id}`} /><b>{f.title}</b><small>{[f.date ?? f.year, f.modern && "a present-day picture"].filter(Boolean).join(", ")}</small></span>
    </button>
  );
}
function Photos({ m, list, go, most = 6 }) {
  const [all, setAll] = useState(useNewAmong(list.slice(most))), ids = list.map((x) => x.id), shown = all || list.length <= most ? list : list.slice(0, most);
  if (!list.length) return null;
  return <><div className={`photos n${Math.min(3, list.length)}`}>{shown.map((f) => <Photo key={f.id} m={m} f={f} go={go} list={ids} />)}</div>{shown.length < list.length && <button className="btn" onClick={() => setAll(true)}>Show all {list.length}</button>}</>;
}

// One dated thing: a birth, a record, a story.
function Step({ m, e, id, go, list }) {
  const b = id && yearOf(m.people.get(id).born?.date), age = b && e.year && e.kind !== "born" ? e.year - b : null, d = e.doc;
  const others = id ? [] : m.known(e.people).slice(0, 6);
  return (
    <li className={`event ${e.maybe ? "is-maybe" : ""}`}>
      <div>
      <p className="when"><b>{e.date || "Date unknown"}</b>{age != null && age >= 0 && age < 110 && e.present !== false && <span>{e.kind === "died" ? `aged about ${age}` : age === 0 ? "as a baby" : `about ${age} year${age === 1 ? "" : "s"} old`}</span>}{e.maybe && <MaybeTag />}<New of={d ? `doc:${d.id}` : `story:${e.key}`} /></p>
      </div><div>
      <h4>{e.title}{(e.kind === "born" || e.kind === "died") && !id && `: ${m.people.get(e.people[0]).name}`}</h4>
      {m.places.has(e.place) && <button className="where" onClick={() => go.place(e.place)}><Icon name="pin" size={15} />{m.placeName(e.place)}</button>}
      {e.text && <p>{e.text}</p>}
      {d && e.present === false && <p className="note">Named in this record, not present.</p>}
      {d?.translationEn && <p className="says">{d.translationEn}</p>}
      {d?.file && <Cutting m={m} d={d} person={id} onOpen={() => go.look(d.id, list)} />}
      {d && !d.file && <button className="btn" onClick={() => go.look(d.id, list)}><Icon name="book" />Read the record</button>}
      {e.maybe && e.why_maybe && <p className="note"><b>Why maybe?</b> {e.why_maybe}</p>}
      {others.length > 0 && !["born", "died"].includes(e.kind) && <p className="links">{others.map((x) => <button key={x} className="link" onClick={() => go.person(x)}>{m.people.get(x).name}</button>)}</p>}
      {!d && <Source e={e} />}
      </div>
    </li>
  );
}

const MaybeBox = ({ p }) => (
  <div className="maybe-box">
    <p><MaybeTag /> <b>{p.maybe.q}</b></p>
    {[["What speaks for it", p.maybe.for], ["What speaks against it", p.maybe.against], ["What would settle it", p.maybe.settle]].filter(([, t]) => t).map(([k, t]) => <p key={k}><span>{k}</span>{t}</p>)}
  </div>
);
const Question = ({ m, q, go, about }) => (
  <div className={`question ${q.open === false ? "done" : ""}`}>
    <p className="ask">{q.text}</p>
    {q.why && <p>{q.why}</p>}
    {q.hint && <p className="note">{q.hint}</p>}
    {q.tried && <p className="note"><b>Already tried:</b> {q.tried}</p>}
    {q.open === false && <p className="note"><b>Answered.</b></p>}
    {about && m.people.has(q.about) && <Person m={m} id={q.about} go={go} />}
  </div>
);

function PersonStory({ m, id, go }) {
  const p = m.people.get(id), s = m.sideOf(id), name = first(p), events = m.eventsOf(id);
  const span = m.spans.get(id), docs = events.filter((e) => e.doc).map((e) => e.doc.id), mine = m.picturesOf(id), face = m.faceOf(p);
  const chain = m.maybesOf(id), asks = m.questionsOf(id), groups = [["Parents", m.parentsOf(id)], ["Married to", m.spousesOf(id)], ["Children", m.childrenOf(id)], ["Brothers and sisters", m.siblingsOf(id)], ["Related, but not known how", m.looseOf(id)]].filter(([, l]) => l.length);
  // The world while they lived: pictures of their places from those years, what happened there, and the news.
  const spots = [...new Set([...(m.tracks.get(id) ?? []).map((t) => t.place), ...(p.places ?? [])])].filter((x) => m.places.has(x));
  const pictures = span ? spots.flatMap((x) => m.ranked(x, span).filter((f) => !m.ofPeople(f)).sort((a, b) => !!a.modern - !!b.modern).slice(0, spots.length > 3 ? 1 : 2)) : spots.flatMap((x) => m.ranked(x).filter((f) => !m.ofPeople(f)).slice(0, 1));
  const around = span ? m.events.filter((e) => e.kind === "story" && !e.people.length && spots.includes(e.place) && e.year >= span[0] && e.year <= span[1]) : [];
  const born = yearOf(p.born?.date);
  const news = span ? HISTORY.filter((h) => h.year >= span[0] && h.year <= span[1] && (!h.land || h.land === landOf(m.places.get(m.whereIn(id, h.year))))) : [];
  return (
    <article className={`side-${s}`}>
      <header className="hero">
        {face ? <button className="face" onClick={() => go.look(face.id, mine.map((f) => f.id))} aria-label={`Open the photo of ${p.name}`}><Pic file={face.file} full size={face.size} alt={p.name} /><New of={`photo:${face.id}`} /></button> : null}
        <div>
          {m.relations(id).map((r, i) => <p key={r} className={i ? "kin more" : "kin"}>{r}</p>)}
          <h2><span lang="no">{p.name}</span> <New of={`person:${id}`} /></h2>
          <p className="life">{m.life(p)} <Sure m={m} p={p} /></p>
        </div>
      </header>
      {p.name_file && <figure className="hand"><Pic file={p.name_file} size={[480, 96]} alt={`${p.name}, in old handwriting`} /><figcaption>{whose(name)} name, as someone wrote it in a record</figcaption></figure>}
      {p.altNames?.length > 0 && <p className="note">Also known as {p.altNames.join("; ")}.</p>}
      {p.bio ? <p className="bio">{p.bio}</p> : <p className="bio quiet">{p.living ? `${name} is living, so nothing private is written here.` : `Nobody has written ${whose(name)} story yet.`}</p>}
      {chain.length > 0 && !p.maybe && <p className="note"><MaybeTag /> This depends on an unproven link: {chain.map((x) => <button key={x} className="link" onClick={() => go.person(x)}>{m.people.get(x).maybe.q}</button>)}</p>}
      {p.maybe && <MaybeBox p={p} />}
      {(mine.length > (face ? 1 : 0) || pictures.length > 0) && <h3>Pictures</h3>}
      <Photos m={m} list={mine.filter((f) => f !== face)} go={go} />
      {pictures.length > 0 && <><p className="note">{span ? `Places ${name} knew, from ${p.living ? "the" : "those"} years where we have them.` : `Places in ${whose(name)} life.`}</p><Photos m={m} list={pictures} go={go} /></>}

      {events.length > 0 && <><h3>{whose(name)} life, step by step</h3><ol className="steps">{events.map((e) => <Step key={e.key} m={m} e={e} id={id} go={go} list={docs} />)}</ol></>}

      {groups.length > 0 && <h3>Family</h3>}
      {groups.map(([t, l]) => <Fragment key={t}><h4 className="sub">{t}</h4><Folk m={m} ids={l} go={go} link={t === "Brothers and sisters" || t.startsWith("Related") ? null : (x) => linkOf(m, id, x)} /></Fragment>)}

      {(around.length > 0 || news.length > 0) && <h3>The world in {whose(name)} time</h3>}
      {around.length > 0 && <ol className="steps">{around.map((e) => <Step key={e.key} m={m} e={e} go={go} />)}</ol>}
      {news.length > 0 && <News list={news} note={(h) => (born ? `${name} was about ${h.year - born}` : null)} />}

      <h3>How sure is this?</h3>
      <p>{CONFIDENCE[m.status(p)].long}</p>
      {p.reasoning && <p>{p.reasoning}</p>}
      <Sources list={p.sources} />
      {asks.length > 0 && <><h3>Questions for the family</h3>{asks.map((q) => <Question key={q.id} m={m} q={q} go={go} />)}</>}
      <Search m={m} list={m.threadsOf(id)} />
    </article>
  );
}

const News = ({ list, note }) => (
  <ul className="news">{list.map((h) => <li key={h.year + h.text}><b>{h.year}</b><span>{h.text}. {note?.(h) && <em>{note(h)}. </em>}<a href={h.url} target="_blank" rel="noreferrer">Read more</a></span></li>)}</ul>
);

function PlaceStory({ m, id, go }) {
  const pl = m.places.get(id), folk = m.folk.get(id), own = m.photosOf(id), pics = m.ranked(id), events = m.events.filter((e) => e.place === id && e.kind !== "born" && e.kind !== "died");
  const docs = events.filter((e) => e.doc).map((e) => e.doc.id);
  return (
    <article className="about">
      <header className="hero"><div><p className="kin">Place</p><h2>{pl.name}</h2></div></header>
      {pl.note && <p className="bio">{pl.note}</p>}
      <Photos m={m} list={pics} go={go} />
      {own.length === 0 && <p className="note">No pictures of this place yet.</p>}
      {folk.length > 0 && <><h3>Family who were here</h3><Folk m={m} ids={[...folk].sort((a, b) => (m.spans.get(a)?.[0] ?? 9999) - (m.spans.get(b)?.[0] ?? 9999))} go={go} /></>}
      {events.length > 0 && <><h3>What happened here</h3><ol className="steps">{events.map((e) => <Step key={e.key} m={m} e={e} go={go} list={docs} />)}</ol></>}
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
      <header className="hero"><div><h2>{whose(first(m.people.get(m.root)))} family tree</h2><p className="life">{m.people.size} people, {m.docs.size} records, {m.photos.size} pictures</p></div></header>
      <NewList go={go} />
      <Fresh.Provider value={null}>
      <p className="bio">Press anyone in the tree, or a place on the map. Drag to move about, and scroll or pinch to come closer.</p>
      <h3>Four sides of the family</h3>
      <div className="folk">{m.sides.map((s) => <button key={s.id} className={`person side-${s.n}`} onClick={() => go.person(s.id)}><i className="swatch" /><span><b>{s.name}</b><small>{s.person.name}</small></span><small className="yrs">{[...m.people.keys()].filter((id) => m.sideOf(id) === s.n).length} people</small></button>)}</div>
      <h3>Pictures</h3><Photos m={m} list={pictures} go={go} most={9} />
      <h3>Handwriting and records</h3><Photos m={m} list={records} go={go} most={9} />
      {picks.length > 0 && <><h3>Good stories to begin with</h3><div className="folk">{picks.map((p) => <Person key={p.id} m={m} id={p.id} go={go} note={m.relations(p.id)[0]} />)}</div></>}
      {asks.length > 0 && <><h3>Can you help?</h3><p>Only the family can answer these. Even a small memory helps.</p><Some list={asks}>{(q) => <Question key={q.id} m={m} q={q} go={go} about />}</Some></>}
      {maybes.length > 0 && <><h3>Maybes</h3><p>People we think belong in the tree, but cannot prove yet.</p><Some list={maybes}>{(p) => <div key={p.id} className="question"><p className="ask">{p.maybe.q}</p><Person m={m} id={p.id} go={go} /></div>}</Some></>}
      <Search m={m} list={m.threads} go={go} />
      {done.length > 0 && <><h3>Answered by the family</h3><Some list={done}>{(q) => <Question key={q.id} m={m} q={q} go={go} about />}</Some></>}
      <h3>How sure is it all?</h3>
      <dl className="sures">{Object.entries(CONFIDENCE).map(([k, v]) => <div key={k}><dt><span className={`sure ${k}`}>{v.short}</span></dt><dd>{v.long}</dd></div>)}</dl>
      </Fresh.Provider>
    </article>
  );
}

export function Story({ m, person, place, go }) {
  if (person) return <Within key={person} person={person}><PersonStory m={m} id={person} go={go} /></Within>;
  if (place) return <Within key={place}><PlaceStory m={m} id={place} go={go} /></Within>;
  return <Welcome m={m} go={go} />;
}
