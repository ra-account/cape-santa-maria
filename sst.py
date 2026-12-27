"""Fetch sea temperature around the Cape and write sst.json for the "Surface temp" map.
Run:  python3 sst.py [output file]        (standard library only)
.github/workflows/sst.yml runs this every 3 hours and publishes the file on the sst-data branch,
because NOAA's servers do not let a web page read them directly.

GOES-19 satellite, hourly at 2 km, last 72 hours combined (newest 24 hours first; clouded water stays blank).
Land comes from sst_land.txt, north at the top, taken once from the JPL MUR land mask.

sst.json: t = time of the newest data, oldest = time of the oldest, cover = share of the water with a reading,
lat0/lon0 = southwest cell center,
d = grid step in degrees, rows x cols from south to north and west to east,
v = temperature in hundredths of a degree F, 0 = no reading, -1 = land."""
import csv, io, json, pathlib, statistics, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

BOX = "%5B(23.2):(24.8)%5D%5B(-76.6):(-74.7)%5D"
GOES = "https://cwcgom.aoml.noaa.gov/erddap/griddap/goes19SSThourly.csv0?sst"
LAND = pathlib.Path(__file__).with_name("sst_land.txt")


def read(url):
    """{(time, lat, lon): value} with blanks left out"""
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "sst-map/1.0"})
            text = urllib.request.urlopen(req, timeout=120).read().decode()
            break
        except OSError:
            if attempt == 2:
                raise
            time.sleep(10)
    out = {}
    for t, lat, lon, v in csv.reader(io.StringIO(text)):
        v = float(v or "nan")
        if v == v:
            out[t, round(float(lat), 3), round(float(lon), 3)] = v
    return out


def quiet(url):
    try:
        return read(url)
    except (OSError, ValueError) as e:
        print("could not read", url[:70], e)
        return {}


def combine(parts, land):
    cells = {}
    for (t, lat, lon), v in ((k, v) for p in parts for k, v in p.items()):
        if -2 < v < 40:
            cells.setdefault((lat, lon), []).append((t, v))
    if not cells:
        return None
    newest = max(t for c in cells.values() for t, _ in c)
    age = lambda t: (time.mktime(time.strptime(newest, "%Y-%m-%dT%H:%M:%SZ")) - time.mktime(time.strptime(t, "%Y-%m-%dT%H:%M:%SZ"))) / 3600
    d, lat0, lon0, rows, cols = .02, 23.21, -76.61, 80, 97
    grid, oldest = [[None] * cols for _ in range(rows)], newest
    for (lat, lon), c in cells.items():
        r, k = round((lat - lat0) / d), round((lon - lon0) / d)
        if not (0 <= r < rows and 0 <= k < cols):
            continue
        use = next(u for u in ([x for x in c if age(x[0]) < h] for h in (24, 48, 999)) if u)
        grid[r][k] = statistics.median(v for _, v in use)
        oldest = min(oldest, min(t for t, _ in use))
    # a 3 x 3 median removes single-cell speckle and keeps edges
    v, water, got = [], 0, 0
    for r in range(rows):
        for k in range(cols):
            dry = land[r][k] == "#"
            water += not dry
            if grid[r][k] is None:
                v.append(-1 if dry else 0)
                continue
            got += not dry
            box = [grid[a][b] for a in range(max(0, r - 1), min(rows, r + 2)) for b in range(max(0, k - 1), min(cols, k + 2)) if grid[a][b] is not None]
            v.append(round((statistics.median(box) * 1.8 + 32) * 100))
    print(f"GOES-19 covers {got / water:.0%} of the water, {oldest} to {newest}")
    return dict(t=newest, oldest=oldest, cover=round(got / water, 2), lat0=lat0, lon0=lon0, d=d, rows=rows, cols=cols, v=v)


def main():
    land = LAND.read_text().split()[::-1]                # south first, like the grid
    urls = [f"{GOES}%5Blast-{a}:last-{b}%5D{BOX}" for a, b in ((71, 48), (47, 24), (23, 0))]
    with ThreadPoolExecutor(3) as pool:
        out = combine(list(pool.map(quiet, urls)), land)
    if not out:
        sys.exit("no temperature data, so nothing written")
    with open(sys.argv[1] if len(sys.argv) > 1 else "sst.json", "w") as f:
        json.dump(out, f, separators=(",", ":"))


if __name__ == "__main__":
    main()
