// Snow in the air: spray off an edge, the cloud a skier drags through deep
// powder, the burst of a landing, chips off rock.
//
// Snow in the air is not one thing, so a puff has a character as well as a
// size, life, growth, weight and drag:
//   a billow  (soft 0)    a painted dab with an uneven edge, sunlit top and blue
//                         underside: the opaque wall a turn throws up in powder
//   a mist    (soft 0..1) the same mark with its edge dissolved: the thin veil
//                         that hangs behind deep snow or streams off a hard carve
//   a grain   (soft < 0)  a hard bright crystal that catches the sun: what an
//                         edge cuts out of groomed snow and ice
//
// Positions and speeds are in mountain units; sizes are given in metres.
import * as THREE from 'three';


export function createSpray({ metre, max: MAX = 5200, order = 3 }) {
  const pos = new Float32Array(MAX * 3);
  const vel = new Float32Array(MAX * 3);
  const info = new Float32Array(MAX * 4); // size (units), life left 0..1, seed, opacity
  const tint = new Float32Array(MAX * 2); // x: 1 snow, below 1 a rock grey. y: soft (0 dab .. 1 mist), below 0 a glinting grain
  const life = new Float32Array(MAX), span = new Float32Array(MAX);
  const size0 = new Float32Array(MAX), grow = new Float32Array(MAX);
  const weight = new Float32Array(MAX), drag = new Float32Array(MAX);
  for (let i = 0; i < MAX; i++) pos[i * 3 + 1] = -9999;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('info', new THREE.BufferAttribute(info, 4));
  geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 2));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { scale: { value: 600 } },
    vertexShader: `attribute vec4 info; attribute vec2 tint; uniform float scale;
    varying vec3 look; varying float grey; varying float soft;
    void main(){
      vec4 mv=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*mv;
      gl_PointSize=info.y>0.?max(1.5,info.x*scale/-mv.z):0.;
      look=info.yzw; grey=tint.x; soft=tint.y;
    }`,
    fragmentShader: `varying vec3 look; varying float grey; varying float soft;
    void main(){
      vec2 c=gl_PointCoord-.5;
      float a=atan(c.y,c.x),seed=look.y*40.;
      float mist=clamp(soft,0.,1.),grain=clamp(-soft,0.,1.);
      // An uneven, brushed edge: each dab has its own outline. Mist has lobes and no edge at all.
      float r=length(c)*2.*(1.+(.13+.1*mist)*sin(a*3.+seed)+.07*sin(a*7.-seed*1.7));
      float body=mix(1.-smoothstep(.62,.9,r),exp(-r*r*3.2)*(1.-smoothstep(.8,1.,r)),mist);
      if(body<.02)discard;
      // Lit from the upper right, as the mountain is; two flat tones and a thin rim.
      // Mist is thin enough for the light to come through, so it is nearly all the bright tone.
      float lit=smoothstep(-.08-.3*mist,.16+.3*mist,-c.y*.8+c.x*.45+.1*sin(a*2.+seed)+.16*mist);
      vec3 snow=mix(mix(vec3(.62,.75,.92),vec3(.79,.87,.97),mist),vec3(1.,.992,.965),lit);
      snow=mix(snow,vec3(.80,.87,.96),smoothstep(.45,.62,r)*.5*(1.-mist));
      // A crystal: white, and now and then it turns its face to the sun.
      float glint=pow(.5+.5*sin(look.x*(30.+seed)+seed*9.),6.);
      // Half of them are seen against the light and half in their own shade, or white on white they vanish.
      snow=mix(snow,mix(vec3(.66,.76,.93),vec3(.97,.98,1.),step(.45,fract(seed*.37)))+.35*glint,grain);
      vec3 rock=mix(vec3(.2,.24,.31),vec3(.6,.57,.53),lit)*(.6+grey);
      float fleck=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
      // Fades in at once, thins out over the last half of its life.
      float fade=smoothstep(0.,.5,look.x)*(1.-smoothstep(.93,1.,look.x));
      // grey 2: not snow at all but the shade a cloud of it lays on the snow below.
      vec3 col=grey>1.5?vec3(.36,.47,.72):mix(rock,snow,step(.99,grey));
      gl_FragColor=vec4(col+.03*fleck,body*fade*look.z*(1.+.25*fleck));
    }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = order;
  points.onBeforeRender = (renderer, _scene, camera) => {
    material.uniforms.scale.value = renderer.getDrawingBufferSize(new THREE.Vector2()).y * 0.5 * camera.projectionMatrix.elements[5];
  };

  let cursor = 0, live = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);

  /**
   * Throw `count` puffs from (x, y, z) with velocity (vx, vy, vz), units and units/s.
   * spread: random speed added (m/s). up: extra upward speed range (m/s). jitter: start scatter (m).
   * size: [min, max] metres across. life: [min, max] s. grow: how much a puff swells over its life.
   * alpha: opacity. weight: share of gravity it feels. drag: speed shed per second. grey: < 1 for rock.
   */
  function emit(x, y, z, vx, vy, vz, count, {
    spread = 3.4, up = [1, 3.4], jitter = 0.5, size = [0.3, 0.6], life: lf = [0.34, 0.76], grow: gr = 1.2, alpha = 0.8, weight: wt = 1, drag: dg = 1.6, grey = 1, soft = 0, vary = [1, 1],
  } = {}) {
    for (let k = 0; k < count; k++) {
      const i = cursor;
      cursor = (cursor + 1) % MAX;
      pos[i * 3] = x + (Math.random() - 0.5) * jitter * metre;
      pos[i * 3 + 1] = y + Math.random() * 0.6 * jitter * metre;
      pos[i * 3 + 2] = z + (Math.random() - 0.5) * jitter * metre;
      // One throw leaves at a range of speeds, which is what draws it out into a sheet or a fan.
      const f = rnd(vary[0], vary[1]);
      vel[i * 3] = vx * f + (Math.random() - 0.5) * spread * metre;
      vel[i * 3 + 1] = vy * f + rnd(up[0], up[1]) * metre;
      vel[i * 3 + 2] = vz * f + (Math.random() - 0.5) * spread * metre;
      life[i] = span[i] = rnd(lf[0], lf[1]);
      size0[i] = rnd(size[0], size[1]) * metre;
      grow[i] = gr;
      weight[i] = wt;
      drag[i] = dg;
      info[i * 4] = size0[i];
      info[i * 4 + 1] = 1;
      info[i * 4 + 2] = Math.random();
      info[i * 4 + 3] = alpha * rnd(0.75, 1);
      tint[i * 2] = grey >= 1 ? grey : grey * rnd(0.7, 1.3);
      tint[i * 2 + 1] = soft;
    }
    live = Math.max(live, 1);
    geometry.attributes.tint.needsUpdate = true;
  }

  function step(dt) {
    if (!live) return;
    live = 0;
    const g = 7 * metre * dt;
    for (let i = 0; i < MAX; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        pos[i * 3 + 1] = -9999;
        info[i * 4 + 1] = 0;
        continue;
      }
      live++;
      const k = Math.max(0, 1 - drag[i] * dt);
      vel[i * 3] *= k;
      vel[i * 3 + 1] = vel[i * 3 + 1] * (1 - 0.5 * drag[i] * dt) - g * weight[i];
      vel[i * 3 + 2] *= k;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const t = life[i] / span[i];
      info[i * 4] = size0[i] * (1 + grow[i] * (1 - t));
      info[i * 4 + 1] = t;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.info.needsUpdate = true;
  }

  function clear() {
    life.fill(0);
    for (let i = 0; i < MAX; i++) { pos[i * 3 + 1] = -9999; info[i * 4 + 1] = 0; }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.info.needsUpdate = true;
    live = 0;
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
  }

  return { points, emit, step, clear, dispose, count: () => live };
}
