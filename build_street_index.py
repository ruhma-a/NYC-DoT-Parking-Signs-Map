"""Write zones/street_index.json ({street name: [borough keys]}) for the search bar.

Re-run after split_boroughs.py regenerates the borough files.
"""
import glob
import json
import os

ZONES_DIR = "zones"


def main():
    index = {}
    for path in sorted(glob.glob(os.path.join(ZONES_DIR, "zones_*.geojson"))):
        borough = os.path.basename(path)[len("zones_"):-len(".geojson")]
        with open(path, encoding="utf-8") as f:
            features = json.load(f)["features"]
        for name in {" ".join(x["properties"]["on_street"].split()) for x in features}:
            index.setdefault(name, []).append(borough)

    out = os.path.join(ZONES_DIR, "street_index.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(index.items())), f, separators=(",", ":"))
    print(f"{out}: {len(index):,} streets")


if __name__ == "__main__":
    main()
