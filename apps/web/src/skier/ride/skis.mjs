// The skis you can ride, as the rider sees them.
//
// Each one points at a geometry preset in ../ski/presets.mjs (its real shape,
// mount point and mass) and adds what the shape means on snow. `ride` holds
// multipliers on the numbers in feel.mjs; `stats` are the same things on a
// 0-10 card for the picker; `look` paints the mesh; `track` is what the ski
// leaves behind.
//
// To add a pair: add its preset, then an entry here. Nothing else lists skis.
import { PRESETS } from "../ski/presets.mjs";

const def = (id, preset, o) => {
  const p = PRESETS[preset];
  return {
    id,
    preset,
    model: p.model,
    length: p.length,
    waist: p.width.waist,
    widest: Math.max(p.width.tip, p.width.tail),
    radius: p.sidecut.radius ?? p.sidecut.waist,
    mountOffset: p.mountOffset,
    twin: p.tail.rise > 0.03,
    ...o,
  };
};

export const SKIS = {
  race: def("race", "slalom", {
    name: "Race",
    blurb: "Short, narrow, full camber. A 12 m sidecut laid right over: quick, tight arcs that grip groomed snow hardest of all. Sinks in anything soft.",
    stats: { carve: 10, float: 2, stability: 9, playful: 3, pop: 5 },
    ride: {
      grip: 1.3, // edge hold
      groomGrip: 1.35, // more hold again on groomed snow, where a race edge bites
      groomDrive: 1.6, // and more push out of a clean arc there
      edgeMax: 1.34, // laid over further than the feel table's edge angle: 67° at 50°, a 4.8 m arc from 12.4 m
      edgeQuick: 1.7, // how fast it rolls onto edge
      stability: 1.25, // chatter-free speed
      pivot: 0.7, // how easily it is thrown sideways
      swing: 0.68, // rotational inertia: lower is snappier
      float: 0.22, // share of deep snow it rides on top of, at planing speed
      pop: 0.85,
      spin: 0.9,
      switchOk: false, // lands backwards cleanly
    },
    look: { top: 0xf4f4f1, tip: 0x15171c, stripe: 0xe3262d, base: 0x15171c, sidewall: 0xe3262d },
    track: { carveLine: 1.0, tail: "square" }, // pencil lines on edge
  }),
  allMountain: def("allMountain", "enforcer94", {
    name: "All-mountain",
    blurb: "Damp and strong with some tip rocker. Does everything; best at speed through chopped snow.",
    stats: { carve: 7, float: 6, stability: 8, playful: 5, pop: 6 },
    ride: { grip: 1.0, edgeQuick: 1.0, stability: 1.0, pivot: 1.0, swing: 1.0, float: 0.58, pop: 1.0, spin: 1.0, switchOk: false },
    look: { top: 0x1b1d22, tip: 0xd8322b, stripe: 0xf08a1c, base: 0xd8322b, sidewall: 0x1b1d22 },
    track: { carveLine: 0.6, tail: "round" },
  }),
  powder: def("powder", "bent110", {
    name: "Powder",
    blurb: "Wide, light, rockered twin mounted near centre. Floats and slashes; washes out on hard snow.",
    stats: { carve: 4, float: 10, stability: 5, playful: 10, pop: 8 },
    ride: { grip: 0.76, edgeQuick: 0.85, stability: 0.84, pivot: 1.4, swing: 1.15, float: 1.0, pop: 1.15, spin: 1.2, switchOk: true },
    look: { top: 0x2f6fd0, tip: 0xf2c53d, stripe: 0x52c7a3, base: 0xf2ead8, sidewall: 0xf2ead8 },
    track: { carveLine: 0.25, tail: "twin" },
  }),
};

export const SKI_IDS = Object.keys(SKIS);
export const DEFAULT_SKI = "allMountain";
