// Sparkle burst when assembly completes (PLAN.md, Light and sparkle): the moment the last part of
// the last build step lands, gold glints spring from the violin's surface and fly outward, in a
// ripple from its middle to its ends. Only the numbers live here (tested without a graphics card);
// the glints are drawn by the Play sparkle's fixed pool (play-sparkle.js), so nothing new is made.
import * as THREE from "three";

export const BURST = Object.freeze({ count: 140, rippleMs: 320 }); // the pool holds 160; Play is not running in Assemble
const OUTWARD = 16; // scene units (cm) per second at the violin's edge, less towards its middle
const JITTER = 2.5; // a little random push in every direction, so the glints never move in lockstep
const RISE = 2; // and a little upward, like sparks

// True when this step change completes the violin: every step in place, and it was not before.
export function completesBuild(previous, built, total) {
  return total > 0 && built === total && previous < total;
}

// A function that gives a random point on the surface of `root`'s meshes (world space), each vertex
// as likely as any other, so big parts get more glints than small ones. Made once per burst.
export function surfaceSampler(root) {
  root.updateWorldMatrix(true, true);
  const meshes = [];
  let total = 0;
  root.traverse((object) => {
    const count = object.isMesh && object.visible ? object.geometry.getAttribute("position")?.count ?? 0 : 0;
    if (!count) return;
    total += count;
    meshes.push({ object, count, end: total });
  });
  if (!total) return null;
  return (random) => {
    const pick = Math.min(total - 1, Math.floor(random() * total));
    const mesh = meshes.find((item) => pick < item.end);
    const index = pick - (mesh.end - mesh.count);
    return new THREE.Vector3().fromBufferAttribute(mesh.object.geometry.getAttribute("position"), index).applyMatrix4(mesh.object.matrixWorld);
  };
}

// The glints of one burst: [{ point, velocity, delayMs }]. box: the whole violin; sample: surfaceSampler's result.
// Each glint flies away from the middle of the box, faster the further out it starts, and starts
// later the further out it is, so the sparkle ripples from the middle of the violin to its ends.
export function burstSpecks(box, sample, { count = BURST.count, random = Math.random } = {}) {
  if (!sample || !box || box.isEmpty()) return [];
  const center = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5).max(new THREE.Vector3(1e-6, 1e-6, 1e-6));
  const jitter = () => (random() * 2 - 1) * JITTER;
  const specks = [];
  for (let i = 0; i < count; i += 1) {
    const point = sample(random);
    const out = point.clone().sub(center).divide(half); // -1 to 1 across the box on each axis
    const reach = Math.min(1, out.length());
    const velocity = out.multiplyScalar(OUTWARD).add(new THREE.Vector3(jitter(), jitter() + RISE, jitter()));
    specks.push({ point, velocity, delayMs: reach * BURST.rippleMs });
  }
  return specks;
}
