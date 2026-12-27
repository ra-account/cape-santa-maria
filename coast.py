"""Make bahamas.json, the island shapes drawn under the rain radar when it is zoomed out past the Cape's own shoreline.
Run by hand only:  python3 coast.py        (standard library only)
Natural Earth 1:10m land and minor islands, public domain, cut to a box and thinned to about half a mile.

bahamas.json: a list of closed shapes, each [lon, lat, lon, lat, ...] in thousandths of a degree."""
import json, pathlib, urllib.request

NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/%s.geojson"
W, S, E, N = -84, 17, -69, 31
THIN = .008                                   # degrees


def clip(p, axis, edge, sign):
    """Sutherland-Hodgman against one side of the box"""
    out = []
    for a, b in zip(p, p[1:] + p[:1]):
        ia, ib = (a[axis] - edge) * sign >= 0, (b[axis] - edge) * sign >= 0
        if ia:
            out.append(a)
        if ia != ib:
            f = (edge - a[axis]) / (b[axis] - a[axis])
            out.append([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
    return out


def thin(p):
    """Douglas-Peucker"""
    keep, todo = {0, len(p) - 1}, [(0, len(p) - 1)]
    while todo:
        a, b = todo.pop()
        (x, y), (u, v) = p[a], p[b]
        size = ((u - x) ** 2 + (v - y) ** 2) ** .5
        far, at = 0, None
        for k in range(a + 1, b):
            q = p[k]
            d = abs((u - x) * (q[1] - y) - (v - y) * (q[0] - x)) / size if size else ((q[0] - x) ** 2 + (q[1] - y) ** 2) ** .5
            if d > far:
                far, at = d, k
        if far > THIN:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [p[k] for k in sorted(keep)]


out = []
for name in ("ne_10m_land", "ne_10m_minor_islands"):
    for f in json.load(urllib.request.urlopen(NE % name, timeout=120))["features"]:
        g = f["geometry"]
        for poly in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
            p = [q[:2] for q in poly[0][:-1]]
            for side in ((0, W, 1), (0, E, -1), (1, S, 1), (1, N, -1)):
                p = clip(p, *side) if p else p
            if len(p) > 2:
                p = thin(p + p[:1])[:-1]
            if len(p) > 2:
                out.append([round(v * 1000) for q in p for v in q])
pathlib.Path(__file__).with_name("bahamas.json").write_text(json.dumps(out, separators=(",", ":")))
print(len(out), "shapes,", sum(map(len, out)) // 2, "points")
