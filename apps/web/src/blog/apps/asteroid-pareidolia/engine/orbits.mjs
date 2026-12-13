// Where things are in the solar system at a given time, and when a body is next closest to Earth: two-body
// Kepler orbits, computed in the page.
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

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// Heliocentric position of a body at any date, or null: follows moons to what they orbit.
export function tracker(body, bodies) {
  const at0 = locate(body, bodies, J2000);
  if (!at0) return null;
  if (at0.planet) return (jd) => planetPosition(at0.planet, jd);
  return (jd) => position(at0.elements, jd);
}

// Golden-section search for the minimum of f on [lo, hi].
function minimise(f, lo, hi, tol) {
  const g = (Math.sqrt(5) - 1) / 2;
  let a = lo;
  let b = hi;
  let c = b - g * (b - a);
  let d = a + g * (b - a);
  let fc = f(c);
  let fd = f(d);
  while (b - a > tol) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - g * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + g * (b - a);
      fd = f(d);
    }
  }
  return (a + b) / 2;
}

// The next time the body is closest to Earth: the first local minimum of the Earth distance after `fromJd`,
// searched day by day for up to `years`. -> { jd, au } or null. For a moon this is its planet's (or parent's).
export function nextClosest(body, bodies, fromJd, years = 80) {
  const where = tracker(body, bodies);
  if (!where) return null;
  const dist = (jd) => distance(sub(where(jd), planetPosition("Earth", jd)));
  let prev = dist(fromJd);
  let falling = false;
  for (let jd = fromJd + 1; jd < fromJd + years * 365.25; jd += 1) {
    const d = dist(jd);
    if (d < prev) falling = true;
    else if (falling) {
      const best = minimise(dist, jd - 2, jd, 1 / 1440);
      return { jd: best, au: dist(best) };
    }
    prev = d;
  }
  return null;
}

// ---------------------------------------------------------------- rotation
// A DAMIT spin state { lambda, beta (pole, ecliptic J2000, degrees), period_h (hours), t0 (JD), phi0 (degrees),
// yorp (rad/day^2, optional) } -> rotation matrix taking ecliptic vectors into the body frame at Julian date jd:
//   r_body = Rz(phi0 + 2 pi (t - t0) / P + yorp (t - t0)^2 / 2) Ry(90 deg - beta) Rz(lambda) r_ecliptic
// (Durech et al. 2010, A&A 513, A46, eq. 1). t is the time the light left the body.
const rz = (a) => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const ry = (a) => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];
const mul = (a, b) => {
  const out = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[3 * r + c] = a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c];
  return out;
};
const apply = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

export function eclipticToBody(spin, jd) {
  const dt = jd - spin.t0;
  const phase = spin.phi0 * RAD + (2 * Math.PI * dt * 24) / spin.period_h + 0.5 * (spin.yorp || 0) * dt * dt;
  return mul(rz(phase), mul(ry((90 - spin.beta) * RAD), rz(spin.lambda * RAD)));
}

const LIGHT_DAYS_PER_AU = 499.004784 / 86400;
const unit = (v) => {
  const n = distance(v);
  return [v[0] / n, v[1] / n, v[2] / n];
};

// Direction from the body to Earth, in the body frame, as seen from Earth at jd (light-time corrected).
export function earthDirection(body, bodies, jd, where = tracker(body, bodies)) {
  const earth = planetPosition("Earth", jd);
  const tau = distance(sub(where(jd), earth)) * LIGHT_DAYS_PER_AU;
  const toEarth = sub(earth, where(jd - tau));
  return apply(eclipticToBody(body.spin, jd - tau), unit(toEarth));
}

// When, within `days` of `jd`, does Earth see the body from the matched camera's direction? The camera sits
// along +Z of its own frame, so in the body frame it looks from q * (0, 0, 1). Roll is ignored: the sky can be
// turned. -> { jd, degrees } or null when the body has no spin state.
export function bestView(body, bodies, quat, jd, days = 15) {
  if (!body.spin) return null;
  const [x, y, z, w] = quat;
  const cam = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
  const where = tracker(body, bodies);
  const off = (t) => {
    const d = earthDirection(body, bodies, t, where);
    return Math.acos(Math.max(-1, Math.min(1, d[0] * cam[0] + d[1] * cam[1] + d[2] * cam[2])));
  };
  // Sample every sixtieth of a turn, then refine the dips.
  const step = body.spin.period_h / 24 / 60;
  const samples = [];
  for (let t = jd - days; t <= jd + days; t += step) samples.push([t, off(t)]);
  const dips = samples.filter((s, k) => k > 0 && k < samples.length - 1 && s[1] <= samples[k - 1][1] && s[1] <= samples[k + 1][1]);
  // between samples the view can still turn by up to half a step (6 degrees of spin), so every dip within that
  // of the lowest sample may hide the real minimum
  const floor = Math.min(...dips.map((d) => d[1]));
  let best = null;
  for (const [t0] of dips.filter((d) => d[1] <= floor + Math.PI / 30)) {
    const t = minimise(off, t0 - step, t0 + step, 1 / 86400);
    const o = off(t);
    if (!best || o < best.off) best = { t, off: o };
  }
  return best && { jd: best.t, degrees: best.off / RAD };
}

export const dateOf = (jd) => new Date((jd - 2440587.5) * 86400000);
