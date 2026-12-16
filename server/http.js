// Small HTTP helpers shared by every module: JSON answers, "not found" errors and the router.

// minutes: how long browsers may reuse the answer (0 means always ask again).
export function json(data, { status = 200, minutes = 0 } = {}) {
  const headers = minutes ? { "Cache-Control": `public, max-age=${minutes * 60}` } : {};
  return Response.json(data, { status, headers });
}

// The same, with an ETag (a fingerprint of the body). When the browser already has this exact
// answer it sends the fingerprint back, and gets an empty 304 instead of the data again.
export async function jsonWithTag(request, data, { minutes = 0 } = {}) {
  const body = JSON.stringify(data);
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(body));
  const tag = `"${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}"`;
  const headers = { ETag: tag, "Cache-Control": minutes ? `public, max-age=${minutes * 60}` : "no-cache" };
  if (request.headers.get("If-None-Match") === tag) return new Response(null, { status: 304, headers });
  return new Response(body, { headers: { ...headers, "Content-Type": "application/json" } });
}

// A service throws this when a rule says "show nothing". The router turns it into a 404.
export class NotFound extends Error {}

// Routes are written like "/api/instruments/:instrument/parts/:part".
// Each ":name" becomes params.name in the controller.
export function createRouter(routes) {
  const compiled = routes.map(([method, path, handler]) => ({
    method,
    handler,
    pattern: new RegExp(`^${path.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`),
  }));

  return async function handle(request, env) {
    const { pathname } = new URL(request.url);
    for (const route of compiled) {
      const found = route.method === request.method && route.pattern.exec(pathname);
      if (!found) continue;
      try {
        return await route.handler({ request, env, params: found.groups ?? {} });
      } catch (error) {
        if (error instanceof NotFound) return json({ error: error.message }, { status: 404 });
        console.error(error);
        return json({ error: "Server error" }, { status: 500 });
      }
    }
    return json({ error: "Not found" }, { status: 404 });
  };
}
