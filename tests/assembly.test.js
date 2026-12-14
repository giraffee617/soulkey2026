import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import violin from "../db/seed/violin.json" with { type: "json" };
import { buildStandinViolin } from "../public/js/scene/violin-standin.js";
import { AssemblyMotion, ASSEMBLE_DIRECTION, assemblyView, explodedOffsets } from "../public/js/scene/assembly-motion.js";
import { createAssembly, fetchAssembly } from "../public/js/data/assembly.js";
import { store } from "../public/js/framework/store.js";

const palette = { wood: "#7a3e1b", maple: "#a8662e", ebony: "#15100c", metal: "#b9b2a3", string: "#d8c9a3", hair: "#efe6d2", ivory: "#e9dfc8", highlight: "#c9a54c" };
// The same steps the server builds: one per group, in group order.
const STEPS = violin.groups.map((group) => ({ group: group.id, parts: group.parts.map((part) => part.id) }));

function standinParts() {
  const model = buildStandinViolin(palette);
  return new Map(model.children.map((child) => [child.userData.partId, child]));
}

const isHome = (motion, id) => motion.parts.get(id).position.equals(motion.home.get(id));

test("createAssembly keeps the server's steps in order and refuses broken ones", () => {
  const steps = createAssembly({ steps: [{ step: 1, group: "body", parts: ["top", "back"] }, { step: 2, group: "bow", parts: ["stick"] }] });
  assert.deepEqual(steps, [{ group: "body", parts: ["top", "back"] }, { group: "bow", parts: ["stick"] }]);
  assert.throws(() => createAssembly({ steps: [] }), /missing/);
  assert.throws(() => createAssembly({}), /missing/);
  assert.throws(() => createAssembly({ steps: [{ group: "body", parts: [] }] }), /broken step: body/);
  assert.throws(() => createAssembly({ steps: [{ parts: ["top"] }] }), /broken step/);
});

test("fetchAssembly asks the instrument's assembly route and fails clearly on an error answer", async () => {
  let asked = null;
  const ok = async (url) => {
    asked = url;
    return { ok: true, json: async () => ({ steps: [{ step: 1, group: "body", parts: ["top"] }] }) };
  };
  assert.deepEqual(await fetchAssembly("/api/instruments/violin", { fetchImpl: ok }), [{ group: "body", parts: ["top"] }]);
  assert.equal(asked, "/api/instruments/violin/assembly");
  await assert.rejects(fetchAssembly("/api", { fetchImpl: async () => ({ ok: false, status: 500 }) }), /500/);
});

test("taken apart, the stacked parts separate into layers: top in front of the ribs, ribs in front of the back", () => {
  const offsets = explodedOffsets(standinParts());
  assert.ok(offsets.get("top").z > offsets.get("ribs").z);
  assert.ok(offsets.get("ribs").z > offsets.get("back").z);
  assert.ok(offsets.get("scroll").y > offsets.get("tailpiece").y, "the scroll floats up, the tailpiece down");
  assert.deepEqual(explodedOffsets(new Map()), new Map());
});

test("each step puts its own group back; outside Assemble every part is exactly in place", () => {
  const motion = new AssemblyMotion({ animate: false });
  motion.setParts(standinParts());
  motion.setSteps(STEPS);
  motion.setBuilt(0);
  [...motion.parts.keys()].forEach((id) => assert.ok(!isHome(motion, id), `${id} floats apart`));

  motion.setBuilt(2);
  [...STEPS[0].parts, ...STEPS[1].parts].filter((id) => motion.parts.has(id)).forEach((id) => assert.ok(isHome(motion, id), `${id} is back`));
  STEPS.slice(2).flatMap((step) => step.parts).filter((id) => motion.parts.has(id)).forEach((id) => assert.ok(!isHome(motion, id), `${id} still floats`));

  motion.setBuilt(null);
  [...motion.parts.keys()].forEach((id) => assert.ok(isHome(motion, id), `${id} is home`));
});

test("taking apart starts with the last step, and the motion stops when every part has arrived", () => {
  const motion = new AssemblyMotion();
  motion.setParts(standinParts());
  motion.setSteps(STEPS);
  motion.setBuilt(0, 0);
  const first = STEPS[0].parts.find((id) => motion.parts.has(id));
  const last = STEPS.at(-1).parts.find((id) => motion.parts.has(id));
  assert.equal(motion.step(900), true);
  assert.equal(motion.amount.get(last), 1, "the last step is already out");
  assert.ok(motion.amount.get(first) < 1, "the first step is still on its way");
  assert.equal(motion.step(60_000), false);
  assert.equal(motion.amount.get(first), 1);
});

test("restingBox is where a moving part will stop, so the camera can fly there early", () => {
  const motion = new AssemblyMotion();
  motion.setParts(standinParts());
  motion.setSteps(STEPS);
  motion.setBuilt(0, 0);
  const id = STEPS[0].parts.find((part) => motion.parts.has(part));
  const early = motion.restingBox(id);
  motion.settle();
  const settled = new THREE.Box3().setFromObject(motion.parts.get(id));
  assert.ok(early.min.distanceTo(settled.min) < 1e-6 && early.max.distanceTo(settled.max) < 1e-6);
  assert.equal(motion.restingBox("no-such-part"), null);
});

test("the Assemble view looks from the bass side and backs off on a narrow phone", () => {
  const box = new THREE.Box3(new THREE.Vector3(-30, -40, -20), new THREE.Vector3(30, 40, 20));
  const wide = assemblyView(box, 1.1, 35);
  const narrow = assemblyView(box, 0.5, 35);
  const direction = wide.position.clone().sub(wide.target).normalize();
  assert.ok(direction.distanceTo(ASSEMBLE_DIRECTION) < 1e-9);
  assert.ok(wide.position.x < 0 && wide.position.z > 0);
  assert.ok(narrow.position.distanceTo(narrow.target) > wide.position.distanceTo(wide.target));
  assert.equal(assemblyView(new THREE.Box3(), 1, 35), null);
});

test("the store: Assemble waits for its steps, starts taken apart, and counts steps within range", () => {
  assert.ok(!store.availableModes().includes("assemble"));
  store.setAssembly(STEPS);
  assert.ok(store.availableModes().includes("assemble"));

  store.setBuilt(3);
  store.setMode("assemble");
  assert.equal(store.built(), 0, "choosing Assemble takes the violin apart");
  store.setBuilt(2);
  store.setMode("assemble");
  assert.equal(store.built(), 2, "choosing Assemble again keeps the progress");
  store.setBuilt(99);
  assert.equal(store.built(), STEPS.length);
  store.setBuilt(-1);
  assert.equal(store.built(), 0);
  store.setBuilt("2");
  assert.equal(store.built(), 0);

  store.setAssembly(null);
  assert.equal(store.mode(), "explore", "without steps, Assemble closes");
  assert.ok(!store.availableModes().includes("assemble"));
});
