import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { buildStandinViolin } from "../public/js/scene/violin-standin.js";
import { BURST, completesBuild, surfaceSampler, burstSpecks } from "../public/js/scene/assembly-burst.js";
import { PlaySparkle, POOL_SIZE, SHIMMER } from "../public/js/scene/play-sparkle.js";

const palette = { wood: "#7a3e1b", maple: "#a8662e", ebony: "#15100c", metal: "#b9b2a3", string: "#d8c9a3", hair: "#efe6d2", ivory: "#e9dfc8", highlight: "#c9a54c" };
const COLORS = { shimmer: "#eaceaa", rosin: "#f2ede2" };

function seeded(seed = 7) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

test("the burst comes only when a step change completes the violin", () => {
  assert.equal(completesBuild(4, 5, 5), true, "the last step goes in");
  assert.equal(completesBuild(0, 5, 5), true, "jumping straight to the end");
  assert.equal(completesBuild(5, 5, 5), false, "already complete");
  assert.equal(completesBuild(5, 4, 5), false, "taking a step back out");
  assert.equal(completesBuild(2, 3, 5), false, "not finished yet");
  assert.equal(completesBuild(0, 0, 0), false, "no steps loaded yet");
});

test("glints start on the violin's surface and fly outward, rippling from the middle to the ends", () => {
  const violin = buildStandinViolin(palette);
  violin.position.set(3, -2, 1); // the sampler works in world space
  const sample = surfaceSampler(violin);
  const box = new THREE.Box3().setFromObject(violin);
  const center = box.getCenter(new THREE.Vector3());
  const specks = burstSpecks(box, sample, { random: seeded() });
  assert.equal(specks.length, BURST.count);
  let outward = 0;
  for (const { point, velocity, delayMs } of specks) {
    assert.ok(box.containsPoint(point), "starts on the violin");
    assert.ok(delayMs >= 0 && delayMs <= BURST.rippleMs);
    if (velocity.dot(point.clone().sub(center)) > 0) outward += 1;
  }
  assert.ok(outward > specks.length * 0.8, `${outward} of ${specks.length} fly away from the middle`);
  const nearest = specks.reduce((a, b) => (a.point.distanceTo(center) < b.point.distanceTo(center) ? a : b));
  const farthest = specks.reduce((a, b) => (a.point.distanceTo(center) > b.point.distanceTo(center) ? a : b));
  assert.ok(nearest.delayMs < farthest.delayMs, "the middle sparkles first");
});

test("nothing to sample or an empty box gives no glints", () => {
  assert.equal(surfaceSampler(new THREE.Group()), null);
  assert.deepEqual(burstSpecks(new THREE.Box3(), () => new THREE.Vector3()), []);
  assert.deepEqual(burstSpecks(new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(1, 1, 1)), null), []);
});

test("the burst reuses the sparkle pool, waits for each glint's delay and stops asking for frames once faded", () => {
  const sparkle = new PlaySparkle({ colors: COLORS, random: seeded() });
  const start = sparkle.object.geometry.getAttribute("aStart");
  const t0 = performance.now();
  const specks = [
    { point: new THREE.Vector3(0, 0, 0), velocity: new THREE.Vector3(1, 0, 0), delayMs: 0 },
    { point: new THREE.Vector3(0, 10, 0), velocity: new THREE.Vector3(0, 1, 0), delayMs: 300 },
  ];
  sparkle.burst(specks, t0);
  assert.equal(sparkle.object.geometry.getAttribute("aStart"), start, "same pool");
  assert.equal(start.count, POOL_SIZE);
  const born = (i) => sparkle.start[i * 4 + 3];
  assert.ok(Math.abs(born(1) - born(0) - 0.3) < 1e-4, "the second glint starts 300 ms later");
  assert.equal(sparkle.motion[3], 0, "a shimmer glint");
  assert.equal(sparkle.motion[4 + 1], 1, "its own velocity");
  assert.equal(sparkle.step(t0 + 300 + SHIMMER.lifeMs - 1), true);
  assert.equal(sparkle.step(t0 + 300 + SHIMMER.lifeMs + 1), false);
  sparkle.burst([], t0 + 5000);
  assert.equal(sparkle.step(t0 + 5001), false, "an empty burst asks for nothing");
  sparkle.dispose();

  const still = new PlaySparkle({ colors: COLORS, enabled: false });
  still.burst(specks, t0);
  assert.equal(still.step(t0 + 16), false, "reduced motion: no burst");
});
