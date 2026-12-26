// Keeps the site working when its own host is down: every page, script and style this browser has opened is kept, and
// used whenever the host does not answer. Always asks the host first, so a new version is used as soon as it is up.
// Only this site's own files: the chain (RPCs), data hosts and everything else go straight to the network.
const CACHE = "b0x-site-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (/\/data\/|\.json$/.test(url.pathname)) return; // data files have their own checks and caches
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(req, { signal: ctl.signal }); clearTimeout(t);
      if (res.ok && res.type === "basic") cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = await cache.match(req) || await cache.match(req, { ignoreSearch: true }); // ?v= stamps and ?chain= links
      if (hit) return hit;
      throw err;
    }
  })());
});
