# Cape Santa Maria Offshore

Fishing and boating forecast for Cape Santa Maria, Long Island, Bahamas.
A planning aid only. The maps and route are not for navigation.

Satellite imagery: Sentinel-2 cloudless by EOX (CC BY 4.0). Shoreline: OpenStreetMap contributors. Depths: GEBCO_2020.
Live wind, waves and water temperature: Open-Meteo.com (CC BY 4.0).
Surface temperature map: GOES-19 (NOAA CoastWatch). `sst.py` fetches it and a GitHub Action publishes it to the `sst-data` branch every 3 hours.
Screens: `page.html` is one page with five tabs (Today, Map, Fish, Tides, More). The address after `#` picks the screen.
Currents, sea height and deep temperature: NOAA RTOFS ocean model. `ocean.py` fetches it and a GitHub Action publishes it to the `ocean-data` branch every 6 hours.
Rain radar: the Bahamas Met Office's own [radar map](https://radars.bahamasweather.org.bs/), read by `radar.js` straight from the visitor's browser. The notes at the top of that file say which radars are in it. `nowcast.js` guesses whether rain will reach the Cape in the next 90 minutes, and its notes say how it was tested. `bahamas.json` holds the island shapes for its wide view, made once from Natural Earth by `coast.py`.
Bottom structure: `depth.json`, made once from GEBCO_2020 by `depth.py`. `ocean.js` draws all the water layers and the tap readings.

Fishing score and chlorophyll layers, and the spot check: `zones.json` also holds a `grid` with the score and its parts for every cell, made by `zones.py`. Saved spots, boat length and speed stay in the visitor's own browser.
Fishing zones: `zones.py` scores depth (GEBCO_2020, in `depth.npz`), water temperature, surface current (NOAA RTOFS) and chlorophyll (NASA GIBS). A GitHub Action publishes the result to the `zones-data` branch every 6 hours.
Visits: `visits.js` adds to a total and a daily count on [Abacus](https://v2.jasoncameron.dev/abacus), with no account. The notes at the top of that file say how to read them.
Go or no-go calls: `page.html` scores each day on the strongest wind and highest waves in its Windfinder rows from 6 am to 6 pm. The official forecasts in `days` are the fallback and the comparison; the comment "the baseline" in the script has the rules.
Fishable water: `page.html` estimates wave height across the map from the wind, swell and shape of the islands. `shelter.py` explains the method and the buoys it was fitted to, and writes the `COAST` shapes; run it by hand only if the shoreline changes. Coast away from the Cape: Natural Earth.
