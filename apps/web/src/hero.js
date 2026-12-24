// The hero picture: the photo drawn on one rectangle, with its blue channel
// drifting on slow noise. Plain WebGL, so the home page does not have to load
// a 3D library before it can show anything.

import vertexShader from "./shaders/test/vertex.glsl";
import fragmentShader from "./shaders/test/fragment.glsl";

// The shaders were written for three.js, which declares these for them.
const VERTEX_PREFIX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
`;
const FRAGMENT_PREFIX = "precision highp float;\n";

// The rectangle is 14 x 9 units, seen from 11 units away by a 50 degree lens.
const PLANE_W = 14;
const PLANE_H = 9;
const DISTANCE = 11;
const FOV = (50 * Math.PI) / 180;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "shader failed to compile");
  }
  return shader;
}

export function initHero(container) {
  const canvas = container.querySelector("canvas.webgl");
  const image = container.querySelector(".glow-image");
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) throw new Error("no WebGL");

  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_PREFIX + vertexShader));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_PREFIX + fragmentShader));
  gl.bindAttribLocation(program, 0, "position");
  gl.bindAttribLocation(program, 1, "uv");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "shader failed to link");
  }
  gl.useProgram(program);

  const w = PLANE_W / 2;
  const h = PLANE_H / 2;
  // x, y, z, u, v for the two triangles of the rectangle.
  const vertices = new Float32Array([
    -w, -h, 0, 0, 0,
    w, -h, 0, 1, 0,
    -w, h, 0, 0, 1,
    w, h, 0, 1, 1,
  ]);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);

  const uTime = gl.getUniformLocation(program, "uTime");
  const uProjection = gl.getUniformLocation(program, "projectionMatrix");
  // The camera sits straight back from the rectangle.
  gl.uniformMatrix4fv(
    gl.getUniformLocation(program, "modelViewMatrix"),
    false,
    new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -DISTANCE, 1])
  );
  gl.uniform1i(gl.getUniformLocation(program, "uTexture"), 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // Reuse the photo the page already loaded for the glow behind the canvas.
  let ready = false;
  const upload = async () => {
    // Decode off the main thread first, so the upload does not stall a frame.
    try {
      await image.decode();
    } catch {
      // Draw it anyway; decoding then happens during the upload.
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    ready = true;
    draw(performance.now());
    // Fade in (app.css) from the next frame, once the first picture is up.
    requestAnimationFrame(() => canvas.classList.add("is-ready"));
  };
  if (image.complete && image.naturalWidth) upload();
  else image.addEventListener("load", upload, { once: true });

  const resize = () => {
    // Layout size, so the arm view's 3D transform does not count. It is zero
    // while a post hides the hero: keep the last size until it is back.
    const rect = { width: container.clientWidth, height: container.clientHeight };
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(rect.width * dpr));
    const height = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    gl.viewport(0, 0, width, height);
    const f = 1 / Math.tan(FOV / 2);
    const near = 0.1;
    const far = 2000;
    gl.uniformMatrix4fv(
      uProjection,
      false,
      new Float32Array([
        f / (width / height), 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) / (near - far), -1,
        0, 0, (2 * far * near) / (near - far), 0,
      ])
    );
  };

  const started = performance.now();
  const draw = (now) => {
    if (!ready) return;
    gl.uniform1f(uTime, (now - started) / 1000);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  let frame = null;
  const tick = (now) => {
    draw(now);
    frame = requestAnimationFrame(tick);
  };
  const start = () => {
    if (frame === null) frame = requestAnimationFrame(tick);
  };
  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };

  resize();
  // Also runs when the hero comes back after the window changed size under a post.
  new ResizeObserver(() => {
    resize();
    draw(performance.now());
  }).observe(container);

  // No drawing while the hero is scrolled out of view or the tab is hidden,
  // or in the arm view: there the page is a 3D sheet, and a canvas inside it
  // that changes every frame makes the browser recomposite the whole sheet
  // each frame. The glow holds still there instead.
  let visible = true;
  const armView = () => document.body.classList.contains("arm-mode");
  const update = () => (visible && !document.hidden && !armView() ? start() : stop());
  new MutationObserver(update).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    update();
  }).observe(container);
  document.addEventListener("visibilitychange", update);
  start();
}
