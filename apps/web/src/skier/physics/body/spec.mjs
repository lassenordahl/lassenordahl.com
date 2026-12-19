// Anatomical and equipment specification for the 13-body + 2-ski active ragdoll.
// All numbers from ../RESEARCH.md sections 3.2, 3.3, 4.1-4.6.
//
// Body-frame convention (matches src/skier/pose/skeleton.mjs):
//   +x = skier's left, +y = up, +z = forward.
// Each body's origin is its proximal joint (pelvis origin = pelvis joint,
// torso origin = lumbar joint, thigh origin = hip joint, etc.), except skis
// whose origin is the boot centre.

import { LENGTHS } from "../../pose/skeleton.mjs";
import { skiOf } from "../../ski/index.mjs";

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

// Lumbar sits 27% up pelvis->neck (RESEARCH 4.1).
export const LUMBAR_Y = 0.27 * LENGTHS.spine; // 0.1404 m
export const TORSO_LEN = LENGTHS.spine - LUMBAR_Y; // 0.3796 m

// Gear masses (RESEARCH 4.3): clothing (2.5 kg) distributed by segment mass share.
const BODY_MASS = 80.0;
const CLOTHING_MASS = 2.5;
const CLOTHING_SCALE = (BODY_MASS + CLOTHING_MASS) / BODY_MASS;

// Pull ski mass and length from the ski module's all-mountain preset (plus ~1.0 kg binding).
const defaultSkiModel = skiOf("allMountain");
export const SKI_SPEC = {
  length: defaultSkiModel.length, // ~1.77 m
  width: defaultSkiModel.spec.width.waist, // ~0.085 m
  thickness: 0.025,
  mass: Math.max(2.6, (defaultSkiModel.mass || 1.8) + 1.0), // ~2.8 kg with binding
  // Box inertia: pitch/yaw ~0.71, roll clamped to >= 0.01 kg m^2 (RESEARCH 4.3).
  inertia: [0.71, 0.71, 0.015], // in body frame (+x left = pitch, +y up = yaw, +z fwd = roll)
  stackHeight: 0.055, // m, ski base to boot sole
};

// 13 body segments + 2 skis.
// Inertia in body frame: [Ixx (transverse/flex), Iyy (longitudinal/twist), Izz (sagittal/side-bend)].
// Note RESEARCH 4.1 lists I_sagittal / I_transverse / I_longitudinal, which maps to [I_trans, I_long, I_sag] = [Ixx, Iyy, Izz].
export const SEGMENTS = [
  {
    name: "pelvis", parent: null,
    mass: 8.94 * CLOTHING_SCALE,
    com: [0, 0.055, 0],
    inertia: [0.055, 0.063, 0.069],
    shapes: [{ box: [0.15, 0.075, 0.10], at: [0, 0.065, 0] }],
    restPos: [0, 0, 0],
  },
  {
    name: "torso", parent: "pelvis",
    mass: 25.83 * CLOTHING_SCALE,
    com: [0, TORSO_LEN - 0.157, 0],
    inertia: [0.448, 0.281, 0.606],
    shapes: [{ box: [0.17, TORSO_LEN * 0.46, 0.11], at: [0, TORSO_LEN * 0.5, 0] }],
    restPos: [0, LUMBAR_Y, 0],
  },
  {
    name: "head", parent: "torso",
    mass: 5.55 + 0.5, // +0.5 kg helmet & goggles (RESEARCH 4.3)
    com: [0, 0.126, 0],
    inertia: [0.035, 0.024, 0.032],
    shapes: [{ sphere: 0.11, at: [0, 0.12, 0] }],
    restPos: [0, LENGTHS.spine, 0],
  },
  ...["l", "r"].flatMap((s) => {
    const sign = s === "l" ? 1 : -1;
    const hipX = sign * LENGTHS.hip;
    const shX = sign * LENGTHS.clavicle;
    return [
      {
        name: `${s}upperarm`, parent: "torso",
        mass: 2.17 * CLOTHING_SCALE,
        com: [0, -0.167, 0],
        inertia: [0.0132, 0.0046, 0.0148],
        shapes: [{ capsule: { halfHeight: 0.095, radius: 0.05 }, at: [0, -LENGTHS.upperarm / 2, 0] }],
        restPos: [shX, LENGTHS.spine, 0],
      },
      {
        name: `${s}forearm`, parent: `${s}upperarm`,
        mass: 1.78 * CLOTHING_SCALE + 0.25, // +0.25 kg pole (RESEARCH 4.3)
        com: [0, -0.177, 0],
        inertia: [0.0230, 0.0019, 0.0241],
        shapes: [{ capsule: { halfHeight: 0.09, radius: 0.042 }, at: [0, -LENGTHS.forearm / 2, 0] }],
        restPos: [shX, LENGTHS.spine - LENGTHS.upperarm, 0],
      },
      {
        name: `${s}thigh`, parent: "pelvis",
        mass: 11.33 * CLOTHING_SCALE,
        com: [0, -0.180, 0],
        inertia: [0.237, 0.049, 0.237],
        shapes: [{ capsule: { halfHeight: 0.145, radius: 0.075 }, at: [0, -LENGTHS.thigh / 2, 0] }],
        restPos: [hipX, 0, 0],
      },
      {
        name: `${s}shin`, parent: `${s}thigh`,
        mass: 3.46 * CLOTHING_SCALE,
        com: [0, -0.189, 0],
        inertia: [0.039, 0.0067, 0.040],
        shapes: [{ capsule: { halfHeight: 0.155, radius: 0.06 }, at: [0, -LENGTHS.shin / 2, 0] }],
        restPos: [hipX, -LENGTHS.thigh, 0],
      },
      {
        name: `${s}foot`, parent: `${s}shin`,
        mass: 1.10 + 2.0, // foot + 2.0 kg ski boot (RESEARCH 4.3)
        com: [0, -0.04, 0.03],
        inertia: [0.018, 0.015, 0.008], // boot + foot inertia
        shapes: [{ box: [0.055, 0.05, 0.15], at: [0, -0.045, 0.04] }], // 0.30 x 0.11 x 0.10 m boot box
        restPos: [hipX, -(LENGTHS.thigh + LENGTHS.shin), 0],
      },
      {
        name: `${s}ski`, parent: `${s}foot`, isSki: true, side: s,
        mass: SKI_SPEC.mass,
        com: [0, 0, 0.03],
        inertia: SKI_SPEC.inertia,
        shapes: [{ box: [SKI_SPEC.width / 2, SKI_SPEC.thickness / 2, SKI_SPEC.length / 2], at: [0, 0, 0.05] }],
        restPos: [hipX, -(LENGTHS.thigh + LENGTHS.shin) - 0.10, 0],
      },
    ];
  }),
];

export const SEGMENT_MAP = Object.fromEntries(SEGMENTS.map((s) => [s.name, s]));

// Boot cuff parameters (RESEARCH 3.2)
export const BOOT = {
  restLean: 15 * DEG, // neutral forward lean of shin over ski
  kForward: 690,      // N m / rad (~12 N m / deg)
  kRearward: 860,     // N m / rad (~15 N m / deg)
  cDamp: 75,          // N m s / rad
  minAngle: -10 * DEG, // rearward from rest
  maxAngle: 20 * DEG,  // forward from rest
};

// Binding release thresholds (RESEARCH 3.3, ISO 11088 / ISO 8061)
// For 315 mm sole: M_z ≈ 8.2 * Z (DIN 6.0 -> 50, 7.0 -> 58, 8.5 -> 67),
// M_y = M_z * (3.6 + 0.0065 * M_z).
export function bindingThresholds(din = 7.0) {
  const Mz = din <= 6 ? 50 * (din / 6)
    : din <= 7 ? 50 + (din - 6) * 8
    : din <= 8.5 ? 58 + ((din - 7) / 1.5) * 9
    : 67 + (din - 8.5) * 8;
  const My = Mz * (3.6 + 0.0065 * Mz);
  const phiTwist = 4.5 * DEG;   // 25 mm / 0.315 m
  const phiForward = 2.4 * DEG; // 13 mm / 0.315 m
  return {
    din, Mz, My, phiTwist, phiForward,
    kTwist: Mz / phiTwist,       // ~740 N m / rad at DIN 7
    kForward: My / phiForward,   // ~5470 N m / rad at DIN 7
  };
}

// Joint motor gains and torque caps (RESEARCH 4.5, 4.6)
export const GAINS = {
  tracking: {
    lumbar:   { k: 2200, c: 220, cap: 350 },
    neck:     { k: 220,  c: 22,  cap: 50  },
    shoulder: { k: 450,  c: 45,  cap: 100 },
    elbow:    { k: 300,  c: 30,  cap: 70  },
    hip:      { k: 2000, c: 160, cap: 350 },
    knee:     { k: 2000, c: 130, cap: 450 },
  },
  ragdoll: {
    lumbar:   { k: 35, c: 7,   cap: 40 },
    neck:     { k: 18, c: 1.5, cap: 20 },
    shoulder: { k: 5,  c: 1.5, cap: 20 },
    elbow:    { k: 2,  c: 0.8, cap: 15 },
    hip:      { k: 15, c: 4,   cap: 35 },
    knee:     { k: 8,  c: 2,   cap: 25 },
  },
};

// Joint limits (RESEARCH 4.4)
export const LIMITS = {
  lumbar: {
    coneTiltX: 17.5 * DEG, // mid-range of flex 60 / ext 25 (about +x)
    coneSagittal: 42.5 * DEG,
    coneFrontal: 30 * DEG,
    twistMin: -40 * DEG,
    twistMax: 40 * DEG,
  },
  neck: {
    coneTiltX: -5 * DEG, // mid-range of flex 50 / ext 60
    coneSagittal: 55 * DEG,
    coneFrontal: 40 * DEG,
    twistMin: -75 * DEG,
    twistMax: 75 * DEG,
  },
  hip: {
    coneTiltX: -52.5 * DEG, // femur swinging forward (+z) is negative rotation about +x!
    coneSagittal: 67.5 * DEG,
    coneFrontal: 35 * DEG,
    twistMin: -35 * DEG,
    twistMax: 40 * DEG,
  },
  knee: { min: 0, max: 140 * DEG }, // positive rotation about +x bends shin backward (-z)
  shoulder: {
    coneTiltX: -55 * DEG, // arm swinging forward (+z) is negative about +x
    coneTiltZ: 30 * DEG,  // arm swinging out (for L: +x, which is +z rot)
    coneSagittal: 115 * DEG,
    coneFrontal: 85 * DEG,
    twistMin: -70 * DEG,
    twistMax: 90 * DEG,
  },
  elbow: { min: -145 * DEG, max: 0 }, // negative rotation about +x folds forearm forward (+z)
};

// Clothing sliding friction on snow (RESEARCH 3.7): mu = 0.40 - 0.01 (v - 5), clamped 0.25..0.45.
export function clothingFriction(speed, baseMu = 0.40) {
  if (baseMu !== 0.40) return baseMu;
  return Math.max(0.25, Math.min(0.45, 0.40 - 0.01 * (speed - 5)));
}
