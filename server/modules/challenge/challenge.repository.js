// The Challenge question bank in D1. The only Challenge file that talks to the database.
export async function findBank(db) {
  const [notes, composers, works] = await db.batch([
    db.prepare("SELECT id, letter, solfege_mn, step FROM challenge_notes ORDER BY step"),
    db.prepare("SELECT id, name_en, name_mn, image FROM challenge_composers ORDER BY id"),
    db.prepare("SELECT id, title, composer_id FROM challenge_works ORDER BY id"),
  ]);
  return { notes: notes.results, composers: composers.results, works: works.results };
}
