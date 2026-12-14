// The database and its content (db/migrations, db/seed). PLAN.md, Source rules:
// every fact keeps its link and is checked against a second source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { seedSql } from "../scripts/db.mjs";
import { createTestDb, migration, violin } from "./helpers/test-db.js";
import evidence from "../db/seed/violin-evidence.json" with { type: "json" };

const FIELDS = { whatItDoes: 220, madeOf: 80, whereItSits: 160, funFact: 200 };
const PARTS = violin.groups.flatMap((group) => group.parts);
const filled = (text) => Object.keys(FIELDS).some((key) => text?.[key]);
const count = (sqlite, table) => sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test("every part has both languages with the four fields, and nothing else", () => {
  for (const part of PARTS) {
    for (const lang of ["en", "mn"]) {
      assert.deepEqual(Object.keys(part.texts[lang]).sort(), Object.keys(FIELDS).sort(), `${part.id} ${lang}`);
    }
    assert.ok(Array.isArray(part.sources), `${part.id} sources`);
  }
});

test("texts stay short enough for the panel", () => {
  for (const part of PARTS) {
    for (const lang of ["en", "mn"]) {
      for (const [key, max] of Object.entries(FIELDS)) {
        const value = part.texts[lang][key];
        if (value === null) continue;
        assert.equal(typeof value, "string", `${part.id} ${lang} ${key}`);
        assert.ok(value.trim().length > 0 && value.length <= max, `${part.id} ${lang} ${key} is ${value.length} characters (max ${max})`);
      }
    }
  }
});

test("a part with any text has at least two https sources from two different sites", () => {
  for (const part of PARTS) {
    for (const source of part.sources) {
      assert.ok(source.title?.trim(), `${part.id}: a source has no title`);
      assert.equal(new URL(source.url).protocol, "https:", `${part.id}: ${source.url}`);
    }
    if (!filled(part.texts.en) && !filled(part.texts.mn)) continue;
    const hosts = new Set(part.sources.map((source) => new URL(source.url).hostname.replace(/^www\./, "")));
    assert.ok(hosts.size >= 2, `${part.id} needs sources from two different sites`);
  }
});

test("Mongolian text exists exactly where the sourced English fact exists, so the two never disagree", () => {
  for (const part of PARTS) {
    for (const key of Object.keys(FIELDS)) {
      assert.equal(Boolean(part.texts.mn[key]), Boolean(part.texts.en[key]), `${part.id} ${key}`);
    }
  }
});

test("Mongolian names are Cyrillic or empty (never invented), and every filled one keeps its link", () => {
  const evidenceOf = new Map(evidence.parts.map((item) => [item.id, item.evidence]));
  for (const item of [violin, ...violin.groups, ...PARTS]) {
    assert.match(item.name.mn, /^[А-Яа-яЁёӨөҮү ]*$/u, `${item.id} name.mn`);
  }
  for (const part of PARTS) {
    if (!part.name.mn) continue;
    const quotes = evidenceOf.get(part.id).filter((entry) => entry.field === "name.mn");
    assert.ok(quotes.length && quotes.every((entry) => part.sources.some((source) => source.url === entry.url)), `${part.id}: name.mn needs its source`);
  }
});

test("every source is backed by a quote, and every filled English fact by quotes from two organisations", () => {
  const organisation = (url) => new URL(url).hostname.split(".").slice(-2).join(".");
  const evidenceOf = new Map(evidence.parts.map((item) => [item.id, item.evidence]));
  assert.deepEqual([...evidenceOf.keys()], PARTS.map((part) => part.id));
  for (const part of PARTS) {
    const quotes = evidenceOf.get(part.id);
    const sourceUrls = part.sources.map((source) => source.url);
    assert.equal(new Set(sourceUrls).size, sourceUrls.length, `${part.id}: a source is listed twice`);
    assert.deepEqual([...new Set(quotes.map((entry) => entry.url))].sort(), [...sourceUrls].sort(), `${part.id}: sources and quotes differ`);
    for (const key of Object.keys(FIELDS)) {
      const organisations = new Set(quotes.filter((entry) => entry.field === key).map((entry) => organisation(entry.url)));
      if (part.texts.en[key]) assert.ok(organisations.size >= 2, `${part.id} ${key} needs two organisations`);
      else assert.equal(organisations.size, 0, `${part.id} ${key} has quotes but no text`);
    }
  }
});

test("the open strings are the four string parts, lowest first, a fifth apart with A4 at 440 Hz", () => {
  const stringParts = PARTS.filter((part) => part.id.startsWith("string-")).map((part) => part.id);
  assert.deepEqual(violin.openStrings.map((string) => string.partId), stringParts);
  assert.deepEqual(violin.openStrings.map((string) => string.pitch), ["G3", "D4", "A4", "E5"]);
  const hz = violin.openStrings.map((string) => string.frequencyHz);
  assert.equal(hz[2], 440);
  for (let i = 1; i < hz.length; i += 1) {
    // An equal-tempered fifth is 2^(7/12), about 1.498.
    assert.ok(Math.abs(hz[i] / hz[i - 1] - 2 ** (7 / 12)) < 0.001, `${hz[i - 1]} to ${hz[i]} is not a fifth`);
  }
  assert.ok(violin.openStringSources.length >= 2);
});

test("there is a pluck and a bow recording slot for each open string, and filled credits keep a link and license", () => {
  for (const { partId } of violin.openStrings) {
    for (const technique of ["pluck", "bow"]) {
      const sound = violin.sounds.find((item) => item.partId === partId && item.technique === technique);
      assert.ok(sound, `${partId} ${technique}`);
      assert.equal(sound.id, `${partId}-${technique}`);
      assert.match(sound.file, /^sounds\/[a-z-]+\.(mp3|m4a|wav)$/);
    }
  }
  assert.equal(violin.sounds.length, 8);
  for (const { id, credit } of violin.sounds) {
    if (credit === null) continue;
    assert.ok(credit.title && credit.license, `${id} credit`);
    assert.match(credit.url, /^https:\/\//, `${id} credit url`);
  }
});

test("the seed loads into the tables, and loading it again neither fails nor duplicates", () => {
  const { sqlite } = createTestDb([violin]);
  sqlite.exec(seedSql(violin));
  assert.equal(count(sqlite, "instruments"), 1);
  assert.equal(count(sqlite, "part_groups"), violin.groups.length);
  assert.equal(count(sqlite, "parts"), 28);
  assert.equal(count(sqlite, "part_texts"), 28 * 2);
  assert.equal(count(sqlite, "open_strings"), 4);
  assert.equal(count(sqlite, "sounds"), 8);
  sqlite.close();
});

test("quotes inside texts survive the trip into SQL and back", () => {
  const sample = {
    id: "violin",
    name: { en: "Violin", mn: "" },
    groups: [{ id: "fittings", name: { en: "Fittings", mn: "" }, parts: [{
      id: "bridge",
      name: { en: "Bridge", mn: "" },
      texts: { en: { whatItDoes: "It's a part's job", madeOf: "Maple", whereItSits: null, funFact: null } },
      sources: [{ title: "A 'quoted' title", url: "https://example.org/a" }],
    }] }],
  };
  const { sqlite } = createTestDb([sample]);
  assert.equal(sqlite.prepare("SELECT what_it_does FROM part_texts WHERE part_id = 'bridge' AND lang = 'en'").get().what_it_does, "It's a part's job");
  assert.equal(sqlite.prepare("SELECT title FROM part_sources").get().title, "A 'quoted' title");
  sqlite.close();
});

test("the database itself refuses bad rows", () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(migration);
  sqlite.exec("INSERT INTO instruments (id, name_en) VALUES ('violin', 'Violin'), ('piano', 'Piano');");
  sqlite.exec("INSERT INTO part_groups (instrument_id, id, position, name_en) VALUES ('violin', 'body', 0, 'Body'), ('piano', 'action', 0, 'Action');");
  const refuses = (sql, why) => assert.throws(() => sqlite.exec(sql), undefined, why);

  // A part can only sit in a group of its OWN instrument.
  refuses("INSERT INTO parts (instrument_id, id, group_id, position, name_en) VALUES ('violin', 'hammer', 'action', 0, 'Hammer');", "violin part in a piano group");
  refuses("INSERT INTO parts (instrument_id, id, group_id, position, name_en) VALUES ('violin', 'top', 'body', 0, '');", "part with no English name");
  sqlite.exec("INSERT INTO parts (instrument_id, id, group_id, position, name_en) VALUES ('violin', 'top', 'body', 0, 'Top');");
  refuses("INSERT INTO part_texts (instrument_id, part_id, lang) VALUES ('violin', 'top', 'fr');", "a language other than en and mn");
  refuses("INSERT INTO part_texts (instrument_id, part_id, lang) VALUES ('piano', 'top', 'en');", "texts for a part the piano does not have");
  refuses("INSERT INTO part_sources (instrument_id, part_id, position, title, url) VALUES ('violin', 'top', 0, 'Old', 'http://example.org');", "a source that is not https");
  refuses("INSERT INTO open_strings (instrument_id, part_id, position, note, pitch, frequency_hz) VALUES ('violin', 'top', 0, 'G', 'G3', 0);", "a string with no pitch");
  refuses("INSERT INTO sounds (instrument_id, id, part_id, technique, file) VALUES ('violin', 'top-strum', 'top', 'strum', 'sounds/x.mp3');", "an unknown technique");
  sqlite.close();
});
