"""Fetch sea surface height, currents and temperature at depth around the Cape and write ocean.json for the map.
Run:  python3 ocean.py [output file]      Needs: numpy h5py
.github/workflows/ocean.yml runs this every 6 hours and publishes the file on the ocean-data branch.

All three come from one run of NOAA's RTOFS ocean model, so they agree with each other. It is a forecast, not a measurement,
with points about 4.5 nautical miles apart. One frame every 6 hours, from now to about 36 hours ahead.

ocean.json: run = model run date, t = time of each frame, lat and lon = grid lines, south to north and west to east,
depths = metres below the surface, then one list per frame, row by row from the southwest, null where the model has land or bottom:
  ssh   sea surface height in millimetres, above (+) or below (-) the average of the box at that time
  u, v  surface current toward the east and north, in hundredths of a knot
  deep  one list per depth, temperature in tenths of a degree F"""
import datetime as dt, json, sys
from concurrent.futures import ThreadPoolExecutor
import h5py
import numpy as np
from zones import Remote, get, now

BASE = "https://noaa-nws-rtofs-pds.s3.amazonaws.com/"
S, N, W, E = 23.05, 24.95, -76.75, -74.55
DEPTHS = [50, 100, 150, 200]
AHEAD, OLDEST = 36, 3                                  # hours shown, days back to look for a run


def newest():
    """The newest run that holds at least three frames from now on, and which frames those are."""
    for back in range(OLDEST):
        day = (now - dt.timedelta(days=back)).strftime("%Y%m%d")
        start = dt.datetime.strptime(day, "%Y%m%d").replace(tzinfo=dt.timezone.utc)
        first = max(6, int((now - start).total_seconds() // 21600) * 6)
        have = "".join(get(f"{BASE}?list-type=2&prefix=rtofs.{day}/rtofs_glo_{k}_f").decode() for k in ("3dz", "2ds"))
        leads = [h for h in range(first, first + AHEAD + 1, 6) if all(n in have for n in names(day, h))]
        if len(leads) >= 3:
            return day, start, leads
    sys.exit("no recent RTOFS run, so nothing written")


def names(day, h):
    return f"rtofs.{day}/rtofs_glo_3dz_f{h:03d}_6hrly_hvr_US_east.nc", f"rtofs.{day}/rtofs_glo_2ds_f{h:03d}_diag.nc"


def box(f):
    lat, lon = f["Latitude"][:], (f["Longitude"][:] + 180) % 360 - 180
    j, i = np.where((lat > S) & (lat < N) & (lon > W) & (lon < E))
    b = (slice(j.min(), j.max() + 1), slice(i.min(), i.max() + 1))
    lat, lon = lat[b], lon[b]
    if np.ptp(lat, axis=1).max() > .001 or np.ptp(lon, axis=0).max() > .001:
        sys.exit("the model grid is no longer in straight rows, so nothing written")
    return b, lat[:, 0], lon[0]


def frame(job):
    day, h = job
    deep, flat = (h5py.File(Remote(BASE + n), "r") for n in names(day, h))
    b, lat, lon = box(deep)
    b2, lat2, lon2 = box(flat)
    if lat.shape != lat2.shape or lon.shape != lon2.shape or abs(lat - lat2).max() > .001 or abs(lon - lon2).max() > .001:
        sys.exit("the two model grids do not match, so nothing written")
    clean = lambda a: np.where(np.abs(a.astype(float)) > 100, np.nan, a.astype(float))
    levels = deep["Depth"][:].tolist()
    return dict(lat=lat, lon=lon, ssh=clean(flat["ssh"][(0,) + b2]) * 1000,
                u=clean(deep["u"][(0, 0) + b]) * 194.38, v=clean(deep["v"][(0, 0) + b]) * 194.38,
                deep=[(clean(deep["temperature"][(0, levels.index(d)) + b]) * 1.8 + 32) * 10 for d in DEPTHS])


def whole(a):
    return [None if x != x else int(round(x)) for x in a.ravel().tolist()]


def main():
    day, start, leads = newest()
    with ThreadPoolExecutor(4) as pool:
        frames = list(pool.map(frame, [(day, h) for h in leads]))
    doc = {"run": f"{day[:4]}-{day[4:6]}-{day[6:]}", "t": [(start + dt.timedelta(hours=h)).strftime("%Y-%m-%dT%H:%MZ") for h in leads],
           "lat": np.round(frames[0]["lat"], 4).tolist(), "lon": np.round(frames[0]["lon"], 4).tolist(), "depths": DEPTHS,
           "ssh": [whole(f["ssh"] - np.nanmean(f["ssh"])) for f in frames], "u": [whole(f["u"]) for f in frames], "v": [whole(f["v"]) for f in frames],
           "deep": [[whole(a) for a in f["deep"]] for f in frames]}
    doc["lat"], doc["lon"] = ([round(x, 4) for x in doc[k]] for k in ("lat", "lon"))
    with open(sys.argv[1] if len(sys.argv) > 1 else "ocean.json", "w") as f:
        json.dump(doc, f, separators=(",", ":"))
    print("RTOFS run", doc["run"], "frames", doc["t"][0], "to", doc["t"][-1])


if __name__ == "__main__":
    main()
