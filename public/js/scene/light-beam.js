// The soft visible cone of the spotlight, like light through theatre haze (PLAN.md, Light and sparkle).
// One open cone drawn with a tiny shader: brightest down its middle, fading at its edges,
// near the lamp and towards the floor. It never moves, so it costs nothing between frames.
// Only its outside is drawn, so a camera inside the beam sees through it instead of into fog.
import * as THREE from "three";

const STRENGTH = 0.13;

const vertexShader = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vPositionW;
  varying float vAlong;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPositionW = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vAlong = 1.0 - uv.y; // 0 at the lamp, 1 at the far end
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec3 vNormalW;
  varying vec3 vPositionW;
  varying float vAlong;
  void main() {
    vec3 toCamera = normalize(cameraPosition - vPositionW);
    float facing = abs(dot(normalize(vNormalW), toCamera));
    float soft = facing * facing;
    float fade = smoothstep(0.0, 0.4, vAlong) * (1.0 - smoothstep(0.6, 1.0, vAlong));
    gl_FragColor = vec4(uColor, uStrength * soft * fade);
    #include <colorspace_fragment>
  }
`;

export class LightBeam {
  // beam: from createBeam(). color: a CSS color from the tokens (palette.beam).
  constructor(beam, { color }) {
    // The cone runs past the target so the light fades out below the violin, not at it.
    const reach = 1.4;
    const geometry = new THREE.ConeGeometry(beam.radius * reach, beam.length * reach, 48, 1, true);
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: STRENGTH } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.object = new THREE.Mesh(geometry, material);
    this.object.name = "light-beam";
    this.object.renderOrder = 1;
    // ConeGeometry points its tip up (+y) and is centred: turn the tip to the lamp, centre it on the beam.
    this.object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), beam.axis.clone().negate());
    this.object.position.copy(beam.apex).addScaledVector(beam.axis, (beam.length * reach) / 2);  }

  dispose() {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
