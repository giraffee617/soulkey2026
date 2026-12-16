// Where the site's data comes from. The same Worker serves the pages and the API,
// so every request goes to this site's own address (no CORS, no second server).
// Everything is asked for under one instrument, so the server only ever answers with violin data.
export const INSTRUMENT = "violin";
export const API_ROOT = "/api";
export const API = `${API_ROOT}/instruments/${INSTRUMENT}`;
