"""Build PMTiles v3 raster archives from source datasets using unified palettes.

Currently supports:
  - pac         : ERI PLATEmodel PAC (pac_2017_3a.xyz)
  - phs         : ERI PLATEmodel PHS (phs_2015_4a_r_2017.xyz)
  - gsi_avs     : GSI Estimated Vs30 (gsi_vs30/vs30_jgd2000 AIG grid)
  - usgs_mosaic : USGS Global Vs30 Mosaic (global_vs30.grd)

Output files are written to tools/raster_builder/out/<layer>.pmtiles.
"""

from __future__ import annotations

import argparse
import io
import math
import time
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import write as pmtiles_write
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

from palette import avs30_to_rgba, jma_depth_to_rgba

REPO_ROOT = Path(__file__).resolve().parents[2]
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

    x_min = lon_to_x(west_c)
    x_max = lon_to_x(east_c)
    y_min = lat_to_y(north_c)
    y_max = lat_to_y(south_c)
    return x_min, x_max, y_min, y_max


def encode_png(rgba: np.ndarray) -> bytes:
    buf = io.BytesIO()
    img = Image.fromarray(rgba, mode="RGBA")
    img.save(buf, format="PNG", optimize=True, compress_level=9)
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
            print(f"  [{name}] z={z}: {z_written} tiles (cum {count}, {total_bytes/1e6:.2f} MB)")

        header = {
            "tile_type": TileType.PNG,
            "tile_compression": Compression.NONE,
            "min_zoom": min_zoom,
            "max_zoom": max_zoom,
            "min_lon_e7": int(round(bounds[0] * 1e7)),
            "min_lat_e7": int(round(bounds[1] * 1e7)),
            "max_lon_e7": int(round(bounds[2] * 1e7)),
            "max_lat_e7": int(round(bounds[3] * 1e7)),
            "center_zoom": min(max_zoom, max(min_zoom, 5)),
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
    print(f"DONE {out_path.name}: {count} tiles, {file_size / (1024*1024):.2f} MB in {time.time() - t0:.1f}s")


def build_eri_plate(xyz_path: Path, out_path: Path, name: str, min_zoom: int = 0, max_zoom: int = 7) -> None:
    print(f"Loading ERI XYZ: {xyz_path}")
    arr = np.loadtxt(xyz_path)
    lon, lat, z_val = arr[:, 0], arr[:, 1], arr[:, 2]
    depth = -z_val  # ERI negative below sea level -> positive depth km
    dlon = 0.025
    dlat = 0.025
    min_lon, max_lon = float(lon.min()), float(lon.max())
    min_lat, max_lat = float(lat.min()), float(lat.max())
    nx = int(round((max_lon - min_lon) / dlon)) + 1
    ny = int(round((max_lat - min_lat) / dlat)) + 1
    grid = np.full((ny, nx), np.nan, dtype=np.float32)
    ix = np.round((lon - min_lon) / dlon).astype(int)
    iy = np.round((max_lat - lat) / dlat).astype(int)
    grid[iy, ix] = depth

    def render_tile(z: int, x: int, y: int) -> np.ndarray | None:
        lons, lats = tile_pixel_lonlat(z, x, y)
        col = np.round((lons - min_lon) / dlon).astype(np.int32)
        row = np.round((max_lat - lats) / dlat).astype(np.int32)
        col_valid = (col >= 0) & (col < nx)
        row_valid = (row >= 0) & (row < ny)
        if not np.any(col_valid) or not np.any(row_valid):
            return None
        c_safe = np.clip(col, 0, nx - 1)
        r_safe = np.clip(row, 0, ny - 1)
        sampled = grid[np.ix_(r_safe, c_safe)]
        in_box = np.outer(row_valid, col_valid)
        valid = in_box & np.isfinite(sampled)
        if not np.any(valid):
            return None
        return jma_depth_to_rgba(sampled, valid)

    _write_pmtiles(
        out_path=out_path,
        name=name,
        attribution="Iwasaki et al. (2015), ERI Univ. of Tokyo",
        bounds=(min_lon, min_lat, max_lon, max_lat),
        min_zoom=min_zoom,
        max_zoom=max_zoom,
        render_tile_fn=render_tile,
    )


def build_raster_avs30(
    src_path: Path,
    out_path: Path,
    name: str,
    attribution: str,
    min_zoom: int,
    max_zoom: int,
    is_gsi: bool = False,
    is_usgs_mosaic: bool = False,
) -> None:
    print(f"Opening raster: {src_path}")
    with rasterio.open(src_path) as src:
        b = src.bounds
        bounds = (
            max(-180.0, float(b.left)),
            max(-85.0, float(b.bottom)),
            min(180.0, float(b.right)),
            min(85.0, float(b.top)),
        )
        nodata = src.nodata

        def render_tile(z: int, x: int, y: int) -> np.ndarray | None:
            west, south, east, north = tile_lonlat_bounds(z, x, y)
            i_west = max(west, bounds[0])
            i_south = max(south, bounds[1])
            i_east = min(east, bounds[2])
            i_north = min(north, bounds[3])
            if i_west >= i_east or i_south >= i_north:
                return None

            lons, lats = tile_pixel_lonlat(z, x, y)
            # Pixel indices in source raster
            inv_t = ~src.transform
            # Compute source row/col bounds for this tile's intersection bbox
            c0, r0 = inv_t * (i_west, i_north)
            c1, r1 = inv_t * (i_east, i_south)
            col_start = max(0, int(math.floor(min(c0, c1))) - 1)
            col_end = min(src.width, int(math.ceil(max(c0, c1))) + 1)
            row_start = max(0, int(math.floor(min(r0, r1))) - 1)
            row_end = min(src.height, int(math.ceil(max(r0, r1))) + 1)
            if col_start >= col_end or row_start >= row_end:
                return None

            win = rasterio.windows.Window(col_start, row_start, col_end - col_start, row_end - row_start)
            # Decimate only if the source window is much larger than TILE_SIZE
            win_w = col_end - col_start
            win_h = row_end - row_start
            out_w = min(win_w, TILE_SIZE * 2)
            out_h = min(win_h, TILE_SIZE * 2)
            sub = src.read(
                1,
                window=win,
                out_shape=(out_h, out_w),
                resampling=Resampling.nearest,
            ).astype(np.float32)

            # Map Web Mercator pixel lon/lat into decimated sub-array coordinates
            win_bounds = rasterio.windows.bounds(win, src.transform)
            w_left, w_bottom, w_right, w_top = win_bounds
            sx = (lons - w_left) / (w_right - w_left) * out_w - 0.5
            sy = (w_top - lats) / (w_top - w_bottom) * out_h - 0.5
            ci = np.round(sx).astype(np.int32)
            ri = np.round(sy).astype(np.int32)
            c_ok = (ci >= 0) & (ci < out_w)
            r_ok = (ri >= 0) & (ri < out_h)
            if not np.any(c_ok) or not np.any(r_ok):
                return None

            ci_safe = np.clip(ci, 0, out_w - 1)
            ri_safe = np.clip(ri, 0, out_h - 1)
            data = sub[np.ix_(ri_safe, ci_safe)]
            in_box = np.outer(r_ok, c_ok)

            valid = in_box & np.isfinite(data) & (data > 0)
            if nodata is not None and np.isfinite(nodata):
                valid &= data != float(nodata)
            if is_gsi:
                valid &= data < 30000.0
            if is_usgs_mosaic:
                # USGS fills oceans with exact 600.0 m/s
                valid &= ~np.isclose(data, 600.0, atol=1e-4)

            if not np.any(valid):
                return None
            return avs30_to_rgba(data, valid)

        _write_pmtiles(
            out_path=out_path,
            name=name,
            attribution=attribution,
            bounds=bounds,
            min_zoom=min_zoom,
            max_zoom=max_zoom,
            render_tile_fn=render_tile,
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Build SeisMaps custom raster PMTiles.")
    parser.add_argument("--raw-dir", type=Path, required=True, help="Directory containing downloaded source datasets.")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT, help="Output directory for PMTiles.")
    parser.add_argument(
        "--layers",
        nargs="+",
        default=["pac", "phs", "gsi_avs", "usgs_mosaic"],
        choices=["pac", "phs", "gsi_avs", "usgs_mosaic"],
    )
    parser.add_argument("--gsi-max-zoom", type=int, default=10)
    parser.add_argument("--usgs-max-zoom", type=int, default=7)
    parser.add_argument("--plate-max-zoom", type=int, default=7)
    args = parser.parse_args()

    raw = args.raw_dir
    out = args.out_dir
    out.mkdir(parents=True, exist_ok=True)

    for layer in args.layers:
        if layer == "pac":
            build_eri_plate(raw / "pac_2017_3a.xyz", out / "pac_depth.pmtiles", "pac_depth", 0, args.plate_max_zoom)
        elif layer == "phs":
            build_eri_plate(raw / "phs_2015_4a_r_2017.xyz", out / "phs_depth.pmtiles", "phs_depth", 0, args.plate_max_zoom)
        elif layer == "gsi_avs":
            build_raster_avs30(
                raw / "gsi_vs30" / "vs30_jgd2000",
                out / "gsi_avs30.pmtiles",
                "gsi_avs30",
                "GSI Japan (Estimated Vs30)",
                min_zoom=0,
                max_zoom=args.gsi_max_zoom,
                is_gsi=True,
            )
        elif layer == "usgs_mosaic":
            build_raster_avs30(
                raw / "global_vs30.grd",
                out / "usgs_avs30_mosaic.pmtiles",
                "usgs_avs30_mosaic",
                "USGS Global Vs30 Mosaic",
                min_zoom=0,
                max_zoom=args.usgs_max_zoom,
                is_usgs_mosaic=True,
            )


if __name__ == "__main__":
    main()
