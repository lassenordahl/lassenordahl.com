import * as THREE from "three";

// Winter checkpoint, mountain seed 178, site 12. Row-major float32 heights
// relative to the site base; +z runs downhill and +x across the fall line.
export function glade(samples) {
  const span = 3.6,
    segments = 144;
  const geometry = new THREE.PlaneGeometry(span, span, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  if (samples.length !== positions.count) throw Error("Incomplete tile");
  for (let i = 0; i < positions.count; i++) positions.setY(i, samples[i]);
  geometry.computeVertexNormals();

  // Keep daylight fixed in mountain space while the inspection camera moves.
  const sun = new THREE.Vector3(-1, 0.7, 0.18).normalize();
  const shadow = new THREE.Color("#6188b8"),
    light = new THREE.Color("#fff6e4");
  const normal = new THREE.Vector3(),
    color = new THREE.Color();
  const colors = new THREE.Float32BufferAttribute(
    new Float32Array(positions.count * 3),
    3,
  );
  for (let i = 0; i < positions.count; i++) {
    normal.fromBufferAttribute(geometry.attributes.normal, i);
    const mix = THREE.MathUtils.smoothstep(normal.dot(sun), -0.32, 0.85);
    color.lerpColors(shadow, light, mix);
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  geometry.setAttribute("color", colors);
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
}
