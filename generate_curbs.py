import geopandas as gpd
import pandas as pd
from shapely.geometry import LineString


def main():
  points_file = "Cleaned_Parking_Data.csv"
  df_points = pd.read_csv(points_file, low_memory=False)

  if "sign_x_coord" in df_points.columns and "sign_y_coord" in df_points.columns:
    gdf_points = gpd.GeoDataFrame(
        df_points,
        geometry=gpd.points_from_xy(
            df_points["sign_x_coord"], df_points["sign_y_coord"]
        ),
        crs="EPSG:2263",
    )
  else:
    raise ValueError(
        "Coordinate columns not recognized in the input CSV file."
    )

  curbs_file = r"C:\Users\arsha\Downloads\nyclion\lion\lion.gdb"
  gdf_curbs = gpd.read_file(curbs_file, layer="lion").to_crs("EPSG:2263")

  if "RB_Layer" in gdf_curbs.columns:
    gdf_curbs = gdf_curbs[gdf_curbs["RB_Layer"].isin(["R", "B"])]

  if "SegmentID" in gdf_curbs.columns:
    gdf_curbs["segment_id"] = gdf_curbs["SegmentID"]

  print("Snapping parking sign points to the nearest curb lines...")
  snapped_points = gpd.sjoin_nearest(
      gdf_points, gdf_curbs, how="left", distance_col="distance_to_curb"
  )

  def create_continuous_line(point_group):
    if len(point_group) > 1:
      return LineString(point_group.geometry.tolist())
    return None

  print("Generating continuous curb lines...")
  continuous_lines = snapped_points.groupby("segment_id").apply(
      create_continuous_line
  )

  gdf_continuous = gpd.GeoDataFrame(
      geometry=continuous_lines.dropna(), crs="EPSG:2263"
  )
  gdf_continuous = gdf_continuous.to_crs("EPSG:4326")

  output_filename = "continuous_parking_zones.geojson"
  gdf_continuous.to_file(output_filename, driver="GeoJSON")
  print(f"Success! Continuous curb lines saved to {output_filename}.")


if __name__ == "__main__":
  main()