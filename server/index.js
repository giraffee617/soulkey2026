// Soul Key server: ONE Cloudflare Worker (a monolith). It serves the site from public/ and the
// API under /api/ from the same address, so the browser needs no CORS and there is one deploy.
//
// Four modules, each split the same way:
//   *.controller.js  request in, JSON out
//   *.service.js     the rules: if a record fails them, nothing is shown
//   *.repository.js  the only file that talks to the database (D1) or the media bucket (R2)
import { createRouter, json } from "./http.js";
import * as instruments from "./modules/instruments/instruments.controller.js";
import * as play from "./modules/play/play.controller.js";
import * as assemble from "./modules/assemble/assemble.controller.js";
import * as challenge from "./modules/challenge/challenge.controller.js";

// Each live Challenge hall is a Durable Object; Cloudflare finds the class through this export.
export { ChallengeHall } from "./modules/challenge/challenge-hall.js";

const api = createRouter([
  ["GET", "/api/health", () => json({ ok: true, service: "soulkey" })],
  ["GET", "/api/instruments", instruments.list],
  ["GET", "/api/instruments/:instrument", instruments.one],
  ["GET", "/api/instruments/:instrument/parts", instruments.parts],
  ["GET", "/api/instruments/:instrument/parts/:part", instruments.part],
  ["GET", "/api/instruments/:instrument/strings", play.strings],
  ["GET", "/api/instruments/:instrument/sounds", play.sounds],
  ["GET", "/api/instruments/:instrument/sounds/:sound", play.sound],
  ["GET", "/api/instruments/:instrument/assembly", assemble.steps],
  ["POST", "/api/challenge/halls", challenge.create],
  ["GET", "/api/challenge/halls/:code", challenge.info],
  ["GET", "/api/challenge/halls/:code/socket", challenge.socket],
]);

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) return api(request, env);
    return env.ASSETS.fetch(request); // the site itself: index.html, css, js, models
  },
};
