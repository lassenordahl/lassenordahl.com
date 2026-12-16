// Site 12: coordinates relative to the middle of the tile, +z downhill.
// Reserve large crowns first, filling gaps only as the slider shrinks.
export function planting(heightAt, span = 3.6) {
  let seed = 178;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const candidates = [];
  for (let i = 0; i < 2800; i++) {
    const u = rand() - 0.5,
      v = rand() - 0.5;
    const x = span * u,
      z = span * v;
    const y = heightAt(x, z);
    const cross = (heightAt(x + 0.025, z) - heightAt(x - 0.025, z)) / 0.05;
    const fall = (heightAt(x, z + 0.025) - heightAt(x, z - 0.025)) / 0.05;
    // Broken ribbons along the contours, with a winding ski line between them.
    const lane = 0.08 * Math.sin(v * 10) + 0.04 * Math.sin(v * 19);
    const patch =
      Math.sin(18 * u + 3 * y) +
      Math.cos(21 * v - 5 * u) +
      0.55 * Math.sin(32 * u + 40 * v);
    if (
      Math.hypot(cross, fall) > 1.65 ||
      Math.abs(u - lane) < 0.064 + 0.025 * patch ||
      rand() > 0.23 + 0.27 * patch
    )
      continue;
    const edge = span * (0.5 - Math.max(Math.abs(u), Math.abs(v)));
    candidates.push({
      x,
      y,
      z,
      edge,
      yaw: 2.4 * i,
      spacing: 0.23 + 0.12 * rand(),
    });
  }

  const sites = [];
  for (let tick = 40; tick >= 5; tick--) {
    const size = tick / 10;
    for (const site of candidates) {
      if (site.maxSize || site.edge < size * 0.2 * 0.21) continue;
      if (
        sites.some((other) => {
          const gap = size * 0.2 * (site.spacing + other.spacing);
          return (site.x - other.x) ** 2 + (site.z - other.z) ** 2 < gap * gap;
        })
      )
        continue;
      site.maxSize = size;
      sites.push(site);
    }
  }
  return sites;
}
