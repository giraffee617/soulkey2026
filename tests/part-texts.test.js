import { test } from "node:test";
import assert from "node:assert/strict";
import { createPartTexts, pickText } from "../public/js/data/part-texts.js";
import { API } from "../public/js/data/api.js";

// A fake fetch that records every URL and answers with every part at once.
function fakeFetch({ status = 200, ids = ["top", "bridge", "nut"] } = {}) {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    return { ok: status < 400, status, json: async () => ({ parts: ids.map((id) => ({ id })) }) };
  };
  return { fetchFn, calls };
}

test("every part comes in one request, and later parts need no request at all", async () => {
  const { fetchFn, calls } = fakeFetch();
  const texts = createPartTexts({ fetchFn, api: API });
  assert.equal(texts.peek("bridge"), null);
  assert.deepEqual(await texts.load("bridge"), { id: "bridge" });
  assert.deepEqual(await texts.load("top"), { id: "top" });
  assert.deepEqual(texts.peek("nut"), { id: "nut" });
  assert.equal(texts.size(), 3);
  assert.deepEqual(calls, ["/api/instruments/violin/parts"]);
});

test("many parts asked at the same moment share the one request", async () => {
  const { fetchFn, calls } = fakeFetch();
  const texts = createPartTexts({ fetchFn, api: "" });
  await Promise.all([texts.load("top"), texts.load("bridge"), texts.all()]);
  assert.deepEqual(calls, ["/parts"]);
});

test("an unknown part is an error, not a hang", async () => {
  const { fetchFn } = fakeFetch();
  const texts = createPartTexts({ fetchFn, api: "" });
  await assert.rejects(texts.load("hammer"), /hammer: not found/);
});

test("a failed request is not kept, so the next try asks again", async () => {
  let status = 500;
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    return { ok: status < 400, status, json: async () => ({ parts: [{ id: "nut" }] }) };
  };
  const texts = createPartTexts({ fetchFn, api: "" });
  await assert.rejects(texts.load("nut"), /HTTP 500/);
  status = 200;
  assert.deepEqual(await texts.load("nut"), { id: "nut" });
  assert.equal(calls.length, 2);
});

test("a cancelled wait rejects with the AbortError, and the shared request still finishes", async () => {
  const { fetchFn, calls } = fakeFetch();
  const texts = createPartTexts({ fetchFn, api: "" });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(texts.load("top", { signal: controller.signal }), { name: "AbortError" });
  const later = new AbortController();
  const waiting = texts.load("top", { signal: later.signal });
  later.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  await texts.all();
  assert.equal(texts.size(), 3);
  assert.equal(calls.length, 1);
});

test("a missing Mongolian text falls back to English and says so", () => {
  const texts = { en: { madeOf: "Maple", funFact: null }, mn: { madeOf: null, funFact: null } };
  assert.deepEqual(pickText(texts, "mn", "madeOf"), { text: "Maple", lang: "en" });
  assert.deepEqual(pickText({ ...texts, mn: { madeOf: "Агч" } }, "mn", "madeOf"), { text: "Агч", lang: "mn" });
  assert.equal(pickText(texts, "mn", "funFact"), null);
  assert.equal(pickText(null, "en", "madeOf"), null);
});

test("the site asks its own address, and only for the violin", () => {
  assert.equal(API, "/api/instruments/violin");
});
