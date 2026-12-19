import { brush, paintRoof, ink, ember } from "./pigment.mjs";
import * as T from "three";

const gauge = 0.088; // half spacing; one metre is about .03 scene units
const top = (route, i) => route[i].y + (route[i].extension ?? 0) + (i === 0 || i === route.length - 1 ? 0.215 : 0.47);
function cable(route, i, t) {
  return top(route, i) * (1 - t) + top(route, i + 1) * t - 0.028 * 4 * t * (1 - t);
}

// Search only two separated sectors of the visible face, not every spine.
export function planRoutes(heightAt, seed = 178, blocked = () => false) {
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
      if (route.some(({ x, z }) => blocked(x, z, step / 2 + 0.3))) continue;
      const extension = requiredExtension(route, heightAt);
      score -= 3 * extension;
      if (extension < 0.15 && score > best) {
        best = score;
        winner = route;
      }
    }
    if (winner) routes.push(winner);
  }
  return routes;
}

// More chairs for the lower mountain: straight lines up the fall line from near the foot of the core,
// each clear of what is `closed` and well apart from the lifts already standing and from one another.
export function extraRoutes(heightAt, seed, closed, standing = [], { most = 3, reach = 26.5 } = {}) {
  let s = (seed ^ 0x11f7) >>> 0;
  const random = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296;
  const found = [];
  for (let trial = 0; trial < 6000; trial++) {
    const angle = random() * 2 * Math.PI, bearing = angle + (random() - 0.5) * 0.5;
    const u = Math.sin(bearing), v = Math.cos(bearing);
    const radius = 17 + random() * (reach - 17);
    const x0 = radius * Math.sin(angle), z0 = radius * Math.cos(angle);
    const spans = 6 + Math.floor(4 * random()), step = 1.5;
    const h = (d, w = 0) => heightAt(x0 - d * u - w * v, z0 - d * v + w * u);
    const route = Array.from({ length: spans + 1 }, (_, i) => ({ x: x0 - i * step * u, y: h(i * step), z: z0 - i * step * v }));
    if (route.some(({ x, z }) => Math.max(Math.abs(x), Math.abs(z)) > reach || Math.hypot(x, z) < 5)) continue;
    if (!(route[spans].y - route[0].y > 3)) continue;
    let score = 0, ok = true;
    for (let i = 0; i <= spans && ok; i++) {
      const d = i * step;
      if (i === 0 || i === spans) {
        let uneven = 0;
        for (const w of [-0.13, 0.13]) for (const e of [-0.18, 0.18]) uneven = Math.max(uneven, Math.abs(h(d + e, w) - route[i].y));
        if (uneven > 0.19) ok = false;
        score -= uneven;
      }
      if (i > 0) {
        const grade = (top(route, i) - top(route, i - 1)) / step;
        if (grade < 0.02 || grade > 1.1) ok = false;
        score -= Math.abs(grade - 0.45) * 0.045;
      }
      // Clear all along, not only at the towers.
      for (const e of i < spans ? [0, 0.5] : [0]) if (closed(x0 - (d + e * step) * u, z0 - (d + e * step) * v, 0.9)) ok = false;
    }
    if (!ok || requiredExtension(route, heightAt) > 0.3) continue;
    found.push({ route, score: score + 0.02 * spans });
  }
  found.sort((a, b) => b.score - a.score);
  const apart = (a, b, gap) => a.every((p) => b.every((q) => Math.hypot(p.x - q.x, p.z - q.z) > gap));
  const routes = [];
  for (const { route } of found) {
    if (routes.length >= most) break;
    if (standing.every((line) => apart(route, line, 4)) && routes.every((line) => apart(route, line, 8))) routes.push(route);
  }
  return routes;
}

const iron = 0x273454;
const up = new T.Vector3(0, 1, 0);

// Arc length, not horizontal distance, sets the speed of the haul rope.
// The last point is the first grip again, with one complete turn of yaw.
function circuit(route, length) {
  const points = [];
  function add(x, y, z, yaw) {
    const last = points.at(-1);
    const d = last ? last.d + Math.hypot(x - last.x, y - last.y, z - last.z) : 0;
    points.push({ x, y, z, yaw, d });
  }
  const step = length / (route.length - 1);
  const line = [{ z: 0, y: top(route, 0) }];
  for (let i = 0; i < route.length - 1; i++) {
    // Hold the rope level through the opening, then climb outside the eave.
    const a = i * step + (i === 0 ? 0.215 : 0);
    const b = (i + 1) * step - (i === route.length - 2 ? 0.215 : 0);
    if (i === 0) line.push({ z: a, y: top(route, 0) });
    for (let j = 1; j <= 8; j++) line.push({ z: a + ((b - a) * j) / 8, y: cable(route, i, j / 8) });
  }
  line.push({ z: length, y: top(route, route.length - 1) });
  for (const sign of [1, -1]) {
    const yaw = sign === 1 ? 0 : -Math.PI;
    for (const { y, z } of line) add(sign * gauge, y, z, yaw);
    const end = line.at(-1);
    for (let j = 1; j < 24; j++) {
      const turn = (Math.PI * j) / 24;
      add(sign * gauge * Math.cos(turn), end.y, end.z + sign * gauge * Math.sin(turn), yaw - turn);
    }
    line.reverse();
  }
  add(gauge, line[0].y, 0, -2 * Math.PI);
  return points;
}

// Bake the repeated parts in route-local coordinates into a single draw call.
// The rope stays level through the station, unlike the chord between
// supports. Survey the swept seat width on the actual cable after settling.
function requiredExtension(route, heightAt) {
  const first = route[0], last = route.at(-1);
  const length = Math.hypot(last.x - first.x, last.z - first.z);
  const u = (last.x - first.x) / length, v = (last.z - first.z) / length;
  const path = circuit(route, length);
  let extension = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const count = Math.ceil((b.d - a.d) / 0.02);
    for (let j = 0; j < count; j++) {
      const t = j / count;
      const y = a.y + t * (b.y - a.y);
      for (const offset of [-0.055, 0, 0.055]) {
        const x = a.x + t * (b.x - a.x) + offset;
        const z = a.z + t * (b.z - a.z);
        const ground = heightAt(first.x + z * u + x * v, first.z + z * v - x * u);
        extension = Math.max(extension, ground + 0.15 - y);
      }
    }
  }
  return extension;
}

export function fitSupports(routes, heightAt) {
  for (const route of routes) {
    const extension = requiredExtension(route, heightAt);
    for (const p of route) p.extension = extension;
  }
}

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
        const x = 0.179 * side,
          s = z + 0.035 * out + offset;
        const base = heightAt(first.x + s * u + x * v, first.z + s * v - x * u);
        mark([x, base - 0.036, s], [x, y + 0.084, s], X, 0.019, 0.019, choose(ink));
        mark(
          [x + 0.015 * side, base - 0.006, s],
          [x + 0.015 * side, y + 0.063, s],
          Z,
          0.013,
          0.005,
          choose(ember),
          0.56,
        );
        mark([x, base - 0.025, s], [x, base + 0.023, s], Z, 0.023, 0.022, 0x516b94);
        mark([x, y - 0.067, s], [x, y + 0.077, s - 0.08 * Math.sign(offset)], X, 0.01, 0.01, 0x60282b);
      }
  }
  function terminal(z, y, out) {
    // Suspend the bullwheel from above. No central shaft or crossbar in the return.
    rod(iron, gauge - 0.012, [0, y + 0.017, z], [0, y + 0.047, z]);
    rod(iron, 0.024, [0, y + 0.04, z], [0, y + 0.085, z]);
    y += 0.062;
    const mid = z + 0.04 * out;
    for (const side of [-1, 1])
      for (const end of [false, true]) {
        const at = (a, b, c = 0) =>
          end ? [a, y + b, mid + side * (0.148 + c)] : [side * (0.155 + c), y + b, mid + a];
        const span = end ? 0.168 : 0.16;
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
          mark(at(center - 0.029, 0.083, 0.03), at(center + 0.03, 0.084, 0.03), Y, 0.014, 0.004, 0x405474);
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
        mark(at(-span - 0.02, 0.008, 0.011), at(span + 0.018, 0.009, 0.012), Y, 0.014, 0.018, choose(ink));
        mark(at(-span - 0.01, 0.109, 0.018), at(span + 0.01, 0.112, 0.016), Y, 0.015, 0.016, 0x79352a);
      }
    const roof = brush(jitter, positions, colors, indices, (p) =>
      positions.push(0.255 * p.x, y + 0.183 + 0.186 * (p.y - 1), mid + 0.19 * p.z),
    );
    paintRoof(roof, wash, 0.79, 1.06, 1, 0.655, 0.52, 0.9 * v + 0.44 * u);
  }

  function tower(z, y, extension = 0) {
    y += 0.094;
    mark([0, y - 0.6 - extension, z], [0, y + 0.083, z], X, 0.021, 0.019, iron);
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
    mark([0, y - 0.55 - extension, z], [0, y - 0.448, z], X, 0.034, 0.031, 0x53678a);
    mark([0, y - 0.468, z], [0, y - 0.38, z], X, 0.025, 0.024, accent);
    mark([-0.135, y + 0.04, z], [0.135, y + 0.04, z], Y, 0.016, 0.018, iron);
    mark([-0.129, y + 0.054, z], [0.129, y + 0.058, z], Y, 0.009, 0.018, 0xe6ecf2);
    for (const x of [-gauge, gauge]) {
      mark([0, y - 0.025, z], [x, y + 0.055, z], Z, 0.008, 0.007, iron);
      const side = Math.sign(x);
      const arm = x - side * 0.026;
      mark([arm, y - 0.097, z], [arm, y + 0.053, z], X, 0.008, 0.009, 0x526b90);
      // Inboard guide wheels leave the underside of the haul rope open.
      rod(iron, 0.012, [arm, y - 0.087, z], [x - side * 0.012, y - 0.087, z]);
      rod(0x91aedc, 0.009, [arm - side * 0.004, y - 0.087, z], [arm, y - 0.087, z]);
    }
  }
  const first = route[0],
    last = route.at(-1);
  const length = Math.hypot(last.x - first.x, last.z - first.z);
  const step = length / (route.length - 1);
  const u = (last.x - first.x) / length,
    v = (last.z - first.z) / length;
  terminal(0, top(route, 0), -1);
  terminal(length, top(route, route.length - 1), 1);
  for (let i = 1; i < route.length - 1; i++) tower(i * step, top(route, i), route[i].extension);

  const path = circuit(route, length);
  footings(0, top(route, 0), -1);
  footings(length, top(route, route.length - 1), 1);
  const solidCount = indices.length;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    const start = [a.x, a.y, a.z],
      end = [b.x, b.y, b.z];
    rod(iron, 0.004, start, end);
    mark(start, end, Y, 0.005, 0.005, 0x303955, 0.32);
  }
  const geometry = new T.BufferGeometry();
  geometry.userData.solidCount = solidCount;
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
  return { mesh, path, chair: chairGeometry(jitter, choose) };
}

function chairGeometry(jitter, choose) {
  const positions = [],
    colors = [],
    indices = [];
  const mark = brush(jitter, positions, colors, indices);
  const X = [1, 0, 0],
    Y = [0, 1, 0];

  const bar = (dy, dz, width, depth, color) =>
    mark([-0.051, dy, dz], [0.051, dy, dz], Y, width, depth, color);
  mark([0, 0, -0.009], [0, 0, 0.009], X, 0.008, 0.007, iron);
  mark([0, 0.006, 0], [0, -0.056, 0], X, 0.005, 0.005, iron);
  bar(-0.047, 0, 0.004, 0.004, iron);
  for (const edge of [-0.042, 0.042]) {
    mark([edge, -0.043, 0], [edge, -0.099, 0], X, 0.004, 0.004, iron);
    mark([edge, -0.076, -0.022], [edge, -0.078, 0.023], X, 0.004, 0.004, iron);
  }
  bar(-0.093, 0, 0.006, 0.022, choose(ink));
  bar(-0.087, 0, 0.004, 0.018, choose(ember));
  bar(-0.079, -0.016, 0.018, 0.007, choose(ink));
  bar(-0.078, -0.021, 0.011, 0.006, choose(ember));
  bar(-0.078, -0.012, 0.01, 0.005, 0xb85933);
  bar(-0.068, -0.02, 0.003, 0.006, 0xffedc1);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  return g;
}

function carriers({ mesh, path, chair }) {
  const length = path.at(-1).d;
  const speed = 0.133;
  const count = Math.round(length / 0.72);
  const seats = new T.InstancedMesh(chair, mesh.material, count);
  seats.name = "Chairs";
  seats.userData.period = length / speed;
  seats.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.geometry.computeBoundingSphere();
  seats.boundingSphere = mesh.geometry.boundingSphere.clone();
  seats.boundingSphere.radius += 0.15;
  mesh.add(seats);
  const pose = new T.Matrix4();
  return (seconds) => {
    for (let i = 0; i < count; i++) {
      const d = (seconds * speed + (i * length) / count) % length;
      let lo = 0,
        hi = path.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (path[mid].d <= d) lo = mid;
        else hi = mid;
      }
      const a = path[lo],
        b = path[hi],
        t = (d - a.d) / (b.d - a.d);
      pose.makeRotationY(a.yaw + t * (b.yaw - a.yaw));
      pose.setPosition(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y), a.z + t * (b.z - a.z));
      seats.setMatrixAt(i, pose);
    }
    seats.instanceMatrix.needsUpdate = true;
  };
}

export function lifts(heightAt, seed = 178, fixed) {
  const routes = fixed ?? planRoutes(heightAt, seed);
  const group = new T.Group();
  const lines = routes.map((route, i) => {
    const line = lineMesh(route, heightAt, i === 0 ? 0xc6442c : 0xd4792d);
    group.add(line.mesh);
    return carriers(line);
  });
  function animate(seconds) {
    for (const update of lines) update(seconds);
  }
  animate(0);
  const chairs = group.children.map((line) => line.getObjectByName("Chairs"));
  return { group, routes, animate, chairs };
}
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
