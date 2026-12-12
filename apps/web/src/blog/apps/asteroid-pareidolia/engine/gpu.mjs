// The matcher's two heavy jobs on WebGPU.
//
//   coarse  one compute pass: every stored view (1-bit masks) against every turn of the drawing, by popcount
//   score   many poses at once: each pose's exact triangle silhouette is drawn into its own tile of one big
//           atlas texture (instanced, one draw per body), then a compute pass counts, per tile, the pixels
//           shared with the drawing and the pixels in either. One read-back per atlas.
//
// Silhouettes are exact: plain triangle rasterisation, a pixel is on when its centre is covered.

import { POSE } from "./math.mjs";
import { packBits, resample } from "./shape2d.mjs";

const COARSE = /* wgsl */ `
struct Params { rolls: u32, words: u32, total: u32, pad: u32 }
@group(0) @binding(0) var<storage, read> masks: array<u32>;
@group(0) @binding(1) var<storage, read> query: array<u32>;
@group(0) @binding(2) var<storage, read_write> result: array<vec2<u32>>;
@group(0) @binding(3) var<uniform> p: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let v = id.x;
  if (v >= p.total) { return; }
  for (var mirror = 0u; mirror < 2u; mirror++) {
    var best = -1.0;
    var bestRoll = 0u;
    for (var r = 0u; r < p.rolls; r++) {
      var inter = 0u;
      var uni = 0u;
      let q = (mirror * p.rolls + r) * p.words;
      for (var w = 0u; w < p.words; w++) {
        let a = masks[v * p.words + w];
        let b = query[q + w];
        inter += countOneBits(a & b);
        uni += countOneBits(a | b);
      }
      let value = f32(inter) / f32(max(uni, 1u));
      if (value > best) { best = value; bestRoll = r; }
    }
    result[2u * v + mirror] = vec2<u32>(bitcast<u32>(best), bestRoll);
  }
}`;

const DRAW = /* wgsl */ `
struct Grid { cols: f32, rows: f32 }
@group(0) @binding(0) var<uniform> grid: Grid;

struct Out { @builtin(position) position: vec4f, @location(0) u: vec2f }

@vertex
fn vs(@location(0) p: vec3f, @location(1) q: vec4f, @location(2) sst: vec3f, @location(3) tile: f32) -> Out {
  // body -> camera: rotate by the conjugate of the camera quaternion
  let qv = -q.xyz;
  let t = 2.0 * cross(qv, p);
  let cam = p + q.w * t + cross(qv, t);
  let u = sst.x * cam.xy + sst.yz;            // the drawing's canonical square, y up
  let col = tile - grid.cols * floor(tile / grid.cols);
  let row = floor(tile / grid.cols);
  let x = (col + (u.x + 1.0) * 0.5) / grid.cols;
  let y = (row + (1.0 - u.y) * 0.5) / grid.rows;
  var out: Out;
  out.position = vec4f(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.5, 1.0);
  out.u = u;
  return out;
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  if (abs(in.u.x) > 1.0 || abs(in.u.y) > 1.0) { discard; }   // stay inside this pose's tile
  return vec4f(1.0);
}`;

const COUNT = /* wgsl */ `
struct Params { cols: u32, res: u32, tiles: u32, pad: u32 }
@group(0) @binding(0) var atlas: texture_2d<f32>;
@group(0) @binding(1) var<storage, read> query: array<u32>;
@group(0) @binding(2) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(3) var<uniform> p: Params;

// one invocation per (tile, row)
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let tile = id.x;
  let row = id.y;
  if (tile >= p.tiles || row >= p.res) { return; }
  let ox = (tile % p.cols) * p.res;
  let oy = (tile / p.cols) * p.res + row;
  var inter = 0u;
  var uni = 0u;
  for (var x = 0u; x < p.res; x++) {
    let on = textureLoad(atlas, vec2<u32>(ox + x, oy), 0).r > 0.5;
    let bit = row * p.res + x;
    let want = ((query[bit >> 5u] >> (bit & 31u)) & 1u) == 1u;
    inter += u32(on && want);
    uni += u32(on || want);
  }
  atomicAdd(&counts[2u * tile], inter);
  atomicAdd(&counts[2u * tile + 1u], uni);
}`;

export async function createGpuBackend(catalogue, { atlas: wanted = 4096 } = {}) {
  if (typeof navigator === "undefined" || !navigator.gpu) throw new Error("WebGPU is not available");
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  let lost = false;
  device.lost.then(() => {
    lost = true;
  });

  const atlasSize = Math.min(wanted, device.limits.maxTextureDimension2D);
  const maxTiles = (atlasSize / 32) ** 2;
  const buffer = (data, usage) => {
    const b = device.createBuffer({ size: Math.ceil(data.byteLength / 4) * 4, usage: usage | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(b, 0, data);
    return b;
  };

  // static data
  const vertexBuffer = buffer(catalogue.positions, GPUBufferUsage.VERTEX);
  const indexBuffer = buffer(catalogue.indices, GPUBufferUsage.INDEX);
  const maskBuffer = buffer(catalogue.masks, GPUBufferUsage.STORAGE);
  const totalViews = catalogue.masks.length / catalogue.words;

  // coarse
  const coarseModule = device.createShaderModule({ code: COARSE });
  const coarsePipeline = await device.createComputePipelineAsync({ layout: "auto", compute: { module: coarseModule, entryPoint: "main" } });
  const coarseQuery = device.createBuffer({ size: 4 * 2 * 256 * catalogue.words, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const coarseOut = device.createBuffer({ size: 16 * totalViews, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const coarseRead = device.createBuffer({ size: 16 * totalViews, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const coarseParams = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const coarseBind = device.createBindGroup({
    layout: coarsePipeline.getBindGroupLayout(0),
    entries: [maskBuffer, coarseQuery, coarseOut, coarseParams].map((b, i) => ({ binding: i, resource: { buffer: b } })),
  });

  // score
  const atlas = device.createTexture({
    size: [atlasSize, atlasSize],
    format: "r8unorm",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  const atlasView = atlas.createView();
  const drawModule = device.createShaderModule({ code: DRAW });
  const drawPipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: {
      module: drawModule,
      entryPoint: "vs",
      buffers: [
        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] },
        {
          arrayStride: 32,
          stepMode: "instance",
          attributes: [
            { shaderLocation: 1, offset: 0, format: "float32x4" },
            { shaderLocation: 2, offset: 16, format: "float32x3" },
            { shaderLocation: 3, offset: 28, format: "float32" },
          ],
        },
      ],
    },
    fragment: { module: drawModule, entryPoint: "fs", targets: [{ format: "r8unorm" }] },
    primitive: { topology: "triangle-list", cullMode: "none" },
  });
  const gridBuffer = device.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const drawBind = device.createBindGroup({ layout: drawPipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: gridBuffer } }] });
  const instanceData = new Float32Array(maxTiles * 8);
  const instanceBuffer = device.createBuffer({ size: instanceData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });

  const countModule = device.createShaderModule({ code: COUNT });
  const countPipeline = await device.createComputePipelineAsync({ layout: "auto", compute: { module: countModule, entryPoint: "main" } });
  const countQuery = device.createBuffer({ size: (512 * 512) / 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const countOut = device.createBuffer({ size: 8 * maxTiles, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  const countParams = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const countBind = device.createBindGroup({
    layout: countPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: atlasView },
      { binding: 1, resource: { buffer: countQuery } },
      { binding: 2, resource: { buffer: countOut } },
      { binding: 3, resource: { buffer: countParams } },
    ],
  });
  const readPool = [];
  const takeRead = () => readPool.pop() || device.createBuffer({ size: 8 * maxTiles, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

  let canon = null;
  let queryRes = 0;
  const useQuery = (res) => {
    if (queryRes === res) return;
    device.queue.writeBuffer(countQuery, 0, packBits(resample(canon, res, 0, false, res >= 128 ? 2 : 4)));
    queryRes = res;
  };

  return {
    kind: "gpu",
    adapterInfo: adapter.info || null,
    get lost() {
      return lost;
    },
    setQuery(next) {
      canon = next;
      queryRes = 0;
    },

    async coarse(bits, rolls) {
      device.queue.writeBuffer(coarseQuery, 0, bits);
      device.queue.writeBuffer(coarseParams, 0, new Uint32Array([rolls, catalogue.words, totalViews, 0]));
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(coarsePipeline);
      pass.setBindGroup(0, coarseBind);
      pass.dispatchWorkgroups(Math.ceil(totalViews / 64));
      pass.end();
      encoder.copyBufferToBuffer(coarseOut, 0, coarseRead, 0, 16 * totalViews);
      device.queue.submit([encoder.finish()]);
      await coarseRead.mapAsync(GPUMapMode.READ);
      const raw = coarseRead.getMappedRange();
      const asFloat = new Float32Array(raw);
      const asInt = new Uint32Array(raw);
      const score = new Float32Array(2 * totalViews);
      const roll = new Uint16Array(2 * totalViews);
      for (let i = 0; i < 2 * totalViews; i++) {
        score[i] = asFloat[2 * i];
        roll[i] = asInt[2 * i + 1];
      }
      coarseRead.unmap();
      return { score, roll };
    },

    // tasks: [{ body, poses: Float32Array(count * 7) }] -> Float32Array of IoUs, in order.
    async score(tasks, res) {
      useQuery(res);
      const cols = atlasSize / res;
      const capacity = cols * cols;
      device.queue.writeBuffer(gridBuffer, 0, new Float32Array([cols, cols]));
      const total = tasks.reduce((n, t) => n + t.poses.length / POSE, 0);
      const out = new Float32Array(total);
      const pending = [];

      // Split the poses into atlas-fulls. A task may straddle two.
      let taskIndex = 0;
      let within = 0;
      let done = 0;
      while (done < total) {
        const draws = [];
        let tiles = 0;
        while (tiles < capacity && taskIndex < tasks.length) {
          const task = tasks[taskIndex];
          const count = Math.min(task.poses.length / POSE - within, capacity - tiles);
          for (let k = 0; k < count; k++) {
            const src = (within + k) * POSE;
            const dst = (tiles + k) * 8;
            for (let c = 0; c < POSE; c++) instanceData[dst + c] = task.poses[src + c];
            instanceData[dst + 7] = tiles + k;
          }
          draws.push({ body: task.body, first: tiles, count });
          tiles += count;
          within += count;
          if (within === task.poses.length / POSE) {
            taskIndex++;
            within = 0;
          }
        }
        device.queue.writeBuffer(instanceBuffer, 0, instanceData, 0, tiles * 8);
        device.queue.writeBuffer(countParams, 0, new Uint32Array([cols, res, tiles, 0]));
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ view: atlasView, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
        });
        pass.setPipeline(drawPipeline);
        pass.setBindGroup(0, drawBind);
        pass.setVertexBuffer(0, vertexBuffer);
        pass.setVertexBuffer(1, instanceBuffer);
        pass.setIndexBuffer(indexBuffer, "uint32");
        for (const d of draws) pass.drawIndexed(d.body.indexCount, d.count, d.body.firstIndex, 0, d.first);
        pass.end();
        encoder.clearBuffer(countOut, 0, 8 * tiles);
        const count = encoder.beginComputePass();
        count.setPipeline(countPipeline);
        count.setBindGroup(0, countBind);
        count.dispatchWorkgroups(Math.ceil(tiles / 8), Math.ceil(res / 8));
        count.end();
        const read = takeRead();
        encoder.copyBufferToBuffer(countOut, 0, read, 0, 8 * tiles);
        device.queue.submit([encoder.finish()]);
        const base = done;
        pending.push(
          read.mapAsync(GPUMapMode.READ, 0, 8 * tiles).then(() => {
            const counts = new Uint32Array(read.getMappedRange(0, 8 * tiles));
            for (let i = 0; i < tiles; i++) out[base + i] = counts[2 * i + 1] ? counts[2 * i] / counts[2 * i + 1] : 0;
            read.unmap();
            readPool.push(read);
          })
        );
        done += tiles;
      }
      await Promise.all(pending);
      return out;
    },

    dispose() {
      device.destroy();
    },
  };
}
