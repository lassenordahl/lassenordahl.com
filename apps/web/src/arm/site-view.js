// The arm view of the site. The page stops being a scrolling document and
// becomes a sheet floating in front of a robot arm; what you see is the view
// from the camera the arm carries. The page stays live DOM (links click, posts
// open in place), placed in 3D with CSS transforms.
//
// Layers, back to front:
//   far canvas   the parts of the arm beyond the page
//   the page     live DOM, transformed in 3D
//   near canvas  the parts of the arm on the viewer's side of the page
// Splitting the arm at the page's plane is what lets it pass correctly both in
// front of and behind the content.
//
// Scrolling is the browser's own: a spacer as tall as the page stands in for it
// in the document, the window scrolls over that, and each frame the sheet is
// placed at the window's scroll position.

import * as THREE from "three";
import { CSS3DRenderer, CSS3DObject } from "three/examples/jsm/renderers/CSS3DRenderer.js";
import { createArm } from "./arm.js";
import { createOutlineView } from "./outline.js";
import { createBounds } from "./bounds.js";
import { createSolver } from "./ik.js";
import { SITE_HOME } from "./spec.js";
import { setScrollImpl } from "../scroll.js";
import "./site-view.css";

const HEAD_FOV = 50;
const VIEW_DISTANCE = 0.38; // metres from the camera to the page at rest
const JOG_SPEED = 0.35; // metres per second
const ROLL_SPEED = 0.9; // radians per second
const LOOK_SPEED = 0.0025; // radians per pixel dragged
const FINE = 0.3; // speed factor while Shift is held
const POS_SLACK = 0.015; // how far the goal may lead the head, metres
const ROT_SLACK = 0.08; // and radians
const MOVE_KEYS = new Set(["w", "a", "s", "d", "q", "e", "z", "c"]);

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

// Resolves after the next frame has been drawn.
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

// Builds the arm view. Async: the setup is spread over several frames (see
// below), and it resolves once everything is ready to enter without a hitch.
export async function createSiteView(site) {
  // --- scene ----------------------------------------------------------------

  const scene = new THREE.Scene();
  const arm = createArm();
  scene.add(arm.root);
  const solver = createSolver(arm);
  const bounds = createBounds(arm.root);

  const angles = [...SITE_HOME];
  arm.setAngles(angles);
  const homePos = new THREE.Vector3();
  const homeQuat = new THREE.Quaternion();
  solver.headPose(homePos, homeQuat);
  const planeX = homePos.x + VIEW_DISTANCE;

  const head = arm.head;
  head.fov = HEAD_FOV;
  const outside = new THREE.PerspectiveCamera(35, 1, 0.05, 100);
  const orbit = { azimuth: 0.95, elevation: 0.2, distance: 2.5 };
  const orbitTarget = new THREE.Vector3(planeX * 0.5, homePos.y * 0.9, 0);

  // --- DOM ------------------------------------------------------------------

  const stage = el("div", "arm-stage");
  const farCanvas = el("canvas", "arm-layer");
  const nearCanvas = el("canvas", "arm-layer");
  const css = new CSS3DRenderer();
  css.domElement.classList.add("arm-page-layer");
  // "clip", not "hidden": a hidden box can still be scrolled by the browser
  // (tabbing to a link, find-in-page), which would shove the whole view aside.
  css.domElement.style.overflow = "clip";

  const hud = el("div", "arm-hud");
  const jointRows = arm.joints.map((j) => {
    const row = el("div", "arm-hud-joint");
    const value = el("span");
    row.append(el("span", null, j.name), value);
    hud.append(row);
    return { row, value, shown: null };
  });
  const legend = el("div", "arm-hud-keys");
  [
    ["W A S D", "move"],
    ["Q E", "down / up"],
    ["right-drag", "look"],
    ["Z C", "roll"],
    ["scroll", "feed the page"],
    ["shift", "fine"],
    ["R", "home"],
    ["V", "swap view"],
    ["esc", "leave"],
  ].forEach(([key, what]) => {
    const row = el("div", "arm-hud-key");
    row.append(el("span", null, key), el("span", null, what));
    legend.append(row);
  });
  hud.append(legend);

  // The small window shows the other camera. A browser draws an element only
  // once, so the page in here is a copy of the real one, refreshed whenever
  // the real one changes. It is for looking at only; clicks swap the views.
  const inset = el("div", "arm-inset");
  inset.setAttribute("role", "button");
  inset.tabIndex = 0;
  const insetFrame = el("div", "arm-inset-frame");
  const insetCanvas = el("canvas");
  const insetCss = new CSS3DRenderer();
  insetCss.domElement.classList.add("arm-inset-page");
  insetCss.domElement.style.overflow = "clip";
  const insetLabel = el("span", "arm-inset-label");
  insetFrame.append(insetCss.domElement, insetCanvas);
  inset.append(insetFrame, insetLabel);

  const spacer = el("div");
  spacer.style.flexShrink = "0";

  const mirror = el("div", "arm-page");
  mirror.inert = true;
  mirror.setAttribute("aria-hidden", "true");
  const mirrorObject = new CSS3DObject(mirror);
  mirrorObject.rotation.y = -Math.PI / 2;
  mirror.style.pointerEvents = "none";
  const insetScene = new THREE.Scene();
  insetScene.add(mirrorObject);

  let mirrorTimer = null;
  const refreshMirror = () => {
    mirrorTimer = null;
    if (!active) return;
    const copy = site.cloneNode(true);
    // Ids must stay unique to the real page.
    copy.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
    // The copy is a still: its clips show their poster and never load.
    copy.querySelectorAll("video").forEach((video) => {
      video.removeAttribute("autoplay");
      video.preload = "none";
    });
    mirror.replaceChildren(...copy.childNodes);
  };
  // Copying the page is the one slow thing here, so it waits for a quiet
  // moment instead of holding up a frame.
  const queueMirror = (delay) => {
    if (mirrorTimer) return;
    mirrorTimer = setTimeout(() => {
      if (window.requestIdleCallback) window.requestIdleCallback(refreshMirror, { timeout: 1000 });
      else refreshMirror();
    }, delay);
  };
  const pageChanges = new MutationObserver((records) => {
    // The 3D renderer rewrites the page's own transform every frame; only
    // changes inside the page count.
    if (records.every((r) => r.target === site)) return;
    queueMirror(400);
  });

  stage.append(farCanvas, css.domElement, nearCanvas, hud, inset);

  // Making a WebGL context holds the page up for tens of milliseconds while
  // the GPU process answers, so the three are made in separate tasks with a
  // frame between them, never all in one.
  const far = createOutlineView(farCanvas);
  await nextFrame();
  const near = createOutlineView(nearCanvas);
  await nextFrame();
  const small = createOutlineView(insetCanvas);
  await nextFrame();

  const cssScene = new THREE.Scene();
  let page = null; // CSS3DObject, made on enter

  // --- state ----------------------------------------------------------------

  let active = false;
  let frame = null;
  let last = 0;
  let view = "head"; // which camera fills the screen
  let width = 1;
  let height = 1;
  let pixel = 0.001; // metres per CSS pixel of the page
  let pageHeight = 1;

  const keys = new Set();
  let fine = false;
  let lookX = 0;
  let lookY = 0;
  let homing = false;
  // Frames in a row in which the arm had nothing left to do. Once it has come
  // to rest the solver is not run and nothing is redrawn until something asks.
  let calm = 0;
  const CALM_FRAMES = 4;

  // Where the head is asked to be. Aim is kept as yaw/pitch/roll so looking
  // around never tips the horizon by accident.
  const goalPos = new THREE.Vector3();
  const goalAim = new THREE.Euler(0, 0, 0, "YXZ");
  const goalQuat = new THREE.Quaternion();
  const velocity = new THREE.Vector3();
  const wanted = new THREE.Vector3();

  // A path flying the head instead of the keys (see `fly` below), or null.
  let path = null;
  const lookMatrix = new THREE.Matrix4();
  const eye = new THREE.Vector3();
  const target = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const trimPos = new THREE.Vector3();
  const trimQuat = new THREE.Quaternion();

  let scroll = 0; // the window's, read once a frame

  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpVec = new THREE.Vector3();
  const solved = new Array(arm.joints.length).fill(0);
  const nearClip = new THREE.Vector4();
  const farClip = new THREE.Vector4();

  const goalFromHead = () => {
    solver.headPose(goalPos, tmpQuat);
    goalAim.setFromQuaternion(tmpQuat, "YXZ");
    velocity.set(0, 0, 0);
  };

  // --- layout ---------------------------------------------------------------

  const resize = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    // At rest the page is drawn at exactly its normal size.
    pixel = (2 * VIEW_DISTANCE * Math.tan(THREE.MathUtils.degToRad(HEAD_FOV / 2))) / height;
    css.setSize(width, height);
    inset.style.setProperty("--aspect", `${width} / ${height}`);
    insetCss.setSize(insetFrame.clientWidth, insetFrame.clientHeight);
    mirror.style.width = `${width}px`;
    for (const camera of [head, outside]) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    far.resize();
    near.resize();
    small.resize();
  };

  const measurePage = () => {
    pageHeight = site.offsetHeight;
    spacer.style.height = `${pageHeight}px`;
  };
  // The sheet is placed by its middle, so when the page grows (the board loads
  // more as you scroll) it is placed again before this frame is painted. Left to
  // the next one, the page would jump by half of what it grew.
  const pageSize = new ResizeObserver(() => {
    measurePage();
    if (active) draw(true);
  });

  const placePage = () => {
    // The document line at the middle of the screen sits level with the home
    // head position; scrolling slides the whole sheet up past the arm.
    const middle = scroll + height / 2;
    const y = homePos.y - pixel * (pageHeight / 2 - middle);
    page.position.set(planeX, y, 0);
    page.scale.setScalar(pixel);
    mirrorObject.position.copy(page.position);
    mirrorObject.scale.copy(page.scale);
  };

  // --- input ----------------------------------------------------------------

  const typing = (target) =>
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

  const onKeyDown = (e) => {
    fine = e.shiftKey;
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const key = e.key.toLowerCase();
    if (MOVE_KEYS.has(key)) {
      keys.add(key);
      calm = 0;
      if (homing) {
        homing = false;
        goalFromHead();
      }
      e.preventDefault();
    } else if (key === "r") {
      homing = true;
      calm = 0;
    } else if (key === "v") {
      swapView();
    } else if (key === "escape") {
      leave();
    }
  };
  const onKeyUp = (e) => {
    fine = e.shiftKey;
    keys.delete(e.key.toLowerCase());
  };
  const onBlur = () => keys.clear();

  const onPointerMove = (e) => {
    if (!(e.buttons & 2)) return;
    lookX += e.movementX;
    lookY += e.movementY;
  };
  const onContextMenu = (e) => e.preventDefault();

  // Shift and the wheel move the outside view closer or further.
  const onWheel = (e) => {
    if (!e.shiftKey) return;
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    orbit.distance = THREE.MathUtils.clamp(orbit.distance * Math.exp(delta * 0.001), 0.8, 8);
  };

  function swapView() {
    view = view === "head" ? "outside" : "head";
    insetLabel.textContent = view === "head" ? "outside view" : "arm camera";
    // Only while it has a use: a listener that may cancel the wheel makes the
    // browser wait for this thread before every scroll.
    if (view === "outside") window.addEventListener("wheel", onWheel, { passive: false });
    else window.removeEventListener("wheel", onWheel);
  }
  inset.addEventListener("click", swapView);
  inset.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      swapView();
    }
  });

  // --- motion ---------------------------------------------------------------

  const step = (dt) => {
    // Looking around: with the arm camera on screen the drag aims the head;
    // with the outside view on screen it orbits that view instead.
    if (lookX || lookY) {
      if (view === "head") {
        calm = 0;
        if (homing) {
          homing = false;
          goalFromHead();
        }
        goalAim.y -= lookX * LOOK_SPEED;
        goalAim.x = THREE.MathUtils.clamp(goalAim.x - lookY * LOOK_SPEED, -1.5, 1.5);
      } else {
        orbit.azimuth -= lookX * 0.005;
        orbit.elevation = THREE.MathUtils.clamp(orbit.elevation + lookY * 0.005, -1.2, 1.4);
      }
      lookX = lookY = 0;
    }

    if (homing) {
      // A joint-space move, each joint at its own speed, as a real controller
      // would return to a taught position.
      let done = true;
      arm.joints.forEach((j, i) => {
        const d = SITE_HOME[i] - angles[i];
        const max = j.speed * 0.5 * dt;
        if (Math.abs(d) > 1e-4) done = false;
        angles[i] += THREE.MathUtils.clamp(d, -max, max);
      });
      arm.setAngles(angles);
      goalFromHead();
      if (done) homing = false;
    } else if (calm < CALM_FRAMES || keys.size || path) {
      if (path) {
        // The path says where the head is and what it looks at; the arm follows as it does for the keys.
        const shot = path(dt);
        goalPos.copy(eye.fromArray(shot.eye));
        lookMatrix.lookAt(eye, target.fromArray(shot.target), UP);
        goalAim.setFromRotationMatrix(lookMatrix, "YXZ");
        goalAim.z = shot.roll || 0;
        velocity.set(0, 0, 0);
        calm = 0;
      }
      const speed = JOG_SPEED * (fine ? FINE : 1);
      goalQuat.setFromEuler(goalAim);
      wanted.set(
        (keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0),
        0,
        (keys.has("s") ? 1 : 0) - (keys.has("w") ? 1 : 0)
      );
      wanted.applyQuaternion(goalQuat);
      wanted.y += (keys.has("e") ? 1 : 0) - (keys.has("q") ? 1 : 0);
      if (wanted.lengthSq() > 0) wanted.setLength(speed);
      // Ease toward the wanted speed so the head has some weight.
      velocity.lerp(wanted, 1 - Math.exp(-dt * 7));
      const coasting = wanted.lengthSq() === 0 && velocity.lengthSq() < 1e-8;
      if (coasting) velocity.set(0, 0, 0);
      goalPos.addScaledVector(velocity, dt);
      goalAim.z += ((keys.has("c") ? 1 : 0) - (keys.has("z") ? 1 : 0)) * ROLL_SPEED * (fine ? FINE : 1) * dt;
      goalQuat.setFromEuler(goalAim);

      // Solve for the goal, then let each joint turn no faster than it can.
      for (let i = 0; i < solved.length; i++) solved[i] = angles[i];
      if (path) {
        // The solver gives up a little accuracy for a calm wrist, which the keys never notice. A path is
        // followed exactly (what it looks at must not swim in the frame): whatever the last answer missed by
        // is added to what is asked for next.
        solver.solve(tmpPos.copy(goalPos).add(trimPos), tmpQuat.copy(trimQuat).multiply(goalQuat), solved);
        arm.setAngles(solved);
        solver.headPose(tmpPos, tmpQuat);
        // Only while the head is on the path. Far from it (catching up, or out of reach) the miss is not the
        // solver's small one, and adding it up would wind the arm into a knot.
        if (tmpPos.distanceTo(goalPos) < 0.02 && tmpQuat.angleTo(goalQuat) < 0.1) {
          trimPos.add(goalPos).sub(tmpPos).clampLength(0, 0.03);
          trimQuat.premultiply(tmpQuat.invert().premultiply(goalQuat)).normalize();
        } else {
          trimPos.set(0, 0, 0);
          trimQuat.identity();
        }
      } else {
        solver.solve(goalPos, goalQuat, solved);
      }
      // The whole move is slowed together, so the head stays on its path.
      let share = 1;
      arm.joints.forEach((j, i) => {
        const d = Math.abs(solved[i] - angles[i]);
        if (d > 1e-9 && d > j.speed * dt) share = Math.min(share, (j.speed * dt) / d);
      });
      let moved = 0;
      arm.joints.forEach((j, i) => {
        const d = (solved[i] - angles[i]) * share;
        moved = Math.max(moved, Math.abs(d));
        angles[i] += d;
      });
      arm.setAngles(angles);
      calm = coasting && !keys.size && moved < 1e-6 ? calm + 1 : 0;

      // The goal may only lead the head by a little. Past a joint limit or the
      // end of its reach the head stops, and so does the goal.
      solver.headPose(tmpPos, tmpQuat);
      tmpVec.copy(goalPos).sub(tmpPos);
      if (tmpVec.length() > POS_SLACK) {
        goalPos.copy(tmpPos).add(tmpVec.setLength(POS_SLACK));
        velocity.multiplyScalar(0.8);
      }
      const off = goalQuat.angleTo(tmpQuat);
      if (off > ROT_SLACK) {
        goalQuat.slerp(tmpQuat, 1 - ROT_SLACK / off);
        goalAim.setFromQuaternion(goalQuat, "YXZ");
      }
    }

    scroll = window.scrollY;
  };

  const updateHud = () => {
    arm.joints.forEach((j, i) => {
      const row = jointRows[i];
      const degrees = Math.round(THREE.MathUtils.radToDeg(j.angle));
      const atLimit = j.angle - j.min < 0.01 || j.max - j.angle < 0.01;
      const shown = `${degrees}|${atLimit}`;
      if (row.shown === shown) return;
      row.shown = shown;
      row.value.textContent = `${degrees > 0 ? "+" : ""}${degrees}°${atLimit ? " limit" : ""}`;
      row.row.classList.toggle("is-limit", atLimit);
    });
  };

  const drawLayer = (layer, camera, region, clip) => {
    if (!region.any) layer.clear();
    else layer.render(scene, camera, { clip, region: region.full ? null : region });
  };

  const draw = (onlyScrolled) => {
    placePage();
    // The page only slid: the arm in its three layers is as it was, and drawing
    // it again would only take time from the scroll.
    if (onlyScrolled) {
      css.render(cssScene, view === "head" ? head : outside);
      insetCss.render(insetScene, view === "head" ? outside : head);
      return;
    }

    outside.position
      .set(
        Math.cos(orbit.elevation) * Math.cos(orbit.azimuth),
        Math.sin(orbit.elevation),
        Math.cos(orbit.elevation) * Math.sin(orbit.azimuth)
      )
      .multiplyScalar(orbit.distance)
      .add(orbitTarget);
    outside.lookAt(orbitTarget);

    scene.updateMatrixWorld(true);
    const mainCamera = view === "head" ? head : outside;
    const smallCamera = view === "head" ? outside : head;

    // Split the arm at the page's plane, as seen from the main camera.
    mainCamera.getWorldPosition(tmpPos);
    const side = tmpPos.x < planeX ? -1 : 1;
    nearClip.set(side, 0, 0, -side * planeX);
    farClip.set(-side, 0, 0, side * planeX);

    // Each layer draws only the rectangle its share of the arm can reach, and
    // nothing at all when it has no share (the usual case for one of them).
    if (mainCamera === outside) outside.updateMatrixWorld();
    const shot = bounds.measure(mainCamera, planeX);
    drawLayer(far, mainCamera, side < 0 ? shot.above : shot.below, farClip);
    css.render(cssScene, mainCamera);
    drawLayer(near, mainCamera, side < 0 ? shot.below : shot.above, nearClip);

    // The small window has one arm layer, not two: it goes in front of the
    // page copy when its camera is on the arm's side, behind it otherwise.
    if (smallCamera === outside) outside.updateMatrixWorld();
    drawLayer(small, smallCamera, bounds.measure(smallCamera, planeX).all, null);
    insetCss.render(insetScene, smallCamera);
    smallCamera.getWorldPosition(tmpPos);
    const z = tmpPos.x < planeX ? "2" : "0";
    if (insetCanvas.style.zIndex !== z) insetCanvas.style.zIndex = z;

    updateHud();
  };

  const tick = (now) => {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    step(dt);

    // Redraw only when something on screen would differ.
    let same = true;
    let onlyScrolled = true;
    const note = (i, value) => {
      if (drawn[i] !== value) {
        same = false;
        if (i !== SCROLL) onlyScrolled = false;
      }
      drawn[i] = value;
    };
    for (let i = 0; i < angles.length; i++) note(i, angles[i]);
    note(SCROLL, scroll);
    note(7, orbit.azimuth);
    note(8, orbit.elevation);
    note(9, orbit.distance);
    note(10, view === "head" ? 0 : 1);
    note(11, width);
    note(12, height);
    note(13, pageHeight);
    if (!same) {
      draw(onlyScrolled);
      lastMoved = now;
    }

    // While the view moves, the browser keeps the page as one picture and only
    // moves that, instead of painting it again at each new size and angle,
    // which stalled a frame for a moment now and then. Once the view has been
    // still for a moment it paints the page once more, sharp at its distance.
    const moving = now - lastMoved < SHARPEN_AFTER;
    if (moving !== pageMoving) {
      pageMoving = moving;
      site.style.willChange = moving ? "transform" : "";
    }
  };
  const drawn = new Array(14).fill(NaN);
  const SCROLL = 6; // its place in `drawn`
  const SHARPEN_AFTER = 250; // ms
  let lastMoved = -Infinity;
  let pageMoving = false;

  // --- enter / leave ----------------------------------------------------------

  const scrollImpl = {
    get: () => window.scrollY,
    set: (y, smooth) => {
      measurePage();
      window.scrollTo({ top: y, behavior: smooth ? "smooth" : "auto" });
    },
    offsetOf: (node) => {
      let y = 0;
      for (let n = node; n && n !== site; n = n.offsetParent) y += n.offsetTop;
      return y;
    },
  };

  // `held` lists movement keys that are already down.
  function enter(held = []) {
    if (active) return;
    active = true;

    scroll = window.scrollY;
    measurePage();
    angles.splice(0, angles.length, ...SITE_HOME);
    arm.setAngles(angles);
    goalFromHead();
    homing = false;
    calm = 0;
    drawn.fill(NaN);
    lastMoved = -Infinity;
    pageMoving = false;
    keys.clear();
    for (const key of held) if (MOVE_KEYS.has(key)) keys.add(key);
    lookX = lookY = 0;
    view = "outside";
    swapView();

    // The arm, readout and small window fade in once the first frame of the
    // view is on screen (see site-view.css).
    stage.classList.add("is-entering");
    document.body.append(spacer, stage);
    document.body.classList.add("arm-mode");
    page = new CSS3DObject(site);
    page.rotation.y = -Math.PI / 2; // face the arm
    site.style.userSelect = "";
    site.classList.add("arm-page");
    cssScene.add(page);
    measurePage();
    window.scrollTo(0, scroll);
    pageSize.observe(site);
    queueMirror(150);
    pageChanges.observe(site, { childList: true, subtree: true, attributes: true, characterData: true });
    setScrollImpl(scrollImpl);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("resize", resize);

    resize();
    last = performance.now();
    frame = requestAnimationFrame(tick);
    requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove("is-entering")));
  }

  function leave() {
    if (!active) return;
    active = false;
    const y = window.scrollY;
    cancelAnimationFrame(frame);

    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("contextmenu", onContextMenu);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("resize", resize);

    setScrollImpl(null);
    pageSize.disconnect();
    pageChanges.disconnect();
    clearTimeout(mirrorTimer);
    mirrorTimer = null;
    mirror.replaceChildren();
    cssScene.remove(page);
    page = null;
    site.removeAttribute("style");
    site.classList.remove("arm-page");
    document.body.prepend(site);
    stage.remove();
    spacer.remove();
    document.body.classList.remove("arm-mode");
    window.scrollTo(0, y);
  }

  // Draw each layer once off screen, so its shaders are compiled before the
  // view is first shown. One layer per frame.
  scene.updateMatrixWorld(true);
  for (const layer of [near, far, small]) {
    layer.render(scene, head);
    await nextFrame();
  }

  return {
    enter,
    leave,
    get active() {
      return active;
    },
    // For poking at from the console.
    arm,
    angles,
    orbit,
    swapView,
    // Fly the head along a path instead of by the keys (how the link-preview film is made, see
    // scripts/link-preview). Every frame `fn(dt)` returns { eye: [x, y, z], target: [x, y, z], roll } in world
    // metres and radians: where the camera is, what it looks at, and its tilt. `fly(null)` hands back to the keys.
    fly(fn) {
      path = fn;
      trimPos.set(0, 0, 0);
      trimQuat.identity();
      homing = false;
      calm = 0;
      if (!fn) goalFromHead();
    },
    // World position of a point on the page, given in CSS pixels from the page's top left corner.
    pagePoint(x, y) {
      placePage();
      return [planeX, page.position.y + pixel * (pageHeight / 2 - y), pixel * (x - site.offsetWidth / 2)];
    },
    // Where the head really is: [x, y, z] in world metres.
    headPosition() {
      solver.headPose(tmpPos, tmpQuat);
      return tmpPos.toArray();
    },
  };
}
