// The concert hall echo, main thread side (PLAN.md: "Concert hall echo on every sound").
// The echo Worker builds the echo (Week 7, Rust WebAssembly when compiled, Week 8); this module
// asks for it, keeps it, and puts it between the sound output and the speakers:
//
//   input ──► destination              (the plain note)
//   input ──► convolver ──► wet gain ──► destination   (the hall around it)
//
// Week 6: one status value, stale answers ignored, a size limited cache, AbortController cleanup.
import { createSignal } from "../framework/signal.js";

export const WET_LEVEL = 0.35; // how loud the hall is next to the plain note (tuned by ear)
export const USUAL_SAMPLE_RATE = 48000; // most devices; if the AudioContext differs, the echo is built again

const workerUrl = () => new URL("../workers/echo-worker.js", import.meta.url);
const defaultWorker = () => new Worker(workerUrl(), { type: "module" });
const isAbort = (error) => error?.name === "AbortError";

export function createHallEcho({ makeWorker = defaultWorker, limit = 2 } = {}) {
  const [status, setStatus] = createSignal("idle"); // idle | building | ready | failed
  const cache = new Map(); // sampleRate -> { promise, state }, oldest first
  const waiting = new Map(); // request id -> { resolve, reject }
  let worker = null;
  let lifetime = null;
  let nextId = 0;
  let latest = null; // only the newest request may change the status

  const show = (entry) => {
    if (latest === entry) setStatus(entry.state);
  };

  const rejectAll = (error) => {
    waiting.forEach(({ reject }) => reject(error));
    waiting.clear();
  };

  function startWorker() {
    if (worker) return worker;
    lifetime = new AbortController();
    worker = makeWorker();
    const { signal } = lifetime;
    worker.addEventListener("message", ({ data }) => {
      const job = waiting.get(data?.id);
      if (!job) return; // stale or unknown answer
      waiting.delete(data.id);
      if (data.error) job.reject(new Error(data.error));
      else job.resolve(data);
    }, { signal });
    worker.addEventListener("error", (event) => {
      event.preventDefault?.();
      rejectAll(new Error(event.message || "The echo worker stopped."));
    }, { signal });
    return worker;
  }

  function ask(sampleRate) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      waiting.set(id, { resolve, reject });
      startWorker().postMessage({ id, sampleRate });
    });
  }

  // Starts building the echo for this sample rate (call it at load time). Returns a promise of the echo.
  function prepare(sampleRate = USUAL_SAMPLE_RATE) {
    let entry = cache.get(sampleRate);
    if (entry) {
      cache.delete(sampleRate); // mark as most recently used
    } else {
      entry = { state: "building" };
      entry.promise = ask(sampleRate).then(
        (echo) => {
          entry.state = "ready";
          show(entry);
          return echo;
        },
        (error) => {
          entry.state = "failed";
          if (cache.get(sampleRate) === entry) cache.delete(sampleRate); // the next try asks again
          show(entry);
          throw error;
        },
      );
      entry.promise.catch(() => {}); // callers handle it; avoid an unhandled rejection here
    }
    cache.set(sampleRate, entry);
    if (cache.size > limit) cache.delete(cache.keys().next().value);
    latest = entry;
    show(entry);
    return entry.promise;
  }

  // Puts the hall between `input` and `destination`. The plain note plays at once; the hall joins
  // as soon as the echo is ready. Returns a function that undoes every connection it made.
  function attach(context, input, destination = context.destination) {
    const convolver = context.createConvolver();
    const wet = context.createGain();
    wet.gain.value = WET_LEVEL;
    input.connect(destination);
    input.connect(convolver);
    convolver.connect(wet);
    wet.connect(destination);
    let attached = true;

    prepare(context.sampleRate).then(
      ({ left, right }) => {
        if (!attached) return;
        const buffer = context.createBuffer(2, left.length, context.sampleRate);
        buffer.copyToChannel(left, 0);
        buffer.copyToChannel(right, 1);
        convolver.buffer = buffer;
      },
      (error) => {
        if (!isAbort(error)) console.warn("The hall echo is not available; notes play without it.", error);
      },
    );

    return function detach() {
      if (!attached) return;
      attached = false;
      input.disconnect(destination);
      input.disconnect(convolver);
      convolver.disconnect();
      wet.disconnect();
    };
  }

  // Stops the worker and forgets every echo.
  function dispose() {
    lifetime?.abort();
    worker?.terminate();
    worker = null;
    rejectAll(new DOMException("The hall echo was closed.", "AbortError"));
    cache.clear();
    latest = null;
    setStatus("idle");
  }

  return { status, prepare, attach, dispose };
}

// The one hall echo the site uses. Nothing starts until `prepare` or `attach` is called.
export const hallEcho = createHallEcho();
