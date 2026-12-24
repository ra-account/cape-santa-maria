/* Counts visits with Abacus (abacus.jasoncameron.dev), a free counter that needs no account. Website only.
   It adds one to a total and one to today's count, Nassau time. The page never shows the numbers.
   One visit = opening the page, unless this browser was already counted in the last 30 minutes.
   Only the time of the last count is kept, on the visitor's own device. Nothing about the visitor is put in the request.
   If the counter is slow or down, the page is unaffected and the visit goes uncounted.
   Read:  /get/cape-santa-maria/total  and  /get/cape-santa-maria/day-2026-12-24  (404 = no visits that day) */
(() => {
  if (location.hostname !== "ra-account.github.io" || navigator.webdriver) return;   // skip local copies and automated checks
  const API = "https://abacus.jasoncameron.dev/hit/cape-santa-maria/", KEY = "csm-counted";
  const last = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
  const hit = name => fetch(API + name, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", keepalive: true })
    .then(r => { if (!r.ok) throw r.status; });

  function count() {
    if (document.hidden) return;                       // opened in the background: wait until it is looked at
    document.removeEventListener("visibilitychange", count);
    const ago = Date.now() - last();
    if (ago >= 0 && ago < 18e5) return;
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US",
      { timeZone: "America/Nassau", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value]));
    hit("total").then(() => { try { localStorage.setItem(KEY, Date.now()); } catch {} }).catch(() => {});
    hit(`day-${p.year}-${p.month}-${p.day}`).catch(() => {});
  }
  const start = () => { document.addEventListener("visibilitychange", count); count(); };
  if (document.readyState === "complete") start(); else addEventListener("load", start, { once: true });
})();
