// The link-preview film: rest on the hero, pull back, arc round the page to one side, sweep through to the
// other (rising and dipping on the way), arc back to the middle, push in, home. Moves mirror each other so
// the last "home" is a small settle, not a swing. Look rates are eased so nothing starts or stops with a jerk.
const ramp = (t, a, b, e = 0.35) => Math.max(0, Math.min(1, (t - a) / e, (b - t) / e));
const smooth = (x) => x * x * (3 - 2 * x);
const R = (t, a, b, e) => smooth(ramp(t, a, b, e));
const within = (t, a, b) => t > a && t < b;
module.exports = {
  seconds: 10.4,
  at(t) {
    const keys = [];
    if (within(t, 0.7, 1.9)) keys.push("s");
    if (within(t, 1.5, 3.3) || within(t, 7.3, 9.1)) keys.push("a");
    if (within(t, 3.5, 7.1)) keys.push("d");
    if (within(t, 4.4, 5.3)) keys.push("e");
    if (within(t, 5.6, 6.5)) keys.push("q");
    if (within(t, 3.1, 3.5) || within(t, 7.0, 7.4)) keys.push("z");
    if (within(t, 4.9, 5.7)) keys.push("c");
    if (within(t, 7.9, 9.1)) keys.push("w");
    const yaw = 175 * (R(t, 1.5, 3.3) + R(t, 7.3, 9.1)) - 175 * R(t, 3.5, 7.1);
    const pitch = 70 * R(t, 4.4, 5.3) - 70 * R(t, 5.6, 6.5);
    const press = Math.abs(t - 9.2) < 1 / 120 ? ["r"] : [];
    return { keys, look: [yaw, pitch], press };
  },
};
