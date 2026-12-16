import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { insetView } from "../public/js/scene/view-inset.js";

// A 390 x 720 phone stage with the open bottom sheet over its lower 480 pixels.
const WIDTH = 390;
const HEIGHT = 720;

function cameraFor(inset) {
  const view = insetView(WIDTH, HEIGHT, inset);
  const camera = new THREE.PerspectiveCamera(35, view.aspect, 1, 1000);
  if (view.offset) camera.setViewOffset(...view.offset);
  camera.position.set(0, 0, 100);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

// Where a point lands on the stage, in CSS pixels from the top left.
function onScreen(camera, point) {
  const ndc = point.clone().project(camera);
  return { x: ((ndc.x + 1) / 2) * WIDTH, y: ((1 - ndc.y) / 2) * HEIGHT };
}

test("with nothing covered, the view is the whole stage", () => {
  const view = insetView(WIDTH, HEIGHT, 0);
  assert.equal(view.offset, null);
  assert.equal(view.visibleHeight, HEIGHT);
  assert.equal(view.aspect, WIDTH / HEIGHT);
});

test("what the camera looks at lands in the middle of the part the sheet leaves visible", () => {
  const center = onScreen(cameraFor(480), new THREE.Vector3(0, 0, 0));
  assert.ok(Math.abs(center.x - WIDTH / 2) < 0.01);
  assert.ok(Math.abs(center.y - (HEIGHT - 480) / 2) < 0.01, `centre at y ${center.y}`);
});

test("the field of view fits the visible part, so a framed part is never cut by the sheet", () => {
  // At 100 units away, a 35 degree view is about 63 units tall: that height now fits above the sheet.
  const halfHeight = 100 * Math.tan(THREE.MathUtils.degToRad(35 / 2));
  const camera = cameraFor(480);
  assert.ok(Math.abs(onScreen(camera, new THREE.Vector3(0, halfHeight, 0)).y) < 0.01);
  assert.ok(Math.abs(onScreen(camera, new THREE.Vector3(0, -halfHeight, 0)).y - (HEIGHT - 480)) < 0.01);
});

test("a click is still read on the whole canvas: a ray from the middle of the visible part hits the target", () => {
  const camera = cameraFor(480);
  const raycaster = new THREE.Raycaster();
  const ndcY = 1 - (2 * ((HEIGHT - 480) / 2)) / HEIGHT;
  raycaster.setFromCamera(new THREE.Vector2(0, ndcY), camera);
  const target = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial());
  target.updateMatrixWorld();
  assert.equal(raycaster.intersectObject(target).length, 1);
});

test("the view never shrinks below a quarter of the stage, and odd values count as nothing covered", () => {
  assert.equal(insetView(WIDTH, HEIGHT, HEIGHT).visibleHeight, HEIGHT * 0.25);
  assert.equal(insetView(WIDTH, HEIGHT, -40).offset, null);
  assert.equal(insetView(WIDTH, HEIGHT, Number.NaN).offset, null);
});
