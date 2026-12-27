/* The rain radar layer on the map screen. Website only: ocean.js calls window.RADAR, and without this file the button stays hidden.
   Source: the Bahamas Met Office's own radar map, https://radars.bahamasweather.org.bs/ - a new picture about every 6 minutes, read straight
   from its map server (WMS). Checked in December 2026: the radars at Stella Maris and Marsh Harbour were in it, each seeing 130 nm, and Nassau was not.
   RainViewer and NOAA's mosaics were tried too, and neither has a radar near the Cape.
   One picture covers all the islands, so moving the map loads nothing. Older pictures are fetched only for the replay, two at a time.
   nowcast.js guesses from the last half hour of pictures whether rain will reach the Cape; advice() words it and lane() draws it.
   Nothing is kept for later: an old radar picture is worse than none.
   bahamas.json: island shapes for the wide view, made once by coast.py. */
(() => {
  const WMS = "https://radars.bahamasweather.org.bs/wms?SERVICE=WMS&VERSION=1.3.0", NAME = "bs:radar:correctedreflectivity", SIZE = 1600;
  const LAT = 23.6598, LON = -75.3437, NM = 1e4 / 60;                            // St. Peters Point, the tip of the Cape; map units in a nautical mile
  const BACK = 120, OLD = 30, GONE = 120;                                       // minutes: length of the replay, when to warn, when to stop showing it
  const BOX = { w: -81.5, e: -70.5, s: 19.4, n: 29.4 }, REACH = 130, SITES = [["Stella Maris", 23.58, -75.27], ["Marsh Harbour", 26.5, -77.08]];
  const PLACES = [["Nassau", 25.05, -77.35], ["Great Exuma", 23.53, -75.83], ["Cat Island", 24.4, -75.5], ["San Salvador", 24.05, -74.5], ["Rum Cay", 23.67, -74.85], ["Long Island", 23.1, -75.0], ["Eleuthera", 25.13, -76.15], ["Andros", 24.5, -78.0],
    ["Crooked Island", 22.75, -74.2], ["Acklins", 22.35, -73.95], ["Abaco", 26.4, -77.15], ["Grand Bahama", 26.65, -78.4], ["Mayaguana", 22.4, -72.95], ["Inagua", 21.08, -73.3], ["Ragged Island", 22.2, -75.73], ["Miami", 25.78, -80.25], ["Turks and Caicos", 21.8, -71.8]];
  // the Met Office's own colors, 5 dBZ a step from 0
  const RAIN = [["very light", "#0055f4"], ["very light", "#00bacc"], ["very light", "#00a4a5"], ["very light", "#008261"], ["light", "#00943a"], ["light", "#00e10e"], ["moderate", "#daff1f"], ["moderate", "#ffbc00"],
    ["heavy", "#ff9800"], ["heavy", "#ff6c00"], ["very heavy", "#ff4e00"], ["very heavy", "#bf0135"], ["very heavy", "#8e026f"], ["very heavy", "#ff00ff"]].map(([word, h]) => [word, [1, 3, 5].map(n => parseInt(h.slice(n, n + 2), 16)), h]);
  let times = [], state = "idle", last = 0, pick = null, coast = "", shown = null, asked = false, held = 0;

  const PX_ = lon => sx((lon + 75.4) * 1e4), PY_ = lat => sy((lat - 23.45) * 1e4);
  const clock = t => new Date(t).toLocaleString("en-US", { timeZone: "America/Nassau", hour: "numeric", minute: "2-digit" });
  const frames = () => times.length && (Date.now() - times[times.length - 1]) / 6e4 < GONE ? times : [];
  const here = () => { const f = frames(), n = pick === null ? -1 : f.indexOf(pick); return n < 0 ? f.length - 1 : n; };
  const active = () => tab === "ocean" && layer === "radar" && !document.hidden;
  let due = 0; const redraw = () => { if (!due) due = setTimeout(() => { due = 0; if (active()) map(); }, 60); };

  /* the list of pictures */
  async function load() {
    if (state === "loading" || Date.now() - last < (state === "failed" ? 3e4 : 18e4)) return;
    state = "loading"; last = Date.now();
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
    try {
      const r = await fetch(WMS + "&REQUEST=GetCapabilities", { signal: stop.signal, cache: "no-store" }); if (!r.ok) throw Error(r.status);
      const doc = new DOMParser().parseFromString(await r.text(), "text/xml"), one = [...doc.getElementsByTagName("Layer")].find(l => [...l.children].some(c => c.localName === "Name" && c.textContent === NAME));
      const all = [...one.children].find(c => c.localName === "Dimension").textContent.split(",").map(t => Date.parse(t.trim())).filter(isFinite).sort((a, b) => a - b);
      if (!all.length) throw Error("no pictures");
      times = all.filter(t => t >= all[all.length - 1] - BACK * 6e4); state = "ok";
      for (const t of pics.keys()) if (!times.includes(t)) pics.delete(t);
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

  /* ---------- pictures ---------- */
  const pics = new Map(); let busy = 0, queue = [];
  const mercX = lon => lon * 111319.4908, mercY = lat => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) * 6378137, top_ = mercY(BOX.n), low = mercY(BOX.s);
  const url = t => `${WMS}&REQUEST=GetMap&LAYERS=${NAME}&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&CRS=EPSG:3857&WIDTH=${SIZE}&HEIGHT=${SIZE}&BBOX=${mercX(BOX.w)},${low},${mercX(BOX.e)},${top_}&TIME=${new Date(t).toISOString().slice(0, 19)}Z`;
  /* the picture for a time, or null while it is on its way */
  function want(t) {
    let p = pics.get(t); if (p && !(p.state === "failed" && Date.now() - p.at > 2e4)) return p.state === "ok" ? p : null;
    p = { t, state: "waiting", at: 0 }; pics.set(t, p); queue.push(p); pump(); return null;
  }
  function pump() {
    while (busy < 2 && queue.length) {
      const p = queue.shift(), img = new Image(); busy++; p.state = "loading";
      const end = ok => { if (p.state !== "loading") return; clearTimeout(timer); busy--; p.at = Date.now(); p.state = "failed"; if (ok) try { flatten(p, img); p.state = "ok"; } catch (e) {} pump(); redraw(); }, timer = setTimeout(() => end(false), 20000);
      img.crossOrigin = "anonymous"; img.onload = () => end(true); img.onerror = () => end(false); img.src = url(p.t);
    }
  }
  /* pictures come in web Mercator, and this map spaces latitude evenly */
  function flatten(p, img) {
    const cv = document.createElement("canvas"); cv.width = cv.height = SIZE; const g = cv.getContext("2d", { willReadFrequently: true }), at = r => (top_ - mercY(BOX.n + (BOX.s - BOX.n) * r / SIZE)) / (top_ - low) * SIZE;
    g.imageSmoothingEnabled = false;
    for (let r = 0; r < SIZE; r++) g.drawImage(img, 0, Math.min(SIZE - 1, Math.floor(at(r + .5))), SIZE, 1, 0, r, SIZE, 1);
    const d = g.getImageData(0, 0, SIZE, SIZE).data; p.level = new Uint8Array(SIZE * SIZE);                 // 0 for nothing, else the step in RAIN + 1
    const known = new Map(); p.echo = SITES.map(() => 0);
    for (let n = 0; n < p.level.length; n++) {
      const k = n * 4; if (d[k + 3] < 90) continue;
      const c = d[k] << 16 | d[k + 1] << 8 | d[k + 2];
      if (!known.has(c)) { const e = RAIN.map(r => Math.hypot(...r[1].map((v, m) => v - d[k + m]))); known.set(c, e.indexOf(Math.min(...e)) + 1); }
      p.level[n] = known.get(c); const lat = BOX.n + (BOX.s - BOX.n) * (n / SIZE | 0) / SIZE, lon = BOX.w + (BOX.e - BOX.w) * (n % SIZE) / SIZE; SITES.forEach((s, m) => { if (away(s, lat, lon) < REACH) p.echo[m]++; });
    }
    p.href = cv.toDataURL();
  }
  const away = (s, lat, lon) => Math.hypot((lat - s[1]) * 60, (lon - s[2]) * 60 * Math.cos((lat + s[1]) / 2 * RAD));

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

  /* ---------- will it reach the Cape? nowcast.js does the working out, from the newest picture and the half hour before it ---------- */
  let told = { key: "", g: null };
  function cells(p) {                                                             // the picture as 1 nm squares with the Cape in the middle
    if (p.grid) return p.grid; const N = NOWCAST.N, kx = 60 * Math.cos(LAT * RAD), o = p.grid = new Uint8Array(N * N), a = (BOX.e - BOX.w) / SIZE, b = (BOX.n - BOX.s) / SIZE;
    for (let r = 0; r < SIZE; r++) { const y = Math.floor(N / 2 - (BOX.n - (r + .5) * b - LAT) * 60); if (y < 0 || y >= N) continue;
      for (let c = 0; c < SIZE; c++) { const v = p.level[r * SIZE + c]; if (!v) continue; const x = Math.floor(N / 2 + (BOX.w + (c + .5) * a - LON) * kx); if (x >= 0 && x < N && v > o[y * N + x]) o[y * N + x] = v; } }
    return o;
  }
  /* {word: ...} from nowcast.js, or "wait", "old", "down", or null when there is nothing to go on */
  function guess() {
    const f = frames(); if (!window.NOWCAST || !f.length) return null;
    const newest = f[f.length - 1]; if ((Date.now() - newest) / 6e4 > OLD) return { word: "old" };
    const list = f.filter(t => newest - t <= 31 * 6e4), key = list.join(); list.slice().reverse().forEach(want);
    if (list.some(t => !["ok", "failed"].includes(pics.get(t).state))) return told.g && told.g.t0 === newest ? told.g : { word: "wait" };
    if (pics.get(newest).state !== "ok") return null; if (!pics.get(newest).echo[0]) return { word: "down" };
    const good = list.filter(t => pics.get(t).state === "ok"), k = key + good.length;
    if (told.key !== k) told = { key: k, g: { ...NOWCAST.guess(good.map(t => ({ t, grid: cells(pics.get(t)) })), [(SITES[0][2] - LON) * 60 * Math.cos(LAT * RAD), (SITES[0][1] - LAT) * 60]), t0: newest } };
    return told.g;
  }
  const round5 = t => clock(Math.round(t / 3e5) * 3e5), strength = n => (n >= 9 ? "Heavy: treat it as a possible thunderstorm." : `Up to ${RAIN[n - 1][0]} rain.`);
  function advice() {
    const g = guess(); if (!g) return "";
    const way = g.move ? g.move.kt < 4 ? "Rain is hardly moving." : `Rain is moving ${NAMED[Math.round(Math.atan2(g.move.u, g.move.v) / RAD / 45 + 8) % 8]} at ${Math.round(g.move.kt)} knots.` : "";
    const say = (a, b) => `<b>${a}</b> <span>${b}</span>`;
    if (g.word === "wait") return say("Working out where the rain is heading…", "");
    if (g.word === "old" || g.word === "down") return say("No guess for the Cape right now.", g.word === "old" ? "The newest radar picture is too old." : "The Stella Maris radar may be down.");
    if (g.word === "raining") return say("Rain over the Cape now.", `${strength(g.top)} ${way}`);
    if (g.word === "clear") return say("Hardly any rain on the radar.", "Nothing is heading for the Cape, but new showers can form.");
    if (g.word === "unknown") return say("Can’t tell where the rain is heading.", "It is not moving in one clear direction.");
    if (g.word === "unlikely") return say(`Rain not likely at the Cape before ${round5(g.t0 + g.end * 6e4)}.`, `${way} New showers can still form.`);
    const when = g.t < Date.now() + 5 * 6e4 ? "any minute" : `around ${round5(g.t)}`;
    return say(`Rain ${g.word} at the Cape ${when}.`, `${strength(g.top)} ${way} In a one-day test, about ${g.of} in 10 guesses like this came true.`);
  }
  /* the lane that leads to the Cape: rain in it now gets there about the time marked */
  function lane(b) {
    const g = guess(); if (!g || !g.move || g.move.kt < 4 || !g.t0 || !shown || shown.t !== g.t0) return "";
    const u = b.u, X = PX_(LON), Y = PY_(LAT), a = -g.move.u / g.move.kt, n = -g.move.v / g.move.kt, { NEAR, WIDEN, AHEAD } = NOWCAST;
    const spot = (d, side) => { const w = side * (NEAR + WIDEN * d); return [X + (a * d + n * w) * NM, Y - (n * d - a * w) * NM]; }, far = g.move.kt * AHEAD / 60, pt = q => q.map(v => v.toFixed(1)).join(" ");
    let o = `<path d="M${[spot(0, 1), spot(far, 1), spot(far, -1), spot(0, -1)].map(pt).join("L")}Z" fill="#ffc72c" fill-opacity=".1" stroke="#ffc72c" stroke-width="${1.4 * u}" stroke-dasharray="${6 * u} ${4 * u}"/>`;
    const put = [];
    for (const m of [90, 60, 30]) {                                               // the far end first, because labels closer in may not fit
      const d = g.move.kt * m / 60, p = spot(d, 1), q = spot(d, -1), c = p[1] > q[1] ? p : q, x = c[0], y = c[1] + 14 * u; if (d * NM < 12 * u) continue;
      o += `<path d="M${pt(p)}L${pt(q)}" stroke="#ffc72c" stroke-width="${1.4 * u}"/>`;
      if (put.some(w => Math.abs(w[0] - x) < 34 * u && Math.abs(w[1] - y) < 14 * u) || Math.hypot(x - X, y - Y) < 24 * u || !b.seen(x, y)) continue;
      put.push([x, y]); o += `<text x="${x}" y="${y}" text-anchor="middle" style="${b.halo};font-size:${11 * u}px;font-weight:700;fill:#ffc72c">${round5(g.t0 + m * 6e4).replace(/ [AP]M/, "")}</text>`;
    }
    if (g.e !== undefined) { const x = X + g.e * NM, y = Y - g.n * NM; if (Math.hypot(g.e, g.n) * NM > 24 * u) o += `<circle cx="${x}" cy="${y}" r="${11 * u}" fill="none" stroke="#05232d" stroke-width="${5 * u}"/><circle cx="${x}" cy="${y}" r="${11 * u}" fill="none" stroke="#ffc72c" stroke-width="${2.5 * u}"/>`; }
    return o;
  }

  /* outside every radar's circle */
  const W_ = PX_(BOX.w - 8), H_ = PY_(BOX.n + 8), ALL = `x="${W_}" y="${H_}" width="${PX_(BOX.e + 8) - W_}" height="${PY_(BOX.s - 8) - H_}"`;
  const DARK = `<mask id="reach" maskUnits="userSpaceOnUse" ${ALL}><rect ${ALL} fill="#fff"/>${SITES.map(s => `<ellipse cx="${PX_(s[2])}" cy="${PY_(s[1])}" rx="${REACH * NM * KX / Math.cos(s[1] * RAD)}" ry="${REACH * NM}" fill="#000"/>`).join("")}</mask>`;
  const FAR = `<clipPath id="farland"><path clip-rule="evenodd" d="M-2e5 -2e5H2e5V2e5H-2e5ZM${PX_(-76.6)} ${PY_(24.8)}H${PX_(-74.7)}V${PY_(23.2)}H${PX_(-76.6)}Z"/></clipPath>`;

  window.RADAR = {
    colors: RAIN.map(r => r[2]), ends: ["Very light", "Moderate", "Very heavy"],
    /* {id, svg} goes under the shoreline, over goes on top */
    draw(b) {
      load(); shapes();
      const f = frames(), p = f.length ? want(f[here()]) : null;
      if (p) shown = p; else if (!shown || !f.includes(shown.t)) shown = null;
      const land = 'fill="#33443c" stroke="#8fa89b" stroke-width="1" vector-effect="non-scaling-stroke"', x = PX_(BOX.w), y = PY_(BOX.n);
      return { id: `radar${coast.length}|${shown && shown.t}`, over: lane(b) + marks(b), ready: !!shown,
        svg: `<defs>${FAR}${DARK}</defs><path d="${coast}" clip-path="url(#farland)" ${land}/><path d="${P.land}" ${land}/><rect ${ALL} fill="#000" opacity=".45" mask="url(#reach)"/>` +
          (shown ? `<image href="${shown.href}" x="${x}" y="${y}" width="${PX_(BOX.e) - x}" height="${PY_(BOX.s) - y}" preserveAspectRatio="none" opacity=".9"/>` : "") };
    },
    /* trouble goes in the title, because the notes below are folded away on a phone */
    title() {
      const f = frames(), age = f.length ? Math.round((Date.now() - f[f.length - 1]) / 6e4) : 0;
      return !f.length ? state === "failed" || times.length ? "Rain radar not available" : "Rain radar" : shown && !shown.echo[0] ? "Rain radar: Stella Maris may be down" : age > OLD ? `Rain radar, ${age} min old` : "Rain radar";
    },
    advice,
    count: () => frames().length, now: here,
    label() { const f = frames(); return f.length ? clock(shown ? shown.t : f[here()]) : ""; },
    go(n) { const f = frames(); if (f.length) pick = n >= f.length - 1 ? null : f[n]; },
    /* one step of the replay. It waits for a picture that is still loading, skips one that failed, and rests on the newest */
    step() {
      const f = frames(), n = here(); if (!f.length) return;
      if (!want(f[n]) && pics.get(f[n]).state !== "failed") return;
      if (n === f.length - 1 && ++held < 5) return;
      held = 0; const next = (n + 1) % f.length; this.go(next); for (let k = 0; k < 4; k++) want(f[(next + k) % f.length]);
    },
    rest() { queue.forEach(p => pics.delete(p.t)); queue = []; pick = null; held = 0; },
    status() {
      const f = frames(), site = ' Bahamas Met: <a href="https://radars.bahamasweather.org.bs/" target="_blank" rel="noopener">radar page</a>.';
      if (!f.length) return (state === "failed" ? "The radar could not be loaded. Either there is no signal or the Met Office's server is down. It will try again on its own." : times.length ? "<b>The last radar picture is over 2 hours old, so it is not shown.</b>" : "Loading…") + site;
      const newest = f[f.length - 1], age = Math.max(0, Math.round((Date.now() - newest) / 6e4)), cur = pics.get(f[here()]), blank = shown ? SITES.filter((s, m) => !shown.echo[m]).map(s => s[0]) : [];
      return (cur && cur.state === "failed" ? "<b>This picture did not load.</b> " : shown && shown.t === f[here()] ? "" : "Loading picture… ") + `Newest picture ${clock(newest)}, ${age} min ago.` + (age > OLD ? " <b>That is old for a radar, so rain has moved since.</b>" : "") + (state === "failed" ? " <b>Could not check for a newer one.</b>" : "") +
        (blank.length ? ` <b>Nothing at all from ${blank.join(" or ")}: that radar may be down.</b>` : "") + " Dark areas are out of radar range. No color does not prove a clear sky." + site;
    },
    read(lat, lon) {
      const name = shown ? `Rain, ${clock(shown.t)}` : "Rain"; if (!shown) return [name, state === "failed" ? "no signal" : "–"];
      const c = Math.floor((lon - BOX.w) / (BOX.e - BOX.w) * SIZE), r = Math.floor((BOX.n - lat) / (BOX.n - BOX.s) * SIZE); let best = 0;
      for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) best = Math.max(best, shown.level[y * SIZE + x]);        // the heaviest within about half a mile
      const near = SITES.findIndex(s => away(s, lat, lon) < REACH);
      return [name, best ? RAIN[best - 1][0] : near < 0 ? "out of range" : SITES.every((s, m) => away(s, lat, lon) >= REACH || !shown.echo[m]) ? "radar may be down" : "none seen"];
    }
  };
  setInterval(() => { if (active()) map(); }, 6e4);
  document.addEventListener("visibilitychange", () => { if (active()) map(); });
})();
