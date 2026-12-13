// The build order Assemble mode follows, fetched from the server (GET /api/instruments/violin/assembly).
// The server owns it: one step per group of parts, in the order a violin is put together.
// Taking it apart is the same list read backwards.

// Checks the JSON has the shape Assemble mode needs, so a bad response fails clearly.
export function createAssembly(json) {
  if (!json || !Array.isArray(json.steps) || !json.steps.length) {
    throw new Error("The assembly steps are missing.");
  }
  return json.steps.map((step) => {
    const { group, parts } = step ?? {};
    if (typeof group !== "string" || !group || !Array.isArray(parts) || !parts.length || !parts.every((id) => typeof id === "string" && id)) {
      throw new Error(`The assembly has a broken step: ${group || "(no group)"}`);
    }
    return { group, parts: [...parts] };
  });
}

export async function fetchAssembly(api, { signal, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(`${api}/assembly`, { signal });
  if (!response.ok) throw new Error(`The API answered ${response.status}.`);
  return createAssembly(await response.json());
}
