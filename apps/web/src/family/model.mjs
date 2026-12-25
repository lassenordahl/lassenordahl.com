// Everything the page works out from the family's data: who is related to whom, which side of the family they
// are on, where they were and when. No page code here, so it can be tested with a made-up family.

export const yearOf = (s) => Number(String(s ?? "").match(/\d{4}/)?.[0]) || null;
const when = (s) => { const t = Date.parse(`${s} UTC`); return /\d{4}/.test(s) && !Number.isNaN(t) ? t : Date.UTC(yearOf(s) ?? 9999, 0); };
export const first = (p) => p.name.split(" ")[0];
export const whose = (name) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

export const CONFIDENCE = {
  documented: { short: "In the records", long: "Backed by records." },
  likely: { short: "Likely", long: "Likely. The records fit, but one link is unproven." },
  family: { short: "Told by the family", long: "Told by the family. No record found yet." },
  maybe: { short: "Maybe", long: "Maybe. It depends on a link nobody has proven yet." },
};

// Kilometres between two places.
export function apart(a, b) {
  const r = Math.PI / 180, s = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

const PLAIN = { ø: "o", ł: "l", æ: "ae", đ: "d", ß: "ss" };
// "sorvagen" finds Sørvågen, "boguslaw" finds Bogusław.
export const fold = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[øłæđß]/g, (c) => PLAIN[c]);

export function buildModel(data) {
  const list = (k) => data[k] ?? [];
  const byId = (l) => new Map(l.map((x) => [x.id, x]));
  const people = byId(list("people")), places = byId(list("places")), docs = byId(list("documents")), photos = byId(list("photos"));
  const known = (ids) => [...new Set(ids ?? [])].filter((id) => people.has(id));

  const kids = new Map(), wed = new Map();
  const add = (map, k, v) => { if (!map.has(k)) map.set(k, []); if (!map.get(k).includes(v)) map.get(k).push(v); };
  for (const p of people.values()) {
    for (const x of known(p.parents)) add(kids, x, p.id);
    for (const x of known(p.spouses)) { add(wed, p.id, x); add(wed, x, p.id); }
  }
  const parentsOf = (id) => known(people.get(id)?.parents).filter((x) => x !== id);
  const born = (id) => yearOf(people.get(id)?.born?.date) ?? 9999;
  const childrenOf = (id) => [...(kids.get(id) ?? [])].sort((a, b) => born(a) - born(b));
  const spousesOf = (id) => wed.get(id) ?? [];
  // Related, but nobody knows how: [{ a, b, text }]. The two stand together in the tree, with the words between them.
  const loose = list("kin").filter((k) => people.has(k.a) && people.has(k.b)), looseTie = (a, b) => loose.find((k) => (k.a === a && k.b === b) || (k.a === b && k.b === a))?.text;
  const looseOf = (id) => loose.filter((k) => k.a === id || k.b === id).map((k) => (k.a === id ? k.b : k.a));
  // Husbands and wives, and anyone they had a child with.
  const partners = new Map([...people.keys()].map((id) => [id, [...spousesOf(id)]]));
  for (const id of people.keys()) { const [a, b] = parentsOf(id); if (b) { add(partners, a, b); add(partners, b, a); } }
  for (const k of loose) { add(partners, k.a, k.b); add(partners, k.b, k.a); }
  const siblingsOf = (id) => [...new Set(parentsOf(id).flatMap(childrenOf))].filter((x) => x !== id).sort((a, b) => born(a) - born(b));
  const nearOf = (id) => [...parentsOf(id), ...childrenOf(id), ...spousesOf(id), ...looseOf(id)];

  // Man or woman, for "mother" or "brother". The data lists the father first, then the mother.
  const votes = new Map();
  const vote = (id, n) => votes.set(id, (votes.get(id) ?? 0) + n);
  for (const p of people.values()) {
    if (p.parents?.length === 2) { vote(p.parents[0], 1); vote(p.parents[1], -1); }
    if (/(datter|dotter)\b/i.test(p.name)) vote(p.id, -5);
    if (p.sex) vote(p.id, p.sex === "m" ? 99 : -99);
  }
  // Otherwise by the first "he" or "she" in what is written about them, or by the one they married.
  for (const p of people.values()) if (!votes.get(p.id)) { const said = p.bio?.match(/\b(he|she)\b/i)?.[0].toLowerCase(); if (said) vote(p.id, said === "he" ? 1 : -1); }
  for (const p of people.values()) if (!votes.get(p.id)) { const o = spousesOf(p.id).find((x) => votes.get(x)); if (o) vote(p.id, votes.get(o) > 0 ? -1 : 1); }
  const say = (id, m, f, either) => { const v = votes.get(id) ?? 0; return v > 0 ? m : v < 0 ? f : either; };

  // The direct line: how many generations back each ancestor is, and which child leads home from them.
  const root = data.root, gen = new Map([[root, 0]]), childTo = new Map();
  for (const queue = [root]; queue.length;) {
    const id = queue.shift();
    for (const x of parentsOf(id)) if (!gen.has(x)) { gen.set(x, gen.get(id) + 1); childTo.set(x, id); queue.push(x); }
  }
  const upFrom = (id) => {
    const out = new Map([[id, 0]]);
    for (const queue = [id]; queue.length;) { const x = queue.shift(); for (const y of parentsOf(x)) if (!out.has(y)) { out.set(y, out.get(x) + 1); queue.push(y); } }
    return out;
  };

  // The four grandparents each head a side of the family, with its own colour everywhere on the page.
  const grands = parentsOf(root).flatMap(parentsOf);
  const sides = grands.map((id, i) => ({ id, n: i + 1, name: `${whose(first(people.get(id)))} side`, person: people.get(id) }));
  const side = new Map([[root, 0], ...parentsOf(root).map((x) => [x, 0]), ...siblingsOf(root).map((x) => [x, 0])]);
  sides.forEach((s) => side.set(s.id, s.n));
  for (const s of sides) for (const x of upFrom(s.id).keys()) if (!side.has(x)) side.set(x, s.n);
  for (const queue = [...side.keys()].filter((x) => side.get(x)); queue.length;) {
    const id = queue.shift();
    for (const x of nearOf(id)) if (!side.has(x)) { side.set(x, side.get(id)); queue.push(x); }
  }
  const sideOf = (id) => side.get(id) ?? 0;

  // The steps from someone to the root, by the shortest way through the family.
  const home = new Map([[root, null]]);
  for (const queue = [root]; queue.length;) {
    const id = queue.shift();
    for (const x of nearOf(id)) if (!home.has(x)) { home.set(x, id); queue.push(x); }
  }
  const pathHome = (id) => { const out = []; for (let x = id; x && people.has(x); x = home.get(x)) out.push(x); return out; };

  // A person's `maybe` ({ q, for, against, settle }) is a doubtful step. Everyone reached through it is a maybe too.
  const maybesOf = (id) => {
    const path = pathHome(id), out = path.filter((x) => people.get(x).maybe);
    return out;
  };
  const status = (p) => (maybesOf(p.id).length ? "maybe" : p.confidence === "documented" ? "documented" : p.confidence === "probable" ? "likely" : "family");

  // "great-grandfather", or "5 × great-grandmother" further back.
  function elder(n, id) {
    if (n === 1) return say(id, "father", "mother", "parent");
    const base = say(id, "grandfather", "grandmother", "grandparent");
    return n === 2 ? base : n < 5 ? "great-".repeat(n - 2) + base : `${n - 2} × great-${base}`;
  }
  function younger(n, id) {
    if (n === 1) return say(id, "son", "daughter", "child");
    const base = say(id, "grandson", "granddaughter", "grandchild");
    return n === 2 ? base : n < 5 ? "great-".repeat(n - 2) + base : `${n - 2} × great-${base}`;
  }
  const sib = (id) => say(id, "brother", "sister", "brother or sister");
  // What `id` is to `from`: "Erik's grandmother". Null when there is no short word for it.
  function kin(from, id) {
    if (from === id) return null;
    const name = whose(first(people.get(from))), up = upFrom(from);
    if (up.has(id)) return `${name} ${elder(up.get(id), id)}`;
    const down = upFrom(id);
    if (down.has(from)) return `${name} ${younger(down.get(from), id)}`;
    if (spousesOf(from).includes(id)) return `Married to ${first(people.get(from))}`;
    const s = siblingsOf(id).filter((x) => up.has(x)).sort((a, b) => up.get(a) - up.get(b))[0];
    if (s === undefined) return null;
    const n = up.get(s);
    if (n === 0) return `${name} ${sib(id)}`;
    const aunt = say(id, "uncle", "aunt", "uncle or aunt");
    return n === 1 ? `${name} ${aunt}` : n === 2 ? `${name} great-${aunt}` : `${name} ${n - 1} × great-${aunt}`;
  }
  // The plain-words line under a name: what they are to the grandparent on their side, and to the root.
  function relations(id) {
    const g = sides.find((s) => s.n === sideOf(id));
    const out = [g && kin(g.id, id), kin(root, id)].filter(Boolean);
    if (out.length) return out;
    const next = home.get(id), p = next && people.get(next);
    if (!p) return [];
    if (parentsOf(id).includes(next)) return [`${say(id, "Son", "Daughter", "Child")} of ${p.name}`];
    if (spousesOf(id).includes(next)) return [`Married to ${p.name}`];
    if (looseTie(id, next)) return [`${/perhaps/.test(looseTie(id, next)) ? "Perhaps related" : "Related"} to ${p.name}, but nobody knows how`];
    return [`${say(id, "Father", "Mother", "Parent")} of ${p.name}`];
  }
  // Labels for the cards around someone.
  const role = {
    parent: (id) => say(id, "Father", "Mother", "Parent"),
    grandparent: (id) => say(id, "Grandfather", "Grandmother", "Grandparent"),
    child: (id) => say(id, "Son", "Daughter", "Child"),
    spouse: (id) => say(id, "Husband", "Wife", "Married"),
    sibling: (id, of) => {
      const a = parentsOf(id), b = parentsOf(of), half = a.length > 1 && b.length > 1 && a.filter((x) => b.includes(x)).length === 1;
      return half ? say(id, "Half-brother", "Half-sister", "Half-sibling") : say(id, "Brother", "Sister", "Brother or sister");
    },
  };

  const life = (p) => {
    if (p.living) return "Living";
    const y = (s) => String(s).match(/\d{4}/)?.[0] ?? s, b = p.born?.date, d = p.died?.date;
    // "about" and "before" are part of the date: they say how sure it is.
    const b2 = b && (/about|before|after|c\./i.test(b) ? `${b.match(/about|before|after|c\./i)[0].toLowerCase()} ${y(b)}` : y(b));
    if (b && d) return `${b2}–${y(d)}`;
    if (b) return `Born ${b2}`;
    if (d) return `Died ${y(d)}`;
    return "Dates unknown";
  };
  const placeName = (id) => places.get(id)?.name ?? "";

  // Everything dated: written-out stories, births, deaths and records.
  const events = [];
  list("events").forEach((e, i) => events.push({ ...e, kind: "story", key: `e${i}`, people: e.people ?? [] }));
  for (const p of people.values()) {
    if (p.living) continue;
    if (p.born?.date || p.born?.place) events.push({ kind: "born", key: `b-${p.id}`, date: p.born.date, title: "Born", place: p.born.place, people: [p.id] });
    if (p.died?.date || p.died?.place) events.push({ kind: "died", key: `d-${p.id}`, date: p.died.date, title: "Died", place: p.died.place, people: [p.id] });
  }
  for (const d of docs.values()) events.push({ kind: "record", key: `r-${d.id}`, date: d.date, title: d.title, place: d.place, people: d.people ?? [], there: d.there, doc: d });
  const rank = { born: 0, story: 1, record: 1, died: 2 };
  for (const e of events) e.year = yearOf(e.date);
  events.sort((a, b) => when(a.date) - when(b.date) || rank[a.kind] - rank[b.kind]);
  // The year two people married, from the record of their wedding. A record without a list of who was there names
  // the couple first and their fathers after.
  const weddings = events.filter((e) => e.year && /wedding|marri/i.test(e.title ?? "") && e.kind !== "born" && e.kind !== "died");
  const wedding = (a, b) => (weddings.find((e) => { const l = e.there ?? e.people.slice(0, 2); return l.includes(a) && l.includes(b); })?.year ?? null);
  // Someone's own events. Being named in a record (as a father, say) is not the same as being there.
  const eventsOf = (id) => events.filter((e) => e.people.includes(id)).map((e) => ({ ...e, present: !e.there || e.there.includes(id) }))
    .sort((a, b) => (a.kind === "born" ? -1 : b.kind === "born" ? 1 : 0) || (a.kind === "died" ? 1 : b.kind === "died" ? -1 : 0));

  // Where each person was, by the dated events: the stops of their life, in order.
  const tracks = new Map();
  for (const p of people.values()) {
    const stops = [];
    for (const e of eventsOf(p.id)) {
      if (!e.year || !e.present || places.get(e.place)?.lat == null) continue;
      const last = stops.at(-1);
      if (last?.place === e.place) { last.to = e.year; last.events.push(e); last.maybe &&= !!e.maybe; } else stops.push({ place: e.place, year: e.year, to: e.year, events: [e], maybe: !!e.maybe });
    }
    if (stops.length) tracks.set(p.id, stops);
  }
  // The years someone is known to have been alive: birth to death, or to the last record that has them in it.
  const span = (id) => {
    const p = people.get(id);
    if (p.living) return null;
    const own = eventsOf(id).filter((e) => e.present && e.year).map((e) => e.year), b = yearOf(p.born?.date), d = yearOf(p.died?.date);
    if (!own.length) return null;
    return [b ?? Math.min(...own), d ?? Math.max(...own)];
  };
  const spans = new Map([...people.keys()].map((id) => [id, span(id)]));
  const whereIn = (id, year) => (tracks.get(id) ?? []).findLast((x) => x.year <= year)?.place;

  const linked = (placeId) => {
    const ids = new Set(events.filter((e) => e.place === placeId).flatMap((e) => e.people));
    for (const p of people.values()) if (p.places?.includes(placeId)) ids.add(p.id);
    for (const f of photos.values()) if (f.place === placeId) f.people?.forEach((x) => ids.add(x));
    return known([...ids]);
  };
  const folk = new Map([...places.keys()].map((id) => [id, linked(id)]));

  // A picture with people is of them or theirs; the rest show a place.
  const ofPeople = (f) => known(f.people).length > 0;
  const photosOf = (place) => [...photos.values()].filter((f) => f.place === place);
  const picturesOf = (id) => [...photos.values()].filter((f) => f.people?.includes(id));
  // Only a picture of this one person, named after them, is used as their face.
  const faceOf = (p) => picturesOf(p.id).find((f) => f.portrait || (f.portrait !== false && f.people.length === 1 && fold(f.title ?? "").includes(fold(p.name.split(" ").at(-1))) && fold(f.title ?? "").includes(fold(first(p)))));
  // Pictures of a place, those from the given years first, then the oldest; present-day ones last.
  const ranked = (place, range) => {
    const off = (f) => { const y = yearOf(f.year); return y == null ? 500 : range ? Math.max(0, range[0] - y, y - range[1]) : 0; };
    return photosOf(place).sort((a, b) => !!a.modern - !!b.modern || off(a) - off(b) || (yearOf(a.year) ?? 9999) - (yearOf(b.year) ?? 9999));
  };

  return {
    data, root, people, places, docs, photos, questions: list("questions"), threads: list("threads"), events, sides, gen, tracks, folk, spans,
    parentsOf, childrenOf, spousesOf, siblingsOf, wedding, partnersOf: (id) => partners.get(id), looseTie, looseOf, bornIn: born, upFrom, sideOf, pathHome, childTo, maybesOf, status, kin, relations, role, life, placeName,
    eventsOf, whereIn, ofPeople, photosOf, picturesOf, faceOf, ranked, known,
    docsOf: (id) => [...docs.values()].filter((d) => d.people?.includes(id)),
    threadsOf: (id) => list("threads").filter((t) => t.about === id),
    questionsOf: (id) => list("questions").filter((q) => q.about === id),
  };
}

// The same family with only the direct line in it: the one the chart starts from, and their ancestors.
export function directLine(m) {
  const only = (ids) => ids.filter((id) => m.gen.has(id));
  const narrowed = Object.fromEntries(["parentsOf", "childrenOf", "spousesOf", "siblingsOf", "partnersOf"].map((k) => [k, (id) => only(m[k](id))]));
  return { ...m, ...narrowed, people: new Map([...m.people].filter(([id]) => m.gen.has(id))) };
}
