// Chooses how the echo Worker builds the echo: the Rust WebAssembly builder when it has been
// compiled (Week 8), otherwise the JavaScript recipe (same steps, same sound).
// `loadWasm` is passed in, so tests can try both paths without a browser.
import { HALL_ECHO, buildHallEcho } from "./echo-recipe.js";

export const WASM_GLUE_URL = new URL("../workers/echo-wasm/echo_rs.js", import.meta.url).href;

const loadWasmGlue = () => import(WASM_GLUE_URL);

function jsBuilder(settings) {
  return { engine: "js", build: (sampleRate) => buildHallEcho(sampleRate, settings) };
}

function wasmBuilder(glue, settings) {
  const s = settings;
  return {
    engine: "wasm",
    build(sampleRate) {
      const both = glue.build_hall_echo(sampleRate, s.lengthSeconds, s.decaySeconds, s.preDelaySeconds, s.brightStartHz, s.brightEndHz, s.seed);
      const half = both.length / 2;
      return { left: both.slice(0, half), right: both.slice(half) };
    },
  };
}

export async function pickEchoBuilder({ loadWasm = loadWasmGlue, settings = HALL_ECHO } = {}) {
  try {
    const glue = await loadWasm();
    if (typeof glue?.default !== "function" || typeof glue.build_hall_echo !== "function") return jsBuilder(settings);
    await glue.default(); // wasm-pack's init: fetches and starts echo_rs_bg.wasm
    return wasmBuilder(glue, settings);
  } catch (error) {
    console.warn("WebAssembly echo builder failed to start; using JavaScript.", error);
    return jsBuilder(settings);
  }
}

// Builds one echo and measures how long it took (evidence for the report: JS versus WebAssembly).
export function timedBuild(builder, sampleRate, now = () => performance.now()) {
  const started = now();
  const { left, right } = builder.build(sampleRate);
  return { sampleRate, engine: builder.engine, ms: now() - started, left, right };
}
