"""Unified color palettes for SeisMaps custom raster layers.

- Ground shaking metrics (AVS30, ARV, Shindo Zobun):
  BLUE (less shaking) -> CYAN -> GREEN -> YELLOW -> ORANGE -> RED (more shaking).
- Plate boundary depth (PAC, PHS):
  Exact JMA hypocenter depth palette matching js/custom_layers.js depthToColor()
  (with the 50-100 km lightness denominator fixed from 100 to 50).
"""

from __future__ import annotations

import numpy as np

# Vivid blue -> cyan -> green -> yellow -> orange -> deep red
SHAKE_STOPS: list[tuple[float, tuple[int, int, int]]] = [
    (0.00, (0, 0, 240)),
    (0.16, (0, 80, 255)),
    (0.32, (0, 200, 190)),
    (0.48, (60, 235, 60)),
    (0.64, (240, 255, 0)),
    (0.78, (255, 165, 0)),
    (0.90, (255, 36, 0)),
    (1.00, (215, 0, 0)),
]

# Ranges shared by tiles and legend SVGs
AVS30_MIN = 100.0
AVS30_MAX = 1500.0
ARV_MIN = 0.5
ARV_MAX = 3.2
ZOBUN_MIN = 0.0
ZOBUN_MAX = 1.0


def build_shake_lut(n: int = 256) -> np.ndarray:
    """Return (n, 3) uint8 RGB LUT for normalized t in [0, 1]."""
    pos = np.array([s[0] for s in SHAKE_STOPS], dtype=np.float32)
    rgb = np.array([s[1] for s in SHAKE_STOPS], dtype=np.float32)
    t = np.linspace(0.0, 1.0, n, dtype=np.float32)
    lut = np.stack([np.interp(t, pos, rgb[:, c]) for c in range(3)], axis=-1)
    return np.clip(np.round(lut), 0, 255).astype(np.uint8)


SHAKE_LUT = build_shake_lut(256)


def avs30_to_rgba(values: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """Log-mapped AVS30 (m/s): 1500 -> blue (0), 100 -> red (1)."""
    out = np.zeros((*values.shape, 4), dtype=np.uint8)
    if not np.any(valid_mask):
        return out
    v = np.clip(values[valid_mask].astype(np.float32), AVS30_MIN, AVS30_MAX)
    log_norm = (np.log10(v) - np.log10(AVS30_MIN)) / (np.log10(AVS30_MAX) - np.log10(AVS30_MIN))
    t = 1.0 - log_norm
    idx = np.clip(np.round(t * 255.0), 0, 255).astype(np.int32)
    out[valid_mask, :3] = SHAKE_LUT[idx]
    out[valid_mask, 3] = 255
    return out


def linear_shake_to_rgba(values: np.ndarray, valid_mask: np.ndarray, vmin: float, vmax: float) -> np.ndarray:
    """Linear mapping: vmin -> blue (0), vmax -> red (1)."""
    out = np.zeros((*values.shape, 4), dtype=np.uint8)
    if not np.any(valid_mask):
        return out
    v = np.clip(values[valid_mask].astype(np.float32), vmin, vmax)
    t = (v - vmin) / (vmax - vmin)
    idx = np.clip(np.round(t * 255.0), 0, 255).astype(np.int32)
    out[valid_mask, :3] = SHAKE_LUT[idx]
    out[valid_mask, 3] = 255
    return out


def arv_to_rgba(values: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    return linear_shake_to_rgba(values, valid_mask, ARV_MIN, ARV_MAX)


def zobun_to_rgba(values: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    return linear_shake_to_rgba(values, valid_mask, ZOBUN_MIN, ZOBUN_MAX)


def _hsl_to_rgb_u8(h_deg: np.ndarray, s: np.ndarray, l: np.ndarray) -> np.ndarray:
    c = (1.0 - np.abs(2.0 * l - 1.0)) * s
    h = (h_deg % 360.0) / 60.0
    x = c * (1.0 - np.abs((h % 2.0) - 1.0))
    r = np.zeros_like(h_deg, dtype=np.float32)
    g = np.zeros_like(h_deg, dtype=np.float32)
    b = np.zeros_like(h_deg, dtype=np.float32)

    m = (0.0 <= h) & (h < 1.0); r[m], g[m], b[m] = c[m], x[m], 0.0
    m = (1.0 <= h) & (h < 2.0); r[m], g[m], b[m] = x[m], c[m], 0.0
    m = (2.0 <= h) & (h < 3.0); r[m], g[m], b[m] = 0.0, c[m], x[m]
    m = (3.0 <= h) & (h < 4.0); r[m], g[m], b[m] = 0.0, x[m], c[m]
    m = (4.0 <= h) & (h < 5.0); r[m], g[m], b[m] = x[m], 0.0, c[m]
    m = (5.0 <= h) & (h < 6.0); r[m], g[m], b[m] = c[m], 0.0, x[m]

    offset = l - c / 2.0
    rgb = np.stack([r + offset, g + offset, b + offset], axis=-1)
    return np.clip(np.round(rgb * 255.0), 0, 255).astype(np.uint8)


def jma_depth_to_rgba(depth_km: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """Port of depthToColor(depth) from js/custom_layers.js (50-100 km fixed)."""
    out = np.zeros((*depth_km.shape, 4), dtype=np.uint8)
    if not np.any(valid_mask):
        return out
    dep = depth_km[valid_mask].astype(np.float32)

    hue = np.zeros_like(dep)
    light = np.full_like(dep, 50.0)

    m = dep <= 10.0
    light[m] = 50.0 - 25.0 * ((10.0 - dep[m]) / 10.0)
    hue[m] = 0.0

    m = (dep > 10.0) & (dep <= 20.0)
    hue[m] = 30.0 * ((dep[m] - 10.0) / 10.0)
    light[m] = 50.0

    m = (dep > 20.0) & (dep <= 30.0)
    hue[m] = 30.0 + 30.0 * ((dep[m] - 20.0) / 10.0)
    light[m] = 50.0

    m = (dep > 30.0) & (dep <= 50.0)
    hue[m] = 60.0
    light[m] = 50.0

    m = (dep > 50.0) & (dep <= 100.0)
    hue[m] = 60.0 + 60.0 * ((dep[m] - 50.0) / 50.0)
    light[m] = 50.0 + 25.0 * ((50.0 - dep[m]) / 50.0)

    m = (dep > 100.0) & (dep <= 200.0)
    hue[m] = 120.0 + 90.0 * ((dep[m] - 100.0) / 100.0)
    light[m] = 25.0 - 30.0 * ((100.0 - dep[m]) / 100.0)

    m = (dep > 200.0) & (dep <= 700.0)
    hue[m] = 210.0 + 30.0 * ((dep[m] - 200.0) / 500.0)
    light[m] = 55.0 + 30.0 * ((200.0 - dep[m]) / 500.0)

    m = dep > 700.0
    hue[m] = 240.0
    light[m] = 25.0

    rgb = _hsl_to_rgb_u8(hue, np.ones_like(dep), np.clip(light / 100.0, 0.0, 1.0))
    out[valid_mask, :3] = rgb
    out[valid_mask, 3] = 255
    return out


def jma_depth_rgb_at(depth_km: float) -> tuple[int, int, int]:
    arr = np.array([depth_km], dtype=np.float32)
    mask = np.array([True], dtype=bool)
    rgba = jma_depth_to_rgba(arr, mask)[0]
    return int(rgba[0]), int(rgba[1]), int(rgba[2])
