// The choreography of the link-preview film: where the arm's camera is at time t of a lap that takes T seconds.
// It runs in the page (armfilm.js hands it over as text), so it uses nothing from outside itself.
//
// A product-film move round the hero picture, in four beats:
//   1. close in, gliding slowly across the picture: about half the film, the picture is what it is about
//   2. swing out and up to a wide shot from the right
//   3. swoop across the front, low and near, to a wide shot from the left
//   4. swing back in to where it began, so the film loops
//
// Each key is [time, azimuth, elevation, distance, roll, aim x, aim y]: angles in radians round the picture
// (0 = square on), distance in metres, and what the camera aims at as metres right of and above the picture's
// centre (the picture is about 0.37 m wide). The arm cannot back far away square on (the camera would be over
// its own base: 0.5 m is about the limit there), so the wide shots are from the sides (up to about 0.85 m at
// 0.75 rad) and the way between them passes close. armfilm.js prints how far the head strays from the path: if
// that is more than a millimetre or two, the path left the arm's reach. A smooth curve is drawn through the keys (each one is passed at a
// speed set by its neighbours, so nothing stops dead), and the last key leads back into the first.
module.exports = {
  seconds: 12,
  path(t, T, centre) {
    const KEYS = [
      [0.0, -0.3, 0.05, 0.27, 0.04, -0.1, 0.0],
      [2.8, 0.0, 0.07, 0.25, 0.0, 0.0, 0.02],
      [5.6, 0.3, 0.02, 0.3, -0.04, 0.1, 0.01],
      [6.9, 0.66, 0.16, 0.74, -0.1, 0.0, -0.03],
      [7.9, 0.58, 0.12, 0.78, -0.03, 0.0, -0.03],
      [8.65, 0.0, 0.04, 0.48, 0.05, 0.0, -0.02],
      [9.4, -0.66, 0.0, 0.74, 0.1, 0.0, -0.03],
      [10.4, -0.58, 0.04, 0.78, 0.03, 0.0, -0.03],
    ];
    const n = KEYS.length;
    const key = (i) => KEYS[((i % n) + n) % n];
    const time = (i) => key(i)[0] + Math.floor(i / n) * T; // keys repeat every lap
    const u = ((t % T) + T) % T;
    let i = 0;
    while (i + 1 < n && KEYS[i + 1][0] <= u) i++;
    const t0 = time(i), t1 = time(i + 1), h = t1 - t0, s = (u - t0) / h;
    const value = (c) => {
      // cubic Hermite; the slope at a key is the average slope between its neighbours
      const p0 = key(i)[c], p1 = key(i + 1)[c];
      const m0 = (p1 - key(i - 1)[c]) / (t1 - time(i - 1));
      const m1 = (key(i + 2)[c] - p0) / (time(i + 2) - t0);
      const s2 = s * s, s3 = s2 * s;
      return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * h * m1;
    };
    const azimuth = value(1), elevation = value(2), distance = Math.max(0.24, value(3));
    const target = [centre[0], centre[1] + value(6), centre[2] + value(5)];
    return {
      eye: [
        target[0] - distance * Math.cos(elevation) * Math.cos(azimuth),
        target[1] + distance * Math.sin(elevation),
        target[2] + distance * Math.cos(elevation) * Math.sin(azimuth),
      ],
      target,
      roll: value(4),
    };
  },
};
