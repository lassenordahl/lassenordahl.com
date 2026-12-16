// v1 fixes the seed, site, planting order and crown spacing.
export function shareURL(base, size, visible, camera, target) {
  const url = new URL(base);
  url.hash = "";
  url.search = new URLSearchParams({
    v: 1,
    size,
    trees: Number(visible),
    zoom: camera.zoom,
    eye: camera.position.toArray().join(","),
    focus: [target.x, target.z].join(","),
  });
  return url.href;
}

export function readView(search) {
  const params = new URLSearchParams(search);
  if (params.get("v") !== "1") return null;
  const size = Number(params.get("size"));
  const zoom = Number(params.get("zoom"));
  const trees = params.get("trees");
  const eye = params.get("eye")?.split(",").map(Number);
  const focus = params.get("focus")?.split(",").map(Number);
  if (
    !(size >= 0.5 && size <= 4 && Number.isInteger(size * 10)) ||
    !(zoom >= 0.65 && zoom <= 15) ||
    !["0", "1"].includes(trees) ||
    eye?.length !== 3 ||
    focus?.length !== 2 ||
    ![...eye, ...focus].every((value) => Math.abs(value) < 50)
  )
    return null;
  return { size, visible: trees === "1", zoom, eye, focus };
}
