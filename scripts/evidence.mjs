// Collects the evidence for the report (PLAN.md, "Evidence for the report") in Chromium and prints
// it as Markdown: frame gaps during the intro, memory after opening and closing parts 20 times,
// main thread time with and without the echo Worker, echo build time JS versus WebAssembly
// (5 runs, median) and layout shift on first load.
//
//   npm run dev                 (in one terminal: the site at http://127.0.0.1:8787)
//   npm run evidence            (in another; add -- --show to watch it in a real window,
//                                which uses the computer's graphics card, so frame times are real)
//   npm run evidence -- --url https://soulkey.shop    (measure the live site instead)
//
// Needs Playwright once: npm install --no-save playwright && npx playwright install chromium
// Nothing here changes the site; it only opens it, scrolls, clicks parts and reads timings.
import { createRequire } from "node:module";
import { frameGaps, layoutShiftScore, markdownTable, median, summarizeGaps, toMiB } from "./evidence-stats.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const base = option("--url", "http://127.0.0.1:8787").replace(/\/$/, "");
const show = args.includes("--show");
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 800 };
const ROUNDS = 20; // parts opened and closed
const ECHO_RUNS = 5;
const SAMPLE_RATE = 48000; // most devices (hall-echo.js USUAL_SAMPLE_RATE)
const INTRO_STEPS = 240; // about 4 seconds of scrolling at 60 frames a second

function loadPlaywright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch {
    console.error("Playwright is not installed. Install it once (it is not saved in package.json):");
    console.error("  npm install --no-save playwright && npx playwright install chromium");
    process.exit(1);
  }
}

async function partIds() {
  const response = await fetch(`${base}/api/instruments/violin`).catch(() => null);
  if (!response?.ok) {
    console.error(`The site does not answer at ${base}. Start it first with \`npm run dev\`.`);
    process.exit(1);
  }
  const violin = await response.json();
  return violin.groups.flatMap((group) => group.parts.map((part) => part.id));
}

const wait = (page, ms) => page.waitForTimeout(ms);
const SEEN = () => {
  try { localStorage.setItem("soulkey.introSeen", "1"); } catch { /* private mode */ }
};
const WATCH_SHIFTS = () => {
  window.__evidenceShifts = [];
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) window.__evidenceShifts.push({ value: entry.value, hadRecentInput: entry.hadRecentInput });
  }).observe({ type: "layout-shift", buffered: true });
};

async function openPage(browser, { viewport = DESKTOP, returning = true, hash = "" } = {}) {
  const context = await browser.newContext({ viewport });
  if (returning) await context.addInitScript(SEEN);
  await context.addInitScript(WATCH_SHIFTS);
  const page = await context.newPage();
  await page.goto(`${base}/${hash}`, { waitUntil: "networkidle" });
  await wait(page, 2000); // the model and the first frames
  return { context, page };
}

async function graphicsCard(page) {
  return page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
  });
}

// 1. Layout shift on first load: a first visit (curtain) and a return visit, desktop and phone.
async function layoutShift(browser) {
  const rows = [["Load", "Screen", "Layout shift (CLS)"]];
  for (const [screen, viewport] of [["desktop 1280x800", DESKTOP], ["phone 390x800", PHONE]]) {
    for (const [label, returning] of [["first visit (curtain)", false], ["return visit", true]]) {
      const { context, page } = await openPage(browser, { viewport, returning });
      await wait(page, 1000);
      const score = layoutShiftScore(await page.evaluate(() => window.__evidenceShifts));
      rows.push([label, screen, score]);
      await context.close();
    }
  }
  return rows;
}

// 2. Frame gaps while the intro is scrolled from the closed curtain to Explore.
async function introFrames(browser) {
  const { context, page } = await openPage(browser, { returning: false });
  const times = await page.evaluate(async (steps) => {
    const scroller = document.querySelector(".intro__scroller");
    if (!scroller) return null;
    const range = scroller.scrollHeight - scroller.clientHeight;
    const stamps = [];
    await new Promise((done) => {
      let step = 0;
      const tick = (time) => {
        stamps.push(time);
        if (step > steps) return done();
        scroller.scrollTop = range * (step / steps);
        step += 1;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return stamps;
  }, INTRO_STEPS);
  await context.close();
  return times ? summarizeGaps(frameGaps(times)) : null;
}

// 3. Memory after opening and closing parts 20 times (JavaScript heap after garbage collection, DOM).
async function partMemory(browser, ids) {
  const { context, page } = await openPage(browser);
  const cdp = await context.newCDPSession(page);
  const measure = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = await cdp.send("Runtime.getHeapUsage");
    const dom = await cdp.send("Memory.getDOMCounters");
    return { heap: toMiB(heap.usedSize), nodes: dom.nodes, listeners: dom.jsEventListeners };
  };
  const openAndClose = async (id) => {
    await page.evaluate((part) => { location.hash = `#/part/${part}`; }, id);
    await wait(page, 900); // camera flight and panel rows
    await page.evaluate(() => { location.hash = "#/"; });
    await wait(page, 500);
  };
  const atLoad = await measure();
  await openAndClose(ids[0]); // the first part warms up what is built once (panel, glow)
  const afterFirst = await measure();
  for (let round = 1; round <= ROUNDS; round++) await openAndClose(ids[round % ids.length]);
  const afterAll = await measure();
  await context.close();
  return [
    ["Moment", "JS heap (MiB)", "DOM nodes", "Event listeners"],
    ["page loaded", atLoad.heap, atLoad.nodes, atLoad.listeners],
    ["after 1 part opened and closed", afterFirst.heap, afterFirst.nodes, afterFirst.listeners],
    [`after ${ROUNDS} more`, afterAll.heap, afterAll.nodes, afterAll.listeners],
  ];
}

// 4 and 5. The echo: JavaScript versus WebAssembly on the same thread, and the main thread
// with the build on it versus the build in the echo Worker.
async function echo(browser) {
  const { context, page } = await openPage(browser);
  const result = await page.evaluate(async ({ runs, sampleRate }) => {
    const { buildHallEcho, HALL_ECHO } = await import("/js/audio/echo-recipe.js");
    const { pickEchoBuilder, timedBuild } = await import("/js/audio/echo-engines.js");
    const js = [];
    for (let i = 0; i < runs; i++) {
      const started = performance.now();
      buildHallEcho(sampleRate, HALL_ECHO);
      js.push(performance.now() - started);
    }
    const builder = await pickEchoBuilder();
    const wasm = builder.engine === "wasm" ? Array.from({ length: runs }, () => timedBuild(builder, sampleRate).ms) : null;

    // The same build in the echo Worker: the main thread only posts the request and takes the
    // answer (its buffers are moved, not copied), so it is free while the Worker builds.
    const worker = new Worker("/js/workers/echo-worker.js", { type: "module" });
    const inWorker = [];
    const posting = [];
    let engine = null;
    for (let i = 0; i < runs; i++) {
      const answer = await new Promise((done) => {
        worker.onmessage = ({ data }) => done(data);
        const started = performance.now();
        worker.postMessage({ id: i + 1, sampleRate });
        posting.push(performance.now() - started);
      });
      inWorker.push(answer.ms);
      engine = answer.engine;
    }
    worker.terminate();
    return { js, wasm, inWorker, posting, engine };
  }, { runs: ECHO_RUNS, sampleRate: SAMPLE_RATE });
  await context.close();
  const ms = (values) => (values ? `${Math.round(median(values) * 100) / 100} ms` : "not compiled yet (`npm run build:echo`)");
  const list = (values) => (values ? values.map((value) => Math.round(value * 100) / 100).join(", ") : "");
  return {
    engines: [
      ["Builder (main thread, 48 kHz)", `Median of ${ECHO_RUNS}`, "Every run (ms)"],
      ["JavaScript", ms(result.js), list(result.js)],
      ["WebAssembly (Rust)", ms(result.wasm), list(result.wasm)],
    ],
    mainThread: [
      ["Where the echo is built", `Main thread busy per build (median of ${ECHO_RUNS})`, "Build time where it runs"],
      ["on the main thread (no Worker)", ms(result.js), ms(result.js)],
      [`in the echo Worker (${result.engine === "wasm" ? "WebAssembly" : "JavaScript"})`, `${ms(result.posting)} (posting the request)`, ms(result.inWorker)],
    ],
  };
}

const { chromium } = loadPlaywright();
const ids = await partIds();
const browser = await chromium.launch({ headless: !show });
const probe = await openPage(browser);
const card = await graphicsCard(probe.page);
const version = browser.version();
await probe.context.close();

const shifts = await layoutShift(browser);
const intro = await introFrames(browser);
const memory = await partMemory(browser, ids);
const hall = await echo(browser);
await browser.close();

const introRows = intro
  ? [["Frames", "Median gap", "95th percentile", "Longest gap", "Gaps over 50 ms"],
    [intro.frames, `${intro.medianMs} ms`, `${intro.p95Ms} ms`, `${intro.maxMs} ms`, intro.longGaps]]
  : [["Result"], ["The intro did not show (was it already seen?)"]];

console.log(`# Soul Key evidence

Measured ${new Date().toLocaleDateString("en-CA")} on ${base} with Chromium ${version} (${show ? "window" : "headless"}), graphics: ${card}.
Desktop 1280x800 unless the row says otherwise. Frame gaps depend on the graphics card: measure with \`--show\` on a real computer for the report.

## Frame gaps during the intro

The intro scrolled from the closed curtain to Explore in ${INTRO_STEPS} steps, one per frame.

${markdownTable(introRows)}

## Memory after opening and closing parts ${ROUNDS} times

Measured after garbage collection.

${markdownTable(memory)}

## Main thread time with and without the echo Worker

${markdownTable(hall.mainThread)}

## Echo build time, JavaScript versus WebAssembly

${markdownTable(hall.engines)}

## Layout shift on first load

${markdownTable(shifts)}
`);
