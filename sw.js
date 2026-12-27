// Newest forecast when there is signal; the last one loaded when there is not.
const C = "csm-v23";
const FILES = ["./", "index.html", "live.js", "ocean.js", "radar.js", "nowcast.js", "bahamas.json", "zones.js", "install.js", "visits.js", "depth.json", "sat_near.jpg", "sat_wide.jpg", "manifest.webmanifest", "icon-192.png"];
self.addEventListener("install", e =>
  e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e =>
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== C).map(n => caches.delete(n))))
    .then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  const own = u.origin === location.origin;
  if (r.method !== "GET" || !(own || /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))) return;
  const net = (own ? fetch(r.url, { cache: "no-cache", redirect: r.mode === "navigate" ? "manual" : "follow" }) : fetch(r)).then(res => {
    if (res.ok || res.type === "opaque") {
      const copy = res.clone();
      return caches.open(C).then(c => c.put(r, copy)).then(() => res);
    }
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  const slow = new Promise((_, no) => setTimeout(no, 6000));   // weak signal offshore
  e.respondWith(Promise.race([net, slow]).catch(() =>
    caches.match(r, { ignoreSearch: true }).then(hit => hit || net)));
});
