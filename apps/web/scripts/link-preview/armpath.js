// The choreography of the link-preview film: where the arm's camera is at time t of a lap that takes T seconds.
// It runs in the page (armfilm.js hands it over as text), so it uses nothing from outside itself.
//
// The camera always looks at `centre` (the middle of the hero picture, world metres; the page faces -x). It
// swings round the picture on a figure of eight: side to side once a lap, up and down twice, closest as it
// crosses the middle, banking a little into each turn. Everything is a sine of the lap, so it is smooth
// everywhere and the end of a lap is exactly its beginning: the film loops.
module.exports = {
  seconds: 12,
  path(t, T, centre) {
    const a = (2 * Math.PI * t) / T;
    const azimuth = 0.6 * Math.sin(a); // radians round the picture, 0 = square on
    const elevation = 0.13 * Math.sin(2 * a + 0.5);
    const distance = 0.5 + 0.16 * Math.sin(a) ** 2;
    const roll = -0.09 * Math.cos(a); // leaning into the direction of travel
    return {
      eye: [
        centre[0] - distance * Math.cos(elevation) * Math.cos(azimuth),
        centre[1] + distance * Math.sin(elevation),
        centre[2] + distance * Math.cos(elevation) * Math.sin(azimuth),
      ],
      target: centre,
      roll,
    };
  },
};
