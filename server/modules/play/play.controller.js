// Play module: requests in, JSON (or a recording) out. The rules live in the service.
import { json } from "../../http.js";
import * as service from "./play.service.js";

// GET /api/instruments/:instrument/strings  (the open strings, in keyboard order)
export async function strings({ env, params }) {
  return json(await service.getOpenStrings(env.DB, params.instrument), { minutes: 5 });
}

// GET /api/instruments/:instrument/sounds  (short cache: a new upload shows up within a minute)
export async function sounds({ env, params }) {
  return json(await service.getSounds(env.DB, env.MEDIA, params.instrument), { minutes: 1 });
}

// GET /api/instruments/:instrument/sounds/:sound  (the recording itself, streamed from R2)
export async function sound({ request, env, params }) {
  const { file, object } = await service.openSound(env.DB, env.MEDIA, params.instrument, params.sound, request.headers);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  if (!headers.has("Content-Type")) headers.set("Content-Type", service.typeOf(file));
  headers.set("Cache-Control", "public, max-age=86400"); // a recording only changes with a new upload, and the ETag catches that
  if (!object.body) return new Response(null, { status: 304, headers }); // the browser's copy is current
  return new Response(object.body, { headers });
}
