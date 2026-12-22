// This Worker is independent of the portfolio. The API validates the signed
// Access assertion and shared origin secret before parsing the request body.
const noStore = { "Cache-Control": "private, no-store" };
const problem = (status, code) =>
  Response.json(
    { error: { code, message: "Preview unavailable.", fieldErrors: {} } },
    { status, headers: noStore },
  );
const allowed = [
  "accept",
  "content-type",
  "origin",
  "idempotency-key",
  "x-csrf-token",
  "cf-access-jwt-assertion",
];
function browserResponse(response, api) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  if (api || headers.get("content-type")?.includes("text/html"))
    headers.set("Cache-Control", "private, no-store");
  return new Response(response.body, { status: response.status, headers });
}
export async function handle(request, env, send = fetch) {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || !/^jengapro-preview\.[a-z0-9-]+\.workers\.dev$/.test(url.host))
    return problem(403, "HOST_REQUIRED");
  const assertion = request.headers.get("cf-access-jwt-assertion");
  if (!assertion) return problem(403, "ACCESS_REQUIRED");
  if (url.pathname === "/healthz" || url.pathname.startsWith("/api/v1/")) {
    if (
      !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(env.API_ORIGIN ?? "") ||
      !(env.ORIGIN_SECRET?.length >= 32)
    )
      return problem(503, "SETUP_REQUIRED");
    if (!["GET", "HEAD", "POST", "PATCH"].includes(request.method)) return problem(405, "INVALID_METHOD");
    const headers = new Headers();
    for (const name of allowed) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const session = request.headers
      .get("cookie")
      ?.split(";")
      .map((x) => x.trim())
      .find((x) => /^jp_session=[a-f0-9]{64}$/.test(x));
    if (session) headers.set("cookie", session);
    headers.set("X-JengaPro-Origin", env.ORIGIN_SECRET);
    const dest = new URL(env.API_ORIGIN);
    dest.pathname = url.pathname;
    dest.search = url.search;
    try {
      const response = await send(dest, {
        method: request.method,
        headers,
        body: request.body,
        redirect: "manual",
        cache: "no-store",
      });
      if (response.status >= 300 && response.status < 400) return problem(502, "UNEXPECTED_REDIRECT");
      return browserResponse(response, true);
    } catch {
      return problem(502, "API_UNAVAILABLE");
    }
  }
  if (!["GET", "HEAD"].includes(request.method) || url.pathname.startsWith("/api/"))
    return problem(404, "NOT_FOUND");
  const clean = new Request(url, { method: request.method });
  // Only known client routes receive the SPA shell. Missing JS/CSS must remain 404.
  if (/^\/(app|platform|login|invite|reset|forgot)(\/|$)/.test(url.pathname)) {
    url.pathname = "/";
    url.search = "";
    return browserResponse(await env.ASSETS.fetch(new Request(url, { method: request.method })), false);
  }
  return browserResponse(await env.ASSETS.fetch(clean), false);
}
export default { fetch: (request, env) => handle(request, env) };
