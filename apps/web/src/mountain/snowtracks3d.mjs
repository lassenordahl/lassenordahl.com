// Real 3D extruded dual-ski snow tracks and pushed-up snow berms.
//
// Each grounded ski (left & right independently) lays down a continuous 3D
// triangle-strip ribbon conforming to surface(mx, mz) with real 3D vertical
// displacement:
//   - Two distinct, subtle recessed ski grooves (leaving an undisturbed snow
//     ridge between the left and right skis)
//   - Raised 3D snow berms pushed UP (+Y) along the outside of carved/skidded
//     turns and deep powder ploughs, shaded with the mountain's exact sun
//     direction (Ld = normalize(.90, .81, -.44)) and cool alpine snow shadow.

import * as THREE from 'three';

const COLS = 6; // cross-section vertices per row: [outerSeam, outerBerm, grooveOut, grooveIn, innerBerm, innerSeam]
const STRIDE = COLS * 3;

function createTrackMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    vertexShader: `
      attribute vec4 trackInfo; // x: alpha, y: troughShade (0..1), z: bermHeight (0..1), w: age
      varying vec3 vNorm;
      varying vec4 vInfo;
      void main() {
        vNorm = normalize(normal);
        vInfo = trackInfo;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vNorm;
      varying vec4 vInfo;
      void main() {
        vec3 Ld = normalize(vec3(0.90, 0.81, -0.44));
        vec3 N = normalize(vNorm);
        float key = dot(N, Ld);
        float lit = smoothstep(-0.35, 0.82, key);

        // Subtle, natural alpine snow shading matching world.mjs:
        // cool alpine blue inside the two slight ski grooves, warm sunlit snow on raised 3D berms
        vec3 sunSnow   = vec3(1.02, 1.00, 0.96);
        vec3 shadeSnow = vec3(0.66, 0.77, 0.90);
        vec3 grooveCol = vec3(0.54, 0.67, 0.84);

        vec3 col = mix(shadeSnow, sunSnow, lit);
        float trough = vInfo.y;
        float wallShadow = clamp(0.62 - 0.58 * key, 0.0, 1.0);
        col = mix(col, grooveCol, trough * (0.48 + 0.42 * wallShadow));

        // Pushed-up 3D outer snow berm: sunlit crest on sun side, cool shadow on leeward side
        float berm = vInfo.z;
        vec3 bermCol = mix(vec3(0.62, 0.74, 0.89), vec3(1.05, 1.03, 0.98), lit);
        col = mix(col, bermCol, berm * 0.82);

        float alpha = vInfo.x;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createRibbon({ maxRows = 700, material }) {
  const maxVerts = maxRows * COLS;
  const maxQuads = (maxRows - 1) * (COLS - 1);
  const positions = new Float32Array(maxVerts * 3);
  const normals = new Float32Array(maxVerts * 3);
  const info = new Float32Array(maxVerts * 4);
  const indices = new Uint32Array(maxQuads * 6);

  // Pre-wire quad indices across consecutive rows (degenerate rows collapsed to 0 alpha)
  let ptr = 0;
  for (let r = 0; r < maxRows - 1; r++) {
    const a0 = r * COLS;
    const b0 = (r + 1) * COLS;
    for (let c = 0; c < COLS - 1; c++) {
      const a = a0 + c;
      const b = a0 + c + 1;
      const d = b0 + c;
      const e = b0 + c + 1;
      indices[ptr++] = a; indices[ptr++] = d; indices[ptr++] = b;
      indices[ptr++] = b; indices[ptr++] = d; indices[ptr++] = e;
    }
  }

  const geom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const normAttr = new THREE.BufferAttribute(normals, 3);
  const infoAttr = new THREE.BufferAttribute(info, 4);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  normAttr.setUsage(THREE.DynamicDrawUsage);
  infoAttr.setUsage(THREE.DynamicDrawUsage);

  geom.setAttribute('position', posAttr);
  geom.setAttribute('normal', normAttr);
  geom.setAttribute('trackInfo', infoAttr);
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.setDrawRange(0, 0);

  const mesh = new THREE.Mesh(geom, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  let rowCount = 0;
  let lastPt = null;
  let inStroke = false;

  function writeRow(rowIdx, verts, norms, infos) {
    const pOff = rowIdx * STRIDE;
    const iOff = rowIdx * COLS * 4;
    for (let c = 0; c < COLS; c++) {
      positions[pOff + c * 3] = verts[c][0];
      positions[pOff + c * 3 + 1] = verts[c][1];
      positions[pOff + c * 3 + 2] = verts[c][2];
      normals[pOff + c * 3] = norms[c][0];
      normals[pOff + c * 3 + 1] = norms[c][1];
      normals[pOff + c * 3 + 2] = norms[c][2];
      info[iOff + c * 4] = infos[c][0];
      info[iOff + c * 4 + 1] = infos[c][1];
      info[iOff + c * 4 + 2] = infos[c][2];
      info[iOff + c * 4 + 3] = infos[c][3];
    }
  }

  function shiftOldest() {
    // Drop oldest quarter when full so long runs keep laying fresh 3D tracks
    const drop = Math.floor(maxRows * 0.25);
    const keep = rowCount - drop;
    positions.copyWithin(0, drop * STRIDE, rowCount * STRIDE);
    normals.copyWithin(0, drop * STRIDE, rowCount * STRIDE);
    info.copyWithin(0, drop * COLS * 4, rowCount * COLS * 4);
    rowCount = keep;
  }

  function breakStroke() {
    if (!inStroke) return;
    inStroke = false;
    lastPt = null;
  }

  /**
   * Append a 3D extruded cross-section at (mx, mz) using surfaceY(x, z).
   *   halfGroove: half-width of the individual ski rut (mountain units)
   *   bermOut / bermIn: pushed-up 3D snow bank height (+Y, mountain units) on left/right of this ski
   *   depth: 0..1 visual trough depth
   */
  function addPoint(mx, mz, dirX, dirZ, surfaceY, {
    halfGroove = 0.0055,
    bermOut = 0.008,
    bermIn = 0.003,
    depth = 0.45,
    alphaScale = 0.88,
  } = {}) {
    if (lastPt) {
      const dist = Math.hypot(mx - lastPt[0], mz - lastPt[1]);
      if (dist < 0.018) return;
      if (dist > 0.45) {
        breakStroke();
      }
    }

    if (rowCount >= maxRows - 2) shiftOldest();

    // Perpendicular lateral vector in ground plane: +side = left of travel
    const dLen = Math.hypot(dirX, dirZ) || 1;
    const fx = dirX / dLen;
    const fz = dirZ / dLen;
    const sx = -fz;
    const sz = fx;

    // Cross-section lateral offsets kept strictly narrower than half-stance (~0.010)
    // so Left & Right ski tracks stay TWO crisp parallel tracks with undisturbed snow between them!
    const bermWOut = halfGroove * 1.45 + bermOut * 0.55;
    const bermWIn = halfGroove * 0.95 + bermIn * 0.35;
    const offsets = [
      halfGroove + bermWOut * 1.55, // 0: outer ground seam
      halfGroove + bermWOut * 0.60, // 1: outer 3D pushed-up snow berm crest (+Y!)
      halfGroove,                   // 2: outer groove edge
      -halfGroove,                  // 3: inner groove edge
      -(halfGroove + bermWIn * 0.60), // 4: inner snow lip crest (+Y!)
      -(halfGroove + bermWIn * 1.45), // 5: inner ground seam
    ];

    // Real 3D vertical lifts relative to exact surface(x, z): clear curved mesh chords,
    // with genuinely raised +Y pushed-up snow walls on outer/inner berms!
    const lift = [
      0.0022,
      0.0040 + bermOut,
      0.0028,
      0.0028,
      0.0034 + bermIn,
      0.0022,
    ];

    const verts = new Array(COLS);
    for (let c = 0; c < COLS; c++) {
      const vx = mx + sx * offsets[c];
      const vz = mz + sz * offsets[c];
      const vy = surfaceY(vx, vz) + lift[c];
      verts[c] = [vx, vy, vz];
    }

    // Estimate true 3D surface normals across the extruded snow walls & berm crests!
    const norms = new Array(COLS);
    const baseTilt = 0.65 + depth * 0.55;
    for (let c = 0; c < COLS; c++) {
      const prev = verts[Math.max(0, c - 1)];
      const next = verts[Math.min(COLS - 1, c + 1)];
      // Tangent across cross-section (from outer +side toward inner -side)
      const tx = next[0] - prev[0];
      const ty = next[1] - prev[1];
      const tz = next[2] - prev[2];
      // Add subtle synthetic groove-wall bevel on groove edges (c=2, c=3) so the narrow rut catches crisp 3D light
      let ny = 1;
      let nx = 0;
      let nz = 0;
      // Cross(forward, tangent_across) -> upward-pointing normal
      nx = fz * ty - 0;
      ny = fx * tz - fz * tx;
      nz = 0 - fx * ty;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      if (c === 2) { nx -= sx * baseTilt * 0.35; nz -= sz * baseTilt * 0.35; }
      if (c === 3) { nx += sx * baseTilt * 0.35; nz += sz * baseTilt * 0.35; }
      const nl = Math.hypot(nx, ny, nz) || 1;
      norms[c] = [nx / nl, ny / nl, nz / nl];
    }

    const bermOutNorm = Math.min(1, bermOut / 0.015);
    const bermInNorm = Math.min(1, bermIn / 0.015);
    const aGroove = Math.min(0.82, (0.42 + depth * 0.36) * alphaScale);
    const aBermOut = Math.min(0.85, (0.34 + bermOutNorm * 0.48) * alphaScale);
    const aBermIn = Math.min(0.62, (0.20 + bermInNorm * 0.36) * alphaScale);

    // [alpha, troughShade, bermShade, age]
    const infos = [
      [0, 0, 0, 0],
      [aBermOut, 0, bermOutNorm, 0],
      [aGroove, depth, 0, 0],
      [aGroove, depth, 0, 0],
      [aBermIn, 0, bermInNorm, 0],
      [0, 0, 0, 0],
    ];

    if (!inStroke && rowCount > 0) {
      // Insert zero-alpha degenerate bridge rows so separate strokes never stretch a triangle across the hill
      const zeroInfos = infos.map(() => [0, 0, 0, 0]);
      // Repeat previous row at alpha 0, then new row at alpha 0
      const prevOff = (rowCount - 1) * STRIDE;
      const prevVerts = Array.from({ length: COLS }, (_, c) => [
        positions[prevOff + c * 3],
        positions[prevOff + c * 3 + 1],
        positions[prevOff + c * 3 + 2],
      ]);
      writeRow(rowCount++, prevVerts, norms, zeroInfos);
      writeRow(rowCount++, verts, norms, zeroInfos);
    }

    writeRow(rowCount++, verts, norms, infos);
    inStroke = true;
    lastPt = [mx, mz];

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    infoAttr.needsUpdate = true;
    geom.setDrawRange(0, Math.max(0, (rowCount - 1) * (COLS - 1) * 6));
  }

  function clear() {
    rowCount = 0;
    lastPt = null;
    inStroke = false;
    geom.setDrawRange(0, 0);
  }

  function dispose() {
    geom.dispose();
  }

  return { mesh, addPoint, breakStroke, clear, dispose };
}

export function createSnowTracks3D(scene) {
  const group = new THREE.Group();
  group.name = 'snow-tracks-3d';
  scene.add(group);

  const material = createTrackMaterial();
  const ribbons = {
    l: createRibbon({ maxRows: 750, material }),
    r: createRibbon({ maxRows: 750, material }),
    crash: createRibbon({ maxRows: 250, material }),
  };
  group.add(ribbons.l.mesh, ribbons.r.mesh, ribbons.crash.mesh);

  function clear() {
    ribbons.l.clear();
    ribbons.r.clear();
    ribbons.crash.clear();
  }

  function breakAll() {
    ribbons.l.breakStroke();
    ribbons.r.breakStroke();
    ribbons.crash.breakStroke();
  }

  function dispose() {
    ribbons.l.dispose();
    ribbons.r.dispose();
    ribbons.crash.dispose();
    material.dispose();
    scene.remove(group);
  }

  return { ribbons, group, clear, breakAll, dispose };
}
