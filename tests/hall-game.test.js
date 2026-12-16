import { test } from "node:test";
import assert from "node:assert/strict";
import { newHall, join, leave, start, answer, tick, view, points, cleanNickname, QUESTION_MS, REVEAL_MS, MAX_PLAYERS } from "../server/modules/challenge/hall-game.js";

const question = (right = 2) => ({ kind: "note", prompt: { en: "Which note is this?", mn: "" }, note: { id: "E4", step: 0 }, choices: ["C", "D", "E", "F"].map((en) => ({ en, mn: en })), answer: right });
const hall = (count = 2) => newHall("BCDF", Array.from({ length: count }, () => question()), 0);

test("points: 1000 for an instant right answer, 500 at the last moment, never outside that", () => {
  assert.equal(points(0), 1000);
  assert.equal(points(QUESTION_MS / 2), 750);
  assert.equal(points(QUESTION_MS), 500);
  assert.equal(points(QUESTION_MS * 2), 500);
  assert.equal(points(-5), 1000);
});

test("nicknames are trimmed and checked", () => {
  assert.equal(cleanNickname("  Maralgua   D "), "Maralgua D");
  assert.equal(cleanNickname(""), null);
  assert.equal(cleanNickname("x".repeat(17)), null);
  assert.equal(cleanNickname("<b>"), null);
  assert.equal(cleanNickname("Сүхээ"), "Сүхээ");
});

test("the first player is the host; names are unique; a hall has a limit", () => {
  const state = hall();
  assert.deepEqual(join(state, { playerId: "p-aaaaaaaa", nickname: "Ana" }), { ok: true });
  assert.equal(state.hostId, "p-aaaaaaaa");
  assert.deepEqual(join(state, { playerId: "p-bbbbbbbb", nickname: "ana" }), { ok: false, error: "nameTaken" });
  for (let i = 1; i < MAX_PLAYERS; i += 1) join(state, { playerId: `p-${i}`.padEnd(10, "x"), nickname: `P${i}` });
  assert.deepEqual(join(state, { playerId: "p-zzzzzzzz", nickname: "Late" }), { ok: false, error: "full" });
});

test("only the host starts, and only with 2 or more players", () => {
  const state = hall();
  join(state, { playerId: "host-0001", nickname: "Host" });
  assert.deepEqual(start(state, "host-0001", 0), { ok: false, error: "needPlayers" });
  join(state, { playerId: "guest-001", nickname: "Guest" });
  assert.deepEqual(start(state, "guest-001", 0), { ok: false, error: "notHost" });
  assert.deepEqual(start(state, "host-0001", 1000), { ok: true });
  assert.equal(state.phase, "question");
  assert.equal(state.endsAt, 1000 + QUESTION_MS);
  assert.deepEqual(join(state, { playerId: "late-0001", nickname: "Late" }), { ok: false, error: "started" });
});

test("the right answer is never sent during a question, only at the reveal", () => {
  const state = hall();
  join(state, { playerId: "host-0001", nickname: "Host" });
  join(state, { playerId: "guest-001", nickname: "Guest" });
  start(state, "host-0001", 0);
  const during = view(state, "guest-001", 100);
  assert.equal("right" in during, false);
  assert.equal(JSON.stringify(during).includes('"answer"'), false);
  answer(state, "host-0001", 2, 3000);
  answer(state, "guest-001", 1, 4000);
  assert.equal(state.phase, "reveal"); // everyone answered, so no waiting
  const after = view(state, "host-0001", 4000);
  assert.equal(after.right, 2);
  assert.equal(after.gained, points(3000));
  assert.equal(view(state, "guest-001", 4000).gained, 0);
});

test("one answer per question; time runs out; the game ends on the podium", () => {
  const state = hall(2);
  join(state, { playerId: "host-0001", nickname: "Host" });
  join(state, { playerId: "guest-001", nickname: "Guest" });
  start(state, "host-0001", 0);
  assert.equal(answer(state, "host-0001", 2, 1000).ok, true);
  assert.equal(answer(state, "host-0001", 1, 1100).ok, false);
  assert.equal(answer(state, "guest-001", 9, 1100).ok, false);
  tick(state, QUESTION_MS - 1);
  assert.equal(state.phase, "question");
  tick(state, QUESTION_MS);
  assert.equal(state.phase, "reveal");
  tick(state, QUESTION_MS + REVEAL_MS);
  assert.equal(state.phase, "question");
  assert.equal(state.index, 1);
  tick(state, state.endsAt);
  tick(state, state.endsAt);
  assert.equal(state.phase, "podium");
  assert.deepEqual(view(state, "guest-001", 0).players.map((player) => player.nickname), ["Host", "Guest"]);
});

test("a dropped player keeps their score and comes back; a leaving host hands over", () => {
  const state = hall();
  join(state, { playerId: "host-0001", nickname: "Host" });
  join(state, { playerId: "guest-001", nickname: "Guest" });
  join(state, { playerId: "third-001", nickname: "Third" });
  leave(state, "host-0001", 0);
  assert.equal(state.hostId, "guest-001");
  assert.equal(state.players.length, 2); // in the lobby, leaving means gone
  start(state, "guest-001", 0);
  answer(state, "guest-001", 2, 0);
  leave(state, "third-001", 10); // the only one still to answer left, so the reveal comes now
  assert.equal(state.phase, "reveal");
  assert.deepEqual(join(state, { playerId: "third-001", nickname: "ignored" }), { ok: true });
  assert.equal(state.players.find((player) => player.id === "third-001").connected, true);
});
