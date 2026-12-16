// One live Challenge hall = one Durable Object (Cloudflare keeps exactly one copy of it in the
// world, so every player of a hall talks to the same place). It holds the players' WebSockets
// with the hibernation API: between messages the object can sleep and costs nothing, and
// Cloudflare keeps the connections open. The clock (end of a question, end of a reveal) is an alarm.
//
// It does no game logic itself: hall-game.js decides, this file stores and sends.
import { newHall, join, leave, start, answer, tick, nextWake, view } from "./hall-game.js";
import { createHallStore } from "./hall.repository.js";

const LOBBY_LIFE_MS = 2 * 60 * 60 * 1000; // an unused hall is cleared after 2 hours
const AFTER_GAME_MS = 15 * 60 * 1000; // a finished hall stays 15 minutes for the podium

const answerJson = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

export class ChallengeHall {
  constructor(ctx) {
    this.ctx = ctx;
    this.store = createHallStore(ctx.storage);
  }

  // The Worker talks to the hall with three internal requests:
  //   POST /open    {code, questions}  claim this hall for a new game (409 if it is in use)
  //   GET  /info                       is it there, which phase, how many players
  //   GET  /socket?player=&nickname=   a player's WebSocket
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/open") return this.open(await request.json());
    if (url.pathname === "/info") return this.info();
    if (url.pathname === "/socket") return this.connect(request, url.searchParams);
    return answerJson({ error: "Not found" }, 404);
  }

  async open({ code, questions }) {
    const existing = await this.store.load();
    if (existing && !this.expired(existing, Date.now())) return answerJson({ error: "in use" }, 409);
    const state = newHall(code, questions, Date.now());
    await this.store.save(state);
    await this.store.wakeAt(Date.now() + LOBBY_LIFE_MS);
    return answerJson({ code });
  }

  async info() {
    const state = await this.store.load();
    if (!state || this.expired(state, Date.now())) return answerJson({ exists: false });
    return answerJson({ exists: true, phase: state.phase, players: state.players.filter((player) => player.connected).length });
  }

  async connect(request, params) {
    if (request.headers.get("Upgrade") !== "websocket") return answerJson({ error: "WebSocket only" }, 426);
    const [client, server] = Object.values(new WebSocketPair());
    const playerId = params.get("player");
    const state = await this.store.load();
    this.ctx.acceptWebSocket(server, [playerId]);
    const joined = state && !this.expired(state, Date.now())
      ? join(state, { playerId, nickname: params.get("nickname") })
      : { ok: false, error: "noHall" };
    if (!joined.ok) {
      server.send(JSON.stringify({ type: "error", error: joined.error }));
      server.close(4000, joined.error);
      return new Response(null, { status: 101, webSocket: client });
    }
    // A player who reconnects keeps only the newest connection.
    for (const old of this.ctx.getWebSockets(playerId)) if (old !== server) old.close(4001, "replaced");
    await this.commit(state);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const [playerId] = this.ctx.getTags(socket);
    const state = await this.store.load();
    if (!state) return;
    let event;
    try {
      event = JSON.parse(message);
    } catch {
      return;
    }
    const now = Date.now();
    if (event.type === "start") {
      const started = start(state, playerId, now);
      if (!started.ok) return socket.send(JSON.stringify({ type: "error", error: started.error }));
    } else if (event.type === "answer") {
      if (!answer(state, playerId, event.choice, now).ok) return;
    } else return;
    await this.commit(state);
  }

  async webSocketClose(socket) {
    const [playerId] = this.ctx.getTags(socket);
    if (this.ctx.getWebSockets(playerId).some((other) => other !== socket)) return; // a newer connection is still there
    const state = await this.store.load();
    if (!state) return;
    leave(state, playerId, Date.now());
    await this.commit(state);
  }

  async webSocketError(socket) {
    await this.webSocketClose(socket);
  }

  // The clock: move the game on, or clear an old hall.
  async alarm() {
    const state = await this.store.load();
    if (!state) return;
    const now = Date.now();
    if (this.expired(state, now)) {
      for (const socket of this.ctx.getWebSockets()) socket.close(4002, "closed");
      return this.store.clear();
    }
    tick(state, now);
    await this.commit(state);
  }

  expired(state, now) {
    if (state.phase === "podium") return now >= state.endedAt + AFTER_GAME_MS;
    if (state.phase === "lobby") return now >= state.createdAt + LOBBY_LIFE_MS;
    return false;
  }

  // Save, set the next alarm, and send every player their own view (only what they may see).
  async commit(state) {
    const now = Date.now();
    await this.store.save(state);
    const wake = nextWake(state) ?? (state.phase === "podium" ? state.endedAt + AFTER_GAME_MS : state.createdAt + LOBBY_LIFE_MS);
    await this.store.wakeAt(wake);
    for (const socket of this.ctx.getWebSockets()) {
      const [playerId] = this.ctx.getTags(socket);
      try {
        socket.send(JSON.stringify({ type: "state", ...view(state, playerId, now) }));
      } catch {
        // a socket that is closing; its close event tidies up
      }
    }
  }
}
