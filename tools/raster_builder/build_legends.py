"""Generate compact, high-legibility legend SVGs for SeisMaps custom raster layers.

Uses Noto Sans JP (Medium, weight 500) and keeps labels minimal so they remain
readable even when displayed small in the map UI.
"""

from __future__ import annotations

import math
from pathlib import Path

from palette import (
    ARV_MAX,
    ARV_MIN,
    AVS30_MAX,
    AVS30_MIN,
    SHAKE_STOPS,
    ZOBUN_MAX,
    ZOBUN_MIN,
    jma_depth_rgb_at,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
LEGENDS_DIR = REPO_ROOT / "sources" / "legends"

FONT_STYLE = "font-family:'Noto Sans JP','NotoSansJP-Medium',sans-serif;font-weight:500;"


def _rgb(c: tuple[int, int, int]) -> str:
    return f"rgb({c[0]},{c[1]},{c[2]})"


def _render_legend_svg(
    out_path: Path,
    title: str,
    stops: list[tuple[float, tuple[int, int, int]]],
    ticks: list[tuple[float, str]],
) -> None:
    width = 480
    height = 116
    bar_x = 24
    bar_w = width - bar_x * 2
    bar_y = 44
    bar_h = 30

    stop_xml = "\n".join(
        f'      <stop offset="{pos * 100:.2f}%" stop-color="{_rgb(col)}"/>'
        for pos, col in stops
    )

    tick_lines = []
    tick_texts = []
    for pos, label in ticks:
        x = bar_x + bar_w * pos
        tick_lines.append(
            f'  <line x1="{x:.1f}" y1="{bar_y + bar_h}" x2="{x:.1f}" y2="{bar_y + bar_h + 7}" '
            f'stroke="#111" stroke-width="2"/>'
        )
        anchor = "middle"
        if pos <= 0.01:
            anchor = "start"
        elif pos >= 0.99:
            anchor = "end"
        tick_texts.append(
            f'  <text x="{x:.1f}" y="{bar_y + bar_h + 30}" text-anchor="{anchor}" '
            f'fill="#111" font-size="22" style="{FONT_STYLE}">{label}</text>'
        )

    svg = f"""<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">
  <defs>
    <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="0%">
{stop_xml}
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="{width}" height="{height}" rx="8" fill="rgba(255,255,255,0.92)"/>
  <text x="{width / 2:.1f}" y="30" text-anchor="middle" fill="#111" font-size="24" style="{FONT_STYLE}">{title}</text>
  <rect x="{bar_x}" y="{bar_y}" width="{bar_w}" height="{bar_h}" rx="3" fill="url(#grad)" stroke="#111" stroke-width="2"/>
{chr(10).join(tick_lines)}
{chr(10).join(tick_texts)}
</svg>
"""
    out_path.write_text(svg, encoding="utf-8")
    print(f"Wrote {out_path}")


def _avs30_pos(v: float) -> float:
    log_norm = (math.log10(v) - math.log10(AVS30_MIN)) / (math.log10(AVS30_MAX) - math.log10(AVS30_MIN))
    return 1.0 - log_norm


def main() -> None:
    LEGENDS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. AVS30 (log scale, m/s)
    _render_legend_svg(
        LEGENDS_DIR / "legend_avs30_v3.svg",
        "AVS30 (m/s)",
        SHAKE_STOPS,
        [
            (_avs30_pos(1500), "1500"),
            (_avs30_pos(760), "760"),
            (_avs30_pos(350), "350"),
            (_avs30_pos(180), "180"),
            (_avs30_pos(100), "100"),
        ],
    )

    # 2. ARV (linear, Vs=400m/s~)
    _render_legend_svg(
        LEGENDS_DIR / "legend_arvb400_v3.svg",
        "表層地盤増幅率",
        SHAKE_STOPS,
        [
            (0.0, "0.5"),
            ((1.5 - ARV_MIN) / (ARV_MAX - ARV_MIN), "1.5"),
            ((2.5 - ARV_MIN) / (ARV_MAX - ARV_MIN), "2.5"),
            (1.0, "3.2"),
        ],
    )

    # 3. Shindo Zobun (linear)
    _render_legend_svg(
        LEGENDS_DIR / "legend_zobun_v3.svg",
        "震度増分",
        SHAKE_STOPS,
        [
            (0.0, "0.0"),
            ((0.5 - ZOBUN_MIN) / (ZOBUN_MAX - ZOBUN_MIN), "0.5"),
            (1.0, "1.0"),
        ],
    )

    # 4. Plate boundary depth (JMA hypocenter palette, piecewise bar)
    depth_knots = [
        (0.00, 0),
        (0.14, 10),
        (0.24, 20),
        (0.34, 30),
        (0.46, 50),
        (0.62, 100),
        (0.78, 200),
        (1.00, 700),
    ]
    depth_stops = [(pos, jma_depth_rgb_at(d)) for pos, d in depth_knots]
    _render_legend_svg(
        LEGENDS_DIR / "legend_plate_depth_v1.svg",
        "深度 (km)",
        depth_stops,
        [
            (0.00, "0"),
            (0.24, "20"),
            (0.46, "50"),
            (0.62, "100"),
            (0.78, "200"),
            (1.00, "700"),
        ],
    )


if __name__ == "__main__":
    main()
