// <sk-assemble-bar built="2" total="5" step-name="Neck and scroll" lang="en">
// In:  built (how many build steps are in place), total (how many steps there are),
//      step-name (the group put back last, already in the page language), lang (en or mn)
// Out: "sk-assemble-change" event with detail.built (the number of steps in place wanted next)
// Shown in Assemble mode: "Take apart" floats every part out, "Next step" puts the next group back.
// Buttons that can't do anything are aria-disabled, not disabled, so keyboard focus never drops.
import { t } from "../data/strings.js";

class SkAssembleBar extends HTMLElement {
  static observedAttributes = ["built", "total", "step-name", "lang"];

  connectedCallback() {
    this.classList.add("assemble-bar");
    this.setAttribute("role", "group");
    this.life = new AbortController();
    this.addEventListener("click", (event) => {
      const button = event.target.closest("[data-action]");
      if (!button || button.getAttribute("aria-disabled") === "true") return;
      const built = button.dataset.action === "next" ? this.built + 1 : 0;
      this.dispatchEvent(new CustomEvent("sk-assemble-change", { bubbles: true, detail: { built } }));
    }, { signal: this.life.signal });
    this.render();
  }

  disconnectedCallback() {
    this.life?.abort();
  }

  attributeChangedCallback() {
    if (this.isConnected) this.render();
  }

  get built() {
    return Math.max(0, Number.parseInt(this.getAttribute("built"), 10) || 0);
  }

  get total() {
    return Math.max(0, Number.parseInt(this.getAttribute("total"), 10) || 0);
  }

  // Builds the status line and buttons once, then only patches their text and state.
  render() {
    if (!this.childElementCount) this.build();
    const lang = this.getAttribute("lang") || "en";
    const { built, total } = this;
    this.setAttribute("aria-label", t(lang, "modeAssemble"));
    this.status.textContent = this.statusText(lang, built, total);
    this.apart.textContent = t(lang, "assembleApart");
    this.next.textContent = t(lang, "assembleNext");
    this.apart.setAttribute("aria-disabled", String(built === 0));
    this.next.setAttribute("aria-disabled", String(built >= total));
  }

  statusText(lang, built, total) {
    if (built === 0) return t(lang, "assembleStart");
    if (built >= total) return t(lang, "assembleDone");
    const name = this.getAttribute("step-name");
    return `${t(lang, "assembleStep")} ${built}/${total}${name ? ` · ${name}` : ""}`;
  }

  build() {
    // role="status" reads each new step out without moving focus.
    this.status = document.createElement("p");
    this.status.className = "assemble-bar__status";
    this.status.setAttribute("role", "status");
    const button = (action) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "assemble-bar__button";
      element.dataset.action = action;
      return element;
    };
    this.apart = button("apart");
    this.next = button("next");
    const buttons = document.createElement("div");
    buttons.className = "assemble-bar__buttons";
    buttons.append(this.apart, this.next);
    this.replaceChildren(this.status, buttons);
  }
}

customElements.define("sk-assemble-bar", SkAssembleBar);
