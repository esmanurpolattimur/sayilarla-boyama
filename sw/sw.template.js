/* Service worker: uygulama kabuğunu kurulumda, açılan sayfa paketlerini çalışma anında önbelleğe alır. */
const PRECACHE = __PRECACHE__; // derlemede doldurulur
const SHELL = "shell-";
const PAGES = "pages-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL + PRECACHE.version);
      await cache.addAll(PRECACHE.files.map((f) => new Request(f, { cache: "reload" })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const current = SHELL + PRECACHE.version;
      for (const k of await caches.keys()) if (k.startsWith(SHELL) && k !== current) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Sayfa listesi: önce ağ (yeni sayfalar görünsün), çevrimdışıysa önbellek
  if (url.pathname.endsWith("/pages/index.json")) {
    event.respondWith(
      (async () => {
        try {
          const net = await fetch(req, { cache: "no-cache" });
          const c = await caches.open(PAGES);
          await c.put(req, net.clone());
          return net;
        } catch {
          return (await caches.match(req, { ignoreVary: true })) || Response.error();
        }
      })(),
    );
    return;
  }

  // Sayfa paketleri: önbellek önce, yoksa ağdan alıp önbelleğe koy
  if (url.pathname.includes("/pages/")) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req, { ignoreVary: true });
        if (hit) return hit;
        const net = await fetch(req);
        if (net.ok) (await caches.open(PAGES)).put(req, net.clone());
        return net;
      })(),
    );
    return;
  }

  // Uygulama kabuğu: önbellek önce; gezinmelerde index'e düş
  event.respondWith(
    (async () => {
      const hit = await caches.match(req, { ignoreSearch: req.mode === "navigate", ignoreVary: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch (e) {
        if (req.mode === "navigate") {
          const idx = await caches.match("./", { ignoreVary: true });
          if (idx) return idx;
        }
        throw e;
      }
    })(),
  );
});
