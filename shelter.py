"""Work out how much of the ocean's waves reach the water west of the Cape, and write the LEE table in page.html.
Run by hand:  python3 shelter.py && python3 build.py     Needs: numpy. Only needed again if the model or the area changes.

For each point 0.6 nm apart, rays go out in every direction. A ray that meets land, or crosses the Great Bahama Bank from the
south (too shallow for ocean swell), brings no waves. Waves are spread around their main direction (cos^12 of half the angle),
so some wrap past the tip of the Cape. REST is what is left in full shelter: local chop and swell bending round the shore.
REST is set so that an east wind gives half the offshore height over the water the page owner marked as calm (OWNER_HALF).
Wave height share = sqrt(open energy + (1 - open energy) * REST^2). An estimate, not checked against measurements."""
import json, pathlib, re, urllib.request
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson"   # public domain
S, N, W, E, STEP = 23.42, 23.84, -75.56, -75.31, 0.01
FROM = np.arange(0, 180.1, 22.5)                      # wave directions in the table
JOIN = 23.5049                                        # the page's own shoreline covers Long Island north of this
OWNER_HALF = [(23.662, -75.5175), (23.6622, -75.462), (23.6654, -75.366), (23.6624, -75.348), (23.6155, -75.346), (23.5587, -75.343),
              (23.4387, -75.347), (23.4208, -75.4145), (23.4408, -75.4935), (23.455, -75.5207), (23.5547, -75.5196)]
NM = np.array([60 * np.cos(np.radians(23.7)), 60.0])  # degrees to nautical miles
CODE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"       # share 0.40 to 1.00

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


def open_rays(pt):
    a, e = A - pt, B - A
    out = np.ones(len(az))
    for n, (dx, dy) in enumerate(rays):
        den = dx * e[:, 1] - dy * e[:, 0]
        den = np.where(den == 0, 1e-12, den)
        t, s = (a[:, 0] * e[:, 1] - a[:, 1] * e[:, 0]) / den, (a[:, 0] * dy - a[:, 1] * dx) / den
        out[n] = not np.any((t > 0) & (t < 120) & (s >= 0) & (s <= 1))
    return out


LAT, LON = np.arange(S, N + STEP / 2, STEP), np.arange(W, E + STEP / 2, STEP)
sea = np.full((len(LAT), len(LON), len(az)), np.nan)
for j, y in enumerate(LAT):
    for i, x in enumerate(LON):
        pt = np.array([x, y]) * NM
        if not any(inside(pt, s) for s in shapes):
            sea[j, i] = open_rays(pt)


def energy(d):
    w = np.abs(np.cos(np.radians(az - d) / 2)) ** 12
    return (sea * w).sum(-1) / w.sum()


half = [np.array(q[::-1]) * NM for q in OWNER_HALF]
mine = np.array([[inside(np.array([x, y]) * NM, np.array(half)) for x in LON] for y in LAT], bool) & np.isfinite(sea[..., 0])
share = lambda d, rest: np.sqrt(energy(d) + (1 - energy(d)) * rest**2)
rest = min(np.arange(0, .7, .005), key=lambda r: abs(share(90, r)[mine].mean() - .5))
print(f"REST {rest:.3f}")

table = []
for d in FROM:
    v = share(d, rest)
    print(f"from {d:5.1f}: owner's calm water {v[mine].mean():.2f}, water north of it {np.nanmean(v[LAT > 23.67][:, LON < -75.34]):.2f}")
    while np.isnan(v).any():                          # carry values under the shoreline; the page cuts the land out
        near = np.stack([np.roll(np.pad(v, 1, constant_values=np.nan), s, (0, 1))[1:-1, 1:-1] for s in ((0, 1), (0, -1), (1, 0), (-1, 0))])
        v = np.where(np.isnan(v), np.nanmin(np.where(np.isnan(near), 9, near), 0), v)
        v[v == 9] = np.nan
    table.append("".join(CODE[int(round((min(max(q, .4), 1) - .4) / .6 * 51))] for q in v.ravel()))
lee = {"s": S, "w": W, "step": STEP, "rows": len(LAT), "cols": len(LON), "t": table}
new, n = re.subn(r"^const LEE=.*$", lambda _: "const LEE=" + json.dumps(lee, separators=(",", ":")) + ";", page, flags=re.M)
if n != 1:
    raise SystemExit("page.html has no LEE line")
(ROOT / "page.html").write_text(new, encoding="utf-8")
