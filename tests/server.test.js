// The monolith: one Worker answers the API and hands every other address to the site's files.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../server/index.js";
import { call, createTestDb } from "./helpers/test-db.js";

test("health answers as JSON", async () => {
  const response = await call("/api/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "soulkey" });
});

test("the site and the API share one address, so no CORS headers are needed", async () => {
  const response = await call("/api/health", {}, { Origin: "https://evil.example" });
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("every address outside /api/ is a file from public/", async () => {
  const asked = [];
  const ASSETS = { fetch: async (request) => { asked.push(new URL(request.url).pathname); return new Response("<!doctype html>"); } };
  const response = await call("/index.html", { ASSETS });
  assert.equal(await response.text(), "<!doctype html>");
  assert.deepEqual(asked, ["/index.html"]);
});

test("unknown API routes are a 404", async () => {
  assert.equal((await call("/api/nope")).status, 404);
  assert.equal((await call("/api/instruments/violin/nope")).status, 404);
});

test("a database failure is a 500 with a short message", async () => {
  const broken = { prepare: () => { throw new Error("D1 is down"); }, batch: async () => { throw new Error("D1 is down"); } };
  const response = await call("/api/instruments/violin", { DB: broken });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Server error" });
});

test("the API only answers GET", async () => {
  const { db } = createTestDb();
  const response = await worker.fetch(new Request("http://soulkey/api/instruments", { method: "POST" }), { DB: db });
  assert.equal(response.status, 404);
});
