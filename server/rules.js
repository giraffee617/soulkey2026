// The rules every record must pass before it leaves the server.
// Services use these; a record that fails is simply not shown.

export const LANGS = ["en", "mn"];
export const TECHNIQUES = ["pluck", "bow"];

// Ids are lowercase words joined by dashes: "violin", "bridge", "string-g-pluck".
export const isId = (value) => typeof value === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);

export const isHttps = (url) => typeof url === "string" && url.startsWith("https://");

// Instruments, groups and parts need an id and an English name (Mongolian may still be empty).
export const isNamed = (row) => isId(row?.id) && typeof row.name_en === "string" && row.name_en.trim() !== "";

export const isSource = (row) => Boolean(row?.title) && isHttps(row.url);

export const isOpenString = (row) => isId(row?.part_id) && Boolean(row.note) && row.frequency_hz > 0;

export const isSound = (row) => isId(row?.id) && isId(row.part_id) && TECHNIQUES.includes(row.technique) && Boolean(row.file);

// The two names of a record, as the site reads them.
export const nameOf = (row) => ({ en: row.name_en, mn: row.name_mn ?? "" });
