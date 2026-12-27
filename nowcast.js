/* A guess at whether rain on the radar will reach the Cape in the next 90 minutes. radar.js calls it; it draws and loads nothing itself.
   How: slide the pictures from the last half hour over the newest one to find the one drift that fits best, then look back along that drift
   from the Cape. Whatever is there now arrives next. The place looked at widens with distance, because showers wander, grow and die.
   It assumes rain keeps moving the way it has been. It cannot see showers that have not formed yet.
   Tested on the radar's own pictures for Dec 26 to 27, 2026, a steady trade-wind day: TESTED below holds the results. Test it again on
   a squall line or a front before trusting the numbers for those. */
(() => {
  const N = 280, R = N / 2, AHEAD = 90, STEP = 3, RAIN = 5, NEAR = 3, WIDEN = .2;   // cells of 1 nm with the Cape in the middle; minutes; level 5 is 20 dBZ, real light rain
  const SEEN = 128;                                                                  // nm from the Stella Maris radar, just inside its range
  /* share of the look-back circle with rain in it, the word for it, and how many times in 10 rain then came within 90 minutes.
     Measured at 3,471 dry places and times within 45 nm of the Cape. Likely: 90% came in the showery first half of the day, 63% in the quieter
     second half. Possible: 58% and 33%. Unlikely: 13% and 3%. The numbers below give both halves the same weight, rounded down.
     When rain came after "likely", the guessed time was within 15 minutes for 78%. At the Cape itself there were too few cases to score, and
     two "likely" guesses on the morning of Dec 27 were wrong: no rain came. */
  const TESTED = [[.1, "likely", 7], [.02, "possible", 4], [0, "unlikely", 1]];

  const weight = (g, mask) => Float32Array.from(g, (v, n) => mask[n] ? Math.min(8, Math.max(0, v - 1)) : 0);
  function halve(a, n) { const m = n / 2, o = new Float32Array(m * m); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) o[(y >> 1) * m + (x >> 1)] += a[y * n + x]; return o; }
  const size = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0));

  /* the drift in knots, east and north, that best carries the older pictures onto the newest */
  function drift(list, mask) {
    const now = list[list.length - 1], old = list.filter(f => { const m = (now.t - f.t) / 6e4; return m >= 11 && m <= 31; }); if (old.length < 2) return null;
    const make = n => { const f = [now, ...old].map(p => { let a = weight(p.grid, mask); return n === N ? a : halve(a, N); }), len = f.map(size), wet = []; f[0].forEach((v, k) => { if (v) wet.push(k); });
      return { n, cell: N / n, a: f, len, wet, hours: old.map(p => (now.t - p.t) / 36e5) }; };
    const fit = (g, u, v) => { let sum = 0;
      g.hours.forEach((h, k) => {
        const b = g.a[k + 1], dx = u * h / g.cell, dy = -v * h / g.cell, x0 = Math.floor(dx), y0 = Math.floor(dy), fx = dx - x0, fy = dy - y0, n = g.n; let s = 0;
        const get = (x, y) => x >= 0 && y >= 0 && x < n && y < n ? b[y * n + x] : 0;
        for (const c of g.wet) { const x = c % n - x0, y = (c / n | 0) - y0; s += g.a[0][c] * ((get(x, y) * (1 - fx) + get(x - 1, y) * fx) * (1 - fy) + (get(x, y - 1) * (1 - fx) + get(x - 1, y - 1) * fx) * fy); }
        sum += s / (g.len[0] * g.len[k + 1] || 1);
      }); return sum / g.hours.length; };
    const best = (g, us, vs) => { let top = { fit: -1 }; for (const u of us) for (const v of vs) { const q = fit(g, u, v); if (q > top.fit) top = { u, v, fit: q }; } return top; };
    const span = (a, b, d) => Array.from({ length: Math.round((b - a) / d) + 1 }, (_, k) => a + k * d);
    const c = best(make(N / 2), span(-60, 60, 5), span(-60, 60, 5)), fine = make(N), m = best(fine, span(c.u - 5, c.u + 5, 2.5), span(c.v - 5, c.v + 5, 2.5));
    return { ...best(fine, span(m.u - 1, m.u + 1, 1), span(m.v - 1, m.v + 1, 1)), wet: fine.wet.length };
  }

  /* list: pictures, oldest first, as {t, grid}; grid is N x N levels, north at the top. radar: [nm east, nm north] of the radar from the Cape.
     Returns {word: "raining" | "likely" | "possible" | "unlikely" | "unknown", ...} */
  function guess(list, radar) {
    const now = list[list.length - 1], g = now.grid, at = (x, y) => x >= 0 && y >= 0 && x < N && y < N ? g[y * N + x] : 0;
    const mask = new Uint8Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) mask[y * N + x] = Math.hypot(x + .5 - R - radar[0], R - y - .5 - radar[1]) < SEEN;
    const look = (e, n, r) => { let wet = 0, all = 0, top = 0; const cx = R + e - .5, cy = R - n - .5;
      for (let y = Math.ceil(cy - r); y <= cy + r; y++) for (let x = Math.ceil(cx - r); x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) { const v = at(x, y); all++; if (v >= RAIN) wet++; if (v > top) top = v; } return { share: wet / all, top }; };
    const here = look(0, 0, NEAR + .3), d = drift(list, mask), sure = d && d.wet >= 25 && d.fit >= .35 && Math.hypot(d.u, d.v) < 58, move = sure ? { u: d.u, v: d.v, kt: Math.hypot(d.u, d.v), fit: d.fit } : null;
    if (here.top >= RAIN) return { word: "raining", top: here.top, move };
    if (!move) return { word: d && d.wet < 25 ? "clear" : "unknown", move };
    let best = { share: 0 }, first = null, end = AHEAD;
    for (let m = STEP; m <= AHEAD; m += STEP) {
      const h = m / 60, e = -move.u * h, n = -move.v * h; if (Math.hypot(e - radar[0], n - radar[1]) > SEEN) { end = m; break; }       // beyond the radar's sight
      const far = move.kt * h, wide = look(e, n, NEAR + WIDEN * far); if (wide.share > best.share) best = { ...wide, m, e, n };
      if (!first && look(e, n, NEAR + .3).top >= RAIN) first = { m, e, n };
    }
    const [, word, of] = TESTED.find(q => best.share >= q[0]); if (word === "unlikely") return { word, of, move, end };
    const hit = first || best; return { word, of, move, end, share: best.share, top: best.top, t: now.t + hit.m * 6e4, e: hit.e, n: hit.n };
  }
  const NOWCAST = { N, AHEAD, NEAR, WIDEN, RAIN, guess };
  if (typeof module === "object") module.exports = NOWCAST; else window.NOWCAST = NOWCAST;
})();
