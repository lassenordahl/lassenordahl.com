// blood-earcut's site/worker.js. Runs viewer.wasm, which is written in Blood, and copies its pictures onto the canvases. A scene's
// functions in there start with its kind: `city_paint` paints the city.
const FRAME = 1000 / 30;
// What a scene is made from, if it comes in a file.
const FILES = {
  city: new URL("./manhattan.bin", import.meta.url),
  world: new URL("./world.bin", import.meta.url),
};
const loading = fetch(new URL("./viewer.wasm", import.meta.url))
  .then((source) => source.arrayBuffer())
  .then((bytes) => WebAssembly.instantiate(bytes, {}))
  .then(({ instance }) => (instance.exports.__wasm_call_ctors?.(), instance.exports));

const scenes = [];
onmessage = async ({ data }) => {
  const blood = await loading;
  if (data.start) {
    scenes[data.id] = { id: data.id, file: FILES[data.start.kind], ...data.start, pen: data.start.canvas.getContext("2d"), stale: true, fresh: true };
    return;
  }
  const scene = scenes[data.id];
  scene.stale = true;
  if (data.size) scene.box = data.size;
  if ("still" in data) scene.still = data.still;
  if ("visible" in data) scene.visible = data.visible;
  // Nothing is made, or downloaded, before it's on screen.
  if (scene.visible && !scene.starting) scene.starting = start(blood, scene);
  if (!scene.view) return;
  if (data.size) resize(blood, scene);
  if (data.drag) call(blood, scene, "drag", ...data.drag.map((far) => far / scene.zoom));
  for (const name of ["orbit", "point"]) if (data[name]) call(blood, scene, name, ...data[name]);
  if ("from" in data) {
    call(blood, scene, "from", data.from, scene.still ? 1 : 0);
    if (scene.kind === "world") cut(blood, scene);
  }
};

const call = (blood, scene, name, ...rest) => blood[`${scene.kind}_${name}`]?.(scene.view, ...rest);

async function start(blood, scene) {
  const make = blood[`${scene.kind}_new`];
  if (scene.file) {
    const file = new Uint8Array(await (await fetch(scene.file)).arrayBuffer());
    const at = blood.blood_alloc(file.length, 16) >>> 0;
    new Uint8Array(blood.memory.buffer).set(file, at);
    scene.view = make(at, file.length);
    blood.blood_free(at, file.length);
    cut(blood, scene);
    call(blood, scene, "settle");
  } else scene.view = make();
  resize(blood, scene);
}

function resize(blood, scene) {
  if (!scene.box?.[0] || !scene.box[1]) return;
  // A bigger window gets bigger dots, and not more of them: 3 pixels wide instead of 2, then 4.
  scene.zoom = Math.max(1, Math.ceil(2 * Math.sqrt((scene.box[0] * scene.box[1]) / 1.35e6)) / 2);
  const [width, height] = scene.box.map((side) => Math.ceil(side / scene.zoom));
  Object.assign(scene.canvas, { width, height });
  if (scene.pixels) blood.blood_free(scene.pixels, scene.size);
  scene.size = width * height * 4;
  scene.pixels = blood.blood_alloc(scene.size, 16) >>> 0;
  scene.picture = scene.pen.createImageData(width, height);
  scene.cell ??= 2;
  call(blood, scene, "resize", width, height, scene.cell);
  scene.stale = true;
}

function cut(blood, scene) {
  const started = performance.now();
  call(blood, scene, "cut");
  const ms = performance.now() - started;
  // What's cut for every frame shows its usual time, and not each one's.
  scene.ms = scene.file || !scene.ms ? ms : scene.ms + (ms - scene.ms) * 0.05;
}

// Three times a second is as often as anyone can read them.
function tell(blood, scene, now) {
  if (!blood[`${scene.kind}_count`] || now - scene.told < 330) return;
  scene.told = now;
  const [points, parts, triangles] = [0, 1, 2].map((what) => call(blood, scene, "count", what));
  const picked = scene.kind === "city" ? call(blood, scene, "count", 3) : 0;
  postMessage({ id: scene.id, points, parts, triangles, picked, ms: scene.ms.toFixed(1) });
}

function draw(blood, scene, now) {
  if (!scene.pixels || !scene.visible || (scene.still && !scene.stale)) return;
  const started = performance.now();
  // A still picture of a step shows it when it's nearly done.
  if (scene.still) for (let i = scene.fresh ? 0 : 149; i < 150; i++) call(blood, scene, "move", 1 + i / 30, scene.fresh ? 0 : 1);
  else call(blood, scene, "move", now / 1000, 0);
  scene.fresh = false;
  if (!scene.file) cut(blood, scene);
  call(blood, scene, "paint", scene.pixels, scene.size);
  scene.picture.data.set(new Uint8Array(blood.memory.buffer, scene.pixels, scene.size));
  scene.pen.putImageData(scene.picture, 0, 0);
  scene.stale = false;
  tell(blood, scene, now);
  // Slow machines get bigger dots.
  scene.slow = performance.now() - started > 60 ? (scene.slow ?? 0) + 1 : 0;
  if (scene.slow > 5 && scene.cell < 5) {
    scene.cell++;
    scene.slow = 0;
    resize(blood, scene);
  }
}

loading.then((blood) => {
  (function frame() {
    const started = performance.now();
    for (const scene of scenes) if (scene) draw(blood, scene, started);
    setTimeout(frame, Math.max(4, FRAME - (performance.now() - started)));
  })();
});
