// Draws the tree's blocks and brackets on a canvas the size of the pane. Every edge is put on a whole pixel of the
// screen and keeps its width, so the chart is as crisp from far away as it is close by. The words of a box are the
// page's own text while they are large enough to read (see tree.jsx); from further off this draws first names instead.
//
// Three distances, the same for every box: all the words; first names with the year of birth, in a size that stays
// readable; and small blocks filled with the colour of their side. Blocks, strips and brackets are always there.
import { LANE } from "./layout.mjs";
import { token } from "./tokens.mjs";

export const NEAR = .72, NAMES = .37; // zoom: from NEAR in, the page's own text; from NAMES in, first names

export function palette() {
  const c = Object.fromEntries(["card", "paper", "rule", "rule-2", "edge", "ink", "ink-2", "green", "green-2", "green-3", "accent", "text", "head"].map((k) => [k, token(k)]));
  c.sides = [0, 1, 2, 3, 4].map((n) => token(`side-${n}`));
  c.tints = [0, 1, 2, 3, 4].map((n) => token(`tint-${n}`));
  return c;
}

const cut = new Map();
function fit(ctx, words, room) {
  const key = `${ctx.font}|${words}|${room | 0}`;
  if (!cut.has(key)) {
    if (cut.size > 6000) cut.clear();
    let s = words;
    if (ctx.measureText(s).width > room) { while (s.length > 1 && ctx.measureText(`${s}…`).width > room) s = s.slice(0, -1); s = s.length > 1 ? `${s.trimEnd()}…` : ""; }
    cut.set(key, s);
  }
  return cut.get(key);
}

// `at` is the layout, `cam` { k, x, y }, `folk` id -> { name, first, life, side, maybe, tag }, `look` id -> how someone
// is shown, `lit` whether anything is chosen, `ways` a child's id -> 1 (their family) or 2 (the way home), `fresh`
// who and which lines are new since the last visit (fresh.jsx), or null.
export function paint(ctx, { at, cam, W, H, dpr, scale, c, folk, look, lit, ways, fresh }) {
  const { k } = cam, px = (v) => Math.round(v * dpr) / dpr, X = (x) => px(cam.x + x * k), Y = (y) => px(cam.y + y * k);
  const hair = Math.max(1, Math.round(dpr)) / dpr, near = k >= NEAR, small = k < NAMES;
  // A line of width l is centred on a whole or a half pixel, whichever makes its edges sharp.
  const mid = (v, l) => { const d = Math.round(l * dpr); return d % 2 ? (Math.floor(v * dpr) + .5) / dpr : Math.round(v * dpr) / dpr; };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.lineJoin = "round"; ctx.textBaseline = "alphabetic";
  const seen = (x, y, x1, y1) => cam.x + x1 * k > -4 && cam.x + x * k < W + 4 && cam.y + y1 * k > -4 && cam.y + y * k < H + 4;

  // ---- Brackets. One goes down after the other, each on a band of paper, so that a line that has to cross another
  // breaks it and nobody takes the crossing for a join.
  const shown = at.families.filter((f) => seen(f.kids[0].x, f.top, f.x1, f.end));
  const wayOf = (f, kid) => ways.get(kid.id) ?? 0;
  shown.sort((a, b) => Math.max(...a.kids.map((x) => wayOf(a, x))) - Math.max(...b.kids.map((x) => wayOf(b, x))));
  // From these children to their parents: an upright, and a line to it from each. Round where the upright ends in a
  // corner, square where a line meets it on the way.
  const bracket = (f, kids, l) => {
    const bus = mid(cam.x + f.x * k, l), port = mid(cam.y + f.port * k, l), arms = [[X(f.x1), port], ...kids.map((kid) => [X(kid.x), mid(cam.y + kid.y * k, l)])];
    const top = Math.min(...arms.map((a) => a[1])), end = Math.max(...arms.map((a) => a[1])), r = Math.min(6 * Math.min(1, k * 1.2), (end - top) / 2);
    ctx.beginPath();
    if (end - top < 1) { for (const [x] of arms) { ctx.moveTo(x, top); ctx.lineTo(bus, top); } return; }
    const corner = (y) => arms.filter((a) => a[1] === y).length === 1, from = corner(top) ? top + r : top, to = corner(end) ? end - r : end;
    ctx.moveTo(bus, from); ctx.lineTo(bus, to);
    for (const [x, y] of arms) {
      ctx.moveTo(x, y);
      if (y === top && corner(y)) ctx.arcTo(bus, y, bus, end, r); else if (y === end && corner(y)) ctx.arcTo(bus, y, bus, top, r); else ctx.lineTo(bus, y);
    }
  };
  const base = Math.max(hair, px(1.5 * Math.min(1, k + .2)));
  // The band of paper is never so wide that it touches the next upright.
  const halo = Math.max(0, Math.min(3, LANE * scale * k - base - .5));
  const doubt = (f) => f.from?.some((x) => folk.get(x).step);
  const dots = [];
  for (const f of shown) {
    const top = Math.max(...f.kids.map((x) => wayOf(f, x)));
    bracket(f, f.kids, base); ctx.setLineDash([]);
    if (halo) { ctx.strokeStyle = c.card; ctx.lineWidth = base + halo * 2; ctx.stroke(); }
    ctx.strokeStyle = lit && !top ? c.edge : c["rule-2"]; ctx.lineWidth = lit && !top ? hair : base;
    if (doubt(f)) ctx.setLineDash([4, 3]);
    ctx.stroke();
    const come = fresh ? f.kids.filter((x) => fresh.line(x.id)) : [];
    if (come.length && !lit) { const l = px(Math.max(1.5, base * 1.25)); bracket(f, come, l); ctx.strokeStyle = c.green; ctx.lineWidth = l; ctx.stroke(); }
    if (f.from) for (const x of come) if (fresh.line(x.id) === 2) dots.push([(X(x.x) + X(f.x)) / 2, Y(x.y)]);
    for (const n of [1, 2]) {
      const kids = f.kids.filter((x) => wayOf(f, x) >= n), l = px(n === 1 ? Math.max(1.5, base * 1.25) : Math.max(2, 3.5 * Math.min(1, k + .2)));
      if (!kids.length) continue;
      bracket(f, kids, l); ctx.strokeStyle = c.green; ctx.lineWidth = l; ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // ---- Blocks.
  const round = Math.max(2, Math.min(5, 5 * k)), band = px(Math.max(2, Math.min(4, 5 * k)));
  const names = [];
  for (const b of at.blocks) {
    if (!seen(b.x, b.y, b.x + b.w, b.y + b.h)) continue;
    const x0 = X(b.x), x1 = X(b.x + b.w), y0 = Y(b.y), y1 = Y(b.y + b.h);
    // Its ground: paper white with a breath of shadow, so that it stands off the page as one thing.
    ctx.beginPath(); ctx.roundRect(x0, y0 + hair, x1 - x0, y1 - y0, round); ctx.fillStyle = "rgba(28,38,32,.07)"; ctx.fill();
    ctx.beginPath(); ctx.roundRect(x0, y0, x1 - x0, y1 - y0, round); ctx.fillStyle = b.ids.length > 1 ? c["green-3"] : c.card; ctx.fill();
    b.ids.forEach((id) => {
      const n = at.nodes.get(id), p = folk.get(id), how = look(id), t = Y(n.y), e = Y(n.y + n.h), corners = [n.first ? round : 0, n.first ? round : 0, n.last ? round : 0, n.last ? round : 0];
      const pale = lit && how === "";
      ctx.beginPath(); ctx.roundRect(x0, t, x1 - x0, e - t, corners);
      ctx.fillStyle = how === "chosen" ? c.accent : how === "kin" || how === "lit" ? (small ? c.sides[1] : c["green-2"]) : small ? c.tints[p.side] : c.card;
      ctx.fill();
      // The colour of their side of the family, down the left edge.
      if (how !== "chosen") { ctx.save(); ctx.clip(); ctx.fillStyle = c.sides[p.side]; ctx.globalAlpha = pale ? .6 : 1; ctx.fillRect(x0, t, band, e - t); ctx.restore(); }
      names.push([id, n, p, how, x0, t, x1, e, pale]);
      if (fresh?.person(id) && !near) dots.push([x1, n.first ? t + 1 : (t + e) / 2]);
    });
    // The outline: one for the block, a dashed one round a maybe, a green one round those who matter now.
    const o = hair / 2, L = x0 + o, R = x1 - o;
    const outline = (from, to, first, last) => {
      const a = from + (first ? o : 0), z = to - (last ? o : 0), r = round - o;
      ctx.beginPath();
      if (first && last) { ctx.roundRect(L, a, R - L, z - a, r); return; }
      ctx.moveTo(L, last ? z - r : z); ctx.lineTo(L, first ? a + r : a);
      if (first) { ctx.arcTo(L, a, L + r, a, r); ctx.lineTo(R - r, a); ctx.arcTo(R, a, R, a + r, r); } else ctx.moveTo(R, a);
      ctx.lineTo(R, last ? z - r : z);
      if (last) { ctx.arcTo(R, z, R - r, z, r); ctx.lineTo(L + r, z); ctx.arcTo(L, z, L, z - r, r); }
    };
    ctx.lineWidth = hair; ctx.strokeStyle = c.edge;
    b.ids.forEach((id, i) => {
      const n = at.nodes.get(id), how = look(id), next = at.nodes.get(b.ids[i + 1]);
      ctx.strokeStyle = how === "chosen" ? c.accent : how ? c.green : folk.get(id).maybe ? c["ink-2"] : lit ? c["rule-2"] : c.edge;
      if (folk.get(id).maybe && how !== "chosen") ctx.setLineDash([3, 2.5]);
      outline(Y(n.y), Y(n.y + n.h), n.first, n.last); ctx.stroke(); ctx.setLineDash([]);
      if (next) { ctx.strokeStyle = lit ? c["rule-2"] : c.edge; outline(Y(n.y + n.h), Y(next.y), false, false); ctx.stroke(); }
    });
  }
  // The strip between two who married: a line above and below, like a double rule, and the words where they can be read.
  for (const t of at.ties) {
    if (!seen(t.x, t.y, t.x + t.w, t.y + t.h)) continue;
    const x0 = X(t.x), x1 = X(t.x + t.w), y0 = Y(t.y), y1 = Y(t.y + t.h), both = look(t.a) && look(t.b);
    ctx.fillStyle = both ? c.green : lit ? c["rule-2"] : c.edge;
    ctx.fillRect(x0, y0, x1 - x0, hair);
    if (y1 - y0 > hair * 2) ctx.fillRect(x0, y1 - hair, x1 - x0, hair);
    if (fresh?.tie(t.a, t.b)) dots.push([x1, (y0 + y1) / 2]);
    if (near) {
      ctx.font = `600 ${12.5 * k * scale}px ${c.text}`; ctx.textAlign = "center"; ctx.fillStyle = both ? c.green : c["ink-2"];
      ctx.fillText(fit(ctx, t.text, x1 - x0 - 12), (x0 + x1) / 2, (y0 + y1) / 2 + 4.3 * k * scale);
    }
  }

  // What is new has a dot, the same size from any distance.
  const dot = (x, y) => { ctx.beginPath(); ctx.arc(x, y, small ? 5 : 6, 0, 7); ctx.fillStyle = c.card; ctx.fill(); ctx.beginPath(); ctx.arc(x, y, small ? 3.5 : 4.5, 0, 7); ctx.fillStyle = c.green; ctx.fill(); };
  for (const [x, y] of dots) dot(x, y);

  // ---- Words from further off, in the size of the screen.
  ctx.textAlign = "left";
  if (!near && !small) for (const [, , p, how, x0, t, x1, e, pale] of names) {
    const x = x0 + band + 6, room = x1 - x - 6, size = Math.min(13, 9.6 + k * 5) * Math.min(1.2, scale), y = (t + e) / 2 + size * .35, end = how && how !== "chosen" && p.tag ? p.tag : k > .54 && p.year;
    ctx.font = `${pale ? 550 : 650} ${size}px ${c.text}`; ctx.fillStyle = how === "chosen" ? "#fff" : pale ? c["ink-2"] : c.ink;
    const words = fit(ctx, p.first, room), wide = ctx.measureText(words).width;
    ctx.fillText(words, x, y);
    ctx.font = `${end === p.tag ? 600 : 450} ${size - 1}px ${c.text}`; ctx.fillStyle = how === "chosen" ? "#fff" : end === p.tag ? c.green : c["ink-2"];
    if (end && wide + 7 + ctx.measureText(end).width <= room) { ctx.textAlign = "right"; ctx.fillText(end, x1 - 6, y); ctx.textAlign = "left"; }
  }
  // Too small for names. The sides of the family are named on their own ground, like countries on a map.
  if (!small) return;
  const taken = names.map(([, , , , x0, t, x1, e]) => [x0 - 2, t - 2, x1 + 2, e + 2]);
  if (!lit) for (const h of folk.values()) if (h.head) {
    const own = [...at.nodes].filter(([id]) => folk.get(id).side === h.side).map(([, n]) => n), mean = (f) => own.reduce((a, n) => a + f(n), 0) / own.length;
    ctx.font = `650 ${(own.length < 14 ? 14 : 18) * Math.min(1.2, scale)}px ${c.head}`;
    const wide = ctx.measureText(h.head).width;
    const x = Math.round(X(mean((n) => n.x + n.w / 2)) - wide / 2), y = Math.round(cam.y + mean((n) => n.y + n.h / 2) * k + 5);
    ctx.lineWidth = 6; ctx.strokeStyle = c.card; ctx.strokeText(h.head, x, y); ctx.fillStyle = c.ink; ctx.fillText(h.head, x, y);
    taken.push([x - 4, y - 18, x + wide + 4, y + 8]);
  }
  // The chosen one, or the one it all starts from, has a label in the nearest free spot.
  const flags = names.filter(([, , p, how]) => how === "chosen" || (!lit && p.root));
  for (const [, , p, how, x0, t, x1, e] of flags) {
    ctx.font = `650 13px ${c.text}`;
    const words = p.first, wide = Math.ceil(ctx.measureText(words).width) + 16, high = 22, cy = (t + e) / 2;
    const free = (x, y) => x > 4 && x + wide < W - 4 && y > 4 && y + high < H - 4 && !taken.some((r) => x < r[2] && x + wide > r[0] && y < r[3] && y + high > r[1]);
    let spot = null;
    search: for (let far = 8; far < 320; far += 8) for (let turn = 0; turn < 24; turn++) {
      const a = Math.PI + (turn % 2 ? 1 : -1) * Math.ceil(turn / 2) * Math.PI / 12, x = px((x0 + x1) / 2 + Math.cos(a) * (far + (x1 - x0) / 2 + wide / 2) - wide / 2), y = px(cy + Math.sin(a) * (far + high / 2) - high / 2);
      if (free(x, y)) { spot = [x, y]; break search; }
    }
    if (!spot) continue;
    const [x, y] = spot, tone = how === "chosen" ? c.accent : c.sides[p.side], tx = Math.max(x0, Math.min(x1, x + wide / 2)), ty = Math.max(t, Math.min(e, y + high / 2));
    taken.push([x - 4, y - 4, x + wide + 4, y + high + 4]);
    ctx.lineWidth = hair; ctx.strokeStyle = tone; ctx.beginPath(); ctx.moveTo(x + wide / 2, y + high / 2); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.beginPath(); ctx.arc(tx, ty, 2.5, 0, 7); ctx.fillStyle = tone; ctx.fill();
    ctx.beginPath(); ctx.roundRect(x + hair / 2, y + hair / 2, wide - hair, high - hair, 4);
    ctx.fillStyle = how === "chosen" ? c.accent : c.card; ctx.fill(); ctx.stroke();
    ctx.fillStyle = how === "chosen" ? "#fff" : c.ink; ctx.fillText(words, x + 8, y + 15.5);
  }
}
