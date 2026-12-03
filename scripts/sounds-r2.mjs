// Uploads the recorded string sounds from db/sounds/ into the R2 media bucket.
// Each file is named after a sound's `file` in db/seed/<instrument>.json, without "sounds/"
// (for example db/sounds/string-g-pluck.mp3). Missing files are skipped: those strings keep their synthesized sound.
//   node scripts/sounds-r2.mjs            local bucket (npm run dev does this for you)
//   node scripts/sounds-r2.mjs --remote   the real Cloudflare bucket (only on purpose)
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { typeOf } from "../server/modules/play/play.service.js";
import { readInstruments, root, runWrangler } from "./db.mjs";

export const BUCKET = "soulkey-media";

// Which sounds have a file on this computer, and where.
export function soundFiles(sounds, dir = join(root, "db"), exists = existsSync) {
  return sounds.map((sound) => ({ ...sound, path: join(dir, sound.file) })).filter((sound) => exists(sound.path));
}

export async function uploadSounds({ remote = false } = {}) {
  const sounds = (await readInstruments()).flatMap((instrument) => instrument.sounds ?? []);
  const found = soundFiles(sounds);
  for (const { file, path } of found) {
    runWrangler(["r2", "object", "put", `${BUCKET}/${file}`, "--file", path, "--content-type", typeOf(file), remote ? "--remote" : "--local"], { quiet: !remote });
  }
  const where = remote ? "remote" : "local";
  console.log(`Sounds in the ${where} R2 bucket: ${found.length} of ${sounds.length} uploaded${found.length < sounds.length ? " (the rest stay synthesized)" : ""}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await uploadSounds({ remote: process.argv.includes("--remote") });
}
