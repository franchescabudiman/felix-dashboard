// F.E.L.I.X. service worker: caches only versioned static files (scripts, styles, fonts, icons) so the installed app
// opens fast. Pages, /api and anything with approvals or messages always go to the network and are never stored.
// One cache per build (the page registers /sw.js?v=<build id>); activate deletes every older one.
const CACHE = `felix-static-${new URL(self.location.href).searchParams.get("v") || "dev"}`;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (!u.pathname.startsWith("/_next/static/") && !u.pathname.startsWith("/icons/")) return;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request)) ?? fetch(e.request).then((r) => {
    if (r.ok && r.type === "basic") c.put(e.request, r.clone());
    return r;
  })));
});
