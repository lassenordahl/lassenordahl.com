// Where things are in the solar system at a given time: two-body Kepler orbits, computed in the page.
//
// Planets: JPL's "approximate positions of the planets" elements and rates (valid 1800-2050), heliocentric,
// J2000 ecliptic. Small bodies: osculating elements baked into the catalogue from the JPL Small-Body Database.
// A fixed ellipse drifts for dates far from the elements' epoch; this is for a picture, not for navigation.

const RAD = Math.PI / 180;
const J2000 = 2451545.0;
const GAUSS = 0.9856076686; // degrees per day for a = 1 au

// a (au), e, i, mean longitude L, longitude of perihelion, longitude of node (degrees); then rates per century
const PLANETS = [
  ["Mercury", 0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  ["Venus", 0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
  ["Earth", 1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
  ["Mars", 1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  ["Jupiter", 5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  ["Saturn", 9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
  ["Uranus", 19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503, -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
  ["Neptune", 30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
];
export const PLANET_NAMES = PLANETS.map((p) => p[0]);

export const julianDate = (date) => date.getTime() / 86400000 + 2440587.5;

// Kepler's equation M = E - e sin E, by Newton's method. Angles in radians.
export function solveKepler(M, e) {
  let m = M % (2 * Math.PI);
  if (m > Math.PI) m -= 2 * Math.PI;
  if (m < -Math.PI) m += 2 * Math.PI;
  let E = e < 0.8 ? m : Math.PI * Math.sign(m || 1);
  for (let k = 0; k < 60; k++) {
    const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

// A point on an orbit at eccentric anomaly E -> heliocentric ecliptic [x, y, z] in au.
function onOrbit(el, E) {
  const xp = el.a * (Math.cos(E) - el.e);
  const yp = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
  const cw = Math.cos(el.peri * RAD);
  const sw = Math.sin(el.peri * RAD);
  const co = Math.cos(el.node * RAD);
  const so = Math.sin(el.node * RAD);
  const ci = Math.cos(el.i * RAD);
  const si = Math.sin(el.i * RAD);
  const x = cw * xp - sw * yp; // turn by the argument of perihelion, in the orbit's plane
  const y = sw * xp + cw * yp;
  return [co * x - so * ci * y, so * x + co * ci * y, si * y]; // tilt by i, turn by the node
}

// Elements { a, e, i, node, peri, m, epoch } (au, degrees, Julian date) -> position at Julian date jd.
export function position(el, jd) {
  const M = (el.m + (GAUSS / el.a ** 1.5) * (jd - el.epoch)) * RAD;
  return onOrbit(el, solveKepler(M, el.e));
}

// The whole ellipse, as points, for drawing.
export function orbitPath(el, steps = 180) {
  return Array.from({ length: steps + 1 }, (_, k) => onOrbit(el, (2 * Math.PI * k) / steps));
}

// A planet's elements at a date, in the same shape as a small body's.
export function planetElements(name, jd) {
  const p = PLANETS.find((row) => row[0] === name);
  if (!p) return null;
  const T = (jd - J2000) / 36525;
  const [a, e, i, L, peri, node] = [1, 2, 3, 4, 5, 6].map((k) => p[k] + p[k + 6] * T);
  return { a, e, i, node, peri: peri - node, m: L - peri, epoch: jd };
}

export const planetPosition = (name, jd) => position(planetElements(name, jd), jd);

export const distance = (p) => Math.hypot(p[0], p[1], p[2]);
export const longitude = (p) => ((Math.atan2(p[1], p[0]) / RAD) % 360 + 360) % 360;

// Where to draw a catalogue body. Moons are drawn at what they orbit.
// -> { elements, at: [x, y, z], moonOf: name or null, epoch } or null when there is nothing usable.
export function locate(body, bodies, jd) {
  let orbit = body.orbit;
  let moonOf = null;
  if (orbit && orbit.moon_of) {
    moonOf = orbit.moon_of;
    if (PLANET_NAMES.includes(moonOf)) {
      const elements = planetElements(moonOf, jd);
      return { elements, at: position(elements, jd), moonOf, planet: moonOf, epoch: null };
    }
    const parent = bodies.find((b) => b.id === moonOf);
    orbit = parent && parent.orbit;
    moonOf = parent ? parent.name : null;
  }
  if (!orbit || !(orbit.a > 0) || !(orbit.e >= 0 && orbit.e < 1)) return null;
  return { elements: orbit, at: position(orbit, jd), moonOf, planet: null, epoch: orbit.epoch, kind: orbit.class };
}
