import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { HALL_ECHO, buildHallEcho, echoSize, rightSeed } from "../frontend-pages/public/js/audio/echo-recipe.js";
import { pickEchoBuilder, timedBuild } from "../frontend-pages/public/js/audio/echo-engines.js";
import { createHallEcho, WET_LEVEL, USUAL_SAMPLE_RATE } from "../frontend-pages/public/js/audio/hall-echo.js";
import { fixtureText, FIXTURE_FILE } from "../scripts/echo-fixture.mjs";

const settle = () => new Promise((resolve) => setImmediate(resolve));
const loudest = (samples) => samples.reduce((max, s) => Math.max(max, Math.abs(s)), 0);

// ---- The recipe (JavaScript builder) ----

test("the echo has the planned length and a silent gap before it starts", () => {
  const { left, right } = buildHallEcho(48000);
  const { total, start } = echoSize(48000);
  assert.equal(total, Math.round(HALL_ECHO.lengthSeconds * 48000));
  assert.equal(left.length, total);
  assert.equal(right.length, total);
  assert.ok(left.subarray(0, start).every((s) => s === 0));
  assert.notEqual(left[start], 0);
});

test("the echo fades out, stays in range and has no broken numbers", () => {
  const { left, right } = buildHallEcho(44100);
  for (const channel of [left, right]) {
    assert.ok(channel.every((s) => Number.isFinite(s) && Math.abs(s) <= 1));
    const tenth = Math.floor(channel.length / 10);
    assert.ok(loudest(channel.subarray(0, tenth)) > 100 * loudest(channel.subarray(-tenth)));
  }
});

test("the echo is the same every time, with different left and right channels", () => {
  const a = buildHallEcho(48000);
  const b = buildHallEcho(48000);
  assert.deepEqual(a.left, b.left);
  assert.notDeepEqual(a.left, a.right);
  assert.notEqual(rightSeed(HALL_ECHO.seed), HALL_ECHO.seed);
});

test("the reference file matches the JavaScript builder (the Rust builder is tested against it too)", async () => {
  // If HALL_ECHO changed on purpose, run `node scripts/echo-fixture.mjs` and `cargo test` in echo-rs.
  assert.equal(await readFile(FIXTURE_FILE, "utf8"), fixtureText());
});

// ---- Choosing JavaScript or WebAssembly ----

test("until the WebAssembly builder is compiled, the worker uses JavaScript", async () => {
  const builder = await pickEchoBuilder(); // loads the placeholder echo_rs.js
  assert.equal(builder.engine, "js");
});

test("a compiled WebAssembly builder is started and used", async () => {
  let started = 0;
  const glue = {
    default: async () => { started++; },
    build_hall_echo: (rate) => Float32Array.from({ length: 4 }, (_, i) => rate + i),
  };
  const builder = await pickEchoBuilder({ loadWasm: async () => glue });
  assert.equal(builder.engine, "wasm");
  assert.equal(started, 1);
  const { left, right } = builder.build(10);
  assert.deepEqual([...left], [10, 11]);
  assert.deepEqual([...right], [12, 13]);
});

test("if WebAssembly fails to start, JavaScript builds the echo", async (t) => {
  t.mock.method(console, "warn", () => {});
  const builder = await pickEchoBuilder({ loadWasm: async () => ({ default: async () => { throw new Error("no wasm"); }, build_hall_echo() {} }) });
  assert.equal(builder.engine, "js");
});

test("a build reports its engine and how long it took", () => {
  const times = [5, 12.5];
  const echo = timedBuild({ engine: "js", build: () => ({ left: [1], right: [2] }) }, 48000, () => times.shift());
  assert.deepEqual(echo, { sampleRate: 48000, engine: "js", ms: 7.5, left: [1], right: [2] });
});

// ---- Main thread side: asking the worker, cache, status, cleanup ----

function fakeWorker() {
  const listeners = { message: new Set(), error: new Set() };
  return {
    sent: [],
    terminated: false,
    addEventListener(type, fn, { signal } = {}) {
      listeners[type].add(fn);
      signal?.addEventListener("abort", () => listeners[type].delete(fn));
    },
    postMessage(message) { this.sent.push(message); },
    terminate() { this.terminated = true; },
    answer(data) { listeners.message.forEach((fn) => fn({ data })); },
    crash(message) { listeners.error.forEach((fn) => fn({ message, preventDefault() {} })); },
    listening: () => listeners.message.size + listeners.error.size,
  };
}

function setup(options) {
  const workers = [];
  const echo = createHallEcho({ makeWorker: () => workers[workers.push(fakeWorker()) - 1], ...options });
  return { echo, workers, worker: () => workers.at(-1) };
}

const answerFor = ({ id, sampleRate }) => ({ id, sampleRate, engine: "js", ms: 1, left: new Float32Array([0, 0.5]), right: new Float32Array([0, -0.5]) });

test("nothing starts until the echo is asked for", () => {
  const { echo, workers } = setup();
  assert.equal(echo.status(), "idle");
  assert.equal(workers.length, 0);
});

test("prepare asks the worker once and caches the echo", async () => {
  const { echo, worker, workers } = setup();
  const first = echo.prepare();
  assert.equal(echo.status(), "building");
  assert.deepEqual(worker().sent, [{ id: 1, sampleRate: USUAL_SAMPLE_RATE }]);
  worker().answer(answerFor(worker().sent[0]));
  assert.equal((await first).engine, "js");
  assert.equal(echo.status(), "ready");
  await echo.prepare();
  assert.equal(worker().sent.length, 1);
  assert.equal(workers.length, 1);
});

test("answers for unknown requests are ignored", async () => {
  const { echo, worker } = setup();
  const pending = echo.prepare(44100);
  worker().answer({ id: 99, sampleRate: 44100, left: [], right: [] });
  assert.equal(echo.status(), "building");
  worker().answer(answerFor(worker().sent[0]));
  assert.equal((await pending).sampleRate, 44100);
});

test("only the newest request sets the status", async () => {
  const { echo, worker } = setup();
  const older = echo.prepare(48000);
  const newer = echo.prepare(44100);
  const [a, b] = worker().sent;
  worker().answer(answerFor(a));
  await older;
  assert.equal(echo.status(), "building"); // still waiting for 44100
  worker().answer(answerFor(b));
  await newer;
  assert.equal(echo.status(), "ready");
});

test("the cache keeps only the most recent sample rates", async () => {
  const { echo, worker } = setup({ limit: 2 });
  for (const rate of [48000, 44100, 96000]) {
    const pending = echo.prepare(rate);
    worker().answer(answerFor(worker().sent.at(-1)));
    await pending;
  }
  echo.prepare(48000); // left the cache, so it is asked for again
  assert.equal(worker().sent.length, 4);
  echo.prepare(96000); // still cached
  assert.equal(worker().sent.length, 4);
});

test("a failed build shows failed and the next try asks again", async () => {
  const { echo, worker } = setup();
  const pending = echo.prepare();
  worker().answer({ id: 1, error: "out of memory" });
  await assert.rejects(pending, /out of memory/);
  assert.equal(echo.status(), "failed");
  echo.prepare();
  assert.equal(worker().sent.length, 2);
});

test("a crashed worker fails the waiting requests", async () => {
  const { echo, worker } = setup();
  const pending = echo.prepare();
  worker().crash("boom");
  await assert.rejects(pending, /boom/);
  assert.equal(echo.status(), "failed");
});

test("dispose stops the worker, removes its listeners and forgets the echoes", async () => {
  const { echo, worker, workers } = setup();
  const pending = echo.prepare();
  const first = worker();
  echo.dispose();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(first.terminated, true);
  assert.equal(first.listening(), 0);
  assert.equal(echo.status(), "idle");
  echo.prepare();
  assert.equal(workers.length, 2); // a fresh worker after dispose
});

// ---- Connecting the hall to the sound ----

function fakeContext(sampleRate = 48000) {
  const log = [];
  const node = (name, extra = {}) => ({
    name,
    connect(to) { log.push(`${name} -> ${to.name}`); },
    disconnect(to) { log.push(to ? `${name} x ${to.name}` : `${name} x all`); },
    ...extra,
  });
  return {
    log,
    sampleRate,
    destination: { name: "speakers" },
    createConvolver: () => node("convolver", { buffer: null }),
    createGain: () => node("wet", { gain: { value: 1 } }),
    createBuffer: (channels, length, rate) => ({ channels, length, rate, data: [], copyToChannel(samples, c) { this.data[c] = samples; } }),
  };
}

test("attach plays the plain note at once and adds the hall when the echo is ready", async () => {
  const { echo, worker } = setup();
  const context = fakeContext(44100);
  const output = {
    name: "output",
    connect(to) { context.log.push(`output -> ${to.name}`); },
    disconnect(to) { context.log.push(`output x ${to.name}`); },
  };
  const detach = echo.attach(context, output);
  assert.deepEqual(context.log, ["output -> speakers", "output -> convolver", "convolver -> wet", "wet -> speakers"]);
  assert.deepEqual(worker().sent, [{ id: 1, sampleRate: 44100 }]); // the context's own rate

  worker().answer(answerFor(worker().sent[0]));
  await settle();
  detach();
  detach(); // a second call changes nothing
  assert.deepEqual(context.log.slice(4), ["output x speakers", "output x convolver", "convolver x all", "wet x all"]);
});

test("the echo becomes the convolver's stereo buffer at the context's sample rate", async () => {
  const { echo, worker } = setup();
  const context = fakeContext(48000);
  let convolver;
  let wet;
  const makeConvolver = context.createConvolver;
  const makeGain = context.createGain;
  context.createConvolver = () => (convolver = makeConvolver());
  context.createGain = () => (wet = makeGain());
  echo.attach(context, { name: "output", connect() {}, disconnect() {} });
  assert.equal(wet.gain.value, WET_LEVEL);
  assert.equal(convolver.buffer, null); // plain note only while the echo is built
  worker().answer(answerFor(worker().sent[0]));
  await settle();
  assert.equal(convolver.buffer.channels, 2);
  assert.equal(convolver.buffer.rate, 48000);
  assert.deepEqual([...convolver.buffer.data[1]], [0, -0.5]);
});

test("an echo that arrives after detach is not used", async () => {
  const { echo, worker } = setup();
  const context = fakeContext();
  let convolver;
  const makeConvolver = context.createConvolver;
  context.createConvolver = () => (convolver = makeConvolver());
  const detach = echo.attach(context, { name: "output", connect() {}, disconnect() {} });
  detach();
  worker().answer(answerFor(worker().sent[0]));
  await settle();
  assert.equal(convolver.buffer, null);
});
