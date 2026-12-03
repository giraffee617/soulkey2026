// The rules for Play mode: the open strings and their recordings.
// A string needs a note and a pitch above 0 Hz; a sound needs a known technique (pluck or bow).
import { NotFound } from "../../http.js";
import { isId, isOpenString, isSound, isSource } from "../../rules.js";
import { requireInstrument } from "../instruments/instruments.service.js";
import * as repository from "./play.repository.js";

// Used when an upload forgot its content type. mp3, m4a and wav play in every browser;
// ogg and webm do not play in older Safari, so prefer mp3 or m4a.
const TYPES = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm" };
export const typeOf = (file) => TYPES[file.split(".").pop().toLowerCase()] ?? "application/octet-stream";

const creditOf = (row) => (row.credit_title ? { title: row.credit_title, url: row.credit_url, license: row.credit_license } : null);

export async function getOpenStrings(db, instrumentId) {
  await requireInstrument(db, instrumentId);
  const { strings, sources } = await repository.findOpenStrings(db, instrumentId);
  return {
    strings: strings.filter(isOpenString).map((row) => ({ partId: row.part_id, note: row.note, pitch: row.pitch, frequencyHz: row.frequency_hz })),
    sources: sources.filter(isSource).map(({ title, url }) => ({ title, url })),
  };
}

// `url` is set only for recordings already in the bucket; the site synthesizes the rest.
export async function getSounds(db, bucket, instrumentId) {
  await requireInstrument(db, instrumentId);
  const [rows, files] = await Promise.all([
    repository.findSounds(db, instrumentId),
    bucket ? repository.listFiles(bucket, "sounds/") : new Set(),
  ]);
  return {
    sounds: rows.filter(isSound).map((row) => ({
      id: row.id,
      partId: row.part_id,
      technique: row.technique,
      url: files.has(row.file) ? `/api/instruments/${instrumentId}/sounds/${row.id}` : null,
      credit: creditOf(row),
    })),
  };
}

// One recording. The sound must belong to this instrument before the bucket is even asked.
export async function openSound(db, bucket, instrumentId, soundId, headers) {
  await requireInstrument(db, instrumentId);
  const row = isId(soundId) ? await repository.findSound(db, instrumentId, soundId) : null;
  if (!isSound(row)) throw new NotFound("Unknown sound");
  const object = bucket ? await repository.getFile(bucket, row.file, headers) : null;
  if (!object) throw new NotFound("Sound not uploaded yet");
  return { file: row.file, object };
}
