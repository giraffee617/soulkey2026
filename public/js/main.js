// Wires the components to the shared store. Components never import each other:
// attributes go in, events come out, and this file connects them (Week 4 contract).
import "./components/sk-stage.js";
import "./components/sk-panel.js";
import "./components/sk-parts-list.js";
import "./components/sk-mode-tabs.js";
import "./components/sk-lang-switch.js";
import "./components/sk-assemble-bar.js";
import "./components/sk-intro.js";
import "./components/sk-challenge.js";
import { effect } from "./framework/signal.js";
import { store } from "./framework/store.js";
import { startRouter, parseHash } from "./framework/router.js";
import { keepPanelTopInView } from "./page/panel-scroll.js";
import { t } from "./data/strings.js";
import { fetchCatalog, pickName } from "./data/catalog.js";
import { API } from "./data/api.js";
import { fetchOpenStrings } from "./data/open-strings.js";
import { fetchAssembly } from "./data/assembly.js";
import { createStringPlayer } from "./audio/string-player.js";
import { createBottomSheet, SHEET_QUERY } from "./page/bottom-sheet.js";
import { introPhases, shouldPlayIntro, introSeen, rememberIntroSeen } from "./page/intro-timeline.js";

const stage = document.querySelector("sk-stage");
const panel = document.querySelector("sk-panel");
const partsList = document.querySelector("sk-parts-list");
const modeTabs = document.querySelector("sk-mode-tabs");
const langSwitch = document.querySelector("sk-lang-switch");
const assembleBar = document.querySelector("sk-assemble-bar");
const challenge = document.querySelector("sk-challenge");
const layout = document.querySelector(".layout");
const page = [document.querySelector(".site-header"), document.querySelector(".layout")];
let intro = null;

const sheetLabels = (lang) => ({ open: t(lang, "sheetOpen"), close: t(lang, "sheetClose") });
const sheet = createBottomSheet({
  sheet: document.querySelector(".layout__panel"),
  handle: document.querySelector(".sheet-handle"),
  content: [panel, partsList],
  media: matchMedia(SHEET_QUERY),
  labels: sheetLabels(store.lang()),
  onCover: (covered) => coverStage(covered),
});

// The sheet is fixed to the bottom of the screen; the stage learns how much of itself that hides.
function coverStage(covered) {
  const hidden = stage.getBoundingClientRect().bottom - (window.innerHeight - covered);
  stage.setAttribute("inset-bottom", String(Math.max(0, Math.round(hidden))));
}

// Events out of components, into the store.
document.addEventListener("sk-part-pick", (event) => store.selectPart(event.detail.id));
document.addEventListener("sk-mode-change", (event) => store.setMode(event.detail.mode));
document.addEventListener("sk-lang-change", (event) => store.setLang(event.detail.lang));
document.addEventListener("sk-assemble-change", (event) => store.setBuilt(event.detail.built));
document.addEventListener("sk-intro-progress", (event) => store.setIntro(event.detail.progress));
document.addEventListener("sk-intro-done", () => finishIntro());
document.addEventListener("sk-catalog-retry", () => {
  loadCatalog();
  if (!store.openStrings()) loadOpenStrings();
  if (!store.assembly()) loadAssembly();
});

// Play: the stage says which string sounds; the player makes the sound at that string's pitch.
const player = createStringPlayer();
const frequencyOf = (id) => store.openStrings()?.find((string) => string.partId === id)?.frequencyHz;
document.addEventListener("sk-pluck", (event) => {
  const frequency = frequencyOf(event.detail.id);
  if (frequency) player.pluck(frequency);
});
document.addEventListener("sk-bow", (event) => {
  const frequency = frequencyOf(event.detail.id);
  if (frequency) player.bow(event.detail.id, frequency, event.detail.level);
});

// The curtain intro plays on the first visit only (PLAN.md, Experience flow). The page stays
// hidden (base.css) until this has decided, so the page never flashes before the curtain.
function startIntro() {
  try {
    const play = shouldPlayIntro({
      seen: introSeen(),
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      partLink: Boolean(parseHash(location.hash)),
    });
    if (!play) return;
    intro = document.createElement("sk-intro");
    intro.setAttribute("lang", store.lang());
    store.setIntro(0);
    document.body.append(intro);
  } finally {
    document.documentElement.dataset.started = "";
  }
}

function finishIntro() {
  if (!intro) return;
  const hadFocus = intro.contains(document.activeElement);
  rememberIntroSeen();
  store.setIntro(null);
  intro.remove();
  intro = null;
  if (hadFocus) stage.focus({ preventScroll: true }); // keyboard users carry on at the violin
}

// The parts catalog comes from the server. A newer request makes an older one stale (Week 6).
let catalogRequest = null;
async function loadCatalog() {
  catalogRequest?.abort();
  const request = new AbortController();
  catalogRequest = request;
  store.setCatalogStatus("loading");
  try {
    const catalog = await fetchCatalog(API, { signal: request.signal });
    if (catalogRequest === request) store.setCatalog(catalog);
  } catch (error) {
    if (request.signal.aborted) return;
    console.warn("Parts catalog failed to load.", error);
    store.setCatalogStatus("error");
  }
}

// The open strings (notes and pitches) come from the server too. Play waits for them.
let stringsRequest = null;
async function loadOpenStrings() {
  stringsRequest?.abort();
  const request = new AbortController();
  stringsRequest = request;
  try {
    const strings = await fetchOpenStrings(API, { signal: request.signal });
    if (stringsRequest === request) store.setOpenStrings(strings);
  } catch (error) {
    if (request.signal.aborted) return;
    console.warn("Open strings failed to load; Play stays off.", error);
    store.setOpenStrings(null);
  }
}

// The build order Assemble mode follows comes from the server as well. Assemble waits for it.
let assemblyRequest = null;
async function loadAssembly() {
  assemblyRequest?.abort();
  const request = new AbortController();
  assemblyRequest = request;
  try {
    const steps = await fetchAssembly(API, { signal: request.signal });
    if (assemblyRequest === request) store.setAssembly(steps);
  } catch (error) {
    if (request.signal.aborted) return;
    console.warn("Assembly steps failed to load; Assemble stays off.", error);
    store.setAssembly(null);
  }
}

// Store into component attributes. Each effect re-runs only when its own signal changes.
const setAttr = (element, name, value) => {
  if (value) element.setAttribute(name, value);
  else element.removeAttribute(name);
};

effect(() => {
  const catalog = store.catalog();
  panel.catalog = catalog;
  partsList.catalog = catalog;
});

effect(() => {
  panel.setAttribute("status", store.catalogStatus());
});

effect(() => {
  const id = store.selectedPart();
  setAttr(stage, "selected", id);
  setAttr(stage, "selected-group", store.catalog()?.findPart(id)?.group);
  setAttr(panel, "part", id);
  setAttr(partsList, "selected", id);
  if (id) sheet.setOpen(true);
});

effect(() => {
  stage.openStrings = store.openStrings() ?? [];
  modeTabs.setAttribute("available", store.availableModes().join(" "));
});

effect(() => {
  stage.assembly = store.assembly() ?? [];
});

// Each build step is named by its group, in the page language (names come from the catalog).
effect(() => {
  const catalog = store.catalog();
  const lang = store.lang();
  assembleBar.steps = (store.assembly() ?? []).map((step) => {
    const group = catalog?.findGroup(step.group);
    return group ? pickName(group, lang) : { text: step.group, lang: "en" };
  });
});

effect(() => {
  const built = String(store.built());
  stage.setAttribute("built", built);
  assembleBar.setAttribute("built", built);
});

// Challenge takes the whole page: the stage and the panel are hidden and the 3D stage sleeps
// (no frames drawn), so a live game never competes with the violin for the computer's power.
effect(() => {
  const mode = store.mode();
  const challengeMode = mode === "challenge";
  modeTabs.setAttribute("mode", mode);
  layout.dataset.mode = mode;
  stage.toggleAttribute("asleep", challengeMode);
  if (!challengeMode) stage.setAttribute("mode", mode);
  challenge.hidden = !challengeMode;
  assembleBar.hidden = mode !== "assemble";
  if (mode !== "play") player.stopAll();
});

// While the intro plays the rest of the page waits: out of reach for Tab and screen readers,
// and moved by --intro-settle (layout.css) as the violin settles and the panel slides in.
effect(() => {
  const progress = store.intro();
  const playing = progress !== null;
  document.body.toggleAttribute("data-intro", playing);
  page.forEach((element) => { element.inert = playing; });
  if (!playing) {
    stage.removeAttribute("intro");
    document.body.style.removeProperty("--intro-settle");
    return;
  }
  const { camera, settle } = introPhases(progress);
  stage.setAttribute("intro", camera.toFixed(4));
  document.body.style.setProperty("--intro-settle", settle.toFixed(4));
});

effect(() => {
  const lang = store.lang();
  document.documentElement.lang = lang;
  [stage, panel, partsList, modeTabs, langSwitch, assembleBar, intro, challenge].forEach((element) => element?.setAttribute("lang", lang));
  sheet.setLabels(sheetLabels(lang));
});

// A newly chosen part's info is shown from the top, even if the panel was scrolled down.
keepPanelTopInView({ box: document.querySelector(".layout__panel"), selected: store.selectedPart });

startIntro();
startRouter(store);
loadCatalog();
loadOpenStrings();
loadAssembly();
