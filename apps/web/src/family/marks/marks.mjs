// Where in a picture each person is written. A document or photo may carry
//   marks: [{ person, box: [x, y, w, h], text, role, sure }]
// with boxes as fractions of the picture. A name that runs over two lines has a mark for each line;
// here those become one mention, so that it is lit, tapped and zoomed to as one name.

export const around = (boxes) => {
  const x = Math.min(...boxes.map((b) => b[0])), y = Math.min(...boxes.map((b) => b[1]));
  return [x, y, Math.max(...boxes.map((b) => b[0] + b[2])) - x, Math.max(...boxes.map((b) => b[1] + b[3])) - y];
};
const good = (k) => k?.person && k.box?.length === 4 && k.box.every(Number.isFinite) && k.box[2] > 0 && k.box[3] > 0;
// The next line of the same name: just below, and in the same column.
const follows = (a, b) => {
  const down = b[1] + b[3] / 2 - (a[1] + a[3] / 2), gap = Math.max(a[0], b[0]) - Math.min(a[0] + a[2], b[0] + b[2]);
  return down > 0 && down < 1.8 * Math.max(a[3], b[3]) && gap < .15;
};

// [{ person, role, sure, text, boxes, box }], in the order they were marked. `has` says who is in the tree.
export function mentions(item, has = () => true) {
  const out = [];
  for (const k of item?.marks ?? []) {
    if (!good(k) || !has(k.person)) continue;
    const last = out.findLast((x) => x.person === k.person);
    if (last && last.role === k.role && follows(last.boxes.at(-1), k.box)) {
      last.boxes.push(k.box); last.box = around(last.boxes); last.sure &&= k.sure !== false;
      last.text = /[-=]$/.test(last.text) ? last.text.slice(0, -1) + (k.text ?? "") : [last.text, k.text].filter(Boolean).join(" ");
    } else out.push({ person: k.person, role: k.role, sure: k.sure !== false, text: k.text ?? "", boxes: [k.box], box: k.box });
  }
  return out;
}

// The part to show first: the chosen person's name, or the family's lines, or every name, or nothing.
export function frameOf(item, person) {
  const all = mentions(item);
  return all.find((x) => x.person === person)?.box ?? item?.box ?? (all.length ? around(all.map((x) => x.box)) : null);
}

// The same with some of the page around it, for a cutting: a name on its own says little and is a blur.
export function cropOf(item, person) {
  const b = frameOf(item, person);
  if (!b) return [0, 0, 1, 1];
  const w = Math.min(1, Math.max(b[2] * 1.12, Math.min(.6, 700 / (item.size?.[0] ?? 2000))));
  return [Math.max(0, Math.min(1 - w, b[0] + b[2] / 2 - w / 2)), b[1], w, b[3]];
}

// The mention nearest a point (in fractions), if it is within `reach` pixels on a sheet of w by h pixels.
export function nearest(list, x, y, w, h, reach) {
  let best = null, d = reach;
  list.forEach((k, i) => k.boxes.forEach((b) => {
    const e = Math.hypot(Math.max(b[0] - x, 0, x - b[0] - b[2]) * w, Math.max(b[1] - y, 0, y - b[1] - b[3]) * h);
    if (e < d) { d = e; best = i; }
  }));
  return best;
}
