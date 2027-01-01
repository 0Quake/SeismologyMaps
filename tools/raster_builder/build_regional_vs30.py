"""Build v3-colored PMTiles v3 raster archives for regional VS30 datasets.

Datasets (from tools/raster_builder/raw/):
  - china_geosck2026 : Mainland China GeoSCK 2026 (30 arcsec GeoTIFF) -> z=0..8
  - armenia          : Armenia 3 arcsec GeoTIFF                       -> z=0..10
  - dingri           : Dingri EQ (Tibet) 3 arcsec CSV (inside zip)    -> z=0..10
  - pakistan         : Pakistan & Kashmir 5 arcmin Excel (Zhou 2022)  -> z=0..7

All layers use palette.avs30_to_rgba() (v3 log scale, 100-1500 m/s) to match
the unified AVS30 color ramp and legend_avs30_v3.svg.
"""

from __future__ import annotations

import argparse
import io
import math
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import write as pmtiles_write
from rasterio.enums import Resampling

from palette import avs30_to_rgba

RAW_DIR = Path(__file__).resolve().parent / "raw"
DEFAULT_OUT = Path(__file__).resolve().parent / "out"
TILE_SIZE = 256
MAX_LAT = 85.0511287798066


def tile_lonlat_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    n = 2 ** z
    west = x / n * 360.0 - 180.0
    east = (x + 1) / n * 360.0 - 180.0
    north = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n))))
    south = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * (y + 1) / n))))
    return west, south, east, north


def tile_pixel_lonlat(z: int, x: int, y: int, size: int = TILE_SIZE) -> tuple[np.ndarray, np.ndarray]:
    n = 2 ** z
    px = np.arange(size, dtype=np.float64) + 0.5
    lons = (x + px / size) / n * 360.0 - 180.0
    merc_y = y + px / size
    lats = np.degrees(np.arctan(np.sinh(math.pi * (1.0 - 2.0 * merc_y / n))))
    return lons, lats


def lonlat_to_tile_range(
    west: float, south: float, east: float, north: float, z: int
) -> tuple[int, int, int, int]:
    n = 2 ** z
    south_c = max(min(south, MAX_LAT), -MAX_LAT)
    north_c = max(min(north, MAX_LAT), -MAX_LAT)
    west_c = max(min(west, 179.999999), -180.0)
    east_c = max(min(east, 179.999999), -180.0)

    def lat_to_y(lat: float) -> int:
        rad = math.radians(lat)
        val = (1.0 - math.asinh(math.tan(rad)) / math.pi) / 2.0 * n
        return int(min(max(math.floor(val), 0), n - 1))

    def lon_to_x(lon: float) -> int:
        return int(min(max(math.floor((lon + 180.0) / 360.0 * n), 0), n - 1))

    return lon_to_x(west_c), lon_to_x(east_c), lat_to_y(north_c), lat_to_y(south_c)


def encode_png(rgba: np.ndarray) -> bytes:
    buf = io.BytesIO()
    img = Image.fromarray(rgba, mode="RGBA")
    img.save(buf, format="PNG", optimize=False, compress_level=6)
    return buf.getvalue()


def _write_pmtiles(
    out_path: Path,
    name: str,
    attribution: str,
    bounds: tuple[float, float, float, float],
    min_zoom: int,
    max_zoom: int,
    render_tile_fn,
) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    count = 0
    total_bytes = 0

    with pmtiles_write(str(out_path)) as writer:
        for z in range(min_zoom, max_zoom + 1):
            x0, x1, y0, y1 = lonlat_to_tile_range(bounds[0], bounds[1], bounds[2], bounds[3], z)
            tiles_z = []
            for x in range(x0, x1 + 1):
                for y in range(y0, y1 + 1):
                    tiles_z.append((zxy_to_tileid(z, x, y), x, y))
            tiles_z.sort(key=lambda item: item[0])

            z_written = 0
            for tid, x, y in tiles_z:
                rgba = render_tile_fn(z, x, y)
                if rgba is None or not np.any(rgba[..., 3]):
                    continue
                data = encode_png(rgba)
                writer.write_tile(tid, data)
                count += 1
                z_written += 1
                total_bytes += len(data)
            print(
                f"  [{name}] z={z}: {z_written} tiles (cum {count}, {total_bytes/1e6:.2f} MB)",
                flush=True,
            )

        center_z = min(max_zoom, max(min_zoom, 5))
        header = {
            "tile_type": TileType.PNG,
            "tile_compression": Compression.NONE,
            "min_zoom": min_zoom,
            "max_zoom": max_zoom,
            "min_lon_e7": int(round(bounds[0] * 1e7)),
            "min_lat_e7": int(round(bounds[1] * 1e7)),
            "max_lon_e7": int(round(bounds[2] * 1e7)),
            "max_lat_e7": int(round(bounds[3] * 1e7)),
            "center_zoom": center_z,
            "center_lon_e7": int(round((bounds[0] + bounds[2]) / 2.0 * 1e7)),
            "center_lat_e7": int(round((bounds[1] + bounds[3]) / 2.0 * 1e7)),
        }
        metadata = {
            "name": name,
            "format": "png",
            "type": "overlay",
            "attribution": attribution,
            "bounds": f"{bounds[0]:.4f},{bounds[1]:.4f},{bounds[2]:.4f},{bounds[3]:.4f}",
            "minzoom": str(min_zoom),
            "maxzoom": str(max_zoom),
        }
        writer.finalize(header, metadata)

    file_size = out_path.stat().st_size
    print(
        f"DONE {out_path.name}: {count} tiles, {file_size / (1024*1024):.2f} MB in {time.time() - t0:.1f}s",
        flush=True,
    )


def build_geotiff_avs30(
    src_path: Path,
    out_path: Path,
    name: str,
    attribution: str,
    min_zoom: int,
    max_zoom: int,
) -> None:
    print(f"Opening GeoTIFF: {src_path}", flush=True)
    with rasterio.open(src_path) as src:
        b = src.bounds
        bounds = (
            max(-180.0, float(b.left)),
            max(-85.0, float(b.bottom)),
            min(180.0, float(b.right)),
            min(85.0, float(b.top)),
        )
        nodata = src.nodata
        inv_t = ~src.transform

        def render_tile(z: int, x: int, y: int) -> np.ndarray | None:
            west, south, east, north = tile_lonlat_bounds(z, x, y)
            i_west = max(west, bounds[0])
            i_south = max(south, bounds[1])
            i_east = min(east, bounds[2])
            i_north = min(north, bounds[3])
            if i_west >= i_east or i_south >= i_north:
                return None

            c0, r0 = inv_t * (i_west, i_north)
            c1, r1 = inv_t * (i_east, i_south)
            col_start = max(0, int(math.floor(min(c0, c1))) - 1)
            col_end = min(src.width, int(math.ceil(max(c0, c1))) + 1)
            row_start = max(0, int(math.floor(min(r0, r1))) - 1)
            row_end = min(src.height, int(math.ceil(max(r0, r1))) + 1)
            if col_start >= col_end or row_start >= row_end:
                return None

            win = rasterio.windows.Window(col_start, row_start, col_end - col_start, row_end - row_start)
            out_w = min(col_end - col_start, TILE_SIZE * 2)
            out_h = min(row_end - row_start, TILE_SIZE * 2)
            sub = src.read(
                1,
                window=win,
                out_shape=(out_h, out_w),
                resampling=Resampling.nearest,
            ).astype(np.float64)

            lons, lats = tile_pixel_lonlat(z, x, y)
            w_left, w_bottom, w_right, w_top = rasterio.windows.bounds(win, src.transform)
            sx = (lons - w_left) / (w_right - w_left) * out_w - 0.5
            sy = (w_top - lats) / (w_top - w_bottom) * out_h - 0.5
            ci = np.round(sx).astype(np.int32)
            ri = np.round(sy).astype(np.int32)
            c_ok = (ci >= 0) & (ci < out_w)
            r_ok = (ri >= 0) & (ri < out_h)
            if not np.any(c_ok) or not np.any(r_ok):
                return None

            data = sub[np.ix_(np.clip(ri, 0, out_h - 1), np.clip(ci, 0, out_w - 1))]
            valid = np.outer(r_ok, c_ok) & np.isfinite(data) & (data > 0) & (data < 1e10)
            if nodata is not None and np.isfinite(nodata):
                valid &= data != float(nodata)
            if not np.any(valid):
                return None
            return avs30_to_rgba(data.astype(np.float32), valid)

        _write_pmtiles(out_path, name, attribution, bounds, min_zoom, max_zoom, render_tile)


def build_grid_avs30(
    grid: np.ndarray,
    min_lon: float,
    min_lat: float,
    dlon: float,
    dlat: float,
    out_path: Path,
    name: str,
    attribution: str,
    min_zoom: int,
    max_zoom: int,
) -> None:
    """Render a regular lat/lon grid (row 0 = northmost, col 0 = westmost) to PMTiles."""
    ny, nx = grid.shape
    max_lon = min_lon + (nx - 1) * dlon
    max_lat = min_lat + (ny - 1) * dlat
    # Outer cell-edge bounds (half-cell padding)
    bounds = (
        min_lon - dlon / 2.0,
        min_lat - dlat / 2.0,
        max_lon + dlon / 2.0,
        max_lat + dlat / 2.0,
    )

    def render_tile(z: int, x: int, y: int) -> np.ndarray | None:
        lons, lats = tile_pixel_lonlat(z, x, y)
        col = np.round((lons - min_lon) / dlon).astype(np.int32)
        row = np.round((max_lat - lats) / dlat).astype(np.int32)
        c_ok = (col >= 0) & (col < nx)
        r_ok = (row >= 0) & (row < ny)
        if not np.any(c_ok) or not np.any(r_ok):
            return None
        sampled = grid[np.ix_(np.clip(row, 0, ny - 1), np.clip(col, 0, nx - 1))]
        valid = np.outer(r_ok, c_ok) & np.isfinite(sampled) & (sampled > 0)
        if not np.any(valid):
            return None
        return avs30_to_rgba(sampled, valid)

    _write_pmtiles(out_path, name, attribution, bounds, min_zoom, max_zoom, render_tile)


def build_dingri(out_dir: Path, max_zoom: int = 10) -> None:
    zp = RAW_DIR / "VS30_SCK_3Arcsec_DingRiEQ_E868E882_N276E294.zip"
    print(f"Loading Dingri CSV from zip: {zp}", flush=True)
    with zipfile.ZipFile(zp) as z:
        csv_name = z.namelist()[0]
        with z.open(csv_name) as f:
            df = pd.read_csv(f, encoding="utf-8-sig", usecols=["LONGITUDE", "LATITUDE", "VS30"])

    lon = df["LONGITUDE"].to_numpy(dtype=np.float64)
    lat = df["LATITUDE"].to_numpy(dtype=np.float64)
    val = df["VS30"].to_numpy(dtype=np.float32)

    dlon = 1.0 / 1200.0  # 3 arcsec
    dlat = 1.0 / 1200.0
    min_lon = float(lon.min())
    min_lat = float(lat.min())
    max_lat = float(lat.max())
    nx = int(round((float(lon.max()) - min_lon) / dlon)) + 1
    ny = int(round((max_lat - min_lat) / dlat)) + 1
    print(f"  Dingri grid shape: ({ny}, {nx}), pts={len(val)}", flush=True)

    grid = np.full((ny, nx), np.nan, dtype=np.float32)
    ix = np.clip(np.round((lon - min_lon) / dlon).astype(np.int32), 0, nx - 1)
    iy = np.clip(np.round((max_lat - lat) / dlat).astype(np.int32), 0, ny - 1)
    grid[iy, ix] = val

    build_grid_avs30(
        grid=grid,
        min_lon=min_lon,
        min_lat=min_lat,
        dlon=dlon,
        dlat=dlat,
        out_path=out_dir / "dingri_avs30.pmtiles",
        name="dingri_avs30",
        attribution="Zhou et al. (2024/2025) SCK 3-arcsec VS30 (Dingri EQ)",
        min_zoom=0,
        max_zoom=max_zoom,
    )


def build_pakistan(out_dir: Path, max_zoom: int = 7) -> None:
    xp = RAW_DIR / "VS30_Pakistan_Kashmir.xlsx"
    print(f"Loading Pakistan/Kashmir XLSX: {xp}", flush=True)
    with zipfile.ZipFile(xp) as z:
        root = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    lons, lats, vals = [], [], []
    for r in root.findall(".//s:sheetData/s:row", ns)[2:]:
        cells = {c.attrib["r"][0]: c.find("s:v", ns) for c in r.findall("s:c", ns)}
        if cells.get("C") is not None and cells.get("D") is not None and cells.get("E") is not None:
            lons.append(float(cells["C"].text))
            lats.append(float(cells["D"].text))
            vals.append(float(cells["E"].text))

    lon = np.array(lons, dtype=np.float64)
    lat = np.array(lats, dtype=np.float64)
    val = np.array(vals, dtype=np.float32)

    dlon = 1.0 / 12.0  # 5 arcmin (0.083333 deg)
    dlat = 1.0 / 12.0
    min_lon = float(lon.min())
    min_lat = float(lat.min())
    max_lat = float(lat.max())
    nx = int(round((float(lon.max()) - min_lon) / dlon)) + 1
    ny = int(round((max_lat - min_lat) / dlat)) + 1
    print(f"  Pakistan grid shape: ({ny}, {nx}), pts={len(val)}", flush=True)

    grid = np.full((ny, nx), np.nan, dtype=np.float32)
    ix = np.clip(np.round((lon - min_lon) / dlon).astype(np.int32), 0, nx - 1)
    iy = np.clip(np.round((max_lat - lat) / dlat).astype(np.int32), 0, ny - 1)
    grid[iy, ix] = val

    build_grid_avs30(
        grid=grid,
        min_lon=min_lon,
        min_lat=min_lat,
        dlon=dlon,
        dlat=dlat,
        out_path=out_dir / "pakistan_avs30.pmtiles",
        name="pakistan_avs30",
        attribution="VS30 Map for Pakistan and Kashmir (Zhou et al., 2022 method)",
        min_zoom=0,
        max_zoom=max_zoom,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Build regional VS30 v3 PMTiles.")
    parser.add_argument(
        "--layers",
        nargs="+",
        default=["china_geosck2026", "armenia", "dingri", "pakistan"],
        choices=["china_geosck2026", "armenia", "dingri", "pakistan"],
    )
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)

    for layer in args.layers:
        if layer == "china_geosck2026":
            tif = RAW_DIR / "extracted" / "china_2026" / "VS30_ChineseMainland_GeoSCK_30arcsec_Version2026.tif"
            build_geotiff_avs30(
                tif,
                args.out_dir / "china_geosck2026_avs30.pmtiles",
                "china_geosck2026_avs30",
                "Zhou et al. (2026) GeoSCK 30-arcsec VS30 (Mainland China)",
                min_zoom=0,
                max_zoom=8,
            )
        elif layer == "armenia":
            tif = RAW_DIR / "extracted" / "arm" / "VS30Map_ARM_3arcsec" / "VS30Map_ARM_3arcsec.tif"
            build_geotiff_avs30(
                tif,
                args.out_dir / "armenia_avs30.pmtiles",
                "armenia_avs30",
                "VS30Map ARM 3-arcsec (Armenia)",
                min_zoom=0,
                max_zoom=10,
            )
        elif layer == "dingri":
            build_dingri(args.out_dir, max_zoom=10)
        elif layer == "pakistan":
            build_pakistan(args.out_dir, max_zoom=7)


if __name__ == "__main__":
    main()
