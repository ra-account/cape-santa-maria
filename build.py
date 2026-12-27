"""Turn page.html (the dashboard source) into index.html for the website.
Run:  python3 build.py            (rewrites index.html)
Each forecast update edits only the JSON block in page.html, then runs this."""
import json, pathlib, re, sys

SITE = "https://ra-account.github.io/cape-santa-maria/"   # change when the domain is live
ROOT = pathlib.Path(__file__).resolve().parent
src = (ROOT / "page.html").read_text(encoding="utf-8")

data = re.search(r'<script type="application/json" id="data">(.*?)</script>', src, re.S)
if not data:
    sys.exit("page.html has no data block")
json.loads(data.group(1))                                   # refuse to publish broken data

src = re.sub(r'<meta name="claude:[^>]*>\n?', "", src)
cut = src.index("</style>") + len("</style>")
head, body = src[:cut], src[cut:]
about = "Fishing and boating forecast for Cape Santa Maria, Long Island, Bahamas. Updated three times a day."

html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="description" content="{about}">
<meta property="og:title" content="Cape Santa Maria Offshore">
<meta property="og:description" content="{about}">
<meta property="og:image" content="{SITE}icon-512.png">
<meta property="og:url" content="{SITE}">
<meta name="theme-color" content="#005766">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="CSM Offshore">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" type="image/png" href="icon-192.png">
<style>:root{{color-scheme:dark;background:#0a1214}}body{{margin:0;font:14px system-ui,sans-serif}}img{{max-width:100%}}[hidden]{{display:none!important}}</style>
{head}
</head>
<body>
{body}
<script src="live.js"></script>
<script src="nowcast.js"></script>
<script src="radar.js"></script>
<script src="ocean.js"></script>
<script src="zones.js"></script>
<script src="install.js"></script>
<script src="visits.js"></script>
<script>
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
// A home-screen app can stay open for days: reload when it is reopened after 30 minutes.
let away=0;document.addEventListener("visibilitychange",()=>{{
 if(document.hidden) away=Date.now();
 else if(away && Date.now()-away>18e5 && navigator.onLine) location.reload();
}});
</script>
</body>
</html>
"""
(ROOT / "index.html").write_text(html, encoding="utf-8")
print("index.html written,", len(html), "characters")
