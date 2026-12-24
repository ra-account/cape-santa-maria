/* "Where to fish": recommended zones on the wind map and in their own section.
   Website only. zones.py scores the water (its notes say how) and GitHub Actions refreshes the file every 6 hours.
   page.html calls ZONES.draw() from map(); without this file the section and its button stay hidden.
   A zone is never a go-ahead: on a day the page rates "Stay in" the zones turn grey and the section says so first. */
(() => {
  const URL_ = "https://raw.githubusercontent.com/ra-account/cape-santa-maria/zones-data/zones.json";
  const KEY = "cs-zones", SHOW = "cs-zones-on", OLD = 36, DEAD = 120;      // hours
  const sec = $("zonebox"), btn = $("zonebtn"), nav = $("zonenav");
  if (!sec || !btn) return;
  let doc = null, on = true, failed = false, lastTry = 0, listed = "";
  try { on = localStorage.getItem(SHOW) !== "0"; } catch (e) {}

  const num = v => typeof v === "number" && isFinite(v);
  function check(j) {
    const ok = isFinite(Date.parse(j.made)) && Array.isArray(j.zones) && j.zones.length &&
      j.zones.every(z => [z.lat, z.lon, z.nm, z.brg, z.score, ...z.depth].every(num) && z.parts && z.shape.length > 2 && z.shape.flat().every(num));
    if (!ok) throw Error("unexpected data");
    return j;
  }
  const age = () => (Date.now() - Date.parse(doc.made)) / 36e5;
  const usable = () => doc && age() < DEAD;
  const stay = () => scores(i).boat < 4.5;
  const word = v => v >= 6.5 ? "Strong" : v >= 4.5 ? "Fair" : "Weak";
  const px = lon => sx((lon + 75.4) * 1e4), py = lat => sy((lat - 23.45) * 1e4);
  const day = t => say(t.slice(0, 10), { month: "short", day: "numeric" });
  const clock = t => new Date(t).toLocaleString("en-US", { timeZone: "America/Nassau", weekday: "short", month: "short", day: "numeric", hour: "numeric" });
  const ft = m => (Math.round(m * 3.281 / 50) * 50).toLocaleString("en-US");

  const pos = (v, a, b) => { const t = Math.round(Math.abs(v) * 600) / 10, d = Math.floor(t / 60); return `${d}° ${(t - d * 60).toFixed(1)}′ ${v < 0 ? b : a}`; };

  /* one plain sentence for each of the four things */
  function reasons(z) {
    const p = z.parts, out = [];
    out.push(["Structure", p.structure, `${ft(z.depth[0])} to ${ft(z.depth[1])} ft (${z.depth[0]} to ${z.depth[1]} m)` +
      (z.rise > 150 ? `, a point standing about ${ft(z.rise)} ft above the bottom around it.` : z.slope > 150 ? ", a steep drop." : ", a gentle slope.")]);
    out.push(["Current", p.current, z.set ? `${z.set.kt.toFixed(1)} kt toward the ${compass(z.set.deg)}, ` +
      (z.set.push > .1 ? "pushing up onto the drop." : z.set.push < -.1 ? "running off the drop." : "running along the edge.") : "No current forecast."]);
    out.push(["Water temp", p.temperature, z.temp ? `${z.temp.f.toFixed(1)}°F, ` +
      (z.temp.break >= .2 ? `a clear break, ${z.temp.break.toFixed(1)}°F per nm.` : z.temp.break >= .08 ? `a slight change, ${z.temp.break.toFixed(1)}°F per nm.` : "no break here.") : "No reading, from cloud or shallows."]);
    out.push(["Chlorophyll", p.chlorophyll, z.chl ? (z.chl.edge >= 8 ? `A color change, about ${z.chl.edge}% per nm` : "Little color change") + `. Last clear view ${day(z.chl.date)}.` : "No clear satellite view here in the last 8 days."]);
    return out;
  }

  function list() {
    const key = [i, stay(), failed, doc && doc.made, doc && Math.floor(age())].join();
    if (key === listed) return; listed = key;
    const d = D[i], name = say(d.date, { weekday: "long", month: "long", day: "numeric" });
    if (!usable()) {
      $("zonehead").innerHTML = doc ? `<p>The newest zones are ${Math.round(age() / 24)} days old, so they are not shown. Breaks and currents will have moved.</p>` : failed ? "<p>The zones could not be loaded. They will try again when you reopen the page.</p>" : "<p>Loading the zones…</p>";
      $("zonelist").innerHTML = ""; $("zonefoot").textContent = ""; return;
    }
    const best = doc.zones[0], w = doc.water, dt = doc.dates, stop = stay();
    let h = stop ? `<div class="alert"><b>${name}: stay in.</b> These zones show where fish may hold. They are not a reason to go.</div>` : "";
    if (age() > OLD) h += `<p class="adv">These zones are from ${clock(doc.made)} and have not refreshed since.</p>`;
    h += `<p>${best.score >= 6.5 ? "At least one zone looks strong." : "Nothing stands out strongly right now."}` +
      (w && w.sharpest < .2 ? ` There is no real temperature break in range: the water is ${w.low.toFixed(1)} to ${w.high.toFixed(1)}°F and the sharpest change is ${w.sharpest.toFixed(1)}°F per nm. So the ranking leans on the bottom and the current.` : "") + "</p>";
    const uses = [dt.temperature && `water temperature up to ${day(dt.temperature)}`, doc.currentSpan && `current forecast ${clock(doc.currentSpan[0])} to ${clock(doc.currentSpan[1])}`, dt.chlorophyll && `chlorophyll up to ${day(dt.chlorophyll)}`].filter(Boolean);
    h += `<p class="sm">Uses ${uses.join(", ")}. Nassau time.${doc.missing.length ? ` <b>Could not be read this time: ${doc.missing.map(esc).join(", ")}.</b>` : ""}` +
      (doc.currentSpan && dayMs(d.date) + 5 * 36e5 > Date.parse(doc.currentSpan[1]) ? ` These are not a forecast for ${say(d.date, { weekday: "long" })}. Look again that morning.` : "") + "</p>";
    $("zonehead").innerHTML = h;
    $("zonelist").innerHTML = doc.zones.map((z, n) => `<div class="panel win zone"${stop ? ' style="border-top-color:var(--edge)"' : ""}><span class="sm">Zone ${n + 1}</span><strong>${z.nm.toFixed(1)} nm ${compass(z.brg)} of the cut</strong><b>${word(z.score)}, ${z.score.toFixed(1)} of 10</b>` +
      reasons(z).map(r => `<div class="meter"><span>${r[0]}</span><i><b style="width:${(r[1] || 0) * 100}%"></b></i><strong>${r[1] === null || r[1] === undefined ? "–" : Math.round(r[1] * 10)}</strong></div><p class="sm">${r[2]}</p>`).join("") +
      `<p>${pos(z.lat, "N", "S")}<br>${pos(z.lon, "E", "W")}</p><button type="button" class="btn" data-zone="${n}">Show on map</button></div>`).join("");
    $("zonefoot").textContent = `Weights: structure ${doc.weights.structure}%, current ${doc.weights.current}%, water temperature ${doc.weights.temperature}%, chlorophyll ${doc.weights.chlorophyll}%. The full mark for each is fixed, so quiet water scores low instead of being stretched to look good. ` +
      "Covers deep water within 16 nm of the cut, from southwest through north to northeast. The area around Conception Island National Park is left out. Distances are straight lines from an approximate position for the cut, not routes. " +
      "Depths come from points about 450 m apart and the current is a computer model with points about 5 nm apart, so use the sounder and look for rips, birds and weed. These are not catch reports. Not for navigation.";
  }

  function layer(v0, u) {
    if (!on || !usable()) return;
    const stop = stay(), col = stop ? "#c3ced1" : "#ffc72c";
    $("mover").insertAdjacentHTML("beforeend", doc.zones.map((z, n) => {
      const x = z.shape.reduce((a, q) => a + px(q[0]), 0) / z.shape.length, y = z.shape.reduce((a, q) => a + py(q[1]), 0) / z.shape.length;
      return `<g class="zonemark"><path d="M${z.shape.map(q => px(q[0]).toFixed(1) + " " + py(q[1]).toFixed(1)).join("L")}Z" fill="${col}" fill-opacity="${stop ? .12 : .24}" stroke="${col}" stroke-width="${2 * u}"${stop ? ` stroke-dasharray="${5 * u} ${4 * u}"` : ""} stroke-linejoin="round"/>` +
        `<circle cx="${x}" cy="${y}" r="${10 * u}" fill="${col}" stroke="#05232d" stroke-width="${1.5 * u}"/><text x="${x}" y="${y + 4.5 * u}" text-anchor="middle" style="font-size:${13 * u}px;font-weight:800;fill:#05232d">${n + 1}</text></g>`;
    }).join(""));
    $("mapnote").textContent = (stop ? "Grey outlines: fishing zones, on a day rated stay in. " : "Gold outlines: recommended fishing zones, best first. ") + $("mapnote").textContent;
  }

  /* a view that holds every zone and the cut */
  function fit() {
    const q = doc.zones.flatMap(z => z.shape).concat([[-75.334, 23.659]]), X = q.map(p => (p[0] + 75.4) * 1e4), Y = q.map(p => (p[1] - 23.45) * 1e4);
    const a = Math.min(...X), b = Math.max(...X), c = Math.min(...Y), e = Math.max(...Y);
    view = { X: (a + b) / 2, Y: (c + e) / 2, W: Math.min(4000, Math.max((b - a) * KX, (e - c) / .95) * 1.2) }; viewName = "";
  }
  function button() { btn.hidden = !usable(); btn.setAttribute("aria-pressed", on); }
  function set(v) { on = v; try { localStorage.setItem(SHOW, v ? "1" : "0"); } catch (e) {} button(); }

  async function load() {
    lastTry = Date.now();
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 30000);
    try {
      const r = await fetch(URL_, { signal: stop.signal, cache: "no-cache" });
      if (!r.ok) throw Error(r.status);
      doc = check(await r.json()); failed = false;
      try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch (e) {}
    } catch (e) { failed = true; }
    clearTimeout(t); button(); map();
  }

  const mid = z => [z.shape.reduce((t, q) => t + px(q[0]), 0) / z.shape.length, z.shape.reduce((t, q) => t + py(q[1]), 0) / z.shape.length];
  window.ZONES = { draw(v0, u) { list(); layer(v0, u); }, spots: () => on && usable() ? doc.zones.map(mid) : [] };
  btn.addEventListener("click", () => { set(!on); if (on) fit(); map(); });
  $("zonelist").addEventListener("click", e => {
    const b = e.target.closest("[data-zone]"); if (!b) return;
    const z = doc.zones[+b.dataset.zone]; set(true);
    view = { X: (z.lon + 75.4) * 1e4, Y: (z.lat - 23.45) * 1e4, W: 1500 }; viewName = ""; map();
    $("map").scrollIntoView({ block: "center", behavior: "smooth" });
  });
  try { doc = check(JSON.parse(localStorage.getItem(KEY))); } catch (e) { doc = null; }
  sec.hidden = false; nav.hidden = false; button(); map(); load();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastTry > 36e5) load(); });
})();
