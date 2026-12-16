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
  geometry.setAttribute(
    "shade",
    new THREE.BufferAttribute(new Float32Array(positions.count), 1),
  );
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    uniforms: { shadowBlue: { value: new THREE.Color("#4b76ad") } },
    vertexShader: `
      attribute float shade;
      varying vec4 snow;
      void main() {
        snow = vec4(color, shade);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform vec3 shadowBlue;
      varying vec4 snow;
      void main() {
        float grain = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
        float amount = snow.a * (.8 + .4 * grain);
        gl_FragColor = vec4(mix(snow.rgb, shadowBlue, amount),1.);
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(geometry, material);
}

// Keep the orbit pivot on the actual triangle, even at maximum zoom.
export function constrainTarget(geometry, target, cameraPosition) {
  const { width, widthSegments: n } = geometry.parameters;
  const step = width / n;
  const limit = width / 2 - step;
  const x = THREE.MathUtils.clamp(target.x, -limit, limit);
  const z = THREE.MathUtils.clamp(target.z, -limit, limit);
  const y = heightAt(geometry, x, z);
  cameraPosition.sub(target);
  target.set(x, y, z);
  cameraPosition.add(target);
}

// Interior points use the same diagonal as PlaneGeometry.
export function heightAt(geometry, x, z) {
  const { width, widthSegments: n } = geometry.parameters;
  const step = width / n;
  const col = (x + width / 2) / step,
    row = (z + width / 2) / step;
  const i = Math.floor(row) * (n + 1) + Math.floor(col);
  const u = col % 1,
    v = row % 1;
  const height = (index) => geometry.attributes.position.getY(index);
  const b = height(i + 1),
    c = height(i + n + 1);
  return u + v <= 1
    ? (1 - u - v) * height(i) + u * b + v * c
    : (u + v - 1) * height(i + n + 2) + (1 - v) * b + (1 - u) * c;
}
