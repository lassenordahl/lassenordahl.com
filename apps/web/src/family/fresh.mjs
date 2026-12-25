// What is new since this device last had the page open: which people, family links, records, pictures and stories
// have not been looked at yet. Only hashes are kept, never a name or an id, because the family's data is behind a
// password. No page code here, so it can be tested with a made-up family.
//
// Everything has a token: "person:nils", "link:johan>nils" (a child and a parent), "wed:a+b", "kin:a+b"
// (related, not known how), "doc:r1", "photo:p1", "story:e12". All but stories have an id that lasts, so a corrected text is not news. Stories have none: see below.
import { t, tr } from "./lang.mjs";
import { yearOf } from "./model.mjs";

// 32 bits in seven letters (FNV-1a with a last stir).
export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h ^= h >>> 13;
  return (h >>> 0).toString(36).padStart(7, "0");
}
export const pack = (known) => `1${[...known].join("")}`;
// Null when there is nothing there, or nothing we can read: that is a first visit.
export const unpack = (s) => (typeof s === "string" && /^1([0-9a-z]{7})+$/.test(s) ? new Set(s.slice(1).match(/.{7}/g)) : null);

const pair = (kind, a, b) => `${kind}:${[a, b].sort().join("+")}`;
const linksOf = (m, id) => [...m.parentsOf(id).map((x) => `link:${id}>${x}`), ...m.childrenOf(id).map((x) => `link:${x}>${id}`), ...m.spousesOf(id).map((x) => pair("wed", id, x)), ...m.looseOf(id).map((x) => pair("kin", id, x))];
export const linkOf = (m, a, b) => (m.parentsOf(a).includes(b) ? `link:${a}>${b}` : m.parentsOf(b).includes(a) ? `link:${b}>${a}` : pair(m.spousesOf(a).includes(b) ? "wed" : "kin", a, b));
// Stories that can be reached from somewhere on the page.
const stories = (m) => m.events.filter((e) => e.kind === "story" && (m.known(e.people).length || m.places.has(e.place)));
const plain = (m) => [...new Set([...[...m.people.keys()].flatMap((id) => [`person:${id}`, ...linksOf(m, id)]), ...[...m.docs.keys()].map((id) => `doc:${id}`), ...[...m.photos.keys()].map((id) => `photo:${id}`)])];

// A story is known by whose it is with its title, and by whose it is with its year and place. When one of the two is
// changed the other still tells that it is the same story. How many share a key is kept too.
const keysOf = (e) => { const who = e.people[0] ?? `at ${e.place}`; return [`title:${who}:${e.title}`, `when:${who}:${yearOf(e.date)}:${e.place}`]; };
const exact = (e) => keysOf(e).join("|");
function storyHashes(list) {
  const n = new Map(), out = [];
  for (const e of list) { out.push(hash(exact(e))); for (const k of keysOf(e)) { n.set(k, (n.get(k) ?? 0) + 1); out.push(hash(`${k}#${n.get(k)}`)); } }
  return out;
}
function newStories(m, known) {
  const all = stories(m), rest = all.filter((e) => !known.has(hash(exact(e)))), left = new Map();
  for (const e of all) for (const k of keysOf(e)) if (!left.has(k)) { let n = 0; while (known.has(hash(`${k}#${n + 1}`))) n++; left.set(k, n); }
  const take = (e) => { for (const k of keysOf(e)) left.set(k, left.get(k) - 1); };
  for (const e of all) if (!rest.includes(e)) take(e);
  return [0, 1].reduce((l, i) => l.filter((e) => { const same = left.get(keysOf(e)[i]) > 0; if (same) take(e); return !same; }), rest);
}

// The tokens of everything that is not known yet. On a first visit that is nothing.
export function newsIn(m, known) {
  if (!known) return new Set();
  return new Set([...plain(m).filter((t) => !known.has(hash(t))), ...newStories(m, known).map((e) => `story:${e.key}`)]);
}
// What to keep: all that was known, and all that is here now and is not news. Nothing is ever forgotten, so somebody
// who drops out of the data for a while does not come back as new.
export function knownAfter(m, known, news) {
  return new Set([...(known ?? []), ...plain(m).filter((t) => !news.has(t)).map(hash), ...storyHashes(stories(m).filter((e) => !news.has(`story:${e.key}`)))]);
}

const itemsOf = (m, id) => [...m.docsOf(id).map((d) => `doc:${d.id}`), ...m.picturesOf(id).map((f) => `photo:${f.id}`), ...stories(m).filter((e) => e.people.includes(id)).map((e) => `story:${e.key}`)];
// Opening the page of someone new is seeing all of it.
export const wholeOf = (m, id) => [`person:${id}`, ...linksOf(m, id), ...itemsOf(m, id)];

const and = (l) => (l.length < 2 ? l.join("") : t("{list} and {last}", { list: l.slice(0, -1).join(", "), last: l.at(-1) }));
const SOME = {
  person: (n) => (n === 1 ? t("{n} person", { n }) : t("{n} people", { n })), link: (n) => (n === 1 ? t("{n} family link", { n }) : t("{n} family links", { n })),
  doc: (n) => (n === 1 ? t("{n} record", { n }) : t("{n} records", { n })), photo: (n) => (n === 1 ? t("{n} picture", { n }) : t("{n} pictures", { n })), story: (n) => (n === 1 ? t("{n} story", { n }) : t("{n} stories", { n })),
};
const counts = (l) => ["doc", "photo", "story"].map((k) => [l.filter((x) => x.startsWith(`${k}:`)).length, k]).filter(([n]) => n).map(([n, k]) => SOME[k](n));

// The news in plain words: { total, family, items }. Each line is { key, title, sub, maybe, person | place | look }.
// New people are gathered by the one we knew before that they hang on to, so hundreds become a few lines.
export function digest(m, news) {
  const name = (id) => m.people.get(id).name, ids = [...news].map((t) => [t.slice(0, t.indexOf(":")), t.slice(t.indexOf(":") + 1)]);
  const of = (kind) => ids.filter(([k]) => k === kind).map(([, id]) => id), fresh = new Set(of("person")), family = [], near = (id) => m.pathHome(id).length;
  const names = (l) => (l.length > 3 ? and([...l.slice(0, 2).map(name), t("{n} more", { n: l.length - 2 })]) : and(l.map(name)));
  const maybes = (l) => l.filter((id) => m.maybesOf(id).length).length;

  const groups = new Map();
  for (const id of fresh) {
    const on = m.pathHome(id).find((x) => !fresh.has(x)) ?? null, up = !!on && m.upFrom(on).has(id), k = `${up}:${on}`;
    if (!groups.has(k)) groups.set(k, { on, up, l: [] });
    groups.get(k).l.push(id);
  }
  for (const [k, { on, up, l }] of groups) {
    l.sort((a, b) => near(a) - near(b) || m.bornIn(a) - m.bornIn(b));
    const doubt = maybes(l), one = on && l.length === 1 && m.relation(l[0]);
    // One is told by what they are to the root. More are the root's ancestors or relatives, with who they lead through.
    const v = on && { n: l.length, whose: m.rootName, name: name(on) };
    const [what, many] = !on ? [t("Not joined to the rest yet"), t("{n} people not joined to the rest yet", { n: l.length })]
      : up && m.gen.has(on) ? [t("{whose} ancestors, through {name}", v), t("{n} of {whose} ancestors, through {name}", v)]
      : [t("{whose} relatives, through {name}", v), t("{n} of {whose} relatives, through {name}", v)];
    const oldest = Math.min(...l.map(m.bornIn));
    family.push({
      key: k, person: l[0], maybe: doubt === l.length, order: up && m.gen.has(l[0]) ? 0 : up ? 2 : 4, size: l.length,
      title: l.length > 2 ? many : names(l),
      sub: [l.length > 2 ? names(l) : one || what, up && l.length > 2 && oldest < 9999 && t("back to {year}", { year: oldest }), doubt > 0 && doubt < l.length && t("{n} of them only maybe", { n: doubt })].filter(Boolean).join(", "),
    });
  }
  // Links between two who were both here before.
  const joined = new Map();
  for (const x of of("link")) { const [kid, up] = x.split(">"); if (!fresh.has(kid) && !fresh.has(up)) joined.set(kid, [...(joined.get(kid) ?? []), up]); }
  for (const [kid, l] of joined) family.push({ key: `link:${kid}`, person: kid, maybe: maybes([kid, ...l]) > 0, order: m.gen.has(kid) ? 1 : 3, size: l.length, title: names(l), sub: l.length > 1 ? t("Now shown as the parents of {name}", { name: name(kid) }) : t("Now shown as the {parent} of {name}", { parent: m.role.parent(l[0]).toLowerCase(), name: name(kid) }) });
  for (const [kind, says] of [["wed", t("Now shown as married")], ["kin", t("Now shown as related, but nobody knows how")]]) for (const x of of(kind)) { const l = x.split("+"); if (!l.some((id) => fresh.has(id))) family.push({ key: `${kind}:${x}`, person: l[0], maybe: maybes(l) > 0, order: 3, size: 1, title: names(l), sub: says }); }
  family.sort((a, b) => a.order - b.order || b.size - a.size || near(a.person) - near(b.person));

  // What there is to read and look at, by who it is about. What is about someone new comes with them.
  const about = new Map(), items = [], story = new Map(m.events.map((e) => [e.key, e]));
  for (const [k, id] of ids) {
    const x = k === "doc" ? m.docs.get(id) : k === "photo" ? m.photos.get(id) : k === "story" ? story.get(id) : null;
    if (!x) continue;
    const folk = m.known(x.people);
    if (folk.some((p) => fresh.has(p))) continue;
    const to = folk.length ? `person:${folk[0]}` : m.places.has(x.place) ? `place:${x.place}` : `look:${id}`;
    if (!about.has(to)) about.set(to, []);
    about.get(to).push([`${k}:${id}`, x]);
  }
  for (const [to, l] of about) {
    const kind = to.slice(0, to.indexOf(":")), id = to.slice(kind.length + 1), who = kind === "person" ? name(id) : kind === "place" ? m.placeName(id) : "", what = and(counts(l.map(([x]) => x)));
    const alone = l.length === 1 && tr(l[0][1].title);
    items.push({ key: to, [kind]: id, size: l.length, order: kind !== "person" ? 2 : m.gen.has(id) ? 0 : 1, title: alone || who || what, sub: alone ? [{ doc: t("Record"), photo: t("Picture"), story: t("Story") }[l[0][0].split(":")[0]], who].filter(Boolean).join(", ") : what });
  }
  items.sort((a, b) => a.order - b.order || b.size - a.size);
  const links = family.filter((x) => /^(link|wed|kin):/.test(x.key)).reduce((n, x) => n + x.size, 0);
  const total = and([fresh.size && SOME.person(fresh.size), links && SOME.link(links), ...counts([...news])].filter(Boolean));
  return { total, family, items };
}
