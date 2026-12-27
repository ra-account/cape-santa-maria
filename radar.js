/* The rain radar layer on the map screen. Website only: ocean.js calls window.RADAR, and without this file the button stays hidden.
   Pictures: RainViewer (free for personal use, credit with a link, no key), which includes the Bahamas Met radars at Stella Maris, Nassau and
   Marsh Harbour. One picture every 10 minutes for the last 2 hours. NOAA's own radar mosaics stop short of Long Island.
   The free service allows zoom 7 at most and 100 requests a minute, so pictures are fetched only for the water in view and as they are needed.
   Nothing is kept for later: an old radar picture is worse than none.
   bahamas.json: island shapes for the wide view, made once by coast.py. */
(() => {
  const API = "https://api.rainviewer.com/public/weather-maps.json", SIZE = 512, LAT = 23.6598, LON = -75.3437;      // St. Peters Point, the tip of the Cape
  const NM = 1e4 / 60, OLD = 30, GONE = 120;                                    // map units in a nautical mile; minutes
  const PLACES = [["Nassau", 25.05, -77.35], ["Great Exuma", 23.53, -75.83], ["Cat Island", 24.4, -75.5], ["San Salvador", 24.05, -74.5], ["Rum Cay", 23.67, -74.85], ["Long Island", 23.1, -75.0], ["Eleuthera", 25.13, -76.15], ["Andros", 24.5, -78.0],
    ["Crooked Island", 22.75, -74.2], ["Acklins", 22.35, -73.95], ["Abaco", 26.4, -77.15], ["Grand Bahama", 26.65, -78.4], ["Mayaguana", 22.4, -72.95], ["Inagua", 21.08, -73.3], ["Ragged Island", 22.2, -75.73], ["Miami", 25.78, -80.25], ["Turks and Caicos", 21.8, -71.8]];
  // the picture's own colors, lightest rain first
  const RAIN = [["light", "#88ddee"], ["light", "#0099cc"], ["moderate", "#0077aa"], ["moderate", "#005588"], ["heavy", "#ffee00"], ["heavy", "#ffaa00"], ["very heavy", "#ff4400"], ["very heavy", "#c10000"], ["very heavy", "#ffaaff"]]
    .map(([word, h]) => [word, [1, 3, 5].map(n => parseInt(h.slice(n, n + 2), 16)), h]);
  let index = null, state = "idle", last = 0, pick = null, coast = "", shown = null, view_ = null, cover = null, asked = false;

  const PX_ = lon => sx((lon + 75.4) * 1e4), PY_ = lat => sy((lat - 23.45) * 1e4);
  const clock = t => new Date(t).toLocaleString("en-US", { timeZone: "America/Nassau", hour: "numeric", minute: "2-digit" });
  const frames = () => index && (Date.now() - index.frames[index.frames.length - 1].t) / 6e4 < GONE ? index.frames : [];
  const here = () => { const f = frames(), n = pick === null ? -1 : f.findIndex(x => x.t === pick); return n < 0 ? f.length - 1 : n; };
  const active = () => tab === "ocean" && layer === "radar" && !document.hidden;
  let due = 0; const redraw = () => { if (!due) due = setTimeout(() => { due = 0; if (active()) map(); }, 60); };

  async function load() {
    if (state === "loading" || Date.now() - last < (state === "failed" ? 3e4 : 12e4)) return;
    state = "loading"; last = Date.now();
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
    try {
      const r = await fetch(API, { signal: stop.signal, cache: "no-store" }); if (!r.ok) throw Error(r.status);
      const j = await r.json(), f = j.radar.past.filter(x => isFinite(x.time) && /^\/[\w/.-]+$/.test(x.path)).map(x => ({ t: x.time * 1000, path: x.path }));
      if (!f.length || !/^https:\/\/([\w-]+\.)*rainviewer\.com$/.test(j.host)) throw Error("unexpected data");
      index = { host: j.host, frames: f }; state = "ok";
      const live = new Set(f.map(x => x.path));
      for (const m of [tiles, pics]) for (const [k, v] of m) if (v.path !== "coverage" && !live.has(v.path)) m.delete(k);
    } catch (e) { state = "failed"; }
    clearTimeout(timer); redraw();
  }
  async function shapes() {
    if (asked) return; asked = true;
    try {
      const r = await fetch("bahamas.json"); if (!r.ok) throw Error(r.status);
      coast = (await r.json()).map(p => { let d = ""; for (let n = 0; n < p.length; n += 2) d += `${n ? "L" : "M"}${PX_(p[n] / 1000).toFixed(0)} ${PY_(p[n + 1] / 1000).toFixed(0)}`; return d + "Z"; }).join(""); redraw();
    } catch (e) { setTimeout(() => { asked = false; }, 3e4); }
  }

  /* ---------- tiles: a queue that stays under the service's limit ---------- */
  const tiles = new Map(), pics = new Map(), sent = []; let queue = [], busy = 0, wake = 0;
  function tile(url, path) {
    let t = tiles.get(url);
    if (!t || t.state === "failed" && Date.now() - t.at > 2e4) { t = { url, path, state: "waiting", at: 0, img: null }; tiles.set(url, t); }
    if (t.state === "waiting" && !queue.includes(t)) queue.push(t);
    return t;
  }
  function pump() {
    while (sent.length && Date.now() - sent[0] > 6e4) sent.shift();
    while (queue.length && busy < 6 && sent.length < 85) {
      const t = queue.shift(), img = new Image(); sent.push(Date.now()); busy++; t.state = "loading";
      const end = ok => { if (t.state !== "loading") return; clearTimeout(timer); busy--; t.state = ok ? "ok" : "failed"; t.at = Date.now(); t.img = ok ? img : null; pump(); redraw(); }, timer = setTimeout(() => end(false), 15000);
      img.crossOrigin = "anonymous"; img.onload = () => end(true); img.onerror = () => end(false); img.src = t.url;
    }
    if (queue.length && busy < 6 && !wake) wake = setTimeout(() => { wake = 0; pump(); }, 6e4 - (Date.now() - sent[0]) + 50);
  }

  /* the tiles that cover the view: zoom, first column and row, how many */
  const col = (lon, z) => (lon + 180) / 360 * 2 ** z, row = (lat, z) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z, latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / RAD;
  function cut(b) {
    const w = b.x0 / KX / 1e4 - 75.4, e = (b.x0 + b.W) / KX / 1e4 - 75.4, n = 23.45 + (TOP - b.y0) / 1e4, s = 23.45 + (TOP - b.y0 - b.H) / 1e4;
    const z = Math.max(4, Math.min(7, Math.ceil(Math.log2(360 / SIZE / ((e - w) / b.PX)) - .3)));
    const x = Math.floor(col(w, z)), y = Math.floor(row(n, z));
    return { z, x, y, nx: Math.floor(col(e, z)) - x + 1, ny: Math.floor(row(s, z)) - y + 1 };
  }
  /* join the tiles and straighten them: they come in web Mercator, and this map spaces latitude evenly */
  function join(c, path, url) {
    const key = `${path}|${c.z},${c.x},${c.y},${c.nx},${c.ny}`, had = pics.get(key); if (had) { pics.delete(key); pics.set(key, had); return had; }
    const list = []; for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx; i++) list.push([i, j, tile(url(c.z, c.x + i, c.y + j), path)]);
    if (list.some(q => q[2].state === "waiting" || q[2].state === "loading")) return null;
    const W = c.nx * SIZE, H = c.ny * SIZE, flat = document.createElement("canvas"), cv = document.createElement("canvas"); flat.width = cv.width = W; flat.height = cv.height = H;
    const f = flat.getContext("2d"), g = cv.getContext("2d", { willReadFrequently: true }); let missing = 0;
    for (const [i, j, t] of list) if (t.img) f.drawImage(t.img, i * SIZE, j * SIZE, SIZE, SIZE); else missing++;
    const n = latOf(c.y, c.z), s = latOf(c.y + c.ny, c.z), at = r => (row(n + (s - n) * r / H, c.z) - c.y) * SIZE;
    for (let r = 0; r < H; r += 2) { const a = at(r), h = at(r + 2) - a; g.drawImage(flat, 0, a, W, Math.min(h, H - a), 0, r, W, 2); }
    const w = c.x / 2 ** c.z * 360 - 180, e = (c.x + c.nx) / 2 ** c.z * 360 - 180, out = { path, key, cv, g, n, s, w, e, missing, url: "" };
    if (path === "coverage") { g.globalCompositeOperation = "source-in"; g.fillStyle = "#000"; g.fillRect(0, 0, W, H); }
    out.url = cv.toDataURL();
    if (!missing) { pics.set(key, out); while (pics.size > 32) pics.delete(pics.keys().next().value); }
    return out;
  }
  const rain = (c, f) => join(c, f.path, (z, x, y) => `${index.host}${f.path}/${SIZE}/${z}/${x}/${y}/2/1_0.png`);
  const range = c => join(c, "coverage", (z, x, y) => `${index.host}/v2/coverage/0/${SIZE}/${z}/${x}/${y}/0/0_0.png`);
  const image = (p, more) => `<image href="${p.url}" x="${PX_(p.w)}" y="${PY_(p.n)}" width="${PX_(p.e) - PX_(p.w)}" height="${PY_(p.s) - PY_(p.n)}" preserveAspectRatio="none" ${more}/>`;
  const pixel = (p, lat, lon, r) => { const x = Math.round((lon - p.w) / (p.e - p.w) * p.cv.width), y = Math.round((p.n - lat) / (p.n - p.s) * p.cv.height); return x < 0 || y < 0 || x >= p.cv.width || y >= p.cv.height ? null : p.g.getImageData(x - r, y - r, 2 * r + 1, 2 * r + 1).data; };

  function marks(b) {
    const x = PX_(LON), y = PY_(LAT), u = b.u; let o = "";
    if (u * 400 < 5000) return o;
    for (const r of [10, 25, 50, 100, 200]) {
      const q = r * NM; if (q / u < 45 || q / u > 700) continue;
      o += `<ellipse cx="${x}" cy="${y}" rx="${q}" ry="${q}" fill="none" stroke="#fff" stroke-width="${u}" stroke-dasharray="${4 * u} ${5 * u}" opacity=".6"/>`;
      if (b.seen(x, y - q - 8 * u)) o += `<text x="${x}" y="${y - q - 5 * u}" text-anchor="middle" style="${b.halo};font-size:${11 * u}px;font-weight:700">${r} nm</text>`;
    }
    const taken = [[x + 50 * u, y, 75]];
    o += `<circle cx="${x}" cy="${y}" r="${5 * u}" fill="var(--gold)" stroke="#fff" stroke-width="${1.5 * u}"/><text x="${x + 9 * u}" y="${y + 4 * u}" style="${b.halo};font-size:${12 * u}px;font-weight:700">Cape Santa Maria</text>`;
    for (const [name, lat, lon] of PLACES) {
      const px = PX_(lon), py = PY_(lat), half = name.length * 3.2 + 4;
      if (px - half * u < b.x0 || px + half * u > b.x0 + b.W || !b.seen(px, py - 8 * u) || !b.seen(px, py + 8 * u) || taken.some(t => Math.abs(t[0] - px) < (t[2] + half) * u && Math.abs(t[1] - py) < 18 * u)) continue;
      taken.push([px, py, half]); o += `<text x="${px}" y="${py + 4 * u}" text-anchor="middle" style="${b.halo};font-size:${11 * u}px;font-weight:600">${name}</text>`;
    }
    return o;
  }

  window.RADAR = {
    colors: RAIN.map(r => r[2]), ends: ["Light rain", "Heavy", "Very heavy"],
    /* {id, svg} goes under the shoreline, over goes on top */
    draw(b) {
      load(); shapes(); view_ = b;
      const f = frames(), n = here(), c = cut(b); queue = [];
      let now = null; cover = null;
      if (f.length) {
        now = rain(c, f[n]); cover = range(c);
        if (now) shown = { p: now, t: f[n].t };
        else if (!shown || !f.some(x => x.path === shown.p.path)) shown = null;
        pump();
      } else shown = null;
      const land = `fill="#33443c" stroke="#8fa89b" stroke-width="1"`, r = P.land;
      const svg = `<defs><clipPath id="farland"><path clip-rule="evenodd" d="M-2e5 -2e5H2e5V2e5H-2e5ZM${PX_(-76.6)} ${PY_(24.8)}H${PX_(-74.7)}V${PY_(23.2)}H${PX_(-76.6)}Z"/></clipPath></defs>
        <path d="${coast}" clip-path="url(#farland)" ${land} vector-effect="non-scaling-stroke"/><path d="${r}" ${land} vector-effect="non-scaling-stroke"/>` +
        (cover ? image(cover, 'opacity=".45"') : "") + (shown ? image(shown.p, 'opacity=".85"') : "");
      return { id: `radar${coast.length}|${cover && cover.key}|${shown && shown.p.key}|${shown && shown.p.missing}`, svg, over: marks(b), ready: !!shown };
    },
    count: () => frames().length, now: here,
    label() { const f = frames(); return f.length ? clock((shown || { t: f[here()].t }).t) : ""; },
    go(n) { const f = frames(); if (f.length) pick = n >= f.length - 1 ? null : f[n].t; },
    /* one step of the replay. It waits for a picture that is still loading, and rests on the newest one */
    step() {
      const f = frames(); if (!f.length || !view_) return;
      const n = here(), c = cut(view_); if (!shown || shown.t !== f[n].t) return;
      if (n === f.length - 1 && (this.held = (this.held || 0) + 1) < 4) return;
      this.held = 0; const next = (n + 1) % f.length; this.go(next); rain(c, f[(next + 1) % f.length]); pump();
    },
    rest() { queue = []; pick = null; },
    status() {
      const f = frames();
      if (!f.length) return state === "failed" ? "The radar could not be loaded. It needs a signal. It will try again on its own." : index ? "<b>The last radar picture is over 2 hours old, so it is not shown.</b>" : "Loading…";
      const newest = f[f.length - 1].t, age = Math.max(0, Math.round((Date.now() - newest) / 6e4));
      return (shown && shown.t === f[here()].t ? "" : "Loading picture… ") + `Newest picture ${clock(newest)}, ${age} min ago.` + (age > OLD ? " <b>That is old for a radar, so rain has moved since.</b>" : "") + (state === "failed" ? " <b>Could not check for a newer one.</b>" : "") +
        (shown && shown.p.missing ? " <b>Part of this picture did not load, so rain may be missing.</b>" : "") + " Dark areas are out of radar range. No color does not prove a clear sky.";
    },
    read(lat, lon) {
      const name = shown ? `Rain, ${clock(shown.t)}` : "Rain", c = cover && !cover.missing && pixel(cover, lat, lon, 0), d = shown && !shown.p.missing && pixel(shown.p, lat, lon, 1);
      if (!d) return [name, state === "failed" ? "no signal" : "–"];
      if (c && c[3] > 128) return [name, "out of range"];
      let best = -1;                                                              // the heaviest of the nine points around the tap
      for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 90) { const e = RAIN.map(r => Math.hypot(...r[1].map((v, m) => v - d[k + m]))); best = Math.max(best, e.indexOf(Math.min(...e))); }
      return [name, best < 0 ? "none seen" : RAIN[best][0]];
    }
  };
  setInterval(() => { if (active()) map(); }, 6e4);
  document.addEventListener("visibilitychange", () => { if (active()) map(); });
})();
