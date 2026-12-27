"""Write depth.json, the seafloor grid behind the map's Structure layer and its tap readings.
Run by hand only if the area changes:  python3 depth.py      (standard library only)

GEBCO_2020 through NOAA CoastWatch, points about 450 m apart. Not reliable in the shallows and not for navigation.
depth.json: lat0/lon0 = southwest point, d = step in degrees, rows x cols from south to north and west to east,
v = depth in metres, 0 = land. Steps of 5 m to 200 m, 10 m to 2000 m, then 20 m, to keep the file small.
Each number is the change from the one before it."""
import csv, io, json, pathlib, urllib.request

URL = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/GEBCO_2020.csv0?elevation%5B(23.1):(24.9)%5D%5B(-76.7):(-74.6)%5D"


def main():
    text = urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": "depth-map/1.0"}), timeout=180).read().decode()
    rows = [(float(a), float(b), float(c)) for a, b, c in csv.reader(io.StringIO(text))]
    lats, lons = sorted({r[0] for r in rows}), sorted({r[1] for r in rows})
    if len(rows) != len(lats) * len(lons):
        raise SystemExit("the grid has gaps, so nothing written")
    out, last = [], 0
    for _, _, z in sorted(rows):
        depth = max(0, -z)
        step = 5 if depth < 200 else 10 if depth < 2000 else 20
        v = max(5, round(depth / step) * step) if z < 0 else 0
        out.append(v - last)
        last = v
    doc = dict(lat0=round(lats[0], 6), lon0=round(lons[0], 6), d=round((lats[-1] - lats[0]) / (len(lats) - 1), 8), rows=len(lats), cols=len(lons), v=out)
    pathlib.Path(__file__).with_name("depth.json").write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    print(len(lats), "x", len(lons))


if __name__ == "__main__":
    main()
