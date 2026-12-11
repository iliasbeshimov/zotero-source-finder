"""Build the plugin file: an uncompressed zip of exactly the files listed below.

    python3 build.py

Writes dist/source-finder-<version>.xpi and dist/updates.json (what Zotero reads to find updates)
and prints the file's SHA-256. The zip has fixed dates, order and file attributes and no
compression, so anyone who builds the same commit, on any system, gets the same bytes, and
unzipping the file gives back those files.
"""

import hashlib
import json
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
DIST = HERE / "dist"
FILES = [
    "bootstrap.js",
    "content/actions.js",
    "content/app.js",
    "content/history.js",
    "content/hub.css",
    "content/hub.js",
    "content/hub.xhtml",
    "content/library.js",
    "content/lookup.js",
    "content/match.js",
    "content/paper.js",
    "content/reader.js",
    "content/settings.js",
    "content/spots.js",
    "content/stats.js",
    "content/texts.js",
    "content/ui.js",
    "icon.svg",
    "manifest.json",
    "prefs.js",
    "prefs.xhtml",
]

content = sorted(p.relative_to(HERE).as_posix() for p in (HERE / "content").rglob("*") if p.is_file())
if content != [f for f in FILES if f.startswith("content/")]:
    sys.exit(f"content/ must hold exactly the content files in FILES; it holds {content}")

manifest = json.loads((HERE / "manifest.json").read_text(encoding="utf-8"))
zotero = manifest["applications"]["zotero"]
version = manifest["version"]
repo = manifest["homepage_url"]
if zotero["update_url"] != f"{repo}/releases/latest/download/updates.json":
    sys.exit("update_url must be homepage_url + /releases/latest/download/updates.json")
name = f"source-finder-{version}.xpi"

DIST.mkdir(exist_ok=True)
xpi = DIST / name
with zipfile.ZipFile(xpi, "w", zipfile.ZIP_STORED) as z:
    for file in FILES:
        info = zipfile.ZipInfo(file, date_time=(1980, 1, 1, 0, 0, 0))
        info.create_system = 3  # Unix, whatever system builds it
        info.create_version = info.extract_version = 20
        info.external_attr = 0o644 << 16
        z.writestr(info, (HERE / file).read_bytes())

sha256 = hashlib.sha256(xpi.read_bytes()).hexdigest()
updates = {
    "addons": {
        zotero["id"]: {
            "updates": [
                {
                    "version": version,
                    "update_link": f"{repo}/releases/download/v{version}/{name}",
                    "update_hash": f"sha256:{sha256}",
                    "applications": {
                        "zotero": {
                            "strict_min_version": zotero["strict_min_version"],
                            "strict_max_version": zotero["strict_max_version"],
                        }
                    },
                }
            ]
        }
    }
}
with open(DIST / "updates.json", "w", encoding="utf-8", newline="\n") as f:
    f.write(json.dumps(updates, indent=2) + "\n")
print(f"{name}  sha256:{sha256}")
