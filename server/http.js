// Small HTTP helpers shared by every module: JSON answers, "not found" errors and the router.

// minutes: how long browsers may reuse the answer (0 means always ask again).
export function json(data, { status = 200, minutes = 0 } = {}) {
  const headers = minutes ? { "Cache-Control": `public, max-age=${minutes * 60}` } : {};
  return Response.json(data, { status, headers });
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
