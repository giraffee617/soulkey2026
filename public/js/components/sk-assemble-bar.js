// <sk-assemble-bar built="2" lang="en">  plus the .steps property: the step names, in the page language
// In:  built (how many build steps are in place: 0 is all apart, steps.length is the whole violin),
//      lang (en or mn), .steps ([{ text: "Body", lang: "en" }, ...] from the server's build order;
//      lang is the language a name is really in, "en" while its Mongolian is still empty)
// Out: "sk-assemble-change" event with detail.built (the step wanted)
//
// A step strip, like a chapter list: you always see every step, where you are and what comes next.
//   ‹   ◆ Apart ── ● Body ── ● Neck and scroll ── ○ Fittings ── ○ Inside ── ○ Bow   ›
// Tap any step to jump there; the arrows (and the Left, Right, Home and End keys) move one step.
// The strip is built once per list of steps; a step change only moves the progress line and
// flips a few attributes. Buttons that can't act are aria-disabled, so keyboard focus never drops.
import { t } from "../data/strings.js";
import { nextStep } from "./step-keys.js";

// A step name and the language it is really in.
function stepName(step) {
  return typeof step === "string" ? { text: step, lang: "" } : { text: String(step?.text ?? ""), lang: step?.lang ?? "" };
}

function setName(node, { text, lang }) {
  if (node.textContent !== text) node.textContent = text;
  if (lang) node.lang = lang;
  else node.removeAttribute("lang");
}

function make(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

class SkAssembleBar extends HTMLElement {
  static observedAttributes = ["built", "lang"];

  #steps = [];

  set steps(names) {
    const next = Array.isArray(names) ? names.map(stepName) : [];
    const key = (list) => list.map(({ text, lang }) => `${lang}:${text}`).join("\n");
    if (key(next) === key(this.#steps)) return;
    const sameCount = next.length === this.#steps.length;
    this.#steps = next;
    if (!this.isConnected) return;
    if (sameCount && this.nodes) this.render(); // only the names changed (a language switch)
    else this.build();
  }

  get steps() {
    return this.#steps;
  }

  connectedCallback() {
    this.classList.add("assemble-bar");
    this.setAttribute("role", "group");
    this.life = new AbortController();
    const { signal } = this.life;
    this.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || button.getAttribute("aria-disabled") === "true") return;
      const { action, step } = button.dataset;
      if (step !== undefined) this.go(Number(step));
      else this.go(this.built + (action === "next" ? 1 : -1));
    }, { signal });
    this.addEventListener("keydown", (event) => {
      const step = nextStep(event.key, this.built, this.total);
      if (step === null) return;
      event.preventDefault();
      this.go(step);
      this.nodes?.[step]?.focus();
    }, { signal });
    this.build();
  }

  disconnectedCallback() {
    this.life?.abort();
  }

  attributeChangedCallback() {
    if (this.isConnected) this.render();
  }

  get total() {
    return this.#steps.length;
  }

  get built() {
    const value = Number.parseInt(this.getAttribute("built"), 10) || 0;
    return Math.min(Math.max(0, value), this.total);
  }

  go(step) {
    if (step < 0 || step > this.total || step === this.built) return;
    this.dispatchEvent(new CustomEvent("sk-assemble-change", { bubbles: true, detail: { built: step } }));
  }

  // The frame: arrows, the track with its progress line, one button per step, and the status line.
  build() {
    const arrow = (action) => {
      const button = make("button", "assemble-bar__arrow");
      button.type = "button";
      button.dataset.action = action;
      button.textContent = action === "next" ? "›" : "‹";
      return button;
    };
    this.prev = arrow("prev");
    this.next = arrow("next");

    this.track = make("ol", "assemble-bar__track");
    this.nodes = Array.from({ length: this.total + 1 }, (_, step) => {
      const item = make("li", "assemble-bar__item");
      const button = make("button", "assemble-bar__step");
      button.type = "button";
      button.dataset.step = String(step);
      const dot = make("span", "assemble-bar__dot");
      dot.setAttribute("aria-hidden", "true");
      const name = make("span", "assemble-bar__name");
      button.append(dot, name);
      item.append(button);
      this.track.append(item);
      return button;
    });

    const strip = make("div", "assemble-bar__strip");
    strip.append(this.prev, this.track, this.next);
    // role="status" reads each new step out without moving focus. Its step name is its own span,
    // so an English name inside a Mongolian sentence can be marked lang="en".
    this.status = make("p", "assemble-bar__status");
    this.status.setAttribute("role", "status");
    this.statusLead = document.createTextNode("");
    this.statusName = document.createElement("span");
    this.status.append(this.statusLead, this.statusName);
    this.replaceChildren(strip, this.status);
    this.style.setProperty("--columns", String(this.total + 1));
    this.render();
  }

  render() {
    if (!this.nodes) return;
    const lang = this.getAttribute("lang") || "en";
    const { built, total } = this;
    this.setAttribute("aria-label", t(lang, "modeAssemble"));
    this.prev.setAttribute("aria-label", t(lang, "assemblePrev"));
    this.next.setAttribute("aria-label", t(lang, "assembleNext"));
    this.prev.setAttribute("aria-disabled", String(built === 0));
    this.next.setAttribute("aria-disabled", String(built >= total));

    this.nodes.forEach((button, step) => {
      const name = step === 0 ? { text: t(lang, "assembleApartStep"), lang } : this.#steps[step - 1];
      setName(button.lastChild, name);
      button.dataset.state = step < built ? "done" : step === built ? "current" : "todo";
      if (step === built) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });

    // The progress line (the track's ::after) grows with transform only (Week 3): a scale from 0 to 1.
    this.style.setProperty("--progress", String(total ? built / total : 0));
    this.renderStatus(lang, built, total);
  }

  renderStatus(lang, built, total) {
    const midway = built > 0 && built < total;
    const lead = built === 0 ? t(lang, "assembleStart")
      : midway ? `${t(lang, "assembleStep")} ${built} / ${total} · `
      : t(lang, "assembleDone");
    if (this.statusLead.data !== lead) this.statusLead.data = lead;
    setName(this.statusName, midway ? this.#steps[built - 1] : { text: "", lang });
  }
}

customElements.define("sk-assemble-bar", SkAssembleBar);
