// The marks on what is new since the last visit, and the list of it at the start. The workings are in fresh.mjs.
// Something counts as looked at once its mark has been on the screen for a moment. That is written down at once, but
// the mark stays until you go somewhere else, so nothing disappears from under your eyes.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon, MaybeTag } from "./bits.jsx";
import { t } from "./lang.mjs";
import { digest, knownAfter, newsIn, pack, unpack, wholeOf } from "./fresh.mjs";
import "./fresh.css";

const KEY = "family-seen", MOMENT = 800;
const read = () => { try { return unpack(localStorage.getItem(KEY)); } catch { return null; } };
// Read again before each writing, so that two open windows do not undo each other.
const keep = (m, news) => { try { localStorage.setItem(KEY, pack(knownAfter(m, read(), news))); } catch { /* private window: nothing is ever marked */ } };

// `at` is what is on the page now: when it changes, what was looked at loses its mark.
export function useFresh(m, at) {
  const [news, setNews] = useState(() => { const n = newsIn(m, read()); keep(m, n); return n; });
  const looked = useRef(new Set()), jump = useRef(false);
  useLayoutEffect(() => { setNews((n) => ([...looked.current].some((t) => n.has(t)) ? new Set([...n].filter((t) => !looked.current.has(t))) : n)); }, [at]);
  const saw = useCallback((tokens) => {
    const l = tokens.filter((t) => news.has(t) && !looked.current.has(t));
    if (!l.length) return;
    l.forEach((t) => looked.current.add(t));
    keep(m, new Set([...news].filter((t) => !looked.current.has(t))));
  }, [m, news]);
  const all = useCallback(() => { keep(m, new Set()); setNews(new Set()); }, [m]);
  return useMemo(() => ({ m, news, saw, all, jump, ...digest(m, news) }), [m, news, saw, all]);
}
export const Fresh = createContext(null);

// The word "New" beside something, if it is. `glance` marks it without counting it as looked at; with
// `unless`, not when that is new as well.
export function New({ of, unless, glance, children }) {
  const fresh = useContext(Fresh), ref = useRef(null), on = !!fresh?.news.has(of) && !fresh.news.has(unless);
  useEffect(() => {
    if (!on || glance) return;
    let timer;
    const io = new IntersectionObserver(([e]) => { clearTimeout(timer); if (e.isIntersecting) timer = setTimeout(() => fresh.saw(of.startsWith("person:") ? wholeOf(fresh.m, of.slice(7)) : [of]), MOMENT); });
    io.observe(ref.current);
    return () => { clearTimeout(timer); io.disconnect(); };
  }, [on, of, glance, fresh]);
  return on ? <mark className={glance ? "new" : "new here"} ref={ref}>{children ?? (of.startsWith("person:") ? t("New|person") : t("New"))}</mark> : null;
}
// Whether a list that is cut short has something new further down, and has to be shown whole.
export const useNewAmong = (list) => { const news = useContext(Fresh)?.news; return !!news && list.some((x) => news.has(`photo:${x.id}`)); };
// Everything on the page of someone new is new, so there only the name says so.
export function Within({ person, children }) {
  const fresh = useContext(Fresh), whole = !!fresh?.news.has(`person:${person}`);
  // Come from the list to something on this page: go down to it.
  useEffect(() => {
    if (!fresh?.jump.current) return;
    fresh.jump.current = false;
    if (!whole) document.querySelector(".story .new.here")?.closest(".photo, .event, .person, .face, .hero")?.scrollIntoView({ block: "start" });
  }, []);
  const less = useMemo(() => (whole ? { ...fresh, news: new Set([...fresh.news].filter((t) => t.startsWith("person:"))) } : fresh), [fresh, whole]);
  return <Fresh.Provider value={less}>{children}</Fresh.Provider>;
}

function Lines({ title, list, go, most = 6 }) {
  const fresh = useContext(Fresh), [all, setAll] = useState(false);
  const open = (x) => { fresh.jump.current = !x.look; if (x.person) go.person(x.person); else if (x.place) go.place(x.place); else go.look(x.look); };
  if (!list.length) return null;
  return <>
    <h3>{title}</h3>
    <ul>{(all ? list : list.slice(0, most)).map((x) => <li key={x.key}><button onClick={() => open(x)}><span><b>{x.title}</b>{x.maybe && <> <MaybeTag /></>}<small>{x.sub}</small></span><Icon name="right" size={20} /></button></li>)}</ul>
    {!all && list.length > most && <button className="btn" onClick={() => setAll(true)}>{t("Show all {n}", { n: list.length })}</button>}
  </>;
}
export function NewList({ go }) {
  const fresh = useContext(Fresh);
  if (!fresh?.total) return null;
  return (
    <section className="news-list" aria-labelledby="news-title">
      <h2 id="news-title">{t("New since you were last here")}</h2>
      <p>{t("{total}. Press one to go to it.", { total: fresh.total })}</p>
      <Lines title={t("In the family")} list={fresh.family} go={go} />
      <Lines title={t("To read and look at")} list={fresh.items} go={go} />
      <button className="btn all" onClick={() => { fresh.all(); document.querySelector(".story").scrollTo(0, 0); }}>{t("Mark all as seen")}</button>
    </section>
  );
}

// For the tree: who is new, and which lines are.
export function useNewInTree() {
  const { news, m } = useContext(Fresh);
  return useMemo(() => ([...news].some((t) => /^(person|link|wed|kin):/.test(t)) ? {
    person: (id) => news.has(`person:${id}`),
    // A line from a child to its parents: 2 when it joins people who were here before, 1 when it comes with someone new.
    line: (kid) => (news.has(`person:${kid}`) || m.parentsOf(kid).some((x) => news.has(`person:${x}`)) ? 1 : m.parentsOf(kid).some((x) => news.has(`link:${kid}>${x}`)) ? 2 : 0),
    tie: (a, b) => ["wed", "kin"].some((k) => news.has(`${k}:${[a, b].sort().join("+")}`)) && !news.has(`person:${a}`) && !news.has(`person:${b}`),
  } : null), [news, m]);
}
