// Assemble module (small for now): the build order, one step per group.
import { test } from "node:test";
import assert from "node:assert/strict";
import { call, createTestDb, violin } from "./helpers/test-db.js";

const { db } = createTestDb();

test("the violin's build steps follow its groups and parts, in order", async () => {
  const response = await call("/api/instruments/violin/assembly", { DB: db });
  assert.equal(response.status, 200);
  const { steps } = await response.json();
  assert.deepEqual(steps.map((step) => step.group), violin.groups.map((group) => group.id));
  assert.deepEqual(steps[0], { step: 1, group: "body", parts: ["top", "back", "ribs", "f-holes", "purfling", "end-button"] });
  assert.equal(steps.flatMap((step) => step.parts).length, 28);
});

test("rule: an unknown instrument has no steps to show", async () => {
  assert.equal((await call("/api/instruments/banjo/assembly", { DB: db })).status, 404);
});
