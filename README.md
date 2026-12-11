# **🗺️**NYC DOT Curbside Parking Regulations Map

**An interactive civic-tech web application built in collaboration with the NYC Department of Transportation (DOT) Asset Management Unit. Converts point-based street sign work orders from NYC OpenData into continuous, color-coded curb segments with real-time hourly parking availability filtering.**

## Overview

While the NYC DOT publicly shares its **Parking Regulation Locations and Signs** dataset on NYC OpenData, the raw data only records the isolated point coordinates of individual street signs. For drivers and city planners, knowing where a sign pole sits does not immediately answer the practical question: *"Where along this block can I legally park right now?"*

This project bridges that gap through an end-to-end geospatial ETL pipeline and interactive web map:

1. **Ingests & Cleans** active street sign work orders from NYC OpenData.

2. **Snaps & Geometrizes** isolated sign coordinates onto physical street segments from the NYC Department of City Planning (DCP) **LION** street network.

3. **Visualizes & Evaluates** parking legality in real time via color-coded curb lines, address lookup, borough filtering, and an interactive **8:00 AM – 8:00 PM** time slider.

## **✨**Key Features

* **Automated Python ETL Pipeline (`data_cleaning.py`):** Filters raw NYC OpenData records to isolate active sign inventory (`record_type == 'Current'`), excludes historical repair orders, and validates NY State Plane coordinates (`sign_x_coord`, `sign_y_coord` in `EPSG:2263`).

* **Geospatial Curb-Line Snapping (`generate_curbs.py`):** Uses `GeoPandas` and `Shapely` to filter the NYC DCP LION geodatabase to physical roadbed layers (`RB_Layer` in `['R', 'B']`), performs nearest-neighbor spatial joins (`sjoin_nearest`), aggregates regulations by `SegmentID`, and exports continuous `LineString` geometries to web-ready WGS84 (`EPSG:4326`) GeoJSON.

* **Dynamic Temporal Filtering (8 AM – 8 PM):** Features an interactive time slider and quick-select presets powered by client-side JavaScript regular expressions (`Regex`) that parse sign time windows (e.g., `8AM–6PM`, `8:30AM–9:30AM`) and dynamically update curb colors and pop-up status badges as restrictions expire.

* **Borough Filtering & Address Search:** Enables instant lookup of NYC addresses alongside borough-level filtering for focused exploration.

* **Click-to-View Regulation Cards:** Clicking any curb segment opens a high-contrast pop-up displaying the live parking status badge, full underlying sign regulation text, and LION `SegmentID`.

* **WCAG-Compliant Accessibility & Mobile Design:** Built with a WCAG AA/AAA high-contrast color palette (Emerald, Amber, Crimson) paired with explicit text badges, `44px` minimum touch targets, keyboard focus rings, and a responsive mobile control bar.

## System Architecture & Data Pipeline

```
NYC OpenData (nfid-uabd) ──► [ data_cleaning.py ] ──► Cleaned_Parking_Data.csv
                                                            │
NYC DCP LION (lion.gdb)  ──► [ generate_curbs.py ] ◄────────┘
                                    │
                                    ▼
                     continuous_parking_zones.geojson
                                    │
                                    ▼
                        [ index.html (Leaflet.js) ]
                  (Color-Coding, Search & 8AM–8PM Filter)

```

### Data Sources

| Dataset | Source | Role in Pipeline | 
| ----- | ----- | ----- | 
| **Parking Regulation Locations and Signs (`nfid-uabd`)** | NYC OpenData / NYC DOT | Provides active work-order sign descriptions, facing directions, and State Plane coordinates. | 
| **LION Single Line Street Base Map (`lion.gdb`)** | NYC Dept. of City Planning (DCP) | Provides physical roadbed polylines (`EPSG:2263`) and unique 7-digit `SegmentID` values for spatial snapping. | 

## **🛠️**Tech Stack

* **Data Engineering & GIS:** Python, `pandas`, `GeoPandas`, `Shapely`, `Pyogrio`

* **Frontend & Mapping:** HTML5, CSS3, Vanilla JavaScript (ES6+), `Leaflet.js`, Fetch API

* **Deployment:** GitHub Pages

## Local Setup & Usage

Because raw geospatial datasets (`lion.gdb` and OpenData CSVs) exceed GitHub's file size limits, they are excluded via `.gitignore`. To regenerate the GeoJSON layer locally:

1. **Clone the repository**

   ```
   git clone https://github.com/ruhma-a/NYC-DoT-Parking-Signs-Map.git
   cd NYC-DoT-Parking-Signs-Map
   
   ```

2. **Install Python dependencies**

   ```
   python -m venv .venv
   source .venv/bin/activate  # On Windows: .venv\Scripts\activate
   pip install pandas geopandas shapely pyogrio
   
   ```

3. **Download Source Data**

   * Download the **Parking Regulation Locations and Signs** CSV from [NYC OpenData](https://data.cityofnewyork.us/).

   * Download the **LION File Geodatabase (`lion.gdb`)** from [NYC DCP BYTES of the BIG APPLE](https://www.nyc.gov/site/planning/data-maps/open-data/dwn-lion.page).

4. **Run the ETL & Spatial Pipeline**

   ```
   python data_cleaning.py
   python generate_curbs.py
   
   ```

   This outputs `continuous_parking_zones.geojson` in the project root.

5. **Launch the Web Map**
   Serve the root directory using any static HTTP server (e.g., VS Code Live Server or `python -m http.server 8000`) and open `http://localhost:8000`.

## Known Limitations & Future Roadmap

To scale this prototype from a borough-level web map into a city-wide production tool for NYC DOT, future iterations will target:

* **Vector Tiles for City-Wide Scale:** Converting static GeoJSON outputs into vector tiles (such as `PMTiles` or Mapbox Vector Tiles) to eliminate mobile browser memory overhead when rendering all 1,000,000+ city-wide signs simultaneously.

* **Day-of-Week & NLP Rule Parsing:** Expanding the temporal engine beyond daily `8 AM – 8 PM` windows to parse calendar exceptions (e.g., *"Except Sunday"*, Alternate Side Parking street-cleaning days) using lightweight NLP extraction.

* **True Sidewalk Curb Offsets:** Combining LION `StreetWidth` fields with OpenData `facing_direction` attributes and `Node_stname` tables to offset roadbed centerlines onto exact left and right sidewalk edges with cross-street context.

* **Automated OpenData CI/CD Sync:** Scheduling a GitHub Actions workflow connected to the NYC OpenData Socrata API (`nfid-uabd`) to automatically regenerate curb geometries whenever NYC DOT closes new sign work orders.

## **👥**Project Team

* **Ruhma Arshad** — Project Lead, Frontend Architecture & Temporal Logic

* **Sanjar Melikov** — Data Engineering & Geospatial Processing Lead
