// The recorded string sounds, listed by the API Worker (GET /api/sounds).
// The server owns the list and says which recordings are uploaded (`url`); the frontend only reads it.
const TECHNIQUES = ["pluck", "bow"];

// Checks the JSON has the shape the sound bank needs, so a bad response fails clearly.
export function createSoundList(json) {
  if (!json || !Array.isArray(json.sounds)) throw new Error("The sound list is missing.");
  return json.sounds.map((sound) => {
    const { id, partId, technique, url, credit } = sound ?? {};
    const urlOk = url === null || (typeof url === "string" && url.startsWith("/api/sounds/"));
    if (typeof id !== "string" || typeof partId !== "string" || !TECHNIQUES.includes(technique) || !urlOk) {
      throw new Error(`The sound list has a broken sound: ${id ?? "(no id)"}`);
    }
    return { id, partId, technique, url, credit: credit ?? null };
  });
}

export async function fetchSoundList(base, { signal, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(`${base}/api/sounds`, { signal });
  if (!response.ok) throw new Error(`The API answered ${response.status}.`);
  return createSoundList(await response.json());
}
