(function () {
  "use strict";

  if (typeof maplibregl === "undefined") {
    console.error("MapLibre GL JS failed to load.");
    return;
  }

  /* ------------------------------------------------------------------
   * プロトコル登録 (PMTiles / {z}/{y}/{x} タイル用 zyx://)
   * ------------------------------------------------------------------ */
  if (typeof pmtiles !== "undefined" && pmtiles.Protocol) {
    var pmtilesProtocol = new pmtiles.Protocol();
    maplibregl.addProtocol("pmtiles", pmtilesProtocol.tile);
  } else {
    console.warn("pmtiles library not loaded; PMTiles layers will be unavailable.");
  }

  maplibregl.addProtocol("zyx", function (params, abortController) {
    var targetUrl = params.url.replace(/^zyx:\/\//, "");
    targetUrl = targetUrl.replace(/\/(\d+)\/(\d+)\/(\d+)(\.[a-zA-Z0-9]+(?:\?.*)?)$/, "/$1/$3/$2$4");
    return fetch(targetUrl, { signal: abortController ? abortController.signal : undefined })
      .then(function (res) {
        if (!res.ok) {
          throw new Error("HTTP " + res.status + " for " + targetUrl);
        }
        return res.arrayBuffer();
      })
      .then(function (data) {
        return { data: data };
      });
  });

  /* ------------------------------------------------------------------
   * 定数・既存 custom_layers.js からの移植データ
   * ------------------------------------------------------------------ */
  var DEFAULT_BASEMAP_ID = (typeof CONFIG !== "undefined" && CONFIG.layerBaseDefaultID) || "std";
  var MAX_ZOOM = (typeof CONFIG !== "undefined" && CONFIG.MAXZOOM) || 18;
  function expandTileUrls(url) {
    var normalized = String(url || "").replace(/^http:\/\/([a-z0-9{}\-.]*tile\.openstreetmap\.org)/i, "https://$1");
    if (normalized.indexOf("{s}") !== -1) {
      return ["a", "b", "c"].map(function (s) {
        return normalized.replace(/\{s\}/g, s);
      });
    }
    return [normalized];
  }

  function normalizeBasemapDef(item) {
    var urls = expandTileUrls(item.url);
    var thumbUrl = item.thumb || urls[0].replace("{z}/{x}/{y}", "5/28/12");
    var maxZoom = item.maxNativeZoom || (item.id === "blank" ? 14 : MAX_ZOOM);
    var attribution = item.attribution || ('<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener noreferrer">地理院タイル（' + item.title + '）</a>');
    return {
      id: item.id,
      title: item.title,
      url: urls[0],
      tiles: urls,
      thumb: thumbUrl,
      maxZoom: maxZoom,
      attribution: attribution
    };
  }

  var BASEMAPS = (typeof CONFIG !== "undefined" && Array.isArray(CONFIG.BASEMAPLIST) && CONFIG.BASEMAPLIST.length > 0)
    ? CONFIG.BASEMAPLIST.map(normalizeBasemapDef)
    : [
      normalizeBasemapDef({
        id: "std",
        title: "標準地図",
        url: "https://maps.gsi.go.jp/xyz/std/{z}/{x}/{y}.png"
      })
    ];

  if (!BASEMAPS.some(function (b) { return b.id === "OSM"; })) {
    BASEMAPS.push(normalizeBasemapDef({
      id: "OSM",
      title: "OSM",
      url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      maxNativeZoom: 19,
      attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">©OpenStreetMap contributors</a>'
    }));
  }

  var RASTER_LAYERS = {
    "sources/blank2.geojson": {
      id: "jshis_arv",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/jshis_arv400.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 10
    },
    "sources/blank3.geojson": {
      id: "jshis_avs",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/jshis_avs30.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 10
    },
    "sources/blank4.geojson": {
      id: "PAC_3d",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/pac_depth.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 7
    },
    "sources/blank5.geojson": {
      id: "PHS_3d",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/phs_depth.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 7
    },
    "sources/blank6.geojson": {
      id: "gsi_avs",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/gsi_avs30.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 10
    },
    "sources/blank7.geojson": {
      id: "usgs_avs_mosaic",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/usgs_avs30_mosaic.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 7
    },
    "sources/blank11.geojson": {
      id: "Zobun",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/shindo_zobun.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 10
    },
    "sources/blank12.geojson": {
      id: "usgs_avs_slope",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/usgs_avs30_slope.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 6
    },
    "sources/blank13.geojson": {
      id: "china_geosck2026_avs",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/china_geosck2026_avs30.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 8
    },
    "sources/blank14.geojson": {
      id: "armenia_avs",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/armenia_avs30.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 10
    },
    "sources/blank15.geojson": {
      id: "dingri_avs",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/dingri_avs30.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 10
    },
    "sources/blank16.geojson": {
      id: "pakistan_avs",
      type: "pmtiles",
      url: "https://maps-1fy.pages.dev/tiles/tiles-v1/pakistan_avs30.pmtiles",
      minNativeZoom: 0,
      maxNativeZoom: 7
    }
  };

  var JMA_MAG_KIND = {
    J: "旧観測網における坪井変位M",
    D: "坪井変位Mに準拠の変位M",
    d: "坪井変位Mに準拠の変位M(2地点)",
    V: "坪井変位Mに準拠の速度M",
    v: "坪井変位Mに準拠の速度M(2-3地点)"
  };

  /* ------------------------------------------------------------------
   * ユーティリティ
   * ------------------------------------------------------------------ */
  function stripHtml(str) {
    return String(str || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  }

  function formatJst(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return "不明";
    return date.toLocaleString("ja", {
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatYmdPath(date) {
    var yyyy = date.getFullYear();
    var mm = String(date.getMonth() + 1).padStart(2, "0");
    var dd = String(date.getDate()).padStart(2, "0");
    return yyyy + "/" + mm + "/hypo" + yyyy + mm + dd + ".geojson";
  }

  function fetchJson(url, signal) {
    return fetch(url, { signal: signal }).then(function (res) {
      if (!res.ok) {
        throw new Error("HTTP " + res.status + " for " + url);
      }
      return res.json();
    });
  }

  var loadingCount = 0;
  function beginLoading() {
    loadingCount += 1;
    var el = document.getElementById("loadingToast");
    if (el) el.style.display = "block";
  }

  function endLoading() {
    loadingCount = Math.max(0, loadingCount - 1);
    if (loadingCount === 0) {
      var el = document.getElementById("loadingToast");
      if (el) el.style.display = "none";
    }
  }

  var notifyTimer = null;
  function showToast(msg, ms) {
    var el = document.getElementById("notifyToast");
    if (!el) return;
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(function () {
      el.style.display = "none";
    }, ms || 2400);
  }

  /* ------------------------------------------------------------------
   * リアルタイム震源データの変換（custom_layers.js から移植）
   * ------------------------------------------------------------------ */
  function depthToColor(depth) {
    var hue = 0;
    var dep = Number(depth);
    var light = 50;
    if (isNaN(dep)) dep = 0;

    if (dep <= 10) {
      light = 50 - 25 * ((10 - dep) / 10);
      hue = 0;
    } else if (dep <= 20) {
      hue = 30 * ((dep - 10) / 10);
    } else if (dep <= 30) {
      hue = 30 + 30 * ((dep - 20) / 10);
    } else if (dep <= 50) {
      hue = 60;
    } else if (dep <= 100) {
      hue = 60 + 60 * ((dep - 50) / 50);
      light = 50 + 25 * ((50 - dep) / 50);
    } else if (dep <= 200) {
      hue = 120 + 90 * ((dep - 100) / 100);
      light = 25 - 30 * ((100 - dep) / 100);
    } else if (dep <= 700) {
      hue = 210 + 30 * ((dep - 200) / 500);
      light = 55 + 30 * ((200 - dep) / 500);
    } else {
      hue = 240;
      light = 25;
    }
    return "hsl(" + Math.round(hue) + ", 100%, " + Math.max(10, Math.min(90, Math.round(light))) + "%)";
  }

  function calcRadius(mag) {
    var m = Number(mag);
    if (!isFinite(m) || m <= 0) return 2;
    return Math.max(2, 2.5 * m);
  }

  function applyHypoCircleStyle(props, mag, depth) {
    props._markerType = "CircleMarker";
    props._stroke = true;
    props._color = "#000";
    props._weight = 0.5;
    props._fillOpacity = 0.8;
    props._fillColor = depthToColor(depth);
    props._radius = calcRadius(mag);
  }

  function processUsgsGeojson(geojson) {
    var features = Array.isArray(geojson.features) ? geojson.features : [];
    features.sort(function (a, b) {
      return (Number(b.properties && b.properties.mag) || 0) - (Number(a.properties && a.properties.mag) || 0);
    });

    features.forEach(function (feature) {
      var prop = feature.properties || {};
      var depth = feature.geometry && Array.isArray(feature.geometry.coordinates)
        ? feature.geometry.coordinates[2]
        : 0;

      applyHypoCircleStyle(prop, prop.mag, depth);

      prop.name = prop.title;
      prop["発生時刻"] = formatJst(prop.time);
      prop["最終更新"] = formatJst(prop.updated);
      prop["マグニチュード"] = prop.mag != null ? (prop.magType || "") + prop.mag : "不明";
      prop["深さ"] = depth;
      prop["震央"] = prop.place;
      if (prop.mmi) prop["最大MMI震度"] = prop.mmi;
      if (prop.cdi) prop["最大CDI震度"] = prop.cdi;
      if (prop.felt) prop["有感報告"] = prop.felt + "件";
      if (prop.nst) prop["使用観測点数"] = prop.nst;
      if (prop.rms) prop["RMS残差"] = prop.rms;
      if (prop.alert) prop["Alert Lv"] = prop.alert;
      if (typeof prop.status === "string") {
        prop["状態"] = prop.status.replace("reviewed", "精査済み").replace("automatic", "自動決定");
      }
      prop["津波フラグ"] = prop.tsunami == 1 ? "True" : "False";
      if (prop.url) {
        prop["詳細"] = '<a href="' + prop.url + '" target="_blank">詳細</a>';
      }

      delete prop.tz;
      delete prop.title;
      delete prop.mag;
      delete prop.place;
      delete prop.magType;
      delete prop.time;
      delete prop.detail;
      delete prop.url;
      delete prop.type;
      delete prop.updated;
      delete prop.felt;
      delete prop.mmi;
      delete prop.nst;
      delete prop.rms;
      delete prop.tsunami;
      delete prop.alert;
      delete prop.cdi;
      delete prop.status;
    });

    geojson.features = features;
    return geojson;
  }

  function processJmaHypoGeojson(features) {
    var yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

    var filtered = features
      .filter(function (f) {
        return f && f.properties && yesterday < new Date(f.properties.date);
      })
      .sort(function (a, b) {
        return (Number(b.properties.mag) || 0) - (Number(a.properties.mag) || 0);
      });

    filtered.forEach(function (feature) {
      var prop = feature.properties;
      applyHypoCircleStyle(prop, prop.mag, prop.dep);

      prop["発生時刻"] = formatJst(prop.date);
      prop["マグニチュード"] = prop.mag || "不明";
      prop["Mjma種別"] = JMA_MAG_KIND[prop.mj];
      prop["深さ"] = prop.dep;
      prop["震央"] = prop.place;

      delete prop.aflag;
      delete prop.date;
      delete prop.dep;
      delete prop.flag;
      delete prop.mag;
      delete prop.mj;
      delete prop.place;
      delete prop.si;
    });

    return {
      type: "FeatureCollection",
      features: filtered
    };
  }

  function processJmaQuakeList(list) {
    var items = Array.isArray(list) ? list.slice() : [];
    items.sort(function (a, b) {
      return (Number(b.mag) || 0) - (Number(a.mag) || 0);
    });

    var features = [];
    items.forEach(function (item) {
      if (!item || !item.cod || !item.mag) return;
      var coords = item.cod.replaceAll("+", "~+").replaceAll("-", "~-").replaceAll("/", "").split("~");
      if (coords.length < 4) return;
      var depth = Number(coords[3]) / -1000;

      var props = {
        EventID: item.eid,
        "検知日時": formatJst(item.at),
        "発表日時": formatJst(item.rdt),
        "震央地名": item.anm,
        "震央地名_英": item.en_anm,
        "深さ": depth + "km",
        "マグニチュード": item.mag,
        "最大震度": item.maxi,
        "詳細": '<a href="https://www.jma.go.jp/bosai/quake/data/' + item.json + '" target="_blank">' + item.ttl + "／" + item.ift + "</a>"
      };
      applyHypoCircleStyle(props, item.mag, depth);

      features.push({
        type: "Feature",
        properties: props,
        geometry: {
          type: "Point",
          coordinates: [Number(coords[2]), Number(coords[1])]
        }
      });
    });

    return {
      type: "FeatureCollection",
      features: features
    };
  }

  var CUSTOM_GEOJSON_HANDLERS = {
    "sources/blank.geojson": function (signal) {
      return fetchJson("https://www.jma.go.jp/bosai/hypo/data/time.json", signal).then(function (json) {
        var today = new Date(json.time);
        var prev = new Date(today.getTime());
        prev.setDate(prev.getDate() - 1);
        var ts = Date.now();
        return Promise.all([
          fetchJson("https://www.jma.go.jp/bosai/hypo/data/" + formatYmdPath(today) + "?" + ts, signal),
          fetchJson("https://www.jma.go.jp/bosai/hypo/data/" + formatYmdPath(prev) + "?" + ts, signal)
        ]).then(function (results) {
          var combined = []
            .concat((results[0] && results[0].features) || [])
            .concat((results[1] && results[1].features) || []);
          return processJmaHypoGeojson(combined);
        });
      });
    },
    "sources/blank8.geojson": function (signal) {
      return fetchJson("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson", signal)
        .then(processUsgsGeojson);
    },
    "sources/blank9.geojson": function (signal) {
      return fetchJson("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_week.geojson", signal)
        .then(processUsgsGeojson);
    },
    "sources/blank10.geojson": function (signal) {
      return fetchJson("https://www.jma.go.jp/bosai/quake/data/list.json", signal)
        .then(processJmaQuakeList);
    }
  };

  /* ------------------------------------------------------------------
   * URL ハッシュ / クエリ復元
   * ------------------------------------------------------------------ */
  var DEFAULT_CENTER = (typeof CONFIG !== "undefined" && CONFIG.DEFAULT && Array.isArray(CONFIG.DEFAULT.CENTER))
    ? [CONFIG.DEFAULT.CENTER[1], CONFIG.DEFAULT.CENTER[0]]
    : [138.0, 36.5];
  var DEFAULT_ZOOM = (typeof CONFIG !== "undefined" && CONFIG.DEFAULT && CONFIG.DEFAULT.ZOOM) || 5;

  function parseInitialView() {
    var center = DEFAULT_CENTER.slice();
    var zoom = DEFAULT_ZOOM;
    var hash = location.hash.replace(/^#/, "");
    if (hash) {
      var parts = hash.split("/");
      if (parts.length >= 3) {
        var z = Number(parts[0]);
        var lat = Number(parts[1]);
        var lng = Number(parts[2]);
        if (isFinite(z) && isFinite(lat) && isFinite(lng)) {
          zoom = Math.max(1, Math.min(MAX_ZOOM, z));
          center = [Math.max(-180, Math.min(180, lng)), Math.max(-85, Math.min(85, lat))];
        }
      }
    }
    return { center: center, zoom: zoom };
  }

  function parseInitialLayerIds() {
    try {
      var sp = new URLSearchParams(location.search);
      var raw = sp.get("layers");
      if (!raw) return [];
      return raw.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    } catch (e) {
      return [];
    }
  }

  /* ------------------------------------------------------------------
   * 状態管理 & MapLibre 初期化
   * ------------------------------------------------------------------ */
  var currentBasemapId = DEFAULT_BASEMAP_ID;
  var activeLayers = []; // 先頭 = 最前面, 末尾 = 最背面
  var layerUidCounter = 0;
  var layerRegistryById = Object.create(null);
  var layerButtonsByKey = Object.create(null);
  var zoomGuideDisabled = false;
  var zoomGuideTimer = null;
  var legendCollapsed = false;
  var searchMarker = null;
  var initialLayerIds = parseInitialLayerIds();

  var initialView = parseInitialView();

  var map = new maplibregl.Map({
    container: "map",
    preserveDrawingBuffer: true,
    center: initialView.center,
    zoom: initialView.zoom,
    minZoom: 1,
    maxZoom: MAX_ZOOM,
    attributionControl: false,
    style: {
      version: 8,
      sources: {
        basemap_std: {
          type: "raster",
          tiles: [BASEMAPS[0].url],
          tileSize: 256,
          maxzoom: BASEMAPS[0].maxZoom
        }
      },
      layers: [
        {
          id: "basemap-layer",
          type: "raster",
          source: "basemap_std",
          paint: { "raster-opacity": 1 }
        }
      ]
    }
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true },
    trackUserLocation: false
  }), "top-right");
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");

  /* ------------------------------------------------------------------
   * URL 同期・フッター更新
   * ------------------------------------------------------------------ */
  var urlSyncTimer = null;
  function scheduleUrlSync() {
    clearTimeout(urlSyncTimer);
    urlSyncTimer = setTimeout(function () {
      var c = map.getCenter();
      var z = map.getZoom();
      var url = new URL(location.href);
      url.hash = "#" + z.toFixed(2) + "/" + c.lat.toFixed(4) + "/" + c.lng.toFixed(4);
      var ids = activeLayers
        .filter(function (l) { return l.def.id; })
        .map(function (l) { return l.def.id; });
      if (ids.length > 0) {
        url.searchParams.set("layers", ids.join(","));
      } else {
        url.searchParams.delete("layers");
      }
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }, 200);
  }

  function updateStatusBar() {
    var c = map.getCenter();
    var latDir = c.lat >= 0 ? "北緯" : "南緯";
    var lngDir = c.lng >= 0 ? "東経" : "西経";
    var coordsEl = document.getElementById("statusCoords");
    var zoomEl = document.getElementById("statusZoom");
    if (coordsEl) {
      coordsEl.textContent = latDir + " " + Math.abs(c.lat).toFixed(2) + "° " + lngDir + " " + Math.abs(c.lng).toFixed(2) + "°";
    }
    if (zoomEl) {
      zoomEl.textContent = "ZL " + map.getZoom().toFixed(1);
    }
  }

  function updateAttribution() {
    var el = document.getElementById("statusAttrib");
    if (!el) return;
    var bm = BASEMAPS.find(function (b) { return b.id === currentBasemapId; });
    var parts = [];
    if (bm && bm.attribution) parts.push(bm.attribution);
    var seen = Object.create(null);
    activeLayers.forEach(function (l) {
      if (!l.visible) return;
      var a = l.def.attribution;
      if (a && !seen[a]) {
        seen[a] = true;
        parts.push(a);
      }
    });
    el.innerHTML = parts.join(" | ");
  }

  map.on("move", updateStatusBar);
  map.on("moveend", function () {
    updateStatusBar();
    scheduleUrlSync();
    refreshAllGeojsonTileLayers();
  });

  /* ------------------------------------------------------------------
   * 左側「地図」パネル開閉
   * ------------------------------------------------------------------ */
  function setMapMenuOpen(open, options) {
    var container = document.getElementById("mapMenuContainer");
    var openBtn = document.getElementById("mapMenuOpenBtn");
    if (!container || !openBtn) return;
    container.style.display = open ? "flex" : "none";
    openBtn.style.display = open ? "none" : "block";
    openBtn.setAttribute("aria-expanded", open ? "true" : "false");
    document.body.classList.toggle("ml-menu-open", !!open);
    if (options && options.restoreFocus) {
      if (open) {
        var focusTarget = document.getElementById("mapMenuCloseBtn") || document.getElementById("layerSearchInput");
        if (focusTarget) focusTarget.focus();
      } else {
        openBtn.focus();
      }
    }
    setTimeout(function () { map.resize(); }, 50);
  }

  function bindKeyActivate(el, handler) {
    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handler(e);
      }
    });
  }

  /* ------------------------------------------------------------------
   * ベースマップ切替
   * ------------------------------------------------------------------ */
  function setBasemap(id) {
    var bm = BASEMAPS.find(function (b) { return b.id === id; });
    if (!bm) return;
    currentBasemapId = bm.id;

    var sourceId = "basemap_" + bm.id;
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, {
        type: "raster",
        tiles: bm.tiles || [bm.url],
        tileSize: 256,
        maxzoom: bm.maxZoom
      });
    }
    if (map.getLayer("basemap-layer")) {
      map.removeLayer("basemap-layer");
    }
    var styleLayers = map.getStyle().layers || [];
    var beforeId = styleLayers.length > 0 ? styleLayers[0].id : undefined;
    map.addLayer({
      id: "basemap-layer",
      type: "raster",
      source: sourceId,
      paint: { "raster-opacity": 1 }
    }, beforeId);

    syncLayerOrder();
    updateAttribution();

    document.querySelectorAll("#basemapList a").forEach(function (a) {
      var isActive = a.getAttribute("data-basemap-id") === bm.id;
      a.classList.toggle("active", isActive);
      a.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  }

  function renderBasemapPanel() {
    var container = document.getElementById("basemapList");
    if (!container) return;
    container.innerHTML = "";
    BASEMAPS.forEach(function (bm) {
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = "javascript:void(0);";
      var isActive = bm.id === currentBasemapId;
      if (isActive) a.className = "active";
      a.setAttribute("data-basemap-id", bm.id);
      a.setAttribute("role", "button");
      a.setAttribute("aria-pressed", isActive ? "true" : "false");
      a.setAttribute("aria-label", "背景地図: " + bm.title);

      var img = document.createElement("img");
      img.src = bm.thumb;
      img.alt = bm.title;

      var titleDiv = document.createElement("div");
      titleDiv.className = "title";
      titleDiv.textContent = bm.title;

      a.appendChild(img);
      a.appendChild(titleDiv);
      a.addEventListener("click", function () {
        setBasemap(bm.id);
      });
      li.appendChild(a);
      container.appendChild(li);
    });
  }

  /* ------------------------------------------------------------------
   * レイヤー種別判定
   * ------------------------------------------------------------------ */
  function getLayerKind(def) {
    var url = def && def.url ? String(def.url) : "";
    if (!url) return "unsupported";
    if (RASTER_LAYERS[url]) return "pmtiles";
    if (CUSTOM_GEOJSON_HANDLERS[url]) return "realtime";
    if (url.indexOf("{z}") !== -1 && /\.geojson(\?.*)?$/i.test(url)) return "geojson_tile";
    if (url.indexOf("{z}") !== -1 && /\.(png|jpe?g|webp)(\?.*)?$/i.test(url)) return "raster";
    if (/\.geojson(\?.*)?$/i.test(url)) return "geojson";
    if (/\.kml(\?.*)?$/i.test(url)) return "kml";
    return "unsupported";
  }

  function fetchKmlAsGeoJson(url, signal) {
    if (typeof toGeoJSON === "undefined" || !toGeoJSON.kml) {
      return Promise.reject(new Error("toGeoJSON.kml is not available"));
    }
    return fetch(url, signal ? { signal: signal } : undefined)
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
        return res.text();
      })
      .then(function (text) {
        var xmlDoc = new DOMParser().parseFromString(text, "text/xml");
        if (xmlDoc.getElementsByTagName("parsererror").length > 0) {
          throw new Error("Invalid KML XML: " + url);
        }
        var fc = toGeoJSON.kml(xmlDoc);
        var features = ((fc && fc.features) || []).filter(function (f) {
          return f && f.geometry;
        });
        features.forEach(function (f) {
          var p = f.properties || (f.properties = {});
          if (p.stroke && !p._color) p._color = p.stroke;
          if (p["stroke-opacity"] != null && p._opacity == null) p._opacity = Number(p["stroke-opacity"]);
          if (p["stroke-width"] != null && p._weight == null) p._weight = Number(p["stroke-width"]);
          if (p.fill && !p._fillColor) p._fillColor = p.fill;
          if (p["fill-opacity"] != null && p._fillOpacity == null) {
            var fo = Number(p["fill-opacity"]);
            p._fillOpacity = fo;
            if (fo === 0 && p._fill == null) p._fill = false;
          }
        });
        return { type: "FeatureCollection", features: features };
      });
  }

  function getLayerKey(def) {
    return (def.id || "") + "::" + (def.url || "") + "::" + (def.title || "");
  }

  /* ------------------------------------------------------------------
   * XYZ-GeoJSON タイルローダー
   * ------------------------------------------------------------------ */
  function lon2tile(lon, z) {
    return Math.floor(((lon + 180) / 360) * Math.pow(2, z));
  }

  function lat2tile(lat, z) {
    var rad = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z));
  }

  function updateGeojsonTileLayer(entry) {
    if (entry.kind !== "geojson_tile" || !entry.visible) return;
    var src = map.getSource(entry.sourceId);
    if (!src) return;

    var curZoom = map.getZoom();
    var minZ = typeof entry.def.minZoom === "number" ? entry.def.minZoom : 0;
    if (curZoom < minZ) {
      src.setData({ type: "FeatureCollection", features: [] });
      return;
    }

    var nativeMax = typeof entry.def.maxNativeZoom === "number" ? entry.def.maxNativeZoom : 14;
    var tz = Math.max(0, Math.min(Math.floor(curZoom), nativeMax));
    var b = map.getBounds();
    var maxIdx = Math.pow(2, tz) - 1;
    var x0 = Math.max(0, Math.min(maxIdx, lon2tile(b.getWest(), tz)));
    var x1 = Math.max(0, Math.min(maxIdx, lon2tile(b.getEast(), tz)));
    var y0 = Math.max(0, Math.min(maxIdx, lat2tile(b.getNorth(), tz)));
    var y1 = Math.max(0, Math.min(maxIdx, lat2tile(b.getSouth(), tz)));

    var keys = [];
    for (var x = x0; x <= x1; x++) {
      for (var y = y0; y <= y1; y++) {
        keys.push({ z: tz, x: x, y: y, k: tz + "/" + x + "/" + y });
        if (keys.length >= 20) break;
      }
      if (keys.length >= 20) break;
    }

    entry.tileCache = entry.tileCache || Object.create(null);
    var requestToken = (entry.tileRequestToken || 0) + 1;
    entry.tileRequestToken = requestToken;

    var promises = keys.map(function (t) {
      if (Object.prototype.hasOwnProperty.call(entry.tileCache, t.k)) {
        return Promise.resolve(entry.tileCache[t.k]);
      }
      var tileUrl = entry.def.url
        .replace("{z}", String(t.z))
        .replace("{x}", String(t.x))
        .replace("{y}", String(t.y));
      return fetch(tileUrl)
        .then(function (res) {
          if (!res.ok) return null;
          return res.json();
        })
        .then(function (json) {
          var feats = json && Array.isArray(json.features) ? json.features : [];
          entry.tileCache[t.k] = feats;
          return feats;
        })
        .catch(function () {
          entry.tileCache[t.k] = [];
          return [];
        });
    });

    Promise.all(promises).then(function (results) {
      if (entry.tileRequestToken !== requestToken) return;
      if (!activeLayers.includes(entry)) return;
      var s = map.getSource(entry.sourceId);
      if (!s) return;
      var merged = [];
      results.forEach(function (arr) {
        if (Array.isArray(arr)) {
          for (var i = 0; i < arr.length; i++) merged.push(arr[i]);
        }
      });
      s.setData({ type: "FeatureCollection", features: merged });
    });
  }

  function refreshAllGeojsonTileLayers() {
    activeLayers.forEach(function (entry) {
      if (entry.kind === "geojson_tile") {
        updateGeojsonTileLayer(entry);
      }
    });
  }

  /* ------------------------------------------------------------------
   * ベクターサブレイヤー生成 & 透過度・順序制御
   * ------------------------------------------------------------------ */
  function posNumPropExpr(prop, fallback) {
    return [
      "case",
      ["all", ["has", prop], [">", ["to-number", ["get", prop], -1], 0]],
      ["to-number", ["get", prop], fallback],
      fallback
    ];
  }

  function opacityPropExpr(prop, fallback) {
    return [
      "case",
      ["has", prop],
      ["to-number", ["get", prop], fallback],
      fallback
    ];
  }

  function addVectorSublayers(entry, isStation, isGeojsonTile) {
    var uid = entry.uid;
    var srcId = entry.sourceId;
    var fillId = uid + "__fill";
    var lineId = uid + "__line";
    var circleId = uid + "__circle";

    var defaultCircleColor = isStation ? "#1f78b4" : (isGeojsonTile ? "#e65100" : "#ff5722");
    var defaultRadius = isStation ? 3.5 : (isGeojsonTile ? 4.5 : 4);

    map.addLayer({
      id: fillId,
      type: "fill",
      source: srcId,
      filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
      paint: {
        "fill-color": ["coalesce", ["get", "_fillColor"], ["get", "_color"], "#3388ff"],
        "fill-opacity": [
          "case",
          ["==", ["get", "_fill"], false],
          0,
          ["*", entry.opacity, opacityPropExpr("_fillOpacity", 0.2)]
        ]
      }
    });

    map.addLayer({
      id: lineId,
      type: "line",
      source: srcId,
      filter: ["in", ["geometry-type"], ["literal", ["LineString", "MultiLineString", "Polygon", "MultiPolygon"]]],
      paint: {
        "line-color": ["coalesce", ["get", "_color"], "#3388ff"],
        "line-width": posNumPropExpr("_weight", 3),
        "line-opacity": ["*", entry.opacity, opacityPropExpr("_opacity", 1)]
      }
    });

    map.addLayer({
      id: circleId,
      type: "circle",
      source: srcId,
      filter: ["in", ["geometry-type"], ["literal", ["Point", "MultiPoint"]]],
      paint: {
        "circle-radius": posNumPropExpr("_radius", defaultRadius),
        "circle-color": ["coalesce", ["get", "_fillColor"], defaultCircleColor],
        "circle-stroke-color": ["coalesce", ["get", "_color"], "#111111"],
        "circle-stroke-width": posNumPropExpr("_weight", 0.8),
        "circle-opacity": ["*", entry.opacity, opacityPropExpr("_fillOpacity", 0.85)],
        "circle-stroke-opacity": entry.opacity
      }
    });

    entry.layerIds = [fillId, lineId, circleId];
    entry.interactiveLayerIds = [circleId, lineId, fillId];
  }

  function applyEntryOpacity(entry) {
    var op = entry.opacity;
    if (entry.kind === "raster" || entry.kind === "pmtiles") {
      if (map.getLayer(entry.layerIds[0])) {
        map.setPaintProperty(entry.layerIds[0], "raster-opacity", op);
      }
    } else {
      var fillId = entry.uid + "__fill";
      var lineId = entry.uid + "__line";
      var circleId = entry.uid + "__circle";
      if (map.getLayer(fillId)) {
        map.setPaintProperty(fillId, "fill-opacity", [
          "case",
          ["==", ["get", "_fill"], false],
          0,
          ["*", op, opacityPropExpr("_fillOpacity", 0.2)]
        ]);
      }
      if (map.getLayer(lineId)) {
        map.setPaintProperty(lineId, "line-opacity", ["*", op, opacityPropExpr("_opacity", 1)]);
      }
      if (map.getLayer(circleId)) {
        map.setPaintProperty(circleId, "circle-opacity", ["*", op, opacityPropExpr("_fillOpacity", 0.85)]);
        map.setPaintProperty(circleId, "circle-stroke-opacity", op);
      }
    }
  }

  function applyEntryVisibility(entry) {
    var vis = entry.visible ? "visible" : "none";
    entry.layerIds.forEach(function (id) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "visibility", vis);
      }
    });
  }

  function syncLayerOrder() {
    for (var i = activeLayers.length - 1; i >= 0; i--) {
      var entry = activeLayers[i];
      entry.layerIds.forEach(function (id) {
        if (map.getLayer(id)) {
          map.moveLayer(id);
        }
      });
    }
  }

  /* ------------------------------------------------------------------
   * レイヤー追加・削除・ズーム案内
   * ------------------------------------------------------------------ */
  function showZoomGuideIfNeeded(def) {
    if (zoomGuideDisabled) return;
    var cur = map.getZoom();
    var hasMin = typeof def.minZoom === "number";
    var hasMax = typeof def.maxZoom === "number";
    if ((hasMin && cur < def.minZoom) || (hasMax && cur > def.maxZoom)) {
      var txt = "この情報はズーム" + (hasMin ? def.minZoom : "") + "～" + (hasMax ? def.maxZoom : "") + "で表示できます";
      var panel = document.getElementById("zoomGuidePanel");
      var line = document.getElementById("zoomGuideMinMax");
      if (panel && line) {
        line.textContent = txt;
        panel.style.display = "block";
        clearTimeout(zoomGuideTimer);
        zoomGuideTimer = setTimeout(function () {
          panel.style.display = "none";
        }, 3200);
      }
    }
  }

  function addLayerFromDef(def, options) {
    var key = getLayerKey(def);
    var existing = activeLayers.find(function (l) { return l.key === key; });
    if (existing) {
      if (!options || !options.silent) {
        removeLayerEntry(existing);
      }
      return;
    }

    var kind = getLayerKind(def);
    if (kind === "unsupported") {
      showToast("このレイヤー形式は現在 MapLibre 版では未対応です。");
      return;
    }

    layerUidCounter += 1;
    var uid = "sm_layer_" + layerUidCounter;
    var entry = {
      uid: uid,
      key: key,
      def: def,
      kind: kind,
      sourceId: uid + "_src",
      layerIds: [],
      interactiveLayerIds: [],
      visible: true,
      opacity: (def.opacity != null ? Number(def.opacity) : 1)
    };
    if (!isFinite(entry.opacity)) entry.opacity = 1;

    if (kind === "pmtiles") {
      var cfg = RASTER_LAYERS[def.url];
      map.addSource(entry.sourceId, {
        type: "raster",
        url: "pmtiles://" + cfg.url,
        tileSize: 256,
        minzoom: cfg.minNativeZoom || 0,
        maxzoom: cfg.maxNativeZoom || 18
      });
      var pmLayerId = uid + "__raster";
      map.addLayer({
        id: pmLayerId,
        type: "raster",
        source: entry.sourceId,
        paint: { "raster-opacity": entry.opacity }
      });
      entry.layerIds = [pmLayerId];
    } else if (kind === "raster") {
      var tileUrl = String(def.url);
      if (tileUrl.indexOf("{z}/{y}/{x}") !== -1) {
        tileUrl = "zyx://" + tileUrl.replace("{z}/{y}/{x}", "{z}/{x}/{y}");
      }
      var rOpts = {
        type: "raster",
        tiles: [tileUrl],
        tileSize: 256
      };
      if (typeof def.minZoom === "number") rOpts.minzoom = def.minZoom;
      if (typeof def.maxNativeZoom === "number") {
        rOpts.maxzoom = def.maxNativeZoom;
      } else if (typeof def.maxZoom === "number") {
        rOpts.maxzoom = def.maxZoom;
      }
      map.addSource(entry.sourceId, rOpts);
      var rLayerId = uid + "__raster";
      var rLayerDef = {
        id: rLayerId,
        type: "raster",
        source: entry.sourceId,
        paint: { "raster-opacity": entry.opacity }
      };
      if (typeof def.minZoom === "number") rLayerDef.minzoom = def.minZoom;
      if (typeof def.maxZoom === "number") rLayerDef.maxzoom = Math.min(24, def.maxZoom + 1);
      map.addLayer(rLayerDef);
      entry.layerIds = [rLayerId];
    } else if (kind === "geojson") {
      map.addSource(entry.sourceId, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });
      var isStation = String(def.url).indexOf("sources/station/") === 0;
      addVectorSublayers(entry, isStation, false);
      beginLoading();
      fetchJson(def.url)
        .then(function (geojson) {
          var s = map.getSource(entry.sourceId);
          if (s && activeLayers.includes(entry)) {
            s.setData(geojson);
          }
        })
        .catch(function (err) {
          console.error("Failed to load GeoJSON:", def.url, err);
          showToast("データの読み込みに失敗しました: " + (def.title || ""));
        })
        .finally(endLoading);
    } else if (kind === "kml") {
      map.addSource(entry.sourceId, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });
      addVectorSublayers(entry, false, false);
      var kmlController = typeof AbortController !== "undefined" ? new AbortController() : null;
      entry.abortController = kmlController;
      beginLoading();
      fetchKmlAsGeoJson(def.url, kmlController ? kmlController.signal : undefined)
        .then(function (geojson) {
          if (kmlController && kmlController.signal.aborted) return;
          var s = map.getSource(entry.sourceId);
          if (s && activeLayers.includes(entry)) {
            s.setData(geojson);
          }
        })
        .catch(function (err) {
          if (kmlController && kmlController.signal.aborted) return;
          console.error("Failed to load KML:", def.url, err);
          showToast("KMLデータの読み込みに失敗しました: " + (def.title || ""));
        })
        .finally(endLoading);
    } else if (kind === "realtime") {
      map.addSource(entry.sourceId, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });
      addVectorSublayers(entry, false, false);
      var handler = CUSTOM_GEOJSON_HANDLERS[def.url];
      var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      entry.abortController = controller;
      beginLoading();
      handler(controller ? controller.signal : undefined)
        .then(function (geojson) {
          if (controller && controller.signal.aborted) return;
          var s = map.getSource(entry.sourceId);
          if (s && activeLayers.includes(entry)) {
            s.setData(geojson);
          }
        })
        .catch(function (err) {
          if (controller && controller.signal.aborted) return;
          console.error("Failed to load realtime layer:", def.url, err);
          showToast("リアルタイムデータの取得に失敗しました");
        })
        .finally(endLoading);
    } else if (kind === "geojson_tile") {
      map.addSource(entry.sourceId, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });
      addVectorSublayers(entry, false, true);
      updateGeojsonTileLayer(entry);
    }

    activeLayers.unshift(entry);
    syncLayerOrder();
    updateAttribution();
    updateLegendPanel();
    renderSelectedPanel();
    syncTreeActiveStates();
    scheduleUrlSync();

    if (!options || !options.silent) {
      showZoomGuideIfNeeded(def);
    }
  }

  function removeLayerEntry(entry) {
    var idx = activeLayers.indexOf(entry);
    if (idx === -1) return;
    activeLayers.splice(idx, 1);

    if (entry.abortController) {
      entry.abortController.abort();
      entry.abortController = null;
    }

    entry.layerIds.forEach(function (id) {
      if (map.getLayer(id)) map.removeLayer(id);
    });
    if (map.getSource(entry.sourceId)) {
      map.removeSource(entry.sourceId);
    }

    if (entry === opacityWindowEntry) {
      closeOpacityWindow();
    }

    updateAttribution();
    updateLegendPanel();
    renderSelectedPanel();
    syncTreeActiveStates();
    scheduleUrlSync();
  }

  function clearAllLayers() {
    closeOpacityWindow();
    while (activeLayers.length > 0) {
      removeLayerEntry(activeLayers[0]);
    }
  }

  function moveLayerIndex(fromIdx, toIdx) {
    if (fromIdx === toIdx) return;
    if (fromIdx < 0 || fromIdx >= activeLayers.length) return;
    if (toIdx < 0 || toIdx >= activeLayers.length) return;
    var item = activeLayers.splice(fromIdx, 1)[0];
    activeLayers.splice(toIdx, 0, item);
    syncLayerOrder();
    renderSelectedPanel();
    scheduleUrlSync();
  }

  /* ------------------------------------------------------------------
   * 選択中の地図（.viewlistdialog_ul 流用 + 透過率ポップアップ + ドラッグ並べ替え）
   * ------------------------------------------------------------------ */
  var dragState = null;
  var suppressNextClick = false;
  var opacityWindowEl = null;
  var opacityValueEl = null;
  var opacitySliderEl = null;
  var opacityWindowEntry = null;
  var hideOpacityWindowHandler = null;

  function ensureOpacityWindow() {
    if (opacityWindowEl) return;
    opacityWindowEl = document.createElement("div");
    opacityWindowEl.id = "opacityWindow";
    opacityWindowEl.className = "viewlistdialog_opacity_window";
    opacityWindowEl.style.display = "none";

    opacityValueEl = document.createElement("div");
    opacityValueEl.className = "value";
    opacityValueEl.textContent = "透過率:0%";

    var sliderWrap = document.createElement("div");
    sliderWrap.className = "slider";

    opacitySliderEl = document.createElement("input");
    opacitySliderEl.type = "range";
    opacitySliderEl.min = "0";
    opacitySliderEl.max = "100";
    opacitySliderEl.value = "0";
    opacitySliderEl.setAttribute("aria-label", "透過率");

    opacitySliderEl.addEventListener("input", function () {
      if (!opacityWindowEntry) return;
      var transparency = Number(opacitySliderEl.value);
      if (!isFinite(transparency)) transparency = 0;
      transparency = Math.max(0, Math.min(100, transparency));
      opacityValueEl.textContent = "透過率:" + transparency + "%";
      opacityWindowEntry.opacity = Math.max(0, Math.min(1, 1 - transparency / 100));
      applyEntryOpacity(opacityWindowEntry);
      var activeIdx = activeLayers.indexOf(opacityWindowEntry);
      if (activeIdx !== -1) {
        var btnEl = document.querySelector('#selectedLayerList li[data-index="' + activeIdx + '"] .opacity_btn');
        if (btnEl) btnEl.textContent = transparency > 0 ? "透過 " + transparency + "%" : "透過率";
      }
    });

    sliderWrap.appendChild(opacitySliderEl);
    opacityWindowEl.appendChild(opacityValueEl);
    opacityWindowEl.appendChild(sliderWrap);
    document.body.appendChild(opacityWindowEl);
  }

  function closeOpacityWindow() {
    if (opacityWindowEl) {
      opacityWindowEl.style.display = "none";
    }
    opacityWindowEntry = null;
    if (hideOpacityWindowHandler) {
      document.body.removeEventListener("mousedown", hideOpacityWindowHandler);
      document.body.removeEventListener("touchstart", hideOpacityWindowHandler);
      hideOpacityWindowHandler = null;
    }
  }

  function toggleOpacityWindow(entry, li) {
    ensureOpacityWindow();
    if (opacityWindowEl.style.display !== "none" && opacityWindowEntry === entry) {
      closeOpacityWindow();
      return;
    }

    opacityWindowEntry = entry;
    var transparency = Math.round((1 - entry.opacity) * 100);
    transparency = Math.max(0, Math.min(100, transparency));
    opacityValueEl.textContent = "透過率:" + transparency + "%";
    opacitySliderEl.value = String(transparency);

    var rect = li.getBoundingClientRect();
    var anchorBtn = li.querySelector(".opacity_btn");
    var anchorRect = anchorBtn ? anchorBtn.getBoundingClientRect() : rect;

    opacityWindowEl.style.display = "flex";
    opacityWindowEl.style.visibility = "hidden";
    var winRect = opacityWindowEl.getBoundingClientRect();
    var winW = winRect.width || 298;
    var winH = winRect.height || 36;

    var left = anchorRect.left;
    if (left + winW > window.innerWidth - 4) left = window.innerWidth - winW - 4;
    if (left < 4) left = 4;

    var top = anchorRect.bottom + 4;
    if (top + winH > window.innerHeight - 4) {
      top = Math.max(4, anchorRect.top - winH - 4);
    }

    opacityWindowEl.style.left = left + "px";
    opacityWindowEl.style.top = top + "px";
    opacityWindowEl.style.visibility = "visible";

    if (hideOpacityWindowHandler) {
      document.body.removeEventListener("mousedown", hideOpacityWindowHandler);
      document.body.removeEventListener("touchstart", hideOpacityWindowHandler);
    }
    hideOpacityWindowHandler = function (event) {
      if (!opacityWindowEl) return;
      if (opacityWindowEl.contains(event.target)) return;
      if (event.target.closest && event.target.closest(".opacity_btn")) return;
      closeOpacityWindow();
    };
    document.body.addEventListener("mousedown", hideOpacityWindowHandler);
    document.body.addEventListener("touchstart", hideOpacityWindowHandler);
  }

  function renderSelectedPanel() {
    var ul = document.getElementById("selectedLayerList");
    if (!ul) return;

    ul.innerHTML = "";

    if (activeLayers.length === 0) {
      closeOpacityWindow();
      var emptyLi = document.createElement("li");
      emptyLi.className = "nodata";
      emptyLi.textContent = "選択中の情報はありません";
      ul.appendChild(emptyLi);
      return;
    }

    activeLayers.forEach(function (entry, idx) {
      var li = document.createElement("li");
      li.className = "ml-selected-item" + (entry.visible ? "" : " is-hidden");
      li.setAttribute("data-index", String(idx));

      var layerTitleText = stripHtml(entry.def.title || entry.def.id || "レイヤー");
      var transparency = Math.max(0, Math.min(100, Math.round((1 - entry.opacity) * 100)));

      // 上段: ドラッグハンドル + 表示切替 + 広いタイトル + 解除
      var mainRow = document.createElement("div");
      mainRow.className = "ml-selected-main";

      var dragHandle = document.createElement("span");
      dragHandle.className = "ml-drag-handle";
      dragHandle.title = "ドラッグして並べ替え（上下矢印キーでも移動できます）";
      dragHandle.setAttribute("role", "button");
      dragHandle.setAttribute("tabindex", "0");
      dragHandle.setAttribute("aria-label", layerTitleText + "を並べ替え（上下矢印キー）");
      dragHandle.innerHTML =
        '<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">' +
        '<circle cx="2.5" cy="2.5" r="1.2"/><circle cx="7.5" cy="2.5" r="1.2"/>' +
        '<circle cx="2.5" cy="7" r="1.2"/><circle cx="7.5" cy="7" r="1.2"/>' +
        '<circle cx="2.5" cy="11.5" r="1.2"/><circle cx="7.5" cy="11.5" r="1.2"/>' +
        '</svg>';
      dragHandle.addEventListener("pointerdown", function (e) {
        startDragReorder(e, idx, li);
      });
      dragHandle.addEventListener("keydown", function (e) {
        if (e.key === "ArrowUp" && idx > 0) {
          e.preventDefault();
          moveLayerIndex(idx, idx - 1);
          var nextUp = document.querySelector('#selectedLayerList li[data-index="' + (idx - 1) + '"] .ml-drag-handle');
          if (nextUp) nextUp.focus();
        } else if (e.key === "ArrowDown" && idx < activeLayers.length - 1) {
          e.preventDefault();
          moveLayerIndex(idx, idx + 1);
          var nextDown = document.querySelector('#selectedLayerList li[data-index="' + (idx + 1) + '"] .ml-drag-handle');
          if (nextDown) nextDown.focus();
        }
      });

      var visBtn = document.createElement("button");
      visBtn.type = "button";
      visBtn.className = "ml-vis-btn" + (entry.visible ? "" : " is-off");
      visBtn.title = entry.visible ? "非表示にする" : "表示する";
      visBtn.setAttribute("aria-pressed", entry.visible ? "true" : "false");
      visBtn.setAttribute("aria-label", layerTitleText + (entry.visible ? "を非表示" : "を表示"));

      var toggleVisibility = function () {
        entry.visible = !entry.visible;
        applyEntryVisibility(entry);
        if (entry.kind === "geojson_tile" && entry.visible) {
          updateGeojsonTileLayer(entry);
        }
        updateAttribution();
        updateLegendPanel();
        renderSelectedPanel();
      };
      visBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        toggleVisibility();
      });

      var title = document.createElement("div");
      title.className = "ml-selected-title";
      title.textContent = layerTitleText;
      title.addEventListener("pointerdown", function (e) {
        startDragReorder(e, idx, li);
      });
      title.addEventListener("click", function (e) {
        if (suppressNextClick) {
          e.preventDefault();
          return;
        }
        toggleVisibility();
      });

      var removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "ml-remove-btn";
      removeBtn.title = "選択を解除";
      removeBtn.setAttribute("aria-label", layerTitleText + "の選択を解除");
      removeBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        removeLayerEntry(entry);
      });

      mainRow.appendChild(dragHandle);
      mainRow.appendChild(title);
      mainRow.appendChild(removeBtn);

      // 下段: 表示切替 + 透過率（現在値表示） + i
      var actionsRow = document.createElement("div");
      actionsRow.className = "ml-selected-actions";

      var opacityBtn = document.createElement("button");
      opacityBtn.type = "button";
      opacityBtn.className = "ml-action-pill opacity_btn";
      opacityBtn.title = "透過率を変更できます";
      opacityBtn.setAttribute("aria-haspopup", "dialog");
      opacityBtn.setAttribute("aria-label", layerTitleText + "の透過率を変更");
      opacityBtn.textContent = transparency > 0 ? "透過 " + transparency + "%" : "透過率";
      opacityBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleOpacityWindow(entry, li);
      });

      var infoBtn = document.createElement("button");
      infoBtn.type = "button";
      infoBtn.className = "ml-action-pill ml-info-btn";
      infoBtn.title = "解説を表示します";
      infoBtn.setAttribute("aria-label", layerTitleText + "の解説を表示");
      infoBtn.innerHTML = '<span class="ml-info-badge" aria-hidden="true">i</span>';
      infoBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        openInfoModal(entry.def);
      });

      actionsRow.appendChild(visBtn);
      actionsRow.appendChild(opacityBtn);
      actionsRow.appendChild(infoBtn);

      li.appendChild(mainRow);
      li.appendChild(actionsRow);
      ul.appendChild(li);
    });
  }

  function clearDragHighlights() {
    document.querySelectorAll("#selectedLayerList li").forEach(function (el) {
      el.classList.remove("is-dragging", "drag-over-top", "drag-over-bottom");
    });
  }

  function startDragReorder(e, fromIndex, li) {
    if (activeLayers.length < 2) return;
    if (e.button && e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest(".ml-drag-handle")) {
      e.preventDefault();
    }
    dragState = {
      pointerId: e.pointerId,
      fromIndex: fromIndex,
      targetIndex: fromIndex,
      insertAfter: false,
      startX: e.clientX,
      startY: e.clientY,
      li: li,
      dragging: false
    };
  }

  document.addEventListener("pointermove", function (e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    if (!dragState.dragging) {
      if (Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) < 5) {
        return;
      }
      dragState.dragging = true;
      dragState.li.classList.add("is-dragging");
      closeOpacityWindow();
    }

    var items = Array.prototype.slice.call(document.querySelectorAll("#selectedLayerList li[data-index]"));
    items.forEach(function (el) {
      el.classList.remove("drag-over-top", "drag-over-bottom");
    });

    var bestIdx = dragState.fromIndex;
    var insertAfter = false;
    for (var i = 0; i < items.length; i++) {
      var rect = items[i].getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        bestIdx = i;
        insertAfter = e.clientY > rect.top + rect.height / 2;
        break;
      }
      if (i === 0 && e.clientY < rect.top) {
        bestIdx = 0;
        insertAfter = false;
        break;
      }
      if (i === items.length - 1 && e.clientY > rect.bottom) {
        bestIdx = items.length - 1;
        insertAfter = true;
      }
    }

    dragState.targetIndex = bestIdx;
    dragState.insertAfter = insertAfter;
    if (bestIdx !== dragState.fromIndex && items[bestIdx]) {
      items[bestIdx].classList.add(insertAfter ? "drag-over-bottom" : "drag-over-top");
    }
  });

  function endDragReorder(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    var state = dragState;
    dragState = null;
    if (!state.dragging) return;

    var fromIdx = state.fromIndex;
    var toIdx = state.targetIndex + (state.insertAfter ? 1 : 0);
    if (fromIdx < toIdx) toIdx -= 1;
    toIdx = Math.max(0, Math.min(activeLayers.length - 1, toIdx));
    clearDragHighlights();

    suppressNextClick = true;
    setTimeout(function () { suppressNextClick = false; }, 0);
    moveLayerIndex(fromIdx, toIdx);
  }

  document.addEventListener("pointerup", endDragReorder);
  document.addEventListener("pointercancel", endDragReorder);

  /* ------------------------------------------------------------------
   * layers_txt/S_layers0.txt 読み込み & ツリーUI
   * ------------------------------------------------------------------ */
  function resolveLayerTxtUrl(baseUrl, src) {
    if (/^https?:\/\//i.test(src)) return src;
    var baseDir = baseUrl.replace(/[^/]*$/, "");
    var clean = src.replace(/^\.\//, "");
    return baseDir + clean;
  }

  function registerLayerDefs(items) {
    if (!Array.isArray(items)) return;
    items.forEach(function (it) {
      if (!it) return;
      if (it.id && it.type === "Layer" && !layerRegistryById[it.id]) {
        layerRegistryById[it.id] = it;
      }
      if (Array.isArray(it.entries)) {
        registerLayerDefs(it.entries);
      }
    });
  }

  function syncTreeActiveStates() {
    var activeKeys = Object.create(null);
    activeLayers.forEach(function (l) {
      activeKeys[l.key] = true;
    });
    Object.keys(layerButtonsByKey).forEach(function (k) {
      var isActive = !!activeKeys[k];
      layerButtonsByKey[k].classList.toggle("view", isActive);
      layerButtonsByKey[k].setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  }

  function buildTreeList(items, baseUrl) {
    var ul = document.createElement("ul");
    ul.className = "layertreedialog_ul";
    if (!Array.isArray(items)) return ul;

    items.forEach(function (it) {
      if (!it) return;
      var li = document.createElement("li");

      if (it.type === "LayerGroup") {
        li.className = "ml-tree-group";
        var folderA = document.createElement("a");
        folderA.href = "javascript:void(0);";
        folderA.className = "folder";
        folderA.setAttribute("role", "button");
        folderA.setAttribute("aria-expanded", "false");

        var folderTitle = document.createElement("div");
        folderTitle.className = "title";
        folderTitle.textContent = stripHtml(it.title || "グループ");

        folderA.appendChild(folderTitle);
        li.appendChild(folderA);

        var childWrap = document.createElement("div");
        childWrap.className = "ml-tree-group-children";
        li.appendChild(childWrap);

        var loaded = !it.src;
        if (loaded && Array.isArray(it.entries)) {
          childWrap.appendChild(buildTreeList(it.entries, baseUrl));
        }

        folderA.addEventListener("click", function () {
          var willOpen = !li.classList.contains("is-open");
          li.classList.toggle("is-open", willOpen);
          folderA.setAttribute("aria-expanded", willOpen ? "true" : "false");
          if (willOpen && !loaded && it.src) {
            loaded = true;
            var targetUrl = resolveLayerTxtUrl(baseUrl, it.src);
            childWrap.innerHTML = '<div class="ml-panel-status">読み込み中...</div>';
            fetchJson(targetUrl)
              .then(function (json) {
                var list = Array.isArray(json) ? json : (json.layers || []);
                registerLayerDefs(list);
                childWrap.innerHTML = "";
                childWrap.appendChild(buildTreeList(list, targetUrl));
                syncTreeActiveStates();
              })
              .catch(function (err) {
                console.error("Failed to load nested layers_txt:", targetUrl, err);
                childWrap.innerHTML = '<div class="ml-panel-status">読み込みに失敗しました</div>';
                loaded = false;
              });
          }
        });
      } else if (it.type === "Layer") {
        var treeLayerTitle = stripHtml(it.title || it.id || "レイヤー");
        li.setAttribute("data-title", stripHtml(it.title || "").toLowerCase());

        var kind = getLayerKind(it);
        var key = getLayerKey(it);

        var lBtn = document.createElement("a");
        lBtn.href = "javascript:void(0);";
        lBtn.className = "item" + (kind === "unsupported" ? " is-unsupported" : "");
        lBtn.setAttribute("role", "button");
        lBtn.setAttribute("aria-pressed", "false");
        var lTitle = document.createElement("div");
        lTitle.className = "title withinfo";
        lTitle.textContent = treeLayerTitle;
        lBtn.appendChild(lTitle);
        if (kind === "unsupported") {
          lBtn.title = "この形式は現在 MapLibre 版では未対応です";
        }
        lBtn.addEventListener("click", function () {
          addLayerFromDef(it);
        });
        layerButtonsByKey[key] = lBtn;

        var infoBtn = document.createElement("span");
        infoBtn.className = "description_btn";
        infoBtn.title = "情報を表示します。";
        infoBtn.setAttribute("role", "button");
        infoBtn.setAttribute("tabindex", "0");
        infoBtn.setAttribute("aria-label", treeLayerTitle + "の解説を表示");
        infoBtn.textContent = "i";
        var openTreeInfo = function (e) {
          e.stopPropagation();
          openInfoModal(it);
        };
        infoBtn.addEventListener("click", openTreeInfo);
        bindKeyActivate(infoBtn, openTreeInfo);

        li.appendChild(infoBtn);
        li.appendChild(lBtn);
      }

      ul.appendChild(li);
    });

    return ul;
  }

  function applyLayerTreeFilter(keyword) {
    var kw = String(keyword || "").trim().toLowerCase();
    var container = document.getElementById("layerTreeContainer");
    if (!container) return;

    container.querySelectorAll("li[data-title]").forEach(function (li) {
      if (!kw) {
        li.style.display = "";
      } else {
        var match = (li.getAttribute("data-title") || "").indexOf(kw) !== -1;
        li.style.display = match ? "" : "none";
      }
    });

    var groups = Array.prototype.slice.call(container.querySelectorAll(".ml-tree-group")).reverse();
    groups.forEach(function (g) {
      if (!kw) {
        g.style.display = "";
        return;
      }
      var hasVisible = false;
      var subItems = g.querySelectorAll("li[data-title]");
      for (var i = 0; i < subItems.length; i++) {
        if (subItems[i].style.display !== "none") {
          hasVisible = true;
          break;
        }
      }
      g.style.display = hasVisible ? "" : "none";
      if (hasVisible) {
        g.classList.add("is-open");
        var folderLink = g.querySelector("a.folder");
        if (folderLink) folderLink.setAttribute("aria-expanded", "true");
      }
    });
  }

  function loadRootLayersTxt() {
    var layersIndexUrl = (typeof CONFIG !== "undefined" && CONFIG.layersURL) || "./layers_txt/layers.txt";
    var container = document.getElementById("layerTreeContainer");
    fetchJson(layersIndexUrl)
      .then(function (json) {
        if (Array.isArray(json) && json.length > 0 && json[0] && json[0].url) {
          return Promise.all(json.map(function (entry) {
            var entryUrl = resolveLayerTxtUrl(layersIndexUrl, entry.url);
            return fetchJson(entryUrl).then(function (subJson) {
              var subList = Array.isArray(subJson) ? subJson : (subJson.layers || []);
              return { list: subList, baseUrl: entryUrl };
            });
          }));
        }
        var list = Array.isArray(json) ? json : (json.layers || []);
        return [{ list: list, baseUrl: layersIndexUrl }];
      })
      .then(function (groups) {
        if (container) container.innerHTML = "";
        groups.forEach(function (g) {
          registerLayerDefs(g.list);
          if (container) {
            container.appendChild(buildTreeList(g.list, g.baseUrl));
          }
        });
        syncTreeActiveStates();

        if (initialLayerIds.length > 0) {
          initialLayerIds.slice().reverse().forEach(function (id) {
            if (layerRegistryById[id]) {
              addLayerFromDef(layerRegistryById[id], { silent: true });
            }
          });
        }
      })
      .catch(function (err) {
        console.error("Failed to load layers_txt:", err);
        if (container) {
          container.innerHTML = '<div class="ml-panel-status">レイヤー一覧の読み込みに失敗しました</div>';
        }
      });
  }

  /* ------------------------------------------------------------------
   * 凡例パネル（既存 .seismaps-legend-panel 流用）
   * ------------------------------------------------------------------ */
  var LEGEND_IMAGE_EXT_RE = /\.(svg|png|jpe?g|gif|webp)$/i;

  function isImageLegendUrl(url) {
    var clean = String(url || "").split("?")[0].split("#")[0];
    return LEGEND_IMAGE_EXT_RE.test(clean);
  }

  function getActiveLegendGroups() {
    var groups = [];
    var byUrl = Object.create(null);
    activeLayers.forEach(function (entry) {
      if (!entry.visible) return;
      var url = typeof entry.def.legendUrl === "string" ? entry.def.legendUrl.trim() : "";
      if (!url) return;
      var title = stripHtml(entry.def.title || entry.def.id || "レイヤー");
      if (byUrl[url]) {
        if (byUrl[url].titles.indexOf(title) === -1) {
          byUrl[url].titles.push(title);
        }
      } else {
        var g = { url: url, isImage: isImageLegendUrl(url), titles: [title] };
        byUrl[url] = g;
        groups.push(g);
      }
    });
    return groups;
  }

  function updateLegendPanel() {
    var panel = document.getElementById("seismapsLegendPanel");
    var body = document.getElementById("seismapsLegendBody");
    var countEl = document.getElementById("seismapsLegendCount");
    if (!panel || !body || !countEl) return;

    var groups = getActiveLegendGroups();
    if (groups.length === 0) {
      panel.hidden = true;
      return;
    }

    panel.hidden = false;
    countEl.textContent = String(groups.length);
    body.innerHTML = "";

    groups.forEach(function (g) {
      var item = document.createElement("section");
      item.className = "seismaps-legend-item";

      var title = document.createElement("div");
      title.className = "seismaps-legend-item-title";
      title.textContent = g.titles.join(" / ");
      title.title = g.titles.join(" / ");
      item.appendChild(title);

      var link = document.createElement("a");
      link.href = g.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";

      if (g.isImage) {
        link.className = "seismaps-legend-image-link";
        var img = document.createElement("img");
        img.className = "seismaps-legend-image";
        img.src = g.url;
        img.alt = g.titles.join(" / ") + " 凡例";
        link.appendChild(img);
      } else {
        link.className = "seismaps-legend-text-link";
        link.textContent = "凡例を開く";
      }

      item.appendChild(link);
      body.appendChild(item);
    });
  }

  /* ------------------------------------------------------------------
   * クリックポップアップ
   * ------------------------------------------------------------------ */
  function buildSafeValueNode(val) {
    var str = String(val == null ? "" : val);
    var anchorMatch = str.match(/^\s*<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*$/i);
    if (anchorMatch) {
      var href = anchorMatch[1];
      if (/^https?:\/\//i.test(href)) {
        var a = document.createElement("a");
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = stripHtml(anchorMatch[2]) || "詳細";
        return a;
      }
    }
    if (/^https?:\/\/\S+$/i.test(str.trim())) {
      var link = document.createElement("a");
      link.href = str.trim();
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = str.trim();
      return link;
    }
    var span = document.createElement("span");
    span.textContent = str;
    return span;
  }

  function buildPopupElement(props) {
    var wrap = document.createElement("div");
    if (!props) return wrap;

    if (props.name) {
      var h = document.createElement("div");
      h.className = "popup-title";
      h.textContent = String(props.name);
      wrap.appendChild(h);
    }

    var table = document.createElement("table");
    table.className = "popup-table";
    var tbody = document.createElement("tbody");
    var rowCount = 0;

    Object.keys(props).forEach(function (key) {
      if (!key || key === "name" || key.charAt(0) === "_") return;
      var val = props[key];
      if (val === null || val === undefined || val === "") return;
      var tr = document.createElement("tr");
      var tdKey = document.createElement("td");
      tdKey.textContent = key;
      var tdVal = document.createElement("td");
      tdVal.appendChild(buildSafeValueNode(val));
      tr.appendChild(tdKey);
      tr.appendChild(tdVal);
      tbody.appendChild(tr);
      rowCount += 1;
    });

    if (rowCount > 0) {
      table.appendChild(tbody);
      wrap.appendChild(table);
    }
    return wrap;
  }

  var toolClickInterceptor = null;
  var toolEscapeHook = null;

  map.on("click", function (e) {
    if (typeof toolClickInterceptor === "function" && toolClickInterceptor(e.lngLat, e)) {
      return;
    }
    var layers = [];
    activeLayers.forEach(function (entry) {
      if (!entry.visible) return;
      entry.interactiveLayerIds.forEach(function (id) {
        if (map.getLayer(id)) layers.push(id);
      });
    });
    if (layers.length === 0) return;

    var features = map.queryRenderedFeatures(e.point, { layers: layers });
    if (!features || features.length === 0) return;

    var topFeature = features[0];
    var content = buildPopupElement(topFeature.properties);
    if (!content.hasChildNodes()) return;

    new maplibregl.Popup({ maxWidth: "360px" })
      .setLngLat(e.lngLat)
      .setDOMContent(content)
      .addTo(map);
  });

  map.on("mousemove", function (e) {
    if (window.SEISMAPS_TOOLS && window.SEISMAPS_TOOLS.isInteractive && window.SEISMAPS_TOOLS.isInteractive()) {
      map.getCanvas().style.cursor = "crosshair";
      return;
    }
    var layers = [];
    activeLayers.forEach(function (entry) {
      if (!entry.visible) return;
      entry.interactiveLayerIds.forEach(function (id) {
        if (map.getLayer(id)) layers.push(id);
      });
    });
    if (layers.length === 0) {
      map.getCanvas().style.cursor = "";
      return;
    }
    var hit = map.queryRenderedFeatures(e.point, { layers: layers });
    map.getCanvas().style.cursor = hit && hit.length > 0 ? "pointer" : "";
  });

  /* ------------------------------------------------------------------
   * 地名検索（地理院住所検索 API + 緯度経度直接入力）
   * ------------------------------------------------------------------ */
  function moveToSearchResult(lng, lat, label) {
    map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 11) });
    if (searchMarker) searchMarker.remove();
    searchMarker = new maplibregl.Marker({ color: "#d32f2f" })
      .setLngLat([lng, lat])
      .setPopup(new maplibregl.Popup({ offset: 24 }).setText(label || ""))
      .addTo(map);
  }

  function handleSearch(raw) {
    var q = String(raw || "").trim();
    var resBox = document.getElementById("searchResults");
    if (!q || !resBox) return;

    var coordMatch = q.match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
    if (coordMatch) {
      var lat = Number(coordMatch[1]);
      var lng = Number(coordMatch[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        resBox.style.display = "none";
        moveToSearchResult(lng, lat, lat.toFixed(4) + ", " + lng.toFixed(4));
        return;
      }
    }

    resBox.innerHTML = '<div class="ml-search-result-item">検索中...</div>';
    resBox.style.display = "block";

    var searchUrl = (typeof CONFIG !== "undefined" && CONFIG.SERVERAPI && CONFIG.SERVERAPI.CHIMEI_SEARCH) ||
      "https://msearch.gsi.go.jp/address-search/AddressSearch";
    fetchJson(searchUrl + "?q=" + encodeURIComponent(q))
      .then(function (items) {
        resBox.innerHTML = "";
        if (!Array.isArray(items) || items.length === 0) {
          resBox.innerHTML = '<div class="ml-search-result-item">該当する場所が見つかりません</div>';
          return;
        }
        items.slice(0, 15).forEach(function (it) {
          var coords = it.geometry && it.geometry.coordinates;
          if (!coords || coords.length < 2) return;
          var title = (it.properties && it.properties.title) || q;
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "ml-search-result-item";
          btn.textContent = title;
          btn.addEventListener("click", function () {
            resBox.style.display = "none";
            moveToSearchResult(Number(coords[0]), Number(coords[1]), title);
          });
          resBox.appendChild(btn);
        });
      })
      .catch(function () {
        resBox.innerHTML = '<div class="ml-search-result-item">検索に失敗しました</div>';
      });
  }

  /* ------------------------------------------------------------------
   * ダイアログ（解説・印刷・設定）
   * ------------------------------------------------------------------ */
  var MODAL_IDS = ["printModal", "settingModal", "infoModal", "danmenModal", "toukyokenModal", "houilineModal", "outsideTileModal"];
  var lastFocusedBeforeDialog = null;

  function isAnyDialogOpen() {
    return MODAL_IDS.some(function (id) {
      var el = document.getElementById(id);
      return el && el.style.display !== "none";
    });
  }

  function updateDialogBackdrop() {
    var backdrop = document.getElementById("dialogBackdrop");
    if (backdrop) {
      backdrop.style.display = isAnyDialogOpen() ? "block" : "none";
    }
  }

  function openDialog(id) {
    var el = document.getElementById(id);
    if (!el) return;
    if (!isAnyDialogOpen() && document.activeElement instanceof HTMLElement) {
      lastFocusedBeforeDialog = document.activeElement;
    }
    el.style.display = "block";
    updateDialogBackdrop();
    var firstFocusable = el.querySelector(
      "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex='0']"
    );
    if (firstFocusable) firstFocusable.focus();
  }

  function closeDialog(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.style.display = "none";
    updateDialogBackdrop();
    if (!isAnyDialogOpen() && lastFocusedBeforeDialog && typeof lastFocusedBeforeDialog.focus === "function") {
      lastFocusedBeforeDialog.focus();
      lastFocusedBeforeDialog = null;
    }
  }

  function closeAllDialogs() {
    var hadOpen = isAnyDialogOpen();
    MODAL_IDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.style.display = "none";
    });
    updateDialogBackdrop();
    if (hadOpen && lastFocusedBeforeDialog && typeof lastFocusedBeforeDialog.focus === "function") {
      lastFocusedBeforeDialog.focus();
      lastFocusedBeforeDialog = null;
    }
  }

  function openInfoModal(def) {
    var titleEl = document.getElementById("infoModalTitle");
    var bodyEl = document.getElementById("infoModalBody");
    if (!titleEl || !bodyEl) return;

    titleEl.textContent = stripHtml(def.title || def.id || "解説");
    if (def.html) {
      bodyEl.innerHTML = def.html;
    } else {
      bodyEl.textContent = "解説情報はありません。";
    }
    if (def.attribution) {
      var div = document.createElement("div");
      div.style.marginTop = "10px";
      div.style.paddingTop = "8px";
      div.style.borderTop = "1px solid #ddd";
      div.innerHTML = "<strong>出典：</strong>" + def.attribution;
      bodyEl.appendChild(div);
    }
    openDialog("infoModal");
  }

  function preparePrintContent() {
    var titleInput = document.getElementById("printTitleInput");
    var includeLegend = document.getElementById("printIncludeLegend");
    var titleOut = document.getElementById("printTitleOutput");
    var metaOut = document.getElementById("printMetaOutput");
    var legendOut = document.getElementById("printLegendArea");
    var attribOut = document.getElementById("printAttribution");

    if (titleOut) titleOut.textContent = (titleInput && titleInput.value) || "地震学地図";
    var c = map.getCenter();
    if (metaOut) {
      metaOut.textContent =
        "中心: " + c.lat.toFixed(4) + ", " + c.lng.toFixed(4) +
        " / ZL " + map.getZoom().toFixed(1) +
        " / 出力: " + formatJst(Date.now());
    }
    if (legendOut) legendOut.innerHTML = "";
    if (attribOut) attribOut.innerHTML = "";

    if (includeLegend && includeLegend.checked) {
      if (legendOut) {
        getActiveLegendGroups().forEach(function (g) {
          if (!g.isImage) return;
          var box = document.createElement("div");
          box.className = "print-legend-item";
          var t = document.createElement("div");
          t.textContent = g.titles.join(" / ");
          var img = document.createElement("img");
          img.src = g.url;
          box.appendChild(t);
          box.appendChild(img);
          legendOut.appendChild(box);
        });
      }
      var statusAttrib = document.getElementById("statusAttrib");
      if (attribOut && statusAttrib) {
        attribOut.innerHTML = "出典: " + statusAttrib.innerHTML;
      }
    }
  }

  function exportMapPng() {
    try {
      var canvas = map.getCanvas();
      var dataUrl = canvas.toDataURL("image/png");
      var a = document.createElement("a");
      a.href = dataUrl;
      a.download = "seismaps_" + Date.now() + ".png";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast("PNG 画像を保存しました");
    } catch (err) {
      console.error("PNG export failed:", err);
      showToast("外部タイルの制限により PNG 保存に失敗しました（印刷機能をお試しください）", 3500);
    }
  }

  /* ------------------------------------------------------------------
   * UI イベント配線
   * ------------------------------------------------------------------ */
  var mapMenuOpenBtn = document.getElementById("mapMenuOpenBtn");
  if (mapMenuOpenBtn) {
    mapMenuOpenBtn.addEventListener("click", function () {
      setMapMenuOpen(true, { restoreFocus: true });
    });
  }

  var mapMenuCloseBtn = document.getElementById("mapMenuCloseBtn");
  if (mapMenuCloseBtn) {
    mapMenuCloseBtn.addEventListener("click", function () {
      setMapMenuOpen(false, { restoreFocus: true });
    });
  }

  var dialogBackdrop = document.getElementById("dialogBackdrop");
  if (dialogBackdrop) {
    dialogBackdrop.addEventListener("click", closeAllDialogs);
  }

  var resetViewBtn = document.getElementById("resetViewBtn");
  if (resetViewBtn) {
    resetViewBtn.addEventListener("click", function () {
      clearAllLayers();
      setBasemap(DEFAULT_BASEMAP_ID);
      map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM });
      showToast("初期表示に戻しました");
    });
  }

  document.querySelectorAll("[data-close-modal]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      closeDialog(btn.getAttribute("data-close-modal"));
    });
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeOpacityWindow();
      closeAllDialogs();
      var sr = document.getElementById("searchResults");
      if (sr) sr.style.display = "none";
      if (typeof toolEscapeHook === "function") toolEscapeHook();
    }
  });

  var showingScrollFrame = document.querySelector("#showingMapListPanel .gsi-showingmaplist-scrollframe");
  if (showingScrollFrame) {
    showingScrollFrame.addEventListener("scroll", closeOpacityWindow, { passive: true });
  }

  var searchForm = document.getElementById("search_f");
  if (searchForm) {
    searchForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var input = document.getElementById("query");
      handleSearch(input ? input.value : "");
    });
  }

  var searchIconBtn = document.getElementById("searchIconBtn");
  if (searchIconBtn) {
    searchIconBtn.addEventListener("click", function () {
      var input = document.getElementById("query");
      handleSearch(input ? input.value : "");
    });
  }

  document.addEventListener("click", function (e) {
    var sr = document.getElementById("searchResults");
    if (sr && sr.style.display !== "none" && !e.target.closest("#search_f")) {
      sr.style.display = "none";
    }
  });

  var layerSearchInput = document.getElementById("layerSearchInput");
  if (layerSearchInput) {
    layerSearchInput.addEventListener("input", function () {
      applyLayerTreeFilter(layerSearchInput.value);
    });
  }

  var clearAllBtn = document.getElementById("clearAllLayersBtn");
  if (clearAllBtn) {
    clearAllBtn.addEventListener("click", clearAllLayers);
  }

  var shareBtn = document.getElementById("shareBtn");
  if (shareBtn) {
    shareBtn.addEventListener("click", function () {
      var shareUrl = location.href;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl)
          .then(function () { showToast("現在の表示 URL をコピーしました"); })
          .catch(function () { prompt("共有URL:", shareUrl); });
      } else {
        prompt("共有URL:", shareUrl);
      }
    });
  }

  var printBtn = document.getElementById("printBtn");
  if (printBtn) {
    printBtn.addEventListener("click", function () {
      openDialog("printModal");
    });
  }

  var settingBtn = document.getElementById("settingBtn");
  if (settingBtn) {
    settingBtn.addEventListener("click", function () {
      openDialog("settingModal");
    });
  }

  var settingCenterCross = document.getElementById("settingCenterCross");
  if (settingCenterCross) {
    settingCenterCross.addEventListener("change", function () {
      var cc = document.getElementById("centerCross");
      if (cc) cc.style.display = settingCenterCross.checked ? "block" : "none";
    });
  }

  var settingZoomGuide = document.getElementById("settingZoomGuide");
  var zoomGuideChk = document.getElementById("zoomGuideCheckbox");

  function syncZoomGuideSetting(enabled) {
    zoomGuideDisabled = !enabled;
    if (settingZoomGuide) settingZoomGuide.checked = enabled;
    if (zoomGuideChk) zoomGuideChk.checked = !enabled;
    if (zoomGuideDisabled) {
      var panel = document.getElementById("zoomGuidePanel");
      if (panel) panel.style.display = "none";
    }
  }

  if (settingZoomGuide) {
    settingZoomGuide.addEventListener("change", function () {
      syncZoomGuideSetting(settingZoomGuide.checked);
    });
  }

  if (zoomGuideChk) {
    zoomGuideChk.addEventListener("change", function () {
      syncZoomGuideSetting(!zoomGuideChk.checked);
    });
  }

  var doPrintBtn = document.getElementById("doPrintBtn");
  if (doPrintBtn) {
    doPrintBtn.addEventListener("click", function () {
      closeDialog("printModal");
      preparePrintContent();
      setTimeout(function () {
        map.resize();
        window.print();
        setTimeout(function () { map.resize(); }, 200);
      }, 150);
    });
  }

  var doPngExportBtn = document.getElementById("doPngExportBtn");
  if (doPngExportBtn) {
    doPngExportBtn.addEventListener("click", exportMapPng);
  }

  var legendToggle = document.getElementById("seismapsLegendToggle");
  if (legendToggle) {
    legendToggle.addEventListener("click", function () {
      legendCollapsed = !legendCollapsed;
      var panel = document.getElementById("seismapsLegendPanel");
      var body = document.getElementById("seismapsLegendBody");
      if (panel) panel.classList.toggle("is-collapsed", legendCollapsed);
      if (body) body.hidden = legendCollapsed;
      legendToggle.setAttribute("aria-expanded", legendCollapsed ? "false" : "true");
    });
  }

  /* ------------------------------------------------------------------
   * 外部ツールモジュール連携ブリッジ (js/maplibre_tools.js)
   * ------------------------------------------------------------------ */
  window.SEISMAPS_ML = {
    map: map,
    BASEMAPS: BASEMAPS,
    getActiveLayers: function () { return activeLayers; },
    getCurrentBasemapId: function () { return currentBasemapId; },
    addLayerFromDef: addLayerFromDef,
    openDialog: openDialog,
    closeDialog: closeDialog,
    closeAllDialogs: closeAllDialogs,
    openInfoModal: openInfoModal,
    showToast: showToast,
    getModalIds: function () { return MODAL_IDS.slice(); },
    setMapClickInterceptor: function (fn) { toolClickInterceptor = fn; },
    setEscapeHook: function (fn) { toolEscapeHook = fn; }
  };

  /* ------------------------------------------------------------------
   * 初期化
   * ------------------------------------------------------------------ */
  function loadBaseLayersTxt() {
    var baseUrls = (typeof CONFIG !== "undefined" && Array.isArray(CONFIG.layerBase)) ? CONFIG.layerBase : [];
    if (baseUrls.length === 0) return;
    Promise.all(baseUrls.map(function (u) {
      return fetchJson(u).catch(function () { return null; });
    })).then(function (results) {
      var list = [];
      results.forEach(function (json) {
        if (!json) return;
        var items = Array.isArray(json) ? json : (json.layers || []);
        items.forEach(function (it) {
          if (it && it.type === "Layer" && it.url) list.push(it);
        });
      });
      if (list.length > 0) {
        var next = list.map(normalizeBasemapDef);
        BASEMAPS.length = 0;
        Array.prototype.push.apply(BASEMAPS, next);
        renderBasemapPanel();
      }
    });
  }

  renderBasemapPanel();
  loadBaseLayersTxt();
  updateStatusBar();
  updateAttribution();
  renderSelectedPanel();

  map.on("load", function () {
    loadRootLayersTxt();
  });
})();
