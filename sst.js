/* "Water temp" choice on the wind map: satellite sea temperature north and west of the Cape.
   Website only. sst.py makes the data file (its notes describe it) and GitHub Actions refreshes it every 3 hours.
   Loaded when the choice is opened; the last map loaded is kept for offline use.
   page.html calls SST.draw() and SST.note() from map(); without this file its button stays hidden. */
(() => {
  const URL_ = "https://raw.githubusercontent.com/ra-account/cape-santa-maria/sst-data/sst.json";
  const KEY = "cs-sst", FINE = 5;
  // cmocean "thermal": lightness rises steadily, so warmer always reads as brighter
  const RAMP = ["#042333","#0c2a50","#13306d","#253582","#403891","#593d9c","#6b4596","#7e4e90","#90548b","#a65c85","#b8627d","#cc6a70","#de7065","#eb8055","#f68f46","#f9a242","#f9b641","#f7cb44","#efe350","#e8fa5b"]
    .map(h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)));
  const btn = document.querySelector('[data-base="temp"]'), box = document.getElementById("sst");
  if (!btn || !box) return;
  let grid = null, state = "idle", lastTry = 0, spot = null, timer = 0, shown = "";

  /* grid.v in deg F; land and water with no reading are both NaN, and grid.land tells them apart */
  function unpack(j) {
    if (!(j.rows > 20 && j.cols > 20) || j.v.length !== j.rows * j.cols || !isFinite(Date.parse(j.t))) throw Error("unexpected data");
    return { ...j, v: Float32Array.from(j.v, x => x > 0 ? x / 100 : NaN), land: j.v.map(x => x === -1) };
  }
  function restore() { try { grid = unpack(JSON.parse(localStorage.getItem(KEY))); } catch (e) {} }

  async function load() {
    if (state === "loading" || Date.now() - lastTry < (state === "failed" ? 3e4 : 18e5)) return;
    state = "loading"; lastTry = Date.now(); redraw();
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 45000);
    try {
      const r = await fetch(URL_, { signal: stop.signal, cache: "no-cache" });
      if (!r.ok) throw Error(r.status);
      const j = await r.json(); grid = unpack(j); state = "ok"; shown = "";
      try { localStorage.setItem(KEY, JSON.stringify(j)); } catch (e) {}
    } catch (e) { state = "failed"; }
    clearTimeout(t); redraw();
  }
  const redraw = () => { if (base === "temp") map(); };

  /* bilinear; beside a gap it uses only the cells that have readings */
  function sample(lat, lon) {
    const g = grid, y = (lat - g.lat0) / g.d, x = (lon - g.lon0) / g.d;
    if (y < 0 || x < 0 || y > g.rows - 1 || x > g.cols - 1) return NaN;
    if (isNaN(g.v[Math.round(y) * g.cols + Math.round(x)])) return NaN;
    const a = Math.min(g.rows - 2, Math.floor(y)), b = Math.min(g.cols - 2, Math.floor(x)), fy = y - a, fx = x - b;
    let sum = 0, wt = 0;
    for (const [j, k, q] of [[0, 0, (1 - fy) * (1 - fx)], [0, 1, (1 - fy) * fx], [1, 0, fy * (1 - fx)], [1, 1, fy * fx]]) {
      const v = g.v[(a + j) * g.cols + b + k]; if (!isNaN(v)) { sum += v * q; wt += q; }
    }
    return sum / wt;
  }

  /* color range from the water in view, so a break of a degree still stands out */
  function range(v0) {
    const lon = X => X / 1e4 - 75.4, lat = Y => Y / 1e4 + 23.45, hw = v0.W / 2 / KX, hh = v0.W * .475, g = grid, a = [];
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      const y = g.lat0 + r * g.d, x = g.lon0 + c * g.d, v = g.v[r * g.cols + c];
      if (!isNaN(v) && x > lon(v0.X - hw) && x < lon(v0.X + hw) && y > lat(v0.Y - hh) && y < lat(v0.Y + hh)) a.push(v);
    }
    if (a.length < 4) return null;
    a.sort((p, q) => p - q);
    let lo = Math.floor(a[Math.floor(a.length * .02)] * 2) / 2, hi = Math.ceil(a[Math.floor(a.length * .98)] * 2) / 2;
    if (hi - lo < 2) { const m = Math.round(lo + hi) / 2; lo = m - 1; hi = m + 1; }
    return [lo, hi];
  }

  /* marching squares, in map units */
  function contour(level) {
    const g = grid, X = c => sx((g.lon0 + c * g.d + 75.4) * 1e4), Y = r => sy((g.lat0 + r * g.d - 23.45) * 1e4);
    let d = "";
    for (let r = 0; r < g.rows - 1; r++) for (let c = 0; c < g.cols - 1; c++) {
      const q = [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]], v = q.map(p => g.v[p[0] * g.cols + p[1]]);
      if (v.some(isNaN)) continue;
      const cut = [];
      for (let n = 0; n < 4; n++) { const a = v[n], b = v[(n + 1) % 4]; if ((a >= level) !== (b >= level)) {
        const f = (level - a) / (b - a), p = q[n], o = q[(n + 1) % 4];
        cut.push(X(p[1] + (o[1] - p[1]) * f).toFixed(0) + " " + Y(p[0] + (o[0] - p[0]) * f).toFixed(0)); } }
      for (let n = 0; n + 1 < cut.length; n += 2) d += `M${cut[n]}L${cut[n + 1]}`;
    }
    return d;
  }

  function paint(v0) {
    const lay = document.getElementById("msst"), rg = range(v0);
    if (!rg) return;
    const id = grid.t + rg; if (id === shown) return; shown = id;
    const [lo, hi] = rg, g = grid, W = (g.cols - 1) * FINE + 1, H = (g.rows - 1) * FINE + 1;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d"), im = ctx.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = sample(g.lat0 + (H - 1 - y) / FINE * g.d, g.lon0 + x / FINE * g.d), k = (y * W + x) * 4;
      let col = g.land[Math.round((H - 1 - y) / FINE) * g.cols + Math.round(x / FINE)] ? [36, 55, 47] : [78, 90, 95];   // land, or no reading
      if (!isNaN(t)) { const p = Math.max(0, Math.min(1, (t - lo) / (hi - lo))) * (RAMP.length - 1), n = Math.min(RAMP.length - 2, Math.floor(p));
        col = RAMP[n].map((q, m) => q + (RAMP[n + 1][m] - q) * (p - n)); }
      im.data.set([...col, 255], k);
    }
    ctx.putImageData(im, 0, 0);
    const x0 = sx((g.lon0 + 75.4) * 1e4), x1 = sx((g.lon0 + (g.cols - 1) * g.d + 75.4) * 1e4), y1 = sy((g.lat0 - 23.45) * 1e4), y0 = sy((g.lat0 + (g.rows - 1) * g.d - 23.45) * 1e4);
    let lines = "";
    for (let l = lo + .5; l < hi; l += .5) lines += `<path d="${contour(l)}" fill="none" stroke="#fff" stroke-width="${l % 1 ? .8 : 1.6}" opacity="${l % 1 ? .5 : .85}" vector-effect="non-scaling-stroke"/>`;
    lay.innerHTML = `<image href="${cv.toDataURL()}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" preserveAspectRatio="none"/>${lines}`;
    box.querySelector(".ramp").style.background = `linear-gradient(90deg,${RAMP.map(c => `rgb(${c})`).join(",")})`;
    const ends = box.querySelectorAll(".ends span");
    ends[0].textContent = lo + "°F or cooler"; ends[1].textContent = (lo + hi) / 2 + "°F"; ends[2].textContent = hi + "°F or warmer";
  }

  const at = t => new Date(t).toLocaleString("en-US", { timeZone: "America/Nassau", weekday: "short", month: "short", day: "numeric", hour: "numeric" });
  function status() {
    if (!grid) return state === "failed" ? "The temperature map could not be loaded. Tap Water temp to try again." : "Loading the temperature map…";
    const age = (Date.now() - Date.parse(grid.t)) / 36e5, mur = grid.src === "mur";
    let s = mur ? `<b>Water temperature for ${new Date(grid.t).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}.</b> Clouds hid most of the water, so this is a smoothed daily map. Small breaks will not show.`
      : `<b>Water temperature up to ${at(grid.t)}, Nassau time.</b> Satellite readings since ${at(grid.oldest)}, newest used first. Grey water has no reading, from cloud or shallows.`;
    if (state === "failed") s += " Could not check for a newer map, so this is the last one loaded.";
    if (age > (mur ? 96 : 36)) s += ` <b>This map is ${Math.round(age / 24)} days old, so breaks have probably moved.</b>`;
    return s;
  }
  function readout() {
    const out = box.querySelector(".spot");
    if (!grid) { out.textContent = ""; return; }
    if (!spot) { out.textContent = "Tap the water for its temperature."; return; }
    const t = sample(spot[0], spot[1]), dm = (v, p, n) => { const a = Math.abs(v), d = Math.floor(a), m = ((a - d) * 60).toFixed(2); return `${d}° ${m}′ ${v < 0 ? n : p}`; };
    out.innerHTML = isNaN(t) ? "No temperature reading there." : `<b>${t.toFixed(1)}°F</b> at ${dm(spot[0], "N", "S")}, ${dm(spot[1], "E", "W")}`;
  }

  window.SST = {
    draw(v0, on, u) {
      box.hidden = !on;
      document.getElementById("msst").style.display = on && grid ? "" : "none";
      if (!on) return;
      load();
      box.querySelector(".status").innerHTML = status();
      box.querySelector(".key").hidden = !grid;
      readout();
      if (grid) { clearTimeout(timer); if (!shown) paint(v0); else timer = setTimeout(() => paint(view), 150); }
      if (spot && grid) document.getElementById("mover").insertAdjacentHTML("beforeend",
        `<circle cx="${sx((spot[1] + 75.4) * 1e4)}" cy="${sy((spot[0] - 23.45) * 1e4)}" r="${6 * u}" fill="none" stroke="#000" stroke-width="${4 * u}"/><circle cx="${sx((spot[1] + 75.4) * 1e4)}" cy="${sy((spot[0] - 23.45) * 1e4)}" r="${6 * u}" fill="none" stroke="#fff" stroke-width="${2 * u}"/>`);
    },
    tap(X, Y) { spot = [Y / 1e4 + 23.45, X / 1e4 - 75.4]; redraw(); },
    get credit() { return grid?.src === "mur" ? "JPL MUR SST" : "GOES-19, NOAA CoastWatch"; },
    note: "White lines are half a degree apart, thicker on whole degrees. Where they bunch together the temperature changes fast: that is a break. Points are about 1 nm apart, so check the gauge on the boat. Drag to move the map. Not for navigation."
  };
  restore();
  btn.hidden = false;
  if (base === "temp") { view = { X: VIEWS.temp[0], Y: VIEWS.temp[1], W: VIEWS.temp[2] }; viewName = "temp"; }
  map();
})();
