// <sk-challenge lang="en">
// In:  lang (en or mn)
// Out: nothing; it talks to the server itself (data/challenge.js)
//
// Live Challenge, like Kahoot without accounts: enter a nickname, create a hall or join one
// with its 4-letter code. The host starts once 2 or more players are in; 10 questions,
// 15 seconds each; points for right answers, more for fast ones; a podium at the end.
//
// Every screen is built once and shown or hidden; each message from the server only patches
// text and attributes. The countdown is one transform animation (Week 3), not a timer loop.
import { t } from "../data/strings.js";
import { createHall, hallInfo, connectHall, cleanCode, forgetPlayer } from "../data/challenge.js";
import "./sk-note-staff.js";

const SHAPES = ["◆", "●", "▲", "■"];
const ERROR_KEYS = {
  noHall: "challengeErrorNoHall", started: "challengeErrorStarted", full: "challengeErrorFull",
  nameTaken: "challengeErrorNameTaken", badName: "challengeErrorBadName", code: "challengeErrorCode",
  failed: "challengeErrorFailed", needPlayers: "challengeNeedPlayers",
};
const quietMotion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

class SkChallenge extends HTMLElement {
  static observedAttributes = ["lang"];

  connectedCallback() {
    this.classList.add("challenge");
    this.life = new AbortController();
    if (!this.screens) this.build();
    const { signal } = this.life;
    this.addEventListener("submit", (event) => {
      event.preventDefault();
      // Enter in the code box means Join, even though Create is the form's first button.
      const typingCode = document.activeElement === this.code;
      this.onSubmit(typingCode ? "join" : event.submitter?.dataset.action ?? "create");
    }, { signal });
    this.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button || button.type === "submit" || button.getAttribute("aria-disabled") === "true") return;
      this.onAction(button.dataset.action, button);
    }, { signal });
    this.addEventListener("keydown", (event) => {
      // 1 to 4 answer, like the four answer buttons, top left to bottom right.
      if (this.view?.phase !== "question" || !/^[1-4]$/.test(event.key) || event.target.matches("input")) return;
      this.answer(Number(event.key) - 1);
    }, { signal });
    this.render();
  }

  disconnectedCallback() {
    this.life?.abort();
    this.leave();
  }

  attributeChangedCallback() {
    if (this.screens) this.render();
  }

  get lang() {
    return this.getAttribute("lang") || "en";
  }

  // The frame: four screens, made once.
  build() {
    const entry = make("form", "challenge__card challenge__entry");
    entry.noValidate = true;
    this.heading = make("h2", "challenge__title");
    this.intro = make("p", "challenge__intro");
    this.nicknameLabel = make("label", "challenge__label");
    this.nickname = make("input", "challenge__input");
    Object.assign(this.nickname, { id: "challenge-nickname", maxLength: 16, autocomplete: "nickname", required: true });
    this.nicknameLabel.htmlFor = this.nickname.id;
    this.create = make("button", "challenge__primary");
    Object.assign(this.create, { type: "submit" });
    this.create.dataset.action = "create";
    this.or = make("p", "challenge__or");
    const joinRow = make("div", "challenge__join");
    this.codeLabel = make("label", "challenge__label");
    this.code = make("input", "challenge__input challenge__code-input");
    Object.assign(this.code, { id: "challenge-code", maxLength: 4, autocomplete: "off", spellcheck: false });
    this.code.setAttribute("autocapitalize", "characters");
    this.code.setAttribute("inputmode", "text");
    this.codeLabel.htmlFor = this.code.id;
    this.join = make("button", "challenge__secondary");
    Object.assign(this.join, { type: "submit" });
    this.join.dataset.action = "join";
    const codeBox = make("div", "challenge__field");
    codeBox.append(this.codeLabel, this.code);
    joinRow.append(codeBox, this.join);
    this.entryMessage = make("p", "challenge__message");
    this.entryMessage.setAttribute("role", "alert");
    const nicknameBox = make("div", "challenge__field");
    nicknameBox.append(this.nicknameLabel, this.nickname);
    entry.append(this.heading, this.intro, nicknameBox, this.create, this.or, joinRow, this.entryMessage);
    this.code.addEventListener("input", () => {
      const clean = cleanCode(this.code.value);
      if (clean !== this.code.value) this.code.value = clean;
    });

    const lobby = make("section", "challenge__card challenge__lobby");
    this.shareLabel = make("p", "challenge__label");
    this.hallCode = make("p", "challenge__hall-code");
    this.hallCode.setAttribute("lang", "en");
    this.playersLabel = make("h3", "challenge__subtitle");
    this.playerList = make("ul", "challenge__players");
    this.lobbyNote = make("p", "challenge__note");
    this.start = make("button", "challenge__primary");
    Object.assign(this.start, { type: "button" });
    this.start.dataset.action = "start";
    this.lobbyLeave = make("button", "challenge__text-button");
    Object.assign(this.lobbyLeave, { type: "button" });
    this.lobbyLeave.dataset.action = "leave";
    lobby.append(this.shareLabel, this.hallCode, this.playersLabel, this.playerList, this.lobbyNote, this.start, this.lobbyLeave);

    const game = make("section", "challenge__card challenge__game");
    const top = make("div", "challenge__top");
    this.counter = make("p", "challenge__counter");
    this.score = make("p", "challenge__score");
    top.append(this.counter, this.score);
    this.timer = make("div", "challenge__timer");
    this.timerFill = make("span", "challenge__timer-fill");
    this.timer.append(this.timerFill);
    this.timer.setAttribute("aria-hidden", "true");
    this.prompt = make("h3", "challenge__prompt");
    this.prompt.tabIndex = -1;
    this.picture = make("div", "challenge__picture");
    this.staff = document.createElement("sk-note-staff");
    this.portrait = make("img", "challenge__portrait");
    this.portrait.alt = "";
    this.picture.append(this.staff, this.portrait);
    this.choices = make("div", "challenge__choices");
    this.choiceButtons = SHAPES.map((shape, index) => {
      const button = make("button", "challenge__choice");
      button.type = "button";
      button.dataset.action = "answer";
      button.dataset.choice = String(index);
      const mark = make("span", "challenge__shape", shape);
      mark.setAttribute("aria-hidden", "true");
      button.append(mark, make("span", "challenge__choice-text"));
      this.choices.append(button);
      return button;
    });
    this.gameNote = make("p", "challenge__note");
    this.gameNote.setAttribute("role", "status");
    this.board = make("ol", "challenge__board");
    game.append(top, this.timer, this.prompt, this.picture, this.choices, this.gameNote, this.board);

    const podium = make("section", "challenge__card challenge__podium");
    this.podiumTitle = make("h2", "challenge__title");
    this.steps = make("ol", "challenge__steps");
    this.podiumSteps = [2, 1, 3].map((place) => {
      const step = make("li", "challenge__step");
      step.dataset.place = String(place);
      step.append(make("span", "challenge__step-name"), make("span", "challenge__step-score"), make("span", "challenge__step-place", String(place)));
      this.steps.append(step);
      return step;
    });
    this.yourPlace = make("p", "challenge__note");
    this.again = make("button", "challenge__primary");
    Object.assign(this.again, { type: "button" });
    this.again.dataset.action = "again";
    podium.append(this.podiumTitle, this.steps, this.yourPlace, this.again);

    this.banner = make("p", "challenge__banner");
    this.banner.setAttribute("role", "status");
    this.screens = { entry, lobby, game, podium };
    this.replaceChildren(this.banner, entry, lobby, game, podium);
  }

  // Entry form: "Create a hall" or "Join".
  async onSubmit(action) {
    const nickname = this.nickname.value.replace(/\s+/g, " ").trim();
    if (!nickname || [...nickname].length > 16) return this.showError("badName", this.nickname);
    let code = "";
    this.busy(true);
    try {
      if (action === "create") code = await createHall();
      else {
        code = cleanCode(this.code.value);
        if (code.length !== 4) return this.showError("code", this.code);
        const info = await hallInfo(code);
        if (!info.exists) return this.showError("noHall", this.code);
        if (info.phase !== "lobby") return this.showError("started", this.code);
      }
    } catch (error) {
      console.warn(error);
      return this.showError("failed");
    } finally {
      this.busy(false);
    }
    this.connect(code, nickname);
  }

  busy(on) {
    for (const button of [this.create, this.join]) button.toggleAttribute("disabled", on);
  }

  showError(key, field) {
    setText(this.entryMessage, t(this.lang, ERROR_KEYS[key] ?? "challengeErrorFailed"));
    field?.focus();
  }

  connect(code, nickname) {
    this.leave();
    this.hall = code;
    setText(this.entryMessage, "");
    this.connection = connectHall({
      code,
      nickname,
      onState: (view) => this.receive(view),
      onError: (error) => {
        if (error === "notHost" || error === "needPlayers") return setText(this.lobbyNote, t(this.lang, ERROR_KEYS[error] ?? "challengeNeedPlayers"));
        this.leave();
        this.render();
        this.showError(error);
      },
      onStatus: (status) => {
        this.linkStatus = status;
        this.renderBanner();
      },
    });
    this.render();
  }

  leave() {
    this.connection?.close();
    this.connection = null;
    if (this.hall) forgetPlayer(this.hall);
    this.hall = null;
    this.view = null;
    this.linkStatus = null;
    this.timerAnimation?.cancel();
  }

  onAction(action, button) {
    if (action === "start") this.connection?.send({ type: "start" });
    else if (action === "answer") this.answer(Number(button.dataset.choice));
    else if (action === "leave" || action === "again") {
      this.leave();
      this.render();
      (action === "again" ? this.create : this.nickname).focus();
    }
  }

  answer(choice) {
    if (this.view?.phase !== "question" || this.view.yourChoice !== null) return;
    this.view = { ...this.view, yourChoice: choice }; // show it at once; the server confirms
    this.connection?.send({ type: "answer", choice });
    this.render();
  }

  receive(view) {
    const newQuestion = view.question && (view.question.index !== this.view?.question?.index || view.phase !== this.view?.phase);
    this.view = view;
    this.render();
    if (newQuestion) this.startTimer(view.question);
    if (newQuestion && view.phase === "question") this.prompt.focus({ preventScroll: true });
  }

  // The countdown bar: one transform animation from the time left down to nothing.
  startTimer({ remainingMs, durationMs }) {
    this.timerAnimation?.cancel();
    const from = Math.max(0, Math.min(1, remainingMs / durationMs));
    if (quietMotion()) {
      this.timerFill.style.transform = `scaleX(${from})`;
      return;
    }
    this.timerAnimation = this.timerFill.animate([{ transform: `scaleX(${from})` }, { transform: "scaleX(0)" }], { duration: remainingMs, fill: "forwards" });
  }

  render() {
    if (!this.screens) return;
    const { lang } = this;
    const view = this.view;
    const screen = !this.hall ? "entry" : !view || view.phase === "lobby" ? "lobby" : view.phase === "podium" ? "podium" : "game";
    for (const [name, node] of Object.entries(this.screens)) node.hidden = name !== screen;
    this.renderBanner();
    if (screen === "entry") return this.renderEntry(lang);
    if (screen === "lobby") return this.renderLobby(lang, view);
    if (screen === "game") return this.renderGame(lang, view);
    return this.renderPodium(lang, view);
  }

  renderBanner() {
    const key = this.hall && (this.linkStatus === "retrying" ? "challengeErrorNetwork" : this.linkStatus === "connecting" ? "challengeConnecting" : null);
    setText(this.banner, key ? t(this.lang, key) : "");
    this.banner.hidden = !key;
  }

  renderEntry(lang) {
    setText(this.heading, t(lang, "challengeTitle"));
    setText(this.intro, t(lang, "challengeIntro"));
    setText(this.nicknameLabel, t(lang, "challengeNickname"));
    setText(this.create, t(lang, "challengeCreate"));
    setText(this.or, t(lang, "challengeOr"));
    setText(this.codeLabel, t(lang, "challengeCode"));
    setText(this.join, t(lang, "challengeJoin"));
  }

  renderLobby(lang, view) {
    setText(this.shareLabel, t(lang, "challengeShare"));
    setText(this.hallCode, this.hall ?? "");
    const players = view?.players ?? [];
    setText(this.playersLabel, `${t(lang, "challengePlayers")} · ${players.length}`);
    this.renderPlayers(this.playerList, players, view, lang);
    const host = view?.you?.host;
    this.start.hidden = !host;
    setText(this.start, t(lang, "challengeStart"));
    this.start.setAttribute("aria-disabled", String(!view?.canStart));
    setText(this.lobbyNote, !view ? t(lang, "challengeConnecting") : host ? (view.canStart ? "" : t(lang, "challengeNeedPlayers")) : t(lang, "challengeWaitHost"));
    setText(this.lobbyLeave, t(lang, "challengeLeave"));
  }

  renderPlayers(list, players, view, lang) {
    const key = players.map((player) => `${player.id}:${player.online}`).join(",") + lang;
    if (list.dataset.key === key) return; // same players: nothing to redraw
    list.dataset.key = key;
    list.replaceChildren(...players.map((player) => {
      const item = make("li", "challenge__player", player.nickname);
      if (player.id === view.you?.id) item.append(" ", make("span", "challenge__tag", t(lang, "challengeYou")));
      if (!player.online) item.dataset.offline = "true";
      return item;
    }));
  }

  renderGame(lang, view) {
    const { question } = view;
    const reveal = view.phase === "reveal";
    setText(this.counter, `${t(lang, "challengeQuestion")} ${question.index + 1} / ${view.total}`);
    setText(this.score, `${view.you?.score ?? 0} ${t(lang, "challengePoints")}`);
    setText(this.prompt, question.prompt[lang] || question.prompt.en);

    this.picture.hidden = !question.note && !question.image;
    this.staff.hidden = !question.note;
    this.portrait.hidden = !question.image;
    if (question.note) {
      this.staff.setAttribute("step", String(question.note.step));
      this.staff.setAttribute("label", t(lang, "challengeNoteLabel"));
    }
    if (question.image && this.portrait.getAttribute("src") !== question.image) this.portrait.src = question.image;

    this.choiceButtons.forEach((button, index) => {
      const choice = question.choices[index];
      setText(button.lastChild, choice[lang] || choice.en);
      const chosen = view.yourChoice === index;
      button.setAttribute("aria-pressed", String(chosen));
      button.setAttribute("aria-disabled", String(reveal || view.yourChoice !== null));
      button.dataset.result = !reveal ? "" : index === view.right ? "right" : chosen ? "wrong" : "other";
    });

    if (!reveal) {
      const waiting = view.yourChoice !== null ? `${t(lang, "challengeLocked")} · ` : "";
      setText(this.gameNote, `${waiting}${view.answered} / ${view.players.filter((player) => player.online).length} ${t(lang, "challengeAnswered")}`);
      this.board.hidden = true;
      return;
    }
    const outcome = view.yourChoice === null ? "challengeNoAnswer" : view.yourChoice === view.right ? "challengeRight" : "challengeWrong";
    setText(this.gameNote, `${t(lang, outcome)}${view.gained ? ` +${view.gained} ${t(lang, "challengePoints")}` : ""}`);
    this.gameNote.dataset.outcome = outcome;
    this.board.hidden = false;
    this.board.setAttribute("aria-label", t(lang, "challengeTop"));
    this.board.replaceChildren(...view.players.slice(0, 5).map((player) => {
      const item = make("li", "challenge__board-row");
      if (player.id === view.you?.id) item.dataset.you = "true";
      item.append(make("span", "challenge__board-name", player.nickname), make("span", "challenge__board-score", String(player.score)));
      return item;
    }));
  }

  renderPodium(lang, view) {
    this.timerAnimation?.cancel();
    setText(this.podiumTitle, t(lang, "challengePodium"));
    this.podiumSteps.forEach((step) => {
      const player = view.players[Number(step.dataset.place) - 1];
      step.hidden = !player;
      setText(step.children[0], player?.nickname ?? "");
      setText(step.children[1], player ? `${player.score} ${t(lang, "challengePoints")}` : "");
    });
    const me = view.players.find((player) => player.id === view.you?.id);
    setText(this.yourPlace, me ? `${t(lang, "challengeYourPlace")}: ${me.place} / ${view.players.length} · ${me.score} ${t(lang, "challengePoints")}` : "");
    setText(this.again, t(lang, "challengeAgain"));
  }
}

customElements.define("sk-challenge", SkChallenge);
