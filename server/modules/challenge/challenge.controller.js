// Challenge routes. The halls themselves are Durable Objects (challenge-hall.js), one per code.
import { json, NotFound } from "../../http.js";
import * as service from "./challenge.service.js";

const hallOf = (env, code) => env.HALLS.get(env.HALLS.idFromName(code));

// POST /api/challenge/halls  -> { code }   a new hall with 10 fresh questions
export async function create({ env }) {
  const questions = await service.questionsFor(env.DB);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = service.newCode();
    const opened = await hallOf(env, code).fetch("http://hall/open", { method: "POST", body: JSON.stringify({ code, questions }) });
    if (opened.ok) return json({ code }, { status: 201 });
  }
  return json({ error: "No free hall code, try again" }, { status: 503 });
}

// GET /api/challenge/halls/:code  -> { exists, phase, players }   checked before joining
export async function info({ env, params }) {
  if (!service.isCode(params.code)) throw new NotFound("Not a hall code");
  const answer = await hallOf(env, params.code).fetch("http://hall/info");
  return json(await answer.json());
}

// GET /api/challenge/halls/:code/socket?player=&nickname=   the live connection (WebSocket)
export async function socket({ request, env, params }) {
  const url = new URL(request.url);
  if (!service.isCode(params.code) || !service.isPlayerId(url.searchParams.get("player"))) throw new NotFound("Not a hall or player");
  if (request.headers.get("Upgrade") !== "websocket") return json({ error: "WebSocket only" }, { status: 426 });
  const inner = new URL("http://hall/socket");
  inner.search = url.search;
  return hallOf(env, params.code).fetch(new Request(inner, request));
}
