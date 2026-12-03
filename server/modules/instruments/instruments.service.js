// The rules for instruments, groups and parts. If a rule fails, nothing is shown (a 404).
import { NotFound } from "../../http.js";
import { LANGS, isId, isNamed, isSource, nameOf } from "../../rules.js";
import * as repository from "./instruments.repository.js";

const toText = (row) => ({
  whatItDoes: row?.what_it_does ?? null,
  madeOf: row?.made_of ?? null,
  whereItSits: row?.where_it_sits ?? null,
  funFact: row?.fun_fact ?? null,
});

export async function listInstruments(db) {
  const rows = await repository.findInstruments(db);
  return rows.filter(isNamed).map((row) => ({ id: row.id, name: nameOf(row) }));
}

// Rule 1: the instrument must exist. Every module checks this first.
export async function requireInstrument(db, instrumentId) {
  const row = isId(instrumentId) ? await repository.findInstrument(db, instrumentId) : null;
  if (!isNamed(row)) throw new NotFound("Unknown instrument");
  return row;
}

// The instrument with its groups, each group holding its own parts (Body > Top, Back, Ribs...).
export async function getInstrument(db, instrumentId) {
  const instrument = await requireInstrument(db, instrumentId);
  const { groups, parts } = await repository.findGroupsAndParts(db, instrumentId);
  return {
    id: instrument.id,
    name: nameOf(instrument),
    groups: groups.filter(isNamed).map((group) => ({
      id: group.id,
      name: nameOf(group),
      parts: parts.filter((part) => part.group_id === group.id && isNamed(part)).map((part) => ({ id: part.id, name: nameOf(part) })),
    })),
  };
}

// Rule 2: a part is shown only under its own instrument, so a piano part asked for under the violin is a 404.
// Rule 3: only English and Mongolian texts, and only https sources, are shown.
export async function getPart(db, instrumentId, partId) {
  await requireInstrument(db, instrumentId);
  const found = isId(partId) ? await repository.findPart(db, instrumentId, partId) : null;
  if (!isNamed(found?.part)) throw new NotFound(`Not a part of the ${instrumentId}`);
  const { part, texts, sources } = found;
  return {
    id: part.id,
    group: part.group_id,
    name: nameOf(part),
    texts: Object.fromEntries(LANGS.map((lang) => [lang, toText(texts.find((row) => row.lang === lang))])),
    sources: sources.filter(isSource).map(({ title, url }) => ({ title, url })),
  };
}
