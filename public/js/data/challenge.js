// Talking to Challenge halls: make a hall, check a code, and the live connection (WebSocket).
// The connection comes back by itself after a drop (1, 2, 4, 8, 8 seconds), and the server
// knows the player again by their player id, so the score is kept.
import { API_ROOT } from "./api.js";

const HALLS = `${API_ROOT}/challenge/halls`;
const RETRIES = [1000, 2000, 4000, 8000, 8000];

export async function createHall(fetchFn = fetch) {
  const response = await fetchFn(HALLS, { method: "POST" });
  if (!response.ok) throw new Error(`Create hall: HTTP ${response.status}`);
  return (await response.json()).code;
}

export async function hallInfo(code, fetchFn = fetch) {
  const response = await fetchFn(`${HALLS}/${code}`);
  if (response.status === 404) return { exists: false };
  if (!response.ok) throw new Error(`Hall info: HTTP ${response.status}`);
  return response.json();
}

export const cleanCode = (value) => String(value ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

// One id per hall and browser tab, kept for this tab only, so a reload rejoins as the same player.
export function playerIdFor(code, storage = globalThis.sessionStorage) {
  const key = `soulkey.player.${code}`;
  try {
    const known = storage.getItem(key);
    if (known) return known;
    const id = crypto.randomUUID();
    storage.setItem(key, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

export function forgetPlayer(code, storage = globalThis.sessionStorage) {
  try {
    storage.removeItem(`soulkey.player.${code}`);
  } catch {
    // storage can be unavailable; nothing to forget then
  }
}

// connectHall({ code, nickname, onState, onError, onStatus }) -> { send(event), close() }
// onStatus: "connecting", "open" or "retrying". onError: a server error word (noHall, started...)
// or "failed" after the last retry. A server error closes the hall for this player: no retry.
export function connectHall({ code, nickname, onState, onError, onStatus }) {
  const player = playerIdFor(code);
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const url = `${scheme}://${location.host}${HALLS}/${code}/socket?${new URLSearchParams({ player, nickname })}`;
  let socket = null;
  let attempt = 0;
  let retryTimer = 0;
  let stopped = false;

  function open() {
    onStatus?.(attempt ? "retrying" : "connecting");
    socket = new WebSocket(url);
    socket.addEventListener("open", () => {
      attempt = 0;
      onStatus?.("open");
    });
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === "state") onState(message);
      else if (message.type === "error") {
        if (["noHall", "started", "full", "nameTaken", "badName"].includes(message.error)) stopped = true;
        onError(message.error);
      }
    });
    socket.addEventListener("close", () => {
      if (stopped) return;
      if (attempt >= RETRIES.length) {
        stopped = true;
        onError("failed");
        return;
      }
      onStatus?.("retrying");
      retryTimer = setTimeout(open, RETRIES[attempt]);
      attempt += 1;
    });
  }

  open();
  return {
    send(event) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
    },
    close() {
      stopped = true;
      clearTimeout(retryTimer);
      socket?.close(1000, "leave");
    },
  };
}
