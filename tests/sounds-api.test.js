import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../api-worker/src/index.js";
import { SOUNDS, typeOf } from "../api-worker/src/sounds.js";
import { PART_IDS } from "../api-worker/src/part-ids.js";
import { soundFiles } from "../scripts/sounds-r2.mjs";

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
      const object = {
        key,
        httpEtag,
        writeHttpMetadata(headers) {
          if (file.type) headers.set("Content-Type", file.type);
        },
      };
      if (onlyIf?.get?.("If-None-Match") === httpEtag) return object; // no body: the browser's copy is current
      return { ...object, body: new Blob([file.bytes ?? "RIFF"]).stream() };
    },
  };
}

const origin = "http://127.0.0.1:8788";
const call = (path, env = {}, headers = {}) =>
  worker.fetch(new Request(`http://api${path}`, { headers: { Origin: origin, ...headers } }), { ALLOWED_ORIGINS: origin, ...env });

test("the sound list has a pluck and a bow for each of the four open strings, keyed under sounds/", () => {
  const strings = ["string-g", "string-d", "string-a", "string-e"];
  for (const partId of strings) {
    for (const technique of ["pluck", "bow"]) {
      const sound = SOUNDS.find((item) => item.partId === partId && item.technique === technique);
      assert.ok(sound, `${partId} ${technique}`);
      assert.equal(sound.id, `${partId}-${technique}`);
      assert.match(sound.key, /^sounds\/[a-z-]+\.(mp3|m4a|wav)$/);
    }
  }
  assert.equal(SOUNDS.length, 8);
  SOUNDS.forEach((sound) => assert.ok(PART_IDS.includes(sound.partId)));
  assert.equal(new Set(SOUNDS.map((sound) => sound.id)).size, SOUNDS.length);
});

test("a recording's credit, once filled in, keeps its source link and license", () => {
  for (const { id, credit } of SOUNDS) {
    if (credit === null) continue;
    assert.ok(credit.title, `${id} credit title`);
    assert.match(credit.url, /^https:\/\//, `${id} credit url`);
    assert.ok(credit.license, `${id} credit license`);
  }
});

test("the list marks only uploaded sounds with a url, with CORS and a short cache", async () => {
  const bucket = fakeBucket({ "sounds/string-a-pluck.mp3": {} });
  const response = await call("/api/sounds", { MEDIA: bucket });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.match(response.headers.get("Cache-Control"), /max-age=60/);
  const { sounds } = await response.json();
  assert.equal(sounds.find((sound) => sound.id === "string-a-pluck").url, "/api/sounds/string-a-pluck");
  assert.equal(sounds.filter((sound) => sound.url).length, 1);
  assert.deepEqual(bucket.calls, [["list", "sounds/"]]); // one call, not one per sound
});

test("with no bucket bound yet, every sound is listed without a url", async () => {
  const { sounds } = await (await call("/api/sounds")).json();
  assert.equal(sounds.length, 8);
  assert.ok(sounds.every((sound) => sound.url === null));
});

test("an uploaded recording streams from R2 with its type, ETag and a long cache", async () => {
  const bucket = fakeBucket({ "sounds/string-g-bow.mp3": { type: "audio/mpeg", bytes: "ID3-bytes" } });
  const response = await call("/api/sounds/string-g-bow", { MEDIA: bucket });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(response.headers.get("ETag"), '"v1"');
  assert.match(response.headers.get("Cache-Control"), /max-age=86400/);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(await response.text(), "ID3-bytes");
});

test("a recording uploaded without a type gets one from its file name", async () => {
  const response = await call("/api/sounds/string-e-pluck", { MEDIA: fakeBucket({ "sounds/string-e-pluck.mp3": {} }) });
  assert.equal(response.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(typeOf("sounds/x.WAV"), "audio/wav");
  assert.equal(typeOf("sounds/x.m4a"), "audio/mp4");
});

test("a browser that already has the recording gets a 304 with no body", async () => {
  const bucket = fakeBucket({ "sounds/string-d-pluck.mp3": { type: "audio/mpeg" } });
  const response = await call("/api/sounds/string-d-pluck", { MEDIA: bucket }, { "If-None-Match": '"v1"' });
  assert.equal(response.status, 304);
  assert.equal(response.body, null);
});

test("unknown or not uploaded sounds are a 404, and unknown ids never reach R2", async () => {
  const bucket = fakeBucket();
  assert.equal((await call("/api/sounds/banjo-pluck", { MEDIA: bucket })).status, 404);
  assert.deepEqual(bucket.calls, []);
  assert.equal((await call("/api/sounds/string-g-pluck", { MEDIA: bucket })).status, 404);
  assert.equal((await call("/api/sounds/string-g-pluck")).status, 404);
});

test("the upload script finds only the recordings that are on this computer", () => {
  const present = new Set(["/repo/api-worker/sounds/string-a-bow.mp3"]);
  const found = soundFiles("/repo/api-worker", (file) => present.has(file));
  assert.deepEqual(found.map((sound) => [sound.id, sound.file]), [["string-a-bow", "/repo/api-worker/sounds/string-a-bow.mp3"]]);
});
