import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuestions, newCode, isCode } from "../server/modules/challenge/challenge.service.js";
import { findBank } from "../server/modules/challenge/challenge.repository.js";
import { createTestDb } from "./helpers/test-db.js";
import bankJson from "../db/seed/challenge/bank.json" with { type: "json" };

// A tiny repeatable random, so a failing test can be run again the same way.
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

test("the bank in D1 is the bank in db/seed/challenge/bank.json", async () => {
  const { db } = createTestDb();
  const bank = await findBank(db);
  assert.equal(bank.notes.length, bankJson.notes.length);
  assert.equal(bank.composers.length, bankJson.composers.length);
  assert.equal(bank.works.length, bankJson.works.length);
  for (const work of bankJson.works) assert.ok(bankJson.composers.some((composer) => composer.id === work.composer), work.id);
});

test("10 questions: 4 different choices each, exactly one right, no repeats", async () => {
  const { db } = createTestDb();
  const bank = await findBank(db);
  for (let seed = 1; seed < 40; seed += 1) {
    const questions = buildQuestions(bank, seeded(seed));
    assert.equal(questions.length, 10);
    assert.equal(questions.filter((question) => question.kind === "note").length, 5);
    const notes = questions.filter((question) => question.note).map((question) => question.note.id);
    assert.equal(new Set(notes).size, notes.length);
    for (const question of questions) {
      assert.equal(question.choices.length, 4);
      assert.equal(new Set(question.choices.map((choice) => choice.en)).size, 4);
      assert.ok(question.answer >= 0 && question.answer < 4);
      if (question.kind === "note") {
        const right = bank.notes.find((note) => note.id === question.note.id).letter;
        assert.equal(question.choices[question.answer].en, right);
      }
      if (question.kind === "work") {
        const title = question.prompt.en.match(/“(.+)”/)[1];
        const work = bank.works.find((item) => item.title === title);
        const composer = bank.composers.find((item) => item.id === work.composer_id);
        assert.equal(question.choices[question.answer].en, composer.name_en);
      }
    }
  }
});

test("a composer with a portrait can be asked by picture", async () => {
  const { db } = createTestDb();
  const bank = await findBank(db);
  bank.composers = bank.composers.map((composer) => ({ ...composer, image: `media/composers/${composer.id}.jpg` }));
  const kinds = new Set(Array.from({ length: 20 }, (_, seed) => buildQuestions(bank, seeded(seed + 1)).map((question) => question.kind)).flat());
  assert.ok(kinds.has("portrait") && kinds.has("work") && kinds.has("note"));
});

test("hall codes are 4 letters with no vowels", () => {
  for (let seed = 1; seed < 50; seed += 1) assert.ok(isCode(newCode(seeded(seed))));
  assert.equal(isCode("ABCD"), false);
  assert.equal(isCode("bcdf"), false);
});
