// Draws a scene in the site's look: solid black bodies with 1px white lines on
// their outlines and edges, nearer parts hiding the lines behind them.
//
// Every smooth surface (the side of a cylinder, one face of a box) carries its
// own number. The scene is first drawn into an offscreen buffer that stores
// that number per pixel; a second pass then draws a line wherever two
// neighbouring pixels show different surfaces. There are no angle or depth
// thresholds to tune, so lines cannot break up or double.
//
// This relies on every shape being convex, so one surface can never pass in
// front of itself. Flat faces of touching shapes must not lie in the same
// plane facing the same way, and a round part must not just touch a flat face
// from inside, or the two surfaces flicker where they meet.
//
// Pixels nothing covers are left transparent so the canvas can sit over other
// content.

import * as THREE from "three";

let nextSurface = 1;

// Give each surface of a geometry its own number, stored per vertex. Box,
// cylinder and extruded geometries already split their surfaces into groups.
export function tagSurfaces(geometry) {
  const count = geometry.attributes.position.count;
  const ids = new Float32Array(count);
  const groups = geometry.groups.length
    ? geometry.groups
    : [{ start: 0, count: geometry.index ? geometry.index.count : count }];
  for (const group of groups) {
    const id = nextSurface++;
    const end = Math.min(group.start + group.count, geometry.index ? geometry.index.count : count);
    for (let i = group.start; i < end; i++) {
      ids[geometry.index ? geometry.index.getX(i) : i] = id;
    }
  }
  geometry.setAttribute("surfaceId", new THREE.BufferAttribute(ids, 1));
  return geometry;
}

const surfaceMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { uClip: { value: new THREE.Vector4(0, 0, 0, 1) } },
    vertexShader: /* glsl */ `
      attribute float surfaceId;
      varying float vSurface;
      varying vec3 vWorld;
      void main() {
        vSurface = surfaceId;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec4 uClip;
      varying float vSurface;
      varying vec3 vWorld;
      void main() {
        if (dot(vWorld, uClip.xyz) + uClip.w < 0.0) discard;
        float id = floor(vSurface + 0.5);
        gl_FragColor = vec4(mod(id, 256.0) / 255.0, floor(id / 256.0) / 255.0, 0.0, 1.0);
      }`,
  });

const edgeMaterial = () =>
  new THREE.ShaderMaterial({
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tSurface: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uLine: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tSurface;
      uniform vec2 uTexel;
      uniform float uLine;
      varying vec2 vUv;

      float differs(vec4 a, vec4 b) {
        vec4 d = abs(a - b);
        return max(max(d.r, d.g), d.a) > 0.5 / 255.0 ? 1.0 : 0.0;
      }

      // x: is there a line at this sample, y: is it covered by a body.
      vec2 probe(vec2 uv) {
        vec4 c = texture2D(tSurface, uv);
        float edge = max(
          differs(c, texture2D(tSurface, uv + vec2(uTexel.x * uLine, 0.0))),
          differs(c, texture2D(tSurface, uv + vec2(0.0, uTexel.y * uLine)))
        );
        return vec2(edge, c.a);
      }

      void main() {
        // The buffer holds 2x2 samples per screen pixel; averaging them is
        // what smooths the lines.
        vec2 h = uTexel * 0.5;
        vec2 sum = probe(vUv + vec2(-h.x, -h.y)) + probe(vUv + vec2(h.x, -h.y))
                 + probe(vUv + vec2(-h.x, h.y)) + probe(vUv + vec2(h.x, h.y));
        float edge = sum.x * 0.25;
        float body = sum.y * 0.25;
        gl_FragColor = vec4(vec3(edge), max(edge, body));
      }`,
  });

const SAMPLES = 2; // buffer samples per screen pixel, each way
// The most samples one buffer may hold. A very large or dense screen is drawn
// a little coarser instead of asking the GPU for more than this.
const MAX_SAMPLES = 24e6;

export function createOutlineView(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, depth: false, stencil: false });
  renderer.setClearColor(0x000000, 0);

  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });

  const surfaces = surfaceMaterial();
  const edges = edgeMaterial();
  edges.uniforms.tSurface.value = target.texture;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), edges);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCamera = new THREE.Camera();

  let cssWidth = 1;
  let cssHeight = 1;
  let blank = false;

  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    dpr = Math.min(dpr, Math.sqrt(MAX_SAMPLES / (w * h * SAMPLES * SAMPLES)));
    const tw = Math.floor(w * dpr) * SAMPLES;
    const th = Math.floor(h * dpr) * SAMPLES;
    if (w === cssWidth && h === cssHeight && tw === target.width && th === target.height) return;
    cssWidth = w;
    cssHeight = h;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    target.setSize(tw, th);
    edges.uniforms.uTexel.value.set(1 / tw, 1 / th);
    // A line is one CSS pixel wide, the same as the site's 1px borders.
    edges.uniforms.uLine.value = Math.max(1, Math.round(dpr)) * SAMPLES;
    blank = false;
  };
  resize();

  // `clip` is an optional plane (Vector4: normal and offset); only the side
  // the normal points to is drawn. `overlay` is an optional scene of helpers
  // drawn straight on top. `region` optionally limits the work to a rectangle
  // of the screen ({ x0, y0, x1, y1 }, from -1 to 1, y up) known to contain
  // everything; the rest is left clear.
  const render = (scene, camera, { clip = null, overlay = null, region = null } = {}) => {
    if (clip) surfaces.uniforms.uClip.value.copy(clip);
    else surfaces.uniforms.uClip.value.set(0, 0, 0, 1);
    blank = false;

    if (region) {
      // Lines are found by comparing neighbours, so the buffer is filled a
      // little beyond the rectangle the lines are drawn in.
      const pad = 4;
      const px0 = Math.max(0, Math.floor(((region.x0 + 1) / 2) * cssWidth) - pad);
      const py0 = Math.max(0, Math.floor(((region.y0 + 1) / 2) * cssHeight) - pad);
      const px1 = Math.min(cssWidth, Math.ceil(((region.x1 + 1) / 2) * cssWidth) + pad);
      const py1 = Math.min(cssHeight, Math.ceil(((region.y1 + 1) / 2) * cssHeight) + pad);
      const sx = target.width / cssWidth;
      const sy = target.height / cssHeight;
      const m = edges.uniforms.uLine.value + SAMPLES;
      target.scissor.set(px0 * sx - m, py0 * sy - m, (px1 - px0) * sx + 2 * m, (py1 - py0) * sy + 2 * m);
      target.scissorTest = true;
      renderer.setRenderTarget(null);
      renderer.setScissorTest(false);
      renderer.clear();
      renderer.setScissor(px0, py0, px1 - px0, py1 - py0);
      renderer.setScissorTest(true);
    } else {
      target.scissorTest = false;
      renderer.setRenderTarget(null);
      renderer.setScissorTest(false);
      renderer.clear();
    }

    scene.overrideMaterial = surfaces;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    scene.overrideMaterial = null;

    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCamera);

    if (overlay) {
      renderer.setScissorTest(false);
      renderer.autoClear = false;
      renderer.render(overlay, camera);
      renderer.autoClear = true;
    }
  };

  // Leave the canvas empty. Costs nothing when it already is.
  const clear = () => {
    if (blank) return;
    blank = true;
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.clear();
  };

  return { renderer, render, resize, clear };
}
