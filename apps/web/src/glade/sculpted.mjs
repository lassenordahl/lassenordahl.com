import * as THREE from "three";

// Local y is normalized height. Each closed sweep follows a drooping shoot;
// paint.xyz stores snow mask, pigment value and a future wind bend weight.
export function spruceGeometry(seed = 178, snow = 0.8, form = "mature") {
  snow = THREE.MathUtils.clamp(snow, 0, 1);
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const positions = [],
    indices = [],
    paint = [];
  const lean = (random() - 0.5) * 0.045;
  const spine = (y) => lean * y * y + 0.004 * Math.sin(9 * y);
  function sweep({
    x,
    y,
    z,
    angle,
    length,
    drop,
    radius,
    bend,
    detail,
    shade,
    trunk,
  }) {
    const sides = detail ? 5 : 8;
    const profile = [
      [0, 0],
      [0.24, 0.85],
      [0.54, 1],
      [0.81, 0.62],
      [1, 0],
    ];
    const rings = trunk
      ? [
          [0, 0],
          [0.04, 0.86],
          [0.58, 0.54],
          [1, 0],
        ]
      : detail
        ? [profile[0], profile[1], profile[2], profile.at(-1)]
        : profile;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    let previous;
    for (const [t, width] of rings) {
      const start = positions.length / 3;
      const pitch = Math.atan2(drop * (0.45 + 1.1 * t), length);
      for (let i = 0; i < (width ? sides : 1); i++) {
        const a = (2 * Math.PI * i) / sides + t * 0.44;
        const streak = Math.sin(i * 37 + t * 12 + angle);
        const r = radius * width * (1 + 0.13 * streak);
        const up = Math.sin(a) * r;
        const forward = length * t + up * Math.sin(pitch);
        const side = bend * t * t + Math.cos(a) * r;
        positions.push(
          x + c * forward - s * side,
          y -
            drop * t * (0.45 + 0.55 * t) +
            up * Math.cos(pitch) +
            streak * r * 0.34,
          z + s * forward + c * side,
        );
        paint.push(
          0,
          shade * (0.49 + 0.47 * t + 0.08 * streak),
          Math.max(0, positions[positions.length - 2]) ** 2,
        );
      }
      if (previous !== undefined) {
        for (let i = 0; i < sides; i++) {
          const j = (i + 1) % sides;
          if (start - previous === 1)
            indices.push(previous, start + i, start + j);
          else if (!width) indices.push(previous + i, start, previous + j);
          else
            indices.push(
              previous + i,
              start + i,
              start + j,
              previous + i,
              start + j,
              previous + j,
            );
        }
      }
      previous = start;
    }
  }
  const drift = snow > 0.03 ? snowField(positions, indices, paint) : null;
  function shoot(bough, load) {
    sweep(bough);
    if (!drift || load < 0.15) return;
    const { x, y, z, angle, length, drop, radius, bend, detail } = bough;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    for (const t of detail ? [0.42, 0.69] : [0.18, 0.44, 0.66, 0.81]) {
      const reach = t * length + radius * 0.23;
      const bulge = 1 - 0.78 * (t - 0.5) ** 2;
      drift.ball(
        x + c * reach - s * bend * t * t,
        y - drop * t * (0.45 + 0.55 * t) + radius * 0.49,
        z + s * reach + c * bend * t * t,
        radius * (0.22 + 0.99 * load) * bulge,
      );
    }
  }
  sweep({
    x: 0,
    trunk: true,
    y: -0.06,
    z: 0,
    angle: 0,
    length: 0,
    drop: -1.06,
    radius: 0.019,
    bend: 0,
    shade: 0.42,
  });
  let angle = random() * 6;
  const tiers = form === "young" ? 28 : form === "wind" ? 39 : 46;
  for (let i = 0; i < tiers; i++) {
    angle += 2.4 + (random() - 0.5) * 0.65;
    const y = 0.106 + i * 0.0187 * (45 / (tiers - 1)) + 0.022 * random();
    const scale =
      (1.09 - y ** 1.39) *
      (0.65 + 0.58 * random()) *
      (1 + 0.08 * Math.sin(y * 31));
    const reachScale =
      form === "wind" ? 1 + 0.35 * Math.cos(angle) : form === "young" ? 0.87 : 1;
    const length = reachScale * (i % 9 === 4 ? 0.149 : 0.081) * scale,
      drop = 0.144 * scale * (0.6 + 0.54 * random());
    const radius = (0.007 + 0.037 * scale) * (form === "young" ? 0.79 : 1);
    const x = spine(y),
      bend = (random() - 0.5) * radius;
    const shade = 0.81 + 0.19 * random() + 0.19 * y;
    const load =
      snow *
      (0.58 +
        0.58 * random() +
        0.25 * Math.cos(y * 18 + angle) +
        0.12 * Math.sin(y * 51));
    shoot({ x, y, z: 0, angle, length, drop, radius, bend, shade }, load);
    for (const side of [-1, 1]) {
      const offset = side * radius * 0.5;
      const reach = 0.38 + 0.28 * random();
      shoot(
        {
          x: x + Math.cos(angle) * length * 0.47 - Math.sin(angle) * offset,
          y: y - drop * 0.32,
          z: Math.sin(angle) * length * 0.47 + Math.cos(angle) * offset,
          angle: angle + side * (0.47 + 0.38 * random()),
          length: length * reach,
          drop: drop * (0.61 + 0.68 * random()),
          radius: radius * 0.48,
          bend: bend * 0.4,
          shade,
          detail: true,
        },
        load * 0.71,
      );
    }
  }
  sweep({
    x: spine(0.95),
    y: 0.918,
    z: 0,
    angle: 0,
    length: 0.008,
    drop: -0.082,
    radius: 0.013,
    bend: 0.003,
    shade: 1.16,
  });
  if (drift) {
    drift.ball(spine(0.95) + 0.006, 0.982, 0, 0.018 * Math.sqrt(snow));
    drift.ball(spine(0.95), 0.952, 0, 0.021 * Math.sqrt(snow));
    drift.mesh();
  }
  if (form === "wind") {
    for (let i = 0; i < positions.length; i += 3) {
      const y = Math.max(0, positions[i + 1]);
      positions[i] += 0.21 * y * y + 0.044 * Math.sin(y * 6) * y;
      positions[i + 1] -= 0.05 * y * y;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("paint", new THREE.Float32BufferAttribute(paint, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Direct sRGB palette for the standard Glade canvas. Use uniform scale.
export function spruceMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: `
      attribute vec3 paint;
      varying vec3 wash, n, p, localLight;
      void main(){
        localLight=vec3(1.);
        #ifdef USE_INSTANCING_COLOR
          localLight=instanceColor;
        #endif
        wash=paint;
        #ifndef USE_INSTANCING
          mat4 instanceMatrix=mat4(1.);
        #endif
        p=mat3(instanceMatrix)*position/length(instanceMatrix[0].xyz);
        n=mat3(modelMatrix)*mat3(instanceMatrix)*normal;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: `
      varying vec3 wash, n, p, localLight;
      void main(){
        vec3 sun=normalize(vec3(-1.,.7,.18));
        float diffuse=dot(normalize(n),sun);
        float key=dot(normalize(vec3(p.x,.032,p.z)),sun);
        float stroke=sin(540.*p.x+128.*p.y+630.*p.z+2.*sin(160.*p.y+200.*p.z))
          * sin(336.*p.x-420.*p.z-41.*p.y);
        float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
        float light=smoothstep(-.30,.91,.59*diffuse+.41*key+stroke*.054+fleck*.11);
        vec3 fir=mix(vec3(.027,.09,.17),vec3(.055,.54,.54),light);
        vec3 snow=mix(vec3(.125,.31,.56),vec3(1.03,1.02,.97),light);
        vec3 color=mix(fir,snow,wash.x)*(wash.y+.021*stroke)+fleck*.045;
        gl_FragColor=vec4(color*localLight,1.);
      }
    `,
  });
}

// A surface net around overlapping snowballs lets neighboring drifts coalesce.
// Build this once per prototype, not per frame or instance.
function snowField(positions, indices, paint) {
  const step = 0.014,
    width = 41,
    height = 101;
  const stride = [1, width, width * height];
  const field = new Float32Array(width * height * width).fill(1);
  const center = [20, 24, 20];
  function ball(x, y, z, r) {
    const a = x / step + center[0],
      b = y / step + center[1],
      c = z / step + center[2];
    const radius = r / step,
      blend = Math.min(0.72, radius * 0.38);
    const reach = radius + blend + 1;
    for (
      let k = Math.max(1, Math.ceil(c - reach));
      k <= Math.min(width - 2, c + reach);
      k++
    )
      for (
        let j = Math.max(1, Math.ceil(b - reach));
        j <= Math.min(height - 2, b + reach);
        j++
      )
        for (
          let i = Math.max(1, Math.ceil(a - reach));
          i <= Math.min(width - 2, a + reach);
          i++
        ) {
          const id = i + j * width + k * stride[2];
          const d =
            Math.sqrt((i - a) ** 2 + (j - b) ** 2 + (k - c) ** 2) - radius;
          const h = Math.max(blend - Math.abs(d - field[id]), 0);
          field[id] = Math.min(d, field[id]) - (0.25 * h * h) / blend;
        }
  }
  function mesh() {
    const vertices = new Int32Array(field.length);
    const corners = [
      0,
      1,
      width,
      width + 1,
      stride[2],
      stride[2] + 1,
      stride[2] + width,
      stride[2] + width + 1,
    ];
    for (let k = 0; k < width - 1; k++)
      for (let j = 0; j < height - 1; j++)
        for (let i = 0; i < width - 1; i++) {
          const id = i + j * width + k * stride[2];
          const inside = field[id] < 0;
          if (corners.every((o) => field[id + o] < 0 === inside)) continue;
          const point = [0, 0, 0];
          let hits = 0;
          // Average the zero crossings on the twelve cell edges.
          for (let axis = 0; axis < 3; axis++) {
            for (let v = 0; v < 8; v++) {
              if (v & (1 << axis)) continue;
              const start = id + corners[v];
              const a = field[start],
                b = field[start + stride[axis]];
              if (a < 0 === b < 0) continue;
              for (let n = 0; n < 3; n++) point[n] += (v >> n) & 1;
              point[axis] += a / (a - b);
              hits++;
            }
          }
          const [x, y, z] = point.map(
            (d, n) => ([i, j, k][n] - center[n] + d / hits) * step,
          );
          const index = (vertices[id] = positions.length / 3);
          positions.push(x, y, z);
          paint.push(1, 0.96 + 0.08 * y, Math.max(0, y) ** 2);
          // Each crossed edge connects the four cells that meet there.
          for (let axis = 0; axis < 3; axis++) {
            if (field[id + stride[axis]] < 0 === inside) continue;
            const u = stride[(axis + 1) % 3],
              v = stride[(axis + 2) % 3];
            const a = vertices[id - u],
              b = vertices[id - u - v],
              c = vertices[id - v];
            if (inside) indices.push(index, a, b, index, b, c);
            else indices.push(index, c, b, index, b, a);
          }
        }
  }
  return { ball, mesh };
}
