"""Harvest existing XYZ PNG tiles from legacy Pages deployments and pack them
into optimized PMTiles v3 archives for GitHub Releases consolidation.

Preserves original tile colors so existing legend SVGs remain 100% accurate.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import io
import math
import time
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import write as pmtiles_write

DEFAULT_OUT = Path(__file__).resolve().parent / "out"
MAX_LAT = 85.0511287798066

LAYER_SPECS = {
    "jshis_arv": {
        "out": "jshis_arv400.pmtiles",
        "name": "jshis_arv400",
        "url": "https://jshis-arv400-tile.pages.dev/{z}/{x}/{y}.png",
        "bounds": (122.0, 20.0, 154.0, 46.0),
        "min_zoom": 0,
        "max_zoom": 10,
        "attribution": "NIED J-SHIS",
    },
    "jshis_avs": {
        "out": "jshis_avs30.pmtiles",
        "name": "jshis_avs30",
        "url": "https://jshis-avs30-tile.pages.dev/{z}/{x}/{y}.png",
        "bounds": (122.0, 20.0, 154.0, 46.0),
        "min_zoom": 0,
        "max_zoom": 10,
        "attribution": "NIED J-SHIS",
    },
    "zobun": {
        "out": "shindo_zobun.pmtiles",
        "name": "shindo_zobun",
        "url": "https://shindo-zobun-tile.pages.dev/{z}/{x}/{y}.png",
        "bounds": (122.0, 20.0, 154.0, 46.0),
        "min_zoom": 0,
        "max_zoom": 10,
        "attribution": "Cabinet Office Japan",
    },
    "usgs_slope": {
        "out": "usgs_avs30_slope.pmtiles",
        "name": "usgs_avs30_slope",
        "url": "https://usgs-avs30-tile.pages.dev/slope/{z}/{x}/{y}.png",
        "bounds": (-180.0, -56.0, 180.0, 84.0),
        "min_zoom": 0,
        "max_zoom": 6,
        "attribution": "USGS Global Vs30 (Slope)",
    },
}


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


def fetch_and_optimize(url: str, reencode: bool = True) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": "SeisMaps-Packer/1.0"})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                raw = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code in (404, 403, 204):
                return None
            if attempt == 1:
                return None
            time.sleep(0.5)
        except Exception:
            if attempt == 1:
                return None
            time.sleep(0.5)
    else:
        return None

    if not raw:
        return None
    try:
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
    except Exception:
        return None
    # Skip fully transparent tiles
    alpha_ext = im.getchannel("A").getextrema()
    if alpha_ext[1] == 0:
        return None

    if not reencode:
        return raw

    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True, compress_level=9)
    opt = buf.getvalue()
    return opt if len(opt) < len(raw) else raw


def pack_layer(key: str, out_dir: Path, workers: int) -> None:
    spec = LAYER_SPECS[key]
    out_path = out_dir / spec["out"]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bounds = spec["bounds"]
    min_z = spec["min_zoom"]
    max_z = spec["max_zoom"]
    t0 = time.time()
    count = 0
    total_bytes = 0

    print(f"=== Packing {key} -> {out_path.name} (z={min_z}..{max_z}) ===")
    with pmtiles_write(str(out_path)) as writer:
        for z in range(min_z, max_z + 1):
            x0, x1, y0, y1 = lonlat_to_tile_range(bounds[0], bounds[1], bounds[2], bounds[3], z)
            tasks = []
            for x in range(x0, x1 + 1):
                for y in range(y0, y1 + 1):
                    tasks.append((zxy_to_tileid(z, x, y), x, y, spec["url"].format(z=z, x=x, y=y)))
            tasks.sort(key=lambda item: item[0])

            results: dict[int, bytes] = {}
            with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
                fut_map = {ex.submit(fetch_and_optimize, url): tid for tid, _x, _y, url in tasks}
                for fut in concurrent.futures.as_completed(fut_map):
                    tid = fut_map[fut]
                    data = fut.result()
                    if data is not None:
                        results[tid] = data

            z_written = 0
            for tid, _x, _y, _url in tasks:
                if tid in results:
                    d = results[tid]
                    writer.write_tile(tid, d)
                    count += 1
                    z_written += 1
                    total_bytes += len(d)
            print(f"  [{key}] z={z}: {z_written}/{len(tasks)} tiles (cum {count}, {total_bytes/1e6:.2f} MB)")

        header = {
            "tile_type": TileType.PNG,
            "tile_compression": Compression.NONE,
            "min_zoom": min_z,
            "max_zoom": max_z,
            "min_lon_e7": int(round(bounds[0] * 1e7)),
            "min_lat_e7": int(round(bounds[1] * 1e7)),
            "max_lon_e7": int(round(bounds[2] * 1e7)),
            "max_lat_e7": int(round(bounds[3] * 1e7)),
            "center_zoom": min(max_z, max(min_z, 5)),
            "center_lon_e7": int(round((bounds[0] + bounds[2]) / 2.0 * 1e7)),
            "center_lat_e7": int(round((bounds[1] + bounds[3]) / 2.0 * 1e7)),
        }
        metadata = {
            "name": spec["name"],
            "format": "png",
            "type": "overlay",
            "attribution": spec["attribution"],
            "bounds": f"{bounds[0]:.4f},{bounds[1]:.4f},{bounds[2]:.4f},{bounds[3]:.4f}",
            "minzoom": str(min_z),
            "maxzoom": str(max_z),
        }
        writer.finalize(header, metadata)

    file_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"DONE {out_path.name}: {count} tiles, {file_mb:.2f} MB in {time.time() - t0:.1f}s")


def main() -> None:
    parser = argparse.ArgumentParser(description="Pack existing XYZ PNG tiles into PMTiles v3.")
    parser.add_argument("--layers", nargs="+", default=list(LAYER_SPECS.keys()), choices=list(LAYER_SPECS.keys()))
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--workers", type=int, default=16)
    args = parser.parse_args()

    for key in args.layers:
        pack_layer(key, args.out_dir, args.workers)


if __name__ == "__main__":
    main()
