import * as THREE from "three";
import { heightAt } from "./terrain.mjs";
import { planting } from "./stands.mjs";
import { spruceGeometry, spruceMaterial } from "./sculpted.mjs";

// Capture the actual snow and needles at eight bearings and four elevations.
// The target is shared across slider changes and repainted after WebGL loss.
function silhouettes(renderer, geometry, material, capacity) {
  const pixels = 192;
  const target = new THREE.WebGLRenderTarget(8 * pixels, 4 * pixels, {
    minFilter: THREE.LinearMipmapLinearFilter,
    generateMipmaps: true,
  });
  const prototype = new THREE.Mesh(geometry, material);
  const camera = new THREE.OrthographicCamera(-0.6, 0.6, 0.6, -0.6, 0.01, 5);
  const center = new THREE.Vector3(0, 0.5, 0);
  function bake() {
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.autoClear = false;
    for (let row = 0; row < 4; row++) {
      const pitch = (row * Math.PI) / 6;
      for (let col = 0; col < 8; col++) {
        const yaw = (col * Math.PI) / 4;
        camera.position
          .set(
            Math.sin(yaw) * Math.cos(pitch),
            Math.sin(pitch),
            Math.cos(yaw) * Math.cos(pitch),
          )
          .multiplyScalar(2)
          .add(center);
        camera.up.set(
          -Math.sin(yaw) * Math.sin(pitch),
          Math.cos(pitch),
          -Math.cos(yaw) * Math.sin(pitch),
        );
        camera.lookAt(center);
        target.viewport.set(col * pixels, row * pixels, pixels, pixels);
        renderer.setRenderTarget(target);
        target.texture.generateMipmaps = row === 3 && col === 7;
        renderer.render(prototype, camera);
      }
    }
    renderer.setRenderTarget(null);
    renderer.autoClear = true;
    renderer.setClearAlpha(alpha);
  }
  bake();
  const shader = new THREE.ShaderMaterial({
    uniforms: { atlas: { value: target.texture } },
    vertexShader: `
      varying vec2 coord;
      varying vec3 light;
      void main() {
        light = instanceColor;
        vec3 forward = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
        float yaw = atan(forward.x, forward.z);
        float col = mod(floor(yaw * 4. / 3.14159265 + .5), 8.);
        float row = floor(asin(clamp(forward.y, 0., 1.)) * 6. / 3.14159265 + .5);
        coord = (uv + vec2(col,row)) / vec2(8.,4.);
        float h = length(instanceMatrix[1].xyz);
        vec4 p = viewMatrix * (instanceMatrix[3] + vec4(0., .5*h, 0., 0.));
        // Anchor the projected stem to the root as the camera tilts.
        float ratio = row < 3. ? length(forward.xz) / cos(row * .5235988) : 1.;
        p.xy += position.xy * h * vec2(1., ratio);
        p.z += position.y * h * forward.y;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec2 coord;
      varying vec3 light;
      void main() {
        vec4 c = texture2D(atlas,coord);
        if (c.a < .35) discard;
        gl_FragColor = vec4(light * c.rgb / c.a,1.);
      }`,
  });
  return {
    cards: new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1.2, 1.2),
      shader,
      capacity,
    ),
    bake,
  };
}

export function standSites(geometry) {
  const { width } = geometry.parameters;
  const bound = (value) =>
    THREE.MathUtils.clamp(value, -width / 2 + 0.01, width / 2 - 0.01);
  return planting((x, z) => heightAt(geometry, bound(x), bound(z)), width);
}

export function forest(ground, renderer) {
  const { geometry } = ground;
  const { width, widthSegments: n } = geometry.parameters;
  const step = width / n;
  const sites = standSites(geometry);
  const mesh = new THREE.InstancedMesh(
    spruceGeometry(),
    spruceMaterial(),
    sites.length,
  );
  const { cards, bake } = silhouettes(
    renderer,
    mesh.geometry,
    mesh.material,
    sites.length,
  );
  mesh.frustumCulled = cards.frustumCulled = false;
  const trees = new THREE.Group();
  trees.add(mesh, cards);
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const { color, position, shade: shadow } = geometry.attributes;
  const tint = new THREE.Color();
  const white = new THREE.Color(1, 1, 1);
  for (const [i, site] of sites.entries()) {
    const col = Math.round((site.x + width / 2) / step);
    const row = Math.round((site.z + width / 2) / step);
    tint.fromBufferAttribute(color, row * (n + 1) + col).lerp(white, 0.66);
    cards.setColorAt(i, tint);
  }

  // The study's directional cast shadow, sampled only inside its footprint.
  function shade(site, h) {
    const col = (site.x + width / 2) / step,
      row = (site.z + width / 2) / step;
    const r = h / step;
    for (
      let j = Math.max(0, Math.ceil(row - 0.3 * r));
      j <= Math.min(n, row + 0.3 * r);
      j++
    ) {
      for (
        let i = Math.max(0, Math.ceil(col - 0.22 * r));
        i <= Math.min(n, col + 0.5 * r);
        i++
      ) {
        const k = j * (n + 1) + i;
        const dx = (position.getX(k) - site.x) / h,
          dz = (position.getZ(k) - site.z) / h;
        const t =
          THREE.MathUtils.clamp((position.getY(k) - site.y) / h, -0.08, 0.12) +
          2.2 * dx;
        if (t > 1.1) continue;
        const d = Math.abs(dz + 0.18 * dx);
        const { smoothstep } = THREE.MathUtils;
        const cast =
          (0.35 + 0.33 * color.getX(k)) *
          (1 - smoothstep(dx, 0.36, 0.5)) *
          (1 - smoothstep(d, 0.01, 0.2 - 0.11 * t)) *
          (1 - smoothstep(t, 0.7, 1.1)) *
          smoothstep(dx, -0.14, 0.06);
        const contact = 0.85 * (1 - smoothstep(Math.hypot(dx, dz), 0, 0.21));
        shadow.setX(k, Math.max(shadow.getX(k), cast, contact));
      }
    }
  }
  function resize(size) {
    shadow.array.fill(0);
    cards.count = 0;
    const h = 0.2 * size;
    scale.setScalar(h);
    for (const site of sites) {
      if (!size || site.maxSize < size) break;
      matrix
        .makeRotationY(site.yaw)
        .scale(scale)
        .setPosition(site.x, site.y - 0.055 * h, site.z);
      cards.setMatrixAt(cards.count++, matrix);
      shade(site, h);
    }
    cards.instanceMatrix.needsUpdate = true;
    shadow.needsUpdate = true;
    return cards.count;
  }

  const frustum = new THREE.Frustum();
  const sphere = new THREE.Sphere();
  function update(camera) {
    // Only submit full branch geometry when inspecting individual trees.
    const span = (2 * Math.min(camera.right, camera.top)) / camera.zoom;
    mesh.visible = scale.y > 0.18 * span;
    cards.visible = !mesh.visible;
    if (!mesh.visible) return;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    sphere.radius = 0.65 * scale.y;
    mesh.count = 0;
    for (let i = 0; i < cards.count; i++) {
      cards.getMatrixAt(i, matrix);
      sphere.center.setFromMatrixPosition(matrix).y += 0.5 * scale.y;
      if (frustum.intersectsSphere(sphere)) {
        cards.getColorAt(i, tint);
        mesh.setColorAt(mesh.count, tint);
        mesh.setMatrixAt(mesh.count++, matrix);
      }
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { trees, resize, update, bake };
}
