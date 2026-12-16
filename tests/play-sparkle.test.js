import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { PlaySparkle, POOL_SIZE, SHIMMER, ROSIN } from "../public/js/scene/play-sparkle.js";
import { alongSegment, distanceToSegment } from "../public/js/scene/string-hits.js";

const COLORS = { shimmer: "#eaceaa", rosin: "#f2ede2" };
// A string 32 units long, from the bridge (low) up to the nut, 2 units in front of the top.
const LINE = { id: "string-a", bridge: new THREE.Vector3(1, -10, 2), nut: new THREE.Vector3(1, 22, 2) };

// A small repeatable random number generator, so the tests always see the same specks.
function seeded(seed = 11) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// The specks written so far: { x, y, z, born (s), kind (0 shimmer, 1 rosin) }.
function specks(sparkle) {
  const list = [];
  for (let i = 0; i < POOL_SIZE; i += 1) {
    const born = sparkle.start[i * 4 + 3];
    if (born > -1e3) list.push({ x: sparkle.start[i * 4], y: sparkle.start[i * 4 + 1], z: sparkle.start[i * 4 + 2], born, kind: sparkle.motion[i * 4 + 3] });
  }
  return list;
}

const make = (options = {}) => new PlaySparkle({ colors: COLORS, pixelRatio: 2, random: seeded(), ...options });

test("a pluck sends a shimmer along the string's playing length, and it fades", () => {
  const sparkle = make();
  const t0 = performance.now();
  assert.equal(sparkle.step(t0), false, "nothing to draw before a pluck");
  sparkle.pluck(LINE, t0);
  const shimmer = specks(sparkle);
  assert.equal(shimmer.length, SHIMMER.count);
  for (const speck of shimmer) {
    assert.equal(speck.kind, 0);
    assert.ok(speck.y > LINE.bridge.y && speck.y < LINE.nut.y, "between the bridge and the nut");
    assert.ok(Math.abs(speck.x - 1) < 1e-6 && Math.abs(speck.z - 2) < 1e-6, "starting on the string");
  }
  assert.equal(sparkle.step(t0 + 16), true);
  assert.equal(sparkle.step(t0 + SHIMMER.lifeMs - 1), true);
  assert.equal(sparkle.step(t0 + SHIMMER.lifeMs + 1), false, "no more frames once it has faded");
  const single = make({ pixelRatio: 1 });
  assert.ok(sparkle.uniforms.uSize.value.equals(single.uniforms.uSize.value.clone().multiplyScalar(2)), "sizes follow the pixel ratio");
  sparkle.dispose();
  single.dispose();
});

test("bowing lets rosin dust fall from where the bow touches the string, more when faster", () => {
  const sparkle = make();
  const t0 = performance.now();
  sparkle.bow("string-a", 1, LINE, 0.25);
  sparkle.step(t0);
  for (let frame = 1; frame <= 60; frame += 1) sparkle.step(t0 + frame * (1000 / 60));
  const fast = specks(sparkle);
  assert.ok(Math.abs(fast.length - ROSIN.perSecond) <= 1, `${fast.length} specks in one second`);
  const touch = LINE.bridge.clone().lerp(LINE.nut, 0.25);
  for (const speck of fast) {
    assert.equal(speck.kind, 1);
    assert.ok(new THREE.Vector3(speck.x, speck.y, speck.z).distanceTo(touch) < 1e-5);
  }

  const slow = make();
  slow.bow("string-a", 0.25, LINE, 0.25);
  slow.step(t0);
  for (let frame = 1; frame <= 60; frame += 1) slow.step(t0 + frame * (1000 / 60));
  assert.ok(Math.abs(specks(slow).length - ROSIN.perSecond / 4) <= 1);

  // The bow moves along the string: new dust falls from the new place.
  sparkle.bow("string-a", 1, LINE, 0.5);
  sparkle.step(t0 + 1100);
  const last = specks(sparkle).at(-1) ?? null;
  assert.ok(last && Math.abs(last.y - (LINE.bridge.y + LINE.nut.y) / 2) < 1e-5);

  // Letting go: no new dust, and frames stop once the last speck has settled.
  sparkle.bow("string-a", 0, LINE, 0.5);
  const count = specks(sparkle).length;
  assert.equal(sparkle.step(t0 + 1200), true);
  assert.equal(specks(sparkle).length, count);
  assert.equal(sparkle.step(t0 + 1100 + ROSIN.lifeMs + 1), false);
  sparkle.dispose();
  slow.dispose();
});

test("the specks live in one fixed pool: nothing new is made, the oldest slot is reused", () => {
  const sparkle = make();
  const { geometry } = sparkle.object;
  const start = geometry.getAttribute("aStart");
  const t0 = performance.now();
  for (let i = 0; i < 20; i += 1) sparkle.pluck(LINE, t0 + i);
  assert.equal(geometry.getAttribute("aStart"), start, "same attribute after many plucks");
  assert.equal(start.count, POOL_SIZE);
  assert.equal(specks(sparkle).length, POOL_SIZE);
  assert.equal(sparkle.next, (20 * SHIMMER.count) % POOL_SIZE);
  sparkle.dispose();
});

test("a long pause never pours out a heap of dust in one frame, and leaving Play stops every bow", () => {
  const sparkle = make();
  const t0 = performance.now();
  sparkle.bow("string-g", 1, LINE, 0.1);
  sparkle.step(t0);
  sparkle.step(t0 + 5000);
  assert.ok(specks(sparkle).length <= 2);
  sparkle.stopBows();
  assert.equal(sparkle.bows.size, 0);
  sparkle.dispose();
});

test("with reduced motion there is no sparkle and nothing asks for frames", () => {
  const sparkle = make({ enabled: false });
  const t0 = performance.now();
  assert.equal(sparkle.object, null);
  sparkle.pluck(LINE, t0);
  sparkle.bow("string-a", 1, LINE, 0.2);
  assert.equal(sparkle.step(t0 + 16), false);
  sparkle.dispose();
});

test("alongSegment says how far along a string the pointer is, 0 at the bridge and 1 at the nut", () => {
  const bridge = { x: 100, y: 400 };
  const nut = { x: 100, y: 0 };
  assert.equal(alongSegment({ x: 120, y: 300 }, bridge, nut), 0.25);
  assert.equal(alongSegment({ x: 90, y: 500 }, bridge, nut), 0);
  assert.equal(alongSegment({ x: 90, y: -50 }, bridge, nut), 1);
  assert.equal(alongSegment({ x: 5, y: 5 }, bridge, bridge), 0);
  assert.equal(distanceToSegment({ x: 120, y: 300 }, bridge, nut), 20);
});
