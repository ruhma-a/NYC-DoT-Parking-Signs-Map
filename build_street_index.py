"""Write the two small lookup files the map needs, from the borough zone files:

zones/street_index.json  {street name: [borough keys]}, for the search bar
zones/borough_grid.json  {"lng_lat" cell of 0.01 degrees: [borough keys]}, to know what to load for a view

Re-run after split_boroughs.py regenerates the borough files.
"""
import glob
import json
import math
import os

ZONES_DIR = "zones"


def main():
    index = {}
    grid = {}
    for path in sorted(glob.glob(os.path.join(ZONES_DIR, "zones_*.geojson"))):
        borough = os.path.basename(path)[len("zones_"):-len(".geojson")]
        with open(path, encoding="utf-8") as f:
            features = json.load(f)["features"]
        for name in {" ".join(x["properties"]["on_street"].split()) for x in features}:
            index.setdefault(name, []).append(borough)
        for feature in features:
            for lng, lat in feature["geometry"]["coordinates"]:
                grid.setdefault(f"{math.floor(lng * 100)}_{math.floor(lat * 100)}", set()).add(borough)

    out = os.path.join(ZONES_DIR, "street_index.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(index.items())), f, separators=(",", ":"))
    print(f"{out}: {len(index):,} streets")

    out = os.path.join(ZONES_DIR, "borough_grid.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump({cell: sorted(grid[cell]) for cell in sorted(grid)}, f, separators=(",", ":"))
    print(f"{out}: {len(grid):,} cells")


if __name__ == "__main__":
    main()
