// blood-meshoptimizer's site/worker.js. Runs viewer.wasm, which is written in Blood, and copies its pictures onto the canvases. A
// scene's functions in there start with its kind: `heart_paint` paints the heart.
const FRAME = 1000 / 30;
const get = async (url) => {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return answer.arrayBuffer();
};
const loading = get(new URL("./viewer.wasm", import.meta.url))
  .then((bytes) => WebAssembly.instantiate(bytes, {}))
  .then(({ instance }) => (instance.exports.__wasm_call_ctors?.(), instance.exports));
let mesh;

const scenes = [];
onmessage = async ({ data }) => {
  if (data.start) {
    scenes[data.id] = { id: data.id, ...data.start, pen: data.start.canvas.getContext("2d"), turned: [0, 0], stale: true };
    return;
  }
  const scene = scenes[data.id];
  scene.stale = true;
  if (data.size) [scene.box, scene.resized] = [data.size, true];
  if (data.want) [scene.want, scene.uncut] = [data.want, true];
  if (data.orbit) scene.turned = scene.turned.map((angle, i) => angle + data.orbit[i]);
  if ("visible" in data) scene.visible = data.visible;
  // Nothing is made, or downloaded, before it's on screen.
  if (scene.visible && !scene.starting) scene.starting = start(scene).catch((error) => {
    // Tries again the next time it comes into view.
    scene.starting = mesh = undefined;
    console.error(error);
  });
};

const call = (blood, scene, name, ...rest) => blood[`${scene.kind}_${name}`]?.(scene.view, ...rest);

async function start(scene) {
  const blood = await loading;
  const file = new Uint8Array(await (mesh ??= get(new URL("./heart.bin", import.meta.url))));
  const at = blood.blood_alloc(file.length, 16) >>> 0;
  new Uint8Array(blood.memory.buffer).set(file, at);
  scene.view = blood[`${scene.kind}_new`](at, file.length);
  blood.blood_free(at, file.length);
  scene.uncut = true;
}

function resize(blood, scene) {
  if (!scene.box[0] || !scene.box[1]) return;
  scene.resized = false;
  // A bigger window gets bigger dots, and not more of them: 3 pixels wide instead of 2, then 4.
  const zoom = Math.max(1, Math.ceil(2 * Math.sqrt((scene.box[0] * scene.box[1]) / 1.35e6)) / 2);
  const [width, height] = scene.box.map((side) => Math.ceil(side / zoom));
  Object.assign(scene.canvas, { width, height });
  if (scene.pixels) blood.blood_free(scene.pixels, scene.size);
  scene.size = width * height * 4;
  scene.pixels = blood.blood_alloc(scene.size, 16) >>> 0;
  scene.picture = scene.pen.createImageData(width, height);
  call(blood, scene, "resize", width, height, 2);
}

function cut(blood, scene) {
  scene.uncut = false;
  if (scene.want) call(blood, scene, "want", scene.want);
  const started = performance.now();
  call(blood, scene, "cut");
  const ms = performance.now() - started;
  postMessage({ id: scene.id, ms, counts: Array.from({ length: 16 }, (_, what) => call(blood, scene, "count", what)) });
}

function draw(blood, scene) {
  if (!scene.view || !scene.box || !scene.visible) return;
  // Only right before painting, because a canvas goes blank when its size changes.
  if (scene.resized) resize(blood, scene);
  if (!scene.pixels || !(scene.stale || scene.uncut)) return;
  if (scene.uncut) cut(blood, scene);
  if (scene.turned.some(Boolean)) call(blood, scene, "orbit", ...scene.turned);
  scene.turned = [0, 0];
  call(blood, scene, "paint", scene.pixels, scene.size);
  scene.picture.data.set(new Uint8Array(blood.memory.buffer, scene.pixels, scene.size));
  scene.pen.putImageData(scene.picture, 0, 0);
  scene.stale = false;
}

loading.then((blood) => {
  (function frame() {
    const started = performance.now();
    for (const scene of scenes) {
      if (!scene || scene.broken) continue;
      // One broken scene must not stop the others.
      try { draw(blood, scene); } catch (error) { scene.broken = true; console.error(error); }
    }
    setTimeout(frame, Math.max(4, FRAME - (performance.now() - started)));
  })();
});
