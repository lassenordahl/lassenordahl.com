import { brush, paintRoof, ink, ember } from "./pigment.mjs";
import * as T from "three";

const gauge = 0.088; // half spacing; one metre is about .03 scene units
const top = (route, i) => route[i].y + (i === 0 || i === route.length - 1 ? 0.165 : 0.44);
function cable(route, i, t) {
  return top(route, i) * (1 - t) + top(route, i + 1) * t - 0.028 * 4 * t * (1 - t);
}

// Search only two separated sectors of the visible face, not every spine.
export function planRoutes(heightAt, seed = 178) {
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const routes = [];
  for (const side of [-1, 1]) {
    let best = -Infinity,
      winner;
    for (let trial = 0; trial < 5000; trial++) {
      const angle = ((247 + side * (24 + random() * 51)) * Math.PI) / 180;
      const bearing = angle + (random() - 0.5) * 0.64;
      const u = Math.sin(bearing),
        v = Math.cos(bearing);
      const radius = 7 + random() * 3.7;
      const x0 = radius * Math.sin(angle),
        z0 = radius * Math.cos(angle);
      const spans = 4 + Math.floor(3 * random());
      const step = Math.min(1.5, (radius - 2) / spans);
      const h = (s, w = 0) => heightAt(x0 - s * u - w * v, z0 - s * v + w * u);
      const route = Array.from({ length: spans + 1 }, (_, i) => ({
        x: x0 - i * step * u,
        y: h(i * step),
        z: z0 - i * step * v,
      }));
      const rise = route[spans].y - route[0].y;
      if (!(rise > 1.55 && route[0].y > -6.5)) continue;
      let score = step * spans * 0.035;
      for (let i = 0; i <= spans; i++) {
        const y = route[i].y,
          s = i * step;
        const flank = Math.max(h(s, -0.85), h(s, 0.85));
        score += Math.min(0.45, y - flank) / (spans + 1);
        if (i === 0 || i === spans) {
          let uneven = 0;
          for (const w of [-0.13, 0.13])
            for (const d of [-0.18, 0.18]) uneven = Math.max(uneven, Math.abs(h(s + d, w) - y));
          score -= uneven;
          if (uneven > 0.19) score = -Infinity;
        }
        if (i > 0) {
          const grade = (top(route, i) - top(route, i - 1)) / step;
          if (grade < 0.02 || grade > 1.1) score = -Infinity;
          score -= Math.abs(grade - 0.45) * 0.045;
        }
      }
      if (!(score > best)) continue;
      let clear = true;
      for (let i = 0; i < spans && clear; i++)
        for (let k = 0; k <= 48; k++) {
          const t = k / 48,
            s = step * (i + t);
          if (!(cable(route, i, t) - Math.max(h(s, -gauge), h(s, gauge)) > 0.109)) {
            clear = false;
            break;
          }
        }
      if (clear) {
        best = score;
        winner = route;
      }
    }
    if (winner) routes.push(winner);
  }
  return routes;
}

const iron = 0x273454;
const up = new T.Vector3(0, 1, 0);

// Bake the repeated parts in route-local coordinates into a single draw call.
function lineMesh(route, heightAt, accent) {
  const positions = [],
    colors = [],
    indices = [];
  const round = new T.CylinderGeometry(1, 1, 1, 8);
  function part(shape, color, center, scale, rotation = new T.Quaternion()) {
    const first = positions.length / 3,
      tint = new T.Color(color ?? 0xffffff);
    const v = new T.Vector3();
    for (let i = 0; i < shape.attributes.position.count; i++) {
      v.fromBufferAttribute(shape.attributes.position, i)
        .multiply(scale)
        .applyQuaternion(rotation)
        .add(center);
      positions.push(v.x, v.y, v.z);
      colors.push(tint.r, tint.g, tint.b);
    }
    for (const index of shape.index.array) indices.push(first + index);
  }
  function rod(color, r, a, b) {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b);
    const axis = end.clone().sub(start);
    part(
      round,
      color,
      start.lerp(end, 0.5),
      new T.Vector3(r, axis.length(), r),
      new T.Quaternion().setFromUnitVectors(up, axis.normalize()),
    );
  }

  let state = Math.round(1e6 * route[0].z);
  const wash = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const choose = (palette) => palette[Math.floor(wash() * palette.length)];
  const jitter = (a) => (2 * wash() - 1) * a;
  const X = [1, 0, 0],
    Y = [0, 1, 0],
    Z = [0, 0, 1];
  const mark = brush(jitter, positions, colors, indices);
  function footings(z, y, out) {
    for (const side of [-1, 1])
      for (const offset of [-0.115, 0.115]) {
        const x = 0.142 * side,
          s = z + 0.04 * out + offset;
        const base = heightAt(first.x + s * u + x * v, first.z + s * v - x * u);
        mark([x, base - 0.036, s], [x, y + 0.046, s], X, 0.019, 0.019, choose(ink));
        mark(
          [x + 0.015 * side, base - 0.006, s],
          [x + 0.015 * side, y + 0.01, s],
          Z,
          0.013,
          0.005,
          choose(ember),
          0.56,
        );
        mark([x, base - 0.025, s], [x, base + 0.023, s], Z, 0.023, 0.022, 0x516b94);
        mark([x, y - 0.067, s], [x, y + 0.034, s - 0.08 * Math.sign(offset)], X, 0.01, 0.01, 0x60282b);
      }
  }
  function terminal(z, y, out) {
    mark([0, y - 0.24, z], [0, y + 0.041, z], X, 0.035, 0.032, iron);
    mark([-0.023, y - 0.168, z], [0, y - 0.01, z], Z, 0.016, 0.011, 0x576b91);
    rod(iron, gauge, [0, y - 0.012, z], [0, y + 0.012, z]);
    const mid = z + 0.04 * out;
    for (const side of [-1, 1])
      for (const end of [false, true]) {
        const at = (a, b, c = 0) =>
          end ? [a, y + b, mid + side * (0.148 + c)] : [side * (0.13 + c), y + b, mid + a];
        const span = end ? 0.145 : 0.16;
        const across = end ? X : Z;
        for (let i = 0; i < 5; i++) {
          const t = 0.019 + i * 0.023;
          mark(
            at(-span - 0.01, t),
            at(span + 0.01, t + jitter(0.008)),
            Y,
            0.028,
            0.015,
            choose([0xb85933, 0xc06537, 0xb25532]),
          );
        }
        for (const sign of [-1, 1]) {
          const endX = sign * (span - 0.008);
          mark(
            at(-sign * 0.025, 0.055, 0.012),
            at(endX, 0.06 + jitter(0.01), 0.013),
            Y,
            0.041,
            0.012,
            choose(ember),
            0.45,
          );
          mark(
            at(endX, 0.043, 0.021),
            at(0, 0.038 + jitter(0.009), 0.024),
            Y,
            0.015,
            0.004,
            choose(ember),
            0.7,
          );
        }
        if (end)
          for (let i = 0; i < 6; i++) {
            const span = 0.132 - i * 0.021;
            mark(at(-span, 0.113 + i * 0.011), at(span, 0.113 + i * 0.011), Y, 0.022, 0.012, 0x943e2b);
          }
        for (const sign of [-1, 1]) {
          const center = sign * span * 0.52;
          mark(
            at(center - 0.04, 0.082, 0.021),
            at(center + 0.039, 0.079, 0.021),
            Y,
            0.024,
            0.009,
            choose(ink),
          );
          mark(
            at(center - 0.029, 0.083, 0.03),
            at(center + 0.03, 0.084, 0.03),
            Y,
            0.014,
            0.004,
            0x405474,
          );
          mark(
            at(center - 0.024, 0.09, 0.034),
            at(center + 0.014, 0.088, 0.034),
            Y,
            0.004,
            0.002,
            0x98bbde,
            0.81,
          );
        }
        for (const a of [-span + 0.01, 0, span - 0.01]) {
          mark(
            at(a, -0.003, 0.017),
            at(a + jitter(0.005), end ? 0.126 : 0.117, 0.018),
            across,
            0.011,
            0.013,
            choose(ink),
          );
        }
        mark(
          at(-span - 0.02, 0.008, 0.011),
          at(span + 0.018, 0.009, 0.012),
          Y,
          0.014,
          0.018,
          choose(ink),
        );
        mark(at(-span - 0.01, 0.109, 0.018), at(span + 0.01, 0.112, 0.016), Y, 0.015, 0.016, 0x79352a);
      }
    const roof = brush(jitter, positions, colors, indices, (p) =>
      positions.push(0.224 * p.x, y + 0.183 + 0.186 * (p.y - 1), mid + 0.19 * p.z),
    );
    paintRoof(roof, wash, 0.79, 1.06, 1, 0.655, 0.52, 0.9 * v + 0.44 * u);
  }

  function tower(z, y) {
    mark([0, y - 0.506, z], [0, y + 0.083, z], X, 0.021, 0.019, iron);
    mark([-0.009, y - 0.425, z + 0.012], [0.001, y + 0.04, z + 0.012], X, 0.01, 0.008, 0x587398);
    for (const side of [-1, 1]) {
      mark(
        [-0.004, y - 0.37, z + side * 0.019],
        [0.007, y + 0.022, z + side * 0.019],
        X,
        0.008,
        0.005,
        0x506687,
        0.63,
      );
      mark(
        [-0.004, y - 0.28, z + side * 0.022],
        [0.003, y - 0.09, z + side * 0.023],
        X,
        0.003,
        0.003,
        0x8097b7,
        0.7,
      );
      mark(
        [side * 0.132, y + 0.043, z],
        [0, y + 0.06, z],
        Y,
        0.006,
        0.018,
        side === 1 ? 0xfff7d9 : 0xadc4e4,
        0.46,
      );
    }
    mark([0, y - 0.47, z], [0, y - 0.378, z], X, 0.034, 0.031, 0x53678a);
    mark([0, y - 0.398, z], [0, y - 0.31, z], X, 0.025, 0.024, accent);
    mark([-0.135, y + 0.04, z], [0.135, y + 0.04, z], Y, 0.016, 0.018, iron);
    mark([-0.129, y + 0.054, z], [0.129, y + 0.058, z], Y, 0.009, 0.018, 0xe6ecf2);
    for (const x of [-gauge, gauge]) {
      mark([0, y - 0.067, z], [x, y + 0.055, z], Z, 0.008, 0.007, iron);
      mark([x, y - 0.008, z], [x, y + 0.053, z], X, 0.011, 0.013, 0x526b90);
      mark([x, y + 0.01, z - 0.061], [x, y + 0.008, z + 0.061], X, 0.017, 0.014, iron);
      mark([x, y + 0.018, z - 0.055], [x, y + 0.023, z + 0.046], X, 0.012, 0.008, 0x91aedc);
    }
  }
  function chair(x, y, z, dir) {
    const bar = (dy, dz, width, depth, color) =>
      mark([x - 0.051, y + dy, z + dir * dz], [x + 0.051, y + dy, z + dir * dz], Y, width, depth, color);
    mark([x, y, z - 0.02], [x, y, z + 0.02], X, 0.008, 0.007, iron);
    mark([x, y + 0.006, z], [x, y - 0.056, z], X, 0.005, 0.005, iron);
    bar(-0.047, 0, 0.004, 0.004, iron);
    for (const edge of [x - 0.042, x + 0.042]) {
      mark([edge, y - 0.043, z], [edge, y - 0.099, z], X, 0.004, 0.004, iron);
      mark([edge, y - 0.076, z - 0.022], [edge, y - 0.078, z + 0.023], X, 0.004, 0.004, iron);
    }
    bar(-0.093, 0, 0.006, 0.022, choose(ink));
    bar(-0.087, 0, 0.004, 0.018, choose(ember));
    bar(-0.079, -0.016, 0.018, 0.007, choose(ink));
    bar(-0.078, -0.021, 0.011, 0.006, choose(ember));
    bar(-0.078, -0.012, 0.01, 0.005, 0xb85933);
    bar(-0.068, -0.02, 0.003, 0.006, 0xffedc1);
  }
  const first = route[0],
    last = route.at(-1);
  const length = Math.hypot(last.x - first.x, last.z - first.z);
  const step = length / (route.length - 1);
  const u = (last.x - first.x) / length,
    v = (last.z - first.z) / length;
  function seatFits(x, y, z) {
    for (const w of [x - 0.048, x, x + 0.048])
      for (const s of [z - 0.02, z, z + 0.02]) {
        const ground = heightAt(first.x + s * u + w * v, first.z + s * v - w * u);
        if (!(y - ground > 0.15)) return false;
      }
    return true;
  }
  terminal(0, top(route, 0), -1);
  terminal(length, top(route, route.length - 1), 1);
  for (let i = 1; i < route.length - 1; i++) tower(i * step, top(route, i));

  // Evaluate the hangers on the actual piecewise linear rope, not the parabola.
  const divisions = 8;
  for (const dir of [-1, 1]) {
    const x = dir * gauge;
    let next = dir === 1 ? 0.39 : 0.65;
    for (let i = 0; i < route.length - 1; i++)
      for (let j = 0; j < divisions; j++) {
        const a = (i + j / divisions) * step,
          b = (i + (j + 1) / divisions) * step;
        const low = cable(route, i, j / divisions),
          high = cable(route, i, (j + 1) / divisions);
        // Keep the continuous rope core underneath the tapered ink strokes.
        rod(iron, 0.004, [x, low, a], [x, high, b]);
        mark([x, low, a], [x, high, b], X, 0.005, 0.005, 0x303955, 0.32);
        mark([x, low + 0.003, a], [x, high + 0.003, b], X, 0.002, 0.002, 0x546687, 0.79);
        if (next >= a && next < b && next < length - 0.3) {
          const y = low + ((high - low) * (next - a)) / (b - a);
          if (seatFits(x, y, next)) chair(x, y, next, dir);
          next += 0.67;
        }
      }
  }
  const geometry = new T.BufferGeometry();
  geometry.userData.platformStart = positions.length / 3;
  footings(0, top(route, 0), -1);
  footings(length, top(route, route.length - 1), 1);
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false }),
  );
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(first.x, 0, first.z);
  mesh.rotation.y = Math.atan2(last.x - first.x, last.z - first.z);
  return mesh;
}

export function lifts(heightAt, seed = 178, fixed) {
  const routes = fixed ?? planRoutes(heightAt, seed);
  const group = new T.Group();
  routes.forEach((route, i) => group.add(lineMesh(route, heightAt, i === 0 ? 0xc6442c : 0xd4792d)));
  return { group, routes };
}

// Retain the seeded ridge corridors, but choose both ends together on broad benches.
export function fitRoutes(h, corridors, cabins, trees) {
  function benches(center) {
    const options = [];
    for (let i = -35; i <= 35; i++)
      for (let j = -35; j <= 35; j++) {
        const x = center.x + i * 0.055,
          z = center.z + j * 0.055;
        const distance = Math.hypot(i, j) * 0.055;
        if (distance > 1.92 || cabins.some(([a, b]) => Math.hypot(x - a, z - b) < 0.46)) continue;
        const y = h(x, z);
        let lo = y,
          hi = y;
        for (let u = -4; u <= 4; u++)
          for (let v = -4; v <= 4; v++) {
            if (u * u + v * v > 17) continue;
            const s = h(x + 0.055 * u, z + 0.055 * v);
            lo = Math.min(lo, s);
            hi = Math.max(hi, s);
          }
        const cost = hi - lo + distance * 0.042;
        if (hi - lo < 0.36) options.push({ x, y, z, cost });
      }
    return options.sort((a, b) => a.cost - b.cost).slice(0, 230);
  }
  return corridors.map((path) => {
    const lower = benches(path[0]),
      upper = benches(path.at(-1));
    const nearby = trees.filter(([x, , z]) => path.some((p) => Math.hypot(x - p.x, z - p.z) < 2.5));

    let best = Infinity,
      result;
    for (const a of lower)
      for (const b of upper) {
        let score = a.cost + b.cost;
        if (score >= best) continue;
        const dx = b.x - a.x,
          dz = b.z - a.z,
          len = Math.hypot(dx, dz);
        const clear = (x, z, r) => {
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (len * len)));
          return Math.hypot(x - a.x - dx * t, z - a.z - dz * t) > r;
        };
        if (cabins.some(([x, z]) => !clear(x, z, 0.34))) continue;
        score += nearby.filter(([x, , z]) => !clear(x, z, 0.22)).length * 0.004;
        if (score >= best) continue;
        for (const n of [
          path.length - 1,
          path.length,
          path.length + 1,
          path.length + 2,
          path.length + 3,
          path.length + 4,
        ]) {
          const route = Array.from({ length: n + 1 }, (_, i) => {
            const x = a.x + (i * dx) / n,
              z = a.z + (i * dz) / n;
            return { x, y: h(x, z), z };
          });
          let ok = true;
          for (let i = 0; i < n && ok; i++) {
            const grade = ((top(route, i + 1) - top(route, i)) * n) / len;
            if (grade < -0.015 || grade > 1.45) {
              ok = false;
              break;
            }
            for (let k = 0; k <= 40; k++) {
              const t = k / 40,
                x = a.x + (dx * (i + t)) / n,
                z = a.z + (dz * (i + t)) / n;
              const rope = cable(route, i, t);
              for (const w of [-0.136, -0.088, 0.088, 0.136]) {
                if (rope - h(x + (w * dz) / len, z - (w * dx) / len) < 0.105) {
                  ok = false;
                  break;
                }
              }
              if (!ok) break;
            }
          }
          if (ok) {
            best = score;
            result = route;
            break;
          }
        }
      }
    if (!result) throw new Error("No clear alignment between station benches");
    return result;
  });
}
