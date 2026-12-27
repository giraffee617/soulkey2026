// The violin parts catalog, fetched from the server (GET /api/instruments/violin).
// The server owns the data; the frontend only reads it.
// The server sends groups with their parts inside; the site also keeps one flat list of parts.

// Checks the JSON has the shape the site needs, so a bad response fails clearly.
export function createCatalog(json) {
  if (!json || !Array.isArray(json.groups) || !json.groups.every((group) => Array.isArray(group?.parts))) {
    throw new Error("The parts catalog is missing its groups or parts.");
  }
  const groups = json.groups.map(({ parts, ...group }) => group);
  const parts = json.groups.flatMap((group) => group.parts.map((part) => ({ ...part, group: group.id })));
  parts.forEach((part) => {
    if (!part.id || !part.name?.en) {
      throw new Error(`The parts catalog has a broken part: ${part.id ?? "(no id)"}`);
    }
  });
  return {
    groups,
    parts,
    ids: parts.map((part) => part.id),
    findPart: (id) => parts.find((part) => part.id === id) ?? null,
    findGroup: (id) => groups.find((group) => group.id === id) ?? null,
  };
}

export async function fetchCatalog(api, { signal, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(api, { signal });
  if (!response.ok) throw new Error(`The API answered ${response.status}.`);
  return createCatalog(await response.json());
}

// Text in the chosen language, or English when that translation is missing.
export function localText(field, lang) {
  return field?.[lang] || field?.en || "";
}

// A part's or group's name in the chosen language, or the English name when that translation is
// still empty, together with the language it really is in. The page marks an English name as
// English (lang="en"), so a screen reader reads it with an English voice (WCAG 3.1.2).
export function pickName(item, lang) {
  const own = item?.name?.[lang];
  if (own) return { text: own, lang };
  return { text: item?.name?.en || "", lang: "en" };
}
