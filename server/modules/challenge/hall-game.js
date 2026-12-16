// The rules of one Challenge hall, as plain functions: state in, new state out.
// No network and no storage here, so every rule is easy to test (tests/hall-game.test.js).
// The Durable Object (challenge-hall.js) only stores the state, passes events in and sends views out.
//
// A hall goes: lobby -> question -> reveal -> question -> ... -> podium.
//   lobby     players join with a nickname; the first player is the host
//   question  15 seconds; everyone answers once; the server keeps the right answer to itself
//   reveal    5 seconds; the right answer, what you gained, the top five
//   podium    the final ranking
export const QUESTION_MS = 15_000;
export const REVEAL_MS = 5_000;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 40;
export const NICKNAME_MAX = 16;

// Kahoot style: a right answer gives 1000 points at once, falling to 500 at the last moment.
export function points(elapsedMs, durationMs = QUESTION_MS) {
  const late = Math.min(Math.max(elapsedMs, 0), durationMs) / durationMs;
  return Math.round(1000 * (1 - late / 2));
}

// Nicknames: trimmed, single spaces, 1 to 16 letters, no control characters or angle brackets.
export function cleanNickname(raw) {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!name || [...name].length > NICKNAME_MAX || /[\p{Cc}<>]/u.test(name)) return null;
  return name;
}

export function newHall(code, questions, now) {
  return { code, phase: "lobby", hostId: null, players: [], questions, index: -1, startedAt: 0, endsAt: 0, createdAt: now, endedAt: 0 };
}

const find = (state, id) => state.players.find((player) => player.id === id);
const connected = (state) => state.players.filter((player) => player.connected);

// Joining, or coming back after a dropped connection (the same player id keeps the same score).
export function join(state, { playerId, nickname }) {
  const known = find(state, playerId);
  if (known) {
    known.connected = true;
    if (!state.hostId) state.hostId = known.id;
    return { ok: true };
  }
  if (state.phase !== "lobby") return { ok: false, error: "started" };
  const name = cleanNickname(nickname);
  if (!name) return { ok: false, error: "badName" };
  if (state.players.length >= MAX_PLAYERS) return { ok: false, error: "full" };
  if (state.players.some((player) => player.nickname.toLocaleLowerCase() === name.toLocaleLowerCase())) return { ok: false, error: "nameTaken" };
  state.players.push({ id: playerId, nickname: name, score: 0, connected: true, answer: null, gained: 0 });
  state.hostId ??= playerId;
  return { ok: true };
}

// In the lobby a player who leaves is gone; during a game they stay on the board, just offline.
// If the host leaves, the next connected player becomes the host.
export function leave(state, playerId, now) {
  const player = find(state, playerId);
  if (!player) return;
  if (state.phase === "lobby") state.players = state.players.filter((other) => other.id !== playerId);
  else player.connected = false;
  if (state.hostId === playerId) state.hostId = connected(state)[0]?.id ?? null;
  if (state.phase === "question" && everyoneAnswered(state)) reveal(state, now);
}

export function canStart(state) {
  return state.phase === "lobby" && connected(state).length >= MIN_PLAYERS;
}

export function start(state, playerId, now) {
  if (playerId !== state.hostId) return { ok: false, error: "notHost" };
  if (!canStart(state)) return { ok: false, error: "needPlayers" };
  askQuestion(state, 0, now);
  return { ok: true };
}

function askQuestion(state, index, now) {
  state.phase = "question";
  state.index = index;
  state.startedAt = now;
  state.endsAt = now + QUESTION_MS;
  for (const player of state.players) {
    player.answer = null;
    player.gained = 0;
  }
}

function everyoneAnswered(state) {
  const online = connected(state);
  return online.length > 0 && online.every((player) => player.answer);
}

export function answer(state, playerId, choice, now) {
  const player = find(state, playerId);
  if (state.phase !== "question" || !player || player.answer) return { ok: false };
  if (!Number.isInteger(choice) || choice < 0 || choice >= state.questions[state.index].choices.length) return { ok: false };
  player.answer = { choice, at: Math.min(now, state.endsAt) };
  if (everyoneAnswered(state)) reveal(state, now);
  return { ok: true };
}

function reveal(state, now) {
  const { answer: right } = state.questions[state.index];
  for (const player of state.players) {
    player.gained = player.answer?.choice === right ? points(player.answer.at - state.startedAt) : 0;
    player.score += player.gained;
  }
  state.phase = "reveal";
  state.endsAt = now + REVEAL_MS;
}

// Time passing (the Durable Object's alarm calls this): a question runs out, or a reveal ends.
export function tick(state, now) {
  if (now < state.endsAt) return;
  if (state.phase === "question") reveal(state, now);
  else if (state.phase === "reveal") {
    if (state.index + 1 < state.questions.length) askQuestion(state, state.index + 1, now);
    else {
      state.phase = "podium";
      state.endsAt = 0;
      state.endedAt = now;
    }
  }
}

// When the alarm should wake the hall next, or null when nothing is waiting on the clock.
export const nextWake = (state) => (state.phase === "question" || state.phase === "reveal" ? state.endsAt : null);

export function ranking(state) {
  return [...state.players].sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname));
}

// What one player is allowed to see. During a question the right answer is never sent.
export function view(state, playerId, now) {
  const me = find(state, playerId);
  const board = ranking(state).map(({ id, nickname, score, connected: online, gained }, place) => ({ id, nickname, score, online, gained, place: place + 1 }));
  const base = {
    code: state.code,
    phase: state.phase,
    you: me ? { id: me.id, nickname: me.nickname, host: state.hostId === me.id, score: me.score } : null,
    players: board,
    canStart: canStart(state),
    total: state.questions.length,
  };
  if (state.phase !== "question" && state.phase !== "reveal") return base;

  const { kind, prompt, choices, note, image, answer: right } = state.questions[state.index];
  const question = { index: state.index, kind, prompt, choices, note: note ?? null, image: image ?? null, remainingMs: Math.max(0, state.endsAt - now), durationMs: state.phase === "question" ? QUESTION_MS : REVEAL_MS };
  const answered = state.players.filter((player) => player.answer).length;
  if (state.phase === "question") return { ...base, question, answered, yourChoice: me?.answer?.choice ?? null };
  return { ...base, question, answered, yourChoice: me?.answer?.choice ?? null, right, gained: me?.gained ?? 0 };
}
