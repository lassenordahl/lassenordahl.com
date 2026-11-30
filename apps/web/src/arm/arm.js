// Builds the arm as a three.js object: a chain of joint groups with one link's
// shapes hung on each. Shapes are plain primitives. Parts that meet are held a
// small gap apart and joined by a thin pin, so the arm reads as separate
// segments.
//
// Everything here is authored in the robot frame (Z up, X forward) and the
// root group is turned once so it stands upright in three's Y-up world.

import * as THREE from "three";
import { JOINTS, FLANGE, CAMERA_MOUNT, GAP as G, GAP_FINE as F, HOME } from "./spec.js";
import { tagSurfaces } from "./outline.js";

const SEG = 64;

// --- shape helpers (robot frame) -------------------------------------------

// Cylinder between two points.
function rod(from, to, r0, r1 = r0) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const g = new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), SEG);
  const m = new THREE.Mesh(g);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.clone().sub(a).normalize()
  );
  return m;
}

// The thin shaft that bridges a gap. It runs a little way into both parts so
// its ends never show.
function pin(from, to, r) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const d = b.clone().sub(a).normalize().multiplyScalar(0.004);
  return rod(a.clone().sub(d).toArray(), b.clone().add(d).toArray(), r);
}

// Box given by its centre and size.
function box(center, size) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(...size));
  m.position.set(...center);
  return m;
}

// Box given by its extent along X and its centre and size in Y and Z.
function boxX(x0, x1, [y, z], [sy, sz]) {
  return box([(x0 + x1) / 2, y, z], [x1 - x0, sy, sz]);
}

// A flat slab in the XZ plane, `width` thick along Y: two circles joined by
// their outer tangents (the classic robot-link outline).
function slab(from, to, r0, r1, width, y = 0) {
  const [x0, z0] = from;
  const [x1, z1] = to;
  const len = Math.hypot(x1 - x0, z1 - z0);
  const tilt = Math.asin((r0 - r1) / len);
  const s = new THREE.Shape();
  // Drawn along +X in the shape's own plane, then turned into place.
  s.absarc(0, 0, r0, Math.PI / 2 + tilt, (3 * Math.PI) / 2 - tilt, false);
  s.absarc(len, 0, r1, -Math.PI / 2 - tilt, Math.PI / 2 + tilt, false);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: width,
    bevelEnabled: false,
    curveSegments: SEG / 2,
  });
  g.translate(0, 0, -width / 2);
  const m = new THREE.Mesh(g);
  // Shape plane (x, y, extrude z) -> robot (x, z, -y).
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, -1, 0)
  );
  const spin = new THREE.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0));
  m.applyMatrix4(spin.multiply(basis));
  m.position.set(x0, y, z0);
  return m;
}

// --- the links --------------------------------------------------------------
// One function per link, each returning the shapes for that link in the frame
// of the joint that carries it. Edit these to change the arm's look; the
// skeleton in spec.js stays put.
//
// Side-to-side layout (Y): the turret, forearm and wrist sit on the centre
// plane; the upper arm hangs on the -Y side of them.

const SIDE = 0.06; // half-width of the shoulder and elbow housings
const ARM_IN = -SIDE - G; // inner face of the upper arm
const ARM_W = 0.09; // thickness of the upper arm
const ARM_OUT = ARM_IN - ARM_W;

const LINKS = {
  // Bolted to the floor. Frame: world origin.
  base: () => [
    box([0, 0, 0.01], [0.26, 0.26, 0.02]),
    pin([0, 0, 0.02], [0, 0, 0.02 + G], 0.085),
    rod([0, 0, 0.02 + G], [0, 0, 0.2 - G / 2], 0.11, 0.1),
    box([-0.12, 0, 0.09], [0.05, 0.12, 0.08]), // connector block at the back
    pin([0, 0, 0.2 - G / 2], [0, 0, 0.2 + G / 2], 0.07), // A1 shaft
  ],

  // Turret: turns on A1 and carries the shoulder. Frame: A1.
  A1: () => [
    rod([0, 0, G / 2], [0, 0, 0.1], 0.105),
    slab([0.01, 0.13], [0.025, 0.2], 0.07, 0.085, SIDE * 2), // shoulder housing
    pin([0.025, SIDE, 0.2], [0.025, SIDE + G, 0.2], 0.04),
    rod([0.025, SIDE + G, 0.2], [0.025, SIDE + 0.06, 0.2], 0.065), // A2 motor
    pin([0.025, -SIDE, 0.2], [0.025, ARM_IN, 0.2], 0.045), // A2 shaft
  ],

  // Upper arm. Frame: A2, pointing up.
  A2: () => [
    slab([0, 0], [0, 0.455], 0.08, 0.065, ARM_W, (ARM_IN + ARM_OUT) / 2),
    pin([0, ARM_OUT, 0], [0, ARM_OUT - G, 0], 0.03),
    rod([0, ARM_OUT - G, 0], [0, ARM_OUT - G - 0.015, 0], 0.055), // shoulder cap
    pin([0, ARM_OUT, 0.455], [0, ARM_OUT - G, 0.455], 0.025),
    rod([0, ARM_OUT - G, 0.455], [0, ARM_OUT - G - 0.015, 0.455], 0.045), // elbow cap
    pin([0, ARM_IN, 0.455], [0, -SIDE, 0.455], 0.035), // A3 shaft
  ],

  // Elbow housing and the fixed half of the forearm. Frame: A3.
  A3: () => [
    rod([0, -SIDE, 0], [0, SIDE, 0], 0.07), // elbow drum
    // Gearbox around the forearm axis. Slightly wider than the forearm tube
    // inside it: at equal width the tube's side would just touch this flat
    // face and show through as a dotted line.
    slab([-0.05, 0.035], [0.09, 0.035], 0.06, 0.06, 0.116),
    pin([0, SIDE, 0], [0, SIDE + G, 0], 0.03),
    rod([0, SIDE + G, 0], [0, SIDE + 0.055, 0], 0.05), // A3 motor
    pin([-0.11, 0, 0.035], [-0.11 - G, 0, 0.035], 0.03),
    rod([-0.11 - G, 0, 0.035], [-0.17, 0, 0.035], 0.045), // A4 motor at the back
    rod([0.09, 0, 0.035], [0.2 - G / 2, 0, 0.035], 0.055), // forearm tube
    pin([0.2 - G / 2, 0, 0.035], [0.2 + G / 2, 0, 0.035], 0.035), // A4 shaft
  ],

  // Rotating half of the forearm, ending in the wrist fork. Frame: A4.
  A4: () => [
    rod([G / 2, 0, 0], [0.12, 0, 0], 0.055, 0.046),
    boxX(0.115, 0.14, [0, 0], [0.124, 0.08]), // fork root
    slab([0.13, 0], [0.22, 0], 0.035, 0.035, 0.02, 0.05),
    slab([0.13, 0], [0.22, 0], 0.035, 0.035, 0.02, -0.05),
    pin([0.22, 0.06, 0], [0.22, 0.06 + F, 0], 0.012),
    rod([0.22, 0.06 + F, 0], [0.22, 0.07 + F, 0], 0.024), // pivot cap
    pin([0.22, -0.06, 0], [0.22, -0.06 - F, 0], 0.012),
    rod([0.22, -0.06 - F, 0], [0.22, -0.07 - F, 0], 0.024), // pivot cap
    pin([0.22, -0.04, 0], [0.22, 0.04, 0], 0.014), // A5 shaft
  ],

  // Wrist. Frame: A5.
  A5: () => [
    rod([0, -0.04 + F, 0], [0, 0.04 - F, 0], 0.032),
    rod([0, 0, 0], [0.065 - F / 2, 0, 0], 0.028),
    pin([0.065 - F / 2, 0, 0], [0.065 + F / 2, 0, 0], 0.014), // A6 shaft
  ],

  // Flange and the camera on it. Frame: A6.
  A6: () => [
    rod([F / 2, 0, 0], [FLANGE[0], 0, 0], 0.036),
    boxX(0.015, 0.03, [0, 0], [0.07, 0.05]), // mounting plate
    pin([0.03, 0, 0], [0.03 + F, 0, 0], 0.02),
    boxX(0.03 + F, 0.115, [0, 0], [0.08, 0.06]), // camera body
    box([0.075, 0, 0.034], [0.03, 0.024, 0.012]), // viewfinder hump
    pin([0.115, 0, 0], [0.115 + F, 0, 0], 0.02),
    rod([0.115 + F, 0, 0], [0.16, 0, 0], 0.028), // lens barrel
    pin([0.16, 0, 0], [0.16 + F, 0, 0], 0.022),
    rod([0.16 + F, 0, 0], [0.18, 0, 0], 0.034), // lens hood
  ],
};

export function createArm() {
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2; // robot Z-up -> three Y-up

  const material = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const addLink = (parent, name) => {
    for (const mesh of LINKS[name]()) {
      mesh.material = material;
      tagSurfaces(mesh.geometry);
      parent.add(mesh);
    }
  };

  addLink(root, "base");

  const joints = [];
  let parent = root;
  for (const spec of JOINTS) {
    const group = new THREE.Group();
    group.position.set(...spec.origin);
    parent.add(group);
    addLink(group, spec.name);
    joints.push({ ...spec, group, axis: new THREE.Vector3(...spec.axis), angle: 0 });
    parent = group;
  }

  // The camera the arm carries: looks along the flange's +X with robot +Z up.
  const head = new THREE.PerspectiveCamera(50, 16 / 9, 0.02, 50);
  head.position.set(FLANGE[0] + CAMERA_MOUNT[0], 0, 0);
  head.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(-1, 0, 0)
    )
  );
  parent.add(head);

  const setAngles = (angles) => {
    joints.forEach((j, i) => {
      j.angle = THREE.MathUtils.clamp(angles[i], j.min, j.max);
      j.group.quaternion.setFromAxisAngle(j.axis, j.angle);
    });
  };
  setAngles(HOME);

  return { root, joints, head, setAngles };
}
