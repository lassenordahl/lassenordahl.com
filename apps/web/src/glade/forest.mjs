import * as THREE from "three";
import { heightAt } from "./terrain.mjs";
import { paintedSpruces, crownRatio, randomStream } from "./painted-spruce.mjs";

// Height is a percentage of tile width. Reserve space for the largest
// crowns first, then fill gaps at smaller sizes so survivors never move.
export function planting(geometry) {
  const rand = randomStream(178);
  const span = geometry.parameters.width;
  const candidates = [];
  for (let i = 0; i < 4500; i++) {
    const u = rand() - 0.5,
      v = rand() - 0.5;
    const lane = 0.08 * Math.sin(v * 10) + 0.04 * Math.sin(v * 19);
    const patch = Math.sin(18 * u + 7 * v) + Math.cos(24 * v - 5 * u);
    if (
      Math.abs(u - lane) < 0.055 + 0.026 * patch ||
      rand() > 0.6 + 0.33 * patch
    )
      continue;
    const x = span * u,
      z = span * v;
    const scale = ((0.68 + 0.54 * rand()) * span) / 100;
    const width = 0.79 + 0.32 * rand();
    const radius = (scale * width * crownRatio) / 2;
    const edge = span * (0.5 - Math.max(Math.abs(u), Math.abs(v)));
    candidates.push({
      x,
      z,
      scale,
      width,
      radius,
      edge,
      form: rand(),
      tint: 0.8 + rand() * 0.35,
    });
  }

  const sites = [];
  for (let size = 24; size >= 2; size -= 0.5) {
    for (const site of candidates) {
      if (site.maxSize || site.edge < size * site.radius) continue;
      if (
        sites.some((other) => {
          const gap = size * 1.35 * (site.radius + other.radius);
          return (site.x - other.x) ** 2 + (site.z - other.z) ** 2 < gap * gap;
        })
      )
        continue;
      site.maxSize = size;
      site.y = heightAt(geometry, site.x, site.z);
      sites.push(site);
    }
  }
  return sites;
}

export function forest(ground) {
  const { geometry } = ground;
  const sites = planting(geometry);
  const trees = paintedSpruces(sites);
  const matrix = new THREE.Matrix4();
  const color = geometry.attributes.color;
  const daylight = color.array.slice();
  const { width, widthSegments: n } = geometry.parameters;
  const step = width / n;

  // A cool wash under each crown, on the existing terrain vertices.
  function shade(x, z, radius) {
    const col = (x + width / 2) / step,
      row = (z + width / 2) / step;
    const r = Math.max(1, radius / step);
    for (
      let j = Math.max(0, Math.ceil(row - r));
      j <= Math.min(n, row + r);
      j++
    ) {
      for (
        let i = Math.max(0, Math.ceil(col - r));
        i <= Math.min(n, col + r);
        i++
      ) {
        const index = j * (n + 1) + i;
        const a = Math.max(0, 1 - ((i - col) ** 2 + (j - row) ** 2) / (r * r));
        color.setXYZ(
          index,
          color.getX(index) * (1 - 0.64 * a),
          color.getY(index) * (1 - 0.46 * a),
          color.getZ(index) * (1 - 0.18 * a),
        );
      }
    }
  }

  function resize(size) {
    color.array.set(daylight);
    trees.count = 0;
    for (const site of sites) {
      if (!size || site.maxSize < size) break;
      const h = size * site.scale;
      matrix.makeScale(h, h, h).setPosition(site.x, site.y - 0.02 * h, site.z);
      trees.setMatrixAt(trees.count++, matrix);
      shade(site.x + 0.09 * h, site.z, size * site.radius * 1.6);
    }
    trees.instanceMatrix.needsUpdate = true;
    color.needsUpdate = true;
    return trees.count;
  }
  return { trees, resize };
}
