// A very simple map of the solar system, seen from above, with the matched body's orbit and where it is now.
// One 2D canvas. Distances are compressed (log scale) so Mercury and the Kuiper belt both fit.

import { distance, julianDate, locate, orbitPath, PLANET_NAMES, planetElements, planetPosition, position, tracker } from "./engine/orbits.mjs";

const OUTER = 50; // au at the edge of the map
const squash = (r) => Math.log(1 + r / 0.3) / Math.log(1 + OUTER / 0.3);

// The database's orbit classes, in plain words.
const NEAR_EARTH = ["Apollo", "Aten", "Amor", "Atira"];
const kindText = (name = "") => {
  const k = name.replace("*", "");
  if (NEAR_EARTH.includes(k)) return `near-Earth asteroid (${k})`;
  if (k === "TransNeptunian Object") return "Kuiper belt";
  if (/Main-belt/.test(k)) return k.startsWith("Outer") ? "outer main belt" : "main belt";
  return k.replace(/ Comet$/, " comet");
};

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

// Fixed pseudo-random specks for the two belts.
function specks(count, inner, outer, seed) {
  let a = seed;
  const next = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: count }, () => ({ r: inner + (outer - inner) * next(), th: 2 * Math.PI * next() }));
}
const MAIN_BELT = specks(220, 2.15, 3.3, 7);
const KUIPER = specks(300, 36, 49, 11);

export function createLocator(host) {
  const canvas = el("canvas", "ap-map");
  canvas.setAttribute("role", "img");
  host.append(canvas);
  let summary = ""; // what the map shows, in words: read out by screen readers, not printed
  const ctx = canvas.getContext("2d");
  let size = { width: 1, height: 1 };
  let current = null; // { body, bodies }

  function draw() {
    const { width, height } = size;
    const dpr = canvas.width / width;
    const font = getComputedStyle(host).fontFamily;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const R = Math.min(width, height) / 2 - 14;
    const now = new Date();
    const jd = julianDate(now);
    // ecliptic x to the right, y up, so everything goes round counter-clockwise
    const place = (p) => {
      const r = Math.hypot(p[0], p[1]);
      const k = r > 0 ? (squash(r) * R) / r : 0;
      return [cx + p[0] * k, cy - p[1] * k];
    };
    const path = (points) => {
      ctx.beginPath();
      points.forEach((p, i) => {
        const [x, y] = place(p);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    };
    const dot = (p, r) => {
      const [x, y] = place(p);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fill();
      return [x, y];
    };
    const taken = []; // label boxes [x0, y0, x1, y1]
    const label = (text, x, y, color, px = 9, gap = 7, backed = false) => {
      ctx.font = `${px}px ${font}`;
      const w = ctx.measureText(text).width;
      // beside its dot, outward first; then the other side, then a line up or down, until it is on the
      // canvas and off the other labels
      const sides = x >= cx ? [x + gap, x - gap - w] : [x - gap - w, x + gap];
      const spots = [0, -px - 3, px + 3].flatMap((dy) => sides.map((lx) => [lx, Math.max(px, Math.min(height - 3, y + px / 3 + dy))]));
      const box = ([lx, ly]) => [lx - 3, ly - px, lx + w + 3, ly + 4];
      const inside = ([lx]) => lx >= 2 && lx + w <= width - 2;
      const clear = (spot) => !taken.some((t) => box(spot)[0] < t[2] && box(spot)[2] > t[0] && box(spot)[1] < t[3] && box(spot)[3] > t[1]);
      const [lx, ly] = spots.find((spot) => inside(spot) && clear(spot)) ?? spots.find(inside) ?? spots[0];
      const b = box([lx, ly]);
      taken.push(b);
      if (backed) {
        ctx.fillStyle = "#000";
        ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      }
      ctx.fillStyle = color;
      ctx.fillText(text, lx, ly);
    };

    ctx.lineWidth = 1;
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    for (const s of [...MAIN_BELT, ...KUIPER]) dot([s.r * Math.cos(s.th), s.r * Math.sin(s.th)], 0.6);

    const found = current ? locate(current.body, current.bodies, jd) : null;
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    const planets = PLANET_NAMES.map((name) => {
      const elements = planetElements(name, jd);
      path(orbitPath(elements, 120));
      return { name, at: position(elements, jd) };
    });
    if (found && !found.planet) {
      ctx.strokeStyle = "#fff";
      path(orbitPath(found.elements, 240));
    }
    ctx.font = `9px ${font}`;
    ctx.fillStyle = "#666";
    ctx.textAlign = "center";
    ctx.fillText("Kuiper belt", cx, cy + squash(42) * R + 3);
    ctx.textAlign = "start";
    // the Sun
    ctx.fillStyle = "#fff";
    dot([0, 0], 2.5);
    for (const p of planets) {
      const host = found && found.planet === p.name;
      ctx.fillStyle = host ? "#fff" : "#999";
      const [x, y] = dot(p.at, host ? 2.6 : 1.8);
      label(p.name, x, y, host ? "#bbb" : "#777");
    }
    // dotted lines from where Earth will be to where the body will be: its next close approach, and the moment
    // Earth sees it from the matched angle
    if (found && current.marks) {
      const where = tracker(current.body, current.bodies);
      ctx.save();
      ctx.setLineDash([2, 3]);
      for (const mark of current.marks) {
        const [ex, ey] = place(planetPosition("Earth", mark.jd));
        const [bx, by] = place(where(mark.jd));
        ctx.strokeStyle = "rgba(255,255,255,0.7)";
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.fillStyle = "#fff";
        for (const [x, y] of [[ex, ey], [bx, by]]) {
          ctx.beginPath();
          ctx.arc(x, y, 1.6, 0, 2 * Math.PI);
          ctx.fill();
        }
        label(mark.text, (ex + bx) / 2, (ey + by) / 2, "#aaa");
      }
      ctx.restore();
    }
    if (found) {
      const [x, y] = place(found.at);
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, 2 * Math.PI);
      ctx.stroke();
      label(current.body.name, x, y, "#fff", 11, 12, true);
    }

    // the canvas's label
    const day = now.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    if (!current) {
      summary = `the planets on ${day}`;
    } else if (!found) {
      summary = `${current.body.name}: no orbit on file`;
    } else {
      const au = distance(found.at);
      const far = `${au < 10 ? au.toFixed(2) : au.toFixed(1)} AU from the Sun`;
      const what = found.moonOf ? `moon of ${found.moonOf}` : kindText(found.kind);
      let text = `${current.body.name} · ${far} · ${what} · position for ${day}`;
      // A fixed ellipse drifts away from the real orbit over the years.
      if (found.epoch && Math.abs(jd - found.epoch) > 5 * 365.25) text += " · approximate: the orbit data is old";
      summary = text;
    }
    canvas.setAttribute("aria-label", `solar system seen from above, distances log scaled: ${summary}`);
  }

  function layout() {
    const width = canvas.clientWidth || canvas.offsetWidth;
    const height = canvas.clientHeight || canvas.offsetHeight;
    if (!width || !height) return;
    size = { width, height };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    draw();
  }
  const observer = new ResizeObserver(layout);
  observer.observe(canvas);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  layout();

  return {
    // Show a body (or null for the planets alone).
    // marks: [{ jd, text }], dotted Earth-to-body lines at those dates
    show(body, bodies, marks = []) {
      current = body ? { body, bodies, marks } : null;
      draw();
    },
    caption: () => summary,
    dispose() {
      observer.disconnect();
    },
  };
}
