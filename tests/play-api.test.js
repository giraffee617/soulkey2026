// Play module: the open strings and their recordings (D1 for the list, R2 for the files).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createOpenStrings, fetchOpenStrings } from "../public/js/data/open-strings.js";
import { typeOf } from "../server/modules/play/play.service.js";
import { soundFiles } from "../scripts/sounds-r2.mjs";
import { call, createTestDb, violin } from "./helpers/test-db.js";

const { db } = createTestDb();

// A tiny stand-in for the R2 binding: just enough of list/get for the routes.
function fakeBucket(files = {}) {
  const calls = [];
  return {
    calls,
    async list({ prefix }) {
      calls.push(["list", prefix]);
      return { objects: Object.keys(files).filter((key) => key.startsWith(prefix)).map((key) => ({ key })), truncated: false };
    },
    async get(key, { onlyIf } = {}) {
      calls.push(["get", key]);
      const file = files[key];
      if (!file) return null;
      const httpEtag = `"${file.etag ?? "v1"}"`;
      const object = { key, httpEtag, writeHttpMetadata: (headers) => file.type && headers.set("Content-Type", file.type) };
      if (onlyIf?.get?.("If-None-Match") === httpEtag) return object; // no body: the browser's copy is current
      return { ...object, body: new Blob([file.bytes ?? "RIFF"]).stream() };
    },
  };
}

const SOUNDS = "/api/instruments/violin/sounds";

test("the open strings come from the database, in keyboard order, with their sources", async () => {
  const response = await call("/api/instruments/violin/strings", { DB: db });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Cache-Control"), /max-age=300/);
  const body = await response.json();
  assert.deepEqual(createOpenStrings(body).map((string) => string.note), ["G", "D", "A", "E"]);
  assert.equal(body.strings[2].frequencyHz, 440);
  assert.ok(body.sources.length >= 2);
});

test("an instrument with no open strings yet gives an empty list, and Play stays off", async () => {
  const body = await (await call("/api/instruments/piano/strings", { DB: db })).json();
  assert.deepEqual(body.strings, []);
  assert.throws(() => createOpenStrings(body), /missing/);
});

test("fetchOpenStrings asks the instrument's address and reports server errors", async () => {
  const calls = [];
  const strings = await fetchOpenStrings("/api/instruments/violin", {
    fetchImpl: async (url) => {
      calls.push(url);
      return call(url, { DB: db });
    },
  });
  assert.deepEqual(calls, ["/api/instruments/violin/strings"]);
  assert.equal(strings[0].partId, "string-g");
  await assert.rejects(fetchOpenStrings("/x", { fetchImpl: async () => new Response("down", { status: 503 }) }), /503/);
});

test("broken open strings fail with a clear message", () => {
  assert.throws(() => createOpenStrings({}), /missing/);
  assert.throws(() => createOpenStrings({ strings: [{ partId: "string-g", note: "G", frequencyHz: -1 }] }), /broken string: string-g/);
  assert.throws(() => createOpenStrings({ strings: [{ note: "G", frequencyHz: 196 }] }), /broken string/);
});

test("the sound list marks only uploaded recordings with a url, using one bucket call", async () => {
  const bucket = fakeBucket({ "sounds/string-a-pluck.mp3": {} });
  const response = await call(SOUNDS, { DB: db, MEDIA: bucket });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Cache-Control"), /max-age=60/);
  const { sounds } = await response.json();
  assert.equal(sounds.length, 8);
  assert.equal(sounds.find((sound) => sound.id === "string-a-pluck").url, `${SOUNDS}/string-a-pluck`);
  assert.equal(sounds.filter((sound) => sound.url).length, 1);
  assert.deepEqual(bucket.calls, [["list", "sounds/"]]);
});

test("with no bucket yet, every sound is listed without a url", async () => {
  const { sounds } = await (await call(SOUNDS, { DB: db })).json();
  assert.equal(sounds.length, 8);
  assert.ok(sounds.every((sound) => sound.url === null));
});

test("an uploaded recording streams from R2 with its type, ETag and a long cache", async () => {
  const bucket = fakeBucket({ "sounds/string-g-bow.mp3": { type: "audio/mpeg", bytes: "ID3-bytes" } });
  const response = await call(`${SOUNDS}/string-g-bow`, { DB: db, MEDIA: bucket });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(response.headers.get("ETag"), '"v1"');
  assert.match(response.headers.get("Cache-Control"), /max-age=86400/);
  assert.equal(await response.text(), "ID3-bytes");
});

test("a recording uploaded without a type gets one from its file name", async () => {
  const response = await call(`${SOUNDS}/string-e-pluck`, { DB: db, MEDIA: fakeBucket({ "sounds/string-e-pluck.mp3": {} }) });
  assert.equal(response.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(typeOf("sounds/x.WAV"), "audio/wav");
  assert.equal(typeOf("sounds/x.m4a"), "audio/mp4");
});

test("a browser that already has the recording gets a 304 with no body", async () => {
  const bucket = fakeBucket({ "sounds/string-d-pluck.mp3": { type: "audio/mpeg" } });
  const response = await call(`${SOUNDS}/string-d-pluck`, { DB: db, MEDIA: bucket }, { "If-None-Match": '"v1"' });
  assert.equal(response.status, 304);
  assert.equal(response.body, null);
});

test("rule: unknown, foreign or not uploaded sounds are a 404, and unknown ids never reach R2", async () => {
  const bucket = fakeBucket({ "sounds/string-g-pluck.mp3": {} });
  assert.equal((await call(`${SOUNDS}/banjo-pluck`, { DB: db, MEDIA: bucket })).status, 404);
  assert.equal((await call("/api/instruments/piano/sounds/string-g-pluck", { DB: db, MEDIA: bucket })).status, 404);
  assert.deepEqual(bucket.calls, []);
  assert.equal((await call(`${SOUNDS}/string-d-pluck`, { DB: db, MEDIA: bucket })).status, 404);
  assert.equal((await call(`${SOUNDS}/string-g-pluck`, { DB: db })).status, 404);
});

test("the upload script finds only the recordings that are on this computer", () => {
  const present = new Set(["/repo/db/sounds/string-a-bow.mp3"]);
  const found = soundFiles(violin.sounds, "/repo/db", (path) => present.has(path));
  assert.deepEqual(found.map((sound) => [sound.id, sound.path]), [["string-a-bow", "/repo/db/sounds/string-a-bow.mp3"]]);
});
