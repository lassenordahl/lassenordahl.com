// From a matched pose to the camera that shows it under the drawing.
//
// The matcher works in the drawing's canonical square (see shape2d.mjs); the stage works in its own pixels.
// `frame` ties them together: canonical point u sits at stage pixel (cx + k u.x, cy - k u.y).
//
// The match is orthographic by definition, so the orthographic camera here is the one that "means" the match:
// with it the body's outline is exactly the outline the matcher scored. The perspective camera keeps the same
// orientation and the same framing at the body's centre and is only for looking; fov -> 0 converges on ortho.

import { bodyToCamera } from "./math.mjs";

// pose: [qx, qy, qz, qw, s, tx, ty]; frame: { cx, cy, k } in stage pixels; stage: { width, height } in pixels.
export function orthoWindow(pose, frame, stage) {
  const unitsPerPixel = 1 / (frame.k * pose[4]); // camera-plane (body) units per stage pixel
  // camera-plane point under the stage centre
  const x0 = ((stage.width / 2 - frame.cx) / frame.k - pose[5]) / pose[4];
  const y0 = ((frame.cy - stage.height / 2) / frame.k - pose[6]) / pose[4];
  const halfW = (stage.width / 2) * unitsPerPixel;
  const halfH = (stage.height / 2) * unitsPerPixel;
  return { left: x0 - halfW, right: x0 + halfW, top: y0 + halfH, bottom: y0 - halfH, x0, y0, halfW, halfH, unitsPerPixel };
}

// Distance that keeps the framing at the body's centre the same as the orthographic window, for a vertical fov.
export const dollyDistance = (halfH, fovDegrees) => halfH / Math.tan((fovDegrees * Math.PI) / 360);

// A function mapping a body point to stage pixels: orthographic when fov is 0, else perspective at that fov.
export function projector(pose, frame, stage, fovDegrees = 0) {
  const m = bodyToCamera(pose);
  const w = orthoWindow(pose, frame, stage);
  const d = fovDegrees > 0 ? dollyDistance(w.halfH, fovDegrees) : 0;
  return (x, y, z, out) => {
    let cx = m[0] * x + m[1] * y + m[2] * z - w.x0;
    let cy = m[3] * x + m[4] * y + m[5] * z - w.y0;
    if (d > 0) {
      const depth = d - (m[6] * x + m[7] * y + m[8] * z); // distance in front of the camera
      const k = d / Math.max(1e-6, depth);
      cx *= k;
      cy *= k;
    }
    out[0] = stage.width / 2 + cx / w.unitsPerPixel;
    out[1] = stage.height / 2 - cy / w.unitsPerPixel;
  };
}
