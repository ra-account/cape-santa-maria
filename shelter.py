"""Write the COAST line in page.html: the simplified islands that the fishable water map casts its rays against.
Run by hand:  python3 shelter.py && python3 build.py     Needs: numpy. Only needed again if the shoreline changes.

How the page estimates wave height (seaAt, shareOf and heights in page.html):
  From each point 0.6 nm apart, rays go out every 3 degrees. A ray that meets land brings no ocean waves, but the wind builds new chop
  over the open miles between. In an easterly wind the Great Bahama Bank also stops rays from the south, as it is too shallow for
  ocean swell. In other winds only Long Island counts as shelter, so the open side keeps the forecast height.
  Swell is spread around its direction as cos^24 of half the angle, wind waves much wider, cos^2.2, both cut off at 90 degrees.
  Offshore height splits into wind waves (at most the fully developed height for the wind, 0.0214 U^2 m) and swell. What gets past the
  land and the new chop (JONSWAP fetch law, 0.0019 U sqrt(F/g)) add up as energy. 0.35 is the share of swell bent round the shore.
  Water on the Atlantic side of the island keeps the full forecast height in easterly wind, as at the open side buoys below.

0.35, 0.0019 and the wind-wave spread were fitted to NDBC wave buoys behind other islands in easterly wind (6-hour means, 2014 to 2026,
wave period 10 s or less), each against a buoy on the open side. Share of the open side height, measured and fitted:
  Puerto Rico west 41115 0.59 0.61; Lanai southwest 51213 0.52 0.47; Oahu west 51212 0.57 0.50, southwest 51204 0.60 0.62,
  south 51211 0.50 0.56; Saipan west 52211, half exposed, 0.85 0.76.
Predicting each island from the others, 63 to 96% of heights were within 1 ft, by buoy. Not checked at the Cape itself, where there is no
buoy, nor in winds that are not easterly."""
import json, pathlib, re, urllib.request
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson"   # public domain
JOIN = 23.5049                                        # the page's own shoreline covers Long Island north of this
page = (ROOT / "page.html").read_text(encoding="utf-8")


def thin(p, tol):
    """Douglas-Peucker"""
    if len(p) < 3:
        return p
    a, d = p[0], p[-1] - p[0]
    size = np.hypot(*d)
    off = np.abs(d[0] * (p[:, 1] - a[1]) - d[1] * (p[:, 0] - a[0])) / size if size > 1e-9 else np.hypot(*(p - a).T)
    k = int(off.argmax())
    return np.array([p[0], p[-1]]) if off[k] <= tol else np.r_[thin(p[:k + 1], tol)[:-1], thin(p[k:], tol)]


def clip_south(r):
    out = []
    for a, b in zip(r, np.roll(r, -1, 0)):
        if a[1] <= JOIN:
            out.append(a)
        if (a[1] <= JOIN) != (b[1] <= JOIN):
            out.append(a + (b - a) * (JOIN - a[1]) / (b[1] - a[1]))
    return np.array(out)


north = next(s for s in re.search(r'^const GEO="(.*?)";', page, re.M).group(1).split("|") if s[0] == "M")
home = [thin(np.cumsum([[float(v) for v in q.split()] for q in north[1:].split(";")], 0) / 1e5 + [-75.4, 23.45], .001)]
others = []
for f in json.load(urllib.request.urlopen(NE, timeout=120))["features"]:
    g = f["geometry"]
    for p in [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]:
        r = np.array(p[0])[:, :2]
        x, y = r.T
        if not (x.max() > -76.6 and x.min() < -73.5 and y.max() > 22.3 and y.min() < 25.6 and len(r) < 1000):
            continue
        if abs(y.max() - 23.686) < .002 and y.min() < 23:
            home.append(clip_south(r))
        else:
            others.append(thin(r, .001 if x.max() > -76 and x.min() < -74.7 and y.max() > 23.2 and y.min() < 24.2 else .01))
# whole numbers in the page's map units, 1e-4 degree from 75.40 W, 23.45 N. The first two shapes are Long Island
shapes = [np.round((s - [-75.4, 23.45]) * 1e4).astype(int).ravel().tolist() for s in home + others if len(s) > 2]
new, n = re.subn(r"^const COAST=.*$", lambda _: "const COAST=" + json.dumps(shapes, separators=(",", ":")) + ";", page, flags=re.M)
if n != 1 or len(home) != 2:
    raise SystemExit("page.html has no COAST line, or Long Island was not found")
(ROOT / "page.html").write_text(new, encoding="utf-8")
print(len(shapes), "shapes,", sum(len(s) // 2 for s in shapes), "points")
