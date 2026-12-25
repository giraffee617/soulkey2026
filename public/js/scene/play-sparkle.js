// Play mode sparkle (PLAN.md, Interaction rules and Light and sparkle): a tiny shimmer along a
// string when it is plucked, and rosin dust falling from where the bow touches a bowed string.
// The same pool also draws Assemble's sparkle burst when the violin is complete (assembly-burst.js).
// One particle system with a fixed pool of specks made once (PLAN.md, Performance): a pluck, or a
// moment of bowing, rewrites a few slots of the pool, and the graphics card moves every speck by
// its age. Nothing is created per frame. With reduced motion there is no sparkle at all.
import * as THREE from "three";

export const POOL_SIZE = 160;
export const SHIMMER = Object.freeze({ count: 24, lifeMs: 800 });
export const ROSIN = Object.freeze({ perSecond: 50, lifeMs: 1200 });
// The violin's top faces +z, so rosin settles towards -z: onto the wood under the string.
const SETTLE = 3.5; // scene units (cm) per second squared
const SHIMMER_PX = 11;
const ROSIN_PX = 3.5;
const LONGEST_STEP_MS = 50; // a frame after a long pause never pours out a heap of dust at once
const KIND = { shimmer: 0, rosin: 1 };
const scratch = new THREE.Vector3();

const vertexShader = /* glsl */ `
  attribute vec4 aStart; // where the speck starts (xyz) and when, in seconds (w)
  attribute vec4 aMotion; // how fast it moves (xyz) and its kind (w: 0 shimmer, 1 rosin)
  uniform float uTime;
  uniform vec2 uLife; // shimmer, rosin, in seconds
  uniform vec2 uSize; // shimmer, rosin, in pixels (already times the pixel ratio)
  uniform float uSettle;
  varying float vGlow;
  varying float vKind;
  void main() {
    float kind = aMotion.w;
    float age = max(uTime - aStart.w, 0.0);
    float t = age / mix(uLife.x, uLife.y, kind);
    vKind = kind;
    if (t >= 1.0) {
      vGlow = 0.0;
      gl_PointSize = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // outside the screen: nothing is drawn
      return;
    }
    vec3 world = aStart.xyz + aMotion.xyz * age;
    world.z -= 0.5 * uSettle * kind * age * age;
    float twinkle = mix(0.6 + 0.4 * sin(age * 38.0 + aStart.x * 17.0), 1.0, kind);
    vGlow = (1.0 - t) * mix(1.0, 1.0 - t, kind) * twinkle * smoothstep(0.0, 0.05, t);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    gl_PointSize = mix(uSize.x * (1.0 - 0.6 * t), uSize.y, kind);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uShimmer;
  uniform vec3 uRosin;
  varying float vGlow;
  varying float vKind;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float d = length(c);
    float soft = 1.0 - smoothstep(0.0, 1.0, d);
    float core = 1.0 - smoothstep(0.0, 0.3, d);
    // A shimmer speck is a little four-pointed glint; a rosin speck is a soft round grain.
    float rays = exp(-abs(c.x) * 9.0) * (1.0 - abs(c.y)) + exp(-abs(c.y) * 9.0) * (1.0 - abs(c.x));
    float shape = mix(min(1.0, soft * soft + rays * 0.8), soft, vKind);
    vec3 color = mix(uShimmer, uRosin, vKind);
    gl_FragColor = vec4(mix(color, vec3(1.0), core * 0.6 * (1.0 - vKind)), shape * vGlow);
    #include <colorspace_fragment>
  }
`;

export class PlaySparkle {
  // colors: { shimmer, rosin } CSS colors from the tokens (palette.js). pixelRatio: the renderer's.
  // enabled: false with reduced motion (nothing is made). random: for tests.
  constructor({ colors, pixelRatio = 1, enabled = true, random = Math.random }) {
    this.enabled = enabled;
    this.random = random;
    this.object = null;
    this.bows = new Map(); // string id: { level, point, carry }
    this.next = 0; // the pool slot the next speck goes into (the oldest one)
    this.until = 0; // when the last speck fades, in ms
    this.lastStep = 0;
    if (!enabled) return;

    this.epoch = performance.now();
    this.start = new Float32Array(POOL_SIZE * 4).fill(-1e4); // all specks long gone
    this.motion = new Float32Array(POOL_SIZE * 4);
    const geometry = new THREE.BufferGeometry();
    // Positions are worked out on the graphics card; this attribute only gives the speck count.
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(POOL_SIZE * 3), 3));
    geometry.setAttribute("aStart", new THREE.BufferAttribute(this.start, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("aMotion", new THREE.BufferAttribute(this.motion, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); // never culled, never picked

    this.uniforms = {
      uTime: { value: 0 },
      uLife: { value: new THREE.Vector2(SHIMMER.lifeMs / 1000, ROSIN.lifeMs / 1000) },
      uSize: { value: new THREE.Vector2(SHIMMER_PX * pixelRatio, ROSIN_PX * pixelRatio) },
      uSettle: { value: SETTLE },
      uShimmer: { value: new THREE.Color(colors.shimmer) },
      uRosin: { value: new THREE.Color(colors.rosin) },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.object = new THREE.Points(geometry, material);
    this.object.name = "play-sparkle";
    this.object.renderOrder = 3;
  }

  // A pluck: specks along the string's playing length that flicker and drift off it.
  // line: { bridge, nut } in world space (play-view.js).
  pluck(line, now) {
    if (!this.enabled || !line) return;
    for (let i = 0; i < SHIMMER.count; i += 1) {
      scratch.lerpVectors(line.bridge, line.nut, 0.05 + this.random() * 0.75);
      this.emit(scratch, now, KIND.shimmer, this.spread(1.6), this.spread(0.8), 0.4 + this.random() * 1.2);
    }
    this.until = Math.max(this.until, now + SHIMMER.lifeMs);
  }

  // A burst of glints, each { point, velocity, delayMs } (assembly-burst.js), with the shimmer's look.
  // A glint waits invisible until its delay has passed.
  burst(specks, now) {
    if (!this.enabled) return;
    let last = 0;
    for (const { point, velocity, delayMs } of specks) {
      this.emit(point, now + delayMs, KIND.shimmer, velocity.x, velocity.y, velocity.z);
      last = Math.max(last, delayMs);
    }
    if (specks.length) this.until = Math.max(this.until, now + last + SHIMMER.lifeMs);
  }

  // level 0 to 1 keeps a string bowed (more dust when faster); 0 lets it go.
  // line and along (0 at the bridge, 1 at the nut) say where the bow touches the string.
  bow(id, level, line, along) {
    if (!this.enabled) return;
    if (!(level > 0) || !line) {
      this.bows.delete(id);
      return;
    }
    let bow = this.bows.get(id);
    if (!bow) {
      bow = { level, point: new THREE.Vector3(), carry: 0 };
      this.bows.set(id, bow);
    }
    bow.level = level;
    bow.point.lerpVectors(line.bridge, line.nut, Math.min(1, Math.max(0, along)));
  }

  // Lets fresh dust fall under every bowed string and moves the clock.
  // Returns true while a speck is still in the air or a string is bowed.
  step(now) {
    if (!this.enabled) return false;
    const elapsed = this.lastStep ? Math.min(LONGEST_STEP_MS, Math.max(0, now - this.lastStep)) : 0;
    this.lastStep = now;
    this.bows.forEach((bow) => {
      bow.carry += (ROSIN.perSecond * bow.level * elapsed) / 1000;
      for (; bow.carry >= 1; bow.carry -= 1) {
        this.emit(bow.point, now, KIND.rosin, this.spread(0.7), this.spread(0.5), this.spread(0.3));
        this.until = Math.max(this.until, now + ROSIN.lifeMs);
      }
    });
    this.uniforms.uTime.value = (now - this.epoch) / 1000;
    return this.bows.size > 0 || now < this.until;
  }

  // Writes one speck into the oldest slot of the pool.
  // vx, vy, vz: how fast it moves, in scene units (cm) per second.
  emit(point, now, kind, vx, vy, vz) {
    const i = this.next * 4;
    this.start[i] = point.x;
    this.start[i + 1] = point.y;
    this.start[i + 2] = point.z;
    this.start[i + 3] = (now - this.epoch) / 1000;
    this.motion[i] = vx;
    this.motion[i + 1] = vy;
    this.motion[i + 2] = vz;
    this.motion[i + 3] = kind;
    this.next = (this.next + 1) % POOL_SIZE;
    const { attributes } = this.object.geometry;
    attributes.aStart.needsUpdate = true;
    attributes.aMotion.needsUpdate = true;
  }

  spread(size) {
    return (this.random() * 2 - 1) * size;
  }

  // Leaving Play: every bow lets go; specks in the air just fade.
  stopBows() {
    this.bows.clear();
  }

  dispose() {
    if (!this.enabled) return;
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
