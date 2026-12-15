// <sk-intro lang="en">
// The curtain and scroll intro (PLAN.md, Experience flow): a closed velvet curtain with the
// Soul Key title over faint sheet music. Scrolling inside it (about two screens) opens the
// curtain; the page turns the violin and slides the panel in from the same progress.
// main.js adds it on the first visit only, and never with reduced motion.
// In:  lang (en or mn)
// Out: "sk-intro-progress" event with detail.progress (0 to 1, how far the visitor has scrolled)
//      "sk-intro-done" event with detail.skipped (true when "Skip intro" was used), sent once
import { t } from "../data/strings.js";
import { introPhases, INTRO_DONE_AT } from "../page/intro-timeline.js";
import { Curtain } from "../scene/curtain.js";

const element = (tag, className, attributes = {}) => Object.assign(document.createElement(tag), { className }, attributes);

class SkIntro extends HTMLElement {
  static observedAttributes = ["lang"];

  connectedCallback() {
    if (this.life) return;
    this.life = new AbortController();
    const { signal } = this.life;
    this.classList.add("intro");
    this.progress = -1;
    this.done = false;

    this.scroller = element("div", "intro__scroller", { tabIndex: 0 });
    this.scroller.setAttribute("role", "region");
    const track = element("div", "intro__track");
    const view = element("div", "intro__view");
    const canvas = element("canvas", "intro__curtain");
    const music = element("div", "intro__music");
    const titles = element("div", "intro__titles");
    titles.append(
      element("p", "intro__title", { lang: "en", textContent: "Soul Key" }),
      element("p", "intro__subtitle", { lang: "mn", textContent: "Соль түлхүүр" }),
    );
    this.cue = element("p", "intro__cue");
    this.skip = element("button", "intro__skip", { type: "button" });
    [canvas, music].forEach((decoration) => decoration.setAttribute("aria-hidden", "true"));
    view.append(canvas, music, titles, this.cue);
    track.append(view);
    this.scroller.append(track);
    this.append(this.skip, this.scroller);

    this.curtain = Curtain.create(canvas);
    this.dataset.curtain = this.curtain ? "shader" : "plain";

    this.scroller.addEventListener("scroll", () => this.queueUpdate(), { signal, passive: true });
    this.skip.addEventListener("click", () => this.finish({ skipped: true }), { signal });
    this.resizeObserver = new ResizeObserver(() => {
      this.curtain?.resize();
      this.progress = -1; // draw again at the new size
      this.queueUpdate();
    });
    this.resizeObserver.observe(this);

    this.syncLang();
    this.update();
  }

  disconnectedCallback() {
    this.life?.abort();
    this.life = null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.resizeObserver?.disconnect();
    this.curtain?.dispose();
    this.curtain = null;
    this.replaceChildren();
  }

  attributeChangedCallback() {
    if (this.life) this.syncLang();
  }

  syncLang() {
    const lang = this.getAttribute("lang") || "en";
    this.cue.textContent = t(lang, "introCue");
    this.skip.textContent = t(lang, "skipIntro");
    this.scroller.setAttribute("aria-label", t(lang, "introCue"));
  }

  // Scroll events can come faster than frames: draw at most once per frame.
  queueUpdate() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.update();
    });
  }

  update() {
    const { scrollTop, scrollHeight, clientHeight } = this.scroller;
    const range = scrollHeight - clientHeight;
    const progress = range > 0 ? Math.min(1, scrollTop / range) : 0;
    if (progress === this.progress) return;
    this.progress = progress;

    const { curtain, title } = introPhases(progress);
    this.style.setProperty("--intro-curtain", curtain.toFixed(4));
    this.style.setProperty("--intro-title", title.toFixed(4));
    this.curtain?.draw(curtain);
    this.dispatchEvent(new CustomEvent("sk-intro-progress", { bubbles: true, detail: { progress } }));
    if (progress >= INTRO_DONE_AT) this.finish({ skipped: false });
  }

  finish({ skipped }) {
    if (this.done) return;
    this.done = true;
    this.dispatchEvent(new CustomEvent("sk-intro-done", { bubbles: true, detail: { skipped } }));
  }
}

customElements.define("sk-intro", SkIntro);
