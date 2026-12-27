"""Score the water north and west of Cape Santa Maria and pick the best-looking zones.
Run:  python3 zones.py [output file]      Needs: numpy h5py pillow

Four things are scored from 0 to 1 on a grid of about 1 km, then weighted:
  structure    40  steep drops and fingers that rise above the seafloor around them (GEBCO_2020, depth.npz)
  current      25  speed, water crossing the drop, and shear (NOAA RTOFS model, next 24 hours)
  temperature  20  how sharp the surface temperature break is (GOES-19 satellite, from sst.py)
  chlorophyll  15  how sharp the color change is (NASA/NOAA satellites, last 8 days, clear sky only)
The full marks below are fixed, so a day with no real break scores low instead of being stretched to look good.
If a source fails its weight is shared among the others and the file says so. It is a planning guide, not a catch forecast."""
import datetime as dt, io, json, pathlib, re, sys, time, urllib.request, warnings
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent
S, N, W, E, STEP = 23.30, 24.15, -75.95, -74.90, 0.01
LAT = np.round(np.arange(S, N + STEP / 2, STEP), 2)
LON = np.round(np.arange(W, E + STEP / 2, STEP), 2)
CUT = (23.65896, -75.33424)                       # sea end of the owner's route
RANGE_NM, SPACING_NM, COUNT = 16, 3.5, 5
ARC = (225, 45)                                   # bearings from the cut that count as north and west
CLOSED = [(23.74, 23.98, -75.22, -75.00)]          # around Conception Island National Park: a generous box, not the legal line
WEIGHT = {"structure": 40, "current": 25, "temperature": 20, "chlorophyll": 15}
FULL = {"slope": 250, "rise": 300,                # metres per km, metres above the surroundings
        "speed": 1.2, "push": 0.6, "shear": 0.12, # knots, knots across the slope, knots per nm
        "temp": 0.30, "chl": 0.25}                # deg F per nm, fraction per nm
MAX_AGE = {"temperature": 4, "current": 3}        # days; older than this is not used
KM_LAT, KM_LON, NM = 110.6, 111.32 * np.cos(np.radians(23.7)), 1.852
CELL = (STEP * KM_LAT, STEP * KM_LON)             # km
warnings.filterwarnings("ignore", "(Mean of empty|All-NaN)")   # land and cloud
now = dt.datetime.now(dt.timezone.utc)
clip = lambda a: np.clip(a, 0, 1)


def get(url, tries=3, headers={}):
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r:
                return r.read()
        except Exception as e:
            if n == tries - 1 or getattr(e, "code", 0) == 404:
                raise
            time.sleep(4 * (n + 1))


def blur(a, km):
    """Gaussian smoothing that ignores gaps. A cell needs real data in most of its neighbourhood."""
    ok = np.isfinite(a)
    v, w = np.where(ok, a, 0.0), ok.astype(float)
    for axis in (0, 1):
        s = km / CELL[axis]
        k = np.arange(-int(3 * s) - 1, int(3 * s) + 2)
        g = np.exp(-k**2 / (2 * s * s)); g /= g.sum()
        v, w = (np.apply_along_axis(np.convolve, axis, q, g, "same") for q in (v, w))
    return np.where(ok & (w > 0.6), v / np.maximum(w, 1e-9), np.nan)


def grad(a):
    """Change per km toward the north and the east."""
    return np.gradient(a, CELL[0], axis=0), np.gradient(a, CELL[1], axis=1)


def structure():
    z = np.load(ROOT / "depth.npz")
    lat, lon, elev = z["lat"], z["lon"], z["z"].astype(float)
    out, slope = np.full((2, len(LAT), len(LON)), np.nan)
    gy, gx = np.gradient(elev, (lat[1] - lat[0]) * KM_LAT, (lon[1] - lon[0]) * KM_LON)
    steep = np.hypot(gy, gx)
    for j, y in enumerate(LAT):
        a = np.abs(lat - y) <= STEP * .75
        for i, x in enumerate(LON):
            b = np.abs(lon - x) <= STEP * .75
            out[j, i] = -elev[np.ix_(a, b)].mean()
            slope[j, i] = steep[np.ix_(a, b)].mean()
    rise = blur(out, 3.0) - out                                    # positive: shallower than the water around it
    band = np.interp(out, [40, 70, 900, 2200], [0, 1, 1, .3])      # the edge fishes best; very deep flat water least
    return out, clip(slope / FULL["slope"]), band * (.6 * clip(slope / FULL["slope"]) + .4 * clip(rise / FULL["rise"])), slope, rise


def temperature():
    """The same map the page shows (sst.py makes it), so the zones and the picture agree."""
    j = json.loads(get("https://raw.githubusercontent.com/ra-account/cape-santa-maria/sst-data/sst.json"))
    v = np.array(j["v"], float).reshape(j["rows"], j["cols"]) / 100
    v[v <= 0] = np.nan
    r, c = np.round((LAT - j["lat0"]) / j["d"]).astype(int), np.round((LON - j["lon0"]) / j["d"]).astype(int)
    ok = np.ix_((r >= 0) & (r < j["rows"]), (c >= 0) & (c < j["cols"]))
    t = np.full((len(LAT), len(LON)), np.nan)
    t[ok] = v[np.ix_(r[(r >= 0) & (r < j["rows"])], c[(c >= 0) & (c < j["cols"])])]
    gy, gx = grad(blur(t, 3.0))                                    # wide enough to flatten sensor noise and the 2 km cells
    return t, np.hypot(gy, gx) * NM, j["t"][:10]


class Remote(io.RawIOBase):
    """Read only the parts of a large NetCDF file that are needed."""
    BLOCK = 1 << 20
    def __init__(self, url):
        self.url, self.pos, self.have = url, 0, {}
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=60) as r:
            self.size = int(r.headers["Content-Length"])
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = (0, self.pos, self.size)[whence] + off
        return self.pos
    def readinto(self, buf):
        n, done = min(len(buf), self.size - self.pos), 0
        while done < n:
            k, at = divmod(self.pos, self.BLOCK)
            if k not in self.have:
                end = min(self.size, (k + 1) * self.BLOCK) - 1
                self.have[k] = get(self.url, headers={"Range": f"bytes={k * self.BLOCK}-{end}"})
            part = self.have[k][at:at + n - done]
            buf[done:done + len(part)] = part
            done += len(part); self.pos += len(part)
        return n


def current():
    """Mean surface current over the next 24 hours, in knots, from the newest RTOFS run."""
    import h5py
    base = "https://noaa-nws-rtofs-pds.s3.amazonaws.com/"
    for back in range(MAX_AGE["current"]):
        day = (now - dt.timedelta(days=back)).strftime("%Y%m%d")
        start = dt.datetime.strptime(day, "%Y%m%d").replace(tzinfo=dt.timezone.utc)
        first = int((now - start).total_seconds() // 21600 + 1) * 6
        leads = [first + 6 * n for n in range(4)]
        name = lambda h: f"rtofs.{day}/rtofs_glo_3dz_f{h:03d}_6hrly_hvr_US_east.nc"
        have = get(f"{base}?list-type=2&prefix=rtofs.{day}/rtofs_glo_3dz_f").decode()
        if all(name(h) in have for h in leads):
            break
    else:
        raise RuntimeError("no recent RTOFS run")
    box, us, vs = None, [], []
    for h in leads:
        f = h5py.File(Remote(base + name(h)), "r")
        if box is None:
            la, lo = f["Latitude"][:], (f["Longitude"][:] + 180) % 360 - 180
            j, i = np.where((la > S - .2) & (la < N + .2) & (lo > W - .2) & (lo < E + .2))
            box = (slice(j.min(), j.max() + 1), slice(i.min(), i.max() + 1))
            la, lo = la[box], lo[box]
        for key, keep in (("u", us), ("v", vs)):
            a = f[key][(0, 0) + box].astype(float)                 # first time, surface layer
            keep.append(np.where(np.abs(a) > 20, np.nan, a) * 1.9438)
    u, v = np.nanmean(us, axis=0), np.nanmean(vs, axis=0)
    ok = np.isfinite(u) & np.isfinite(v)
    pts, uu, vv = np.c_[la[ok], lo[ok]], u[ok], v[ok]
    U, V = np.full((2, len(LAT), len(LON)), np.nan)
    for j, y in enumerate(LAT):                                    # weighted mean of the nearest model points
        d2 = ((pts[:, :1] - y) * KM_LAT)**2 + ((pts[:, 1:] - LON) * KM_LON)**2
        w = np.exp(-d2 / (2 * 5.0**2)); near = d2.min(axis=0) < 10**2
        U[j] = np.where(near, (w * uu[:, None]).sum(0) / np.maximum(w.sum(0), 1e-12), np.nan)
        V[j] = np.where(near, (w * vv[:, None]).sum(0) / np.maximum(w.sum(0), 1e-12), np.nan)
    span = [start + dt.timedelta(hours=h) for h in (leads[0], leads[-1])]
    return U, V, f"{day[:4]}-{day[4:6]}-{day[6:]}", span


def chlorophyll(depth):
    """Sharpness of the color change. Each picture is judged by itself, because joining pictures makes false edges."""
    from PIL import Image
    cmap = get("https://gibs.earthdata.nasa.gov/colormaps/v1.3/VIIRS_Chlorophyll.xml").decode()
    table = {}
    for rgb, lo_, hi_ in re.findall(r'rgb="([\d,]+)" transparent="false"[^>]*? value="[\[(]([^,]+),([^)\]]+)[)\]]"', cmap):
        if "INF" not in lo_ + hi_:
            table[tuple(map(int, rgb.split(",")))] = np.log((float(lo_) * float(hi_))**.5)
    h, w = len(LAT), len(LON)
    box = f"{W - STEP / 2:.3f},{S - STEP / 2:.3f},{E + STEP / 2:.3f},{N + STEP / 2:.3f}"
    shallow = blur((depth < 60).astype(float), 1.5) > .08          # a pale bottom looks like chlorophyll
    edges, values, days, failed = [], [], [], 0
    for back in range(8):
        day = (now - dt.timedelta(days=back)).strftime("%Y-%m-%d")
        for layer in ("VIIRS_NOAA20_Chlorophyll_a", "VIIRS_NOAA21_Chlorophyll_a", "OCI_PACE_Chlorophyll_a"):
            try:
                png = get("https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1"
                          f"&LAYERS={layer}&STYLES=&SRS=EPSG:4326&BBOX={box}&WIDTH={w}&HEIGHT={h}&FORMAT=image/png&TRANSPARENT=TRUE&TIME={day}", 2)
                px = np.array(Image.open(io.BytesIO(png)).convert("RGBA"))[::-1]
            except Exception:
                failed += 1
                continue
            a = np.array([[table.get(tuple(int(c) for c in p[:3]), np.nan) if p[3] else np.nan for p in row] for row in px])
            a[shallow] = np.nan
            if np.isfinite(a).sum() < 300:
                continue
            gy, gx = grad(blur(a, 2.0))
            edges.append(np.hypot(gy, gx) * NM); values.append(a)
            days.append(np.where(np.isfinite(edges[-1]), (now.date() - dt.date.fromisoformat(day)).days, np.nan))
    if not edges:
        raise RuntimeError(f"no clear pictures in 8 days ({failed} requests failed)")
    edges, days = np.array(edges), np.array(days)
    w8 = np.where(np.isfinite(edges), .8**np.nan_to_num(days), 0)
    total = w8.sum(0)
    edge = np.where(total > 0, (w8 * np.nan_to_num(edges)).sum(0) / np.maximum(total, 1e-9), np.nan)
    edge *= np.where(np.isfinite(edges).sum(0) > 1, 1, .5)         # seen in one picture only: half marks
    return edge, np.exp(np.nanmedian(values, axis=0)), np.nanmin(days, axis=0)


def hull(p):
    p = sorted(map(tuple, p))
    def half(q):
        o = []
        for c in q:
            while len(o) > 1 and (o[-1][0] - o[-2][0]) * (c[1] - o[-2][1]) <= (o[-1][1] - o[-2][1]) * (c[0] - o[-2][0]):
                o.pop()
            o.append(c)
        return o[:-1]
    return half(p) + half(p[::-1])


def everywhere(g):
    """The score and the readings behind it for every cell, so the page can rate any spot. Rows run south to north.
    Whole numbers to keep the file small, null where there is no reading. Water under 40 m deep and the park are left out of the score."""
    scored = np.where(g["depth"] >= 40, g["score"], np.nan)
    for s_, n_, w_, e_ in CLOSED:
        scored[np.ix_((LAT >= s_) & (LAT <= n_), (LON >= w_) & (LON <= e_))] = np.nan
    one = lambda a, k: [None if x != x else int(round(x * k)) for x in np.asarray(a, float).ravel().tolist()]
    out = {"lat0": S, "lon0": W, "d": STEP, "rows": len(LAT), "cols": len(LON), "score": one(blur(scored, 1.2), 10),   # tenths
           "depth": one(np.maximum(g["depth"], 0), 1), "slope": one(g["slope"], 1), "rise": one(g["rise"], 1)}
    for k, v in g["part"].items():
        out[k] = one(v, 100)
    if "temp" in g:
        out.update(f=one(g["temp"], 10), brk=one(g["tgrad"], 100))                                                     # deg F tenths, deg F per nm hundredths
    if "U" in g:
        out.update(kt=one(np.hypot(g["U"], g["V"]), 10), deg=one(np.degrees(np.arctan2(g["U"], g["V"])) % 360, 1), push=one(g["push"], 100))
    if "cval" in g:
        out.update(mg=one(g["cval"], 100), edge=one(g["cgrad"], 100), age=one(g["cage"], 1))                           # mg per cubic metre hundredths, % per nm, days
    return out


COMPASS = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split()
compass = lambda d: COMPASS[round(d / 22.5) % 16]
word = lambda v: "strong" if v >= .66 else "fair" if v >= .33 else "weak"


def main():
    missing, used, got = [], {}, {}                                # got: the readings behind the scores, for the whole map
    depth, steep, st, slope, rise = structure()
    part = {"structure": st}
    try:
        temp, tgrad, tday = temperature()
        if (now.date() - dt.date.fromisoformat(tday)).days > MAX_AGE["temperature"]:
            raise RuntimeError("newest map is " + tday)
        part["temperature"], used["temperature"] = clip(tgrad / FULL["temp"]), tday
        got.update(temp=temp, tgrad=tgrad)
    except Exception as e:
        missing.append("temperature"); print("temperature:", e, file=sys.stderr)
    try:
        U, V, run, span = current()
        speed = np.hypot(U, V)
        dy, dx = grad(blur(depth, 1.5)); size = np.maximum(np.hypot(dy, dx), 1e-9)
        push = -(U * dx + V * dy) / size * steep                   # plus: up onto the drop (best). minus: off it (half marks)
        (uy, ux), (vy, vx) = grad(U), grad(V)
        shear = np.hypot(ux - vy, vx + uy) * NM
        part["current"] = .3 * clip(speed / FULL["speed"]) + .45 * clip(np.where(push > 0, push, -push / 2) / FULL["push"]) + .25 * clip(shear / FULL["shear"])
        used["current"] = run
        got.update(U=U, V=V, push=push)
    except Exception as e:
        missing.append("current"); print("current:", e, file=sys.stderr)
    try:
        cgrad, cval, cage = chlorophyll(depth)
        part["chlorophyll"] = clip(cgrad / FULL["chl"])
        used["chlorophyll"] = None
        got.update(cgrad=cgrad, cval=cval, cage=cage)
    except Exception as e:
        missing.append("chlorophyll"); print("chlorophyll:", e, file=sys.stderr)
    if "temperature" in missing and "current" in missing:
        sys.exit("no temperature and no current: keeping the last zones")

    top = np.zeros(depth.shape)
    for k, v in part.items():
        top += np.nan_to_num(v) * WEIGHT[k]                         # cloud over one spot earns no marks there
    score = 10 * top / sum(WEIGHT[k] for k in part)

    ny, nx = (LAT[:, None] - CUT[0]) * KM_LAT / NM, (LON[None] - CUT[1]) * KM_LON / NM
    dist, bearing = np.hypot(ny, nx), np.degrees(np.arctan2(nx, ny)) % 360
    side = (bearing >= ARC[0]) | (bearing <= ARC[1])
    allowed = (depth >= 60) & side & (dist <= RANGE_NM) & np.isfinite(score)
    for s_, n_, w_, e_ in CLOSED:
        allowed &= ~((LAT[:, None] >= s_) & (LAT[:, None] <= n_) & (LON[None] >= w_) & (LON[None] <= e_))
    smooth = np.where(allowed, np.nan_to_num(blur(np.where(depth >= 40, score, np.nan), 1.2)), 0)

    zones, left = [], smooth.copy()
    while len(zones) < COUNT and left.max() > 0:
        j, i = np.unravel_index(left.argmax(), left.shape)
        far = np.hypot((LAT[:, None] - LAT[j]) * KM_LAT, (LON[None] - LON[i]) * KM_LON) / NM
        area = {(j, i)}; edge = [(j, i)]                            # neighbouring water that scores nearly as well
        while edge:
            a, b = edge.pop()
            for p in ((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)):
                if p not in area and 0 <= p[0] < len(LAT) and 0 <= p[1] < len(LON) and far[p] <= 1.6 and smooth[p] >= .85 * smooth[j, i]:
                    area.add(p); edge.append(p)
        cells = np.array(sorted(area)); pick = (cells[:, 0], cells[:, 1])
        corner = [(LON[b] + o * STEP / 2, LAT[a] + q * STEP / 2) for a, b in area for o in (-1, 1) for q in (-1, 1)]
        mean = lambda a: float(np.nanmean(a[pick])) if np.isfinite(a[pick]).any() else None
        parts = {}
        for k in WEIGHT:
            parts[k] = None if k not in part or mean(part[k]) is None else round(mean(part[k]), 2)
        lo_, hi_ = np.percentile(depth[pick], [5, 95])
        z = {"lat": round(float(LAT[j]), 3), "lon": round(float(LON[i]), 3), "nm": round(float(dist[j, i]), 1),
             "brg": round(float(bearing[j, i])), "score": round(float(smooth[j, i]), 1),
             "depth": [int(round(lo_, -1)), int(round(hi_, -1))], "slope": round(mean(slope)), "rise": round(mean(rise)),
             "parts": parts, "shape": [[round(float(x), 3), round(float(y), 3)] for x, y in hull(corner)]}
        if parts["current"] is not None:
            u, v = mean(U), mean(V)
            z["set"] = {"kt": round(float(np.hypot(u, v)), 1), "deg": round(float(np.degrees(np.arctan2(u, v)) % 360)), "push": round(mean(push), 2)}
        if parts["temperature"] is not None:
            z["temp"] = {"f": round(mean(temp), 1), "break": round(mean(tgrad), 2)}
        if parts["chlorophyll"] is not None:
            z["chl"] = {"mg": round(mean(cval), 2), "edge": round(100 * mean(cgrad)), "date": (now.date() - dt.timedelta(days=int(np.nanmin(cage[pick])))).isoformat()}
        zones.append(z)
        left[far < SPACING_NM] = 0

    seen = [z["chl"]["date"] for z in zones if "chl" in z]
    if "chlorophyll" in used:                                      # the newest clear view of a zone, not of the whole area
        used["chlorophyll"] = max(seen, default=None)
    doc = {"made": now.strftime("%Y-%m-%dT%H:%MZ"), "dates": used, "missing": missing, "weights": WEIGHT, "zones": zones}
    if "current" in used:
        doc["currentSpan"] = [t.strftime("%Y-%m-%dT%H:%MZ") for t in span]
    if "temperature" in part:
        near = (dist <= RANGE_NM) & side & (depth > 60)
        doc["water"] = {"low": round(float(np.nanmin(temp[near])), 1), "high": round(float(np.nanmax(temp[near])), 1), "sharpest": round(float(np.nanmax(tgrad[near])), 2)}
    doc["grid"] = everywhere(dict(depth=depth, slope=slope, rise=rise, score=score, part=part, **got))
    pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "zones.json").write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(doc, indent=1))
    return score, part, depth, zones


if __name__ == "__main__":
    main()
