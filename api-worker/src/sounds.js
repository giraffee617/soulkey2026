// Recorded string sounds, kept in the R2 media bucket (PLAN.md week 2: "sounds in R2").
//   GET /api/sounds      the list from content/sounds.json; `url` is set only for sounds already in R2
//   GET /api/sounds/:id  the recording itself, streamed from R2
// A sound that is not uploaded yet has `url: null`, and the site keeps its synthesized stand-in.
import soundList from "../content/sounds.json" with { type: "json" };

export const SOUNDS = soundList.sounds;
const PREFIX = "sounds/";

// Used when an upload forgot its content type. mp3, m4a and wav play in every browser;
// ogg and webm do not play in older Safari, so prefer mp3 or m4a.
const TYPES = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm" };
export const typeOf = (key) => TYPES[key.split(".").pop().toLowerCase()] ?? "application/octet-stream";

const notFound = (error) => Response.json({ error }, { status: 404 });

// Which keys are in the bucket. One list call covers every sound (there are only a few).
async function uploadedKeys(bucket) {
  if (!bucket) return new Set(); // no bucket bound yet: every sound stays synthesized
  const keys = new Set();
  let cursor;
  do {
    const page = await bucket.list({ prefix: PREFIX, cursor });
    page.objects.forEach((object) => keys.add(object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys;
}

export async function getSoundList(env) {
  const keys = await uploadedKeys(env.MEDIA);
  const sounds = SOUNDS.map(({ id, partId, technique, key, credit }) => ({
    id,
    partId,
    technique,
    url: keys.has(key) ? `/api/sounds/${id}` : null,
    credit: credit ?? null,
  }));
  // Short cache: a new upload should show up within a minute.
  return Response.json({ version: soundList.version, sounds }, { headers: { "Cache-Control": "public, max-age=60" } });
}

export async function getSound(id, env, request) {
  const sound = SOUNDS.find((item) => item.id === id);
  if (!sound) return notFound("Unknown sound");
  if (!env.MEDIA) return notFound("Sound not uploaded yet");

  // onlyIf: if the browser already has this version (If-None-Match), R2 skips the body.
  const object = await env.MEDIA.get(sound.key, { onlyIf: request.headers });
  if (!object) return notFound("Sound not uploaded yet");

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  if (!headers.has("Content-Type")) headers.set("Content-Type", typeOf(sound.key));
  // A recording only changes with a new upload, and the ETag catches that.
  headers.set("Cache-Control", "public, max-age=86400");

  if (!("body" in object) || !object.body) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}
