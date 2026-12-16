// A real SQLite database in memory, shaped like Cloudflare's D1 binding (prepare, bind, all, first, batch).
// The tests run the same migration, the same seed and the same SQL as the live site.
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import worker from "../../server/index.js";
import { seedSql, challengeSql } from "../../scripts/db.mjs";
import violin from "../../db/seed/violin.json" with { type: "json" };
import challengeBank from "../../db/seed/challenge/bank.json" with { type: "json" };

export { violin };
export const migration = await readFile(new URL("../../db/migrations/0001_instruments.sql", import.meta.url), "utf8");
const challengeMigration = await readFile(new URL("../../db/migrations/0002_challenge.sql", import.meta.url), "utf8");

// A second, tiny instrument, to prove the violin never shows another instrument's parts.
export const piano = {
  id: "piano",
  name: { en: "Piano", mn: "" },
  groups: [{ id: "action", name: { en: "Action", mn: "" }, parts: [{ id: "hammer", name: { en: "Hammer", mn: "" }, sources: [] }] }],
};

export function asD1(sqlite) {
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
  });
  return { prepare: (sql) => statement(sql), batch: (list) => Promise.all(list.map((item) => item.all())) };
}

export function createTestDb(instruments = [violin, piano]) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;"); // D1 always checks foreign keys
  sqlite.exec(migration);
  sqlite.exec(challengeMigration);
  instruments.forEach((instrument) => sqlite.exec(seedSql(instrument)));
  sqlite.exec(challengeSql(challengeBank));
  return { sqlite, db: asD1(sqlite) };
}

// Asks the Worker, the same way a browser would.
export function call(path, env = {}, headers = {}) {
  return worker.fetch(new Request(`http://soulkey${path}`, { headers }), env);
}
