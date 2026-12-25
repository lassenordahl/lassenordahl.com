// Where everyone stands on the one chart. It is read from left to right, a column for each generation: the youngest on
// the left, then their parents, their grandparents and so on. No page code here, so it can be tested.
//
// Two things have to be plain at a glance. People who married are one block: their boxes touch, with a strip between
// them that says so. Brothers and sisters hang on one bracket, which starts at their parents' strip. So a block is
// everyone joined by marriage (someone married twice stands between the two), and the chart is made of blocks.
//
// Gives { nodes: Map(id -> { x, y, w, h, col, first, last }), ties, families, cols: [{ x, name }], blocks, step, W, H }.
// A tie is the strip { x, y, w, h, a, b, text }. A family is a bracket { from, kids, port, x, lines }: `from` are the
// parents we know, `lines` the corners of the way from each child to them.

import { kinWords, t, tr } from "./lang.mjs";

const LINE = 17, STRIP = 17, KIN = 9, HALF = 18, APART = 30, EDGE = 14;
export const LANE = 9; // between two uprights side by side
const guess = (word) => word.length * 7.3; // how wide a word is, unless the page can measure it

// What a box says besides the name and the years.
export const remarkOf = (m, id) => [m.sides.find((s) => s.id === id)?.name, m.maybesOf(id).length > 0 && t("Maybe")].filter(Boolean).join(", ");

export function layout(m, { fs = 1, measure = guess } = {}) {
  const w = 160 * fs, strip = STRIP * fs;
  // A box is as tall as its name needs, with a line for the years and one more for a remark.
  const tall = (id) => {
    let lines = 1, at = 0;
    for (const word of m.people.get(id).name.split(" ")) { const l = measure(word); if (at && at + 4 + l > w / fs - 20) { lines++; at = l; } else at += (at ? 4 : 0) + l; }
    return Math.round((lines * LINE + 16 + (remarkOf(m, id) ? 16 : 0) + 10) * fs);
  };

  const { blocks, blockOf } = marry(m, tall, strip), cols = generations(m, blocks, blockOf);
  const edges = connect(m, blocks, blockOf, cols);
  order(m, blocks, blockOf, cols, edges);
  gather(cols, edges, fs);

  const left = Math.min(...cols.keys()), right = Math.max(...cols.keys()), pad = 40 * fs;
  const top = Math.min(...[...cols.values()].flat().map((b) => b.y)), nodes = new Map(), ties = [];
  for (const b of [...cols.values()].flat()) b.y += pad - top;
  const { families, xs } = route(edges, left, right, w, pad, fs);
  for (const b of blocks) {
    b.x = xs.get(b.col); b.w = w;
    b.ids.forEach((id, i) => nodes.set(id, { x: b.x, y: b.y + b.at[i], w, h: b.hs[i], col: b.col - left, first: !i, last: i === b.ids.length - 1 }));
    b.ties.forEach((t, i) => ties.push({ ...t, x: b.x, y: b.y + b.at[i] + b.hs[i], w, h: strip }));
  }
  const root = m.people.get(m.root).name.split(" ")[0];
  const name = (c) => (c > 0 ? kinWords().generation(c) : c === 0 ? root : c === -1 ? t("Children") : "");
  return {
    nodes, ties, families, blocks: blocks.map(({ ids, x, y, h }) => ({ ids, x, y, w, h })),
    cols: Array.from({ length: right - left + 1 }, (_, i) => ({ x: xs.get(i + left), name: name(i + left) })),
    w, W: xs.get(right) + w + pad, H: Math.max(...blocks.map((b) => b.y + b.h)) + pad,
  };
}

// The blocks: everyone joined by marriage, or by a child, in an order where partners are neighbours.
function marry(m, tall, strip) {
  const blocks = [], blockOf = new Map(), partners = (id) => m.partnersOf(id);
  for (const start of [...m.gen.keys(), ...m.people.keys()]) {
    if (blockOf.has(start)) continue;
    const all = [start];
    for (const id of all) for (const x of partners(id)) if (!all.includes(x)) all.push(x);
    // Begin at an end of the chain. The father comes first where there is a choice.
    const ends = all.filter((id) => partners(id).length < 2), man = m.isMan;
    const ids = [], ties = [], visit = (id, from) => {
      if (ids.includes(id)) return;
      const prev = ids.at(-1);
      ids.push(id);
      if (from) ties.push({ a: from, b: id, next: prev === from });
      const l = partners(id).filter((x) => !ids.includes(x));
      // The way on through a chain goes last, so that the rest stay beside the one they married.
      for (const x of l.sort((a, b) => partners(a).length - partners(b).length || (m.wedding(id, a) ?? 9999) - (m.wedding(id, b) ?? 9999))) visit(x, id);
    };
    visit(ends.find(man) ?? ends[0] ?? start);
    const block = { ids, ties, born: new Map(), hs: ids.map(tall) };
    set(block, m, strip);
    blocks.push(block);
    for (const id of ids) blockOf.set(id, block);
  }
  return { blocks, blockOf };
}

function set(b, m, strip) {
  let y = 0;
  b.strip = strip;
  b.at = b.hs.map((h, i) => { const at = y; y += h + (i < b.hs.length - 1 ? strip : 0); return at; });
  b.h = y;
  for (const e of b.ties) {
    const year = m.wedding(e.a, e.b), wed = m.spousesOf(e.a).includes(e.b), name = m.people.get(e.a).name.split(" ")[0], loose = tr(m.looseTie(e.a, e.b));
    e.text = loose ? (e.next ? loose : `${name}: ${loose}`) : !wed ? (e.next ? t("and") : t("and {name}", { name })) : [e.next ? t("married") : t("{name} also married", { name }), year].filter(Boolean).join(" ");
  }
}
// Upside down, when that uncrosses its lines.
function flip(b, m) { b.ids.reverse(); b.hs.reverse(); b.ties.reverse(); set(b, m, b.strip); }

const midOf = (b, id) => { const i = b.ids.indexOf(id); return b.at[i] + b.hs[i] / 2; };
// Where a couple's bracket starts: the middle of the strip between them, or of the one parent we know.
const portOf = (b, parents) => {
  if (parents.length < 2) return midOf(b, parents[0]);
  const i = b.ties.findIndex((t) => parents.includes(t.a) && parents.includes(t.b));
  return i < 0 ? midOf(b, parents[0]) : b.at[i] + b.hs[i] + b.strip / 2;
};

// A column for each block. Parents always stand at least one column to the right of their children. The direct line stays
// in the column of its generation, so that the head of the column is true of them: when a relative by marriage would push
// them on, that relative and their children go to the left instead. `most` is how far right a block may stand.
function generations(m, blocks, blockOf) {
  const near = (b) => b.ids.flatMap((id) => [...m.parentsOf(id).map((x) => [blockOf.get(x), 1]), ...m.childrenOf(id).map((x) => [blockOf.get(x), -1])]);
  for (const id of m.gen.keys()) { const b = blockOf.get(id); b.col ??= m.gen.get(id); b.most = b.col; b.fixed = true; }
  const spread = (queue) => { for (const b of queue) for (const [o, d] of near(b)) if (o.col === undefined) { o.col = b.col + d; queue.push(o); } };
  spread(blocks.filter((b) => b.col !== undefined));
  for (const b of blocks) if (b.col === undefined) { b.col = 0; b.loose = true; spread([b]); }
  for (let turn = 0, again = true; again && turn < 40; turn++) {
    again = false;
    for (const b of blocks) for (const [o, d] of near(b)) if (d > 0 && o !== b && !b.fixed && (o.most ?? Infinity) - 1 < (b.most ?? Infinity)) { b.most = o.most - 1; again = true; }
  }
  for (const b of blocks) b.col = Math.min(b.col, b.most ?? Infinity);
  for (let turn = 0, again = true; again && turn < 40; turn++) {
    again = false;
    for (const b of blocks) for (const [o, d] of near(b)) if (d > 0 && o !== b && o.col <= b.col) { o.col = b.col + 1; again = true; }
  }
  const cols = new Map();
  for (const b of blocks) if (!cols.has(b.col)) cols.set(b.col, []);
  for (let c = Math.min(...cols.keys()); c < Math.max(...cols.keys()); c++) if (!cols.has(c)) cols.set(c, []);
  return cols;
}

// The lines between blocks: from a child (or a bend, where a line passes a column) to its parents (or the next bend).
function connect(m, blocks, blockOf, cols) {
  const edges = [];
  for (const b of blocks) { b.up = []; b.down = []; }
  const link = (e) => { edges.push(e); e.c.up.push(e); e.p.down.push(e); };
  for (const b of blocks) for (const id of b.ids) {
    const parents = m.parentsOf(id), p = blockOf.get(parents[0]);
    if (!p || p.col <= b.col) continue;
    let from = b, kid = id;
    for (let c = b.col + 1; c < p.col; c++) {
      const bend = { bend: true, ids: [], h: 0, col: c, up: [], down: [], id };
      cols.get(c).push(bend);
      link({ c: from, kid, p: bend, parents: null, fam: `${id}>${c}`, id });
      from = bend; kid = null;
    }
    link({ c: from, kid, p, parents, fam: [...parents].sort().join("+"), id });
  }
  for (const e of edges) {
    e.low = () => (e.kid ? midOf(e.c, e.kid) : 0);
    e.high = () => (e.parents ? portOf(e.p, e.parents) : 0);
    e.born = m.bornIn(e.id);
  }
  return edges;
}

// The order down each column: first laid out from the root, the father's family upwards and the mother's downwards,
// then every block is tried in every place of its column, for the fewest crossed lines, brothers and sisters
// together, and the eldest first.
function order(m, blocks, blockOf, cols, edges) {
  const seen = new Set(), lists = new Map([...cols.keys()].map((c) => [c, []]));
  const walk = (b, way) => {
    if (seen.has(b)) return;
    seen.add(b);
    lists.get(b.col)[way < 0 ? "unshift" : "push"](b);
    const kids = b.down.map((e) => e).sort((x, y) => (x.born - y.born) * way), ups = [...b.up].sort((x, y) => (x.low() - y.low()) * way);
    for (const e of kids) walk(e.c, way);
    for (const e of ups) walk(e.p, ups.length > 1 && blockOf.get(m.root) === b || b.ids.some((id) => m.gen.get(id) === 1) ? (e.low() < b.h / 2 ? -1 : 1) : way);
  };
  walk(blockOf.get(m.root), 1);
  for (const b of blocks) walk(b, 1);
  for (const [c, l] of lists) { cols.set(c, l); l.forEach((b, i) => { b.i = i; }); }

  // How much worse it is to have u above v than not to care: crossed lines, and a younger child above an elder one.
  const crossed = (a, b, end, at) => {
    let n = 0;
    for (const x of a) for (const y of b) if (x.fam !== y.fam) { const d = x[end].i - y[end].i || x[at]() - y[at](); if (d > 0) n++; }
    return n;
  };
  const cost = (u, v) => {
    let n = 3 * (crossed(u.up, v.up, "p", "high") + crossed(u.down, v.down, "c", "low"));
    for (const x of u.up) for (const y of v.up) if (x.fam === y.fam && x.born > y.born) n += 2;
    return n;
  };
  const groups = new Map();
  for (const e of edges) { if (!groups.has(e.fam)) groups.set(e.fam, []); groups.get(e.fam).push(e.c); }
  // Strangers among brothers and sisters: is there one of them on either side?
  const split = (u, v) => {
    let n = 0;
    const sides = (b, not) => { for (const e of b.up) { const g = groups.get(e.fam); if (g.length < 2 || g.includes(not)) continue; let up = 0, down = 0; for (const o of g) if (o !== b) { if (o.i < b.i) up = 1; else down = 1; } n += b === u ? up - down : down - up; } };
    sides(u, v); sides(v, u);
    return n;
  };
  const swap = (l, i) => { const u = l[i], v = l[i + 1]; l[i] = v; l[i + 1] = u; v.i = i; u.i = i + 1; };
  const all = [...cols.keys()].sort((a, b) => a - b);
  for (let turn = 0, better = true; better && turn < 10; turn++) {
    better = false;
    for (const c of turn % 2 ? all : [...all].reverse()) {
      const l = cols.get(c);
      for (const b of [...l]) {
        const from = b.i;
        let sum = 0, best = 0, to = from;
        while (b.i < l.length - 1) { const v = l[b.i + 1]; sum += cost(v, b) - cost(b, v) + split(b, v); swap(l, b.i); if (sum < best) { best = sum; to = b.i; } }
        while (b.i > from) swap(l, b.i - 1);
        sum = 0;
        while (b.i > 0) { const v = l[b.i - 1]; sum += cost(b, v) - cost(v, b) - split(v, b); swap(l, b.i - 1); if (sum < best) { best = sum; to = b.i; } }
        while (b.i < to) swap(l, b.i);
        while (b.i > to) swap(l, b.i - 1);
        if (best < 0) better = true;
        if (b.ids.length > 1) {
          const own = () => { let n = 0; for (const [es, end, at, mine] of [[b.up, "p", "high", "low"], [b.down, "c", "low", "high"]]) for (const x of es) for (const y of es) if (x.fam !== y.fam && x[mine]() < y[mine]() && (x[end].i - y[end].i || x[at]() - y[at]()) > 0) n++; return n; };
          const was = own();
          if (was) { flip(b, m); if (own() >= was) flip(b, m); else better = true; }
        }
      }
    }
  }
}

const PULL = .3; // towards a parent, against 1 towards a child: the first generations stay close together

// The heights: everyone is pulled towards their relatives, over and over, keeping the order and the room between.
function gather(cols, edges, fs) {
  const room = (a, b) => {
    if (a.bend || b.bend) return (a.bend && b.bend ? KIN : HALF) * fs;
    let share = 0;
    for (const x of a.up) for (const y of b.up) share = Math.max(share, x.fam === y.fam ? 2 : x.parents && y.parents && x.parents.some((p) => y.parents.includes(p)) ? 1 : 0);
    return (share === 2 ? KIN : share ? HALF : APART) * fs;
  };
  const rows = [...cols.values()].map((l) => { let at = 0; return { l, off: l.map((b, i) => { if (i) at += l[i - 1].h + (b.loose && !b.up.length ? 2 : 1) * room(l[i - 1], b); return at; }) }; });
  for (const { l, off } of rows) l.forEach((b, i) => { b.y = off[i] - off.at(-1) / 2; });
  for (let turn = 0; turn < 300; turn++) for (const { l, off } of turn % 2 ? rows : [...rows].reverse()) {
    // Nearest heights to the wanted ones that stay in order: neighbours who would collide settle on their average.
    const runs = [];
    l.forEach((b, i) => {
      let sum = 0, weight = 0;
      for (const e of b.up) { const k = b.bend || e.p.bend ? 1 : PULL; sum += (e.p.y + e.high() - e.low()) * k; weight += k; }
      for (const e of b.down) { sum += e.c.y + e.low() - e.high(); weight++; }
      let run = { sum: ((weight ? sum / weight : b.y) - off[i]) * (weight || .1), weight: weight || .1, n: 1 };
      while (runs.length && runs.at(-1).sum / runs.at(-1).weight >= run.sum / run.weight) { const r = runs.pop(); run = { sum: r.sum + run.sum, weight: r.weight + run.weight, n: r.n + run.n }; }
      runs.push(run);
    });
    let i = 0;
    for (const r of runs) for (let k = 0; k < r.n; k++, i++) l[i].y = r.sum / r.weight + off[i];
  }
  for (const { l } of rows) for (const b of l) b.y = Math.round(b.y);
  // A line that is almost straight is made straight, where there is room.
  for (const e of edges) {
    const d = e.c.y + e.low() - e.p.y - e.high();
    if (!d || Math.abs(d) > 14 * fs) continue;
    for (const [b, by] of [[e.p, d], [e.c, -d]]) {
      const l = cols.get(b.col), a = l[b.i - 1], z = l[b.i + 1];
      if ((!a || b.y + by >= a.y + a.h + room(a, b)) && (!z || b.y + by + b.h + room(b, z) <= z.y) && ![...b.up, ...b.down].some((o) => o !== e && o.straight)) { b.y += by; e.straight = true; break; }
    }
  }
}

// The brackets. Each has its own upright in the space between two columns, and the space is as wide as they need.
function route(edges, left, right, w, pad, fs) {
  const fams = new Map();
  for (const e of edges) { const k = `${e.p.col}:${e.fam}`; if (!fams.has(k)) fams.set(k, { p: e.p, gap: e.c.col, col: e.p.col, port: e.p.y + e.high(), from: e.parents, kids: [] }); fams.get(k).kids.push({ id: e.id, kid: e.kid, y: e.c.y + e.low() }); }
  const xs = new Map([[left, pad]]), all = [...fams.values()];
  for (const f of all) { const ys = [f.port, ...f.kids.map((k) => k.y)]; f.top = Math.min(...ys); f.end = Math.max(...ys); f.flat = f.end - f.top < .5; }
  for (let c = left; c < right; c++) {
    const l = all.filter((f) => f.gap === c), meet = (a, b) => a.top <= b.end + 6 * fs && b.top <= a.end + 6 * fs, inside = (y, f) => y >= f.top - 1 && y <= f.end + 1;
    // Lines crossed when a's upright is to the left of b's. Worst is a line of the one running on top of the other's.
    const cross = (a, b) => (inside(a.port, b) ? 1 : 0) + b.kids.filter((k) => inside(k.y, a)).length + 6 * b.kids.filter((k) => Math.abs(k.y - a.port) < 5 * fs).length;
    const bends = l.filter((f) => !f.flat);
    for (const f of bends) { f.score = 0; f.met = bends.filter((o) => o !== f && meet(f, o)); for (const o of f.met) f.score += cross(f, o) - cross(o, f); }
    bends.sort((a, b) => a.score - b.score || a.top - b.top);
    let lanes = 0;
    for (const f of bends) { const used = new Set(f.met.map((o) => o.lane)); f.lane = 0; while (used.has(f.lane) || f.met.some((o) => o.lane > f.lane && cross(o, f) > cross(f, o))) f.lane++; lanes = Math.max(lanes, f.lane + 1); }
    const wide = Math.max(46, EDGE * 2 + 8 + (lanes - 1) * LANE) * fs, x0 = xs.get(c) + w, spare = (wide - (lanes - 1) * LANE * fs) / 2;
    for (const f of l) f.x = x0 + (f.flat ? wide / 2 : spare + f.lane * LANE * fs);
    xs.set(c + 1, x0 + wide);
  }
  // A line that passes a column goes straight through it, to where the next bracket starts.
  const families = all.map((f) => {
    const x1 = xs.get(f.gap + 1);
    return { from: f.from, port: f.port, x: f.x, x1, top: f.top, end: f.end, kids: f.kids.map((k) => ({ id: k.id, y: k.y, x: k.kid ? xs.get(f.gap) + w : xs.get(f.gap) })) };
  });
  return { families, xs };
}

// People who stand too far apart to be seen together, in parts that fit in a view of w by h: the largest part first.
export function partsOf(nodes, w, h) {
  const out = [];
  for (let rest = nodes; rest.length;) {
    let best = [];
    for (const x of new Set(rest.map((n) => n.x))) for (const { y } of rest) {
      const l = rest.filter((n) => n.x >= x && n.x + n.w <= x + w && n.y >= y && n.y + n.h <= y + h);
      if (l.length > best.length) best = l;
    }
    if (!best.length) best = [rest[0]];
    out.push(best);
    rest = rest.filter((n) => !best.includes(n));
  }
  return out;
}
