// The only file of this module that talks to D1. Plain SQL, no rules: the service decides what is shown.
// Every query names the instrument, so rows of another instrument can never come back.

export async function findInstruments(db) {
  const { results } = await db.prepare("SELECT id, name_en, name_mn FROM instruments ORDER BY id").all();
  return results;
}

export function findInstrument(db, instrumentId) {
  return db.prepare("SELECT id, name_en, name_mn FROM instruments WHERE id = ?").bind(instrumentId).first();
}

export async function findGroupsAndParts(db, instrumentId) {
  const [groups, parts] = await db.batch([
    db.prepare("SELECT id, name_en, name_mn FROM part_groups WHERE instrument_id = ? ORDER BY position").bind(instrumentId),
    db.prepare("SELECT id, group_id, name_en, name_mn FROM parts WHERE instrument_id = ? ORDER BY position").bind(instrumentId),
  ]);
  return { groups: groups.results, parts: parts.results };
}

// Every part of one instrument with all its texts and sources, in three queries (not three per part).
export async function findAllParts(db, instrumentId) {
  const [parts, texts, sources] = await db.batch([
    db.prepare("SELECT id, group_id, name_en, name_mn FROM parts WHERE instrument_id = ? ORDER BY position").bind(instrumentId),
    db.prepare("SELECT part_id, lang, what_it_does, made_of, where_it_sits, fun_fact FROM part_texts WHERE instrument_id = ?").bind(instrumentId),
    db.prepare("SELECT part_id, title, url FROM part_sources WHERE instrument_id = ? ORDER BY part_id, position").bind(instrumentId),
  ]);
  return { parts: parts.results, texts: texts.results, sources: sources.results };
}

export async function findPart(db, instrumentId, partId) {
  const [part, texts, sources] = await db.batch([
    db.prepare("SELECT id, group_id, name_en, name_mn FROM parts WHERE instrument_id = ? AND id = ?").bind(instrumentId, partId),
    db.prepare("SELECT lang, what_it_does, made_of, where_it_sits, fun_fact FROM part_texts WHERE instrument_id = ? AND part_id = ?").bind(instrumentId, partId),
    db.prepare("SELECT title, url FROM part_sources WHERE instrument_id = ? AND part_id = ? ORDER BY position").bind(instrumentId, partId),
  ]);
  return { part: part.results[0] ?? null, texts: texts.results, sources: sources.results };
}
