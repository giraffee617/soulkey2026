// Loads every part's info texts from the server in ONE request (GET /api/instruments/violin/parts),
// once per visit. After that, choosing a part reads from memory: no request, no waiting.
// The browser keeps the answer for an hour and then only checks its ETag (an empty 304 if nothing changed).
// Many callers share the one request. A failed request is never kept, so the next try asks again.
export function createPartTexts({ fetchFn = globalThis.fetch.bind(globalThis), api }) {
  let parts = null; // Map of part id -> data, once loaded
  let pending = null; // the one request in flight

  function all() {
    if (parts) return Promise.resolve(parts);
    pending ??= fetchFn(`${api}/parts`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Part texts: HTTP ${response.status}`);
        const body = await response.json();
        parts = new Map((body.parts ?? []).map((part) => [part.id, part]));
        return parts;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  }

  // One part. A signal only stops this caller waiting; the shared request carries on for the others.
  async function load(id, { signal } = {}) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const loaded = parts ?? await new Promise((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      all().then(resolve, reject);
    });
    if (!loaded.has(id)) throw new Error(`Part texts for ${id}: not found`);
    return loaded.get(id);
  }

  // Right now, without waiting: the part's data, or null when it isn't loaded yet.
  const peek = (id) => parts?.get(id) ?? null;

  return { all, load, peek, size: () => parts?.size ?? 0 };
}

// One field in the chosen language, or the English text when that translation is missing.
// Returns the text with its real language, so the page can mark English text as English.
export function pickText(texts, lang, key) {
  const own = texts?.[lang]?.[key];
  if (own) return { text: own, lang };
  const english = texts?.en?.[key];
  return english ? { text: english, lang: "en" } : null;
}
