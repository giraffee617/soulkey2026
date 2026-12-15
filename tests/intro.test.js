import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { introPhases, shouldPlayIntro, introSeen, rememberIntroSeen, INTRO_DONE_AT } from "../public/js/page/intro-timeline.js";
import { headPoint, introPose } from "../public/js/scene/intro-camera.js";
import { parseHexColor, foldsFor } from "../public/js/scene/curtain.js";
import { buildStandinViolin } from "../public/js/scene/violin-standin.js";
import { store } from "../public/js/framework/store.js";

const palette = { wood: "#7a3e1b", maple: "#a8662e", ebony: "#15100c", metal: "#b9b2a3", string: "#d8c9a3", hair: "#efe6d2", ivory: "#e9dfc8", highlight: "#c9a54c" };
const OVERVIEW = { target: new THREE.Vector3(0, 0, 0), distance: 125 };

class FakeStorage {
  items = new Map();
  getItem(key) { return this.items.get(key) ?? null; }
  setItem(key, value) { this.items.set(key, String(value)); }
}

test("the intro starts closed with the title shown, and ends with everything in place", () => {
  assert.deepEqual(introPhases(0), { curtain: 0, title: 1, camera: 0, settle: 0 });
  assert.deepEqual(introPhases(1), { curtain: 1, title: 0, camera: 1, settle: 1 });
  assert.deepEqual(introPhases(-3), introPhases(0));
  assert.deepEqual(introPhases("nonsense"), introPhases(0));
  assert.ok(INTRO_DONE_AT < 1 && introPhases(INTRO_DONE_AT).settle === 1, "the page has settled before the intro ends");
});

test("each part of the intro only moves forward as the visitor scrolls down", () => {
  let previous = introPhases(0);
  for (let p = 0.01; p <= 1; p += 0.01) {
    const now = introPhases(p);
    assert.ok(now.curtain >= previous.curtain && now.camera >= previous.camera && now.settle >= previous.settle);
    assert.ok(now.title <= previous.title);
    previous = now;
  }
});

test("the curtain opens before the camera turns, and the panel comes in last", () => {
  const halfway = introPhases(0.3);
  assert.ok(halfway.curtain > 0.6 && halfway.camera < 0.1 && halfway.settle === 0);
  const late = introPhases(0.85);
  assert.equal(late.curtain, 1);
  assert.ok(late.camera > 0.9 && late.settle > 0 && late.settle < 1);
});

test("the intro plays on the first visit only, and never with reduced motion or on a part link", () => {
  assert.equal(shouldPlayIntro({ seen: false, reducedMotion: false, partLink: false }), true);
  assert.equal(shouldPlayIntro({ seen: true, reducedMotion: false, partLink: false }), false);
  assert.equal(shouldPlayIntro({ seen: false, reducedMotion: true, partLink: false }), false);
  assert.equal(shouldPlayIntro({ seen: false, reducedMotion: false, partLink: true }), false);
});

test("a seen intro is remembered, and broken storage only means it plays again", () => {
  const storage = new FakeStorage();
  assert.equal(introSeen(storage), false);
  rememberIntroSeen(storage);
  assert.equal(introSeen(storage), true);
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(introSeen(broken), false);
  assert.doesNotThrow(() => rememberIntroSeen(broken));
});

test("the intro camera starts close on the head from the side and ends at the front overview", () => {
  const violin = buildStandinViolin(palette);
  const parts = new Map(violin.children.map((child) => [child.userData.partId, child]));
  const head = headPoint(parts);
  const body = new THREE.Box3().setFromObject(violin).getCenter(new THREE.Vector3());
  assert.ok(head.y > body.y, "the head is the top of the violin");

  const start = introPose(0, head, OVERVIEW);
  const side = start.position.clone().sub(start.target);
  assert.ok(start.target.equals(head));
  assert.ok(Math.abs(side.x) > Math.abs(side.z), "it looks at the head from the side");
  assert.ok(side.length() < 40, "it starts close");

  const end = introPose(1, head, OVERVIEW);
  assert.ok(end.target.distanceTo(OVERVIEW.target) < 1e-6);
  assert.ok(end.position.distanceTo(new THREE.Vector3(0, 0, OVERVIEW.distance)) < 1e-6, "it ends straight in front");

  const middle = introPose(0.5, head, OVERVIEW);
  const away = (pose) => pose.position.distanceTo(pose.target);
  assert.ok(away(start) < away(middle) && away(middle) < away(end), "it zooms out on the way");
});

test("without head parts yet (model still loading) there is no head point", () => {
  assert.equal(headPoint(new Map()), null);
});

test("curtain colors come from hex tokens, and folds stay soft on a phone", () => {
  assert.deepEqual(parseHexColor(" #ff0000"), [1, 0, 0]);
  assert.deepEqual(parseHexColor("#fff"), [1, 1, 1]);
  assert.equal(parseHexColor("var(--color-velvet)"), null);
  assert.equal(parseHexColor(""), null);
  assert.equal(foldsFor(640), 11);
  assert.equal(foldsFor(195), 5);
});

test("the store keeps the intro progress between 0 and 1, or null when it is not showing", () => {
  store.setIntro(0.4);
  assert.equal(store.intro(), 0.4);
  store.setIntro(7);
  assert.equal(store.intro(), 1);
  store.setIntro(-1);
  assert.equal(store.intro(), 0);
  store.setIntro(null);
  assert.equal(store.intro(), null);
});
