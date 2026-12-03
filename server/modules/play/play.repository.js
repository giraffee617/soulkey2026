// The only file of this module that reads storage: D1 for the strings and sounds,
// and the R2 media bucket for the recordings themselves. No rules here.

export async function findOpenStrings(db, instrumentId) {
  const [strings, sources] = await db.batch([
    db.prepare("SELECT part_id, note, pitch, frequency_hz FROM open_strings WHERE instrument_id = ? ORDER BY position").bind(instrumentId),
    db.prepare("SELECT title, url FROM open_string_sources WHERE instrument_id = ? ORDER BY position").bind(instrumentId),
  ]);
  return { strings: strings.results, sources: sources.results };
}

const SOUND_COLUMNS = "id, part_id, technique, file, credit_title, credit_url, credit_license";

export async function findSounds(db, instrumentId) {
  const { results } = await db.prepare(`SELECT ${SOUND_COLUMNS} FROM sounds WHERE instrument_id = ? ORDER BY part_id, technique`).bind(instrumentId).all();
  return results;
}

export function findSound(db, instrumentId, soundId) {
  return db.prepare(`SELECT ${SOUND_COLUMNS} FROM sounds WHERE instrument_id = ? AND id = ?`).bind(instrumentId, soundId).first();
}

// The file names in the bucket under a prefix. One list call covers every sound (there are only a few).
export async function listFiles(bucket, prefix) {
  const files = new Set();
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor });
    page.objects.forEach((object) => files.add(object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return files;
}

// onlyIf: if the browser already has this version (If-None-Match), R2 skips the body.
export function getFile(bucket, key, headers) {
  return bucket.get(key, { onlyIf: headers });
}
