// The skier's own shadow on the snow.
//
// The whole figure (body, skis, poles, whatever a crash has thrown) is drawn once
// a frame as a flat silhouette, seen from the sun, into a small texture. A patch
// of the ground under where that light lands is then drawn with it, each point of
// the patch looking up its own place in the silhouette, so the shadow is the true
// projection of the pose onto the real shape of the snow: it leaves the skis at a
// takeoff, runs off across the slope as the skier climbs, softens with height and
// comes back to meet the skis on landing. That gap is how height is read.
import * as THREE from 'three';

const LAYER = 2; // what the sun's camera sees: the skier and nothing else
const SIZE = 256;
const CELLS = 16;

/**
 * metre: mountain units per metre. sun: unit vector toward the sun. surfaceY(x, z): the snow, in mountain units.
 * figure: the Object3D holding everything that casts.
 */
export function createSkierShadow({ renderer, scene, figure, metre: M, sun, surfaceY }) {
  const L = new THREE.Vector3(...sun).normalize();
  const HALF = 2.0 * M; // the silhouette covers 4 m: skis, poles and a spread-out fall
  const CELL = 0.42 * M;
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4, depthBuffer: false });
  target.texture.generateMipmaps = false;
  const eye = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.01 * M, 40 * M);
  eye.layers.set(LAYER);
  const flat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const cast = new THREE.Matrix4();

  const n = CELLS + 1;
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(n * n * 3), 3);
  position.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  const index = [];
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const a = j * n + i;
    index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { map: { value: target.texture }, sunView: { value: cast }, blur: { value: 0.004 }, strength: { value: 0.5 } },
    vertexShader: `uniform mat4 sunView;varying vec2 at;
      void main(){vec4 s=sunView*vec4(position,1.);at=s.xy*.5+.5;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform sampler2D map;uniform float blur,strength;varying vec2 at;
      float tap(vec2 d){return texture2D(map,at+d*blur).a;}
      void main(){
        if(at.x<0.||at.x>1.||at.y<0.||at.y>1.)discard;
        // A disc of taps: the edge softens evenly however far the shadow has fallen.
        float a=.2*tap(vec2(0.));
        a+=.075*(tap(vec2(1.,0.))+tap(vec2(-1.,0.))+tap(vec2(0.,1.))+tap(vec2(0.,-1.)));
        a+=.065*(tap(vec2(.7,.7))+tap(vec2(-.7,.7))+tap(vec2(.7,-.7))+tap(vec2(-.7,-.7)));
        a+=.03*(tap(vec2(2.,0.))+tap(vec2(-2.,0.))+tap(vec2(0.,2.))+tap(vec2(0.,-2.)));
        a+=.03*(tap(vec2(1.4,1.4))+tap(vec2(-1.4,1.4))+tap(vec2(1.4,-1.4))+tap(vec2(-1.4,-1.4)));
        vec2 e=min(at,1.-at);
        a*=smoothstep(0.,.04,min(e.x,e.y));
        if(a<.004)discard;
        // The blue of every other shadow on this snow.
        gl_FragColor=vec4(.16,.27,.5,a*strength);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = 'skier shadow';

  // The snow under the patch, kept on a fixed lattice so that nearly all of it is already known next frame.
  const known = new Map();
  const groundY = (ix, iz) => {
    const key = ix * 131072 + iz;
    let y = known.get(key);
    if (y === undefined) {
      if (known.size > 6000) known.clear();
      known.set(key, (y = surfaceY(ix * CELL, iz * CELL)));
    }
    return y;
  };

  const clear = new THREE.Color();
  /** centre: the middle of the figure, in mountain units. above: metres of air under the skis. */
  function update(centre, above) {
    // Where the middle of the shadow lands: down the light from the skier to the snow.
    let t = 0;
    for (let k = 0; k < 5; k++) t = Math.max(0, (centre.y - surfaceY(centre.x - L.x * t, centre.z - L.z * t)) / L.y);
    const gx = centre.x - L.x * t, gz = centre.z - L.z * t;
    const ix0 = Math.round(gx / CELL) - CELLS / 2, iz0 = Math.round(gz / CELL) - CELLS / 2;
    const p = position.array;
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k += 3) {
      p[k] = (ix0 + i) * CELL;
      p[k + 1] = groundY(ix0 + i, iz0 + j) + 0.02 * M;
      p[k + 2] = (iz0 + j) * CELL;
    }
    position.needsUpdate = true;

    eye.position.set(centre.x + L.x * 20 * M, centre.y + L.y * 20 * M, centre.z + L.z * 20 * M);
    eye.lookAt(centre.x, centre.y, centre.z);
    eye.updateMatrixWorld();
    cast.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    // Sharp where the skis touch, softer and a little fainter the further it has fallen.
    const fall = Math.min(1, above / 12);
    material.uniforms.blur.value = (0.02 + 0.2 * fall) * M / (2 * HALF);
    material.uniforms.strength.value = 0.62 - 0.14 * fall;

    figure.traverse((o) => o.layers.enable(LAYER));
    const was = { target: renderer.getRenderTarget(), over: scene.overrideMaterial, back: scene.background, alpha: renderer.getClearAlpha(), auto: renderer.autoClear };
    renderer.getClearColor(clear);
    scene.overrideMaterial = flat;
    scene.background = null;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    renderer.render(scene, eye);
    renderer.setRenderTarget(was.target);
    renderer.setClearColor(clear, was.alpha);
    renderer.autoClear = was.auto;
    scene.overrideMaterial = was.over;
    scene.background = was.back;
  }

  function dispose() {
    target.dispose();
    geometry.dispose();
    material.dispose();
    flat.dispose();
  }

  return { mesh, update, dispose };
}
