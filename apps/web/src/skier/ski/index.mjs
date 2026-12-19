// The ski module: spec -> shape, stiffness, mass, snow stations and mesh
// data. Plain JS; runs in Node and the browser. See README.md.
export { createSki, skiOf, normalizeSpec, mergeSpec, floorContact, fitCircle, circleRadius, integrate, DEG } from "./ski.mjs";
export { PRESETS, PRESET_NAMES, DEFAULT_PRESET, MATERIALS, LAYUPS, MEASURED } from "./presets.mjs";
export { stations, snowSki, torsionFactor } from "./stations.mjs";
export { meshData, sampled } from "./mesh.mjs";
export { bendSki, cantileverFrequency } from "./bend.mjs";
