import assets from "felix-assets";
import { verifyAccess, type AccessEnv } from "./access.ts";
import { handleApi, type Env } from "./worker.ts";

/**
 * The Cloudflare Pages worker (_worker.js, built by scripts/build-cloud.mjs). Every request must carry a valid
 * Cloudflare Access token for Franchesca's email. Then /api/cloud/* goes to the API and everything else is the static
 * site, embedded in this file (Pages' asset upload does not work through the cloud lane's proxy).
 * shortcut: the whole site is inlined (about 3.5 MB before compression, under the free 3 MB compressed limit); move
 * assets to KV, like scripts/deploy-portfolio.py, if the bundle outgrows it.
 */
const SEC = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "x-robots-tag": "noindex" };
const bodies = new Map<string, Uint8Array<ArrayBuffer>>();

function asset(path: string): Response | null {
  const key = [path, `${path.replace(/\/$/, "")}.html`, `${path}index.html`].find((k) => k in assets);
  if (!key) return null;
  const [type, b64] = assets[key];
  let body = bodies.get(key);
  if (!body) bodies.set(key, (body = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
  const cache = path.startsWith("/_next/static/") ? "public, max-age=31536000, immutable" : "no-cache";
  return new Response(body, { headers: { ...SEC, "content-type": type, "cache-control": cache } });
}

export default {
  async fetch(req: Request, env: Env & AccessEnv): Promise<Response> {
    const url = new URL(req.url);
    const api = url.pathname.startsWith("/api/");
    try {
      await verifyAccess(req, env);
    } catch (e) {
      const status = (e as { status?: number }).status ?? 403;
      return api ? Response.json({ error: (e as Error).message }, { status, headers: SEC }) : new Response((e as Error).message, { status, headers: SEC });
    }
    if (url.pathname.startsWith("/api/cloud/")) {
      const res = await handleApi(req, env);
      Object.entries(SEC).forEach(([k, v]) => res.headers.set(k, v));
      return res;
    }
    // The Mac-only routes (/api/health, /api/agent/ask, ...) do not exist here, so the page knows it is in the cloud.
    if (api) return Response.json({ error: "This works on the Mac only." }, { status: 404, headers: SEC });
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: SEC });
    return asset(decodeURIComponent(url.pathname)) ?? new Response(asset("/404.html")?.body ?? "Not found", { status: 404, headers: { ...SEC, "content-type": "text/html; charset=utf-8" } });
  },
};
