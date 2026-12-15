import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createBeam, dustSeeds } from "../public/js/scene/beam-shape.js";
import { LightBeam } from "../public/js/scene/light-beam.js";
import { GoldDust } from "../public/js/scene/gold-dust.js";

const SHAPE = { apex: [0, 90, 70], target: [0, 0, 0], radius: 24 };

// A small repeatable random number generator, so the tests always see the same motes.
function seeded(seed = 7) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

test("createBeam points from the lamp to the target, with two directions across it", () => {
  const beam = createBeam(SHAPE);
  assert.ok(Math.abs(beam.length - Math.hypot(90, 70)) < 1e-9);
  assert.ok(Math.abs(beam.axis.length() - 1) < 1e-9);
  assert.ok(beam.apex.clone().addScaledVector(beam.axis, beam.length).distanceTo(beam.target) < 1e-9);
  assert.ok(Math.abs(beam.axis.dot(beam.across)) < 1e-9);
  assert.ok(Math.abs(beam.axis.dot(beam.across2)) < 1e-9);
  assert.ok(Math.abs(beam.across.dot(beam.across2)) < 1e-9);
  assert.ok(Object.isFrozen(beam));
});

test("createBeam works straight down and refuses a beam with no length or width", () => {
  const down = createBeam({ apex: [0, 50, 0], target: [0, 0, 0], radius: 10 });
  assert.ok(Math.abs(down.axis.dot(down.across)) < 1e-9);
  assert.throws(() => createBeam({ apex: [1, 2, 3], target: [1, 2, 3], radius: 10 }), RangeError);
  assert.throws(() => createBeam({ ...SHAPE, radius: 0 }), RangeError);
});

test("dustSeeds gives 4 numbers per mote, and most motes stay inside the beam", () => {
  const count = 2000;
  const seeds = dustSeeds(count, seeded());
  assert.equal(seeds.length, count * 4);
  let outside = 0;
  for (let i = 0; i < count; i += 1) {
    const [start, reach, angle, pace] = seeds.slice(i * 4, i * 4 + 4);
    assert.ok(start >= 0 && start < 1);
    assert.ok(reach >= 0 && reach <= 1.35);
    assert.ok(angle >= 0 && angle < Math.PI * 2);
    assert.ok(pace >= 0 && pace < 1);
    if (reach > 0.9) outside += 1;
  }
  assert.ok(outside / count > 0.1 && outside / count < 0.2, `${outside} of ${count} outside`);
});

test("the visible cone has its tip at the lamp and reaches past the target", () => {
  const beam = createBeam(SHAPE);
  const light = new LightBeam(beam, { color: "#fff0d0" });
  light.object.updateMatrixWorld();
  const height = light.object.geometry.parameters.height;
  const tip = new THREE.Vector3(0, height / 2, 0).applyMatrix4(light.object.matrixWorld);
  const base = new THREE.Vector3(0, -height / 2, 0).applyMatrix4(light.object.matrixWorld);
  assert.ok(tip.distanceTo(beam.apex) < 1e-6);
  assert.ok(base.distanceTo(beam.apex) > beam.length, "the cone fades out below the violin, not at it");
  assert.equal(light.object.material.depthWrite, false);
  light.dispose();
});

test("gold dust is made once: each step only moves the clock", () => {
  const dust = new GoldDust(createBeam(SHAPE), { color: "#c9a54c", count: 120 });
  const { geometry } = dust.object;
  const seeds = geometry.getAttribute("aSeed");
  assert.equal(geometry.getAttribute("position").count, 120);
  assert.equal(seeds.count, 120);
  assert.equal(dust.step(1000), true);
  assert.equal(dust.uniforms.uTime.value, 0);
  assert.equal(dust.step(3500), true);
  assert.equal(dust.uniforms.uTime.value, 2.5);
  assert.equal(geometry.getAttribute("aSeed"), seeds, "no new attributes per frame");
  dust.resize(1600, 35, 2);
  assert.ok(Math.abs(dust.uniforms.uScale.value - 1600 / (2 * Math.tan(THREE.MathUtils.degToRad(17.5)))) < 1e-6);
  assert.equal(dust.uniforms.uMaxSize.value, 18);
  dust.dispose();
});

test("with reduced motion there is no dust and nothing asks for frames", () => {
  const dust = new GoldDust(createBeam(SHAPE), { color: "#c9a54c", count: 120, enabled: false });
  assert.equal(dust.object, null);
  assert.equal(dust.step(1000), false);
  dust.resize(800, 35);
  dust.dispose();
});
