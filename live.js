/* Live wind and waves for the "Wind now" panel, fetched when the page is open.
   Website only. Model estimates from Open-Meteo (CC BY 4.0, free for non-commercial use), not measurements.
   If the request fails or the figures are old, the scheduled forecast stays on screen.
   The day ratings, warnings and written outlook are never changed here. */
(() => {
  const AT = "latitude=23.75&longitude=-75.35&timezone=America%2FNassau";      // open water off the cape
  const AIR = "https://api.open-meteo.com/v1/forecast?" + AT +
    "&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn";
  const SEA = "https://marine-api.open-meteo.com/v1/marine?" + AT +
    "&current=wave_height,wave_period,sea_surface_temperature&length_unit=imperial&temperature_unit=fahrenheit";
  const box = document.getElementById("helm");
  if (!box) return;
  const SKY = "https://api.open-meteo.com/v1/forecast?" + AT + "&hourly=pressure_msl,weather_code,visibility&past_days=1&forecast_days=2";
  let air = null, sea = null, sky = null, lastTry = 0;

  const num = v => typeof v === "number" && isFinite(v);
  // when the figures are for, as a true instant; null if the reply is unusable
  const when = j => {
    const t = j && j.current && Date.parse(j.current.time + ":00Z") - (j.utc_offset_seconds || 0) * 1000;
    return num(t) ? t : null;
  };
  const fresh = j => when(j) !== null && Math.abs(Date.now() - when(j)) < 36e5;
  const clock = s => { const [h, m] = s.slice(11, 16).split(":").map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
  const point = d => ["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"][Math.round(d / 22.5) % 16];

  function paint() {
    const tile = box.firstElementChild;
    if (!tile || tile.querySelector("span")?.textContent !== "Wind now") return;
    if (!fresh(air)) return;
    const c = air.current;
    if (!num(c.wind_speed_10m) || !num(c.wind_direction_10m) || !num(c.wind_gusts_10m)) return;
    const big = tile.querySelector("strong"), small = tile.querySelector("small");
    const arrow = big.querySelector("svg");
    arrow?.querySelector("path")?.setAttribute("transform", `rotate(${c.wind_direction_10m + 180})`);
    big.textContent = `${Math.round(c.wind_speed_10m)} kt ${point(c.wind_direction_10m)}`;
    if (arrow) big.prepend(arrow);

    let text = `Gusts ${Math.round(c.wind_gusts_10m)} kt`;
    const s = fresh(sea) ? sea.current : null;
    if (s && num(s.wave_height)) {
      text += `, waves ${s.wave_height.toFixed(1)} ft`;
      if (num(s.wave_period)) text += ` every ${Math.round(s.wave_period)} s`;
    }
    if (s && num(s.sea_surface_temperature)) {
      const unit = sea.current_units?.sea_surface_temperature || "";
      const f = unit.includes("C") ? s.sea_surface_temperature * 9 / 5 + 32 : s.sea_surface_temperature;
      text += `, water ${Math.round(f)}°F`;
    }
    // keep the official Bahamas Met line that the page wrote under the figures
    const official = small.innerHTML.includes("<br>") ? small.innerHTML.slice(small.innerHTML.indexOf("<br>")) : "";
    small.innerHTML = `${text}. Live model estimate for ${clock(c.time)} from ` +
      `<a href="https://open-meteo.com/">Open-Meteo</a>, not a measurement.` + official;
  }

  /* two more tiles: the barometer with its 3-hour trend, and storms or poor visibility in the next 12 hours */
  function outlook() {
    if (!box.children.length || !sky || !sky.hourly || !Array.isArray(sky.hourly.time)) return;
    const h = sky.hourly, t = h.time.map(x => Date.parse(x + ":00Z") - (sky.utc_offset_seconds || 0) * 1000), n = t.findIndex(x => Math.abs(x - Date.now()) <= 18e5), out = [];
    if (n < 0) return;
    const p = h.pressure_msl || [], hour = k => clock(h.time[k]).replace(":00", "");
    if (num(p[n]) && num(p[n - 3])) {
      const ch = p[n] - p[n - 3], day = num(p[n - 24]) ? p[n] - p[n - 24] : null;                        // tides in the air move it about 1 mb, so small changes are "steady"
      out.push(["Barometer", `${(p[n] * .02953).toFixed(2)} in`, `${Math.round(p[n])} mb, ${ch <= -1.5 ? "falling" : ch >= 1.5 ? "rising" : "steady"} over 3 hours` + (day === null ? "" : `, ${day < 0 ? "down" : "up"} ${Math.abs(day).toFixed(1)} mb since yesterday`) + ". Open-Meteo model."]);
    }
    const c = (h.weather_code || []).slice(n, n + 13), v = (h.visibility || []).slice(n, n + 13).filter(num);
    if (c.some(num)) {
      const storm = c.findIndex(x => x >= 95), rain = c.findIndex(x => x >= 51 && x < 95);
      out.push(["Next 12 hours", storm >= 0 ? "Thunderstorms" : rain >= 0 ? "Showers" : "No rain", (storm >= 0 ? `Possible from about ${hour(n + storm)}. Watch the sky.` : rain >= 0 ? `Possible from about ${hour(n + rain)}.` : "None in the model.") +
        (v.length ? ` Lowest visibility ${Math.min(...v) >= 18520 ? "over 10" : (Math.min(...v) / 1852).toFixed(1)} nm.` : "") + " Storms can still form.", storm >= 0]);
    }
    for (const [name, big, small, bad] of out) {
      let el = [...box.children].find(x => x.dataset.live === name);
      if (!el) { el = document.createElement("div"); el.dataset.live = name; el.innerHTML = "<span></span><strong></strong><small></small>"; box.append(el); }
      [name, big, small].forEach((s, k) => { if (el.children[k].textContent !== s) el.children[k].textContent = s; });
      el.style.setProperty("--c", bad ? "var(--stop)" : "var(--ink)");
    }
  }

  async function get(url) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
    try { const r = await fetch(url, { signal: stop.signal, cache: "no-store" });
      return r.ok ? await r.json() : null; }
    catch (e) { return null; }
    finally { clearTimeout(timer); }
  }

  async function refresh() {
    lastTry = Date.now();
    const [a, s, k] = await Promise.all([get(AIR), get(SEA), get(SKY)]);
    if (k) sky = k;
    if (a) air = a;
    if (s) sea = s;
    paint(); outlook();
  }

  new MutationObserver(() => { if (![...box.children].some(x => x.dataset.live)) outlook(); paint(); }).observe(box, { childList: true });   // the page redraws the panels every minute
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 9e5);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastTry > 9e5) refresh();
  });
})();
