-- Challenge mode: the question bank (db/seed/challenge/bank.json).
-- Live games themselves are not here: each hall lives in its own Durable Object while it is played.

CREATE TABLE IF NOT EXISTS challenge_notes (
  id TEXT PRIMARY KEY,            -- G3, A3 ... A5
  letter TEXT NOT NULL CHECK (letter IN ('C', 'D', 'E', 'F', 'G', 'A', 'B')),
  solfege_mn TEXT NOT NULL,       -- До, Ре, Ми ...
  step INTEGER NOT NULL           -- place on the treble staff: 0 is the bottom line (E4)
);

CREATE TABLE IF NOT EXISTS challenge_composers (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_mn TEXT NOT NULL,
  image TEXT                      -- a public domain portrait under public/media/composers/, or NULL
);

CREATE TABLE IF NOT EXISTS challenge_works (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  composer_id TEXT NOT NULL REFERENCES challenge_composers(id)
);
