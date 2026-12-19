// Which poses can flow into which, what it costs, how long it takes, and the
// named cycles that run through the graph.
import { distance, mirrorKey, reach } from "./library.mjs";
import { TURN } from "./tags.mjs";

// Named sequences: [pose key, seconds to the next key]. A key ending in "m" is
// the mirror image, "s" the symmetrised copy. Repeating a key holds it.
export const CYCLES = {
  gs: {
    label: "GS turns",
    about: "Ligety. Flat-ski transition, edge set, full angulation, release past the gate, then the same mirrored. 1.4 s edge to edge.",
    loop: true,
    steps: [["15s", 0.3], ["18m", 0.4], ["16", 0.4], ["20", 0.3], ["15s", 0.3], ["18", 0.4], ["16m", 0.4], ["20m", 0.3]],
  },
  powder: {
    label: "Powder turns",
    about: "Eder. Tall and light, sink low and forward, the deep turn, out through the back seat, up again. 1.1 s a turn.",
    loop: true,
    steps: [["07s", 0.25], ["05", 0.3], ["02", 0.3], ["06", 0.25], ["07s", 0.25], ["05m", 0.3], ["02m", 0.3], ["06m", 0.25]],
  },
  freeride: {
    label: "Freeride turns",
    about: "Eder. Linked turns with no pause between: carve entry, steep-trees apex, tall release into the other edge.",
    loop: true,
    steps: [["09m", 0.35], ["43", 0.4], ["37", 0.35], ["09", 0.35], ["43m", 0.4], ["37m", 0.35]],
  },
  skate: {
    label: "Skating",
    about: "Ligety's skate out of the start, each side, gliding through a tall stance between pushes.",
    loop: true,
    steps: [["24", 0.45], ["41s", 0.35], ["24m", 0.45], ["41s", 0.35]],
  },
  start: {
    label: "Start",
    about: "Standing, the pole push, three skates and down into a tuck.",
    loop: false,
    steps: [["49", 0.6], ["23", 0.5], ["24", 0.45], ["41s", 0.3], ["24m", 0.45], ["41s", 0.3], ["24", 0.45], ["40s", 0.6], ["40s", 0]],
  },
  air: {
    label: "Takeoff and landing",
    about: "Crouched run-in, pop off the roller, tuck in the air (held), absorb the landing, run out.",
    loop: true,
    steps: [["31s", 0.4], ["26", 0.25], ["33", 0.35], ["33", 0.3], ["27", 0.3], ["41s", 0.5], ["41s", 0.4]],
  },
};

const ORDER = { init: 1, apex: 2, release: 3 };

/**
 * Whether pose tag `a` may flow into `b`, as a cost multiplier: 1 the natural
 * next thing, more for a skipped phase, 0 for never. Directed: a turn runs
 * init -> apex -> release and changes side only through a release or a
 * neutral stance; the snow is left by a takeoff and met again by a landing.
 */
export function flows(a, b) {
  const A = a.phase, B = b.phase;
  const sameSide = a.side === "-" || b.side === "-" || a.side === b.side;
  if (TURN.includes(A) && TURN.includes(B)) {
    // The edge change: off one side and onto the other.
    if (A === "release" && B === "init") return a.side !== b.side || a.side === "-" ? 1 : 0;
    if (sameSide) {
      const d = ORDER[B] - ORDER[A];
      return d < 0 ? 0 : d === 2 ? 1.5 : 1;
    }
    return A === "apex" && B === "init" ? 1.5 : 0;
  }
  const table = {
    neutral: { neutral: 1, init: 1, apex: 1.5, skate: 1, takeoff: 1 },
    init: { neutral: 2 },
    apex: { neutral: 1.5 },
    release: { neutral: 1, takeoff: 1.5 },
    skate: { neutral: 1, skate: 1 },
    takeoff: { air: 1, landing: 1.5 },
    air: { air: 1, landing: 1 },
    landing: { neutral: 1, init: 1.5 },
  };
  return table[A]?.[B] ?? 0;
}

// Seconds a phase change takes at the tempo of its family. A turn is timed by
// the snow, not by how fast a joint can move, so these are fractions of a turn.
const TURN_SECONDS = { racing: 1.4, powder: 1.1, turns: 1.2, trees: 0.95, groomer: 1.3, tricks: 1.1 };
const FRACTION = {
  "neutral>init": 0.21, "init>apex": 0.29, "apex>release": 0.29, "release>neutral": 0.21,
  "release>init": 0.3, "apex>init": 0.4, "apex>neutral": 0.4, "neutral>apex": 0.45, "init>release": 0.5, "init>neutral": 0.3,
};
const SECONDS = {
  "neutral>neutral": 0.5, "neutral>skate": 0.4, "skate>neutral": 0.35, "skate>skate": 0.6,
  "neutral>takeoff": 0.3, "release>takeoff": 0.3, "takeoff>air": 0.3, "air>air": 0.45, "air>landing": 0.35,
  "takeoff>landing": 0.4, "landing>neutral": 0.45, "landing>init": 0.4,
};
// No joint that matters turns faster than this (rad/s).
const FASTEST = 7;

/** Seconds to get from one library entry to another. */
export function transitionTime(a, b) {
  const pair = `${a.tag.phase}>${b.tag.phase}`;
  const turn = (TURN_SECONDS[a.style] + TURN_SECONDS[b.style]) / 2;
  const tempo = SECONDS[pair] ?? (FRACTION[pair] ?? 0.25) * turn;
  return Math.max(tempo, reach(a, b) / FASTEST);
}

/**
 * The transition graph. Nodes are the library keys that aren't tagged `out`.
 * Each node keeps its `k` cheapest allowed moves out and `into` cheapest in (cost = distance × the
 * flows() multiplier × 1.25 into a pose with doubts), plus every step of a
 * named cycle. Returns { nodes, edges, from, path, timed }.
 */
export function buildGraph(library, { k = 4, into = 2 } = {}) {
  const P = library.poses;
  const nodes = library.keys.filter((key) => !P[key].tag.out);
  const cost = (a, b) => {
    const m = flows(P[a].tag, P[b].tag);
    return m ? distance(P[a], P[b]) * m * (P[b].doubts.length ? 1.25 : 1) : Infinity;
  };
  const edge = (a, b, kind) => ({ from: a, to: b, kind, cost: cost(a, b), distance: distance(P[a], P[b]), seconds: transitionTime(P[a], P[b]) });
  const from = Object.fromEntries(nodes.map((n) => [n, []]));
  // The n cheapest, and anything tied with the last of them: a pose and its
  // mirror cost the same, and the graph shouldn't pick one by the alphabet.
  const cheapest = (pairs, n) => {
    const sorted = pairs.filter(([, c]) => c < Infinity).sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1));
    return sorted.filter(([, c], i) => i < n || c <= sorted[n - 1][1] + 1e-9);
  };
  const others = (a) => nodes.filter((b) => library.poses[b].base !== library.poses[a].base);
  for (const a of nodes) for (const [b] of cheapest(others(a).map((b) => [b, cost(a, b)]), k)) from[a].push(edge(a, b, "near"));
  // And the cheapest ways into each node, so a pose nothing sits near can still be reached.
  for (const b of nodes) {
    for (const [a] of cheapest(others(b).map((a) => [a, cost(a, b)]), into)) {
      if (!from[a].some((e) => e.to === b)) from[a].push(edge(a, b, "near"));
    }
  }
  // Cycle steps are edges whether or not they made a node's nearest k.
  for (const name in CYCLES) {
    const { steps, loop } = CYCLES[name];
    steps.forEach(([a, seconds], i) => {
      const next = steps[i + 1] ?? (loop ? steps[0] : null);
      if (!next || next[0] === a) return;
      if (!from[a] || !from[next[0]]) throw new Error(`Cycle ${name} uses ${a} -> ${next[0]}, which is not in the graph`);
      // The mirrored step is as good an edge: any cycle can be played mirrored.
      for (const [x, y] of [[a, next[0]], [mirrorKey(a), mirrorKey(next[0])]]) {
        let e = from[x].find((o) => o.to === y);
        if (!e) from[x].push((e = edge(x, y, "cycle")));
        if (!(e.cycles ??= []).includes(name)) e.cycles.push(name);
        e.seconds = seconds; // authored timing wins
      }
    });
  }
  const edges = nodes.flatMap((n) => from[n]);

  /**
   * Cheapest way from one node to another as a list of keys, or null. Each
   * move also pays `hop`, so a path would sooner make one long move than
   * shuffle through three near-identical poses.
   */
  function path(a, b, { hop = 0.3 } = {}) {
    if (!from[a] || !from[b]) return null;
    const best = { [a]: 0 }, prev = {}, open = new Set([a]), done = new Set();
    while (open.size) {
      let u = null;
      for (const n of open) if (u === null || best[n] < best[u]) u = n;
      if (u === b) break;
      open.delete(u); done.add(u);
      for (const e of from[u]) {
        if (done.has(e.to) || !(e.cost < Infinity)) continue;
        const c = best[u] + e.cost + hop;
        if (!(e.to in best) || c < best[e.to]) { best[e.to] = c; prev[e.to] = u; open.add(e.to); }
      }
    }
    if (!(b in best)) return null;
    const out = [b];
    while (out[0] !== a) out.unshift(prev[out[0]]);
    return out;
  }

  /** A path as [key, seconds to next] steps, timed by the edges it runs along. */
  const timed = (keys) => keys.map((key, i) => [key, i + 1 < keys.length ? from[key].find((e) => e.to === keys[i + 1]).seconds : 0]);

  return { nodes, edges, from, path, timed };
}

/**
 * Where to draw each node: x is how far the pose is laid into a turn (left
 * turns left of centre), y how tall it stands, with poses off the snow in a
 * band on top. Overlaps are pushed apart. Mirror images land mirrored.
 * Returns { key: [x, y] } with x in -1..1 and y in 0..1 (0 = top).
 */
export function layout(library, nodes, { gap = 0.075, rounds = 60 } = {}) {
  const P = library.poses;
  const pos = {};
  for (const key of nodes) {
    const { features: f, tag } = P[key];
    const turn = -Math.max(-1, Math.min(1, (f.lean + f.edge) / 2 / 70)); // seen from behind: the skier's left is on the left
    const air = ["takeoff", "air", "landing"].includes(tag.phase);
    pos[key] = [turn, air ? 0.08 + 0.1 * (1 - f.height / 0.9) : 0.3 + 0.7 * (1 - Math.max(0, Math.min(1, (f.height - 0.2) / 0.65)))];
  }
  for (let r = 0; r < rounds; r++) {
    const push = Object.fromEntries(nodes.map((n) => [n, [0, 0]]));
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = pos[nodes[i]], b = pos[nodes[j]];
        let dx = b[0] - a[0], dy = (b[1] - a[1]) * 2; // y spans half of x
        const d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        // Same spot: mirror pairs part sideways, anything else by key order.
        if (d < 1e-9) { dx = 1e-3; dy = P[nodes[i]].base === P[nodes[j]].base ? 0 : 1e-3; }
        const n = Math.hypot(dx, dy), by = (gap - d) / 2;
        push[nodes[i]][0] -= (dx / n) * by; push[nodes[i]][1] -= (dy / n) * by / 2;
        push[nodes[j]][0] += (dx / n) * by; push[nodes[j]][1] += (dy / n) * by / 2;
      }
    }
    for (const n of nodes) { pos[n][0] += push[n][0] * 0.5; pos[n][1] += push[n][1] * 0.5; }
  }
  for (const n of nodes) pos[n] = [Math.max(-1, Math.min(1, pos[n][0])), Math.max(0, Math.min(1, pos[n][1]))];
  return pos;
}
