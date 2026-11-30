// The arm's skeleton: link lengths, joint axes and joint limits.
//
// Dimensions follow a small 6-axis industrial arm of the KUKA KR 6 R900
// ("Agilus") class, in metres, written from memory of its datasheet. Check them
// against the published sheet before treating reach numbers as exact.
//
// Robot frame: Z up, X forward, Y left. At the zero pose the upper arm stands
// straight up and the forearm points forward along +X.
//
// Each joint is placed by `origin` (its position in the parent link's frame at
// zero pose) and turns about `axis` in that frame. `speed` is the fastest the
// joint may turn, in radians per second.

const deg = (d) => (d * Math.PI) / 180;

export const JOINTS = [
  { name: "A1", origin: [0, 0, 0.2], axis: [0, 0, 1], min: deg(-170), max: deg(170), speed: deg(150) },
  { name: "A2", origin: [0.025, 0, 0.2], axis: [0, 1, 0], min: deg(-100), max: deg(135), speed: deg(150) },
  { name: "A3", origin: [0, 0, 0.455], axis: [0, 1, 0], min: deg(-156), max: deg(120), speed: deg(180) },
  { name: "A4", origin: [0.2, 0, 0.035], axis: [1, 0, 0], min: deg(-185), max: deg(185), speed: deg(300) },
  { name: "A5", origin: [0.22, 0, 0], axis: [0, 1, 0], min: deg(-120), max: deg(120), speed: deg(300) },
  { name: "A6", origin: [0.065, 0, 0], axis: [1, 0, 0], min: deg(-350), max: deg(350), speed: deg(400) },
];

// Flange face, measured from the A6 origin along +X. The camera bolts on here.
export const FLANGE = [0.015, 0, 0];

// Optical centre of the camera, measured from the flange, looking along +X.
export const CAMERA_MOUNT = [0.17, 0, 0];

// Width of the gap left between parts that meet, and the finer gap used on the
// wrist and camera.
export const GAP = 0.008;
export const GAP_FINE = 0.005;

// A pose that reads well in the lab (radians, A1..A6).
export const HOME = [0, deg(25), deg(20), 0, deg(-45), 0];

// Rest pose on the site: camera level and facing the page, the arm standing
// open and relaxed. The page hangs a set distance in front of the camera, so a
// more stretched pose here puts the base further back from the page.
export const SITE_HOME = [0, deg(10), deg(35), 0, deg(-45), 0];
