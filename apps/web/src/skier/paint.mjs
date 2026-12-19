// Paint for the skier and the skis, in the manner of the mountain's cabins:
// colour laid down in visible brush strokes with a loose ink line at the
// edges, and light that falls in a few flat tones instead of a smooth
// gradient.
//
// Everything is drawn to a canvas once and used as a texture. The ski art is
// original work in the spirit of each ski (a white-and-black race ski, a dark
// all-mountain ski with a red tip, a landscape painted across a pair of
// powder skis); it carries no maker's name or logo.
import * as THREE from "three";

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const css = (hex) => `#${hex.toString(16).padStart(6, "0")}`;
/** The colour, lighter or darker by `k` (-1..1) and a touch warmer when lighter. */
function shade(hex, k) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL((hsl.h + 0.012 * k + 1) % 1, Math.min(1, hsl.s * (1 + 0.15 * Math.abs(k))), Math.min(0.97, Math.max(0.02, hsl.l + 0.5 * k * (k > 0 ? 1 - hsl.l : hsl.l))));
  return `#${c.getHexString()}`;
}

/** One loaded brush stroke from a to b: a wobbling line that thins at its ends. */
function stroke(ctx, rnd, ax, ay, bx, by, width, color, alpha = 1) {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const bend = (rnd() - 0.5) * 0.12 * len;
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo((ax + bx) / 2 + nx * bend, (ay + by) / 2 + ny * bend, bx, by);
  ctx.stroke();
  // The bristles split: a few thin lines of a neighbouring tone inside the stroke.
  for (let i = 0; i < 2; i++) {
    const o = (rnd() - 0.5) * width * 0.7;
    ctx.globalAlpha = alpha * 0.35;
    ctx.strokeStyle = shade(parseInt(color.slice(1), 16), (rnd() - 0.5) * 0.3);
    ctx.lineWidth = Math.max(1, width * 0.12);
    ctx.beginPath();
    ctx.moveTo(ax + nx * o, ay + ny * o);
    ctx.quadraticCurveTo((ax + bx) / 2 + nx * (bend + o), (ay + by) / 2 + ny * (bend + o), bx + nx * o, by + ny * o);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/**
 * Fill a shape with paint: a flat ground, then strokes of slightly different
 * tones laid along `angle` (radians), clipped to the shape.
 */
function wash(ctx, rnd, path, box, hex, { angle = 0, size = 10, vary = 0.1, cover = 1.3 } = {}) {
  const [x, y, w, h] = box;
  ctx.save();
  ctx.beginPath();
  path(ctx);
  ctx.clip();
  ctx.fillStyle = css(hex);
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  const cx = Math.cos(angle), sy = Math.sin(angle);
  const count = Math.ceil(((w * h) / (size * size * 6)) * cover);
  for (let i = 0; i < count; i++) {
    const px = x + rnd() * w, py = y + rnd() * h, l = size * (2 + rnd() * 5);
    stroke(ctx, rnd, px - cx * l, py - sy * l, px + cx * l, py + sy * l, size * (0.6 + rnd() * 0.8), shade(hex, (rnd() - 0.5) * 2 * vary), 0.55);
  }
  ctx.restore();
}
const rect = (x, y, w, h) => (ctx) => ctx.rect(x, y, w, h);
const poly = (pts) => (ctx) => {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
};

function canvasTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Light falls in four flat tones, as if each were mixed and laid down separately.
let tones = null;
function toneMap() {
  if (!tones) {
    tones = new THREE.DataTexture(new Uint8Array([120, 178, 228, 255]), 4, 1, THREE.RedFormat);
    tones.magFilter = tones.minFilter = THREE.NearestFilter;
    tones.needsUpdate = true;
  }
  return tones;
}

const painted = new Map();
/**
 * A painted surface of one colour: strokes running the length of the part,
 * a loose darker line round each face.
 */
export function paintedMaterial(hex, { seed = 1 } = {}) {
  const key = `${hex}:${seed}`;
  if (painted.has(key)) return painted.get(key);
  if (typeof document === "undefined") return new THREE.MeshLambertMaterial({ color: hex });
  const S = 128;
  const canvas = Object.assign(document.createElement("canvas"), { width: S, height: S });
  const ctx = canvas.getContext("2d");
  const rnd = rng(hex ^ (seed * 7919));
  wash(ctx, rnd, rect(0, 0, S, S), [0, 0, S, S], hex, { angle: Math.PI / 2 + (rnd() - 0.5) * 0.3, size: 13, vary: 0.24, cover: 1.5 });
  // A lighter pass where the brush was nearly dry, then ink at the edges.
  for (let i = 0; i < 6; i++) stroke(ctx, rnd, rnd() * S, rnd() * S * 0.3, rnd() * S, S * (0.7 + rnd() * 0.3), 4 + rnd() * 6, shade(hex, i % 2 ? 0.3 : -0.22), 0.4);
  const ink = shade(hex, -0.62);
  const e = 6;
  for (const [ax, ay, bx, by] of [[e, e, S - e, e], [S - e, e, S - e, S - e], [S - e, S - e, e, S - e], [e, S - e, e, e]]) {
    const j = () => (rnd() - 0.5) * 5;
    stroke(ctx, rnd, ax + j(), ay + j(), bx + j(), by + j(), 6 + rnd() * 5, ink, 0.9);
  }
  const material = new THREE.MeshToonMaterial({ map: canvasTexture(canvas), gradientMap: toneMap() });
  painted.set(key, material);
  return material;
}

// --- Skis ---
// One canvas per model. Across it (v): the left ski's top sheet, the right
// ski's top sheet (so a picture can run across the pair), the base, the
// sidewall. Along it (u): tail to tip.
const W = 1024, H = 320, BAND = 96;
export const SKI_BANDS = { l: [0, BAND / H], r: [BAND / H, (2 * BAND) / H], base: [(2 * BAND) / H, (3 * BAND) / H], side: (3 * BAND + 16) / H };

const ART = {
  // White race ski: black tip and tail cut on the diagonal, a black slash through the forebody, red and yellow pinstripes.
  race(ctx, rnd) {
    const P = 2 * BAND;
    wash(ctx, rnd, rect(0, 0, W, P), [0, 0, W, P], 0xf3f2ec, { size: 12, vary: 0.05 });
    for (const top of [0, BAND]) {
      const y0 = top, y1 = top + BAND;
      wash(ctx, rnd, poly([[W * 0.8, y0], [W, y0], [W, y1], [W * 0.74, y1]]), [W * 0.74, y0, W * 0.26, BAND], 0x14161b, { size: 9, vary: 0.2 });
      wash(ctx, rnd, poly([[0, y0], [W * 0.13, y0], [W * 0.09, y1], [0, y1]]), [0, y0, W * 0.13, BAND], 0x14161b, { size: 9, vary: 0.2 });
      wash(ctx, rnd, poly([[W * 0.6, y0], [W * 0.66, y0], [W * 0.58, y1], [W * 0.52, y1]]), [W * 0.52, y0, W * 0.14, BAND], 0x14161b, { size: 8, vary: 0.2 });
      wash(ctx, rnd, poly([[W * 0.675, y0], [W * 0.695, y0], [W * 0.615, y1], [W * 0.595, y1]]), [W * 0.59, y0, W * 0.11, BAND], 0xe3262d, { size: 5, vary: 0.12 });
      // Pinstripes down the inside edge, and a row of dashes by the binding.
      const inner = top === 0 ? y1 - 30 : y0 + 30;
      stroke(ctx, rnd, W * 0.14, inner, W * 0.5, inner, 5, "#e3262d", 0.95);
      stroke(ctx, rnd, W * 0.14, inner + (top === 0 ? -9 : 9), W * 0.42, inner + (top === 0 ? -9 : 9), 3, "#f4c20d", 0.95);
      for (let i = 0; i < 7; i++) stroke(ctx, rnd, W * (0.3 + i * 0.022), y0 + BAND * 0.5 - 7, W * (0.3 + i * 0.022) + 8, y0 + BAND * 0.5 + 7, 4, "#14161b", 0.85);
    }
    // Base: black, white bars on the diagonal, one red.
    const b0 = 2 * BAND;
    wash(ctx, rnd, rect(0, b0, W, BAND), [0, b0, W, BAND], 0x121317, { size: 12, vary: 0.25 });
    [0.18, 0.26, 0.34, 0.62, 0.7].forEach((u, i) => {
      wash(ctx, rnd, poly([[W * u, b0], [W * (u + 0.045), b0], [W * (u + 0.1), b0 + BAND], [W * (u + 0.055), b0 + BAND]]), [W * u, b0, W * 0.1, BAND], i === 3 ? 0xe3262d : 0xf3f2ec, { size: 7, vary: 0.1 });
    });
    return 0xe3262d;
  },

  // Dark all-mountain ski: charcoal brushed on the diagonal, a red tip burning to orange, a grey ridge line, red tail.
  allMountain(ctx, rnd) {
    const P = 2 * BAND;
    wash(ctx, rnd, rect(0, 0, W, P), [0, 0, W, P], 0x1d2026, { angle: 0.5, size: 11, vary: 0.35 });
    for (const top of [0, BAND]) {
      const y0 = top, y1 = top + BAND, mid = top + BAND / 2;
      wash(ctx, rnd, rect(W * 0.8, y0, W * 0.2, BAND), [W * 0.8, y0, W * 0.2, BAND], 0xd3302a, { angle: 0.5, size: 10, vary: 0.15 });
      wash(ctx, rnd, rect(W * 0.9, y0, W * 0.1, BAND), [W * 0.9, y0, W * 0.1, BAND], 0xee7a1e, { angle: 0.5, size: 10, vary: 0.15 });
      for (let i = 0; i < 26; i++) stroke(ctx, rnd, W * (0.78 + rnd() * 0.05), y0 + rnd() * BAND, W * (0.82 + rnd() * 0.05), y0 + rnd() * BAND, 5 + rnd() * 5, rnd() < 0.5 ? "#d3302a" : "#1d2026", 0.7);
      for (let i = 0; i < 16; i++) stroke(ctx, rnd, W * (0.88 + rnd() * 0.03), y0 + rnd() * BAND, W * (0.91 + rnd() * 0.03), y0 + rnd() * BAND, 5 + rnd() * 4, rnd() < 0.5 ? "#ee7a1e" : "#d3302a", 0.7);
      wash(ctx, rnd, rect(0, y0, W * 0.07, BAND), [0, y0, W * 0.07, BAND], 0xd3302a, { size: 8, vary: 0.15 });
      // A mountain ridge down the ski in one grey line, and a hairline beside it.
      let px = W * 0.12, py = mid;
      for (let i = 1; i <= 22; i++) {
        const nx = W * (0.12 + (0.62 * i) / 22), ny = mid + (i % 2 ? -1 : 1) * (6 + rnd() * 16);
        stroke(ctx, rnd, px, py, nx, ny, 3.2, "#9aa0aa", 0.9);
        px = nx;
        py = ny;
      }
      stroke(ctx, rnd, W * 0.1, top === 0 ? y1 - 14 : y0 + 14, W * 0.78, top === 0 ? y1 - 14 : y0 + 14, 2.5, "#ee7a1e", 0.9);
    }
    const b0 = 2 * BAND;
    wash(ctx, rnd, rect(0, b0, W, BAND), [0, b0, W, BAND], 0xd3302a, { size: 12, vary: 0.12 });
    for (let i = 0; i < 6; i++) {
      const u = W * (0.14 + i * 0.13);
      wash(ctx, rnd, poly([[u, b0], [u + 34, b0], [u + 82, b0 + BAND / 2], [u + 34, b0 + BAND], [u, b0 + BAND], [u + 48, b0 + BAND / 2]]), [u, b0, 84, BAND], 0x16181d, { size: 7, vary: 0.25 });
    }
    return 0x1d2026;
  },

  // Powder ski: one landscape across the pair. Night at the tails, ridges stepping up through blues, a low sun at the tips.
  powder(ctx, rnd) {
    const P = 2 * BAND;
    const sky = [[0, 0x141a3c], [0.3, 0x1f3f7a], [0.52, 0x2f77b8], [0.68, 0x57b7b0], [0.8, 0xf0a868], [0.9, 0xf3b23a], [1, 0xe8743a]]; // the tips stay strong enough to read on snow
    for (let i = 0; i < sky.length - 1; i++) {
      const x0 = W * sky[i][0], x1 = W * sky[i + 1][0];
      wash(ctx, rnd, rect(x0, 0, x1 - x0 + 1, P), [x0, 0, x1 - x0, P], sky[i][1], { angle: Math.PI / 2, size: 12, vary: 0.12 });
    }
    // Blend the bands with strokes across the ski.
    for (let i = 0; i < 260; i++) {
      const u = rnd(), k = sky.findIndex((s) => s[0] > u) - 1, x = W * u + (rnd() - 0.5) * 50;
      stroke(ctx, rnd, x, rnd() * P, x + (rnd() - 0.5) * 16, rnd() * P, 8 + rnd() * 10, shade(sky[Math.max(0, k)][1], (rnd() - 0.5) * 0.25), 0.35);
    }
    // The sun, split between the two skis, with rings.
    const sx = W * 0.82, sy = BAND;
    for (const [r, c, a] of [[62, 0xf7d98a, 0.35], [46, 0xfbe9a8, 0.6], [30, 0xfff6d6, 0.95]]) {
      ctx.globalAlpha = a;
      ctx.fillStyle = css(c);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Ridges: each a jagged line across the pair, painted back toward the tail.
    const ridges = [[0.7, 0x3a8f9c, 26], [0.58, 0x2a6aa6, 34], [0.44, 0x214c86, 40], [0.3, 0x1a2f63, 44], [0.16, 0x10183a, 30]];
    for (const [u, c, jag] of ridges) {
      const pts = [[W * (u - 0.16), 0]];
      const n = 9;
      for (let i = 0; i <= n; i++) pts.push([W * u + (i % 2 ? 1 : -0.4) * jag * (0.5 + rnd()), (P * i) / n]);
      pts.push([W * (u - 0.16), P]);
      wash(ctx, rnd, poly(pts), [W * (u - 0.16), 0, W * 0.16 + jag * 1.6, P], c, { angle: 0.2, size: 9, vary: 0.18 });
      // Snow on the sunlit faces.
      for (let i = 1; i < n; i += 2) stroke(ctx, rnd, pts[i + 1][0] - 4, pts[i + 1][1], pts[i + 1][0] - 22 - rnd() * 14, pts[i + 1][1] + (rnd() - 0.5) * 16, 4 + rnd() * 3, "#eaf4ff", 0.75);
    }
    // Stars at the tails, and three long flowing lines the length of the pair.
    for (let i = 0; i < 46; i++) {
      ctx.globalAlpha = 0.5 + rnd() * 0.5;
      ctx.fillStyle = "#fdf6d8";
      ctx.beginPath();
      ctx.arc(W * rnd() * 0.14, rnd() * P, 1 + rnd() * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const [y, c] of [[P * 0.2, 0xf5cf5a], [P * 0.52, 0xf08fa0], [P * 0.82, 0x8fe0d0]]) {
      let px = 0, py = y;
      for (let i = 1; i <= 16; i++) {
        const nx = (W * 0.72 * i) / 16, ny = y + Math.sin(i * 0.9 + y) * 13;
        stroke(ctx, rnd, px, py, nx, ny, 2.6, css(c), 0.8);
        px = nx;
        py = ny;
      }
    }
    // Base: cream, with waves in the picture's colours.
    const b0 = 2 * BAND;
    wash(ctx, rnd, rect(0, b0, W, BAND), [0, b0, W, BAND], 0xf2ead8, { size: 12, vary: 0.06 });
    [[0x1f3f7a, 0.3, 15], [0x57b7b0, 0.5, 12], [0xf5cf5a, 0.68, 9], [0xf08fa0, 0.82, 6]].forEach(([c, at, w], k) => {
      let px = W * 0.06, py = b0 + BAND * at;
      for (let i = 1; i <= 26; i++) {
        const nx = W * (0.06 + (0.88 * i) / 26), ny = b0 + BAND * at + Math.sin(i * 0.55 + k * 1.7) * 15;
        stroke(ctx, rnd, px, py, nx, ny, w, css(c), 0.9);
        px = nx;
        py = ny;
      }
    });
    return 0xf2ead8;
  },
};

/**
 * The painted material for one ski model. Give `uvFor(geometry, side)`'s
 * result to the left and right meshes so each shows its own half of the art.
 */
export function skiMaterial(id) {
  const key = `ski:${id}`;
  if (painted.has(key)) return painted.get(key);
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const ctx = canvas.getContext("2d");
  const rnd = rng(id.length * 9973 + id.charCodeAt(0));
  const sidewall = (ART[id] || ART.allMountain)(ctx, rnd);
  wash(ctx, rnd, rect(0, 3 * BAND, W, H - 3 * BAND), [0, 3 * BAND, W, H - 3 * BAND], sidewall, { size: 8, vary: 0.12 });
  const texture = canvasTexture(canvas);
  texture.flipY = false; // v runs down the canvas, as SKI_BANDS is laid out
  const material = new THREE.MeshToonMaterial({ map: texture, gradientMap: toneMap() });
  painted.set(key, material);
  return material;
}

/**
 * A copy of a ski mesh with texture coordinates for one side of the pair:
 * the top looks up its band of the top-sheet art, the underside the base,
 * the edges the sidewall. The mesh runs tail to tip along x, with z to the right.
 */
export function skiWithArt(geometry, side) {
  const g = geometry.clone();
  const pos = g.getAttribute("position"), nor = g.getAttribute("normal");
  const { min, max } = geometry.boundingBox;
  const uv = new Float32Array(pos.count * 2);
  const inset = 0.004;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - min.x) / (max.x - min.x);
    const across = (pos.getZ(i) - min.z) / (max.z - min.z);
    const ny = nor.getY(i);
    const band = ny > 0.5 ? SKI_BANDS[side] : ny < -0.5 ? SKI_BANDS.base : null;
    uv[i * 2] = Math.min(0.998, Math.max(0.002, u));
    uv[i * 2 + 1] = band ? band[0] + inset + across * (band[1] - band[0] - 2 * inset) : SKI_BANDS.side;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.boundingBox = geometry.boundingBox;
  return g;
}
