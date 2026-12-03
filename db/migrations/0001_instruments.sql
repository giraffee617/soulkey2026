-- Soul Key database (Cloudflare D1). One instrument has groups, a group has parts,
-- and a part has texts and sources. Every table after `instruments` carries instrument_id,
-- and the foreign keys use it, so a part can only point at a group of the SAME instrument
-- (a piano part can never sit in a violin group).
-- The CHECKs are the database's own rules: bad rows are refused when the seed loads.

-- The first version kept only texts and sources (no instruments). Start clean.
DROP TABLE IF EXISTS sounds;
DROP TABLE IF EXISTS open_strings;
DROP TABLE IF EXISTS open_string_sources;
DROP TABLE IF EXISTS part_sources;
DROP TABLE IF EXISTS part_texts;
DROP TABLE IF EXISTS parts;
DROP TABLE IF EXISTS part_groups;
DROP TABLE IF EXISTS instruments;

-- instruments module: instrument, groups, parts, texts, sources

CREATE TABLE instruments (
  id TEXT PRIMARY KEY CHECK (id GLOB '[a-z]*'),
  name_en TEXT NOT NULL CHECK (name_en <> ''),
  name_mn TEXT NOT NULL DEFAULT ''
);

CREATE TABLE part_groups (
  instrument_id TEXT NOT NULL REFERENCES instruments (id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  position INTEGER NOT NULL,
  name_en TEXT NOT NULL CHECK (name_en <> ''),
  name_mn TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (instrument_id, id)
);

CREATE TABLE parts (
  instrument_id TEXT NOT NULL,
  id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  name_en TEXT NOT NULL CHECK (name_en <> ''),
  name_mn TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (instrument_id, id),
  FOREIGN KEY (instrument_id, group_id) REFERENCES part_groups (instrument_id, id) ON DELETE CASCADE
);

-- One row per part and language. NULL means "not written yet".
CREATE TABLE part_texts (
  instrument_id TEXT NOT NULL,
  part_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'mn')),
  what_it_does TEXT,
  made_of TEXT,
  where_it_sits TEXT,
  fun_fact TEXT,
  PRIMARY KEY (instrument_id, part_id, lang),
  FOREIGN KEY (instrument_id, part_id) REFERENCES parts (instrument_id, id) ON DELETE CASCADE
);

-- Every fact keeps its link (PLAN.md, Source rules). Only https links are allowed.
CREATE TABLE part_sources (
  instrument_id TEXT NOT NULL,
  part_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  title TEXT NOT NULL CHECK (title <> ''),
  url TEXT NOT NULL CHECK (url LIKE 'https://%'),
  PRIMARY KEY (instrument_id, part_id, position),
  FOREIGN KEY (instrument_id, part_id) REFERENCES parts (instrument_id, id) ON DELETE CASCADE
);

-- play module: the open strings and their recorded sounds

CREATE TABLE open_strings (
  instrument_id TEXT NOT NULL,
  part_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  note TEXT NOT NULL CHECK (note <> ''),
  pitch TEXT NOT NULL CHECK (pitch <> ''),
  frequency_hz REAL NOT NULL CHECK (frequency_hz > 0),
  PRIMARY KEY (instrument_id, part_id),
  FOREIGN KEY (instrument_id, part_id) REFERENCES parts (instrument_id, id) ON DELETE CASCADE
);

CREATE TABLE open_string_sources (
  instrument_id TEXT NOT NULL REFERENCES instruments (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL CHECK (title <> ''),
  url TEXT NOT NULL CHECK (url LIKE 'https://%'),
  PRIMARY KEY (instrument_id, position)
);

-- `file` is the recording's key in the R2 media bucket. Credit fields stay NULL until filled in.
CREATE TABLE sounds (
  instrument_id TEXT NOT NULL,
  id TEXT NOT NULL,
  part_id TEXT NOT NULL,
  technique TEXT NOT NULL CHECK (technique IN ('pluck', 'bow')),
  file TEXT NOT NULL CHECK (file LIKE 'sounds/%'),
  credit_title TEXT,
  credit_url TEXT CHECK (credit_url IS NULL OR credit_url LIKE 'https://%'),
  credit_license TEXT,
  PRIMARY KEY (instrument_id, id),
  FOREIGN KEY (instrument_id, part_id) REFERENCES parts (instrument_id, id) ON DELETE CASCADE
);
