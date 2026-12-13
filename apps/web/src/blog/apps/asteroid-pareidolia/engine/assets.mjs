// Reading the baked files. They are static files under /pareidolia/, named by content hash.
// The .bin files are gzip streams; a mesh inside is the small codec from the bake (pareidolia/bake.py).

export async function gunzip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  // A server may already have undone the gzip (Content-Encoding); then the magic bytes are gone.
  if (u8[0] !== 0x1f || u8[1] !== 0x8b) return u8;
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const ESCAPE = 0xffff;

// bytes -> { positions: Float32Array (xyz, bounding sphere radius 1), indices: Uint32Array }
export function decodeMesh(u8, offset = 0, quant = 32767) {
  const view = new DataView(u8.buffer, u8.byteOffset + offset);
  const n = view.getUint32(0, true);
  const m = view.getUint32(4, true);
  const indices = new Uint32Array(3 * m);
  let hwm = 0;
  let at = 8;
  for (let i = 0; i < 3 * m; i++) {
    let code = view.getUint16(at, true);
    at += 2;
    if (code === ESCAPE) {
      // a reference further back than 16 bits reach (only in big meshes): the distance follows in two halves
      code = view.getUint16(at, true) + view.getUint16(at + 2, true) * 65536;
      at += 4;
    }
    indices[i] = code === 0 ? hwm++ : hwm - code;
  }
  const positions = new Float32Array(3 * n);
  const base = u8.byteOffset + offset + at;
  const raw = new Uint8Array(u8.buffer, base, 6 * n);
  for (let k = 0; k < 3; k++) {
    let value = 0;
    for (let i = 0; i < n; i++) {
      const zig = raw[2 * n * k + i] | (raw[2 * n * k + n + i] << 8);
      value = ((value + ((zig >>> 1) ^ -(zig & 1))) << 16) >> 16; // running sum, wrapping like int16
      positions[3 * i + k] = value / quant;
    }
  }
  return { positions, indices, bytes: at + 6 * n };
}

// Everything the matcher needs, from the three matching-tier files.
export function buildCatalogue(doc, meshBytes, indexBytes) {
  const bodies = doc.bodies.map((b, i) => ({ ...b, index: i }));
  const meshes = bodies.map((b) => decodeMesh(meshBytes, b.offset, doc.quant));
  const vertexCount = meshes.reduce((s, m) => s + m.positions.length / 3, 0);
  const indexCount = meshes.reduce((s, m) => s + m.indices.length, 0);
  const positions = new Float32Array(3 * vertexCount);
  const indices = new Uint32Array(indexCount);
  let v = 0;
  let f = 0;
  meshes.forEach((m, i) => {
    positions.set(m.positions, 3 * v);
    for (let k = 0; k < m.indices.length; k++) indices[f + k] = m.indices[k] + v;
    Object.assign(bodies[i], { firstVertex: v, vertexCount: m.positions.length / 3, firstIndex: f, indexCount: m.indices.length });
    v += m.positions.length / 3;
    f += m.indices.length;
  });
  const views = doc.views;
  const words = doc.words;
  const total = bodies.length * views;
  // Copy out of the gunzipped buffer so the typed arrays are aligned.
  const masks = new Uint32Array(indexBytes.slice(0, 4 * total * words).buffer);
  const params = new Float32Array(indexBytes.slice(4 * total * words, 4 * total * words + 12 * total).buffer);
  return { doc, bodies, positions, indices, masks, params, views, words, res: doc.res, r0: doc.r0, viewQuats: doc.view_quats };
}

// Browser loader. `base` ends with a slash; `manifest` is the tiny JSON the bake writes ({ bodies: name }).
export async function loadCatalogue(base, manifest, { signal } = {}) {
  const get = async (name) => {
    const res = await fetch(base + name, { signal });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    return res;
  };
  const doc = await (await get(manifest.bodies)).json();
  const [meshBytes, indexBytes] = await Promise.all(
    [doc.meshes, doc.index].map(async (name) => gunzip(await (await get(name)).arrayBuffer()))
  );
  return buildCatalogue(doc, meshBytes, indexBytes);
}

// One display mesh (the body's full model), fetched when a body is first shown. `quant` is the catalogue's:
// the display files use the same scale as the matching meshes, so the body fills the outline it matched.
const shown = new Map();
export function loadDisplayMesh(base, body, quant) {
  if (!shown.has(body.id)) {
    const job = fetch(base + body.display)
      .then((res) => {
        if (!res.ok) throw new Error(`${body.display}: HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then(gunzip)
      .then((bytes) => decodeMesh(bytes, 0, quant));
    job.catch(() => shown.delete(body.id));
    shown.set(body.id, job);
  }
  return shown.get(body.id);
}
