// Instruments module: requests in, JSON out. The rules live in the service.
import { json, jsonWithTag } from "../../http.js";
import * as service from "./instruments.service.js";

// GET /api/instruments
export async function list({ env }) {
  return json({ instruments: await service.listInstruments(env.DB) }, { minutes: 5 });
}

// GET /api/instruments/:instrument  (groups with their parts)
export async function one({ env, params }) {
  return json(await service.getInstrument(env.DB, params.instrument), { minutes: 5 });
}

// GET /api/instruments/:instrument/parts  (every part with its texts and sources, with an ETag)
export async function parts({ request, env, params }) {
  return jsonWithTag(request, await service.getAllParts(env.DB, params.instrument), { minutes: 60 });
}

// GET /api/instruments/:instrument/parts/:part  (one part: names, texts, sources)
export async function part({ env, params }) {
  return json(await service.getPart(env.DB, params.instrument, params.part), { minutes: 5 });
}
