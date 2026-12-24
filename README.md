# Cape Santa Maria Offshore

Fishing and boating forecast for Cape Santa Maria, Long Island, Bahamas.
A planning aid only. The maps and route are not for navigation.

Satellite imagery: Sentinel-2 cloudless by EOX (CC BY 4.0). Shoreline: OpenStreetMap contributors. Depths: GEBCO_2020.
Live wind, waves and water temperature: Open-Meteo.com (CC BY 4.0).
Water temperature map: GOES-19 (NOAA CoastWatch). `sst.py` fetches it and a GitHub Action publishes it to the `sst-data` branch every 3 hours.
Fishing zones: `zones.py` scores depth (GEBCO_2020, in `depth.npz`), water temperature, surface current (NOAA RTOFS) and chlorophyll (NASA GIBS). A GitHub Action publishes the result to the `zones-data` branch every 6 hours.
Visits: `visits.js` adds to a total and a daily count on [Abacus](https://v2.jasoncameron.dev/abacus), with no account. The notes at the top of that file say how to read them.
Sheltered water: `shelter.py` works out the swell that gets past the island and the chop built behind it in an easterly wind, and writes the `LEE` tables in `page.html`. Run it by hand only if the model changes. Coast south of the Cape: Natural Earth.
