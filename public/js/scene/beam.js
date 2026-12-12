// The shape of the spotlight's beam: a cone from the lamp (apex) down to the violin (target).
// Shared by the light itself, the soft visible cone (light-beam.js) and the gold dust (gold-dust.js),
// so all three always line up. Plain math, no drawing.
import * as THREE from "three";

// apex and target are [x, y, z]; radius is how wide the beam is where it reaches the target.
export function createBeam({ apex, target, radius }) {
  const from = new THREE.Vector3(...apex);
  const to = new THREE.Vector3(...target);
  const length = from.distanceTo(to);
  if (!(length > 0) || !(radius > 0)) throw new RangeError("A beam needs a length and a radius above 0");
  const axis = to.clone().sub(from).normalize();
  // Two directions across the beam, at right angles to the axis and to each other.
  const helper = Math.abs(axis.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const across = new THREE.Vector3().crossVectors(axis, helper).normalize();
  const across2 = new THREE.Vector3().crossVectors(axis, across).normalize();
  return Object.freeze({ apex: from, target: to, axis, across, across2, length, radius });
}

// Starting values for each dust mote, made once: 4 numbers per mote.
// [where along its fall it starts, how far from the middle, angle around the beam, its own pace]
// Most motes stay inside the beam (r up to 0.9); about one in seven drifts just outside it (up to 1.35).
export function dustSeeds(count, random = Math.random) {
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const outside = random() < 0.15;
    seeds[i * 4] = random();
    seeds[i * 4 + 1] = outside ? 0.9 + random() * 0.45 : Math.sqrt(random()) * 0.9;
    seeds[i * 4 + 2] = random() * Math.PI * 2;
    seeds[i * 4 + 3] = random();
  }
  return seeds;
}
