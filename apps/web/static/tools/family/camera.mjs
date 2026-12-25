// A camera over a flat drawing: world point p shows at p * k + (x, y). The tree and the map share it.
// Trackpad: two fingers move, a pinch zooms, both one to one. Mouse: drag moves, the wheel zooms.
// paint(cam, moving) runs at most once a frame, and once more when things come to rest.
const still = matchMedia("(prefers-reduced-motion: reduce)");

export function camera(box, { min, max, hold = (c) => c, paint }) {
  const cam = { x: 0, y: 0, k: 1 }, to = { ...cam };
  let run = null, frame = 0, rest = 0;
  const size = () => [box.clientWidth, box.clientHeight];
  const limit = (k) => Math.min(max(), Math.max(min(), k));

  function tick(now) {
    frame = 0;
    if (run && !run(now)) run = null;
    paint(cam, true);
    if (run) return ask();
    clearTimeout(rest);
    rest = setTimeout(() => { if (!run) paint(cam, false); }, 120);
  }
  const ask = () => { frame ||= requestAnimationFrame(tick); };
  function set(next) {
    run = null;
    Object.assign(cam, hold({ ...cam, ...next }));
    Object.assign(to, cam);
    ask();
  }
  // Close in on a target that may keep moving, such as one wheel notch after another.
  function ease(next, tau = 70) {
    Object.assign(to, hold({ ...to, ...next }));
    if (still.matches) return set(to);
    let then;
    run = (now) => {
      const f = 1 - Math.exp(-Math.min(50, now - (then ?? now - 16)) / tau);
      then = now;
      // The scale moves by ratio and the position with it, so the point being zoomed on stays put.
      const k = cam.k * (to.k / cam.k) ** f, t = Math.abs(to.k / cam.k - 1) < 1e-6 ? f : (k - cam.k) / (to.k - cam.k);
      cam.x += (to.x - cam.x) * t;
      cam.y += (to.y - cam.y) * t;
      cam.k = k;
      if (Math.abs(to.k / cam.k - 1) > .0005 || Math.hypot(to.x - cam.x, to.y - cam.y) > .2) return true;
      Object.assign(cam, to);
      return false;
    };
    ask();
  }
  // Travel to a far-off spot: pull back, cross over, come in (van Wijk and Nuij's zoom path).
  function fly(next) {
    const [vw, vh] = size(), end = hold({ ...cam, ...next, k: limit(next.k ?? cam.k) });
    if (still.matches || !vw) return set(end);
    const mid = (c) => [(vw / 2 - c.x) / c.k, (vh / 2 - c.y) / c.k, vw / c.k];
    const [ax, ay, aw] = mid(cam), [bx, by, bw] = mid(end), dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy, R = Math.SQRT2;
    let S, at;
    if (d2 < 1e-9 * aw * aw) {
      S = Math.log(bw / aw) / R;
      at = (t) => [t, aw * Math.exp(R * t * S)];
    } else {
      const d = Math.sqrt(d2), b0 = (bw * bw - aw * aw + 4 * d2) / (4 * aw * d), b1 = (bw * bw - aw * aw - 4 * d2) / (4 * bw * d);
      const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
      S = (r1 - r0) / R;
      at = (t) => { const s = R * t * S + r0; return [aw / (2 * d) * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0)), aw * Math.cosh(r0) / Math.cosh(s)]; };
    }
    if (Math.abs(S) < .002) return set(end);
    const time = Math.min(1200, Math.max(300, Math.abs(S) * 420));
    let start;
    run = (now) => {
      start ??= now - 16;
      const p = Math.min(1, (now - start) / time), t = p < .5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;
      if (p === 1) { Object.assign(cam, end); return false; }
      const [u, w] = at(t), k = vw / w;
      Object.assign(cam, { k, x: vw / 2 - (ax + u * dx) * k, y: vh / 2 - (ay + u * dy) * k });
      return true;
    };
    Object.assign(to, end);
    ask();
  }
  const about = (c, f, px, py) => { const k = limit(c.k * f), r = k / c.k; return { k, x: px - (px - c.x) * r, y: py - (py - c.y) * r }; };
  const zoomBy = (f, px = size()[0] / 2, py = size()[1] / 2) => ease(about(to, f, px, py), 90);
  const zoomNow = (f, px, py) => set(about(cam, f, px, py));

  let wheel = null, last = 0;
  box.addEventListener("wheel", (e) => {
    if (e.target.closest("input")) return;
    e.preventDefault();
    const r = box.getBoundingClientRect(), unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
    // A mouse wheel turns in whole notches; a trackpad starts with a few pixels. One gesture keeps its kind.
    if (e.timeStamp - last > 200) wheel = e.deltaMode === 1 || (Math.abs(e.deltaY) >= 50 && !e.deltaX && e.wheelDeltaY % 120 === 0) ? "notch" : "pad";
    last = e.timeStamp;
    const dx = e.deltaX * unit, dy = e.deltaY * unit, px = e.clientX - r.left, py = e.clientY - r.top;
    if (wheel === "notch" && !e.shiftKey) return zoomBy(Math.exp(-Math.max(-120, Math.min(120, dy)) * .0025), px, py);
    if (e.ctrlKey || e.metaKey) return zoomNow(Math.exp(-Math.max(-60, Math.min(60, dy)) * .01), px, py);
    const side = e.shiftKey && !dx;
    set({ x: cam.x - (side ? dy : dx), y: cam.y - (side ? 0 : dy) });
  }, { passive: false });

  // Drag from anywhere, buttons included; two fingers pinch. A press that moves is not a click.
  const held = new Map();
  let moved = false, speed = [0, 0], stamp = 0;
  // Safari reports a trackpad pinch as its own gesture. On a touch screen the fingers below handle it.
  let scale = 1;
  box.addEventListener("gesturestart", (e) => { e.preventDefault(); scale = 1; });
  box.addEventListener("gesturechange", (e) => {
    e.preventDefault();
    const r = box.getBoundingClientRect(), f = e.scale / scale;
    scale = e.scale;
    if (!held.size) zoomNow(f, e.clientX - r.left, e.clientY - r.top);
  });
  box.addEventListener("pointerdown", (e) => {
    if ((e.pointerType === "mouse" && e.button) || e.target.closest("[data-still]")) return;
    if (!held.size) moved = false;
    held.set(e.pointerId, [e.clientX, e.clientY]);
    speed = [0, 0];
    set({});
  });
  addEventListener("pointermove", (e) => {
    const was = held.get(e.pointerId);
    if (!was) return;
    const now = [e.clientX, e.clientY];
    if (!moved) {
      if (Math.hypot(now[0] - was[0], now[1] - was[1]) < 5 && held.size < 2) return;
      moved = true;
      box.classList.add("drag");
    }
    held.set(e.pointerId, now);
    const other = [...held].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const r = box.getBoundingClientRect(), d = (p) => Math.hypot(p[0] - other[0], p[1] - other[1]);
      set({ x: cam.x + (now[0] - was[0]) / 2, y: cam.y + (now[1] - was[1]) / 2 });
      return zoomNow(d(now) / Math.max(1, d(was)), (now[0] + other[0]) / 2 - r.left, (now[1] + other[1]) / 2 - r.top);
    }
    const dx = now[0] - was[0], dy = now[1] - was[1], dt = Math.max(1, e.timeStamp - stamp);
    stamp = e.timeStamp;
    speed = [speed[0] * .6 + dx / dt * .4, speed[1] * .6 + dy / dt * .4];
    set({ x: cam.x + dx, y: cam.y + dy });
  });
  const drop = (e) => {
    if (!held.delete(e.pointerId) || held.size) return;
    box.classList.remove("drag");
    // Let go while moving and it coasts to a stop.
    if (moved && e.type === "pointerup" && e.timeStamp - stamp < 60) ease({ x: cam.x + speed[0] * 220, y: cam.y + speed[1] * 220 }, 220);
  };
  addEventListener("pointerup", drop);
  addEventListener("pointercancel", drop);
  box.addEventListener("click", (e) => { if (moved && e.detail) { e.preventDefault(); e.stopPropagation(); } moved = false; }, true);

  return { cam, size, set, fly, zoomBy, repaint: () => { if (box.clientWidth) paint(cam, !!run); } };
}

// Match a canvas to its box, in device pixels. Resizing clears it, so draw right after.
export function fill(canvas, box) {
  const d = devicePixelRatio, w = Math.round(box.clientWidth * d), h = Math.round(box.clientHeight * d);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return d;
}
