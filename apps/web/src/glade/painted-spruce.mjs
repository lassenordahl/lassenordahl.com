import * as THREE from "three";

const TAU = Math.PI * 2;
const views = 8,
  forms = 4,
  width = 192,
  height = 512;
export const crownRatio = width / height;
const { sin, cos } = Math;

export function randomStream(seed) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// Branches spiral around a bent leader. Reproject the same boughs for each
// bearing instead of rolling a new silhouette when the camera turns.
function grow(seed) {
  const rand = randomStream(seed);
  const lean = rand() * 40 - 20;
  const twist = rand() * TAU;
  const branches = [];
  for (let i = 0; i < 82; i++) {
    const t = (i + rand()) / 82;
    const angle = twist + 2.4 * i + rand() * 0.7;
    const spread = Math.pow(t, 0.58) * (1 - 0.18 * t ** 6);
    const reach =
      spread * (28 + 43 * rand()) * (1 + 0.14 * sin(t * 32 + twist));
    const drop = Math.min((30 + rand() * 53) * (0.36 + spread), 482 - t * 408);
    branches.push({
      x: lean * (1 - t) ** 3 + 5 * sin(13 * t + twist),
      y: 17 + t * 408,
      angle,
      reach,
      drop,
      radius: (5 + spread * 17) * (0.58 + rand() * 0.53),
      light: (-cos(angle) + 0.18 * sin(angle)) * 0.72 + rand() * 0.5,
      load: 0.6 + rand() * 0.6,
      seed: seed * 211 + i,
    });
  }
  return branches;
}

// Tapered strokes with slightly broken edges, in branch-local coordinates.
function dab(ctx, fill, x, y, dx, dy, r) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(
    x - r,
    y - r * 0.3,
    x + dx * 0.3 - r,
    y + dy * 0.76,
    x + dx,
    y + dy,
  );
  ctx.bezierCurveTo(
    x + dx * 0.72 + r,
    y + dy * 0.62,
    x + r,
    y - r * 0.18,
    x,
    y,
  );
  ctx.fill();
}

function paintBranch(ctx, b, snow, sun) {
  const rand = randomStream(b.seed);
  const { x, y, dx, dy, radius: r } = b;
  const lit = b.light > 0.25;
  const needles = lit
    ? ["#103e54", "#166070", "#277782", "#58958e"]
    : ["#101f39", "#102b42", "#113850", "#12516a"];
  dab(ctx, needles[0], x, y, dx, dy, r * 1.6);
  for (let i = 0; i < 35; i++) {
    const t = rand() * 0.85;
    const side = (rand() - 0.5) * 2;
    const at = x + dx * t + side * r * 0.86;
    const top = y + dy * t;
    dab(
      ctx,
      needles[Math.floor(rand() * 4)],
      at,
      top,
      side * r * 0.45 + dx * 0.17,
      (0.08 + rand() * 0.3) * dy,
      r * (0.03 + rand() * 0.23),
    );
  }
  const load = snow * b.load;
  if (!load) return;
  // Pools of overlapping snow leave blue undersides and dark trailing needles.
  const shade = lit ? "#709ac3" : "#254d7c";
  const mid = lit ? "#bbdaee" : "#487eac";
  const rim = lit ? "#fffbe7" : "#91badb";
  for (let j = 5; j >= 0; j--) {
    const t = j * 0.14 * Math.sqrt(load);
    const w = r * (0.62 + rand() * 0.57) * Math.sqrt(load);
    const cx = x + dx * t + (rand() - 0.5) * w * 0.8;
    const cy = y + dy * t;
    const h = w * (0.8 + rand() * 1.1);
    const wash = ctx.createRadialGradient(
      cx + sun * w * 0.58,
      cy - h * 0.52,
      0,
      cx,
      cy,
      h,
    );
    wash.addColorStop(0, rim);
    wash.addColorStop(0.5, mid);
    wash.addColorStop(1, shade);
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w, h, (-dx / dy) * 0.65, 0, TAU);
    ctx.fill();
    for (let k = 0; k < 9; k++) {
      const u = rand() * 1.7 - 0.85;
      const v = rand() - 0.75;
      dab(
        ctx,
        (u * sun - v > 0.7 ? rim : mid) + "88",
        cx + u * w,
        cy + v * h,
        dx * 0.06,
        h * (0.15 + rand() * 0.6),
        w * (0.04 + rand() * 0.21),
      );
    }
  }
}

// Break smooth vector edges with the same dry-brush grain on every bake.
function grain(ctx) {
  const { width: w, height: h } = ctx.canvas;
  const source = ctx.getImageData(0, 0, w, h).data;
  const result = ctx.createImageData(w, h);
  const rand = randomStream(12);
  for (let y = 3; y < h - 3; y++) {
    for (let x = 3; x < w - 3; x++) {
      const to = (y * w + x) * 4;
      const offset = Math.round(sin(0.6 * y + 0.3 * x) + rand() * 2 - 1);
      const from = to + 4 * (offset + Math.round(rand() * 4 - 2) * w);
      if (!source[from + 3]) continue;
      const pigment = (rand() - 0.5) * 26 + 5 * sin(0.9 * x + 0.2 * y);
      for (let c = 0; c < 3; c++)
        result.data[to + c] = source[from + c] + pigment;
      result.data[to + 3] = source[from + 3];
    }
  }
  ctx.putImageData(result, 0, 0);
}

function atlas(snow) {
  const canvas = document.createElement("canvas");
  canvas.width = (views + 1) * width;
  canvas.height = forms * height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  for (let row = 0; row < forms; row++) {
    const branches = grow(178 + 1161 * row);
    // A horizontal card replaces the upright one near the orbit pole.
    for (let i = branches.length - 1; i >= 0; i--) {
      const b = branches[i];
      ctx.save();
      ctx.translate((views + 0.5) * width + b.x, (row + 0.5) * height);
      ctx.rotate(b.angle - Math.PI / 2);
      paintBranch(
        ctx,
        { ...b, x: 0, y: 0, dx: 0, dy: b.reach },
        snow,
        -sin(b.angle),
      );
      ctx.restore();
    }
    for (let i = 0; i < views; i++) {
      const yaw = (TAU * i) / views;
      ctx.save();
      ctx.translate((i + 0.5) * width, row * height);
      ctx.beginPath();
      ctx.rect(-width / 2 + 2, 2, width - 4, height - 4);
      ctx.clip();
      const projected = branches.map((b) => {
        const z = b.reach * sin(b.angle + yaw);
        return {
          ...b,
          x: b.x * cos(yaw),
          dx: b.reach * cos(b.angle + yaw),
          dy: b.drop + z * 0.48,
          depth: z - b.y * 0.83,
        };
      });
      const leader = projected[0];
      dab(ctx, "#17283a", leader.x, 11, -leader.x, 501, 12);
      projected.sort((a, b) => a.depth - b.depth);
      for (const b of projected)
        paintBranch(ctx, b, snow, -cos(yaw) - 0.18 * sin(yaw));
      ctx.restore();
    }
  }
  grain(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.premultiplyAlpha = true;
  return texture;
}

// Matrices position and uniformly scale upright unit trees, in world space.
// Bake on setup or snow change, never on orbit. Positive wind bends in +X.
export function paintedSpruces(sites, { snow = 0.8, wind = 0 } = {}) {
  const map = atlas(THREE.MathUtils.clamp(snow, 0, 1));
  const geometry = new THREE.PlaneGeometry(crownRatio, 1);
  geometry.translate(0, 0.5, 0);
  const traits = sites.flatMap((site) => [
    Math.floor(site.form * forms),
    site.width,
    site.tint,
  ]);
  geometry.setAttribute(
    "traits",
    new THREE.InstancedBufferAttribute(new Float32Array(traits), 3),
  );
  const material = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { atlas: { value: map }, wind: { value: wind } },
    vertexShader: `
      attribute vec3 traits;
      varying vec2 coord;
      varying float tint;
      uniform float wind;
      void main() {
        vec3 right = vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x);
        float yaw = atan(-right.z, right.x);
        float col = mod(floor(yaw * ${views}.0 / 6.2831853 + .5), ${views}.0);
        vec2 local = uv;
        tint = traits.z;
        vec4 root = modelMatrix * instanceMatrix[3];
        float size = length(instanceMatrix[1].xyz);
        vec3 offset = right * position.x * traits.y;
        offset.y += position.y;
        if (viewMatrix[1].z > .96) {
          col = ${views}.0;
          local.y = .5 + (uv.y - .5) * ${width / height};
          offset = vec3(position.x * traits.y, .5, .5 - local.y);
        }
        coord = (local + vec2(col, traits.x)) / vec2(${views + 1}.0, ${forms}.0);
        offset.x += wind * offset.y * traits.z;
        gl_Position = projectionMatrix * viewMatrix * (root + vec4(offset * size, 0.));
      }
    `,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec2 coord;
      varying float tint;
      void main() {
        vec4 c = texture2D(atlas, coord);
        if (c.a < .06) discard;
        // Let filtered edges wash into the terrain at small screen sizes.
        float farView = smoothstep(.002, .009, length(fwidth(coord)));
        float coverage = smoothstep(.04, .98, c.a);
        gl_FragColor = sRGBTransferEOTF(vec4(c.rgb / c.a, 1.));
        gl_FragColor.rgb *= tint;
        gl_FragColor.a = coverage * (1. - .14 * farView);
        #include <colorspace_fragment>
      }
    `,
  });
  const trees = new THREE.InstancedMesh(geometry, material, sites.length);
  trees.frustumCulled = false;
  trees.addEventListener("dispose", () => {
    geometry.dispose();
    material.dispose();
    map.dispose();
  });
  return trees;
}
