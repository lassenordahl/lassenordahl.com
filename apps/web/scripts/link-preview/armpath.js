// The choreography of the link-preview film: where the arm's camera is at time t of a lap that takes T seconds.
// It runs in the page (armfilm.js hands it over as text), so it uses nothing from outside itself.
//
// One drone shot, with the page as the ground and the hero picture as the land. A lap is two passes:
//   - it comes down and in from the left and tracks low and close across the picture, left to right; it looks
//     up the page and a little towards the picture's middle, so the picture fills the frame up to a horizon
//     near the top
//   - at the right it swings out and up into a circle over the top, looking straight down on the picture
//   - it comes back in and tracks across again, right to left, a little lower and further down the page
//   - and swings out on the left (not as high as on the right), to begin again
//
// There are no keys and no joins: every part of the move is a sine of the lap, so the motion has no corners
// anywhere and a lap ends exactly as it began. "Ahead" is up the page, so the words stay the right way up.
//
// World metres; the page faces -x, `centre` is the middle of the picture (0.37 m wide, 0.28 m tall).
// armfilm.js prints how far the head strays from this path: more than a millimetre or two means the arm cannot
// reach or keep up (low and far to the side is where its reach runs out).
module.exports = {
  seconds: 13,
  path(t, T, centre) {
    const u = t / T - 0.04; // the film starts up on the left, on the way in
    // Not flown at an even pace: it lingers on the two low passes and is quicker through the swings.
    const a = 2 * Math.PI * u + 0.2 * Math.sin(4 * Math.PI * u);
    const side = Math.cos(a); // 1 at the left end, -1 at the right
    const pass = Math.sin(a); // 1 in the middle of the first pass, -1 in the middle of the second
    const e = Math.cos(2 * a); // 1 at either end, -1 in the middle of either pass
    const ends = (1 + (e * (3 - e * e)) / 2) / 2; // 0 on a pass, 1 at an end, staying longer at both

    // The swing out on the right is the big one: it carries on up and round over the top of the picture, to look
    // straight down on it, before it comes back down into the second pass. `top` is 1 at the height of that
    // swing and 0 everywhere else (on both passes and at the left end).
    const top = (ends * (1 - side)) / 2;

    const across = -0.27 * side - 0.17 * top; // curls back in over the picture at the top
    const height = 0.132 + 0.012 * pass + (0.26 - 0.03 * side) * ends + 0.05 * top; // above the page: close on a pass, high at an end
    const along = -0.22 + 0.02 * pass + 0.12 * ends + 0.08 * top + 0.02 * Math.sin(2 * a); // up the page from the picture's middle
    const aimAlong = 0.03 - 0.04 * ends; // what it looks at: just past the middle on a pass (the horizon stays in frame)
    const aimAcross = across * (0.5 - 0.3 * ends); // towards the middle, more so from the ends
    const bank = 0.05 * pass; // leaning into the way it is going

    return {
      eye: [centre[0] - height, centre[1] + along, centre[2] + across],
      target: [centre[0], centre[1] + aimAlong, centre[2] + aimAcross],
      roll: bank,
    };
  },
};
