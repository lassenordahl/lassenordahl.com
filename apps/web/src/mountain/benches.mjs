import * as T from "three";
// Work in the existing mountain grid so the snow, rock and terrain light stay continuous.
export function settle(g, h, routes) {
  const p = g.attributes.position.array,
    snow = g.attributes.snow.array;
  const ends = routes
    .flatMap((line) => [line[0], line.at(-1)])
    .map(({ x, z }) => ({ x, z, y: h(x, z) }));
  for (const { x, z, y } of ends) {
    const dx = h(x + 0.22, z) - h(x - 0.22, z),
      dz = h(x, z + 0.22) - h(x, z - 0.22);
    const len = Math.hypot(dx, dz) || 1;
    for (let i = 0; i < p.length; i += 3) {
      const a = p[i] - x,
        b = p[i + 2] - z;
      if (Math.abs(a) > 0.56 || Math.abs(b) > 0.56) continue;
      const uphill = (a * dx + b * dz) / len,
        across = (b * dx - a * dz) / len;
      const seam = Math.sin(28 * across + 5 * uphill) + 0.35 * Math.sin(61 * across - 11 * uphill);
      const d = Math.hypot(uphill, across * 0.82);
      const t = Math.min(1, Math.max(0, (d - 0.16) / (0.25 + 0.035 * seam)));
      const weight = 1 - t * t * (3 - 2 * t);
      if (!weight) continue;
      const bed = y + 0.105 * uphill + 0.009 * seam + 0.005 * Math.sin(48 * uphill);
      const change = weight * (bed - p[i + 1]);
      p[i + 1] += Math.max(-0.092, Math.min(0.105, change));
      const exposed = uphill < -0.138 + 0.035 * seam && change > 0.02;
      const depth = exposed ? 0.003 : 0.04 + 0.009 * seam;
      snow[i / 3] += Math.min(1, weight * 1.8) * (depth - snow[i / 3]);
    }
  }
  g.computeVertexNormals();
}

// Split bedrock ledges on the downhill shoulders, with a separate snow lip.
export function outcrops(h, routes) {
  const vertices = [],
    depth = [];
  function face(a, b, c) {
    for (const [x, y, z, d] of [a, b, c]) {
      vertices.push(x, y, z);
      depth.push(d);
    }
  }
  for (const path of routes)
    for (const center of [path[0], path.at(-1)]) {
      const { x, z } = center;
      const dx = h(x + 0.21, z) - h(x - 0.21, z),
        dz = h(x, z + 0.21) - h(x, z - 0.21);
      const len = Math.hypot(dx, dz) || 1,
        u = dx / len,
        v = dz / len;
      const point = (a, b, y, d) => [x + a * u + b * v, y, z + a * v - b * u, d];
      let state = Math.round(1e6 * x);
      const rand = () => (state = (1664525 * state + 1013904223) >>> 0) / 4294967296;
      for (const side of [-1, 1]) {
        const count = 2 + Math.floor(rand() * 3);
        for (let k = 0; k < count; k++) {
          const a = -0.157 - 0.062 * k - 0.044 * rand(),
            b = side * (0.153 + 0.155 * rand());
          const [cx, , cz] = point(a, b, 0, 0);
          const along = path[1].x - path[0].x,
            forward = path[1].z - path[0].z;
          const reach = Math.hypot(along, forward);
          const cross = ((cx - x) * forward - (cz - z) * along) / reach;
          if (Math.abs(cross) < 0.17) continue;
          const y = Math.min(h(x, z) - 0.02, h(cx, cz) + 0.012 + 0.024 * rand());
          const w = 0.059 + 0.061 * rand(),
            l = 0.049 + 0.032 * rand();
          const ring = [];
          for (let i = 0; i < 8; i++) {
            const angle = (i * Math.PI) / 4;
            const da = l * Math.sin(angle) * (0.7 + 0.52 * rand()),
              db = w * Math.cos(angle) * (0.74 + 0.44 * rand());
            const cap = y + 0.51 * da + 0.013 * rand();
            const [px, , pz] = point(a + da, b + db, 0, 0);
            ring.push([
              point(a + da * 0.66, b + db * 0.75, cap + 0.012, 0.05),
              point(a + da, b + db, cap, 0.025),
              point(a + da - 0.007, b + db, cap - 0.009, 0.002),
              point(a + da * 1.14 - 0.015, b + db * 1.17, cap - 0.036 - 0.023 * rand(), 0.001),
              point(
                a + da * 1.34 - 0.034,
                b + db * 1.4,
                Math.min(cap - 0.112, h(px, pz) - 0.134),
                0.001,
              ),
            ]);
          }
          for (let i = 0; i < 8; i++) {
            const A = ring[i],
              B = ring[(i + 1) % 8];
            face(point(a, b, y + 0.026, 0.07), B[0], A[0]);
            for (let j = 0; j < 4; j++) {
              face(A[j], B[j], B[j + 1]);
              face(A[j], B[j + 1], A[j + 1]);
            }
          }
        }
      }
    }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute("snow", new T.Float32BufferAttribute(depth, 1));
  g.computeVertexNormals();
  return g;
}
