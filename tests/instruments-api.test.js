// Instruments module: instrument > groups > parts, and one part's texts and sources.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCatalog, fetchCatalog, localText } from "../public/js/data/catalog.js";
import { call, createTestDb } from "./helpers/test-db.js";

const { db, sqlite } = createTestDb();
const env = { DB: db };

test("the list of instruments comes from the database", async () => {
  const body = await (await call("/api/instruments", env)).json();
  assert.deepEqual(body.instruments.map((item) => item.id), ["piano", "violin"]);
});

test("the violin comes back as groups with their own parts inside, with a short cache", async () => {
  const response = await call("/api/instruments/violin", env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /application\/json/);
  assert.match(response.headers.get("Cache-Control"), /max-age=300/);
  const body = await response.json();
  assert.deepEqual(body.name, { en: "Violin", mn: "Хийл" });
  const body_ = body.groups.find((group) => group.id === "body");
  assert.deepEqual(body_.parts.map((part) => part.id), ["top", "back", "ribs", "f-holes", "purfling", "end-button"]);
  assert.equal(body.groups.flatMap((group) => group.parts).length, 28);
});

test("the site turns the answer into its catalog", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return call(url, env);
  };
  const catalog = await fetchCatalog("/api/instruments/violin", { fetchImpl });
  assert.deepEqual(calls, ["/api/instruments/violin"]);
  assert.equal(catalog.ids.length, 28);
  assert.equal(catalog.findPart("bridge").group, "fittings");
  assert.equal(catalog.findGroup("inside").name.en, "Inside");
  assert.ok(catalog.ids.includes("soundpost"));
  await assert.rejects(fetchCatalog("/x", { fetchImpl: async () => new Response("down", { status: 503 }) }), /503/);
});

test("a broken catalog fails with a clear message", () => {
  assert.throws(() => createCatalog({}), /groups or parts/);
  assert.throws(() => createCatalog({ groups: [{ id: "body" }] }), /groups or parts/);
  assert.throws(() => createCatalog({ groups: [{ id: "body", parts: [{ id: "top", name: {} }] }] }), /broken part: top/);
});

test("a part returns its names, both languages and its sources", async () => {
  const response = await call("/api/instruments/violin/parts/bridge", env);
  assert.equal(response.status, 200);
  const part = await response.json();
  assert.equal(part.id, "bridge");
  assert.equal(part.group, "fittings");
  assert.deepEqual(Object.keys(part.texts), ["en", "mn"]);
  assert.deepEqual(part.name, { en: "Bridge", mn: "Гүүр" });
  assert.ok(part.texts.en.whatItDoes);
  assert.ok(part.texts.mn.whatItDoes);
  assert.ok(part.sources.length >= 2 && part.sources.every((source) => source.url.startsWith("https://")));
});

test("a part with no facts yet answers with empty texts, and keeps the link for its Mongolian name", async () => {
  const part = await (await call("/api/instruments/violin/parts/end-button", env)).json();
  assert.equal(part.texts.en.whatItDoes, null);
  assert.equal(part.texts.mn.whatItDoes, null);
  assert.equal(part.name.mn, "Товч");
  assert.deepEqual(part.sources.map((source) => source.url), ["https://violin.mn/blog02/"]);
});

test("all parts come in one answer, the same as asking for each part, with an ETag", async () => {
  const response = await call("/api/instruments/violin/parts", env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Cache-Control"), /max-age=3600/);
  const { parts } = await response.json();
  assert.equal(parts.length, 28);
  for (const id of ["bridge", "end-button", "soundpost"]) {
    const single = await (await call(`/api/instruments/violin/parts/${id}`, env)).json();
    assert.deepEqual(parts.find((part) => part.id === id), single);
  }
  const again = await call("/api/instruments/violin/parts", env, { "If-None-Match": response.headers.get("ETag") });
  assert.equal(again.status, 304);
  assert.equal(await again.text(), "");
});

test("rule: the piano's list of all parts never holds a violin part", async () => {
  const { parts } = await (await call("/api/instruments/piano/parts", env)).json();
  assert.deepEqual(parts.map((part) => part.id), ["hammer"]);
  assert.equal((await call("/api/instruments/banjo/parts", env)).status, 404);
});

test("rule: the violin never shows a piano part, and the piano never shows a violin part", async () => {
  assert.equal((await call("/api/instruments/piano/parts/hammer", env)).status, 200);
  const wrong = await call("/api/instruments/violin/parts/hammer", env);
  assert.equal(wrong.status, 404);
  assert.deepEqual(await wrong.json(), { error: "Not a part of the violin" });
  assert.equal((await call("/api/instruments/piano/parts/bridge", env)).status, 404);
  const piano = await (await call("/api/instruments/piano", env)).json();
  assert.deepEqual(piano.groups.flatMap((group) => group.parts.map((part) => part.id)), ["hammer"]);
});

test("rule: an unknown instrument or a badly written id shows nothing", async () => {
  assert.equal((await call("/api/instruments/banjo", env)).status, 404);
  assert.equal((await call("/api/instruments/banjo/parts/bridge", env)).status, 404);
  assert.equal((await call("/api/instruments/violin/parts/Bridge!", env)).status, 404);
  assert.equal((await call("/api/instruments/violin/parts/banjo", env)).status, 404);
});

test("rule: a source that is not https is never shown, even if it got into the database", async () => {
  sqlite.exec("PRAGMA ignore_check_constraints = ON;");
  sqlite.exec("INSERT INTO part_sources (instrument_id, part_id, position, title, url) VALUES ('violin', 'nut', 99, 'Old page', 'http://example.org');");
  sqlite.exec("PRAGMA ignore_check_constraints = OFF;");
  const part = await (await call("/api/instruments/violin/parts/nut", env)).json();
  assert.ok(part.sources.every((source) => source.url.startsWith("https://")));
});

test("text falls back to English when the Mongolian is still empty", () => {
  assert.equal(localText({ en: "Bridge", mn: "" }, "mn"), "Bridge");
  assert.equal(localText({ en: "Bridge", mn: "Гүүр" }, "mn"), "Гүүр");
  assert.equal(localText(undefined, "en"), "");
});
