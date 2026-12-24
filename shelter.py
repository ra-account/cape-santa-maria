"""Work out what waves reach the water west of the Cape in an easterly wind, and write the LEE tables in page.html.
Run by hand:  python3 shelter.py && python3 build.py     Needs: numpy. Only needed again if the model or the area changes.

For each point 0.6 nm apart, rays go out in every direction. A ray that meets land, or crosses the Great Bahama Bank from the
south (too shallow for ocean swell), brings no ocean waves. Three tables come out, for directions 0 to 180 degrees:
  swell  share of swell height that arrives past the island. Swell is spread as cos^24 of half the angle (s = 12)
  sea    the same for wind waves, which spread much wider: cos^2.2
  fetch  miles of open water, land to point, over which the wind builds new chop, averaged over the blocked directions
The page adds them as energy (leeFt in page.html): offshore height is split into wind waves (at most the fully developed height for the
wind, 0.0214 U^2 m) and swell; new chop is the JONSWAP fetch law, CHOP U sqrt(F/g). BEND is swell bent round the shore.

BEND, CHOP and the wind-wave spread were fitted to NDBC wave buoys behind other islands in easterly wind (6-hour means, 2014 to 2026,
wave period 10 s or less), each against a buoy on the open side. Share of the open side height, measured and fitted:
  Puerto Rico west 41115 0.59 0.61; Lanai southwest 51213 0.52 0.47; Oahu west 51212 0.57 0.50, southwest 51204 0.60 0.62,
  south 51211 0.50 0.56; Saipan west 52211, half exposed, 0.85 0.76.
Predicting each island from the others, 63 to 96% of heights were within 1 ft, by buoy. The textbook values used before ran too low.
Never checked at the Cape itself, where there is no buoy."""
import json, pathlib, re, urllib.request
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson"   # public domain
S, N, W, E, STEP = 23.42, 23.84, -75.56, -75.31, 0.01
FROM = np.arange(0, 180.1, 22.5)                      # wave directions in the table
BEND = 0.35
CHOP = 0.0019
SPREAD_SWELL, SPREAD_SEA = 24, 2.2
FAR = 100.0                                          # nm, the most fetch the table holds
JOIN = 23.5049                                        # the page's own shoreline covers Long Island north of this
OWNER_CALM = [(23.662, -75.5175), (23.6622, -75.462), (23.6654, -75.366), (23.6624, -75.348), (23.6155, -75.346), (23.5587, -75.343),
              (23.4387, -75.347), (23.4208, -75.4145), (23.4408, -75.4935), (23.455, -75.5207), (23.5547, -75.5196)]
NM = np.array([60 * np.cos(np.radians(23.7)), 60.0])  # degrees to nautical miles
CODE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"       # 0 to 1 in 51 steps

page = (ROOT / "page.html").read_text(encoding="utf-8")


def coast():
    shapes = []
    for f in json.load(urllib.request.urlopen(NE, timeout=120))["features"]:
        g = f["geometry"]
        for p in [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]:
            r = np.array(p[0])[:, :2]
            x, y = r.T
            if not (x.max() > -76.6 and x.min() < -73.5 and y.max() > 22.3 and y.min() < 25.6 and len(r) < 2000):
                continue
            if abs(y.max() - 23.686) < .002 and y.min() < 23:      # Long Island: keep the south
                out = []
                for a, b in zip(r, np.roll(r, -1, 0)):
                    if a[1] <= JOIN:
                        out.append(a)
                    if (a[1] <= JOIN) != (b[1] <= JOIN):
                        out.append(a + (b - a) * (JOIN - a[1]) / (b[1] - a[1]))
                r = np.array(out)
            shapes.append(r)
    for seg in re.search(r'^const GEO="(.*?)";', page, re.M).group(1).split("|"):
        if seg[0] in "MC":
            shapes.append(np.cumsum([[float(v) for v in q.split()] for q in seg[1:].split(";")], 0) / 1e5 + [-75.4, 23.45])
    return shapes


def inside(pt, p):
    a, b = p, np.roll(p, -1, 0)
    cross = (a[:, 1] > pt[1]) != (b[:, 1] > pt[1])
    a, b = a[cross], b[cross]
    return np.count_nonzero(pt[0] < (b[:, 0] - a[:, 0]) * (pt[1] - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0]) % 2


shapes = [s * NM for s in coast()]
A = np.concatenate(shapes + [np.array([[-76.6, 23.25]]) * NM])     # the last edge is the bank
B = np.concatenate([np.roll(s, -1, 0) for s in shapes] + [np.array([[-75.10, 23.25]]) * NM])
az = np.arange(0, 360, 2.0)
rays = np.c_[np.sin(np.radians(az)), np.cos(np.radians(az))]


def reach(pt):
    a, e = A - pt, B - A
    out = np.full(len(az), np.inf)                    # nm to the first land
    for n, (dx, dy) in enumerate(rays):
        den = dx * e[:, 1] - dy * e[:, 0]
        den = np.where(den == 0, 1e-12, den)
        t, s = (a[:, 0] * e[:, 1] - a[:, 1] * e[:, 0]) / den, (a[:, 0] * dy - a[:, 1] * dx) / den
        hit = t[(t > 0) & (t < 120) & (s >= 0) & (s <= 1)]
        if len(hit):
            out[n] = hit.min()
    return out


LAT, LON = np.arange(S, N + STEP / 2, STEP), np.arange(W, E + STEP / 2, STEP)
sea = np.full((len(LAT), len(LON), len(az)), np.nan)
for j, y in enumerate(LAT):
    for i, x in enumerate(LON):
        pt = np.array([x, y]) * NM
        if not any(inside(pt, s) for s in shapes):
            sea[j, i] = reach(pt)


def weights(d, power):
    off = np.radians((az - d + 180) % 360 - 180)
    w = np.where(np.abs(off) <= np.pi / 2, np.cos(off / 2) ** power, 0)
    return w / w.sum()


land = np.isnan(sea[..., 0])
free = np.where(np.isinf(sea), 1.0, 0.0)
miles = np.where(np.isinf(sea), 0.0, np.minimum(sea, FAR))
tables = {"swell": [], "sea": [], "fetch": []}
for d in FROM:
    e = (free * weights(d, SPREAD_SWELL)).sum(-1)
    tables["swell"].append(np.sqrt(e + (1 - e) * BEND**2))
    tables["sea"].append(np.sqrt((free * weights(d, SPREAD_SEA)).sum(-1)))
    tables["fetch"].append(np.sqrt((miles * weights(d, SPREAD_SEA)).sum(-1) / FAR))


def code(v):
    v = np.where(land, np.nan, v)
    while np.isnan(v).any():                          # carry values under the shoreline; the page cuts the land out
        near = np.stack([np.roll(np.pad(v, 1, constant_values=np.nan), s, (0, 1))[1:-1, 1:-1] for s in ((0, 1), (0, -1), (1, 0), (-1, 0))])
        v = np.where(np.isnan(v), np.nanmin(np.where(np.isnan(near), 9, near), 0), v)
        v[v == 9] = np.nan
    return "".join(CODE[int(round(min(max(q, 0), 1) * 51))] for q in v.ravel())


lee = {"s": S, "w": W, "step": STEP, "rows": len(LAT), "cols": len(LON), "far": FAR, **{k: [code(v) for v in t] for k, t in tables.items()}}
new, n = re.subn(r"^const LEE=.*$", lambda _: "const LEE=" + json.dumps(lee, separators=(",", ":")) + ";", page, flags=re.M)
if n != 1:
    raise SystemExit("page.html has no LEE line")
(ROOT / "page.html").write_text(new, encoding="utf-8")

# what it means for typical days: height as a percent of offshore, in the water the owner outlined as calm, and north of it
calm = [np.array(q[::-1]) * NM for q in OWNER_CALM]
mine = np.array([[inside(np.array([x, y]) * NM, np.array(calm)) for x in LON] for y in LAT], bool) & ~land
north = ~land & (LAT[:, None] > 23.67) & (LON[None] < -75.345)
near = mine & (LON[None] > -75.40)
for kt, ft in ((10, 4), (15, 5.5), (15, 7), (20, 7), (25, 9)):
    for wind, wave in ((45, 45), (45, 80), (90, 90), (135, 135), (135, 80)):
        k, v = int(wind / 22.5), int(round(wave / 22.5))
        u, h = kt * .5144, ft / 3.281
        ws = min(h, .0214 * u * u)
        sw, se, fe = tables["swell"][v], tables["sea"][k], tables["fetch"][k]
        chop = np.minimum(CHOP**2 * u * u * fe**2 * FAR * 1852 / 9.81, ws**2 * (1 - se**2))
        t = np.sqrt((h * h - ws * ws) * sw**2 + ws**2 * se**2 + chop) / h
        p = np.percentile(t[mine], [10, 90])
        print(f"{kt} kt from {wind}, {ft} ft from {wave}: calm water {t[mine].mean():.0%} ({p[0]:.0%} to {p[1]:.0%}), near shore {t[near].mean():.0%}, north {t[north].mean():.0%}; chop {np.sqrt(chop[mine].mean()) * 3.281:.1f} ft")
