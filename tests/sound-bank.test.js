import { test } from "node:test";
import assert from "node:assert/strict";
import { createSoundList } from "../public/js/data/sounds.js";
import { createSoundBank } from "../public/js/audio/sound-bank.js";

const LIST = {
  version: 1,
  sounds: [
    { id: "string-g-pluck", partId: "string-g", technique: "pluck", url: "/api/instruments/violin/sounds/string-g-pluck", credit: null },
    { id: "string-g-bow", partId: "string-g", technique: "bow", url: null, credit: null },
    { id: "string-a-pluck", partId: "string-a", technique: "pluck", url: "/api/instruments/violin/sounds/string-a-pluck", credit: null },
  ],
};

// A fake fetch: the list, and "recordings" whose bytes are their own URL.
// `hold` keeps the list request waiting until release() is called.
function fakeFetch({ listStatus = 200, soundStatus = 200, hold = false } = {}) {
  const calls = [];
  let release = () => {};
  const gate = hold ? new Promise((resolve) => { release = resolve; }) : Promise.resolve();
  const fetchFn = async (url, { signal } = {}) => {
    calls.push(url);
    if (url.endsWith("/sounds")) {
      await gate;
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      return { ok: listStatus < 400, status: listStatus, json: async () => LIST };
    }
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return { ok: soundStatus < 400, status: soundStatus, arrayBuffer: async () => url };
  };
  return { fetchFn, calls, release: () => release() };
}

const decode = async (context, data) => ({ decoded: data, rate: context.sampleRate });
const context = { sampleRate: 48000 };

test("the sound list is checked, and a broken entry fails clearly", () => {
  assert.equal(createSoundList(LIST).length, 3);
  assert.throws(() => createSoundList({}), /missing/);
  assert.throws(() => createSoundList({ sounds: [{ id: "x", partId: "string-g", technique: "strum", url: null }] }), /broken sound: x/);
  assert.throws(() => createSoundList({ sounds: [{ id: "y", partId: "string-g", technique: "bow", url: "https://elsewhere/y.mp3" }] }), /broken sound: y/);
});

test("an uploaded recording is fetched once, decoded and reused", async () => {
  const { fetchFn, calls } = fakeFetch();
  const bank = createSoundBank({ api: "/api/instruments/violin", fetchFn, decode });
  const first = await bank.buffer("string-g", "pluck", context);
  const again = await bank.buffer("string-g", "pluck", context);
  assert.deepEqual(first, { decoded: "/api/instruments/violin/sounds/string-g-pluck", rate: 48000 });
  assert.equal(again, first);
  assert.deepEqual(calls, ["/api/instruments/violin/sounds", "/api/instruments/violin/sounds/string-g-pluck"]);
  assert.equal(bank.status(), "ready");
});

test("a string with no recording gives null, so the synthesized sound plays", async () => {
  const { fetchFn, calls } = fakeFetch();
  const bank = createSoundBank({ api: "/api/instruments/violin", fetchFn, decode });
  assert.equal(await bank.buffer("string-g", "bow", context), null); // listed, not uploaded
  assert.equal(await bank.buffer("string-e", "pluck", context), null); // not listed
  assert.deepEqual(calls, ["/api/instruments/violin/sounds"]);
});

test("two quick taps share one download", async () => {
  const { fetchFn, calls } = fakeFetch();
  const bank = createSoundBank({ api: "/api/instruments/violin", fetchFn, decode });
  const [a, b] = await Promise.all([bank.buffer("string-a", "pluck", context), bank.buffer("string-a", "pluck", context)]);
  assert.equal(a, b);
  assert.equal(calls.filter((url) => url.endsWith("string-a-pluck")).length, 1);
});

test("the cache keeps only the most recently used recordings", async () => {
  const { fetchFn, calls } = fakeFetch();
  const bank = createSoundBank({ api: "/api/instruments/violin", fetchFn, decode, limit: 1 });
  await bank.buffer("string-g", "pluck", context);
  await bank.buffer("string-a", "pluck", context); // string-g leaves
  assert.equal(bank.size(), 1);
  await bank.buffer("string-g", "pluck", context);
  assert.equal(calls.filter((url) => url.endsWith("string-g-pluck")).length, 2);
});

test("a failed download or list is not cached, and the list failure shows in the status", async () => {
  let soundStatus = 500;
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.endsWith("/sounds")) return { ok: true, status: 200, json: async () => LIST };
    return { ok: soundStatus < 400, status: soundStatus, arrayBuffer: async () => url };
  };
  const bank = createSoundBank({ api: "/api/instruments/violin", fetchFn, decode });
  await assert.rejects(bank.buffer("string-g", "pluck", context), /HTTP 500/);
  soundStatus = 200;
  assert.ok(await bank.buffer("string-g", "pluck", context));

  const down = createSoundBank({ api: "/api/instruments/violin", fetchFn: fakeFetch({ listStatus: 503 }).fetchFn, decode });
  await assert.rejects(down.prepare(), /503/);
  assert.equal(down.status(), "failed");
});

test("one caller giving up does not cancel the download for the others", async () => {
  const { fetchFn, release } = fakeFetch({ hold: true });
  const bank = createSoundBank({ api: "/api/instruments/violin", fetchFn, decode });
  const controller = new AbortController();
  const impatient = bank.buffer("string-a", "pluck", context, { signal: controller.signal });
  const patient = bank.buffer("string-a", "pluck", context);
  controller.abort();
  await assert.rejects(impatient, { name: "AbortError" });
  release();
  assert.ok(await patient);
});

test("dispose stops a list request in flight and its late answer changes nothing", async () => {
  const { fetchFn, release } = fakeFetch({ hold: true });
  const bank = createSoundBank({ api: "/api/instruments/violin", fetchFn, decode });
  const pending = bank.prepare();
  assert.equal(bank.status(), "loading");
  bank.dispose();
  release();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(bank.status(), "idle");
  assert.equal(bank.size(), 0);
});
