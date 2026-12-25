// A record or a picture, as large as the screen, with its words beside it.
import { useEffect, useRef, useState } from "react";
import { Disc, Icon, usePicture, useSaved, useSize } from "./bits.jsx";
import { Marked, frameOf, useMentions } from "./marked.jsx";
import { nearest } from "./marks/marks.mjs";
import { MarkCard } from "./marks/marks.jsx";
import { date, lang, origin, t, tr } from "./lang.mjs";
import { small } from "./vault.mjs";

const MAX = 8;
// `lit` is the mention being pointed out, by number; `ask` changes when someone asked to be shown it.
function Zoomable({ m, item, person, list, lit, setLit, ask, onPerson }) {
  const { file, size } = item, title = tr(item.title), box = frameOf(item, null), [marks, setMarks] = useSaved("family-marks", true);
  const here = list[lit], mine = here ? list.map((x, i) => i).filter((i) => list[i].person === here.person) : [];
  const pane = useRef(null), [W, H] = useSize(pane), [cam, setCam] = useState({ k: 1, x: 0, y: 0 }), [smooth, setSmooth] = useState(true);
  const { src: quick } = usePicture(small(file)), { src: full, failed } = usePicture(file);
  const [iw, ih] = size ?? [4, 3], fit = Math.min(W / iw, H / ih) || 0, w = iw * fit, h = ih * fit;
  // x and y are how far the middle of the picture is from the middle of the pane.
  const hold = (c) => { const k = Math.max(1, Math.min(MAX, c.k)), mx = Math.max(0, (w * k - W) / 2 + (k > 1 ? 40 : 0)), my = Math.max(0, (h * k - H) / 2 + (k > 1 ? 40 : 0)); return { k, x: Math.max(-mx, Math.min(mx, c.x)), y: Math.max(-my, Math.min(my, c.y)) }; };
  const by = (f, px = 0, py = 0) => setCam((c) => { const k = Math.max(1, Math.min(MAX, c.k * f)), g = k / c.k; return hold({ k, x: px - (px - c.x) * g, y: py - (py - c.y) * g }); });
  // Close enough to read. A line that is then wider than the screen starts at its beginning.
  const toBox = (b, close) => {
    if (!fit) return;
    const [bx, by2, bw, bh] = b, whole = Math.min(W * .94 / (bw * w), H * .8 / (bh * h)), k = close ? Math.max(1.4, Math.min(7, W * .5 / (bw * w), H * .3 / (bh * h))) : Math.min(5, Math.max(1.4, whole, Math.min(H * .24 / (bh * h), 3.4)));
    const mid = bw * w * k > W ? bx * w * k + W / 2 - 24 : (bx + bw / 2) * w * k;
    setSmooth(true); setCam(hold({ k, x: w * k / 2 - mid, y: -(by2 + bh / 2 - .5) * h * k }));
  };
  useEffect(() => { setCam({ k: 1, x: 0, y: 0 }); }, [file]);
  const show = (i) => { setMarks(true); setLit(i); toBox(list[i].box, true); };
  useEffect(() => { if (ask && here) show(lit); }, [ask]);

  const live = useRef(); live.current = by;
  useEffect(() => {
    const el = pane.current, wheel = (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); setSmooth(false); live.current(Math.exp(-e.deltaY / (e.ctrlKey ? 100 : 400)), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const fingers = useRef(new Map()), tap = useRef(null);
  const down = (e) => { tap.current = fingers.current.size ? null : [e.clientX, e.clientY]; fingers.current.set(e.pointerId, [e.clientX, e.clientY]); pane.current.setPointerCapture(e.pointerId); setSmooth(false); };
  const move = (e) => {
    const f = fingers.current, was = f.get(e.pointerId);
    if (!was) return;
    const other = [...f].find(([id]) => id !== e.pointerId)?.[1], now = [e.clientX, e.clientY];
    f.set(e.pointerId, now);
    if (tap.current && Math.hypot(now[0] - tap.current[0], now[1] - tap.current[1]) > 8) tap.current = null;
    if (tap.current && !other) return;
    if (other) {
      const r = pane.current.getBoundingClientRect(), g = Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1]));
      by(g, (now[0] + other[0]) / 2 - r.left - r.width / 2, (now[1] + other[1]) / 2 - r.top - r.height / 2);
    } else setCam((c) => hold({ ...c, x: c.x + now[0] - was[0], y: c.y + now[1] - was[1] }));
  };
  // Names are small and fingers are not, so a tap takes the nearest name.
  const up = (e) => {
    fingers.current.delete(e.pointerId);
    if (!tap.current || !marks || e.type !== "pointerup") return;
    const r = pane.current.getBoundingClientRect(), tw = w * cam.k, th = h * cam.k;
    const i = nearest(list, (e.clientX - r.left - r.width / 2 - cam.x) / tw + .5, (e.clientY - r.top - r.height / 2 - cam.y) / th + .5, tw, th, e.pointerType === "mouse" ? 10 : 24);
    tap.current = null;
    if (i != null) setLit(i);
  };
  const step = (f) => { setSmooth(true); by(f); };
  return (
    <div className="look">
      <div className="look-pane" ref={pane} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => step(cam.k > 1 ? 1 / MAX : 2.5)}>
        {fit > 0 && (
          <div className={`sheet ${smooth ? "smooth" : ""}`} style={{ width: w, height: h, left: (W - w) / 2, top: (H - h) / 2, transform: `translate(${cam.x}px,${cam.y}px) scale(${cam.k})` }}>
            <Marked m={m} item={item} person={person} lit={lit} scale={cam.k} hidden={!marks} onPick={setLit}>{(full || quick) && <img src={full ?? quick} alt={title} draggable="false" />}</Marked>
          </div>
        )}
        {failed && <p className="map-note">{t("This picture couldn't load.")}</p>}
      </div>
      {here && marks && <MarkCard m={m} mention={here} count={mine.length > 1 && t("place {i} of {n}", { i: mine.indexOf(lit) + 1, n: mine.length })} onPerson={onPerson} />}
      <div className="look-tools">
        <button className="btn sq" aria-label={t("Smaller")} disabled={cam.k <= 1} onClick={() => step(1 / 1.6)}><Icon name="minus" /></button>
        <button className="btn sq" aria-label={t("Bigger")} disabled={cam.k >= MAX} onClick={() => step(1.6)}><Icon name="plus" /></button>
        {here ? (cam.k <= 1.01 || mine.length > 1) && <button className="btn strong" onClick={() => show(cam.k > 1.01 ? mine[(mine.indexOf(lit) + 1) % mine.length] : lit)}><Icon name="zoom" />{cam.k > 1.01 ? t("Next place") : t("Show me where")}</button>
          : box && cam.k <= 1.01 && <button className="btn strong" onClick={() => toBox(box)}><Icon name="zoom" />{t("Show the family's lines")}</button>}
        {cam.k > 1.01 && <button className="btn" onClick={() => { setSmooth(true); setCam({ k: 1, x: 0, y: 0 }); }}>{t("Whole picture")}</button>}
        {(list.length > 0 || item.box) && <button className="btn mark-toggle" aria-pressed={marks} aria-label={t("Highlights")} onClick={() => setMarks((v) => !v)}><Icon name="marks" /><span>{marks ? t("Hide marks") : t("Show marks")}</span></button>}
      </div>
    </div>
  );
}

// The words about a record or a picture: here beside it, and in the panel of the timeline. `onWhere` is called with the
// number of a mention, to be shown where a name is written.
export function About({ m, x, names, onPerson, onPlace, onWhere }) {
  const d = m.docs.get(x.id), f = d ? null : x, folk = m.known([...(x.people ?? []), ...names.map((k) => k.person)]), isPlace = f && !folk.length;
  const near = isPlace ? m.folk.get(f.place) ?? [] : folk, words = d?.translationEn && tr(d.translationEn);
  return <>
    <h2>{tr(x.title)}</h2>
    <p className="when">{[date(d ? d.date : f.year), m.placeName(x.place)].filter(Boolean).join(", ")}</p>
    {isPlace && <p className="note">{f.modern ? t("This is how the place looks in our time.") : t("An old picture of the place, not of the family.")}</p>}
    {words && <><h3>{lang() === "no" && words !== d.translationEn ? t("In Norwegian") : t("In English")}</h3><p className="read">{words}</p></>}
    {d?.transcription && <><h3>{t("As it was written")}</h3><p className="read" lang="no">{d.transcription}</p></>}
    {near.length > 0 && <><h3>{isPlace ? t("Family who were here") : d ? t("Named in it") : t("In the picture")}</h3>
      <div className="folk">{near.map((id) => {
        const at = x.file && onWhere ? names.findIndex((k) => k.person === id) : -1, p = m.people.get(id);
        return <div key={id} className={at < 0 ? "" : "named"}>
          <button className={`person side-${m.sideOf(id)}`} onClick={() => onPerson(id)}><Disc m={m} id={id} /><span><b>{p.name}</b> <small>{m.relation(id) ?? m.life(p)}</small></span></button>
          {at >= 0 && <button className="btn" aria-label={t("Show me where {name} is written", { name: p.name })} onClick={() => onWhere(at)}><Icon name="zoom" />{t("Where?")}</button>}
        </div>;
      })}</div></>}
    {m.places.has(x.place) && <button className="btn" onClick={() => onPlace(x.place)}><Icon name="pin" />{m.placeName(x.place)}</button>}
    <h3>{t("Where it comes from")}</h3>
    <p className="source">{[tr(x.author), origin(d?.archive ?? f?.source), origin(d?.reference)].filter(Boolean).join(". ")}{(x.licence) && <><br />{x.licence_url ? <a href={x.licence_url} target="_blank" rel="noreferrer">{tr(x.licence)}</a> : tr(x.licence)}</>}</p>
    {(x.url ?? x.page) && <p><a className="out" href={x.url ?? x.page} target="_blank" rel="noreferrer">{t("See the original")} <Icon name="out" size={18} /></a></p>}
  </>;
}

export function Viewer({ m, item, person, list, onItem, onClose, onPerson, onPlace }) {
  const ref = useRef(null), body = useRef(null);
  useEffect(() => { const el = ref.current; if (!el.open) el.showModal(); }, []);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [item]);
  const x = m.docs.get(item) ?? m.photos.get(item), at = list?.indexOf(item) ?? -1;
  const names = useMentions(m, x), [lit, setLit] = useState(null), [ask, setAsk] = useState(0);
  // Start from the chosen person's own name, if it is in this picture.
  useEffect(() => { const i = names.findIndex((k) => k.person === person); setLit(i < 0 ? null : i); setAsk(0); }, [names, person]);
  if (!x) return null;
  const go = (n) => onItem(list[(at + n + list.length) % list.length]);
  const many = at >= 0 && list.length > 1;
  return (
    <dialog className="viewer" ref={ref} aria-label={tr(x.title)} onClose={onClose} onKeyDown={(e) => { if (many && e.key === "ArrowRight") go(1); if (many && e.key === "ArrowLeft") go(-1); }}>
      <div className={`viewer-in ${x.file ? "" : "words"}`}>
        {x.file && <Zoomable m={m} item={x} person={person} list={names} lit={lit} setLit={setLit} ask={ask} onPerson={onPerson} />}
        <div className="viewer-text" ref={body}>
          <About m={m} x={x} names={names} onPerson={onPerson} onPlace={onPlace} onWhere={(i) => { setLit(i); setAsk((n) => n + 1); }} />
        </div>
      </div>
      <div className="viewer-top">
        {many && <><button className="btn" onClick={() => go(-1)}><Icon name="back" />{t("Previous")}</button><button className="btn" onClick={() => go(1)}>{t("Next")}<Icon name="next" /></button></>}
        <button className="btn strong" onClick={() => ref.current.close()}><Icon name="close" />{t("Close")}</button>
      </div>
    </dialog>
  );
}
