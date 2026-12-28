# SeisMaps 自作ラスタ生成ツール

SeisMaps の自作ラスタレイヤを **統一カラースケール** で再生成し、**MBTiles / PMTiles**（GitHub Releases + Cloudflare Worker 配信想定）と **凡例 SVG** を作るためのスクリプト一式です。

## 構成
- `palette.py` — 全レイヤ共通の配色定義
  - 地盤系（AVS30 / 表層地盤増幅率 / 震度増分）：青（揺れにくい）→ 赤（揺れやすい）
  - プレート境界深度（PAC / PHS）：`js/custom_layers.js` の気象庁配色 `depthToColor()` 準拠（50–100 km 区間の分母ミス `/ 100` → `/ 50` 修正済）
- `build_legends.py` — `sources/legends/` に凡例 SVG（`Noto Sans JP` Medium、コンパクト表示向け）を出力
- `build_pmtiles.py` — ソースデータから Web メルカトルのタイルを生成し、MBTiles → PMTiles に変換（出力先は `tools/raster_builder/out/`）

## 使い方

### 1. 凡例 SVG の再生成
```bash
python tools/raster_builder/build_legends.py
```

### 2. PMTiles の生成
事前に `raw/`（または任意のフォルダ）へソースデータを配置し、`pmtiles` CLI（[go-pmtiles](https://github.com/protomaps/go-pmtiles/releases)）または Python `pmtiles` パッケージを用意して実行します。

```bash
python tools/raster_builder/build_pmtiles.py --raw-dir <RAW_DATA_DIR> --layers pac phs gsi_avs usgs_mosaic
```

### 出典一覧
- `pac` / `phs`: [東京大学地震研究所 PLATEmodel](https://wwweic.eri.u-tokyo.ac.jp/evrrss/database/PLATEmodel/) (`pac_2017_3a.xyz`, `phs_2015_4a_r_2017.xyz`)
- `gsi_avs`: [国土地理院 推定Vs30マップ](https://www.gsi.go.jp/chirijoho/chirijoho41046.html) (`vs30fromDEM_JGD2000.zip`)
- `usgs_mosaic`: [USGS Global Vs30](https://earthquake.usgs.gov/data/vs30/) (`global_vs30.grd`)
- `jshis_arv` / `jshis_avs`: [防災科研 J-SHIS](https://www.j-shis.bosai.go.jp/)（要手動ダウンロード: 表層地盤 V4 CSV ZIP）
- `zobun`: [G空間情報センター 全国震度増分データ](https://www.geospatial.jp/ckan/dataset/1312)（要ログイン）

## 注意
- 出力物（`out/`）や生データ（`raw/`）はサイズが大きいため Git 管理外としてください。
- GitHub Releases の 1 ファイル上限は **2 GiB** 未満です。上限を超える場合は `--max-zoom` を調整してください。
