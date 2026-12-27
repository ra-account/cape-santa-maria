/* The water layers on the map screen: surface temperature, currents, sea height, deep temperature and bottom structure.
   Website only. page.html calls window.OCEAN from map(); without this file those buttons stay hidden.
   Data: sst.json (sst.py, every 3 hours), ocean.json (ocean.py, every 6 hours), both published to their own branches by GitHub Actions,
   and depth.json (depth.py, fixed). Each is fetched the first time it is needed, and the last copy is kept for use without signal. */
(() => {
  const RAW = "https://raw.githubusercontent.com/ra-account/cape-santa-maria/";
  // cmocean "thermal": lightness rises steadily, so warmer always reads as brighter
  const HEAT = "#042333 #0c2a50 #13306d #253582 #403891 #593d9c #6b4596 #7e4e90 #90548b #a65c85 #b8627d #cc6a70 #de7065 #eb8055 #f68f46 #f9a242 #f9b641 #f7cb44 #efe350 #e8fa5b";
  const RAMPS = Object.fromEntries(Object.entries({
    heat: HEAT,
    speed: "#0b2430 #0c3a48 #0c5262 #0d6c7b #178794 #37a3a9 #67bdba #9fd6cb #d9efe2",       // one hue, darker is slower
    height: "#2a6fc9 #4f86c6 #7a9fc2 #a3b4bf #bfc1c0 #c9b1a4 #cf957d #cf7657 #c9532f",       // blue low, grey average, red high
    score: "#17242b #2b3832 #514c2b #80661f #b58617 #eab11f #ffe38a",                       // one hue, brighter scores higher
    chl: "#10305a #14557f #1c7b92 #3a9e92 #6dbd84 #aed97c #edf49b",                         // clear blue water to green water
    depth: "#cdeff0 #9ad9e2 #66bdd4 #3f9cc4 #2f7bb0 #275d98 #20447c #182f5c #101d3c"         // one hue, darker is deeper
  }).map(([k, v]) => [k, v.split(" ").map(h => [1, 3, 5].map(n => parseInt(h.slice(n, n + 2), 16)))]));
  const color = (ramp, p) => { const r = RAMPS[ramp], q = Math.max(0, Math.min(1, p)) * (r.length - 1), n = Math.min(r.length - 2, Math.floor(q)); return r[n].map((c, m) => c + (r[n + 1][m] - c) * (q - n)); };
  const FT = 3.281, DROP = [0, 100, 300, 600, 1200, 3000, 6000, 9000, 15000];                 // feet, one per step of the depth ramp
  const feet = m => (m * FT < 1000 ? Math.round(m * FT / 10) * 10 : Math.round(m * FT / 100) * 100).toLocaleString("en-US");
  const LAYERS = {
    radar: { title: "Rain radar", from: "radar", credit: "Bahamas Met Office radar",
      note: "Rain seen by the Bahamas Met Office radars at Stella Maris and Marsh Harbour. Press play for the last 2 hours to see which way it is moving. Rings show the distance from the Cape. The gold lane leads to the Cape: rain inside it now should get there about the time marked, and a gold circle marks the rain behind the guess. The guess assumes rain keeps moving the way it did over the last half hour. It misses showers that have not formed yet. It was tested on one day of steady trade wind, not on a front or squall line. It is no substitute for watching the sky. Dark areas are out of radar range. A radar can be down, and small or distant showers can be missed, so no color does not prove a clear sky. It does not show lightning." },
    sst: { title: "Sea surface temperature", from: "sst", ramp: "heat", credit: "GOES-19, NOAA CoastWatch",
      note: "White lines are half a degree apart, thicker on whole degrees. Where they bunch together the temperature changes fast: that is a break. Colors stretch to fit the water in view. Points are about 1 nm apart, so check the gauge on the boat." },
    cur: { title: "Surface currents", from: "ocean", ramp: "speed", credit: "NOAA RTOFS",
      note: "Arrows and moving streaks point the way the water flows, and brighter is faster. Look for places where fast water meets slow water, or runs up onto a drop." },
    ssh: { title: "Sea surface height", from: "ocean", ramp: "height", credit: "NOAA RTOFS",
      note: "Red water stands higher and blue lower than the average of this map. Lines are half an inch apart, and the thick one is the average. Currents tend to run along the lines, and are stronger where they bunch together. The edges between high and low water are worth checking." },
    deep: { title: "Temperature below the surface", from: "ocean", ramp: "heat", credit: "NOAA RTOFS",
      note: "Water temperature at the depth you pick. Lines are half a degree apart. Grey means the bottom is shallower than that depth." },
    score: { title: "Fishing score", from: "zones", ramp: "score", credit: "GEBCO, NOAA, NASA GIBS",
      note: "How promising the water looks out of 10, from bottom structure (40%), current (25%), temperature breaks (20%) and chlorophyll edges (15%). It says nothing about whether it is safe to go: use Fishable water for that. The formula has not been tested against catches. Water under 130 ft deep and the area around Conception Island National Park are not scored." },
    chl: { title: "Chlorophyll (water color)", from: "zones", ramp: "chl", credit: "NASA GIBS",
      note: "Green water holds more plankton and bait, and blue water is clearer. Fish often hold along the edge between them. This is the middle value of the clear satellite pictures from the last 8 days, so an edge may have moved. Grey means cloud, or water too shallow to read." },
    struct: { title: "Bottom structure", from: "depth", ramp: "depth", credit: "GEBCO 2020",
      note: "Shaded seafloor with depth lines in feet. Lines that bunch together are a drop. Points that stick out into deep water are worth a pass. Not reliable in the shallows." }
  };
  const SRC = {
    sst: { url: RAW + "sst-data/sst.json", keep: "cs-sst", every: 18e5, open: openSst },
    ocean: { url: RAW + "ocean-data/ocean.json", keep: "cs-ocean", every: 18e5, open: openOcean },
    depth: { url: "depth.json", keep: "", every: Infinity, open: openDepth }
  };
  for (const s of Object.values(SRC)) Object.assign(s, { data: null, state: "idle", last: 0 });
  /* the scored map comes with the fishing zones, which zones.js loads */
  SRC.zones = { get data() { return window.ZONES ? ZONES.grid() : null; }, get state() { return !window.ZONES || ZONES.failed() || ZONES.made() ? "failed" : "loading"; } };
  const rainy = () => layer === "radar" && !!window.RADAR;
  let was = "", frame = -1, level = 1, playing = 0, painted = "", timer = 0, land = null;

  /* ---------- data ---------- */
  const line = (a, d, n) => Array.from({ length: n }, (_, k) => a + k * d);
  const need_ = (ok, what) => { if (!ok) throw Error("unexpected data: " + what); };
  function openSst(j) {
    need_(j.rows > 20 && j.cols > 20 && j.v.length === j.rows * j.cols && isFinite(Date.parse(j.t)), "sst");
    return { ...j, lat: line(j.lat0, j.d, j.rows), lon: line(j.lon0, j.d, j.cols), v: Float32Array.from(j.v, x => x > 0 ? x / 100 : NaN) };
  }
  function openOcean(j) {
    const n = j.lat.length * j.lon.length, grid = (a, k) => { need_(a.length === n, "ocean"); return { lat: j.lat, lon: j.lon, v: Float32Array.from(a, x => x === null ? NaN : x / k) }; };
    need_(j.t.length && j.t.every(t => isFinite(Date.parse(t))), "ocean");
    return { run: j.run, t: j.t.map(t => Date.parse(t)), depths: j.depths, ssh: j.ssh.map(a => grid(a, 25.4)), u: j.u.map(a => grid(a, 100)), v: j.v.map(a => grid(a, 100)), deep: j.deep.map(f => f.map(a => grid(a, 10))) };
  }
  function openDepth(j) {
    need_(j.v.length === j.rows * j.cols, "depth"); let s = 0;
    return { lat: line(j.lat0, j.d, j.rows), lon: line(j.lon0, j.d, j.cols), v: Float32Array.from(j.v, x => s += x) };
  }
  async function load(key) {
    const s = SRC[key]; if (key === "zones") return;
    if (s.state === "loading" || s.data && s.every === Infinity || Date.now() - s.last < (s.state === "failed" ? 3e4 : s.data ? s.every : 0)) return;
    s.state = "loading"; s.last = Date.now();
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 45000);
    try {
      const r = await fetch(s.url, { signal: stop.signal, cache: "no-cache" });
      if (!r.ok) throw Error(r.status);
      const text = await r.text(); s.data = s.open(JSON.parse(text)); s.state = "ok"; painted = ""; memo.clear();
      if (key === "ocean") frame = -1;
      if (s.keep) try { localStorage.setItem(s.keep, text); } catch (e) {}
    } catch (e) { s.state = "failed"; }
    clearTimeout(t); if (tab === "ocean") map();
  }

  /* place of x between the grid lines: [index, fraction], or null outside */
  function at(a, x) {
    if (!(x >= a[0] && x <= a[a.length - 1])) return null;
    let n = Math.min(a.length - 2, Math.floor((x - a[0]) / (a[a.length - 1] - a[0]) * (a.length - 1)));
    while (n > 0 && a[n] > x) n--; while (n < a.length - 2 && a[n + 1] < x) n++;
    return [n, (x - a[n]) / (a[n + 1] - a[n])];
  }
  /* bilinear; beside a gap it uses only the points that have readings, and a point whose nearest neighbour is a gap has none */
  function sample(g, lat, lon) {
    const p = at(g.lat, lat), q = at(g.lon, lon), C = g.lon.length; if (!p || !q) return NaN;
    if (isNaN(g.v[(p[0] + Math.round(p[1])) * C + q[0] + Math.round(q[1])])) return NaN;
    let sum = 0, wt = 0;
    for (const [j, k, w] of [[0, 0, (1 - p[1]) * (1 - q[1])], [0, 1, (1 - p[1]) * q[1]], [1, 0, p[1] * (1 - q[1])], [1, 1, p[1] * q[1]]]) {
      const v = g.v[(p[0] + j) * C + q[0] + k]; if (!isNaN(v)) { sum += v * w; wt += w; }
    }
    return sum / wt;
  }
  /* a smooth fine copy for drawing. fill: carry values a little way into gaps, because the shoreline or seafloor is drawn over them */
  function fine(g, times, fill) {
    let v = g.v; const R = g.lat.length, C = g.lon.length;
    if (fill) for (let n = 0; n < 3; n++) { const w = v.slice(); for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (isNaN(v[r * C + c])) {
      let s = 0, k = 0; for (let a = Math.max(0, r - 1); a <= Math.min(R - 1, r + 1); a++) for (let b = Math.max(0, c - 1); b <= Math.min(C - 1, c + 1); b++) { const x = v[a * C + b]; if (!isNaN(x)) { s += x; k++; } }
      if (k) w[r * C + c] = s / k; } v = w; }
    const src = { ...g, v }, lat = line(g.lat[0], (g.lat[R - 1] - g.lat[0]) / ((R - 1) * times), (R - 1) * times + 1), lon = line(g.lon[0], (g.lon[C - 1] - g.lon[0]) / ((C - 1) * times), (C - 1) * times + 1);
    lat[lat.length - 1] = g.lat[R - 1]; lon[lon.length - 1] = g.lon[C - 1];
    let out = new Float32Array(lat.length * lon.length), n = 0;
    for (const y of lat) for (const x of lon) out[n++] = sample(src, y, x);
    if (fill) for (let pass = 0; pass < 2; pass++) for (const [step, len, other, jump] of [[1, lon.length, lat.length, lon.length], [lon.length, lat.length, lon.length, 1]]) {   // round off the corners of the coarse grid
      const o = out.slice(), h = times >> 1; for (let a = 0; a < other; a++) for (let b = 0; b < len; b++) { const k = a * jump + b * step; if (isNaN(out[k])) continue;
        let s = 0, w = 0; for (let e = -h; e <= h; e++) { if (b + e < 0 || b + e >= len) continue; const x = out[k + e * step]; if (!isNaN(x)) { s += x; w++; } } o[k] = s / w; } out = o; }
    return { lat, lon, v: out };
  }
  const memo = new Map();
  const once = (key, make) => { if (!memo.has(key)) memo.set(key, make()); return memo.get(key); };

  /* marching squares, in map units. mids collects a point on each piece, for labels */
  const PX_ = lon => sx((lon + 75.4) * 1e4), PY_ = lat => sy((lat - 23.45) * 1e4);
  function contour(g, lev, skip = 1, mids) {
    const C = g.lon.length, R = g.lat.length; let d = "";
    for (let r = 0; r + skip < R; r += skip) for (let c = 0; c + skip < C; c += skip) {
      const a = g.v[r * C + c], b = g.v[r * C + c + skip], e = g.v[(r + skip) * C + c + skip], f = g.v[(r + skip) * C + c];
      const n = (a >= lev) + (b >= lev) + (e >= lev) + (f >= lev); if (n === 0 || n === 4 || isNaN(a + b + e + f)) continue;
      const x0 = PX_(g.lon[c]), x1 = PX_(g.lon[c + skip]), y0 = PY_(g.lat[r]), y1 = PY_(g.lat[r + skip]), cut = [];
      if ((a >= lev) !== (b >= lev)) cut.push([x0 + (x1 - x0) * (lev - a) / (b - a), y0]);
      if ((b >= lev) !== (e >= lev)) cut.push([x1, y0 + (y1 - y0) * (lev - b) / (e - b)]);
      if ((e >= lev) !== (f >= lev)) cut.push([x1 + (x0 - x1) * (lev - e) / (f - e), y1]);
      if ((f >= lev) !== (a >= lev)) cut.push([x0, y1 + (y0 - y1) * (lev - f) / (a - f)]);
      for (let k = 0; k + 1 < cut.length; k += 2) { d += `M${cut[k].map(Math.round).join(" ")}L${cut[k + 1].map(Math.round).join(" ")}`; if (mids) mids.push(cut[k]); }
    }
    return d;
  }
  const stroke = (d, w, op, col = "#fff") => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" opacity="${op}" vector-effect="non-scaling-stroke"/>`;
  function picture(g, rgb) {
    const C = g.lon.length, R = g.lat.length, cv = document.createElement("canvas"); cv.width = C; cv.height = R;
    const ctx = cv.getContext("2d"), im = ctx.createImageData(C, R);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const q = rgb(g.v[r * C + c], r, c); if (q) { const k = ((R - 1 - r) * C + c) * 4; im.data[k] = q[0]; im.data[k + 1] = q[1]; im.data[k + 2] = q[2]; im.data[k + 3] = 255; } }
    ctx.putImageData(im, 0, 0);
    const hx = (g.lon[1] - g.lon[0]) / 2, hy = (g.lat[1] - g.lat[0]) / 2, x0 = PX_(g.lon[0] - hx), x1 = PX_(g.lon[C - 1] + hx), y1 = PY_(g.lat[0] - hy), y0 = PY_(g.lat[R - 1] + hy);
    return `<image href="${cv.toDataURL()}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" preserveAspectRatio="none"/>`;
  }
  const spread_ = (lists, lo, hi) => { const a = lists.flatMap(l => Array.from(l).filter(x => !isNaN(x))).sort((p, q) => p - q); return [a[Math.floor((a.length - 1) * lo)], a[Math.floor((a.length - 1) * hi)]]; };

  /* ---------- one drawing per layer: {svg, lo, mid, hi} ---------- */
  function drawSst(b) {
    const g = SRC.sst.data, a = [];
    const y0 = 23.45 + (TOP - b.y0 - b.H + b.foot) / 1e4, y1 = 23.45 + (TOP - b.y0 - b.head) / 1e4, x0 = b.x0 / KX / 1e4 - 75.4, x1 = (b.x0 + b.W) / KX / 1e4 - 75.4;
    g.lat.forEach((y, r) => { if (y > y0 && y < y1) g.lon.forEach((x, c) => { const v = g.v[r * g.lon.length + c]; if (x > x0 && x < x1 && !isNaN(v)) a.push(v); }); });
    if (a.length < 4) return null;
    a.sort((p, q) => p - q);
    let lo = Math.floor(a[Math.floor(a.length * .02)] * 2) / 2, hi = Math.ceil(a[Math.floor(a.length * .98)] * 2) / 2;   // from the water in view, so a break of a degree still stands out
    if (hi - lo < 2) { const m = Math.round(lo + hi) / 2; lo = m - 1; hi = m + 1; }
    return once(`sst${lo},${hi}`, () => {
      let svg = picture(once("sstfine", () => fine(g, 5)), v => isNaN(v) ? null : color("heat", (v - lo) / (hi - lo)));
      for (let l = lo + .5; l < hi; l += .5) svg += stroke(contour(g, l), l % 1 ? .8 : 1.6, l % 1 ? .5 : .85);
      return { svg, lo: `${lo}°F or cooler`, mid: `${(lo + hi) / 2}°F`, hi: `${hi}°F or warmer` };
    });
  }
  const speeds = f => { const o = SRC.ocean.data, u = o.u[f], v = o.v[f]; return { ...u, v: u.v.map((x, n) => Math.hypot(x, v.v[n])) }; };
  function drawCur() {
    const o = SRC.ocean.data, top = once("curtop", () => Math.max(1, Math.ceil(spread_(o.t.map((_, f) => speeds(f).v), 0, .98)[1] * 2) / 2));
    return once("cur" + frame, () => ({ svg: picture(fine(speeds(frame), 10, true), v => isNaN(v) ? null : color("speed", v / top)), lo: "0 kt", mid: `${top / 2} kt`, hi: `${top} kt or more` }));
  }
  function drawSsh() {
    const o = SRC.ocean.data, top = once("sshtop", () => { const [a, b] = spread_(o.ssh.map(g => g.v), .02, .98); return Math.max(1, Math.ceil(Math.max(-a, b) * 2) / 2); });
    return once("ssh" + frame, () => {
      const g = fine(o.ssh[frame], 10, true); let svg = picture(g, v => isNaN(v) ? null : color("height", (v + top) / (2 * top)));
      for (let l = .5 - top; l < top; l += .5) svg += stroke(contour(g, l + 1e-4, 2), l ? .9 : 1.7, l ? .5 : .85, "#0b1c22");
      return { svg, lo: `${top} in below`, mid: "average", hi: `${top} in above` };
    });
  }
  function drawDeep() {
    const o = SRC.ocean.data, m = o.depths[level], [lo, hi] = once("deeptop" + level, () => { let [a, b] = spread_(o.deep.map(f => f[level].v), .02, .98); a = Math.floor(a * 2) / 2; b = Math.ceil(b * 2) / 2; return b - a < 2 ? [(a + b) / 2 - 1, (a + b) / 2 + 1] : [a, b]; });
    const D_ = SRC.depth.data;
    return once(`deep${frame},${level},${!!D_}`, () => {
      const g = fine(o.deep[frame][level], 10, true), C = g.lon.length;
      if (D_) g.lat.forEach((y, r) => g.lon.forEach((x, c) => { if (sample(D_, y, x) < m) g.v[r * C + c] = NaN; }));
      let svg = picture(g, v => isNaN(v) ? null : color("heat", (v - lo) / (hi - lo)));
      for (let l = lo + .5; l < hi; l += .5) svg += stroke(contour(g, l, 2), l % 1 ? .8 : 1.6, l % 1 ? .45 : .8);
      return { svg, lo: `${lo}°F or cooler`, mid: `${(lo + hi) / 2}°F`, hi: `${hi}°F or warmer` };
    });
  }
  function drawStruct() {
    return once("struct", () => {
      const g = SRC.depth.data, C = g.lon.length, R = g.lat.length, cell = 463, marks = {};
      let svg = picture(g, (m, r, c) => {
        const f = m * FT;                                        // the grid calls some shallow flats land; the real shoreline is drawn on top
        let n = DROP.findIndex(q => q >= f); if (n < 1) n = n < 0 ? DROP.length - 1 : 1;
        const col = color("depth", (n - 1 + Math.min(1, (f - DROP[n - 1]) / (DROP[n] - DROP[n - 1]))) / (DROP.length - 1));
        const p = (a, b) => g.v[Math.max(0, Math.min(R - 1, a)) * C + Math.max(0, Math.min(C - 1, b))];
        const gx = (p(r, c + 1) - p(r, c - 1)) / (2 * cell) * 3, gy = (p(r + 1, c) - p(r - 1, c)) / (2 * cell) * 3;       // light from the northwest, slopes drawn three times as steep
        const lit = Math.max(0, (1 + (-gx + gy) * .7) / Math.hypot(1, gx, gy)), k = .45 + .55 * Math.min(1.35, lit);
        return col.map(q => Math.min(255, q * k));
      });
      for (const f of DROP.slice(1, -1)) { const mids = []; svg += stroke(contour(g, f / FT, 2, mids), f === 600 || f === 3000 ? 1.5 : .9, .75, f < 600 ? "#07303a" : "#eafcff"); marks[f] = mids; }
      return { svg, marks, lo: "Shallow", mid: `${(1200).toLocaleString("en-US")} ft`, hi: "9,000 ft or deeper" };
    });
  }
  const cells = (k, q) => { const g = SRC.zones.data; return { lat: line(g.lat0, g.d, g.rows), lon: line(g.lon0, g.d, g.cols), v: Float32Array.from(g[k] || [], x => x === null ? NaN : x / q) }; };
  const drawScore = () => once("score" + ZONES.made(), () => ({ svg: picture(fine(cells("score", 10), 3), v => isNaN(v) ? null : color("score", v / 6)), lo: "0", mid: "3", hi: "6 or more of 10" }));
  const drawChl = () => !SRC.zones.data.mg ? null : once("chl" + ZONES.made(), () => {
    const a = Math.log(.05), b = Math.log(.8), g = fine(cells("mg", 100), 3);
    return { svg: picture(g, v => isNaN(v) ? null : color("chl", (Math.log(Math.max(.01, v)) - a) / (b - a))), lo: "0.05 clear", mid: "0.2", hi: "0.8 mg/m³ green" };
  });
  const DRAW = { score: drawScore, chl: drawChl, sst: drawSst, cur: drawCur, ssh: drawSsh, deep: drawDeep, struct: drawStruct };

  /* ---------- moving streaks for the current ---------- */
  const calm = matchMedia("(prefers-reduced-motion: reduce)"), flow = $("flow"); let run = 0, sees = null, bits = [], before = 0;
  function dry(lat, lon) {
    if (!land) { const w = 640, h = 600, cv = document.createElement("canvas"); cv.width = w; cv.height = h; const c = cv.getContext("2d", { willReadFrequently: true }), x0 = PX_(-76.75), y0 = PY_(24.95), kx = w / (PX_(-74.55) - x0), ky = h / (PY_(23.05) - y0);
      c.setTransform(kx, 0, 0, ky, -x0 * kx, -y0 * ky); c.fill(new Path2D(P.land)); const im = c.getImageData(0, 0, w, h).data;
      land = (a, b) => { const x = Math.floor((PX_(b) - x0) * kx), y = Math.floor((PY_(a) - y0) * ky); return x < 0 || y < 0 || x >= w || y >= h || im[(y * w + x) * 4 + 3] > 60; }; }
    return land(lat, lon);
  }
  function streak(now_) {
    run = requestAnimationFrame(streak);
    const b = sees, o = SRC.ocean.data, dt = Math.min(.05, (now_ - before) / 1000); before = now_; if (!b || !o || frame < 0) return;
    const c = flow.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1);
    if (flow.width !== Math.round(b.PX * dpr) || flow.height !== Math.round(b.PY * dpr)) { flow.width = Math.round(b.PX * dpr); flow.height = Math.round(b.PY * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = "destination-in"; c.fillStyle = `rgba(0,0,0,${Math.exp(-dt * 2.2)})`; c.fillRect(0, 0, b.PX, b.PY); c.globalCompositeOperation = "source-over";
    const want = Math.min(700, Math.round(b.PX * b.PY / 900)); while (bits.length < want) bits.push({ life: 0 }); bits.length = want;
    c.beginPath(); c.lineWidth = 1.5; c.strokeStyle = "rgba(255,255,255,.8)";
    for (const p of bits) {
      if (p.life <= 0) { p.x = Math.random() * b.PX; p.y = Math.random() * b.PY; p.life = 1 + Math.random() * 3; }
      p.life -= dt; const lon = (b.x0 + p.x * b.u) / KX / 1e4 - 75.4, lat = (TOP - b.y0 - p.y * b.u) / 1e4 + 23.45, uu = sample(o.u[frame], lat, lon), vv = sample(o.v[frame], lat, lon);
      if (isNaN(uu + vv) || dry(lat, lon)) { p.life = 0; continue; }
      const x = p.x + uu * 34 * dt, y = p.y - vv * 34 * dt; c.moveTo(p.x, p.y); c.lineTo(x, y); p.x = x; p.y = y;
    }
    c.stroke();
  }
  const wipe = () => { flow.getContext("2d").setTransform(1, 0, 0, 1, 0, 0); flow.getContext("2d").clearRect(0, 0, flow.width, flow.height); };
  function flowing(b) {
    if (b && sees && b.x0 === sees.x0 && b.y0 === sees.y0 && b.W === sees.W && b.PY === sees.PY && run) return;
    sees = b; wipe(); if (b) bits = [];
    if (b && !calm.matches && !run) { before = performance.now(); run = requestAnimationFrame(streak); }
    if ((!b || calm.matches) && run) { cancelAnimationFrame(run); run = 0; }
  }
  function arrows(b) {
    const o = SRC.ocean.data, gap = 58, nx = Math.round(b.PX / gap), ny = Math.round(b.PY / gap); let s = "";
    for (let n = 0; n < nx; n++) for (let m = 0; m < ny; m++) {
      const x = b.x0 + b.W / nx * (n + .5), y = b.y0 + b.H / ny * (m + .5), lon = x / KX / 1e4 - 75.4, lat = (TOP - y) / 1e4 + 23.45, u = sample(o.u[frame], lat, lon), v = sample(o.v[frame], lat, lon), kt = Math.hypot(u, v);
      if (isNaN(kt) || kt < .05 || dry(lat, lon)) continue;
      const len = (9 + Math.min(1.5, kt) * 18) * b.u, h = 4 * b.u, d = `M0 ${len / 2}V${-len / 2}M${-h} ${-len / 2 + h * 1.3}L0 ${-len / 2}L${h} ${-len / 2 + h * 1.3}`;
      s += `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${(Math.atan2(u, v) / RAD).toFixed(0)})" fill="none" stroke-linecap="round"><path d="${d}" stroke="#05232d" stroke-width="${4 * b.u}" opacity=".7"/><path d="${d}" stroke="#ffc72c" stroke-width="${1.9 * b.u}"/></g>`;
    }
    return s;
  }

  /* ---------- time ---------- */
  const clock = t => new Date(t).toLocaleString("en-US", { timeZone: "America/Nassau", weekday: "short", hour: "numeric" });
  const day = t => new Date(t).toLocaleString("en-US", { timeZone: "America/Nassau", weekday: "short", month: "short", day: "numeric", hour: "numeric" });
  function nowFrame() { const t = SRC.ocean.data.t, d = t.map(x => Math.abs(x - Date.now())); return d.indexOf(Math.min(...d)); }
  const ended = () => { const o = SRC.ocean.data; return o ? (Date.now() - o.t[o.t.length - 1]) / 36e5 : 0; };          // hours past the last frame
  const setFrame = () => { if (SRC.ocean.data && (frame < 0 || frame >= SRC.ocean.data.t.length)) frame = nowFrame(); };
  function stopPlay() { clearInterval(playing); playing = 0; $("play").setAttribute("aria-label", "Play"); $("play").innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 4l14 8-14 8z"/></svg>'; }
  $("play").addEventListener("click", () => {
    if (playing) return stopPlay();
    if (rainy()) playing = setInterval(() => { RADAR.step(); map(); }, 500);
    else if (!SRC.ocean.data) return;
    else playing = setInterval(() => { frame = (frame + 1) % SRC.ocean.data.t.length; map(); }, 1100);
    $("play").setAttribute("aria-label", "Pause"); $("play").innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
  });
  $("when").addEventListener("input", e => { stopPlay(); if (rainy()) RADAR.go(+e.target.value); else frame = +e.target.value; map(); });
  $("deeppick").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { level = +b.dataset.level; map(); } });

  function status(name) {
    const key = LAYERS[name].from, s = SRC[key], g = s.data;
    if (!g) return s.state === "failed" ? "This layer could not be loaded. It needs a signal the first time. Turn it off and on to try again." : "Loading…";
    if (name === "score") return `Bottom, current, temperature and chlorophyll together, worked out ${day(Date.parse(ZONES.made()))}. Not a safety rating.`;
    if (name === "chl") return g.mg ? `Satellite, clear views from the last 8 days${ZONES.dates().chlorophyll ? `, newest ${ZONES.day(ZONES.dates().chlorophyll)}` : ""}. Grey is cloud or shallow.` : "No clear satellite view in the last 8 days.";
    const old = s.state === "failed" ? " <b>Could not check for newer data, so this is the last copy loaded.</b>" : "";
    if (name === "sst") {
      const age = (Date.now() - Date.parse(g.t)) / 36e5;
      return `Satellite readings up to ${day(g.t)}, Nassau time. Grey is cloud.` + (g.cover < .5 ? ` <b>Only ${Math.round(g.cover * 100)}% of the water has a reading.</b>` : "") + (age > 36 ? ` <b>This map is ${Math.round(age / 24)} days old, so breaks have probably moved.</b>` : "") + old;
    }
    if (name === "struct") return "Depth lines at 100, 300, 600, 1,200, 3,000, 6,000 and 9,000 ft. Tap for a depth.";
    if (ended() > 48) return `<b>The last forecast ended ${day(g.t[g.t.length - 1])}, so it is not shown.</b>`;
    return (ended() > 3 ? `<b>This forecast ended ${day(g.t[g.t.length - 1])}. The water has changed since.</b>` : { cur: "Forecast from NOAA's ocean model. Arrows point the way the water flows.", ssh: "Forecast from NOAA's ocean model, compared with this map's average.", deep: "Forecast from NOAA's ocean model. Grey is too shallow." }[name]) + old;
  }

  /* the rain radar comes from radar.js and shares the color key, slider and play button */
  function radar(b) {
    const bar = $("oceanbar"), r = RADAR.draw(b), n = RADAR.count();
    if (r.id !== painted) { painted = r.id; $("mocean").innerHTML = r.svg; }
    flowing(null); $("oceanstatus").innerHTML = RADAR.status(); const say = RADAR.advice(); $("rainguess").hidden = !say; if ($("rainguess").dataset.said !== say) { $("rainguess").dataset.said = say; $("rainguess").innerHTML = say; } $("deeppick").hidden = true; $("times").hidden = !n;
    bar.querySelector(".ramp").hidden = bar.querySelector(".ends").hidden = !r.ready;
    bar.querySelector(".ramp").style.background = `linear-gradient(90deg,${RADAR.colors.map((c, k, a) => `${c} ${k / a.length * 100}% ${(k + 1) / a.length * 100}%`).join(",")})`;
    bar.querySelectorAll(".ends span").forEach((e, k) => e.textContent = RADAR.ends[k]);
    if (n) { $("when").max = n - 1; $("when").value = RADAR.now(); $("whenout").textContent = RADAR.label(); $("when").setAttribute("aria-valuetext", RADAR.label()); } else if (playing) stopPlay();
    return r.over;
  }

  window.OCEAN = {
    has: name => name in LAYERS && (name !== "radar" || !!window.RADAR),
    title: name => name === "radar" ? RADAR.title() : name === "deep" && SRC.ocean.data ? `Temperature at ${feet(SRC.ocean.data.depths[level])} ft` : LAYERS[name].title,
    credit: name => LAYERS[name].credit,
    note: name => LAYERS[name].note + (LAYERS[name].from === "ocean" ? " It is a computer forecast with points about 4.5 nautical miles apart, so small eddies and rips are missing." : ""),
    need() { load("sst"); load("ocean"); load("depth"); },
    rest() { flowing(null); if (playing) stopPlay(); if (window.RADAR) RADAR.rest(); was = ""; },
    /* b is the box in view. Returns the marks that go on top; the picture goes under the land */
    draw(name, b) {
      if (name !== was) { if (playing) stopPlay(); if (was === "radar") RADAR.rest(); was = name; }
      if (name === "radar") return radar(b);
      $("rainguess").hidden = true;
      const from = LAYERS[name].from; load(from); if (name === "deep") load("depth");
      const bar = $("oceanbar"), timed = from === "ocean" && !!SRC.ocean.data && ended() <= 48; setFrame();
      const ready = SRC[from].data && (from !== "ocean" || timed), pic = ready ? DRAW[name](b) : null, box = $("mocean");
      const id = pic ? name + (from === "zones" ? ZONES.made() : "") + frame + level + pic.lo + pic.hi + !!SRC.depth.data : "";
      if (id !== painted || !box.firstChild) { painted = id; box.innerHTML = pic ? pic.svg : ""; }
      $("oceanstatus").innerHTML = status(name);
      bar.querySelector(".ramp").hidden = bar.querySelector(".ends").hidden = !pic;
      bar.querySelector(".ramp").style.background = `linear-gradient(90deg,${RAMPS[LAYERS[name].ramp].map(c => `rgb(${c})`).join(",")})`;
      if (pic) bar.querySelectorAll(".ends span").forEach((e, n) => e.textContent = [pic.lo, pic.mid, pic.hi][n]);
      $("times").hidden = !timed; $("deeppick").hidden = !(timed && name === "deep");
      if (timed) {
        const o = SRC.ocean.data; $("when").max = o.t.length - 1; $("when").value = frame;
        $("whenout").textContent = clock(o.t[frame]); $("when").setAttribute("aria-valuetext", clock(o.t[frame]));
        $("deeppick").innerHTML = o.depths.map((m, n) => `<button type="button" data-level="${n}" aria-pressed="${n === level}">${feet(m)} ft</button>`).join("");
      } else if (playing) stopPlay();
      flowing(name === "cur" && pic ? b : null);
      let over = name === "cur" && pic ? arrows(b) : ""; const put = [];
      if (name === "struct" && pic) Object.entries(pic.marks).forEach(([f, pts], n) => {                                    // one label per depth line, spread across the view
        const wx = b.x0 + b.W * [.2, .75, .45, .25, .7, .4, .6][n], wy = b.y0 + b.head + (b.H - b.head - b.foot) * [.8, .7, .35, .5, .25, .15, .55][n]; let best = null, bd = Infinity;
        for (const p of pts) { const d = (p[0] - wx) ** 2 + (p[1] - wy) ** 2; if (d < bd && !put.some(q => Math.abs(q[0] - p[0]) < 56 * b.u && Math.abs(q[1] - p[1]) < 16 * b.u) && p[0] > b.x0 + 34 * b.u && p[0] < b.x0 + b.W - 90 * b.u && b.seen(p[0], p[1] - 14 * b.u) && b.seen(p[0], p[1] + 14 * b.u)) { bd = d; best = p; } }
        if (best) put.push(best);
        if (best) over += `<text x="${best[0]}" y="${best[1] + 4 * b.u}" text-anchor="middle" style="${b.halo};font-size:${11.5 * b.u}px;font-weight:700">${(+f).toLocaleString("en-US")} ft</text>`;
      });
      return over;
    },
    /* temperature at the surface and each depth, for the spot check: [feet, deg F or null] */
    profile(lat, lon) {
      const o = ended() <= 48 ? SRC.ocean.data : null, m = SRC.depth.data ? sample(SRC.depth.data, lat, lon) : NaN, t = SRC.sst.data ? sample(SRC.sst.data, lat, lon) : NaN; setFrame();
      const out = [[0, isNaN(t) ? null : t]]; if (o) o.depths.forEach((d, n) => { const v = m < d ? NaN : sample(o.deep[frame][n], lat, lon); out.push([feet(d), isNaN(v) ? null : v]); });
      return out;
    },
    depth(lat, lon) { const m = SRC.depth.data ? sample(SRC.depth.data, lat, lon) : NaN; return isNaN(m) ? null : m * FT; },
    /* readings for a tapped point */
    read(lat, lon) {
      const out = [], wait = k => SRC[k].data ? "–" : SRC[k].state === "failed" ? "no signal" : "…", d = SRC.depth.data, o = ended() <= 48 ? SRC.ocean.data : null; setFrame(); if (rainy()) out.push(RADAR.read(lat, lon));
      const m = d ? sample(d, lat, lon) : NaN; out.push(["Depth", isNaN(m) ? wait("depth") : m < 30 ? "under 100 ft" : feet(m) + " ft"]);
      const t = SRC.sst.data ? sample(SRC.sst.data, lat, lon) : NaN; out.push(["Surface temp", isNaN(t) ? wait("sst") : t.toFixed(1) + "°F"]);
      const u = o ? sample(o.u[frame], lat, lon) : NaN, v = o ? sample(o.v[frame], lat, lon) : NaN, kt = Math.hypot(u, v);
      out.push(["Current", isNaN(kt) ? wait("ocean") : kt < .05 ? "slack" : `${kt.toFixed(1)} kt to ${compass((Math.atan2(u, v) / RAD + 360) % 360)}`]);
      const h = o ? sample(o.ssh[frame], lat, lon) : NaN; out.push(["Sea height", isNaN(h) ? wait("ocean") : `${h < 0 ? "−" : "+"}${Math.abs(h).toFixed(1)} in`]);
      const c = o ? sample(o.deep[frame][level], lat, lon) : NaN, lab = o ? `At ${feet(o.depths[level])} ft` : "Deep temp"; out.push([lab, o && m < o.depths[level] ? "too shallow" : isNaN(c) ? wait("ocean") : c.toFixed(1) + "°F"]);
      return out;
    }
  };
  for (const k of ["sst", "ocean"]) try { SRC[k].data = SRC[k].open(JSON.parse(localStorage.getItem(SRC[k].keep))); } catch (e) {}
  document.querySelectorAll("[data-layer][hidden]").forEach(b => b.hidden = !OCEAN.has(b.dataset.layer));
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopPlay(); });
  map();
})();
