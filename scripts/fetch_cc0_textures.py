import os
import json
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TEX_DIR = os.path.join(ROOT, "public", "assets", "textures")
HDRI_DIR = os.path.join(ROOT, "public", "assets", "hdri")
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(HDRI_DIR, exist_ok=True)

HDR = {"User-Agent": "DoodhMazdaRace/1.0"}


def get_json(url):
    req = urllib.request.Request(url, headers=HDR)
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode("utf-8"))


def download_file(url, dest):
    req = urllib.request.Request(url, headers=HDR)
    with urllib.request.urlopen(req, timeout=30) as r, open(dest, "wb") as f:
        f.write(r.read())
    kb = os.path.getsize(dest) / 1024.0
    print(f"  OK {os.path.relpath(dest, ROOT)} ({kb:.1f} KB)")


def pick_polyhaven_asset(catalog, keywords):
    for kw in keywords:
        for k in catalog.keys():
            if kw in k.lower():
                return k
    return None


print("Querying Poly Haven CC0 catalogs...")
tex_catalog = get_json("https://api.polyhaven.com/assets?t=textures")
hdri_catalog = get_json("https://api.polyhaven.com/assets?t=hdris")

targets = [
    ("dirt",    ["dirt_floor", "brown_mud", "dry_ground", "gravelly_sand", "sandy_gravel", "dirt"]),
    ("asphalt", ["asphalt_02", "asphalt_04", "asphalt_01", "asphalt"]),
    ("puddle",  ["mud_cracked", "mud_02", "mud_forest", "mud"]),
    ("brick",   ["red_brick", "brick_wall", "weathered_brick", "brick"]),
]

for prefix, kws in targets:
    asset_id = pick_polyhaven_asset(tex_catalog, kws)
    if not asset_id:
        print(f"  WARN no PolyHaven match for {prefix}")
        continue
    print(f"Downloading {prefix} <- PolyHaven '{asset_id}' (1K CC0)...")
    files = get_json(f"https://api.polyhaven.com/files/{asset_id}")
    for key, suffix in [("Diffuse", "albedo"), ("nor_gl", "normal"), ("Rough", "roughness"), ("AO", "ao")]:
        info = files.get(key, {}).get("1k", {})
        url = (info.get("jpg") or info.get("png") or {}).get("url")
        if url:
            ext = "png" if url.endswith(".png") else "jpg"
            try:
                download_file(url, os.path.join(TEX_DIR, f"{prefix}_{suffix}.{ext}"))
            except Exception as e:
                print(f"  FAIL {prefix}_{suffix}: {e}")

# Golden-hour sunset HDRI (1K CC0)
hdri_id = pick_polyhaven_asset(hdri_catalog, ["kloofendal_48d_partly_cloudy_puresky", "sunset_fairway", "golden_bay", "sunset", "evening"])
if hdri_id:
    print(f"Downloading HDRI <- PolyHaven '{hdri_id}' (1K CC0)...")
    hfiles = get_json(f"https://api.polyhaven.com/files/{hdri_id}")
    hurl = hfiles.get("hdri", {}).get("1k", {}).get("hdr", {}).get("url")
    if hurl:
        download_file(hurl, os.path.join(HDRI_DIR, "karachi_golden_hour.hdr"))
else:
    print("  WARN no golden-hour HDRI found")

print("Done fetching CC0 textures & HDRI.")
