// Writes tests/fixtures/hall-echo-reference.txt: the hall echo settings and some sample values
// from the JavaScript builder. The JS test and the Rust test (echo-rs/tests/reference.rs) both
// compare their builder with this file, which proves the two give the same echo.
// Run again after changing HALL_ECHO: `node scripts/echo-fixture.mjs`.
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HALL_ECHO, buildHallEcho, echoSize } from "../frontend-pages/public/js/audio/echo-recipe.js";

export const FIXTURE_RATE = 48000;

export function fixtureText(settings = HALL_ECHO, sampleRate = FIXTURE_RATE) {
  const { left, right } = buildHallEcho(sampleRate, settings);
  const { total, start } = echoSize(sampleRate, settings);
  const picks = [0, start - 1, start, start + 1, start + 2, start + 40, 4800, 24000, 48000, 96000, total - 1];
  return [
    "# Hall echo reference, made by `node scripts/echo-fixture.mjs` from js/audio/echo-recipe.js.",
    "# Settings (name value), then samples (index left right).",
    `sampleRate ${sampleRate}`,
    ...Object.entries(settings).map(([name, value]) => `${name} ${value}`),
    `total ${total}`,
    ...picks.map((i) => `${i} ${left[i]} ${right[i]}`),
    "",
  ].join("\n");
}

export const FIXTURE_FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "tests", "fixtures", "hall-echo-reference.txt");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile(FIXTURE_FILE, fixtureText());
  console.log(`Wrote ${FIXTURE_FILE}`);
}
