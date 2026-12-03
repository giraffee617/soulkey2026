// Recorded string sounds from R2, ready to play (PLAN.md week 2: "sounds in R2").
// The bank asks the API which recordings exist, then fetches and decodes one the first time it is needed.
// `buffer()` gives null for a string with no recording, so the player keeps its synthesized stand-in.
//
// Week 6: one status value, stale answers ignored, a size limited cache, AbortController cleanup.
import { createSignal } from "../framework/signal.js";
import { API } from "../data/api.js";
import { fetchSoundList } from "../data/sounds.js";

const keyOf = (partId, technique) => `${partId}:${technique}`;
const abortError = (signal) => signal.reason ?? new DOMException("Aborted", "AbortError");
const isAbort = (error) => error?.name === "AbortError";
const defaultDecode = (context, data) => context.decodeAudioData(data);

// Lets one caller stop waiting without cancelling the shared download other callers still need.
function untilAborted(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", onAbort); resolve(value); },
      (error) => { signal.removeEventListener("abort", onAbort); reject(error); },
    );
  });
}

export function createSoundBank({ api, fetchFn = (...args) => globalThis.fetch(...args), decode = defaultDecode, limit = 8 } = {}) {
  const [status, setStatus] = createSignal("idle"); // idle | loading | ready | failed (the list of sounds)
  const buffers = new Map(); // sound id -> promise of an AudioBuffer, oldest first
  let lifetime = new AbortController(); // dispose() aborts every download in flight
  let list = null; // promise of Map "partId:technique" -> sound
  let run = 0; // only the newest list request may change the status

  // Asks the API which recordings exist (once; again after a failure). Call it at load time.
  function prepare({ signal } = {}) {
    if (!list) {
      const mine = ++run;
      setStatus("loading");
      const pending = fetchSoundList(api, { signal: lifetime.signal, fetchImpl: fetchFn }).then(
        (sounds) => {
          if (mine === run) setStatus("ready");
          return new Map(sounds.map((sound) => [keyOf(sound.partId, sound.technique), sound]));
        },
        (error) => {
          if (mine === run) {
            list = null; // the next prepare() asks again
            setStatus(isAbort(error) ? "idle" : "failed");
          }
          throw error;
        },
      );
      pending.catch(() => {}); // callers get the error; this only stops an "unhandled" warning
      list = pending;
    }
    return untilAborted(list, signal);
  }

  async function download(sound, context) {
    const response = await fetchFn(sound.url, { signal: lifetime.signal }); // the server gives the full path
    if (!response.ok) throw new Error(`Sound ${sound.id}: HTTP ${response.status}`);
    return decode(context, await response.arrayBuffer());
  }

  // The decoded recording for this string and technique ("pluck" or "bow"), or null if none is uploaded.
  async function buffer(partId, technique, context, { signal } = {}) {
    const sound = (await prepare({ signal })).get(keyOf(partId, technique));
    if (!sound?.url) return null;

    let entry = buffers.get(sound.id);
    if (entry) {
      buffers.delete(sound.id); // mark as most recently used
    } else {
      entry = download(sound, context);
      entry.catch(() => {
        if (buffers.get(sound.id) === entry) buffers.delete(sound.id); // failures are never cached
      });
    }
    buffers.set(sound.id, entry);
    if (buffers.size > limit) buffers.delete(buffers.keys().next().value);
    return untilAborted(entry, signal);
  }

  // Stops every download and forgets everything (for example when the stage is removed).
  function dispose() {
    lifetime.abort();
    lifetime = new AbortController();
    run += 1;
    list = null;
    buffers.clear();
    setStatus("idle");
  }

  return { status, prepare, buffer, dispose, size: () => buffers.size };
}

// The site's one bank. Nothing is fetched until prepare() or buffer() is called.
export const soundBank = createSoundBank({ api: API });
