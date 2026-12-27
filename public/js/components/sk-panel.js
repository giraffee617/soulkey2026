// <sk-panel part="bridge" lang="en" status="ready">
// In:  part (part id or empty), lang (en or mn), status (the parts catalog: loading, ready or error),
//      and the .catalog property (part names and groups from GET /api/instruments/violin)
// Out: "sk-catalog-retry" event when the reader asks to load the catalog again
//
// The panel is built ONCE: a title, a line under it and the same five rows every time
// (what it does, made of, where it sits, fun fact, sources). Choosing a part only swaps words
// inside them, so the page never rebuilds the panel and the panel never changes its shape.
// "Choose a part" uses the same rows with quiet placeholder lines, so it takes the same space.
// All part texts come in one request the first time (data/part-texts.js), then from memory.
import { pickName } from "../data/catalog.js";
import { t } from "../data/strings.js";
import { API } from "../data/api.js";
import { createPartTexts, pickText } from "../data/part-texts.js";

const ROWS = ["whatItDoes", "madeOf", "whereItSits", "funFact", "sources"];

// One shared loader, so its memory outlives any one panel.
const partTexts = createPartTexts({ api: API });

function element(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

// Change the DOM only when something really changed.
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function setLang(node, lang) {
  if (lang) node.setAttribute("lang", lang);
  else node.removeAttribute("lang");
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const quietMotion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;

class SkPanel extends HTMLElement {
  static observedAttributes = ["part", "lang", "status"];

  #catalog = null;
  textStatus = "idle"; // idle, loading, ready or error (Week 6: one status value)
  shownPart = null; // the part whose words are in the rows now

  set catalog(value) {
    this.#catalog = value;
    if (this.isConnected) this.loadPart();
  }

  get catalog() {
    return this.#catalog;
  }

  connectedCallback() {
    this.classList.add("part-info");
    this.life = new AbortController();
    if (!this.titleNode) this.build();
    this.addEventListener("click", (event) => {
      if (event.target.closest("[data-retry]")) this.dispatchEvent(new CustomEvent("sk-catalog-retry", { bubbles: true }));
    }, { signal: this.life.signal });
    partTexts.all().catch(() => {}); // start the one request now, so the first click is already instant
    this.loadPart();
  }

  disconnectedCallback() {
    this.life?.abort();
    this.request?.abort();
    this.request = null;
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (!this.isConnected || oldValue === newValue) return;
    if (name === "part") this.loadPart();
    else this.render();
  }

  // The fixed frame. Made once; render() only fills it.
  build() {
    const head = element("header", "part-info__head");
    this.titleNode = element("h2", "part-info__title");
    this.note = element("p", "part-info__group");
    this.retry = element("button", "part-info__retry");
    this.retry.type = "button";
    this.retry.dataset.retry = "true";
    this.retry.hidden = true;
    head.append(this.titleNode, this.note, this.retry);

    this.table = element("dl", "info-table");
    this.table.setAttribute("aria-live", "polite");
    this.rows = Object.fromEntries(ROWS.map((key) => {
      const row = element("div", "info-table__row");
      const label = element("dt", "info-table__label");
      const value = element("dd", "info-table__value");
      row.append(label, value);
      this.table.append(row);
      return [key, { row, label, value }];
    }));

    // Sources fold away: the summary names the sites, the list holds the links.
    const sources = this.rows.sources.value;
    this.sourcesBox = element("details", "info-table__sources");
    this.sourcesSummary = element("summary", "info-table__summary");
    this.sourcesSummary.setAttribute("lang", "en");
    this.sourcesList = element("ul", "info-table__links");
    this.sourcesBox.append(this.sourcesSummary, this.sourcesList);
    sources.append(this.sourcesBox);

    this.replaceChildren(head, this.table);
  }

  currentPart() {
    return this.#catalog?.findPart(this.getAttribute("part") || "") ?? null;
  }

  loadPart() {
    this.request?.abort();
    this.request = null;
    const part = this.currentPart();
    if (!part) {
      this.textStatus = "idle";
      return this.render();
    }
    if (partTexts.peek(part.id)) {
      this.textStatus = "ready"; // already in memory: no request, no waiting
      return this.render();
    }

    const { id } = part;
    const request = new AbortController();
    this.request = request;
    this.textStatus = "loading";
    this.render();
    partTexts.load(id, { signal: request.signal }).then(
      () => {
        if (request.signal.aborted || this.getAttribute("part") !== id) return; // an old answer
        this.textStatus = "ready";
        this.render();
      },
      (error) => {
        if (request.signal.aborted || this.getAttribute("part") !== id) return;
        console.warn(error);
        this.textStatus = "error";
        this.render();
      },
    );
  }

  render() {
    if (!this.titleNode) return;
    const lang = this.getAttribute("lang") || "en";
    const catalogStatus = this.getAttribute("status") || "loading";
    const part = catalogStatus === "ready" ? this.currentPart() : null;

    for (const key of ROWS) setText(this.rows[key].label, t(lang, key));

    if (!part) {
      const [titleKey, noteKey] = {
        loading: ["catalogLoadingTitle", "catalogLoading"],
        error: ["catalogErrorTitle", "catalogError"],
      }[catalogStatus] ?? ["emptyTitle", "emptyBody"];
      this.head({ text: t(lang, titleKey), lang }, { text: t(lang, noteKey), lang }, true);
      this.retry.hidden = catalogStatus !== "error";
      setText(this.retry, t(lang, "retry"));
      return this.fill(lang, null);
    }

    this.retry.hidden = true;
    const group = this.#catalog.findGroup(part.group);
    // The script title font is for English only; Mongolian titles use Arial (PLAN.md, Fonts).
    // A name still empty in Mongolian shows in English and is marked lang="en".
    this.head(pickName(part, lang), pickName(group, lang), false);
    if (this.textStatus === "error") return this.fill(lang, null, t(lang, "loadError"));
    this.fill(lang, this.textStatus === "ready" ? partTexts.peek(part.id) : null);
  }

  // title and note are { text, lang }: the words and the language they are really in.
  head(title, note, isMessage) {
    setText(this.titleNode, title.text);
    setLang(this.titleNode, title.lang);
    setText(this.note, note.text);
    setLang(this.note, note.lang);
    this.note.toggleAttribute("data-message", isMessage);
  }

  // Put one part's words in the rows, or quiet placeholders when there is no part (data = null).
  fill(lang, data, message = "") {
    this.table.setAttribute("aria-busy", String(this.textStatus === "loading"));
    const changedPart = (data?.id ?? null) !== this.shownPart;
    this.shownPart = data?.id ?? null;

    for (const key of ["whatItDoes", "madeOf", "whereItSits", "funFact"]) {
      const { value } = this.rows[key];
      const picked = data ? pickText(data.texts, lang, key) : null;
      const text = picked?.text ?? (data ? t(lang, "pending") : key === "whatItDoes" ? message : "");
      setText(value, text);
      setLang(value, picked?.lang ?? (text ? lang : ""));
      value.toggleAttribute("data-pending", Boolean(data) && !picked);
      value.toggleAttribute("data-placeholder", !data && !text);
    }

    const sources = data?.sources ?? [];
    const hosts = [...new Set(sources.map((source) => hostOf(source.url)))].join(" · ");
    setText(this.sourcesSummary, hosts);
    this.sourcesBox.hidden = !sources.length;
    this.rows.sources.value.toggleAttribute("data-placeholder", !sources.length);
    if (changedPart) {
      this.sourcesBox.open = false;
      this.sourcesList.replaceChildren(...sources.map((source) => {
        const item = element("li");
        const link = element("a", "info-table__link");
        link.textContent = source.title;
        link.href = source.url;
        link.target = "_blank";
        link.rel = "noopener";
        link.setAttribute("lang", "en");
        item.append(link);
        return item;
      }));
      // A soft fade for the new words: opacity only, and none with reduced motion (Week 3).
      if (data && !quietMotion()) this.table.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
    }
  }
}

customElements.define("sk-panel", SkPanel);
