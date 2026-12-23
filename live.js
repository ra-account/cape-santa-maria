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
  let air = null, sea = null, lastTry = 0;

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
    small.innerHTML = `${text}. Live model estimate for ${clock(c.time)} Nassau time from ` +
      `<a href="https://open-meteo.com/">Open-Meteo</a>, not a measurement.` + official;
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
    const [a, s] = await Promise.all([get(AIR), get(SEA)]);
    if (a) air = a;
    if (s) sea = s;
    paint();
  }

  new MutationObserver(paint).observe(box, { childList: true });   // the page redraws the panels every minute
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 9e5);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastTry > 9e5) refresh();
  });
})();
