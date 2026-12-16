// Builds the D1 database: creates the tables (db/migrations), then loads every instrument
// in db/seed/ (one JSON file per instrument, for example violin.json). Safe to run again:
// each instrument's old rows are deleted before its new rows go in.
//   node scripts/db.mjs            local database (npm run dev does this for you)
//   node scripts/db.mjs --remote   the real Cloudflare database (only on purpose)
import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedDir = join(root, "db", "seed");
const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const LANGS = ["en", "mn"];

// SQL text literal: NULL for missing values, single quotes doubled inside.
const literal = (value) => (value === null || value === undefined ? "NULL" : typeof value === "number" ? String(value) : `'${String(value).replaceAll("'", "''")}'`);
const insert = (table, row) => `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(literal).join(", ")});`;

// Children first, so the foreign keys never point at a missing row.
const TABLES = ["sounds", "open_string_sources", "open_strings", "part_sources", "part_texts", "parts", "part_groups", "instruments"];

export function seedSql(instrument) {
  const instrument_id = instrument.id;
  const lines = TABLES.map((table) => `DELETE FROM ${table} WHERE ${table === "instruments" ? "id" : "instrument_id"} = ${literal(instrument_id)};`);
  lines.push(insert("instruments", { id: instrument_id, name_en: instrument.name.en, name_mn: instrument.name.mn }));

  instrument.groups.forEach((group, groupPosition) => {
    lines.push(insert("part_groups", { instrument_id, id: group.id, position: groupPosition, name_en: group.name.en, name_mn: group.name.mn }));
    group.parts.forEach((part, position) => {
      lines.push(insert("parts", { instrument_id, id: part.id, group_id: group.id, position, name_en: part.name.en, name_mn: part.name.mn }));
      for (const lang of LANGS) {
        const text = part.texts?.[lang] ?? {};
        lines.push(insert("part_texts", { instrument_id, part_id: part.id, lang, what_it_does: text.whatItDoes, made_of: text.madeOf, where_it_sits: text.whereItSits, fun_fact: text.funFact }));
      }
      (part.sources ?? []).forEach((source, sourcePosition) => {
        lines.push(insert("part_sources", { instrument_id, part_id: part.id, position: sourcePosition, title: source.title, url: source.url }));
      });
    });
  });

  (instrument.openStrings ?? []).forEach((string, position) => {
    lines.push(insert("open_strings", { instrument_id, part_id: string.partId, position, note: string.note, pitch: string.pitch, frequency_hz: string.frequencyHz }));
  });
  (instrument.openStringSources ?? []).forEach((source, position) => {
    lines.push(insert("open_string_sources", { instrument_id, position, title: source.title, url: source.url }));
  });
  for (const sound of instrument.sounds ?? []) {
    const credit = sound.credit ?? {};
    lines.push(insert("sounds", { instrument_id, id: sound.id, part_id: sound.partId, technique: sound.technique, file: sound.file, credit_title: credit.title, credit_url: credit.url, credit_license: credit.license }));
  }
  return `${lines.join("\n")}\n`;
}

// The Challenge question bank (db/seed/challenge/bank.json): notes, composers and their works.
// Replaced whole each time; works first, because they point at composers.
export function challengeSql(bank) {
  const lines = ["DELETE FROM challenge_works;", "DELETE FROM challenge_composers;", "DELETE FROM challenge_notes;"];
  for (const note of bank.notes) lines.push(insert("challenge_notes", { id: note.id, letter: note.letter, solfege_mn: note.solfegeMn, step: note.step }));
  for (const composer of bank.composers) lines.push(insert("challenge_composers", { id: composer.id, name_en: composer.name.en, name_mn: composer.name.mn, image: composer.image }));
  for (const work of bank.works) lines.push(insert("challenge_works", { id: work.id, title: work.title, composer_id: work.composer }));
  return `${lines.join("\n")}\n`;
}

export async function readChallengeBank() {
  return JSON.parse(await readFile(join(seedDir, "challenge", "bank.json"), "utf8"));
}

// Every instrument file in db/seed/ (the evidence notes are not data).
export async function readInstruments() {
  const files = (await readdir(seedDir)).filter((name) => name.endsWith(".json") && !name.endsWith("-evidence.json")).sort();
  return Promise.all(files.map(async (name) => JSON.parse(await readFile(join(seedDir, name), "utf8"))));
}

// Runs wrangler from the project root (where wrangler.jsonc lives) and stops on failure.
// Quiet mode hides wrangler's long output unless something goes wrong.
export function runWrangler(args, { quiet = false } = {}) {
  const result = spawnSync(process.execPath, [wrangler, ...args], { cwd: root, stdio: quiet ? "pipe" : "inherit", encoding: "utf8" });
  if (result.status !== 0) {
    if (quiet) console.error(result.stdout, result.stderr);
    throw new Error(`wrangler ${args.join(" ")} failed`);
  }
}

export async function buildDatabase({ remote = false } = {}) {
  const where = remote ? "--remote" : "--local";
  runWrangler(["d1", "migrations", "apply", "soulkey-db", where], { quiet: !remote });

  const instruments = await readInstruments();
  const outDir = join(root, ".wrangler", "seed");
  await mkdir(outDir, { recursive: true });
  const file = join(outDir, "seed.sql");
  await writeFile(file, instruments.map(seedSql).join("") + challengeSql(await readChallengeBank()));
  runWrangler(["d1", "execute", "soulkey-db", where, "--file", file, "--yes"], { quiet: !remote });
  console.log(`D1 ${remote ? "remote" : "local"} database ready: ${instruments.map((item) => item.id).join(", ")}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildDatabase({ remote: process.argv.includes("--remote") });
}
