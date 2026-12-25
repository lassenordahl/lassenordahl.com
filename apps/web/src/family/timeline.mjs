// Everything there is, oldest first: pictures, records, stories and the lives of people. No page code here, so it can be
// tested with a made-up family.
import { HISTORY } from "./history.mjs";
import { t } from "./lang.mjs";
import { when, yearOf } from "./model.mjs";

// About when someone was born, for those whose year nobody knows: from what they were in, or from the family around
// them. The living are left out, so that nothing on the page gives away their age.
export function bornAbout(m) {
  const out = new Map();
  for (const p of m.people.values()) if (!p.living && yearOf(p.born?.date)) out.set(p.id, yearOf(p.born.date));
  for (let turn = 0, again = true; again && turn < 12; turn++) {
    again = false;
    for (const p of m.people.values()) {
      if (p.living || out.has(p.id)) continue;
      const of = (ids) => ids.map((id) => out.get(id)).filter(Boolean), kids = of(m.childrenOf(p.id)), wed = of(m.spousesOf(p.id)), sibs = of(m.siblingsOf(p.id)), old = of(m.parentsOf(p.id));
      const own = m.eventsOf(p.id).filter((e) => e.present && e.year).map((e) => e.year - 25);
      const y = kids.length ? Math.min(...kids) - 28 : wed[0] ?? sibs[0] ?? (old.length ? Math.max(...old) + 28 : own.length ? Math.min(...own) : null);
      if (y) { out.set(p.id, y); again = true; }
    }
  }
  return out;
}

// [{ id, name, from, to, news, items }], where an item is { key, kind, x, at, guess }. `key` is as in fresh.mjs:
// "photo:p1", "doc:r1", "story:e12", "person:nils". With `only`, just what has to do with the direct line.
export function timelineOf(m, only = false) {
  const items = [], born = bornAbout(m), rank = { person: 0, photo: 1, story: 2, doc: 3 };
  const wanted = (people, place) => { const l = m.known(people); return !only || (l.length ? l : m.folk.get(place) ?? []).some((id) => m.gen.has(id)); };
  const add = (kind, id, x, date, more) => { const year = yearOf(date); items.push({ key: `${kind}:${id}`, kind, x, year, at: year ? when(date) : 0, ...more }); };
  for (const f of m.photos.values()) if (wanted(f.people, f.place)) add("photo", f.id, f, f.year);
  for (const d of m.docs.values()) if (wanted(d.people, d.place)) add("doc", d.id, d, d.date);
  for (const e of m.events) if (e.kind === "story" && wanted(e.people, e.place)) add("story", e.key, e, e.date);
  for (const p of m.people.values()) if (p.bio && wanted([p.id])) add("person", p.id, p, p.living ? null : p.born?.date && yearOf(p.born.date) ? p.born.date : String(born.get(p.id) ?? ""), { living: p.living });
  items.sort((a, b) => a.at - b.at || rank[a.kind] - rank[b.kind]);

  // A century at a time while there is little, then ten years.
  const parts = new Map();
  for (const x of items) {
    const from = x.living ? "living" : !x.year ? "undated" : x.year < 1800 ? Math.floor(x.year / 100) * 100 : Math.floor(x.year / 10) * 10;
    if (!parts.has(from)) parts.set(from, []);
    parts.get(from).push(x);
  }
  const last = (k) => (k === "undated" ? 1e4 : k === "living" ? 1e5 : k);
  return [...parts].sort((a, b) => last(a[0]) - last(b[0])).map(([from, list]) => {
    if (typeof from === "string") return { id: from, name: from === "living" ? t("Living today") : t("No date known"), news: [], items: list };
    const to = from + (from < 1800 ? 99 : 9);
    return { id: String(from), from, to, name: from < 1800 ? t("The {year}s", { year: from }) : from % 100 ? t("{year}s", { year: from }) : `${from}–${to}`, news: HISTORY.filter((h) => h.year >= from && h.year <= to), items: list };
  });
}
