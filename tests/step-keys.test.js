import { test } from "node:test";
import assert from "node:assert/strict";
import { nextStep } from "../public/js/components/step-keys.js";

test("the arrows move one step and stop at the ends", () => {
  assert.equal(nextStep("ArrowRight", 0, 5), 1);
  assert.equal(nextStep("ArrowRight", 4, 5), 5);
  assert.equal(nextStep("ArrowRight", 5, 5), null);
  assert.equal(nextStep("ArrowLeft", 3, 5), 2);
  assert.equal(nextStep("ArrowLeft", 0, 5), null);
});

test("Home takes the violin apart and End builds it whole", () => {
  assert.equal(nextStep("Home", 3, 5), 0);
  assert.equal(nextStep("End", 3, 5), 5);
  assert.equal(nextStep("Home", 0, 5), null);
  assert.equal(nextStep("End", 5, 5), null);
});

test("other keys and impossible steps do nothing", () => {
  assert.equal(nextStep("Enter", 2, 5), null);
  assert.equal(nextStep("ArrowRight", 0, 0), null);
  assert.equal(nextStep("ArrowRight", 7, 5), null);
});
