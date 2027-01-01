"""Recolor legacy AVS30 PMTiles (v2 palette) to the unified v3 palette.

Maps pixels encoded with the legacy legend_avs30_v2.svg linear ramp (50-3000 m/s)
back to estimated AVS30 (m/s), then applies palette.avs30_to_rgba() (100-1500 m/s
log scale, vivid blue -> cyan -> green -> yellow -> orange -> deep red).

Usage:
  python tools/raster_builder/recolor_avs30_pmtiles.py --layers jshis_avs usgs_slope
"""

from __future__ import annotations

import argparse
import io
import os
import time
from pathlib import Path

import numpy as np
from PIL import Image
from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import Compression, TileType
from pmtiles.writer import write as pmtiles_write

from palette import avs30_to_rgba

DEFAULT_OUT = Path(__file__).resolve().parent / "out"

# Legacy stops from sources/legends/legend_avs30_v2.svg (linear 50..3000 m/s)
V2_MIN = 50.0
V2_MAX = 3000.0
V2_STOPS: list[tuple[float, tuple[int, int, int]]] = [
    (0.00, (176, 0, 0)),
    (0.04, (246, 64, 0)),
    (0.06, (255, 198, 0)),
    (0.09, (255, 255, 0)),
    (0.14, (132, 255, 23)),
    (0.22, (10, 225, 116)),
    (0.32, (0, 65, 230)),
    (1.00, (0, 3, 214)),
]

LAYER_FILES = {
    "jshis_avs": "jshis_avs30.pmtiles",
    "usgs_slope": "usgs_avs30_slope.pmtiles",
}


def _build_v2_lut(n: int = 8192) -> tuple[np.ndarray, np.ndarray]:
    pos = np.array([s[0] for s in V2_STOPS], dtype=np.float32)
    rgb = np.array([s[1] for s in V2_STOPS], dtype=np.float32)
    ts = np.linspace(0.0, 1.0, n, dtype=np.float32)
    lut = np.stack([np.interp(ts, pos, rgb[:, c]) for c in range(3)], axis=-1)
    return ts, lut


class V2ToV3Recolor:
    """Fast RGB -> RGB recolorer with per-24bit-color caching."""

    def __init__(self) -> None:
        self._ts, self._v2_lut = _build_v2_lut(8192)
        # Precomputed cache: packed 24-bit RGB -> packed 24-bit RGB
        self._cache: dict[int, int] = {}

    def _compute_batch(self, uniq_keys: np.ndarray) -> np.ndarray:
        r = ((uniq_keys >> 16) & 0xFF).astype(np.float32)
        g = ((uniq_keys >> 8) & 0xFF).astype(np.float32)
        b = (uniq_keys & 0xFF).astype(np.float32)
        colors = np.stack([r, g, b], axis=-1)  # (M, 3)

        # Compute nearest stop index in chunks to keep memory modest
        m = len(colors)
        best_idx = np.empty(m, dtype=np.int32)
        chunk = 512
        for start in range(0, m, chunk):
            end = min(start + chunk, m)
            c = colors[start:end]  # (C, 3)
            # squared Euclidean distance to (N, 3)
            diff = c[:, None, :] - self._v2_lut[None, :, :]
            d2 = (diff * diff).sum(axis=-1)
            best_idx[start:end] = d2.argmin(axis=1)

        v_est = V2_MIN + (V2_MAX - V2_MIN) * self._ts[best_idx]
        rgba = avs30_to_rgba(v_est, np.ones(m, dtype=bool))
        new_keys = (
            (rgba[:, 0].astype(np.int32) << 16)
            | (rgba[:, 1].astype(np.int32) << 8)
            | rgba[:, 2].astype(np.int32)
        )
        for k, nk in zip(uniq_keys.tolist(), new_keys.tolist()):
            self._cache[k] = nk
        return new_keys

    def recolor_rgba(self, rgba: np.ndarray) -> np.ndarray:
        alpha = rgba[..., 3]
        vis = alpha > 0
        if not np.any(vis):
            return rgba

        out = rgba.copy()
        rgb = rgba[vis, :3].astype(np.int32)
        keys = (rgb[:, 0] << 16) | (rgb[:, 1] << 8) | rgb[:, 2]
        uniq_keys, inv = np.unique(keys, return_inverse=True)

        missing = [int(k) for k in uniq_keys if int(k) not in self._cache]
        if missing:
            self._compute_batch(np.array(missing, dtype=np.int32))

        mapped = np.array([self._cache[int(k)] for k in uniq_keys], dtype=np.int32)
        new_keys = mapped[inv]
        out[vis, 0] = (new_keys >> 16) & 0xFF
        out[vis, 1] = (new_keys >> 8) & 0xFF
        out[vis, 2] = new_keys & 0xFF
        return out


def recolor_pmtiles(src_path: Path, dst_path: Path, recolorer: V2ToV3Recolor) -> None:
    if not src_path.exists():
        raise FileNotFoundError(f"Source PMTiles not found: {src_path}")

    t0 = time.time()
    count = 0
    total_bytes = 0
    tmp_path = dst_path.with_suffix(".pmtiles.tmp")

    print(f"=== Recoloring {src_path.name} -> {dst_path.name} ===", flush=True)
    with open(src_path, "rb") as f:
        src_source = MmapSource(f)
        reader = Reader(src_source)
        header = reader.header()
        metadata = dict(reader.metadata() or {})
        metadata["palette"] = "avs30_v3"

        with pmtiles_write(str(tmp_path)) as writer:
            for (z, x, y), data in all_tiles(src_source):
                from pmtiles.tile import zxy_to_tileid

                tid = zxy_to_tileid(z, x, y)
                im = Image.open(io.BytesIO(data)).convert("RGBA")
                arr = np.array(im, dtype=np.uint8)
                new_arr = recolorer.recolor_rgba(arr)
                buf = io.BytesIO()
                Image.fromarray(new_arr, mode="RGBA").save(
                    buf, format="PNG", optimize=False, compress_level=6
                )
                out_bytes = buf.getvalue()
                writer.write_tile(tid, out_bytes)
                count += 1
                total_bytes += len(out_bytes)
                if count % 200 == 0:
                    print(
                        f"  [{src_path.name}] {count} tiles processed "
                        f"({total_bytes / (1024 * 1024):.1f} MB, {time.time() - t0:.1f}s)",
                        flush=True,
                    )

            out_header = {
                "tile_type": TileType.PNG,
                "tile_compression": Compression.NONE,
                "min_zoom": header["min_zoom"],
                "max_zoom": header["max_zoom"],
                "min_lon_e7": header["min_lon_e7"],
                "min_lat_e7": header["min_lat_e7"],
                "max_lon_e7": header["max_lon_e7"],
                "max_lat_e7": header["max_lat_e7"],
                "center_zoom": header["center_zoom"],
                "center_lon_e7": header["center_lon_e7"],
                "center_lat_e7": header["center_lat_e7"],
            }
            writer.finalize(out_header, metadata)

    os.replace(tmp_path, dst_path)
    file_mb = dst_path.stat().st_size / (1024 * 1024)
    print(
        f"DONE {dst_path.name}: {count} tiles, {file_mb:.2f} MB in {time.time() - t0:.1f}s "
        f"(cache: {len(recolorer._cache)} RGB entries)"
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Recolor legacy AVS30 PMTiles (v2) to unified v3 palette."
    )
    parser.add_argument(
        "--layers",
        nargs="+",
        default=list(LAYER_FILES.keys()),
        choices=list(LAYER_FILES.keys()),
    )
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT)
    parser.add_argument(
        "--in-place",
        action="store_true",
        help="Replace source PMTiles in place instead of writing *_v3.pmtiles.",
    )
    args = parser.parse_args()

    recolorer = V2ToV3Recolor()
    for key in args.layers:
        src = args.out_dir / LAYER_FILES[key]
        if args.in_place:
            dst = src
        else:
            dst = args.out_dir / LAYER_FILES[key].replace(".pmtiles", "_v3.pmtiles")
        recolor_pmtiles(src, dst, recolorer)


if __name__ == "__main__":
    main()
