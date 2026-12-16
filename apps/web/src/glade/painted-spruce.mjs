import * as THREE from "three";

function randomStream(seed) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// One tapered brush mark. The belly and tip follow separate curves.
function stroke(ctx, color, x, y, dx, dy, width, curl) {
  const a = Math.atan2(dy, dx);
  const nx = -Math.sin(a),
    ny = Math.cos(a);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  const bend = (t, w) => [x + t * dx + nx * w, y + t * dy + ny * w];
  ctx.bezierCurveTo(
    ...bend(0.02, width),
    ...bend(0.77, curl + width * 0.45),
    x + dx,
    y + dy,
  );
  ctx.bezierCurveTo(...bend(0.63, curl - width), ...bend(0.08, -width), x, y);
  ctx.fill();
}

function paintFan(ctx, shape, snow) {
  const random = randomStream(7983 + 12539 * shape);
  const spine = (t) => 88 + 55 * t + 16 * Math.sin((5 + shape) * t + shape);
  const sprays = Array.from({ length: 10 }, (_, i) => {
    const t = i / 10;
    return {
      x: 12 + t * 197,
      y: spine(t) - random() * 27,
      length: (61 + 85 * random()) * (1 - 0.38 * t),
      reach: 26 + 47 * random() * (1 - t),
      drift: random(),
    };
  });
  stroke(ctx, "#11293b", 6, 78, 218, 88, 29, -25);
  for (const { x, y, length, reach } of sprays) {
    stroke(ctx, "#0b2232", x, y, reach, length, 35, -18);
    for (let j = 0; j < 24; j++) {
      const f = random(),
        h = random() * 0.62;
      const color = ["#102f42", "#134752", "#206260", "#378a71", "#0e263a"][
        j % 5
      ];
      stroke(
        ctx,
        color,
        x + reach * h,
        y + length * h,
        reach * (0.7 - h) + f * 28 - 9,
        length * (0.96 - h) * (0.6 + random() * 0.57),
        2 + random() * 9,
        -random() * 18,
      );
    }
    stroke(ctx, "#508b87", x, y, reach + 6, length * 0.73, 6, -21);
  }
  if (!snow) return;
  for (const { x, y, length, reach, drift } of sprays.reverse()) {
    const load = Math.max(0, snow * 1.19 - drift * 0.82);
    if (!load) continue;
    const h = length * (0.13 + load * 0.86);
    const w = 11 + 26 * load;
    const start = y - 19 * load;
    stroke(ctx, "#4e7fa5", x - 4, start, reach, h + 9, w, -16);
    stroke(ctx, "#94beda", x, start - 4, reach, h, w, -18);
    stroke(ctx, "#d4e8f1", x, start - 5, reach, h * 0.72, w * 0.9, -21);
    stroke(ctx, "#fff9e7", x, start - 10, reach + 7, h * 0.48, w * 0.7, -17);
    ctx.fillStyle = "#f9f6eb";
    ctx.beginPath();
    ctx.ellipse(
      x + reach * 0.33,
      start - 9 + h * 0.09,
      w * 0.85,
      w * 0.6,
      0.6,
      0,
      2 * Math.PI,
    );
    ctx.fill();
    for (let j = 0; j < 12; j++) {
      const f = random();
      stroke(
        ctx,
        j % 2 ? "#fffbea98" : "#96c4dd73",
        x + f * 23,
        start - 9 + random() * 18,
        reach * 0.63,
        h * random() * 0.72,
        1 + random() * 6,
        -8,
      );
    }
  }
}

// Columns vary the silhouette; rows progressively bury the needle fringe.
// Keep the same brushwork for all trees and snow settings.
function paintAtlas() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      ctx.save();
      ctx.translate(256 * col, 256 * row);
      ctx.beginPath();
      ctx.rect(6, 6, 244, 244);
      ctx.clip();
      ctx.translate(13, 12);
      ctx.scale(0.91, 0.89);
      paintFan(ctx, col, row / 3);
      ctx.restore();
    }
  }
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const grain = randomStream(1730);
  for (let i = 0; i < pixels.data.length; i += 4) {
    if (!pixels.data[i + 3]) continue;
    const noise = (grain() - 0.5) * 28;
    for (let j = i; j < i + 3; j++) pixels.data[j] += noise;
  }
  ctx.putImageData(pixels, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.premultiplyAlpha = true;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function spruceGeometry(seed = 178) {
  const random = randomStream(seed);
  const vertices = [],
    indices = [],
    uv = [],
    branches = [];
  const lean = (random() - 0.5) * 0.054;
  const axis = (y) => lean * y * y + 0.005 * Math.sin(y * 8);
  // Trunk and fans share the same indexed buffer. A negative column marks bark.
  for (const y of [0, 0.46, 0.8, 0.971]) {
    const r = 0.009 * (1 - y) + 0.001;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const j = vertices.length / 3,
        k = i === 5 ? j - 5 : j + 1;
      vertices.push(axis(y) + r * Math.cos(a), y, r * Math.sin(a));
      uv.push(0, 0);
      branches.push(Math.cos(a), Math.sin(a), -1, 0);
      if (y) indices.push(j, k, j - 6, k, k - 6, j - 6);
    }
  }

  // The short skirt intersects the snow to hide the uphill side of the root.
  const crownCount = 73,
    skirtCount = 5;
  let angle = random() * 6;
  for (let i = 0; i < crownCount + skirtCount; i++) {
    angle += 2.2 + (random() - 0.5) * 0.75;
    const skirt = i >= crownCount;
    const y = skirt
      ? 0.092 + random() * 0.025
      : 0.144 + (0.84 * (i + random())) / crownCount;
    const radius =
      (skirt ? 0.08 : 0.003 + 0.129 * Math.pow(1 - y, 0.62)) *
      (0.67 + random() * 0.65);
    const depth = skirt
      ? 0.218
      : Math.min(0.254, 0.056 + 1.19 * (1 - y)) * (0.69 + random() * 0.53);
    const rise = skirt ? -0.03 : radius * (y * 0.2 - 0.56 + random() * 0.44);
    const twist = (random() - 0.5) * 0.82;
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const column = Math.floor(random() * 4),
      exposure = random();
    // Two joined quads, bowed in plan and rolled around the branch axis.
    for (const u of [0, 0.52, 1]) {
      const j = vertices.length / 3;
      for (const v of [0, 1]) {
        const lift = (0.34 - v) * depth;
        const offset =
          lift * twist * 0.77 + (u === 0.52 ? radius * twist * 0.84 : 0);
        vertices.push(
          axis(y) + dx * radius * (u - 0.06) - dz * offset,
          y + lift + rise * u + (u === 0.52 ? depth * 0.06 : 0),
          dz * radius * (u - 0.06) + dx * offset,
        );
        uv.push(u, v);
        branches.push(dx, dz, column, exposure);
      }
      if (u) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute(
    "branch",
    new THREE.Float32BufferAttribute(branches, 4),
  );
  geometry.computeBoundingBox();
  geometry.scale(1, 1 / geometry.boundingBox.max.y, 1);
  return geometry;
}

const vertexShader = `
  attribute vec4 branch;
  uniform float snow;
  uniform float wind;
  varying vec2 brush;
  varying float light;
  void main() {
    vec3 p = position;
    p.x += wind * p.y * p.y * (0.035 + 0.01 * uv.x);
    vec2 dir = normalize((modelMatrix * instanceMatrix * vec4(branch.x, 0., branch.y, 0.)).xz);
    light = smoothstep(-.78, .75, dot(dir, vec2(-.984, .177)));
    float load = clamp(floor(snow * 3. + branch.w), 0., 3.);
    brush = (vec2(branch.z, load) + uv) * .25;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
  }
`;

const fragmentShader = `
  uniform sampler2D atlas;
  varying vec2 brush;
  varying float light;
  void main() {
    // Stop before neighboring atlas cells blur together.
    float lod = min(5., log2(1024. * max(length(dFdx(brush)), length(dFdy(brush))) + .001));
    vec4 pigment = textureLod(atlas, brush, lod);
    if (brush.x < 0.) pigment = vec4(.038, .048, .061, 1.);
    if (pigment.a < .20) discard;
    float coverage = smoothstep(.20, .74, pigment.a);
    // Collapse tiny marks into a blue wash at trail-map scale.
    pigment.rgb = mix(pigment.rgb, vec3(.132,.35,.44), .55 * smoothstep(3., 5., lod));
    vec3 tint = mix(vec3(.09, .24, .46), vec3(1., .98, .92), light);
    gl_FragColor = vec4(pigment.rgb * tint, coverage);
    #include <colorspace_fragment>
  }
`;

// Supply Y-up root matrices with tree height as uniform scale. Update the
// snow (0..1) and wind (-1..1) uniforms in place. The mesh owns its resources;
// remove it from the scene and call dispose() when replacing the stand.
export function paintedSpruces(matrices, { seed = 178, snow = 0.8 } = {}) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      atlas: { value: paintAtlas() },
      snow: { value: snow },
      wind: { value: 0 },
    },
    alphaToCoverage: true,
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
  });
  const trees = new THREE.InstancedMesh(
    spruceGeometry(seed),
    material,
    matrices.length,
  );
  matrices.forEach((matrix, i) => trees.setMatrixAt(i, matrix));
  trees.instanceMatrix.needsUpdate = true;
  trees.addEventListener("dispose", () => {
    material.uniforms.atlas.value.dispose();
    material.dispose();
    trees.geometry.dispose();
  });
  return trees;
}
