// Gold dust drifting down through the spotlight, mostly inside the beam (PLAN.md, Light and sparkle).
// One particle system with a fixed set of motes made once (PLAN.md, Performance): each frame only
// the time uniform changes, and the graphics card works out where every mote is. Nothing is
// created per frame. With reduced motion there is no dust at all.
import * as THREE from "three";
import { dustSeeds } from "./beam-shape.js";

// Where along the beam the dust falls: from just above the violin to just below it (0 = lamp, 1 = target).
const FALL_FROM = 0.35;
const FALL_TO = 1.15;
const MOTE_SIZE = 0.38; // in scene units (the violin is about 60 tall)
const MAX_MOTE_PX = 9; // so a mote right in front of the camera stays a speck

const vertexShader = /* glsl */ `
  attribute vec4 aSeed; // start, distance from the middle, angle, pace (see dustSeeds)
  uniform float uTime;
  uniform vec3 uApex;
  uniform vec3 uAxis;
  uniform vec3 uAcross;
  uniform vec3 uAcross2;
  uniform float uLength;
  uniform float uRadius;
  uniform vec2 uFall;
  uniform float uSize;
  uniform float uScale;
  uniform float uMaxSize;
  varying float vGlow;
  void main() {
    float pace = aSeed.w;
    float progress = fract(aSeed.x + uTime * (0.006 + 0.008 * pace));
    float t = mix(uFall.x, uFall.y, progress);
    float angle = aSeed.z + uTime * (0.04 + 0.06 * (pace - 0.5));
    float reach = aSeed.y * uRadius * t;
    vec3 sway = uAcross * sin(uTime * 0.37 + pace * 21.0) * 0.7 + uAcross2 * cos(uTime * 0.29 + pace * 13.0) * 0.7;
    vec3 world = uApex + uAxis * (t * uLength) + (uAcross * cos(angle) + uAcross2 * sin(angle)) * reach + sway;

    float appear = smoothstep(0.0, 0.12, progress) * (1.0 - smoothstep(0.85, 1.0, progress));
    float inside = 1.0 - smoothstep(0.8, 1.3, aSeed.y) * 0.75;
    float twinkle = 0.55 + 0.45 * sin(uTime * (1.2 + 2.2 * pace) + pace * 40.0);
    vGlow = appear * inside * twinkle;

    vec4 view = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(uSize * uScale / -view.z, 1.0, uMaxSize);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  varying float vGlow;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float soft = 1.0 - smoothstep(0.0, 1.0, d);
    float core = 1.0 - smoothstep(0.0, 0.35, d);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.35), soft * soft * vGlow);
    #include <colorspace_fragment>
  }
`;

export class GoldDust {
  // beam: from createBeam(). color: a CSS color from the tokens (palette.dust).
  // enabled: false with reduced motion (no dust is made at all).
  constructor(beam, { color, count, enabled = true }) {
    this.enabled = enabled && count > 0;
    this.start = 0;
    this.object = null;
    if (!this.enabled) return;

    const geometry = new THREE.BufferGeometry();
    // Positions are worked out on the graphics card; this attribute only gives the mote count
    // and lets three.js skip the bounding sphere (the dust is never culled or picked).
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(dustSeeds(count), 4));
    geometry.boundingSphere = new THREE.Sphere(beam.apex.clone().lerp(beam.target, 0.75), beam.length);

    this.uniforms = {
      uTime: { value: 0 },
      uApex: { value: beam.apex.clone() },
      uAxis: { value: beam.axis.clone() },
      uAcross: { value: beam.across.clone() },
      uAcross2: { value: beam.across2.clone() },
      uLength: { value: beam.length },
      uRadius: { value: beam.radius },
      uFall: { value: new THREE.Vector2(FALL_FROM, FALL_TO) },
      uSize: { value: MOTE_SIZE },
      uScale: { value: 1 },
      uMaxSize: { value: MAX_MOTE_PX },
      uColor: { value: new THREE.Color(color) },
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
    this.object.name = "gold-dust";
    this.object.renderOrder = 2;
  }

  // Keeps a mote the same size in scene units whatever the screen: call when the canvas changes size.
  // heightPx is the drawing buffer height (CSS height x pixel ratio); fov is the camera's, in degrees.
  resize(heightPx, fov, pixelRatio = 1) {
    if (!this.enabled) return;
    this.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    this.uniforms.uMaxSize.value = MAX_MOTE_PX * pixelRatio;
  }

  // Moves the dust to this moment. Returns true while the dust needs more frames.
  step(now) {
    if (!this.enabled) return false;
    if (!this.start) this.start = now;
    this.uniforms.uTime.value = (now - this.start) / 1000;
    return true;
  }

  dispose() {
    if (!this.enabled) return;
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
