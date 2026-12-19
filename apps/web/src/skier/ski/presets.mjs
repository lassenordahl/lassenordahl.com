// Ski presets and laminate materials. Every number carries a tag, as in
// ../physics/RESEARCH.md: [P] standard or paper read, [P2] quoted second-hand,
// [S] search excerpt only, [W] manufacturer/retailer/review page read,
// [T] student thesis read, [Pat] patent read, [R] recalled, unverified,
// [D] derived here. Full source list in README.md.

// Laminate materials, along the ski. E and G in Pa, rho in kg/m^3.
export const MATERIALS = {
  ptex: { E: 0.88e9, G: 0.3e9, rho: 940 }, // UHMW-PE base: E 0.85-0.9 GPa [P] Borenius 2020; G, rho [R]
  glass: { E: 22e9, G: 6e9, rho: 1900 }, // glass/epoxy: E ~20 [Pat] AT403992B, 17-25 [T] Maconi 2021, 25-35 [P] Borenius; G, rho [R]
  titanal: { E: 71e9, G: 27e9, rho: 2800 }, // E 70 [Pat] AT403992B, 72 [P] Borenius; G, rho [R]
  wood: { E: 10.9e9, G: 0.7e9, rho: 455 }, // poplar along the grain: E, rho [P] Borenius; G [R]
  topsheet: { E: 2.4e9, G: 0.9e9, rho: 1050 }, // PA/ABS [R]
  abs: { E: 2.3e9, G: 0.85e9, rho: 1050 }, // ABS sidewall [R]
  steel: { E: 206e9, G: 79e9, rho: 7850 }, // edge steel: E [T] Maconi; G, rho [R]
};

// Layups from the base up. The layer marked `core` takes whatever
// thickness is left. Thicknesses in metres.
const sandwich = ({ glass, titanal = 0, base = 0.0013, edgeHeight = 0.0021 }) => ({
  layers: [
    { material: "ptex", t: base, base: true }, // 1.27 mm [Pat] US4858945
    { material: "glass", t: glass },
    ...(titanal ? [{ material: "titanal", t: titanal }] : []),
    { material: "wood", core: true },
    ...(titanal ? [{ material: "titanal", t: titanal }] : []),
    { material: "glass", t: glass },
    { material: "topsheet", t: 0.0006 }, // [R]
  ],
  edge: { material: "steel", width: 0.0022, height: edgeHeight }, // 2.16 mm square [Pat] US4858945
  sidewall: { material: "abs", width: 0.004 }, // [R]
});

export const LAYUPS = {
  // Race: two thick titanal sheets [R]; 0.84-1.09 mm Al sheets in a 1985 race design [Pat] US4858945.
  race: sandwich({ glass: 0.0008, titanal: 0.0008 }),
  // Two 0.5 mm titanal sheets, as in the e-Titan's name [R]; FRP 0.76-1.52 mm [Pat].
  titanal: sandwich({ glass: 0.0008, titanal: 0.0005 }),
  // Glass only (the Revolt's titanal is a binding-zone plate, ignored here) [R].
  glass: sandwich({ glass: 0.0012, base: 0.0015, edgeHeight: 0.0025 }), // 1.7 mm base / 2.5 mm edges in LINE's park build [S]
};

// One measured stiffness distribution, for reference and for specs that
// want measured stiffness instead of the laminate (`stiffness.profile`).
// Brousseau & Lussier Desbiens 2018, Proceedings 2(6):316, Fig. 1a: a 171 cm
// all-mountain ski (94 mm waist, R 18 m, tip rocker, 1.57 kg), measured on
// the Sherbrooke machine. Digitised from the figure (about +/-5 N m^2);
// x from mid-sole, + assumed toward the tip [P, digitised].
export const MEASURED = {
  xalibu171: {
    name: "Xalibu 171 cm all-mountain (measured)",
    x: [-0.45, -0.4, -0.35, -0.3, -0.25, -0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65],
    EI: [85, 108, 146, 189, 246, 281, 294, 301, 311, 337, 331, 325, 326, 313, 298, 243, 189, 165, 147, 125, 99, 76, 62],
    GJ: [77, 80, 108, 132, 158, 175, 184, 199, 201, 198, 215, 219, 210, 199, 187, 165, 142, 126, 112, 98, 83, 66, 60],
  },
};

export const PRESETS = {
  // Men's World Cup GS, the kind Ted Ligety ran (HEAD; he raced the
  // i.GS RD / e-GS RD line this ski continues).
  gs: {
    name: "GS race",
    model: "HEAD WCR e-GS Rebel FIS, 193 cm",
    length: 1.93, // FIS men's GS 193-200 cm [P]
    mountOffset: -0.135, // HEAD "MP 83.0 cm", read as from the tail [W, D]
    width: { tip: 0.101, waist: 0.065, tail: 0.083 }, // [W] HEAD race guide; FIS waist <= 65, shoulder <= 103 [P]
    sidecut: { radius: 30 }, // [W]; FIS minimum 30 m [P]
    tailWidest: 0.04, // [R]
    tipShape: 2.2, // [D] planform rounding
    tailShape: 5, // [D] squarer race tail
    camber: 0.008, // [R] no source for race camber
    camberPeak: 0,
    tip: { contact: 0.13, rise: 0.055, rocker: 0 }, // full camber [W]; tip height >= 50 mm [P]
    tail: { contact: 0.035, rise: 0.008, rocker: 0 }, // tail height <= 10 mm [P]
    thickness: { max: 0.016, plateau: 0.6, taper: 1.3, tip: 0.0045, tail: 0.006 }, // [D] ski only, plate not included
    layup: LAYUPS.race,
    stiffness: null, // laminate as derived [D]
    mass: null, // not published: laminate-derived [D]
    binding: { clamp: 0.2, mass: 2.6, standHeight: 0.05 }, // plate+binding [R]; snow-to-boot-sole <= 50 mm [P]; system <= 5.1 kg [P]
    bevel: { base: 0.4, side: 2 }, // HEAD factory 0.4 deg / 88 deg [W]
  },
  slalom: {
    name: "Slalom race",
    model: "HEAD WCR e-SL Rebel FIS, 165 cm",
    length: 1.65, // FIS men's SL >= 165 cm [P]
    mountOffset: -0.09, // HEAD "MP 73.5 cm", read as from the tail [W, D]
    width: { tip: 0.119, waist: 0.0665, tail: 0.1035 }, // 118-120/66.5-67/103-104 [W]; FIS SL waist >= 63 [P]
    sidecut: { radius: 12.4 }, // 12.3-12.5 m [W]
    tailWidest: 0.04, // [R]
    tipShape: 2.2,
    tailShape: 5,
    camber: 0.008, // [R]
    camberPeak: 0,
    tip: { contact: 0.13, rise: 0.055, rocker: 0 }, // tip height >= 50 mm [P]
    tail: { contact: 0.035, rise: 0.008, rocker: 0 }, // <= 10 mm [P]
    // Tuned so the 3-point EI over 1.37 m and the forebody frequency land on
    // a measured 165 cm SL ski: 5.49 N/mm (EI_eq 294 N m^2), 11.4-12.0 Hz [P] Schwanitz 2018.
    thickness: { max: 0.014, plateau: 0.5, taper: 1.3, tip: 0.0045, tail: 0.006 },
    layup: LAYUPS.race,
    stiffness: null,
    mass: 1.84, // Nordica Dobermann SL WC 165, 3680 g/pair [W]
    binding: { clamp: 0.19, mass: 2.6, standHeight: 0.05 }, // [R]; system <= 4.6 kg [P]
    bevel: { base: 0.6, side: 4 }, // Nordica SL WC factory 0.6 / 86 deg [W]
  },
  // Default: the rig's ski. e-Titan comes in 177; the rig drew 175.
  allMountain: {
    name: "All-mountain carver",
    model: "HEAD Supershape e-Titan, 177 cm",
    length: 1.77,
    mountOffset: -0.11, // traditional all-mountain -10.9 to -11.5 cm [S] Blister
    width: { tip: 0.129, waist: 0.084, tail: 0.113 }, // [S] HEAD; Blister measured 128.5/83.5/112.5
    sidecut: { radius: 17.2 }, // [S]
    tailWidest: 0.05, // [R]
    tipShape: 2.2,
    tailShape: 3.5,
    camber: 0.006, // Blister ~9 mm on the 22/23 model [S]; 3-5 mm typical [S] Salomon; 6 mm chosen [D]
    camberPeak: 0,
    tip: { contact: 0.177, rise: 0.059, rocker: 0.012 }, // tip rocker 10% [S] HEAD; splay 59 mm [S] Blister
    tail: { contact: 0.05, rise: 0.009, rocker: 0 }, // tail rocker 0%, splay 9 mm [S]
    // Tuned so EI(x) has the measured shape and level of MEASURED.xalibu171
    // (peak 240-420 N m^2 across that paper's 12 skis [P]) [D].
    thickness: { max: 0.0145, plateau: 0.5, taper: 1.3, tip: 0.004, tail: 0.005 },
    layup: LAYUPS.titanal,
    stiffness: null,
    mass: 2.13, // Blister 2121/2147 g with plates [S]
    binding: { clamp: 0.16, mass: 1.2, standHeight: 0.03 }, // [R]
    bevel: { base: 0.7, side: 2 }, // recreational 0.5-1 / 1-3 deg [W] Race Place
  },
  // Markus Eder rides Völkl and co-developed the Revolt 121 [S].
  freerideTwin: {
    name: "Freeride twin",
    model: "Völkl Revolt 121, 184 cm",
    length: 1.84,
    mountOffset: -0.028, // 88.3 cm from the tail [S] Blister
    width: { tip: 0.143, waist: 0.121, tail: 0.135 }, // [W] freeride.com
    sidecut: { tip: 20, waist: 19, tail: 20, waistArc: 0.6 }, // "triple radius 20/19/20" [S] Newschoolers; 19.1-19.2 m nominal [W]; arc length [D]
    tailWidest: 0.3, // [R] near the end of the tail rocker
    tipShape: 2.2,
    tailShape: 2.2, // twin tip
    camber: 0.002, // "slight camber underfoot" [S]; 3 mm on similar twins [S]
    camberPeak: 0,
    tip: { contact: 0.405, rise: 0.087, rocker: 0.04 }, // splay 87 mm [S] Blister; rocker 22% (Prodigy 3: 405 mm) [S]
    tail: { contact: 0.325, rise: 0.054, rocker: 0.025 }, // splay 54 mm [S]; Prodigy 3 tail 325 mm [S]
    thickness: { max: 0.0145, plateau: 0.5, taper: 1.3, tip: 0.0045, tail: 0.0045 }, // [D]
    layup: LAYUPS.glass,
    stiffness: null,
    mass: 2.245, // Blister measured 2240/2250 g [S]
    binding: { clamp: 0.16, mass: 1.25, standHeight: 0.03 }, // Look Pivot 15 ~1245 g [S]
    bevel: { base: 1, side: 1 }, // [R] detuned freeride
  },
  // The all-mountain pair in the game (../ride/skis.mjs).
  enforcer94: {
    name: "All-mountain charger",
    model: "Nordica Enforcer 94, 179 cm",
    length: 1.79,
    mountOffset: -0.069, // factory line -6.9 cm from centre, 24/25 [S] Blister
    width: { tip: 0.1275, waist: 0.094, tail: 0.1155 }, // stated 127.5/94/115.5 [S] Nordica, Blister
    sidecut: { radius: 17.5 }, // 17.5 m at 179 [S] Nordica (17.1 on older charts)
    tailWidest: 0.06, // [R]
    tipShape: 2.2,
    tailShape: 3.2, // partial twin, squared off [R]
    camber: 0.004, // [R]
    camberPeak: 0,
    tip: { contact: 0.3, rise: 0.06, rocker: 0.02 }, // tip rocker, low splay [R]
    tail: { contact: 0.14, rise: 0.022, rocker: 0.008 }, // shallow tail rocker [R]
    thickness: { max: 0.0145, plateau: 0.5, taper: 1.3, tip: 0.004, tail: 0.005 }, // [D]
    layup: LAYUPS.titanal, // wood core between two titanal sheets [R]
    stiffness: null,
    mass: 2.1, // ~2.0-2.2 kg at 179-186 [R]
    binding: { clamp: 0.16, mass: 1.2, standHeight: 0.03 }, // [R]
    bevel: { base: 1, side: 2 }, // [R]
  },
  // The powder pair in the game (../ride/skis.mjs).
  bent110: {
    name: "Powder twin",
    model: "Atomic Bent 110, 180 cm",
    length: 1.8,
    mountOffset: -0.03, // factory line -3 cm from centre [S] Blister (188 cm)
    width: { tip: 0.133, waist: 0.11, tail: 0.124 }, // 133/110/124 at 180 [S] Atomic
    sidecut: { radius: 18 }, // 18 m at 180 [S] Atomic
    tailWidest: 0.28, // [R]
    tipShape: 2.2,
    tailShape: 2.2, // twin tip
    camber: 0.003, // [R]
    camberPeak: 0,
    tip: { contact: 0.38, rise: 0.068, rocker: 0.035 }, // splay 68 mm [S] Blister (188 cm); rocker length [R]
    tail: { contact: 0.31, rise: 0.064, rocker: 0.028 }, // splay 64 mm [S] Blister (188 cm)
    thickness: { max: 0.013, plateau: 0.5, taper: 1.3, tip: 0.004, tail: 0.004 }, // [D] light poplar build
    layup: LAYUPS.glass,
    stiffness: null,
    mass: 1.75, // 1750 g at 180 [S] Atomic
    binding: { clamp: 0.16, mass: 1.25, standHeight: 0.03 }, // [R]
    bevel: { base: 1, side: 1 }, // [R]
  },
};

export const DEFAULT_PRESET = "allMountain";
export const PRESET_NAMES = Object.keys(PRESETS);
