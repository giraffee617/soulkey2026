// Uploads the recorded string sounds from api-worker/sounds/ into the R2 media bucket.
// Each file is named after its key in api-worker/content/sounds.json (for example
// sounds/string-g-pluck.mp3). Missing files are skipped: those strings keep their synthesized sound.
//   node scripts/sounds-r2.mjs            local bucket (used by npm run dev)
//   node scripts/sounds-r2.mjs --remote   the real Cloudflare bucket (only on purpose)
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SOUNDS, typeOf } from "../api-worker/src/sounds.js";
import { apiDir, runWrangler } from "./seed-sql.mjs";

export const BUCKET = "soulkey-media";

// Which sounds have a file on this computer, and where.
export function soundFiles(dir = apiDir, exists = existsSync) {
  return SOUNDS.map((sound) => ({ ...sound, file: join(dir, sound.key) })).filter((sound) => exists(sound.file));
}

export function uploadSounds({ remote = false } = {}) {
  const found = soundFiles();
  for (const { key, file } of found) {
    runWrangler(["r2", "object", "put", `${BUCKET}/${key}`, "--file", file, "--content-type", typeOf(key), remote ? "--remote" : "--local"], { quiet: !remote });
  }
  const where = remote ? "remote" : "local";
  console.log(`Sounds in the ${where} R2 bucket: ${found.length} of ${SOUNDS.length} uploaded${found.length < SOUNDS.length ? " (the rest stay synthesized)" : ""}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  uploadSounds({ remote: process.argv.includes("--remote") });
}
