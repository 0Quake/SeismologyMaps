(function () {
  "use strict";

  var bridge = window.SEISMAPS_ML;
  if (!bridge || !bridge.map) {
    console.warn("SEISMAPS_ML bridge not available; tools skipped.");
    return;
  }

  var map = bridge.map;
  var BASEMAPS = bridge.BASEMAPS || [];
  var showToast = bridge.showToast;
  var openDialog = bridge.openDialog;
  var closeDialog = bridge.closeDialog;
  var openInfoModal = bridge.openInfoModal;

  /* ------------------------------------------------------------------
   * 1. WGS84 Vincenty 測地線エンジン (Leaflet.Geodesic.js / Upstream 移植)
   * ------------------------------------------------------------------ */
  var WGS84 = {
    a: 6378137,
    b: 6356752.314245,
    f: 1 / 298.257223563
  };

  function toRad(d) { return (d * Math.PI) / 180; }
  function toDeg(r) { return (r * 180) / Math.PI; }

  function vincentyDirect(lat1Deg, lon1Deg, brngDeg, s) {
    var a = WGS84.a, b = WGS84.b, f = WGS84.f;
    var phi1 = toRad(lat1Deg);
    var lambda1 = toRad(lon1Deg);
    var alpha1 = toRad(brngDeg);
    var sinAlpha1 = Math.sin(alpha1);
    var cosAlpha1 = Math.cos(alpha1);

    var tanU1 = (1 - f) * Math.tan(phi1);
    var cosU1 = 1 / Math.sqrt(1 + tanU1 * tanU1);
    var sinU1 = tanU1 * cosU1;
    var sigma1 = Math.atan2(tanU1, cosAlpha1);
    var sinAlpha = cosU1 * sinAlpha1;
    var cosSqAlpha = 1 - sinAlpha * sinAlpha;
    var uSq = (cosSqAlpha * (a * a - b * b)) / (b * b);
    var A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
    var B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));

    var sigma = s / (b * A);
    var sigmaP, sinSigma, cosSigma, cos2SigmaM, deltaSigma;
    var iter = 0;
    do {
      cos2SigmaM = Math.cos(2 * sigma1 + sigma);
      sinSigma = Math.sin(sigma);
      cosSigma = Math.cos(sigma);
      deltaSigma = B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
        (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
      sigmaP = sigma;
      sigma = s / (b * A) + deltaSigma;
      iter += 1;
    } while (Math.abs(sigma - sigmaP) > 1e-12 && iter < 200);

    var tmp = sinU1 * sinSigma - cosU1 * cosSigma * cosAlpha1;
    var phi2 = Math.atan2(sinU1 * cosSigma + cosU1 * sinSigma * cosAlpha1,
      (1 - f) * Math.sqrt(sinAlpha * sinAlpha + tmp * tmp));
    var lambda = Math.atan2(sinSigma * sinAlpha1, cosU1 * cosSigma - sinU1 * sinSigma * cosAlpha1);
    var C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
    var L = lambda - (1 - C) * f * sinAlpha *
      (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    var lambda2 = lambda1 + L;
    var revAz = Math.atan2(sinAlpha, -tmp);
    return {
      lat: toDeg(phi2),
      lng: toDeg(lambda2),
      finalBearing: (toDeg(revAz) + 360) % 360
    };
  }

  function vincentyInverse(lat1Deg, lon1Deg, lat2Deg, lon2Deg) {
    if (Math.abs(lat1Deg - lat2Deg) < 1e-12 && Math.abs(lon1Deg - lon2Deg) < 1e-12) {
      return { distance: 0, initialBearing: 0, finalBearing: 0 };
    }
    var a = WGS84.a, b = WGS84.b, f = WGS84.f;
    var phi1 = toRad(lat1Deg), phi2 = toRad(lat2Deg);
    var L = toRad(lon2Deg - lon1Deg);
    var U1 = Math.atan((1 - f) * Math.tan(phi1));
    var U2 = Math.atan((1 - f) * Math.tan(phi2));
    var sinU1 = Math.sin(U1), cosU1 = Math.cos(U1);
    var sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);
    var lambda = L, lambdaP, iter = 0;
    var sinLambda, cosLambda, sinSigma, cosSigma, sigma, sinAlpha, cosSqAlpha, cos2SigmaM, C;

    do {
      sinLambda = Math.sin(lambda);
      cosLambda = Math.cos(lambda);
      sinSigma = Math.sqrt(
        (cosU2 * sinLambda) * (cosU2 * sinLambda) +
        (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda) * (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda)
      );
      if (sinSigma === 0) return { distance: 0, initialBearing: 0, finalBearing: 0 };
      cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
      sigma = Math.atan2(sinSigma, cosSigma);
      sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
      cosSqAlpha = 1 - sinAlpha * sinAlpha;
      cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
      C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
      lambdaP = lambda;
      lambda = L + (1 - C) * f * sinAlpha *
        (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
      iter += 1;
    } while (Math.abs(lambda - lambdaP) > 1e-12 && iter < 200);

    if (iter >= 200) {
      // 対蹠点近傍は Haversine にフォールバック
      var dLat = phi2 - phi1, dLon = L;
      var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
      return { distance: 6371008.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)), initialBearing: 0, finalBearing: 0 };
    }

    var uSq = (cosSqAlpha * (a * a - b * b)) / (b * b);
    var A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
    var B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
    var deltaSigma = B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
      (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
    var s = b * A * (sigma - deltaSigma);
    var fwdAz = Math.atan2(cosU2 * Math.sin(lambda), cosU1 * sinU2 - sinU1 * cosU2 * Math.cos(lambda));
    var revAz = Math.atan2(cosU1 * Math.sin(lambda), -sinU1 * cosU2 + cosU1 * sinU2 * Math.cos(lambda));
    return {
      distance: s,
      initialBearing: (toDeg(fwdAz) + 360) % 360,
      finalBearing: (toDeg(revAz) + 360) % 360
    };
  }

  function geodesicDistanceTotal(coords) {
    var sum = 0;
    for (var i = 1; i < coords.length; i++) {
      sum += vincentyInverse(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]).distance;
    }
    return sum;
  }

  function geodesicAreaM2(coords) {
    if (coords.length < 3) return 0;
    // WGS84 正積球半径（GSI 準拠）
    var R = 6371007.2;
    var total = 0;
    for (var i = 0; i < coords.length; i++) {
      var p1 = coords[i];
      var p2 = coords[(i + 1) % coords.length];
      total += toRad(p2[0] - p1[0]) * (2 + Math.sin(toRad(p1[1])) + Math.sin(toRad(p2[1])));
    }
    return Math.abs((total * R * R) / 2);
  }

  function geodesicCircleRing(lng, lat, radiusM, steps) {
    var n = steps || 96;
    var ring = [];
    var prevLng = null;
    for (var i = 0; i <= n; i++) {
      var br = (360 * i) / n;
      var pt = vincentyDirect(lat, lng, br, radiusM);
      var pLng = pt.lng;
      // 日付変更線を跨ぐ際の線崩れを防ぐ連続経度補正
      if (prevLng !== null) {
        while (pLng - prevLng > 180) pLng -= 360;
        while (pLng - prevLng < -180) pLng += 360;
      }
      prevLng = pLng;
      ring.push([pLng, pt.lat]);
    }
    return ring;
  }

  function geodesicRayCoords(lng, lat, bearingDeg, maxDistM, segments) {
    var segs = segments || 48;
    var coords = [[lng, lat]];
    var prevLng = lng;
    for (var i = 1; i <= segs; i++) {
      var d = (maxDistM * i) / segs;
      var pt = vincentyDirect(lat, lng, bearingDeg, d);
      var pLng = pt.lng;
      while (pLng - prevLng > 180) pLng -= 360;
      while (pLng - prevLng < -180) pLng += 360;
      prevLng = pLng;
      coords.push([pLng, pt.lat]);
    }
    return coords;
  }

  function formatDist(m) {
    return m >= 1000 ? (m / 1000).toFixed(2) + " km" : m.toFixed(1) + " m";
  }

  function formatArea(m2) {
    return m2 >= 1e6 ? (m2 / 1e6).toFixed(3) + " km²" : m2.toFixed(1) + " m²";
  }

  function formatDms(deg) {
    var abs = Math.abs(deg);
    var d = Math.floor(abs);
    var mFloat = (abs - d) * 60;
    var m = Math.floor(mFloat);
    var s = ((mFloat - m) * 60).toFixed(2);
    return d + "°" + String(m).padStart(2, "0") + "′" + String(s).padStart(5, "0") + "″";
  }

  /* ------------------------------------------------------------------
   * 2. Upstream 標準地域メッシュ / 磁北線偏角ヘルパー (js/gsimaps.js + js/jiki.js)
   * ------------------------------------------------------------------ */
  function getMeshCodes(lat, lon) {
    var lat1 = Math.floor((lat * 60) / 40);
    var lat2 = (lat * 60) % 40;
    var lon1 = Math.floor(lon - 100);
    var lon2 = lon - 100 - lon1;

    var m2lat = Math.floor(lat2 / 5);
    var m2lon = Math.floor((lon2 * 60) / 7.5);
    var remLat2 = lat2 % 5;
    var remLon2 = (lon2 * 60) % 7.5;

    var m3lat = Math.floor((remLat2 * 60) / 30);
    var m3lon = Math.floor((remLon2 * 60) / 45);
    return {
      m1: "" + lat1 + lon1,
      m2: "" + lat1 + lon1 + m2lat + m2lon,
      m3: "" + lat1 + lon1 + m2lat + m2lon + m3lat + m3lon
    };
  }

  function isValidVariation(lat, lng) {
    return !(lat < 20 || lat > 46 || lng < 122 || lng > 154);
  }

  /* ------------------------------------------------------------------
   * 3. 汎用オーバーレイ・ダウンロード・KML/GPX変換
   * ------------------------------------------------------------------ */
  function ensureGeojsonOverlay(sourceId, fc, layerDefs) {
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, { type: "geojson", data: fc });
      layerDefs.forEach(function (ld) {
        if (!map.getLayer(ld.id)) map.addLayer(ld);
      });
    } else {
      map.getSource(sourceId).setData(fc);
    }
  }

  function removeGeojsonOverlay(sourceId, layerIds) {
    layerIds.forEach(function (id) {
      if (map.getLayer(id)) map.removeLayer(id);
    });
    if (map.getSource(sourceId)) map.removeSource(sourceId);
  }

  function clearMarkers(arr) {
    while (arr.length > 0) {
      var m = arr.pop();
      if (m && m.remove) m.remove();
    }
  }

  function createTextMarker(lngLat, text, className) {
    var el = document.createElement("div");
    el.className = "ml-map-label " + (className || "");
    el.textContent = text;
    return new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(lngLat).addTo(map);
  }

  function downloadBlob(content, filename, mime) {
    var blob = new Blob([content], { type: mime || "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 100);
  }

  function escapeXml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function featuresToKml(features, docName) {
    var body = features.map(function (f) {
      var g = f.geometry;
      if (!g) return "";
      var name = escapeXml((f.properties && (f.properties.name || f.properties.title)) || "");
      var geomXml = "";
      if (g.type === "Point") {
        geomXml = "<Point><coordinates>" + g.coordinates[0] + "," + g.coordinates[1] + ",0</coordinates></Point>";
      } else if (g.type === "LineString") {
        geomXml = "<LineString><tessellate>1</tessellate><coordinates>" +
          g.coordinates.map(function (c) { return c[0] + "," + c[1] + "," + (c[2] || 0); }).join(" ") +
          "</coordinates></LineString>";
      } else if (g.type === "Polygon" && g.coordinates[0]) {
        geomXml = "<Polygon><outerBoundaryIs><LinearRing><coordinates>" +
          g.coordinates[0].map(function (c) { return c[0] + "," + c[1] + ",0"; }).join(" ") +
          "</coordinates></LinearRing></outerBoundaryIs></Polygon>";
      }
      if (!geomXml) return "";
      return "<Placemark><name>" + name + "</name>" + geomXml + "</Placemark>";
    }).join("\n");
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' + escapeXml(docName || "SeisMaps") + '</name>\n' +
      body + "\n</Document></kml>";
  }

  /* ------------------------------------------------------------------
   * 4. GSI.ElevationLoader 移植（DEM PNG タイル直接デコード + API フォールバック）
   * ------------------------------------------------------------------ */
  var DEM_SOURCES = (typeof CONFIG !== "undefined" && Array.isArray(CONFIG.FOOTERDEMURLLIST) && CONFIG.FOOTERDEMURLLIST.length > 0)
    ? CONFIG.FOOTERDEMURLLIST.map(function (d) {
      return { title: d.title, url: d.url, zoom: d.maxzoom };
    })
    : [
      { title: "DEM1A", url: "https://cyberjapandata.gsi.go.jp/xyz/dem1a_png/{z}/{x}/{y}.png", zoom: 17 },
      { title: "DEM5A", url: "https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/{z}/{x}/{y}.png", zoom: 15 },
      { title: "DEM5B", url: "https://cyberjapandata.gsi.go.jp/xyz/dem5b_png/{z}/{x}/{y}.png", zoom: 15 },
      { title: "DEM5C", url: "https://cyberjapandata.gsi.go.jp/xyz/dem5c_png/{z}/{x}/{y}.png", zoom: 15 },
      { title: "DEM10B", url: "https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png", zoom: 14 },
      { title: "DEMGM", url: "https://cyberjapandata.gsi.go.jp/xyz/demgm_png/{z}/{x}/{y}.png", zoom: 8 }
    ];
  var demTileCache = new Map(); // key -> Promise<ImageData|null>
  var demCanvas = document.createElement("canvas");
  demCanvas.width = 256;
  demCanvas.height = 256;
  var demCtx = demCanvas.getContext("2d", { willReadFrequently: true });

  function latLngToTilePixel(lat, lng, z) {
    var n = Math.pow(2, z);
    var xFloat = ((lng + 180) / 360) * n * 256;
    var latRad = toRad(Math.max(-85.05112878, Math.min(85.05112878, lat)));
    var yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n * 256;
    return {
      x: Math.floor(xFloat / 256),
      y: Math.floor(yFloat / 256),
      px: Math.max(0, Math.min(255, Math.floor(xFloat) % 256)),
      py: Math.max(0, Math.min(255, Math.floor(yFloat) % 256))
    };
  }

  function loadDemTileData(src, x, y) {
    var key = src.title + "/" + src.zoom + "/" + x + "/" + y;
    if (demTileCache.has(key)) return demTileCache.get(key);
    var url = src.url.replace("{z}", src.zoom).replace("{x}", x).replace("{y}", y);
    var p = new Promise(function (resolve) {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          demCtx.clearRect(0, 0, 256, 256);
          demCtx.drawImage(img, 0, 0);
          resolve(demCtx.getImageData(0, 0, 256, 256));
        } catch (err) {
          resolve(null);
        }
      };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
    demTileCache.set(key, p);
    return p;
  }

  function decodeDemPixel(imgData, px, py) {
    if (!imgData) return null;
    var idx = (py * 256 + px) * 4;
    var r = imgData.data[idx];
    var g = imgData.data[idx + 1];
    var b = imgData.data[idx + 2];
    if (r === 128 && g === 0 && b === 0) return null;
    var d = r * 65536 + g * 256 + b;
    var h = d < 8388608 ? d : d - 16777216;
    return h === -8388608 ? null : h * 0.01;
  }

  function fetchElevationPoint(lat, lng) {
    var i = 0;
    function tryNext() {
      if (i >= DEM_SOURCES.length) {
        // 最終フォールバック: 地理院標高API
        var api = "https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon=" +
          lng.toFixed(6) + "&lat=" + lat.toFixed(6) + "&outtype=JSON";
        return fetch(api)
          .then(function (r) { return r.json(); })
          .then(function (j) {
            var e = Number(j && j.elevation);
            return isFinite(e) ? { elev: e, hsrc: (j && j.hsrc) || "API" } : { elev: null, hsrc: "—" };
          })
          .catch(function () { return { elev: null, hsrc: "—" }; });
      }
      var src = DEM_SOURCES[i++];
      var tp = latLngToTilePixel(lat, lng, src.zoom);
      return loadDemTileData(src, tp.x, tp.y).then(function (data) {
        var h = decodeDemPixel(data, tp.px, tp.py);
        if (h !== null) return { elev: h, hsrc: src.title };
        return tryNext();
      });
    }
    return tryNext();
  }

  /* ------------------------------------------------------------------
   * 5. 状態 & UI 要素参照
   * ------------------------------------------------------------------ */
  var toolMenuBtn = document.getElementById("toolMenuBtn");
  var toolRightPanel = document.getElementById("toolRightPanel");
  var toolOtherBtn = document.getElementById("toolOtherBtn");
  var toolOtherPopup = document.getElementById("toolOtherPopup");
  var toolActionBar = document.getElementById("toolActionBar");
  var toolActionText = document.getElementById("toolActionText");
  var measureModeSwitch = document.getElementById("measureModeSwitch");
  var measureDistBtn = document.getElementById("measureDistBtn");
  var measureAreaBtn = document.getElementById("measureAreaBtn");
  var toolDrawProfileBtn = document.getElementById("toolDrawProfileBtn");
  var toolFinishShapeBtn = document.getElementById("toolFinishShapeBtn");
  var toolExportGeojsonBtn = document.getElementById("toolExportGeojsonBtn");
  var toolExportKmlBtn = document.getElementById("toolExportKmlBtn");

  // null | "measure-dist" | "measure-area" | "danmen" | "sakuzu-point" | "sakuzu-point_circle" | "sakuzu-line" | "sakuzu-polygon" | "sakuzu-circle" | "sakuzu-point_text" | "sakuzu-freehand" | "pick-toukyoken" | "pick-houiline"
  var activeToolMode = null;
  var measureCoords = [];
  var danmenCoords = [];
  var danmenResults = [];
  var danmenHoverMarker = null;

  var sakuzuPanel = document.getElementById("sakuzuPanel");
  var drawTooltip = document.getElementById("drawTooltip");
  var SYMBOL_CFG = (window.CONFIG && window.CONFIG.SAKUZU && window.CONFIG.SAKUZU.SYMBOL) || {};
  var SYMBOL_BASE = SYMBOL_CFG.URL || "https://maps.gsi.go.jp/portal/sys/v4/symbols/";
  var SYMBOL_FILES = Array.isArray(SYMBOL_CFG.FILES) && SYMBOL_CFG.FILES.length > 0
    ? SYMBOL_CFG.FILES
    : ["001.png", "002.png", "003.png", "080.png", "081.png", "082.png", "083.png", "084.png", "183.png", "184.png", "185.png", "186.png", "187.png", "188.png", "189.png"];
  var DEFAULT_ICON_FILE = (SYMBOL_CFG.DEFAULTICON && SYMBOL_FILES.indexOf(SYMBOL_CFG.DEFAULTICON) !== -1)
    ? SYMBOL_CFG.DEFAULTICON
    : (SYMBOL_FILES.indexOf("080.png") !== -1 ? "080.png" : SYMBOL_FILES[0]);
  var DEFAULT_ICON_URL = SYMBOL_BASE + DEFAULT_ICON_FILE;
  var LINE_DASH_CFG = (window.CONFIG && window.CONFIG.SAKUZU && window.CONFIG.SAKUZU.LINEDASHARRAY) || {
    dash: [4, 2],
    dot: [1, 2]
  };

  // 本家 GSI.SakuzuList / GSI.SakuzuListItem 準拠グループ構造
  // group: { id, title, isDrawnGroup, visible, showLabels, labelKey, labelSize, expanded, items: [ { id, groupId, type, visible, feature } ] }
  var sakuzuGroups = [];
  var sakuzuDraft = [];
  var sakuzuPolyInnerDraft = [];
  var sakuzuHoverCoord = null;
  var sakuzuEditingId = null;
  var sakuzuEditSnapshot = null;
  var sakuzuEditIsNew = false;
  var sakuzuEditHandles = [];
  var sakuzuDomMarkers = [];
  var sakuzuInfoMode = "free"; // "free" | "table"
  var sakuzuIconGridReady = false;
  var sakuzuSelectedIconUrl = DEFAULT_ICON_URL;
  var sakuzuTextStyle = { bold: false, italic: false, underline: false };
  var freehandDrawing = false;
  var circleDragCenter = null;
  var circleDragRadiusM = 0;
  var sakuzuSuppressNextMapClick = false;

  function ensureDrawnGroup() {
    var existing = sakuzuGroups.find(function (g) { return g.isDrawnGroup; });
    if (existing) return existing;
    var g = {
      id: "sakuzu_drawn",
      title: "作図",
      isDrawnGroup: true,
      visible: true,
      showLabels: false,
      labelKey: "name",
      labelSize: "middle",
      expanded: false,
      items: []
    };
    sakuzuGroups.unshift(g);
    return g;
  }

  function allSakuzuItems() {
    var out = [];
    sakuzuGroups.forEach(function (g) {
      g.items.forEach(function (it) { out.push(it); });
    });
    return out;
  }

  function findSakuzuGroup(groupId) {
    return sakuzuGroups.find(function (g) { return g.id === groupId; }) || null;
  }

  function findSakuzuItem(itemId) {
    for (var i = 0; i < sakuzuGroups.length; i++) {
      var g = sakuzuGroups[i];
      for (var j = 0; j < g.items.length; j++) {
        if (g.items[j].id === itemId) return g.items[j];
      }
    }
    return null;
  }

  function removeSakuzuItem(itemId) {
    for (var i = sakuzuGroups.length - 1; i >= 0; i--) {
      var g = sakuzuGroups[i];
      var before = g.items.length;
      g.items = g.items.filter(function (it) { return it.id !== itemId; });
      if (g.items.length !== before) {
        if (g.items.length === 0 && !g.isDrawnGroup) {
          sakuzuGroups.splice(i, 1);
        }
        return true;
      }
    }
    return false;
  }

  function replaceSakuzuItem(itemId, snapshot) {
    for (var i = 0; i < sakuzuGroups.length; i++) {
      var g = sakuzuGroups[i];
      var idx = g.items.findIndex(function (it) { return it.id === itemId; });
      if (idx !== -1) {
        g.items[idx] = snapshot;
        return true;
      }
    }
    return false;
  }

  var INTERNAL_STYLE_KEYS = {
    color: true, weight: true, opacity: true,
    fillColor: true, fillOpacity: true, radius: true, strokeColor: true
  };

  function discoverGroupLabelKeys(group) {
    var keys = ["name"];
    var seen = { name: true };
    group.items.forEach(function (it) {
      var p = (it.feature && it.feature.properties) || {};
      if (Array.isArray(p._table)) {
        p._table.forEach(function (row) {
          var rk = row && row.key;
          if (!rk || rk.charAt(0) === "_" || rk === "description" || seen[rk]) return;
          seen[rk] = true;
          keys.push(rk);
        });
      }
      Object.keys(p).forEach(function (k) {
        if (!k || k.charAt(0) === "_" || k === "description" || INTERNAL_STYLE_KEYS[k] || seen[k]) return;
        seen[k] = true;
        keys.push(k);
      });
    });
    return keys;
  }

  function dashArrayFromLineType(lineType, weight) {
    var w = parseInt(weight, 10) || 3;
    if (lineType === "dash") {
      return (w * LINE_DASH_CFG.dash[0]) + "," + (w * LINE_DASH_CFG.dash[1]);
    }
    if (lineType === "dot") {
      return LINE_DASH_CFG.dot[0] + "," + (w * LINE_DASH_CFG.dot[1]);
    }
    return "";
  }

  function lineTypeFromDashArray(dashArray, weight) {
    if (!dashArray || typeof dashArray !== "string") return "normal";
    var parts = dashArray.split(",");
    if (parts.length < 2) return "normal";
    var v1 = parseFloat(parts[0]);
    var v2 = parseFloat(parts[1]);
    if (!isFinite(v1) || !isFinite(v2) || v2 === 0) return "normal";
    var w = parseInt(weight, 10) || 3;
    if (v1 === v2 || Math.abs((v1 / v2) - (LINE_DASH_CFG.dot[0] / (w * LINE_DASH_CFG.dot[1]))) < 0.15 || v1 <= 2) {
      return "dot";
    }
    return "dash";
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildDivIconHtml(props) {
    if (props._rawHtml) return String(props._rawHtml);
    var text = props._text != null ? String(props._text) : (props.name || "テキスト");
    var size = Math.max(8, Math.min(92, Number(props._fontSize) || 14));
    var color = props._textColor || "#000000";
    var styles = [
      "font-size:" + size + "px",
      "color:" + color
    ];
    if (props._textBold) styles.push("font-weight:bold");
    if (props._textItalic) styles.push("font-style:italic");
    if (props._textUnderline) styles.push("text-decoration:underline");
    if (!props._textBgTransparent && props._textBgColor) {
      styles.push("background-color:" + props._textBgColor);
      styles.push("padding:1px 4px");
    }
    var inner = escapeHtml(text).replace(/\r?\n/g, "<br>");
    return '<div style="' + styles.join(";") + ';">' + (inner || "　") + "</div>";
  }

  function parseDivIconHtml(html) {
    var out = {
      _text: "テキスト",
      _fontSize: 14,
      _textColor: "#000000",
      _textBold: false,
      _textItalic: false,
      _textUnderline: false,
      _textBgColor: "#ffffff",
      _textBgTransparent: true
    };
    if (!html) return out;
    try {
      var tpl = document.createElement("div");
      tpl.innerHTML = String(html);
      var node = tpl.firstElementChild || tpl;
      var cssText = (node && node.getAttribute && node.getAttribute("style")) || "";
      if (node && node.style) {
        if (node.style.fontSize) {
          var fs = parseFloat(node.style.fontSize);
          if (isFinite(fs)) out._fontSize = fs;
        }
        if (node.style.color) {
          out._textColor = normalizeCssColorToHex(node.style.color, "#000000");
        }
        if (node.style.fontWeight === "bold" || Number(node.style.fontWeight) >= 600) {
          out._textBold = true;
        }
        if (node.style.fontStyle === "italic") {
          out._textItalic = true;
        }
        if (node.style.textDecoration && node.style.textDecoration.indexOf("underline") !== -1) {
          out._textUnderline = true;
        }
        if (node.style.backgroundColor && node.style.backgroundColor !== "transparent" && node.style.backgroundColor !== "rgba(0, 0, 0, 0)") {
          out._textBgTransparent = false;
          out._textBgColor = normalizeCssColorToHex(node.style.backgroundColor, "#ffffff");
        }
      }
      if (/font-weight\s*:\s*bold/i.test(cssText)) out._textBold = true;
      if (/font-style\s*:\s*italic/i.test(cssText)) out._textItalic = true;
      if (/text-decoration[^;]*underline/i.test(cssText)) out._textUnderline = true;
      var rawHtml = String(html).replace(/<br\s*\/?>/gi, "\n");
      var tmp = document.createElement("div");
      tmp.innerHTML = rawHtml;
      var txt = (tmp.textContent || tmp.innerText || "").trim();
      out._text = txt || "テキスト";
    } catch (e) { }
    return out;
  }

  function normalizeCssColorToHex(color, fallback) {
    if (!color) return fallback;
    var s = String(color).trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    var m3 = s.match(/^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/);
    if (m3) return ("#" + m3[1] + m3[1] + m3[2] + m3[2] + m3[3] + m3[3]).toLowerCase();
    var rgb = s.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (rgb) {
      var toH = function (n) {
        var h = Math.max(0, Math.min(255, parseInt(n, 10))).toString(16);
        return h.length === 1 ? "0" + h : h;
      };
      return "#" + toH(rgb[1]) + toH(rgb[2]) + toH(rgb[3]);
    }
    return fallback;
  }

  function color2kmlColor(color, opacity) {
    var hex = "000000";
    if (color && String(color).charAt(0) === "#") {
      var c = String(color).slice(1);
      if (c.length === 3) {
        hex = c.slice(-1) + c.slice(1, -1) + c.slice(0, 1);
      } else if (c.length === 6) {
        hex = c.slice(-2) + c.slice(2, -2) + c.slice(0, 2);
      }
    }
    var opVal = Math.max(0, Math.min(255, Math.floor((opacity != null ? opacity : 1) * 255)));
    var opHex = opVal.toString(16);
    if (opHex.length === 1) opHex = "0" + opHex;
    return opHex + hex.toLowerCase();
  }

  function itemToGsiGeoJSON(item) {
    var f = item.feature;
    var p = f.properties || {};
    var outProps = {};
    if (p.name) outProps.name = p.name;
    if (p.description) {
      outProps.description = p.description;
    } else if (Array.isArray(p._table) && p._table.length > 0) {
      p._table.forEach(function (row) {
        if (row && row.key) outProps[row.key] = row.value || "";
      });
    } else {
      Object.keys(p).forEach(function (k) {
        if (k && k.charAt(0) !== "_" && k !== "name" && k !== "description") {
          outProps[k] = p[k];
        }
      });
    }

    var geom = JSON.parse(JSON.stringify(f.geometry));
    var weight = parseInt(p.weight, 10) || 3;
    var opacity = p.opacity != null ? p.opacity : 1;
    var fillOpacity = p.fillOpacity != null ? p.fillOpacity : 0.25;
    var dashArray = p._dashArray || dashArrayFromLineType(p._lineType, weight);

    if (item.type === "point") {
      var scale = parseFloat(p._iconScale);
      if (!isFinite(scale) || scale <= 0) scale = 1;
      var baseW = (SYMBOL_CFG.ICONSIZE && SYMBOL_CFG.ICONSIZE[0]) || 20;
      var baseH = (SYMBOL_CFG.ICONSIZE && SYMBOL_CFG.ICONSIZE[1]) || 20;
      var baseAx = (SYMBOL_CFG.ICONANCHOR && SYMBOL_CFG.ICONANCHOR[0]) || 10;
      var baseAy = (SYMBOL_CFG.ICONANCHOR && SYMBOL_CFG.ICONANCHOR[1]) || 10;
      outProps._markerType = "Icon";
      outProps._iconUrl = p._iconUrl || DEFAULT_ICON_URL;
      outProps._iconSize = [Math.round(baseW * scale), Math.round(baseH * scale)];
      outProps._iconAnchor = [Math.round(baseAx * scale), Math.round(baseAy * scale)];
      outProps._iconScale = scale;
    } else if (item.type === "point_circle") {
      outProps._markerType = "CircleMarker";
      outProps._radius = Number(p.radius) || 8;
      outProps._color = p.color || "#e65100";
      outProps._weight = weight;
      outProps._opacity = opacity;
      outProps._fillColor = p.fillColor || p.color || "#e65100";
      outProps._fillOpacity = fillOpacity;
    } else if (item.type === "circle") {
      var center = p._center || (geom.type === "Point" ? geom.coordinates : (geom.coordinates && geom.coordinates[0] && geom.coordinates[0][0]));
      var radiusM = Number(p._radiusM) || 1000;
      geom = { type: "Point", coordinates: center ? [center[0], center[1]] : [0, 0] };
      outProps._markerType = "Circle";
      outProps._radius = parseFloat(radiusM.toFixed(1));
      outProps._color = p.color || "#e65100";
      outProps._weight = weight;
      outProps._opacity = opacity;
      outProps._fillColor = p.fillColor || p.color || "#e65100";
      outProps._fillOpacity = fillOpacity;
      if (dashArray) outProps._dashArray = dashArray;
    } else if (item.type === "point_text") {
      outProps._markerType = "DivIcon";
      outProps._html = buildDivIconHtml(p);
    } else if (item.type === "line" || item.type === "freehand") {
      outProps._color = p.color || "#e65100";
      outProps._weight = weight;
      outProps._opacity = opacity;
      if (dashArray) outProps._dashArray = dashArray;
      if (p._geodesic) outProps._geodesic = true;
    } else if (item.type === "polygon") {
      outProps._color = p.color || "#e65100";
      outProps._weight = weight;
      outProps._opacity = opacity;
      outProps._fillColor = p.fillColor || p.color || "#e65100";
      outProps._fillOpacity = fillOpacity;
      if (dashArray) outProps._dashArray = dashArray;
    }

    return { type: "Feature", geometry: geom, properties: outProps };
  }

  function gsiGeoJSONFeatureToItem(feat, groupId, idxHint) {
    if (!feat || !feat.geometry) return null;
    var p = Object.assign({}, feat.properties || {});
    var g = JSON.parse(JSON.stringify(feat.geometry));
    var id = "sz_imp_" + Date.now() + "_" + (idxHint || 0) + "_" + Math.random().toString(36).slice(2, 6);

    // テーブル用属性を抽出（_接頭辞・name・description以外）
    var tableRows = [];
    Object.keys(p).forEach(function (k) {
      if (k && k.charAt(0) !== "_" && k !== "name" && k !== "description" && p[k] != null && p[k] !== "") {
        tableRows.push({ key: k, value: String(p[k]) });
      }
    });

    var color = p._color || p.color || p.stroke || "#e65100";
    var weight = p._weight != null ? Number(p._weight) : (p.weight != null ? Number(p.weight) : (p["stroke-width"] != null ? Number(p["stroke-width"]) : 3));
    if (!isFinite(weight) || weight <= 0) weight = 3;
    var opacity = p._opacity != null ? Number(p._opacity) : (p.opacity != null ? Number(p.opacity) : (p["stroke-opacity"] != null ? Number(p["stroke-opacity"]) : 1));
    var fillColor = p._fillColor || p.fillColor || p.fill || color;
    var fillOpacity = p._fillOpacity != null ? Number(p._fillOpacity) : (p.fillOpacity != null ? Number(p.fillOpacity) : (p["fill-opacity"] != null ? Number(p["fill-opacity"]) : 0.25));
    var dashArray = p._dashArray || "";
    var lineType = p._lineType || lineTypeFromDashArray(dashArray, weight);

    var baseProps = Object.assign({}, p, {
      name: p.name || p.title || "",
      description: p.description || "",
      color: color,
      weight: weight,
      opacity: opacity,
      fillColor: fillColor,
      fillOpacity: fillOpacity,
      _lineType: lineType,
      _dashArray: dashArray
    });
    if (tableRows.length > 0 && !p.description) {
      baseProps._table = tableRows;
    }

    var mt = p._markerType;
    var itemType = "point";
    if (mt === "Circle" && g.type === "Point" && isFinite(Number(p._radius))) {
      itemType = "circle";
      var center = [g.coordinates[0], g.coordinates[1]];
      var radM = Math.max(1, Number(p._radius));
      baseProps._center = center;
      baseProps._radiusM = radM;
      baseProps._drawType = "circle";
      g = { type: "Polygon", coordinates: [geodesicCircleRing(center[0], center[1], radM, 96)] };
    } else if (mt === "CircleMarker" && g.type === "Point") {
      itemType = "point_circle";
      baseProps.radius = Number(p._radius || p.radius) || 8;
      baseProps.strokeColor = color;
      baseProps._drawType = "point_circle";
    } else if (mt === "DivIcon" && g.type === "Point") {
      itemType = "point_text";
      var parsed = parseDivIconHtml(p._html || "");
      Object.assign(baseProps, parsed);
      baseProps._drawType = "point_text";
      if (!baseProps.name) baseProps.name = parsed._text;
    } else if (g.type === "Point" || g.type === "MultiPoint") {
      itemType = "point";
      if (g.type === "MultiPoint" && g.coordinates[0]) {
        g = { type: "Point", coordinates: g.coordinates[0] };
      }
      baseProps._iconUrl = p._iconUrl || DEFAULT_ICON_URL;
      var sc = parseFloat(p._iconScale);
      if (!isFinite(sc) || sc <= 0) {
        if (Array.isArray(p._iconSize) && p._iconSize[0] > 0) {
          sc = p._iconSize[0] / ((SYMBOL_CFG.ICONSIZE && SYMBOL_CFG.ICONSIZE[0]) || 20);
        } else {
          sc = 1;
        }
      }
      baseProps._iconScale = Math.round(sc * 10) / 10;
      baseProps._drawType = "point";
    } else if (g.type === "LineString" || g.type === "MultiLineString") {
      itemType = p._drawType === "freehand" ? "freehand" : "line";
      if (g.type === "MultiLineString" && g.coordinates[0]) {
        g = { type: "LineString", coordinates: g.coordinates[0] };
      }
      baseProps._geodesic = !!p._geodesic;
      baseProps._drawType = itemType;
    } else if (g.type === "Polygon" || g.type === "MultiPolygon") {
      itemType = "polygon";
      if (g.type === "MultiPolygon" && g.coordinates[0]) {
        g = { type: "Polygon", coordinates: g.coordinates[0] };
      }
      baseProps._drawType = "polygon";
    }

    return {
      id: id,
      groupId: groupId,
      type: itemType,
      visible: true,
      feature: { type: "Feature", geometry: g, properties: baseProps }
    };
  }

  function groupsToGsiKml(groups, docName) {
    var styleCounter = 0;
    var styleMap = {};
    var styleXml = "";
    var bodyXml = "";

    function ensureStyle(key, xmlBuilder) {
      if (styleMap[key]) return styleMap[key];
      styleCounter += 1;
      var sid = "Style" + styleCounter;
      styleMap[key] = sid;
      styleXml += '<Style id="' + sid + '">\n' + xmlBuilder() + '</Style>\n';
      return sid;
    }

    function extendedDataXml(props) {
      if (!Array.isArray(props._table) || props._table.length === 0) return "";
      return '<ExtendedData>\n' + props._table.map(function (r) {
        return '  <Data name="' + escapeXml(r.key) + '"><value>' + escapeXml(r.value) + '</value></Data>\n';
      }).join("") + '</ExtendedData>\n';
    }

    groups.forEach(function (group) {
      group.items.forEach(function (item) {
        if (!item.visible) return;
        var p = (item.feature && item.feature.properties) || {};
        var g = item.feature && item.feature.geometry;
        if (!g) return;
        var name = escapeXml(p.name || p._text || "");
        var desc = escapeXml(p.description || "");
        var styleId = "";
        var geomXml = "";

        if (item.type === "point" && g.type === "Point") {
          var iconUrl = p._iconUrl || DEFAULT_ICON_URL;
          var iconScale = parseFloat(p._iconScale) || 1;
          styleId = ensureStyle("icon|" + iconUrl + "|" + iconScale, function () {
            return '  <IconStyle>\n' +
              '    <Icon><href>' + escapeXml(iconUrl) + '</href></Icon>\n' +
              '    <scale>' + iconScale + '</scale>\n' +
              '  </IconStyle>\n';
          });
          geomXml = '<Point><coordinates>' + g.coordinates[0] + ',' + g.coordinates[1] + ',0</coordinates></Point>';
        } else if ((item.type === "point_circle" || item.type === "point_text") && g.type === "Point") {
          geomXml = '<Point><coordinates>' + g.coordinates[0] + ',' + g.coordinates[1] + ',0</coordinates></Point>';
        } else if ((item.type === "line" || item.type === "freehand") && g.type === "LineString") {
          var lc = color2kmlColor(p.color || "#e65100", p.opacity != null ? p.opacity : 1);
          var lw = parseInt(p.weight, 10) || 3;
          styleId = ensureStyle("line|" + lc + "|" + lw, function () {
            return '  <LineStyle><color>' + lc + '</color><width>' + lw + '</width></LineStyle>\n';
          });
          geomXml = '<LineString><tessellate>1</tessellate><coordinates>' +
            g.coordinates.map(function (c) { return c[0] + ',' + c[1] + ',' + (c[2] || 0); }).join(" ") +
            '</coordinates></LineString>';
        } else if ((item.type === "polygon" || item.type === "circle") && g.type === "Polygon" && g.coordinates[0]) {
          var plc = color2kmlColor(p.color || "#e65100", p.opacity != null ? p.opacity : 1);
          var plw = parseInt(p.weight, 10) || 3;
          var pfc = color2kmlColor(p.fillColor || p.color || "#e65100", p.fillOpacity != null ? p.fillOpacity : 0.25);
          styleId = ensureStyle("poly|" + plc + "|" + plw + "|" + pfc, function () {
            return '  <LineStyle><color>' + plc + '</color><width>' + plw + '</width></LineStyle>\n' +
              '  <PolyStyle><color>' + pfc + '</color></PolyStyle>\n';
          });
          geomXml = '<Polygon><outerBoundaryIs><LinearRing><coordinates>' +
            g.coordinates[0].map(function (c) { return c[0] + ',' + c[1] + ',0'; }).join(" ") +
            '</coordinates></LinearRing></outerBoundaryIs>';
          for (var h = 1; h < g.coordinates.length; h++) {
            geomXml += '<innerBoundaryIs><LinearRing><coordinates>' +
              g.coordinates[h].map(function (c) { return c[0] + ',' + c[1] + ',0'; }).join(" ") +
              '</coordinates></LinearRing></innerBoundaryIs>';
          }
          geomXml += '</Polygon>';
        }
        if (!geomXml) return;
        bodyXml += '<Placemark>\n' +
          '  <name>' + name + '</name>\n' +
          (desc ? '  <description>' + desc + '</description>\n' : '') +
          (styleId ? '  <styleUrl>#' + styleId + '</styleUrl>\n' : '') +
          extendedDataXml(p) +
          '  ' + geomXml + '\n' +
          '</Placemark>\n';
      });
    });

    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<kml xmlns="http://www.opengis.net/kml/2.2">\n' +
      '<Document>\n' +
      '<name>' + escapeXml(docName || "sakuzu") + '</name>\n' +
      styleXml +
      bodyXml +
      '</Document>\n' +
      '</kml>';
  }

  function parseCsvRows(text) {
    var rows = [];
    var row = [];
    var field = "";
    var inQuotes = false;
    var s = String(text || "").replace(/^\uFEFF/, "");
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (inQuotes) {
        if (ch === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(field.trim());
          field = "";
        } else if (ch === "\r" || ch === "\n") {
          if (ch === "\r" && s[i + 1] === "\n") i++;
          row.push(field.trim());
          field = "";
          if (row.some(function (cell) { return cell !== ""; })) rows.push(row);
          row = [];
        } else {
          field += ch;
        }
      }
    }
    if (field !== "" || row.length > 0) {
      row.push(field.trim());
      if (row.some(function (cell) { return cell !== ""; })) rows.push(row);
    }
    return rows;
  }

  function parseCsvToFeatures(text) {
    var rows = parseCsvRows(text);
    if (rows.length < 2) return [];
    var header = rows[0].map(function (h) { return h.trim(); });
    var lower = header.map(function (h) { return h.toLowerCase(); });
    var latIdx = lower.findIndex(function (h) { return h === "緯度" || h === "lat" || h === "latitude"; });
    var lngIdx = lower.findIndex(function (h) { return h === "経度" || h === "lng" || h === "lon" || h === "longitude"; });
    if (latIdx === -1 || lngIdx === -1) return [];
    var nameIdx = lower.findIndex(function (h) { return h === "name" || h === "名称" || h === "名前" || h === "title"; });
    var feats = [];
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      var lat = parseFloat(r[latIdx]);
      var lng = parseFloat(r[lngIdx]);
      if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
      var props = {};
      if (nameIdx !== -1 && r[nameIdx]) props.name = r[nameIdx];
      header.forEach(function (col, cIdx) {
        if (cIdx === latIdx || cIdx === lngIdx || !col) return;
        if (r[cIdx] !== undefined && r[cIdx] !== "") props[col] = r[cIdx];
      });
      feats.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lng, lat] },
        properties: props
      });
    }
    return feats;
  }

  function densifyGeodesicLine(coords, stepsPerSeg) {
    if (!coords || coords.length < 2) return coords || [];
    var n = stepsPerSeg || 24;
    var out = [coords[0]];
    var prevLng = coords[0][0];
    for (var i = 1; i < coords.length; i++) {
      var a = coords[i - 1];
      var b = coords[i];
      var inv = vincentyInverse(a[1], a[0], b[1], b[0]);
      if (inv.distance < 1000) {
        var bLng = b[0];
        while (bLng - prevLng > 180) bLng -= 360;
        while (bLng - prevLng < -180) bLng += 360;
        prevLng = bLng;
        out.push([bLng, b[1]]);
        continue;
      }
      for (var s = 1; s <= n; s++) {
        var pt = vincentyDirect(a[1], a[0], inv.initialBearing, (inv.distance * s) / n);
        var pLng = pt.lng;
        while (pLng - prevLng > 180) pLng -= 360;
        while (pLng - prevLng < -180) pLng += 360;
        prevLng = pLng;
        out.push([pLng, pt.lat]);
      }
    }
    return out;
  }

  function populateSakuzuFontSizes() {
    var sel = document.getElementById("sakuzuTextSize");
    if (!sel || sel.options.length > 0) return;
    var opt0 = document.createElement("option");
    opt0.value = "";
    opt0.textContent = "文字サイズ";
    sel.appendChild(opt0);
    var list = (window.CONFIG && CONFIG.SAKUZU && Array.isArray(CONFIG.SAKUZU.FONTSIZELIST))
      ? CONFIG.SAKUZU.FONTSIZELIST
      : [10, 11, 12, 15, 18, 20, 24, 32, 48];
    list.forEach(function (sz) {
      var opt = document.createElement("option");
      opt.value = String(sz);
      opt.textContent = String(sz);
      sel.appendChild(opt);
    });
  }

  function makeDialogDraggable(dialogEl, handleEl) {
    if (!dialogEl || !handleEl) return;
    var dragging = false;
    var startX = 0, startY = 0, origLeft = 0, origTop = 0;
    handleEl.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button, a, input, select")) return;
      dragging = true;
      var rect = dialogEl.getBoundingClientRect();
      dialogEl.style.left = rect.left + "px";
      dialogEl.style.top = rect.top + "px";
      dialogEl.style.right = "auto";
      dialogEl.style.transform = "none";
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      if (handleEl.setPointerCapture) handleEl.setPointerCapture(e.pointerId);
    });
    handleEl.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      var nx = Math.max(0, Math.min(window.innerWidth - 80, origLeft + (e.clientX - startX)));
      var ny = Math.max(0, Math.min(window.innerHeight - 40, origTop + (e.clientY - startY)));
      dialogEl.style.left = nx + "px";
      dialogEl.style.top = ny + "px";
    });
    handleEl.addEventListener("pointerup", function () { dragging = false; });
    handleEl.addEventListener("pointercancel", function () { dragging = false; });
  }

  var sakuzuTextHtmlMode = false;
  var sakuzuInfoEditDialog = document.getElementById("sakuzuInfoEditDialog");
  var sakuzuLoadWindow = document.getElementById("sakuzuLoadWindow");
  var sakuzuSaveWindow = document.getElementById("sakuzuSaveWindow");
  var sakuzuIconPopup = document.getElementById("sakuzuIconPopup");
  var sakuzuPolyInnerOverlay = document.getElementById("sakuzuPolyInnerOverlay");

  makeDialogDraggable(sakuzuPanel, document.getElementById("sakuzuPanelHeader"));
  makeDialogDraggable(sakuzuInfoEditDialog, document.getElementById("sakuzuInfoEditHeader"));

  function setSelectedSymbol(iconUrl) {
    sakuzuSelectedIconUrl = iconUrl || DEFAULT_ICON_URL;
    var img = document.getElementById("sakuzuSelectedIconImg");
    if (img) img.src = sakuzuSelectedIconUrl;
    var grid = document.getElementById("sakuzuIconGrid");
    if (grid) {
      grid.querySelectorAll(".ml-sakuzu-icon-btn").forEach(function (btn) {
        btn.classList.toggle("active", btn.getAttribute("data-icon-url") === sakuzuSelectedIconUrl);
      });
    }
  }

  function populateSakuzuIconGrid() {
    if (sakuzuIconGridReady) return;
    var grid = document.getElementById("sakuzuIconGrid");
    if (!grid) return;
    sakuzuIconGridReady = true;
    var frag = document.createDocumentFragment();
    SYMBOL_FILES.forEach(function (fname) {
      var url = SYMBOL_BASE + fname;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ml-sakuzu-icon-btn" + (url === sakuzuSelectedIconUrl ? " active" : "");
      btn.setAttribute("data-icon-url", url);
      btn.setAttribute("title", fname);
      var img = document.createElement("img");
      img.src = url;
      img.loading = "lazy";
      img.alt = fname;
      btn.appendChild(img);
      btn.addEventListener("click", function () {
        setSelectedSymbol(url);
        if (sakuzuIconPopup) sakuzuIconPopup.style.display = "none";
        applyLiveSakuzuEdit();
      });
      frag.appendChild(btn);
    });
    grid.appendChild(frag);
  }

  function syncTextColorBars() {
    var cInp = document.getElementById("sakuzuTextColor");
    var cBar = document.getElementById("sakuzuTextColorBar");
    var cBtn = document.getElementById("sakuzuTextColorBtn");
    if (cBar && cInp) cBar.style.backgroundColor = cInp.value || "#000000";
    if (cBtn) cBtn.classList.toggle("enabled", !!(cInp && cInp.value));

    var bInp = document.getElementById("sakuzuTextBgColor");
    var bBar = document.getElementById("sakuzuTextBgColorBar");
    var bBtn = document.getElementById("sakuzuTextBgColorBtn");
    var bTr = document.getElementById("sakuzuTextBgTransparent");
    var hasBg = bTr ? !bTr.checked : false;
    if (bBar && bInp) bBar.style.backgroundColor = hasBg ? (bInp.value || "#ffffff") : "";
    if (bBtn) bBtn.classList.toggle("enabled", hasBg);
  }

  function syncTextFormatButtons() {
    var bind = function (id, active) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.classList.toggle("enabled", !!active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    };
    bind("sakuzuTextBoldBtn", sakuzuTextStyle.bold);
    bind("sakuzuTextItalicBtn", sakuzuTextStyle.italic);
    bind("sakuzuTextUnderlineBtn", sakuzuTextStyle.underline);
    syncTextColorBars();
  }

  function setSakuzuTextHtmlMode(isHtml, rawHtmlOverride) {
    sakuzuTextHtmlMode = !!isHtml;
    var msgEl = document.getElementById("sakuzuTextMsg");
    var btnEl = document.getElementById("sakuzuTextModeBtn");
    var taEl = document.getElementById("sakuzuTextContent");
    var styleFrame = document.getElementById("sakuzuTextStyleFrame");
    if (sakuzuTextHtmlMode) {
      if (msgEl) msgEl.textContent = "HTMLを直接入力してください";
      if (btnEl) btnEl.textContent = "テキスト入力に切り替え";
      if (taEl) {
        taEl.classList.remove("textmode");
        taEl.placeholder = "<div>テキスト</div>";
        if (typeof rawHtmlOverride === "string") taEl.value = rawHtmlOverride;
      }
      if (styleFrame) styleFrame.style.display = "none";
    } else {
      if (msgEl) msgEl.textContent = "地図上に表示するテキストを入力してください";
      if (btnEl) btnEl.textContent = "HTML入力に切り替え";
      if (taEl) {
        taEl.classList.add("textmode");
        taEl.placeholder = "テキストを入力";
      }
      if (styleFrame) styleFrame.style.display = "block";
    }
  }

  function getSakuzuCircleRadiusM() {
    var val = Number((document.getElementById("sakuzuCircleRadius") || {}).value);
    var unit = (document.getElementById("sakuzuCircleUnit") || {}).value || "m";
    if (!isFinite(val) || val <= 0) return 10000;
    return unit === "km" ? val * 1000 : val;
  }

  function setSakuzuCircleRadiusInput(radiusM) {
    var rInput = document.getElementById("sakuzuCircleRadius");
    var uSelect = document.getElementById("sakuzuCircleUnit");
    if (!rInput) return;
    if (radiusM >= 1000) {
      if (uSelect) uSelect.value = "km";
      rInput.value = (radiusM / 1000).toFixed(4).replace(/\.?0+$/, "");
    } else {
      if (uSelect) uSelect.value = "m";
      rInput.value = String(Math.round(radiusM));
    }
    updateCircleDiameterLabel(radiusM);
  }

  function setSakuzuSliderVal(inputId, textId, transparencyPct) {
    var v = Math.max(0, Math.min(100, Math.round(transparencyPct)));
    var inp = document.getElementById(inputId);
    var txt = document.getElementById(textId);
    if (inp) inp.value = String(v);
    if (txt) txt.value = String(v);
  }

  function addSakuzuInfoTableRow(key, value, afterTr) {
    var tbody = document.getElementById("sakuzuInfoTableBody");
    if (!tbody) return;
    var tr = document.createElement("tr");

    var tdK = document.createElement("td");
    tdK.style.cssText = "width:32%;vertical-align:middle;";
    var inpK = document.createElement("textarea");
    inpK.className = "inputtextarea";
    inpK.setAttribute("name", "info_table_key");
    inpK.setAttribute("rows", "1");
    inpK.placeholder = "(例:営業時間)";
    inpK.style.cssText = "display:block;width:100%;";
    inpK.value = key || "";
    tdK.appendChild(inpK);

    var tdV = document.createElement("td");
    var inpV = document.createElement("textarea");
    inpV.className = "inputtextarea";
    inpV.setAttribute("name", "info_table_value");
    inpV.setAttribute("rows", "1");
    inpV.placeholder = "(例:10時～18時)";
    inpV.style.cssText = "display:block;width:100%;";
    inpV.value = value || "";
    tdV.appendChild(inpV);

    var tdDel = document.createElement("td");
    tdDel.style.cssText = "width:24px;text-align:center;";
    var delBtn = document.createElement("a");
    delBtn.href = "javascript:void(0);";
    delBtn.className = "btn";
    delBtn.innerHTML = '<img title="この行を削除" src="./image/sakuzu/icon_remove.png" alt="行削除" />';
    delBtn.addEventListener("click", function () {
      if (tbody.querySelectorAll("tr").length <= 1) {
        inpK.value = "";
        inpV.value = "";
      } else {
        tr.remove();
      }
      applyLiveSakuzuEdit();
    });
    tdDel.appendChild(delBtn);

    var tdAdd = document.createElement("td");
    tdAdd.style.cssText = "width:24px;text-align:center;";
    var addBtn = document.createElement("a");
    addBtn.href = "javascript:void(0);";
    addBtn.className = "btn";
    addBtn.innerHTML = '<img title="この下に行を追加" src="./image/sakuzu/icon_enter.png" alt="行追加" />';
    addBtn.addEventListener("click", function () {
      addSakuzuInfoTableRow("", "", tr);
    });
    tdAdd.appendChild(addBtn);

    inpK.addEventListener("input", applyLiveSakuzuEdit);
    inpV.addEventListener("input", applyLiveSakuzuEdit);

    tr.appendChild(tdK);
    tr.appendChild(tdV);
    tr.appendChild(tdDel);
    tr.appendChild(tdAdd);

    if (afterTr && afterTr.nextSibling) {
      tbody.insertBefore(tr, afterTr.nextSibling);
    } else {
      tbody.appendChild(tr);
    }
  }

  function readSakuzuInfoTable() {
    var rows = [];
    document.querySelectorAll("#sakuzuInfoTableBody tr").forEach(function (tr) {
      var fields = tr.querySelectorAll("textarea[name=info_table_key], textarea[name=info_table_value], input");
      if (fields.length < 2) return;
      var k = fields[0].value.trim();
      var v = fields[1].value.trim();
      if (k || v) rows.push({ key: k, value: v });
    });
    return rows;
  }

  function setSakuzuInfoMode(mode) {
    sakuzuInfoMode = mode === "table" ? "table" : "free";
    var descEl = document.getElementById("sakuzuDescInput");
    var tableWrap = document.getElementById("sakuzuInfoTableWrap");
    var toggleBtn = document.getElementById("sakuzuToggleInfoMode");
    if (descEl) descEl.style.display = sakuzuInfoMode === "free" ? "block" : "none";
    if (tableWrap) tableWrap.style.display = sakuzuInfoMode === "table" ? "block" : "none";
    if (toggleBtn) toggleBtn.textContent = sakuzuInfoMode === "free" ? "表形式で入力" : "自由文で入力";
    if (sakuzuInfoMode === "table" && document.querySelectorAll("#sakuzuInfoTableBody tr").length === 0) {
      addSakuzuInfoTableRow("", "");
    }
  }

  function updateSakuzuSavePreview() {
    var previewEl = document.getElementById("sakuzuSavePreview");
    if (!previewEl) return;
    var name = (document.getElementById("sakuzuSaveName").value || "sakuzu").trim();
    var fmtRad = document.querySelector('input[name="sakuzuSaveFmt"]:checked');
    var fmt = fmtRad ? fmtRad.value : "kml";
    var exportGroups = sakuzuGroups.filter(function (g) { return g.visible && g.items.length > 0; });
    if (exportGroups.length === 0) exportGroups = sakuzuGroups.filter(function (g) { return g.items.length > 0; });
    if (fmt === "kml") {
      previewEl.value = groupsToGsiKml(exportGroups, name);
    } else {
      var feats = [];
      exportGroups.forEach(function (g) {
        g.items.forEach(function (it) {
          if (it.visible) feats.push(itemToGsiGeoJSON(it));
        });
      });
      previewEl.value = JSON.stringify({ type: "FeatureCollection", features: feats }, null, 2);
    }
  }

  function showDrawTooltip(clientX, clientY, text) {
    if (!drawTooltip) return;
    drawTooltip.textContent = text;
    drawTooltip.style.display = "block";
    var w = drawTooltip.offsetWidth || 180;
    var left = clientX + 14;
    if (left + w > window.innerWidth - 8) left = Math.max(8, clientX - w - 14);
    drawTooltip.style.left = left + "px";
    drawTooltip.style.top = (clientY + 14) + "px";
  }

  function hideDrawTooltip() {
    if (drawTooltip) drawTooltip.style.display = "none";
  }

  function updateCircleDiameterLabel(radiusM) {
    var el = document.getElementById("sakuzuCircleDiameter");
    if (!el) return;
    var r = Number(radiusM);
    el.textContent = isFinite(r) && r > 0 ? "（直径 " + formatDist(r * 2) + "）" : "";
  }

  var jihokuVisible = false;
  var jihokuLabelMarkers = [];

  var toukyokenState = { active: false, center: null, interval: 100, unit: "km", count: 5, color: "#00695c", weight: 2, opacity: 0.85 };
  var toukyokenLabels = [];

  var houilineState = { active: false, center: null, dir: 8, angle: 90, color: "#b71c1c", weight: 1.5, opacity: 0.8 };
  var houilineLabels = [];

  var compareMode = null; // null | "split" | "swipe"
  var compareMap = null;
  var compareSyncing = false;

  function setToolButtonOn(toolName, on) {
    var btn = document.querySelector('[data-tool="' + toolName + '"]');
    if (btn) btn.classList.toggle("on", !!on);
  }

  function closeToolSubPopups() {
    if (toolOtherPopup) toolOtherPopup.style.display = "none";
    if (toolOtherBtn) {
      toolOtherBtn.classList.remove("on");
      toolOtherBtn.setAttribute("aria-expanded", "false");
    }
  }

  function setToolPanelOpen(open) {
    if (!toolRightPanel || !toolMenuBtn) return;
    toolRightPanel.style.display = open ? "block" : "none";
    toolMenuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    document.body.classList.toggle("ml-tool-open", !!open);
    if (!open) closeToolSubPopups();
    setTimeout(function () { map.resize(); }, 50);
  }

  if (toolMenuBtn) {
    toolMenuBtn.addEventListener("click", function () {
      setToolPanelOpen(toolRightPanel && toolRightPanel.style.display === "none");
    });
  }

  /* ------------------------------------------------------------------
   * 6. 磁北線 (GSI.JihokuLine + GSI.MeshDeclination 完全移植)
   * ------------------------------------------------------------------ */
  var JIHOKU_MIN_ZOOM = (typeof CONFIG !== "undefined" && CONFIG.JIHOKULINEAVAILABLEZOOM) || 11;
  var JIHOKU_COUNT = (typeof CONFIG !== "undefined" && CONFIG.JIHOKULINECOUNT) || 3;
  var JIHOKU_STYLE = (typeof CONFIG !== "undefined" && CONFIG.JIHOKULINESTYLE) || {};

  function refreshJihokuLines() {
    clearMarkers(jihokuLabelMarkers);
    if (!jihokuVisible) {
      removeGeojsonOverlay("ml-jihoku-src", ["ml-jihoku-line"]);
      return;
    }
    var center = map.getCenter();
    var z = map.getZoom();
    if (!isValidVariation(center.lat, center.lng) || z < JIHOKU_MIN_ZOOM) {
      removeGeojsonOverlay("ml-jihoku-src", ["ml-jihoku-line"]);
      return;
    }
    var declTable = (window.GSI && window.GSI.MeshDeclination) || {};
    var mc = getMeshCodes(center.lat, center.lng).m2;
    var raw = declTable[mc];
    if (!raw) {
      removeGeojsonOverlay("ml-jihoku-src", ["ml-jihoku-line"]);
      return;
    }
    var parts = raw.split(",");
    var nVar = parseFloat(parts[0]); // 西偏（度）
    var sVar = parts[1] || (nVar.toFixed(2) + "°");
    if (!isFinite(nVar)) return;

    var bounds = map.getBounds();
    var west = bounds.getWest(), east = bounds.getEast();
    var south = bounds.getSouth(), north = bounds.getNorth();
    var spanLng = east - west;
    var spanLat = north - south;
    var cosLat = Math.cos(toRad(center.lat));
    var dxPerLat = Math.tan(toRad(-nVar)) / Math.max(0.2, cosLat); // 西偏なので北へ行くほど西(-)へ傾く

    var count = JIHOKU_COUNT;
    var features = [];
    for (var i = 0; i < count; i++) {
      var baseLng = west + (spanLng * (i + 1)) / (count + 1);
      var southLng = baseLng - (spanLat * 0.6) * dxPerLat;
      var northLng = baseLng + (spanLat * 0.6) * dxPerLat;
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [[southLng, south - spanLat * 0.1], [northLng, north + spanLat * 0.1]] },
        properties: { variation: sVar }
      });
    }
    var lineColor = (JIHOKU_STYLE.color ? String(JIHOKU_STYLE.color).trim() : "") || "#ff0000";
    var lineWidth = (typeof JIHOKU_STYLE.weight === "number") ? JIHOKU_STYLE.weight : 1;
    var lineOpacity = (typeof JIHOKU_STYLE.opacity === "number") ? JIHOKU_STYLE.opacity : 0.8;
    ensureGeojsonOverlay("ml-jihoku-src", { type: "FeatureCollection", features: features }, [
      { id: "ml-jihoku-line", type: "line", source: "ml-jihoku-src", paint: { "line-color": lineColor, "line-width": lineWidth, "line-opacity": lineOpacity } }
    ]);

    var labelLng = west + (spanLng * 2) / (count + 1) + (spanLat * 0.15) * dxPerLat;
    var labelLat = center.lat + spanLat * 0.15;
    jihokuLabelMarkers.push(createTextMarker([labelLng, labelLat], "西偏 " + sVar, "ml-label-jihoku"));
  }

  /* ------------------------------------------------------------------
   * 7. 等距圏 (GSI.Toukyoken + GSI.ToukyokenDialog 移植)
   * ------------------------------------------------------------------ */
  function refreshToukyoken() {
    clearMarkers(toukyokenLabels);
    if (!toukyokenState.active) {
      removeGeojsonOverlay("ml-toukyo-src", ["ml-toukyo-line", "ml-toukyo-center"]);
      return;
    }
    var c = toukyokenState.center || map.getCenter();
    var unitM = toukyokenState.unit === "km" ? 1000 : 1;
    var stepM = Math.max(1, Number(toukyokenState.interval) || 100) * unitM;
    var count = Math.max(1, Math.min(10, Math.round(Number(toukyokenState.count) || 5)));

    var features = [];
    for (var i = 1; i <= count; i++) {
      var rM = stepM * i;
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: geodesicCircleRing(c.lng, c.lat, rM, 96) },
        properties: { kind: "ring" }
      });
      var labelPos = vincentyDirect(c.lat, c.lng, c.lat >= 0 ? 180 : 0, rM);
      var lbl = toukyokenState.unit === "km" ? (toukyokenState.interval * i) + " km" : (toukyokenState.interval * i) + " m";
      toukyokenLabels.push(createTextMarker([labelPos.lng, labelPos.lat], lbl, "ml-label-toukyo"));
    }
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [c.lng, c.lat] },
      properties: { kind: "center" }
    });

    ensureGeojsonOverlay("ml-toukyo-src", { type: "FeatureCollection", features: features }, [
      { id: "ml-toukyo-line", type: "line", source: "ml-toukyo-src", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": toukyokenState.color, "line-width": toukyokenState.weight, "line-opacity": toukyokenState.opacity } },
      { id: "ml-toukyo-center", type: "circle", source: "ml-toukyo-src", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 4.5, "circle-color": toukyokenState.color, "circle-stroke-width": 1.5, "circle-stroke-color": "#fff" } }
    ]);
    if (map.getLayer("ml-toukyo-line")) {
      map.setPaintProperty("ml-toukyo-line", "line-color", toukyokenState.color);
      map.setPaintProperty("ml-toukyo-line", "line-width", toukyokenState.weight);
      map.setPaintProperty("ml-toukyo-line", "line-opacity", toukyokenState.opacity);
      map.setPaintProperty("ml-toukyo-center", "circle-color", toukyokenState.color);
    }
  }

  function updateToukyokenCenterText() {
    var el = document.getElementById("toukyokenCenterText");
    if (!el) return;
    el.textContent = toukyokenState.center
      ? "基点: " + toukyokenState.center.lat.toFixed(4) + ", " + toukyokenState.center.lng.toFixed(4)
      : "基点: 地図中心";
  }

  /* ------------------------------------------------------------------
   * 8. 方位線 (GSI.HouiLine + GSI.HouiLineDialog 移植)
   * ------------------------------------------------------------------ */
  function refreshHouiline() {
    clearMarkers(houilineLabels);
    if (!houilineState.active) {
      removeGeojsonOverlay("ml-houi-src", ["ml-houi-line", "ml-houi-center"]);
      return;
    }
    var c = houilineState.center || map.getCenter();
    var bearings = [];
    if (houilineState.dir === 1) {
      bearings.push(((Number(houilineState.angle) || 0) % 360 + 360) % 360);
    } else {
      var step = 360 / houilineState.dir;
      for (var d = 0; d < 360; d += step) bearings.push(d);
    }

    var features = bearings.map(function (b) {
      return {
        type: "Feature",
        geometry: { type: "LineString", coordinates: geodesicRayCoords(c.lng, c.lat, b, 19500000, 48) },
        properties: { bearing: b }
      };
    });
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [c.lng, c.lat] },
      properties: { kind: "center" }
    });

    ensureGeojsonOverlay("ml-houi-src", { type: "FeatureCollection", features: features }, [
      { id: "ml-houi-line", type: "line", source: "ml-houi-src", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": houilineState.color, "line-width": houilineState.weight, "line-opacity": houilineState.opacity } },
      { id: "ml-houi-center", type: "circle", source: "ml-houi-src", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 4.5, "circle-color": houilineState.color, "circle-stroke-width": 1.5, "circle-stroke-color": "#fff" } }
    ]);
    if (map.getLayer("ml-houi-line")) {
      map.setPaintProperty("ml-houi-line", "line-color", houilineState.color);
      map.setPaintProperty("ml-houi-line", "line-width", houilineState.weight);
      map.setPaintProperty("ml-houi-line", "line-opacity", houilineState.opacity);
      map.setPaintProperty("ml-houi-center", "circle-color", houilineState.color);
    }

    var labelDist = Math.max(20000, 4000000 / Math.pow(2, Math.max(0, map.getZoom() - 3)));
    bearings.forEach(function (b) {
      var lp = vincentyDirect(c.lat, c.lng, b, labelDist);
      houilineLabels.push(createTextMarker([lp.lng, lp.lat], b.toFixed(b % 1 === 0 ? 0 : 1) + "°", "ml-label-houi"));
    });
  }

  function updateHouilineCenterText() {
    var el = document.getElementById("houilineCenterText");
    if (!el) return;
    el.textContent = houilineState.center
      ? "基点: " + houilineState.center.lat.toFixed(4) + ", " + houilineState.center.lng.toFixed(4)
      : "基点: 地図中心";
  }

  map.on("moveend", function () {
    if (jihokuVisible) refreshJihokuLines();
    if (houilineState.active) refreshHouiline();
  });

  /* ------------------------------------------------------------------
   * 9. 計測・断面図・作図 描画更新
   * ------------------------------------------------------------------ */
  function refreshDrawLayers() {
    // 計測
    var mFc = { type: "FeatureCollection", features: [] };
    if (activeToolMode === "measure-area" && measureCoords.length >= 3) {
      mFc.features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [measureCoords.concat([measureCoords[0]])] }, properties: {} });
    }
    if (measureCoords.length >= 2) {
      mFc.features.push({ type: "Feature", geometry: { type: "LineString", coordinates: measureCoords }, properties: {} });
    }
    measureCoords.forEach(function (c) {
      mFc.features.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: {} });
    });
    if (mFc.features.length > 0) {
      ensureGeojsonOverlay("ml-measure-src", mFc, [
        { id: "ml-measure-fill", type: "fill", source: "ml-measure-src", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#0017c1", "fill-opacity": 0.14 } },
        { id: "ml-measure-line", type: "line", source: "ml-measure-src", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#0017c1", "line-width": 2.5 } },
        { id: "ml-measure-pt", type: "circle", source: "ml-measure-src", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 4.5, "circle-color": "#fff", "circle-stroke-width": 2, "circle-stroke-color": "#0017c1" } }
      ]);
    } else {
      removeGeojsonOverlay("ml-measure-src", ["ml-measure-fill", "ml-measure-line", "ml-measure-pt"]);
    }

    // 断面図
    var dFc = { type: "FeatureCollection", features: [] };
    if (danmenCoords.length >= 2) {
      dFc.features.push({ type: "Feature", geometry: { type: "LineString", coordinates: danmenCoords }, properties: {} });
    }
    danmenCoords.forEach(function (c) {
      dFc.features.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: {} });
    });
    if (dFc.features.length > 0) {
      ensureGeojsonOverlay("ml-danmen-src", dFc, [
        { id: "ml-danmen-line", type: "line", source: "ml-danmen-src", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#d32f2f", "line-width": 2.5, "line-dasharray": [2, 1.5] } },
        { id: "ml-danmen-pt", type: "circle", source: "ml-danmen-src", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 4.5, "circle-color": "#fff", "circle-stroke-width": 2, "circle-stroke-color": "#d32f2f" } }
      ]);
    } else {
      removeGeojsonOverlay("ml-danmen-src", ["ml-danmen-line", "ml-danmen-pt"]);
    }

    // 作図（本家 GSI.SakuzuList / GSI.SakuzuListItem 7種別 + グループ別ラベル + 大圏線 + 中抜き対応）
    clearMarkers(sakuzuDomMarkers);
    var sFeatures = [];
    var labelSizePx = function (sz) {
      return sz === "large" ? "14px" : (sz === "small" ? "10px" : "11.5px");
    };
    sakuzuGroups.forEach(function (group) {
      if (!group.visible) return;
      var lKey = group.labelKey || "name";
      var lSize = labelSizePx(group.labelSize || "middle");
      group.items.forEach(function (it) {
        if (!it.visible) return;
        var p = (it.feature && it.feature.properties) || {};
        var g = it.feature && it.feature.geometry;
        if (!g) return;

        if (it.type === "point" && g.type === "Point") {
          var iconUrl = p._iconUrl || DEFAULT_ICON_URL;
          var iconScale = parseFloat(p._iconScale);
          if (!isFinite(iconScale) || iconScale <= 0) iconScale = 1;
          var px = Math.round(((SYMBOL_CFG.ICONSIZE && SYMBOL_CFG.ICONSIZE[0]) || 20) * iconScale);
          var wrap = document.createElement("div");
          wrap.className = "ml-sakuzu-icon-marker";
          var im = document.createElement("img");
          im.src = iconUrl;
          im.alt = p.name || "";
          im.style.width = px + "px";
          im.style.height = px + "px";
          wrap.appendChild(im);
          wrap.addEventListener("click", function (ev) {
            ev.stopPropagation();
            if (!activeToolMode) openSakuzuEditItem(it);
          });
          sakuzuDomMarkers.push(new maplibregl.Marker({ element: wrap, anchor: "center" }).setLngLat(g.coordinates).addTo(map));

          if (group.showLabels) {
            var lv = p[lKey];
            if (lv == null && Array.isArray(p._table)) {
              var foundRow = p._table.find(function (r) { return r && r.key === lKey; });
              if (foundRow) lv = foundRow.value;
            }
            if (lv != null && String(lv).trim() !== "") {
              var lblEl = document.createElement("div");
              lblEl.className = "ml-sakuzu-point-label";
              lblEl.textContent = String(lv);
              lblEl.style.fontSize = lSize;
              sakuzuDomMarkers.push(new maplibregl.Marker({ element: lblEl, anchor: "bottom", offset: [0, -(Math.round(px / 2) + 4)] }).setLngLat(g.coordinates).addTo(map));
            }
          }
          return;
        }

        if (it.type === "point_text" && g.type === "Point") {
          var divEl = document.createElement("div");
          divEl.className = "ml-sakuzu-div-icon";
          divEl.innerHTML = buildDivIconHtml(p);
          divEl.addEventListener("click", function (ev) {
            ev.stopPropagation();
            if (!activeToolMode) openSakuzuEditItem(it);
          });
          sakuzuDomMarkers.push(new maplibregl.Marker({ element: divEl, anchor: "center" }).setLngLat(g.coordinates).addTo(map));
          return;
        }

        var renderGeom = g;
        if (it.type === "line" && p._geodesic && g.type === "LineString") {
          renderGeom = { type: "LineString", coordinates: densifyGeodesicLine(g.coordinates, 24) };
        }
        var renderProps = Object.assign({}, p, { _itemId: it.id });
        sFeatures.push({ type: "Feature", geometry: renderGeom, properties: renderProps });

        if (group.showLabels && it.type === "point_circle" && g.type === "Point") {
          var clv = p[lKey];
          if (clv != null && String(clv).trim() !== "") {
            var clblEl = document.createElement("div");
            clblEl.className = "ml-sakuzu-point-label";
            clblEl.textContent = String(clv);
            clblEl.style.fontSize = lSize;
            sakuzuDomMarkers.push(new maplibregl.Marker({ element: clblEl, anchor: "bottom", offset: [0, -((Number(p.radius) || 8) + 4)] }).setLngLat(g.coordinates).addTo(map));
          }
        }
      });
    });

    var draftColor = (document.getElementById("sakuzuColorInput") || {}).value || "#e65100";
    var draftWeight = Number((document.getElementById("sakuzuWeightInput") || {}).value) || 3;
    var draftFill = (document.getElementById("sakuzuFillColorInput") || {}).value || draftColor;
    var draftFillOp = Math.max(0, Math.min(1, 1 - (Number((document.getElementById("sakuzuFillOpacityInput") || {}).value) || 75) / 100));

    if ((activeToolMode === "sakuzu-line" || activeToolMode === "sakuzu-freehand") && sakuzuDraft.length >= 2) {
      sFeatures.push({ type: "Feature", geometry: { type: "LineString", coordinates: sakuzuDraft }, properties: { color: draftColor, weight: draftWeight, opacity: 1 } });
    } else if (activeToolMode === "sakuzu-polygon" && sakuzuDraft.length >= 3) {
      sFeatures.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [sakuzuDraft.concat([sakuzuDraft[0]])] }, properties: { color: draftColor, weight: draftWeight, fillColor: draftFill, fillOpacity: draftFillOp } });
    }

    // 線・面のラバーバンドプレビュー（本家 L.Draw.Polyline / Polygon 準拠）
    if (activeToolMode === "sakuzu-line" && sakuzuDraft.length >= 1 && sakuzuHoverCoord) {
      sFeatures.push({ type: "Feature", geometry: { type: "LineString", coordinates: [sakuzuDraft[sakuzuDraft.length - 1], sakuzuHoverCoord] }, properties: { color: draftColor, weight: draftWeight, opacity: 0.55 } });
    } else if (activeToolMode === "sakuzu-polygon" && sakuzuDraft.length >= 1 && sakuzuHoverCoord) {
      var previewPts = sakuzuDraft.concat([sakuzuHoverCoord]);
      if (previewPts.length >= 3) {
        sFeatures.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [previewPts.concat([previewPts[0]])] }, properties: { color: draftColor, weight: draftWeight, opacity: 0.55, fillColor: draftFill, fillOpacity: draftFillOp * 0.6 } });
      } else {
        sFeatures.push({ type: "Feature", geometry: { type: "LineString", coordinates: previewPts }, properties: { color: draftColor, weight: draftWeight, opacity: 0.55 } });
      }
    } else if (activeToolMode === "sakuzu-polyinner") {
      var holePts = sakuzuHoverCoord ? sakuzuPolyInnerDraft.concat([sakuzuHoverCoord]) : sakuzuPolyInnerDraft.slice();
      if (holePts.length >= 3) {
        sFeatures.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [holePts.concat([holePts[0]])] }, properties: { color: "#0017c1", weight: 2, opacity: 0.9, fillColor: "#ffffff", fillOpacity: 0.45, _lineType: "dash" } });
      } else if (holePts.length >= 2) {
        sFeatures.push({ type: "Feature", geometry: { type: "LineString", coordinates: holePts }, properties: { color: "#0017c1", weight: 2, opacity: 0.9, _lineType: "dash" } });
      }
      sakuzuPolyInnerDraft.forEach(function (c) {
        sFeatures.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: { _markerType: "CircleMarker", color: "#0017c1", radius: 4, fillColor: "#fff", fillOpacity: 1, weight: 2 } });
      });
    }

    // 円のドラッグ描画プレビュー（本家 L.Draw.Circle 準拠）
    if (activeToolMode === "sakuzu-circle" && circleDragCenter && circleDragRadiusM > 1) {
      sFeatures.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [geodesicCircleRing(circleDragCenter[0], circleDragCenter[1], circleDragRadiusM, 96)] }, properties: { color: draftColor, weight: draftWeight, opacity: 0.85, fillColor: draftFill, fillOpacity: draftFillOp } });
      sFeatures.push({ type: "Feature", geometry: { type: "Point", coordinates: circleDragCenter }, properties: { _markerType: "CircleMarker", color: draftColor, radius: 4, fillColor: "#fff", fillOpacity: 1, weight: 2 } });
    }

    if (activeToolMode !== "sakuzu-freehand" && activeToolMode !== "sakuzu-polyinner") {
      sakuzuDraft.forEach(function (c) {
        sFeatures.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: { _markerType: "CircleMarker", color: draftColor, radius: 4, fillColor: "#fff", fillOpacity: 1, weight: 2 } });
      });
    }

    if (sFeatures.length > 0) {
      ensureGeojsonOverlay("ml-sakuzu-src", { type: "FeatureCollection", features: sFeatures }, [
        { id: "ml-sakuzu-fill", type: "fill", source: "ml-sakuzu-src", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": ["coalesce", ["get", "fillColor"], "#e65100"], "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.25] } },
        { id: "ml-sakuzu-line", type: "line", source: "ml-sakuzu-src", filter: ["all", ["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]], ["==", ["coalesce", ["get", "_lineType"], "normal"], "normal"]], paint: { "line-color": ["coalesce", ["get", "color"], "#e65100"], "line-width": ["coalesce", ["get", "weight"], 3], "line-opacity": ["coalesce", ["get", "opacity"], 1] } },
        { id: "ml-sakuzu-line-dash", type: "line", source: "ml-sakuzu-src", filter: ["all", ["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]], ["==", ["get", "_lineType"], "dash"]], paint: { "line-color": ["coalesce", ["get", "color"], "#e65100"], "line-width": ["coalesce", ["get", "weight"], 3], "line-opacity": ["coalesce", ["get", "opacity"], 1], "line-dasharray": [4, 2] } },
        { id: "ml-sakuzu-line-dot", type: "line", source: "ml-sakuzu-src", filter: ["all", ["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]], ["==", ["get", "_lineType"], "dot"]], paint: { "line-color": ["coalesce", ["get", "color"], "#e65100"], "line-width": ["coalesce", ["get", "weight"], 3], "line-opacity": ["coalesce", ["get", "opacity"], 1], "line-dasharray": [1, 2] } },
        { id: "ml-sakuzu-pt", type: "circle", source: "ml-sakuzu-src", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": ["coalesce", ["get", "radius"], 6], "circle-color": ["coalesce", ["get", "fillColor"], ["get", "color"], "#e65100"], "circle-opacity": ["coalesce", ["get", "fillOpacity"], 0.9], "circle-stroke-width": ["coalesce", ["get", "weight"], 1.5], "circle-stroke-color": ["case", ["has", "strokeColor"], ["get", "strokeColor"], "#ffffff"] } }
      ]);
    } else {
      removeGeojsonOverlay("ml-sakuzu-src", ["ml-sakuzu-fill", "ml-sakuzu-line", "ml-sakuzu-line-dash", "ml-sakuzu-line-dot", "ml-sakuzu-pt"]);
    }
  }

  var SAKUZU_TYPE_LABELS = {
    point: "点",
    point_circle: "円ﾏｰｶｰ",
    line: "線",
    polygon: "面",
    circle: "円",
    point_text: "文字",
    freehand: "自由線"
  };

  var SAKUZU_GUIDES = {
    point: "編集後、「OK」で確定します（地図上のハンドルで移動可）",
    point_circle: "編集後、「OK」で確定します（地図上のハンドルで移動可）",
    line: "編集後、「OK」で確定します（頂点ハンドルをドラッグして変形可）",
    polygon: "編集後、「OK」で確定します（頂点ハンドルをドラッグして変形可）",
    circle: "中心・外周ハンドルをドラッグして移動／半径変更できます",
    point_text: "表示テキスト・色・サイズを調整し、「OK」で確定します",
    freehand: "編集後、「OK」で確定します"
  };

  function makeEditHandleEl(extraClass) {
    var el = document.createElement("div");
    el.className = "ml-edit-handle" + (extraClass ? " " + extraClass : "");
    return el;
  }

  function refreshSakuzuEditHandles() {
    clearMarkers(sakuzuEditHandles);
    if (!sakuzuEditingId) return;
    var item = findSakuzuItem(sakuzuEditingId);
    if (!item || !item.feature || !item.feature.geometry) return;
    var g = item.feature.geometry;
    var p = item.feature.properties || {};

    if (item.type === "circle" && p._center) {
      var center = p._center;
      var radiusM = p._radiusM || 1000;
      var centerMarker = new maplibregl.Marker({ element: makeEditHandleEl("is-center"), draggable: true })
        .setLngLat(center)
        .addTo(map);
      var edgePt = vincentyDirect(center[1], center[0], 90, radiusM);
      var resizeMarker = new maplibregl.Marker({ element: makeEditHandleEl("is-resize"), draggable: true })
        .setLngLat([edgePt.lng, edgePt.lat])
        .addTo(map);

      centerMarker.on("drag", function () {
        var ll = centerMarker.getLngLat();
        p._center = [ll.lng, ll.lat];
        g.coordinates = [geodesicCircleRing(ll.lng, ll.lat, p._radiusM || radiusM, 96)];
        var np = vincentyDirect(ll.lat, ll.lng, 90, p._radiusM || radiusM);
        resizeMarker.setLngLat([np.lng, np.lat]);
        refreshDrawLayers();
      });
      resizeMarker.on("drag", function () {
        var ll = resizeMarker.getLngLat();
        var dist = Math.max(1, vincentyInverse(p._center[1], p._center[0], ll.lat, ll.lng).distance);
        p._radiusM = Math.round(dist);
        g.coordinates = [geodesicCircleRing(p._center[0], p._center[1], p._radiusM, 96)];
        setSakuzuCircleRadiusInput(p._radiusM);
        refreshDrawLayers();
      });
      sakuzuEditHandles.push(centerMarker, resizeMarker);
    } else if (g.type === "Point") {
      var pm = new maplibregl.Marker({ element: makeEditHandleEl("is-center"), draggable: true })
        .setLngLat(g.coordinates)
        .addTo(map);
      pm.on("drag", function () {
        var ll = pm.getLngLat();
        g.coordinates = [ll.lng, ll.lat];
        refreshDrawLayers();
      });
      sakuzuEditHandles.push(pm);
    } else if (g.type === "LineString" && item.type !== "freehand") {
      g.coordinates.forEach(function (coord, idx) {
        var vm = new maplibregl.Marker({ element: makeEditHandleEl(), draggable: true })
          .setLngLat(coord)
          .addTo(map);
        vm.on("drag", function () {
          var ll = vm.getLngLat();
          g.coordinates[idx] = [ll.lng, ll.lat];
          refreshDrawLayers();
        });
        sakuzuEditHandles.push(vm);
      });
    } else if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
      g.coordinates.forEach(function (ring, ringIdx) {
        if (!Array.isArray(ring)) return;
        var len = ring.length > 1 ? ring.length - 1 : ring.length;
        for (var i = 0; i < len; i++) {
          (function (rIdx, idx) {
            var vm = new maplibregl.Marker({ element: makeEditHandleEl(rIdx > 0 ? "is-resize" : ""), draggable: true })
              .setLngLat(ring[idx])
              .addTo(map);
            vm.on("drag", function () {
              var ll = vm.getLngLat();
              ring[idx] = [ll.lng, ll.lat];
              if (idx === 0 && ring.length > 1) ring[ring.length - 1] = [ll.lng, ll.lat];
              refreshDrawLayers();
            });
            sakuzuEditHandles.push(vm);
          })(ringIdx, i);
        }
      });
    }
  }

  function showSakuzuView(viewName) {
    if (viewName === "list") {
      if (sakuzuInfoEditDialog) sakuzuInfoEditDialog.style.display = "none";
      if (sakuzuSaveWindow) sakuzuSaveWindow.style.display = "none";
      if (sakuzuIconPopup) sakuzuIconPopup.style.display = "none";
    } else if (viewName === "edit") {
      if (sakuzuInfoEditDialog) sakuzuInfoEditDialog.style.display = "block";
    } else if (viewName === "save") {
      if (sakuzuSaveWindow) sakuzuSaveWindow.style.display = "block";
    }
  }

  function positionInfoEditDialogForItem(item) {
    if (!sakuzuInfoEditDialog || !item || !item.feature || !item.feature.geometry) return;
    var g = item.feature.geometry;
    var anchor = null;
    if (item.type === "circle" && item.feature.properties && item.feature.properties._center) {
      anchor = item.feature.properties._center;
    } else if (g.type === "Point") {
      anchor = g.coordinates;
    } else if (g.type === "LineString" && g.coordinates.length > 0) {
      anchor = g.coordinates[Math.floor(g.coordinates.length / 2)];
    } else if (g.type === "Polygon" && g.coordinates[0] && g.coordinates[0].length > 0) {
      anchor = g.coordinates[0][0];
    }
    var pt = anchor ? map.project(anchor) : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    var w = sakuzuInfoEditDialog.offsetWidth || 350;
    var h = sakuzuInfoEditDialog.offsetHeight || 360;
    var x = pt.x;
    var y = pt.y;
    if (item.type === "point" || item.type === "point_text") {
      if (y + h > window.innerHeight) y = y - h;
      else y += 36;
      x = x - Math.floor(w / 2);
    } else {
      x = x - Math.floor(w / 3);
      y = y - h;
    }
    if (x + w > window.innerWidth - 8) x = window.innerWidth - w - 8;
    if (y + h > window.innerHeight - 8) y = window.innerHeight - h - 8;
    if (x < 8) x = 8;
    if (y < 48) y = 48;
    sakuzuInfoEditDialog.style.left = Math.round(x) + "px";
    sakuzuInfoEditDialog.style.top = Math.round(y) + "px";
    sakuzuInfoEditDialog.style.right = "auto";
    sakuzuInfoEditDialog.style.transform = "none";
  }

  function configureSakuzuFields(drawType) {
    var show = function (id, on) {
      var el = document.getElementById(id);
      if (el) el.style.display = on ? "block" : "none";
    };
    show("sakuzuMarkerFields", drawType === "point");
    show("sakuzuTextFields", drawType === "point_text");
    show("sakuzuCircleFields", drawType === "circle");
    show("sakuzuMarkerRadiusFields", drawType === "point_circle");
    show("sakuzuLineFields", drawType === "point_circle" || drawType === "line" || drawType === "polygon" || drawType === "circle" || drawType === "freehand");
    show("sakuzuGeodesicRow", drawType === "line");
    show("sakuzuFillFields", drawType === "point_circle" || drawType === "polygon" || drawType === "circle");
    show("sakuzuPolyInnerWrap", drawType === "polygon");
    if (sakuzuPolyInnerOverlay) {
      sakuzuPolyInnerOverlay.style.display = activeToolMode === "sakuzu-polyinner" ? "block" : "none";
    }
    var remFrame = document.getElementById("sakuzuRemoveFrame");
    if (remFrame) remFrame.style.display = (sakuzuEditingId && !sakuzuEditIsNew) ? "block" : "none";
    var titleEl = document.getElementById("sakuzuInfoEditTitle");
    if (titleEl) {
      var lbl = SAKUZU_TYPE_LABELS[drawType] || "作図";
      titleEl.innerHTML = '<span class="strong">' + escapeHtml(lbl) + '</span>の情報入力';
    }
  }

  function syncSakuzuToolbarActive(drawType) {
    document.querySelectorAll("[data-sakuzu-type]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-sakuzu-type") === drawType);
    });
    var saveBtn = document.getElementById("sakuzuFileSaveBtn");
    if (saveBtn) saveBtn.classList.toggle("disabled", allSakuzuItems().length === 0);
  }

  function openSakuzuPanel() {
    if (!sakuzuPanel) return;
    populateSakuzuIconGrid();
    populateSakuzuFontSizes();
    sakuzuPanel.style.display = "block";
    setToolButtonOn("sakuzu", true);
    renderSakuzuList();
  }

  function stopPolyInnerMode() {
    sakuzuPolyInnerDraft = [];
    if (activeToolMode === "sakuzu-polyinner") {
      activeToolMode = null;
      sakuzuHoverCoord = null;
      map.doubleClickZoom.enable();
      hideDrawTooltip();
    }
    if (sakuzuPolyInnerOverlay) sakuzuPolyInnerOverlay.style.display = "none";
    refreshDrawLayers();
  }

  function closeSakuzuPanel() {
    stopPolyInnerMode();
    if (sakuzuEditingId) cancelSakuzuEdit();
    if (sakuzuPanel) sakuzuPanel.style.display = "none";
    if (sakuzuInfoEditDialog) sakuzuInfoEditDialog.style.display = "none";
    if (sakuzuLoadWindow) sakuzuLoadWindow.style.display = "none";
    if (sakuzuSaveWindow) sakuzuSaveWindow.style.display = "none";
    sakuzuDraft = [];
    sakuzuHoverCoord = null;
    circleDragCenter = null;
    hideDrawTooltip();
    syncSakuzuToolbarActive(null);
    if (activeToolMode && activeToolMode.indexOf("sakuzu-") === 0) {
      setActiveToolMode(null);
    }
    setToolButtonOn("sakuzu", false);
  }

  function openSakuzuEditItem(item, isNew) {
    if (!item) return;
    populateSakuzuIconGrid();
    populateSakuzuFontSizes();
    stopPolyInnerMode();
    if (sakuzuPanel) sakuzuPanel.style.display = "block";
    if (sakuzuIconPopup) sakuzuIconPopup.style.display = "none";
    setToolButtonOn("sakuzu", true);
    sakuzuEditingId = item.id;
    sakuzuEditIsNew = !!isNew;
    sakuzuEditSnapshot = isNew ? null : JSON.parse(JSON.stringify(item));
    sakuzuDraft = [];
    sakuzuHoverCoord = null;
    circleDragCenter = null;
    hideDrawTooltip();
    activeToolMode = null;
    map.dragPan.enable();
    map.doubleClickZoom.enable();
    map.getCanvas().style.cursor = "";
    var p = (item.feature && item.feature.properties) || {};
    document.getElementById("sakuzuNameInput").value = p.name || "";
    document.getElementById("sakuzuDescInput").value = p.description || "";
    var tbody = document.getElementById("sakuzuInfoTableBody");
    if (tbody) tbody.innerHTML = "";
    if (Array.isArray(p._table) && p._table.length > 0) {
      p._table.forEach(function (row) { addSakuzuInfoTableRow(row.key, row.value); });
      setSakuzuInfoMode("table");
    } else if (!p.description) {
      addSakuzuInfoTableRow("", "");
      setSakuzuInfoMode("table");
    } else {
      setSakuzuInfoMode("free");
    }
    if (item.type === "point") {
      setSelectedSymbol(p._iconUrl || DEFAULT_ICON_URL);
      var scEl = document.getElementById("sakuzuIconScaleSelect");
      if (scEl) {
        var scVal = (parseFloat(p._iconScale) || 1).toFixed(1);
        if (scEl.querySelector('option[value="' + scVal + '"]')) scEl.value = scVal;
        else scEl.value = "1.0";
      }
    }
    document.getElementById("sakuzuColorInput").value = normalizeCssColorToHex(p.color, "#e65100");
    var wEl = document.getElementById("sakuzuWeightInput");
    if (wEl) {
      var wStr = String(parseInt(p.weight, 10) || 3);
      if (wEl.querySelector('option[value="' + wStr + '"]')) wEl.value = wStr;
      else wEl.value = "3";
    }
    var lineTypeEl = document.getElementById("sakuzuLineTypeSelect");
    if (lineTypeEl) lineTypeEl.value = p._lineType || lineTypeFromDashArray(p._dashArray, p.weight);
    var geoVal = p._geodesic ? "1" : "0";
    var geoRad = document.querySelector('input[name="sakuzuGeodesic"][value="' + geoVal + '"]');
    if (geoRad) geoRad.checked = true;
    setSakuzuSliderVal("sakuzuLineOpacityInput", "sakuzuLineOpacityText", (1 - (p.opacity != null ? p.opacity : 1)) * 100);
    document.getElementById("sakuzuFillColorInput").value = normalizeCssColorToHex(p.fillColor || p.color, "#e65100");
    setSakuzuSliderVal("sakuzuFillOpacityInput", "sakuzuFillOpacityText", (1 - (p.fillOpacity != null ? p.fillOpacity : 0.25)) * 100);
    if (item.type === "point_text") {
      if (p._rawHtml) {
        setSakuzuTextHtmlMode(true, p._rawHtml);
      } else {
        setSakuzuTextHtmlMode(false);
        document.getElementById("sakuzuTextContent").value = p._text || p.name || "テキスト";
      }
      var tsEl = document.getElementById("sakuzuTextSize");
      if (tsEl) {
        var tsVal = String(Number(p._fontSize) || 15);
        if (tsEl.querySelector('option[value="' + tsVal + '"]')) tsEl.value = tsVal;
        else tsEl.value = "";
      }
      document.getElementById("sakuzuTextColor").value = normalizeCssColorToHex(p._textColor, "#000000");
      var bgEl = document.getElementById("sakuzuTextBgColor");
      if (bgEl) bgEl.value = normalizeCssColorToHex(p._textBgColor, "#ffffff");
      var bgTr = document.getElementById("sakuzuTextBgTransparent");
      if (bgTr) bgTr.checked = p._textBgTransparent !== false;
      sakuzuTextStyle.bold = !!p._textBold;
      sakuzuTextStyle.italic = !!p._textItalic;
      sakuzuTextStyle.underline = !!p._textUnderline;
      syncTextFormatButtons();
    }
    if (item.type === "point_circle") {
      document.getElementById("sakuzuMarkerRadius").value = p.radius || 8;
    }
    if (item.type === "circle" && p._radiusM) {
      setSakuzuCircleRadiusInput(p._radiusM);
    }
    configureSakuzuFields(item.type);
    syncSakuzuToolbarActive(item.type);
    showSakuzuView("edit");
    positionInfoEditDialogForItem(item);
    refreshDrawLayers();
    refreshSakuzuEditHandles();
    renderSakuzuList();
  }

  function applyLiveSakuzuEdit() {
    if (!sakuzuEditingId) return;
    var target = findSakuzuItem(sakuzuEditingId);
    if (!target) return;
    var newProps = getSakuzuProps((target.feature.properties && target.feature.properties.name) || "", target.type);
    if (target.type === "circle" && target.feature.properties._center) {
      newProps._center = target.feature.properties._center;
      target.feature.geometry.coordinates = [geodesicCircleRing(newProps._center[0], newProps._center[1], newProps._radiusM, 96)];
      updateCircleDiameterLabel(newProps._radiusM);
    }
    target.feature.properties = newProps;
    refreshDrawLayers();
    refreshSakuzuEditHandles();
  }

  function cancelSakuzuEdit() {
    stopPolyInnerMode();
    if (sakuzuEditingId) {
      if (sakuzuEditIsNew) {
        removeSakuzuItem(sakuzuEditingId);
      } else if (sakuzuEditSnapshot) {
        replaceSakuzuItem(sakuzuEditingId, sakuzuEditSnapshot);
      }
    }
    sakuzuEditingId = null;
    sakuzuEditSnapshot = null;
    sakuzuEditIsNew = false;
    clearMarkers(sakuzuEditHandles);
    refreshDrawLayers();
    renderSakuzuList();
    showSakuzuView("list");
    syncSakuzuToolbarActive(null);
  }

  function updateToolActionBar() {
    if (!toolActionBar || !toolActionText) return;
    if (!activeToolMode || activeToolMode.indexOf("sakuzu-") === 0) {
      toolActionBar.style.display = "none";
      return;
    }
    toolActionBar.style.display = "flex";
    var isMeasure = activeToolMode === "measure-dist" || activeToolMode === "measure-area";
    if (measureModeSwitch) measureModeSwitch.style.display = isMeasure ? "inline-flex" : "none";
    if (measureDistBtn) measureDistBtn.classList.toggle("on", activeToolMode === "measure-dist");
    if (measureAreaBtn) measureAreaBtn.classList.toggle("on", activeToolMode === "measure-area");
    if (toolDrawProfileBtn) toolDrawProfileBtn.style.display = activeToolMode === "danmen" ? "inline-block" : "none";
    if (toolFinishShapeBtn) toolFinishShapeBtn.style.display = "none";
    if (toolExportGeojsonBtn) toolExportGeojsonBtn.style.display = isMeasure ? "inline-block" : "none";
    if (toolExportKmlBtn) toolExportKmlBtn.style.display = isMeasure ? "inline-block" : "none";

    if (activeToolMode === "measure-dist") {
      toolActionText.textContent = measureCoords.length < 2
        ? "距離計測: 地図をクリック (" + measureCoords.length + "点)"
        : "総距離: " + formatDist(geodesicDistanceTotal(measureCoords)) + " (WGS84)";
    } else if (activeToolMode === "measure-area") {
      toolActionText.textContent = measureCoords.length < 3
        ? "面積計測: 3点以上クリック (" + measureCoords.length + "点)"
        : "面積: " + formatArea(geodesicAreaM2(measureCoords)) + " / 周長: " + formatDist(geodesicDistanceTotal(measureCoords.concat([measureCoords[0]])));
    } else if (activeToolMode === "danmen") {
      toolActionText.textContent = danmenCoords.length < 2
        ? "断面図: 2点以上クリック (" + danmenCoords.length + "点)"
        : "断面図: " + danmenCoords.length + "点 / " + formatDist(geodesicDistanceTotal(danmenCoords));
    } else if (activeToolMode === "pick-toukyoken") {
      toolActionText.textContent = "等距圏の基点を地図上でクリックしてください";
    } else if (activeToolMode === "pick-houiline") {
      toolActionText.textContent = "方位線の基点を地図上でクリックしてください";
    }
  }

  function getSakuzuProps(defaultName, drawType, useFreshDefaults) {
    var nameEl = document.getElementById("sakuzuNameInput");
    var descEl = document.getElementById("sakuzuDescInput");
    var color = useFreshDefaults ? "#e65100" : ((document.getElementById("sakuzuColorInput") || {}).value || "#e65100");
    var weight = useFreshDefaults ? 3 : (parseInt((document.getElementById("sakuzuWeightInput") || {}).value, 10) || 3);
    var lineType = useFreshDefaults ? "normal" : ((document.getElementById("sakuzuLineTypeSelect") || {}).value || "normal");
    var dashArray = dashArrayFromLineType(lineType, weight);
    var lineTransparency = useFreshDefaults ? 0 : Number((document.getElementById("sakuzuLineOpacityInput") || {}).value);
    var lineOp = isFinite(lineTransparency) ? Math.max(0, Math.min(1, 1 - lineTransparency / 100)) : 1;
    var fillColor = useFreshDefaults ? color : ((document.getElementById("sakuzuFillColorInput") || {}).value || color);
    var fillTransparency = useFreshDefaults ? 75 : Number((document.getElementById("sakuzuFillOpacityInput") || {}).value);
    var fillOp = isFinite(fillTransparency) ? Math.max(0, Math.min(1, 1 - fillTransparency / 100)) : 0.25;
    var geoRad = useFreshDefaults ? null : document.querySelector('input[name="sakuzuGeodesic"]:checked');
    var isGeodesic = geoRad ? geoRad.value === "1" : false;
    var tableRows = (!useFreshDefaults && sakuzuInfoMode === "table") ? readSakuzuInfoTable() : [];
    var props = {
      name: useFreshDefaults ? defaultName : ((nameEl && nameEl.value.trim()) || defaultName),
      description: (!useFreshDefaults && sakuzuInfoMode === "free") ? (descEl ? descEl.value.trim() : "") : "",
      color: color,
      weight: weight,
      opacity: lineOp,
      fillColor: fillColor,
      fillOpacity: fillOp,
      _lineType: lineType,
      _dashArray: dashArray,
      _drawType: drawType
    };
    if (tableRows.length > 0) {
      props._table = tableRows;
      tableRows.forEach(function (r) {
        if (r.key && r.key.charAt(0) !== "_" && r.key !== "name") props[r.key] = r.value;
      });
    }
    if (drawType === "point") {
      var scEl = useFreshDefaults ? null : document.getElementById("sakuzuIconScaleSelect");
      var scale = parseFloat(scEl ? scEl.value : "1.0");
      if (!isFinite(scale) || scale <= 0) scale = 1;
      props._iconUrl = useFreshDefaults ? DEFAULT_ICON_URL : (sakuzuSelectedIconUrl || DEFAULT_ICON_URL);
      props._iconScale = scale;
      props._markerType = "Icon";
    } else if (drawType === "point_circle") {
      props._markerType = "CircleMarker";
      props.radius = useFreshDefaults ? 8 : Math.max(3, Number((document.getElementById("sakuzuMarkerRadius") || {}).value) || 8);
      props.strokeColor = color;
    } else if (drawType === "point_text") {
      var bgTr = useFreshDefaults ? null : document.getElementById("sakuzuTextBgTransparent");
      props._markerType = "DivIcon";
      if (!useFreshDefaults && sakuzuTextHtmlMode) {
        props._rawHtml = (document.getElementById("sakuzuTextContent") || {}).value || "";
        props._text = props._rawHtml;
      } else {
        props._rawHtml = "";
        props._text = useFreshDefaults ? "テキスト" : ((document.getElementById("sakuzuTextContent") || {}).value || "テキスト");
      }
      props._fontSize = useFreshDefaults ? 15 : Math.max(8, Math.min(92, Number((document.getElementById("sakuzuTextSize") || {}).value) || 15));
      props._textColor = useFreshDefaults ? "#000000" : ((document.getElementById("sakuzuTextColor") || {}).value || "#000000");
      props._textBgColor = useFreshDefaults ? "#ffffff" : ((document.getElementById("sakuzuTextBgColor") || {}).value || "#ffffff");
      props._textBgTransparent = bgTr ? !!bgTr.checked : true;
      props._textBold = useFreshDefaults ? false : !!sakuzuTextStyle.bold;
      props._textItalic = useFreshDefaults ? false : !!sakuzuTextStyle.italic;
      props._textUnderline = useFreshDefaults ? false : !!sakuzuTextStyle.underline;
      if (!props.name) props.name = props._text;
    } else if (drawType === "line") {
      props._geodesic = isGeodesic;
    } else if (drawType === "circle") {
      props._markerType = "Circle";
      props._radiusM = getSakuzuCircleRadiusM();
    }
    return props;
  }

  function commitSakuzuDraft() {
    if (sakuzuEditingId) {
      stopPolyInnerMode();
      applyLiveSakuzuEdit();
      sakuzuEditingId = null;
      sakuzuEditSnapshot = null;
      sakuzuEditIsNew = false;
      clearMarkers(sakuzuEditHandles);
      refreshDrawLayers();
      renderSakuzuList();
      showSakuzuView("list");
      syncSakuzuToolbarActive(null);
      showToast("作図を保存しました");
      return;
    }

    var drawnGroup = ensureDrawnGroup();
    var createdItem = null;
    if ((activeToolMode === "sakuzu-line" || activeToolMode === "sakuzu-freehand") && sakuzuDraft.length >= 2) {
      var dt = activeToolMode === "sakuzu-freehand" ? "freehand" : "line";
      createdItem = {
        id: "sz_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        groupId: drawnGroup.id,
        type: dt,
        visible: true,
        feature: {
          type: "Feature",
          geometry: { type: "LineString", coordinates: sakuzuDraft.slice() },
          properties: getSakuzuProps((dt === "freehand" ? "フリーハンド " : "線 ") + (drawnGroup.items.length + 1), dt, true)
        }
      };
      drawnGroup.items.push(createdItem);
      sakuzuDraft = [];
    } else if (activeToolMode === "sakuzu-polygon" && sakuzuDraft.length >= 3) {
      createdItem = {
        id: "sz_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        groupId: drawnGroup.id,
        type: "polygon",
        visible: true,
        feature: {
          type: "Feature",
          geometry: { type: "Polygon", coordinates: [sakuzuDraft.concat([sakuzuDraft[0]])] },
          properties: getSakuzuProps("面 " + (drawnGroup.items.length + 1), "polygon", true)
        }
      };
      drawnGroup.items.push(createdItem);
      sakuzuDraft = [];
    }
    sakuzuHoverCoord = null;
    hideDrawTooltip();
    if (createdItem) {
      openSakuzuEditItem(createdItem, true);
    } else {
      refreshDrawLayers();
      renderSakuzuList();
      showSakuzuView("list");
      setActiveToolMode(null);
      syncSakuzuToolbarActive(null);
    }
  }

  function commitPolyInnerHole() {
    if (!sakuzuEditingId) {
      stopPolyInnerMode();
      return;
    }
    var target = findSakuzuItem(sakuzuEditingId);
    if (!target || target.type !== "polygon" || sakuzuPolyInnerDraft.length < 3) {
      showToast("穴を作成するには3点以上クリックしてください");
      return;
    }
    target.feature.geometry.coordinates.push(sakuzuPolyInnerDraft.concat([sakuzuPolyInnerDraft[0]]));
    stopPolyInnerMode();
    refreshSakuzuEditHandles();
    showToast("ポリゴンを中抜きしました");
  }

  function setActiveToolMode(mode) {
    activeToolMode = mode;
    sakuzuHoverCoord = null;
    circleDragCenter = null;
    circleDragRadiusM = 0;
    if (mode !== "sakuzu-freehand" && mode !== "sakuzu-circle") {
      freehandDrawing = false;
      map.dragPan.enable();
    } else {
      map.dragPan.disable();
    }
    if (mode === "sakuzu-line" || mode === "sakuzu-polygon" || mode === "sakuzu-polyinner") {
      map.doubleClickZoom.disable();
    } else {
      map.doubleClickZoom.enable();
    }
    if (!mode) hideDrawTooltip();
    setToolButtonOn("measure", mode === "measure-dist" || mode === "measure-area");
    setToolButtonOn("danmen", mode === "danmen");
    setToolButtonOn("sakuzu", (sakuzuPanel && sakuzuPanel.style.display !== "none") || (!!mode && mode.indexOf("sakuzu-") === 0));
    if (!mode) map.getCanvas().style.cursor = "";
    refreshDrawLayers();
    updateToolActionBar();
  }

  function flyToSakuzuGroup(group) {
    var bounds = new maplibregl.LngLatBounds();
    var hasPt = false;
    var extendCoord = function (c) {
      if (Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number") {
        bounds.extend([c[0], c[1]]);
        hasPt = true;
      }
    };
    group.items.forEach(function (it) {
      var g = it.feature && it.feature.geometry;
      if (!g) return;
      if (g.type === "Point") extendCoord(g.coordinates);
      else if (g.type === "LineString") g.coordinates.forEach(extendCoord);
      else if (g.type === "Polygon") g.coordinates.forEach(function (ring) { ring.forEach(extendCoord); });
    });
    if (hasPt) {
      map.fitBounds(bounds, { padding: 60, maxZoom: 15 });
    }
  }

  function renderSakuzuList() {
    var listEl = document.getElementById("sakuzuFeatureList");
    var saveBtn = document.getElementById("sakuzuFileSaveBtn");
    var totalCount = allSakuzuItems().length;
    if (saveBtn) saveBtn.classList.toggle("disabled", totalCount === 0);
    if (!listEl) return;
    listEl.innerHTML = "";

    var drawn = ensureDrawnGroup();
    var groupsToShow = sakuzuGroups.filter(function (g) { return g.isDrawnGroup || g.items.length > 0; });
    if (groupsToShow.length === 0) groupsToShow = [drawn];

    groupsToShow.forEach(function (group) {
      var layerCount = group.items.length;
      var isEditingGroup = group.items.some(function (it) { return it.id === sakuzuEditingId; });
      var li = document.createElement("li");
      if (isEditingGroup || group.expanded) li.className = "editing";

      var table = document.createElement("table");
      table.style.width = "100%";
      var tbody = document.createElement("tbody");

      // Row 1 (本家 GSI.SakuzuDialog._refreshList と同一構造)
      var tr1 = document.createElement("tr");
      var tdTitle = document.createElement("td");
      tdTitle.style.cssText = "width:100%;word-break:break-all;";
      var folder = document.createElement("div");
      folder.className = "folder";
      folder.style.wordBreak = "break-all";

      var chkId = "ml_sakuzu_chk_" + group.id;
      var chk = document.createElement("input");
      chk.type = "checkbox";
      chk.id = chkId;
      chk.className = "normalcheck";
      chk.checked = group.visible;
      chk.addEventListener("change", function () {
        group.visible = chk.checked;
        refreshDrawLayers();
      });

      var lbl = document.createElement("label");
      lbl.setAttribute("for", chkId);
      lbl.className = "title";
      lbl.textContent = group.title;
      lbl.style.cursor = "pointer";

      var spanTitle = document.createElement("span");
      spanTitle.className = "title";
      spanTitle.textContent = group.title;
      spanTitle.title = "クリックで全体を表示";
      spanTitle.addEventListener("click", function () { flyToSakuzuGroup(group); });

      folder.appendChild(chk);
      folder.appendChild(lbl);
      folder.appendChild(spanTitle);
      tdTitle.appendChild(folder);
      tr1.appendChild(tdTitle);

      var tdNum = document.createElement("td");
      tdNum.style.textAlign = "right";
      var num = document.createElement("span");
      num.className = "num";
      num.textContent = String(layerCount);
      tdNum.appendChild(num);
      tr1.appendChild(tdNum);

      var btnCls = "normalbutton sakuzubutton" + (layerCount <= 0 ? " disabled" : "");

      var tdEdit = document.createElement("td");
      var editBtn = document.createElement("a");
      editBtn.href = "javascript:void(0);";
      editBtn.className = btnCls + " editbutton";
      editBtn.textContent = "編集";
      editBtn.addEventListener("click", function () {
        if (layerCount <= 0) return;
        if (layerCount === 1) {
          openSakuzuEditItem(group.items[0]);
        } else {
          group.expanded = !group.expanded;
          renderSakuzuList();
          if (group.expanded) showToast("地図上または一覧の作図をクリックして編集してください");
        }
      });
      tdEdit.appendChild(editBtn);
      tr1.appendChild(tdEdit);

      var tdDel = document.createElement("td");
      var delBtn = document.createElement("a");
      delBtn.href = "javascript:void(0);";
      delBtn.className = btnCls;
      delBtn.textContent = "削除";
      delBtn.addEventListener("click", function () {
        if (layerCount <= 0) return;
        if (group.isDrawnGroup) {
          group.items = [];
          group.expanded = false;
        } else {
          sakuzuGroups = sakuzuGroups.filter(function (g) { return g.id !== group.id; });
        }
        if (isEditingGroup) {
          sakuzuEditingId = null;
          clearMarkers(sakuzuEditHandles);
          showSakuzuView("list");
        }
        refreshDrawLayers();
        renderSakuzuList();
      });
      tdDel.appendChild(delBtn);
      tr1.appendChild(tdDel);
      tbody.appendChild(tr1);

      // Row 2: アイコンのラベルを表示 + ラベル選択 + 大/中/小
      var tr2 = document.createElement("tr");
      var tdOpt = document.createElement("td");
      tdOpt.setAttribute("colspan", "4");
      tdOpt.setAttribute("align", "right");

      var lblChkId = "ml_sakuzu_lblchk_" + group.id;
      var lblChk = document.createElement("input");
      lblChk.type = "checkbox";
      lblChk.id = lblChkId;
      lblChk.className = "normalcheck";
      lblChk.checked = !!group.showLabels;
      var lblTxt = document.createElement("label");
      lblTxt.setAttribute("for", lblChkId);
      lblTxt.textContent = "アイコンのラベルを表示";

      var keyDiv = document.createElement("div");
      keyDiv.style.display = group.showLabels ? "block" : "none";
      var keyLbl = document.createElement("label");
      keyLbl.textContent = "ラベル選択:";
      var keySelect = document.createElement("select");
      discoverGroupLabelKeys(group).forEach(function (k) {
        var opt = document.createElement("option");
        opt.value = k;
        opt.textContent = k;
        if (k === (group.labelKey || "name")) opt.selected = true;
        keySelect.appendChild(opt);
      });
      keySelect.addEventListener("change", function () {
        group.labelKey = keySelect.value;
        refreshDrawLayers();
      });
      keyDiv.appendChild(keyLbl);
      keyDiv.appendChild(keySelect);

      lblChk.addEventListener("change", function () {
        group.showLabels = lblChk.checked;
        keyDiv.style.display = lblChk.checked ? "block" : "none";
        refreshDrawLayers();
      });

      var szFrame = document.createElement("div");
      szFrame.className = "labelsizeframe";
      [
        { key: "large", cls: "large", text: "大" },
        { key: "middle", cls: "middle", text: "中" },
        { key: "small", cls: "small", text: "小" }
      ].forEach(function (sz) {
        var a = document.createElement("a");
        a.href = "javascript:void(0);";
        a.className = sz.cls + ((group.labelSize || "middle") === sz.key ? " active" : "");
        a.textContent = sz.text;
        a.addEventListener("click", function () {
          group.labelSize = sz.key;
          refreshDrawLayers();
          renderSakuzuList();
        });
        szFrame.appendChild(a);
      });

      tdOpt.appendChild(lblChk);
      tdOpt.appendChild(lblTxt);
      tdOpt.appendChild(keyDiv);
      tdOpt.appendChild(szFrame);
      tr2.appendChild(tdOpt);
      tbody.appendChild(tr2);

      table.appendChild(tbody);
      li.appendChild(table);

      if (group.expanded && group.items.length > 0) {
        var subUl = document.createElement("ul");
        subUl.className = "ml-sakuzu-group-subitems";
        group.items.forEach(function (item) {
          var sli = document.createElement("li");
          if (item.id === sakuzuEditingId) sli.className = "is-editing";
          var sTitle = document.createElement("span");
          sTitle.className = "ml-sakuzu-subitem-title";
          sTitle.textContent = (item.feature.properties && item.feature.properties.name) || SAKUZU_TYPE_LABELS[item.type] || "無題";
          sTitle.addEventListener("click", function () { openSakuzuEditItem(item); });
          var sDel = document.createElement("a");
          sDel.href = "javascript:void(0);";
          sDel.className = "normalbutton sakuzubutton";
          sDel.textContent = "×";
          sDel.title = "この作図を削除";
          sDel.addEventListener("click", function () {
            removeSakuzuItem(item.id);
            if (sakuzuEditingId === item.id) {
              sakuzuEditingId = null;
              clearMarkers(sakuzuEditHandles);
              showSakuzuView("list");
            }
            refreshDrawLayers();
            renderSakuzuList();
          });
          sli.appendChild(sTitle);
          sli.appendChild(sDel);
          subUl.appendChild(sli);
        });
        li.appendChild(subUl);
      }

      listEl.appendChild(li);
    });
  }

  function getCurrentExportFeatures() {
    if (activeToolMode === "measure-dist" || activeToolMode === "measure-area") {
      if (activeToolMode === "measure-area" && measureCoords.length >= 3) {
        return [{ type: "Feature", geometry: { type: "Polygon", coordinates: [measureCoords.concat([measureCoords[0]])] }, properties: { name: "面積計測 " + formatArea(geodesicAreaM2(measureCoords)) } }];
      }
      if (measureCoords.length >= 2) {
        return [{ type: "Feature", geometry: { type: "LineString", coordinates: measureCoords }, properties: { name: "距離計測 " + formatDist(geodesicDistanceTotal(measureCoords)) } }];
      }
      return [];
    }
    return allSakuzuItems().map(function (it) { return itemToGsiGeoJSON(it); });
  }

  function exportFeatures(fmt) {
    var feats = getCurrentExportFeatures();
    if (feats.length === 0) {
      showToast("保存するデータがありません");
      return;
    }
    if (fmt === "kml") {
      downloadBlob(featuresToKml(feats, "SeisMaps"), "seismaps_" + Date.now() + ".kml", "application/vnd.google-earth.kml+xml");
      showToast("KML を保存しました");
    } else {
      downloadBlob(JSON.stringify({ type: "FeatureCollection", features: feats }, null, 2), "seismaps_" + Date.now() + ".geojson", "application/geo+json");
      showToast("GeoJSON を保存しました");
    }
  }

  /* ------------------------------------------------------------------
   * 10. 断面図 SVG レンダリング + ホバー地図連動 + 出力
   * ------------------------------------------------------------------ */
  function sampleDanmenPath(coords, maxSamples) {
    var segLens = [];
    var total = 0;
    for (var i = 1; i < coords.length; i++) {
      var d = vincentyInverse(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]).distance;
      segLens.push(d);
      total += d;
    }
    if (total === 0) return [{ coord: coords[0], dist: 0 }];
    var steps = Math.min(maxSamples - 1, Math.max(20, Math.round(total / 250)));
    var samples = [];
    for (var s = 0; s <= steps; s++) {
      var target = (total * s) / steps;
      var acc = 0;
      for (var j = 0; j < segLens.length; j++) {
        if (acc + segLens[j] >= target || j === segLens.length - 1) {
          var t = segLens[j] > 0 ? Math.max(0, Math.min(1, (target - acc) / segLens[j])) : 0;
          samples.push({
            dist: target,
            coord: [
              coords[j][0] + (coords[j + 1][0] - coords[j][0]) * t,
              coords[j][1] + (coords[j + 1][1] - coords[j][1]) * t
            ]
          });
          break;
        }
        acc += segLens[j];
      }
    }
    return samples;
  }

  function drawDanmenSvg() {
    var summaryEl = document.getElementById("danmenSummary");
    var chartEl = document.getElementById("danmenChart");
    var hoverEl = document.getElementById("danmenHoverInfo");
    if (!summaryEl || !chartEl) return;
    var valid = danmenResults.filter(function (r) { return r.elev !== null; });
    if (valid.length < 2) {
      summaryEl.textContent = "標高データを取得できませんでした（海上または通信制限の可能性があります）。";
      chartEl.innerHTML = "";
      return;
    }

    var baseRadio = document.querySelector('input[name="danmenBase"]:checked');
    var useZero = baseRadio && baseRadio.value === "zero";
    var flatCheck = document.getElementById("danmenFlatCheck");
    var isFlat = flatCheck && flatCheck.checked;

    var maxD = danmenResults[danmenResults.length - 1].dist || 1;
    var rawMinE = Math.min.apply(null, valid.map(function (r) { return r.elev; }));
    var rawMaxE = Math.max.apply(null, valid.map(function (r) { return r.elev; }));
    var minE = useZero ? Math.min(0, rawMinE) : rawMinE;
    var maxE = rawMaxE;
    if (isFlat) {
      maxE = minE + maxD;
    } else if (minE === maxE) {
      minE -= 10;
      maxE += 10;
    }

    summaryEl.textContent =
      "総距離: " + formatDist(maxD) +
      " ／ 最低標高: " + rawMinE.toFixed(1) + " m" +
      " ／ 最高標高: " + rawMaxE.toFixed(1) + " m" +
      " ／ 点数: " + valid.length;

    var W = 540, H = 240, PL = 56, PR = 20, PT = 18, PB = 34;
    var plotW = W - PL - PR;
    var plotH = H - PT - PB;
    var xOf = function (d) { return PL + (d / maxD) * plotW; };
    var yOf = function (e) { return PT + (1 - (e - minE) / (maxE - minE)) * plotH; };

    var linePts = valid.map(function (r) { return xOf(r.dist).toFixed(1) + "," + yOf(r.elev).toFixed(1); }).join(" ");
    var areaPts = xOf(valid[0].dist).toFixed(1) + "," + (H - PB) + " " + linePts + " " + xOf(valid[valid.length - 1].dist).toFixed(1) + "," + (H - PB);

    // 補助グリッド
    var grid = "";
    for (var g = 0; g <= 4; g++) {
      var gy = PT + (plotH * g) / 4;
      var gv = maxE - ((maxE - minE) * g) / 4;
      grid += '<line x1="' + PL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - PR) + '" y2="' + gy.toFixed(1) + '" stroke="#e0e0e0" stroke-width="1"/>';
      grid += '<text x="' + (PL - 6) + '" y="' + (gy + 3.5).toFixed(1) + '" font-size="10" text-anchor="end" fill="#555">' + Math.round(gv) + 'm</text>';
    }

    chartEl.innerHTML =
      '<svg id="danmenSvg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="標高断面図">' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#fafafa"/>' +
      grid +
      '<line x1="' + PL + '" y1="' + PT + '" x2="' + PL + '" y2="' + (H - PB) + '" stroke="#666" stroke-width="1"/>' +
      '<line x1="' + PL + '" y1="' + (H - PB) + '" x2="' + (W - PR) + '" y2="' + (H - PB) + '" stroke="#666" stroke-width="1"/>' +
      '<text x="' + PL + '" y="' + (H - 12) + '" font-size="10" fill="#555">0</text>' +
      '<text x="' + (PL + plotW / 2) + '" y="' + (H - 12) + '" font-size="10" text-anchor="middle" fill="#555">' + formatDist(maxD / 2) + '</text>' +
      '<text x="' + (W - PR) + '" y="' + (H - 12) + '" font-size="10" text-anchor="end" fill="#555">' + formatDist(maxD) + '</text>' +
      '<polygon points="' + areaPts + '" fill="rgba(0,23,193,0.14)"/>' +
      '<polyline points="' + linePts + '" fill="none" stroke="#0017c1" stroke-width="2"/>' +
      '<line id="danmenCrossX" x1="-10" y1="' + PT + '" x2="-10" y2="' + (H - PB) + '" stroke="#d32f2f" stroke-width="1" stroke-dasharray="3,2"/>' +
      '<circle id="danmenDot" cx="-10" cy="-10" r="4" fill="#d32f2f" stroke="#fff" stroke-width="1.5"/>' +
      '</svg>';

    var svgEl = document.getElementById("danmenSvg");
    var crossX = document.getElementById("danmenCrossX");
    var dot = document.getElementById("danmenDot");
    if (svgEl) {
      svgEl.addEventListener("pointermove", function (e) {
        var rect = svgEl.getBoundingClientRect();
        var sx = ((e.clientX - rect.left) / rect.width) * W;
        var ratio = Math.max(0, Math.min(1, (sx - PL) / plotW));
        var targetD = ratio * maxD;
        var best = valid[0];
        var bestDiff = Math.abs(best.dist - targetD);
        for (var i = 1; i < valid.length; i++) {
          var diff = Math.abs(valid[i].dist - targetD);
          if (diff < bestDiff) { best = valid[i]; bestDiff = diff; }
        }
        var cx = xOf(best.dist);
        var cy = yOf(best.elev);
        if (crossX) { crossX.setAttribute("x1", cx); crossX.setAttribute("x2", cx); }
        if (dot) { dot.setAttribute("cx", cx); dot.setAttribute("cy", cy); }
        if (hoverEl) {
          hoverEl.textContent =
            "距離: " + formatDist(best.dist) +
            " ／ 標高: " + best.elev.toFixed(1) + " m" +
            " ／ データ: " + best.hsrc +
            " (" + best.lat.toFixed(5) + ", " + best.lng.toFixed(5) + ")";
        }
        if (!danmenHoverMarker) {
          danmenHoverMarker = new maplibregl.Marker({ color: "#d32f2f", scale: 0.7 }).setLngLat([best.lng, best.lat]).addTo(map);
        } else {
          danmenHoverMarker.setLngLat([best.lng, best.lat]);
        }
      });
      svgEl.addEventListener("pointerleave", function () {
        if (danmenHoverMarker) { danmenHoverMarker.remove(); danmenHoverMarker = null; }
      });
    }
  }

  function runDanmenProfile() {
    if (danmenCoords.length < 2) {
      showToast("2点以上クリックして経路を指定してください");
      return;
    }
    var summaryEl = document.getElementById("danmenSummary");
    var chartEl = document.getElementById("danmenChart");
    if (summaryEl) summaryEl.textContent = "DEM タイルから標高を取得中...";
    if (chartEl) chartEl.innerHTML = "";
    openDialog("danmenModal");

    var samples = sampleDanmenPath(danmenCoords, 80);
    Promise.all(samples.map(function (pt) {
      return fetchElevationPoint(pt.coord[1], pt.coord[0]).then(function (res) {
        return { dist: pt.dist, lng: pt.coord[0], lat: pt.coord[1], elev: res.elev, hsrc: res.hsrc };
      });
    })).then(function (results) {
      danmenResults = results;
      drawDanmenSvg();
    });
  }

  function saveDanmenPng() {
    var svgEl = document.getElementById("danmenSvg");
    if (!svgEl) return;
    var xml = new XMLSerializer().serializeToString(svgEl);
    var url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    var img = new Image();
    img.onload = function () {
      var c = document.createElement("canvas");
      c.width = 1080;
      c.height = 480;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(function (blob) {
        if (blob) downloadBlob(blob, "danmen_" + Date.now() + ".png", "image/png");
      });
    };
    img.src = url;
  }

  /* ------------------------------------------------------------------
   * 11. 並べて比較 / 重ねて比較（連動スイッチ付き）
   * ------------------------------------------------------------------ */
  function setCompareBasemap(id) {
    if (!compareMap) return;
    var bm = BASEMAPS.find(function (b) { return b.id === id; });
    if (!bm) return;
    compareMap.setStyle({
      version: 8,
      sources: { cmp_src: { type: "raster", tiles: bm.tiles || [bm.url], tileSize: 256, maxzoom: bm.maxZoom } },
      layers: [{ id: "cmp_layer", type: "raster", source: "cmp_src" }]
    });
  }

  function isCompareSyncEnabled() {
    var chk = document.getElementById("compareSyncCheck");
    return !chk || chk.checked;
  }

  function ensureCompareMap() {
    var el = document.getElementById("compareMap");
    var selectEl = document.getElementById("compareBasemapSelect");
    if (selectEl && selectEl.options.length === 0) {
      BASEMAPS.forEach(function (bm) {
        var opt = document.createElement("option");
        opt.value = bm.id;
        opt.textContent = bm.title;
        if (bm.id === "pale") opt.selected = true;
        selectEl.appendChild(opt);
      });
      selectEl.addEventListener("change", function () { setCompareBasemap(selectEl.value); });
    }
    if (compareMap || !el) return;
    var bm = BASEMAPS.find(function (b) { return b.id === ((selectEl && selectEl.value) || "pale"); }) || BASEMAPS[0];
    compareMap = new maplibregl.Map({
      container: "compareMap",
      style: {
        version: 8,
        sources: { cmp_src: { type: "raster", tiles: bm.tiles || [bm.url], tileSize: 256, maxzoom: bm.maxZoom } },
        layers: [{ id: "cmp_layer", type: "raster", source: "cmp_src" }]
      },
      center: map.getCenter(),
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      attributionControl: false
    });
    map.on("move", function () {
      if (!compareMap || !compareMode || compareSyncing || !isCompareSyncEnabled()) return;
      compareSyncing = true;
      compareMap.jumpTo({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() });
      compareSyncing = false;
    });
    compareMap.on("move", function () {
      if (!compareMap || !compareMode || compareSyncing || !isCompareSyncEnabled()) return;
      compareSyncing = true;
      map.jumpTo({ center: compareMap.getCenter(), zoom: compareMap.getZoom(), bearing: compareMap.getBearing(), pitch: compareMap.getPitch() });
      compareSyncing = false;
    });
  }

  function setSwipePercent(pct) {
    var clamped = Math.max(5, Math.min(95, pct));
    var cmpEl = document.getElementById("compareMap");
    var sliderEl = document.getElementById("compareSlider");
    if (cmpEl) cmpEl.style.clipPath = "inset(0 0 0 " + clamped + "%)";
    if (sliderEl) {
      sliderEl.style.left = clamped + "%";
      sliderEl.setAttribute("aria-valuenow", String(Math.round(clamped)));
    }
  }

  function setCompareMode(mode) {
    compareMode = compareMode === mode ? null : mode;
    var cmpEl = document.getElementById("compareMap");
    var tbEl = document.getElementById("compareToolbar");
    var sliderEl = document.getElementById("compareSlider");
    document.body.classList.toggle("ml-split-mode", compareMode === "split");
    document.body.classList.toggle("ml-swipe-mode", compareMode === "swipe");
    setToolButtonOn("splitwindow", compareMode === "split");
    setToolButtonOn("comparisonmap", compareMode === "swipe");

    if (!compareMode) {
      if (cmpEl) { cmpEl.style.display = "none"; cmpEl.style.clipPath = ""; }
      if (tbEl) tbEl.style.display = "none";
      if (sliderEl) sliderEl.style.display = "none";
      setTimeout(function () { map.resize(); }, 50);
      return;
    }

    ensureCompareMap();
    if (cmpEl) cmpEl.style.display = "block";
    if (tbEl) tbEl.style.display = "flex";
    if (sliderEl) sliderEl.style.display = compareMode === "swipe" ? "block" : "none";
    if (compareMode === "swipe") setSwipePercent(50);
    else if (cmpEl) cmpEl.style.clipPath = "";
    setTimeout(function () {
      map.resize();
      if (compareMap) {
        compareMap.resize();
        compareMap.jumpTo({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() });
      }
    }, 60);
  }

  /* ------------------------------------------------------------------
   * 12. クリック割り込み・イベント配線
   * ------------------------------------------------------------------ */
  bridge.setMapClickInterceptor(function (lngLat, clickEvent) {
    if (sakuzuSuppressNextMapClick) {
      sakuzuSuppressNextMapClick = false;
      return true;
    }
    if (!activeToolMode) {
      // 作図パネル表示中は地図上の地物クリックで編集を開く（本家 GSI.EditManager 準拠）
      if (sakuzuPanel && sakuzuPanel.style.display !== "none" && clickEvent && clickEvent.point) {
        var sakuzuLayerIds = ["ml-sakuzu-pt", "ml-sakuzu-line", "ml-sakuzu-line-dash", "ml-sakuzu-line-dot", "ml-sakuzu-fill"].filter(function (id) { return !!map.getLayer(id); });
        if (sakuzuLayerIds.length > 0) {
          var hits = map.queryRenderedFeatures(clickEvent.point, { layers: sakuzuLayerIds });
          var hit = hits && hits.find(function (h) { return h.properties && h.properties._itemId; });
          if (hit) {
            var hitItem = findSakuzuItem(hit.properties._itemId);
            if (hitItem) {
              openSakuzuEditItem(hitItem);
              return true;
            }
          }
        }
      }
      return false;
    }
    var c = [lngLat.lng, lngLat.lat];
    if (activeToolMode === "measure-dist" || activeToolMode === "measure-area") {
      measureCoords.push(c);
    } else if (activeToolMode === "danmen") {
      danmenCoords.push(c);
    } else if (activeToolMode === "sakuzu-point" || activeToolMode === "sakuzu-point_circle" || activeToolMode === "sakuzu-point_text") {
      var drawnGroup = ensureDrawnGroup();
      var dt = activeToolMode.replace("sakuzu-", "");
      var props = getSakuzuProps((dt === "point_text" ? "テキスト" : (dt === "point_circle" ? "円マーカー " : "点 ") + (drawnGroup.items.length + 1)), dt, true);
      var newItem = {
        id: "sz_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        groupId: drawnGroup.id,
        type: dt,
        visible: true,
        feature: { type: "Feature", geometry: { type: "Point", coordinates: c }, properties: props }
      };
      drawnGroup.items.push(newItem);
      openSakuzuEditItem(newItem, true);
      return true;
    } else if (activeToolMode === "sakuzu-circle") {
      // 円はドラッグ描画で作成するため click では何もしない
      return true;
    } else if (activeToolMode === "sakuzu-polyinner") {
      var lastH = sakuzuPolyInnerDraft[sakuzuPolyInnerDraft.length - 1];
      if (lastH && vincentyInverse(lastH[1], lastH[0], c[1], c[0]).distance < 0.5) {
        return true;
      }
      if (sakuzuPolyInnerDraft.length >= 3) {
        var phFirst = map.project(sakuzuPolyInnerDraft[0]);
        var phCur = map.project(c);
        if (Math.hypot(phFirst.x - phCur.x, phFirst.y - phCur.y) < 12) {
          commitPolyInnerHole();
          return true;
        }
      }
      sakuzuPolyInnerDraft.push(c);
      refreshDrawLayers();
      return true;
    } else if (activeToolMode === "sakuzu-line" || activeToolMode === "sakuzu-polygon") {
      // 直前頂点と極近傍（dblclick 時の重複発火）を除外
      var last = sakuzuDraft[sakuzuDraft.length - 1];
      if (last && vincentyInverse(last[1], last[0], c[1], c[0]).distance < 0.5) {
        return true;
      }
      // 面の始点付近クリックで閉じて確定
      if (activeToolMode === "sakuzu-polygon" && sakuzuDraft.length >= 3) {
        var pFirst = map.project(sakuzuDraft[0]);
        var pCur = map.project(c);
        if (Math.hypot(pFirst.x - pCur.x, pFirst.y - pCur.y) < 12) {
          commitSakuzuDraft();
          return true;
        }
      }
      sakuzuDraft.push(c);
    } else if (activeToolMode === "pick-toukyoken") {
      toukyokenState.center = { lat: lngLat.lat, lng: lngLat.lng };
      updateToukyokenCenterText();
      toukyokenState.active = true;
      setToolButtonOn("toukyoken", true);
      refreshToukyoken();
      setActiveToolMode(null);
      openDialog("toukyokenModal");
      return true;
    } else if (activeToolMode === "pick-houiline") {
      houilineState.center = { lat: lngLat.lat, lng: lngLat.lng };
      updateHouilineCenterText();
      houilineState.active = true;
      setToolButtonOn("houiline", true);
      refreshHouiline();
      setActiveToolMode(null);
      openDialog("houilineModal");
      return true;
    }
    refreshDrawLayers();
    updateToolActionBar();
    return true;
  });

  // 本家準拠: 円ドラッグ描画 / フリーハンド描画 / 線・面ラバーバンド + ツールチップ
  map.on("mousedown", function (e) {
    if (activeToolMode === "sakuzu-freehand") {
      freehandDrawing = true;
      sakuzuDraft = [[e.lngLat.lng, e.lngLat.lat]];
      refreshDrawLayers();
    } else if (activeToolMode === "sakuzu-circle") {
      circleDragCenter = [e.lngLat.lng, e.lngLat.lat];
      circleDragRadiusM = 0;
      refreshDrawLayers();
    }
  });

  map.on("mousemove", function (e) {
    var pt = e.originalEvent;
    var cx = pt ? pt.clientX : 0;
    var cy = pt ? pt.clientY : 0;

    if (activeToolMode === "sakuzu-freehand") {
      if (freehandDrawing) {
        sakuzuDraft.push([e.lngLat.lng, e.lngLat.lat]);
        refreshDrawLayers();
        showDrawTooltip(cx, cy, "離して描画を完了");
      } else {
        showDrawTooltip(cx, cy, "ドラッグして自由線を描画");
      }
    } else if (activeToolMode === "sakuzu-circle") {
      if (circleDragCenter) {
        circleDragRadiusM = vincentyInverse(circleDragCenter[1], circleDragCenter[0], e.lngLat.lat, e.lngLat.lng).distance;
        refreshDrawLayers();
        showDrawTooltip(cx, cy, "半径 " + formatDist(circleDragRadiusM) + "（直径 " + formatDist(circleDragRadiusM * 2) + "）— 離して確定");
      } else {
        showDrawTooltip(cx, cy, "クリック＆ドラッグして円を描画");
      }
    } else if (activeToolMode === "sakuzu-line") {
      sakuzuHoverCoord = [e.lngLat.lng, e.lngLat.lat];
      refreshDrawLayers();
      if (sakuzuDraft.length === 0) {
        showDrawTooltip(cx, cy, "クリックして線の描画を開始");
      } else {
        var ld = geodesicDistanceTotal(sakuzuDraft.concat([sakuzuHoverCoord]));
        showDrawTooltip(cx, cy, "距離 " + formatDist(ld) + " — ダブルクリックで終了");
      }
    } else if (activeToolMode === "sakuzu-polygon") {
      sakuzuHoverCoord = [e.lngLat.lng, e.lngLat.lat];
      refreshDrawLayers();
      if (sakuzuDraft.length === 0) {
        showDrawTooltip(cx, cy, "クリックして面の描画を開始");
      } else if (sakuzuDraft.length === 1) {
        showDrawTooltip(cx, cy, "クリックして頂点を追加");
      } else {
        var pa = geodesicAreaM2(sakuzuDraft.concat([sakuzuHoverCoord]));
        showDrawTooltip(cx, cy, "面積 " + formatArea(pa) + " — 始点またはダブルクリックで終了");
      }
    } else if (activeToolMode === "sakuzu-polyinner") {
      sakuzuHoverCoord = [e.lngLat.lng, e.lngLat.lat];
      refreshDrawLayers();
      if (sakuzuPolyInnerDraft.length < 3) {
        showDrawTooltip(cx, cy, "ポリゴン内をクリックして穴の頂点を追加");
      } else {
        showDrawTooltip(cx, cy, "始点またはダブルクリックで中抜きを確定");
      }
    } else if (activeToolMode === "sakuzu-point" || activeToolMode === "sakuzu-point_circle" || activeToolMode === "sakuzu-point_text") {
      showDrawTooltip(cx, cy, "地図をクリックして配置");
    }
  });

  map.on("mouseup", function () {
    if (activeToolMode === "sakuzu-freehand" && freehandDrawing) {
      freehandDrawing = false;
      if (sakuzuDraft.length >= 2) {
        commitSakuzuDraft();
      } else {
        sakuzuDraft = [];
        refreshDrawLayers();
      }
    } else if (activeToolMode === "sakuzu-circle" && circleDragCenter) {
      var center = circleDragCenter;
      var radiusM = Math.max(10, Math.round(circleDragRadiusM));
      circleDragCenter = null;
      circleDragRadiusM = 0;
      hideDrawTooltip();
      if (radiusM < 10) {
        refreshDrawLayers();
        return;
      }
      var drawnGroup = ensureDrawnGroup();
      var cProps = {
        name: "円 " + (drawnGroup.items.length + 1),
        description: "",
        color: "#e65100",
        weight: 3,
        opacity: 1,
        fillColor: "#e65100",
        fillOpacity: 0.25,
        _markerType: "Circle",
        _drawType: "circle",
        _center: center,
        _radiusM: radiusM
      };
      var circleItem = {
        id: "sz_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        groupId: drawnGroup.id,
        type: "circle",
        visible: true,
        feature: {
          type: "Feature",
          geometry: { type: "Polygon", coordinates: [geodesicCircleRing(center[0], center[1], radiusM, 96)] },
          properties: cProps
        }
      };
      drawnGroup.items.push(circleItem);
      openSakuzuEditItem(circleItem, true);
    }
  });

  map.on("dblclick", function (e) {
    if (activeToolMode === "sakuzu-line" && sakuzuDraft.length >= 2) {
      e.preventDefault();
      commitSakuzuDraft();
    } else if (activeToolMode === "sakuzu-polygon" && sakuzuDraft.length >= 3) {
      e.preventDefault();
      commitSakuzuDraft();
    } else if (activeToolMode === "sakuzu-polyinner" && sakuzuPolyInnerDraft.length >= 3) {
      e.preventDefault();
      commitPolyInnerHole();
    }
  });

  bridge.setEscapeHook(closeToolSubPopups);

  document.querySelectorAll("[data-tool]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var name = btn.getAttribute("data-tool");
      if (name === "other") {
        var willOpen = toolOtherPopup && toolOtherPopup.style.display === "none";
        closeToolSubPopups();
        if (willOpen && toolOtherPopup) {
          toolOtherPopup.style.display = "grid";
          if (toolOtherBtn) {
            toolOtherBtn.classList.add("on");
            toolOtherBtn.setAttribute("aria-expanded", "true");
          }
        }
        return;
      }
      closeToolSubPopups();
      var c = map.getCenter();

      if (name === "sakuzu") {
        if (sakuzuPanel && sakuzuPanel.style.display !== "none") closeSakuzuPanel();
        else openSakuzuPanel();
      } else if (name === "measure") {
        setActiveToolMode((activeToolMode === "measure-dist" || activeToolMode === "measure-area") ? null : "measure-dist");
      } else if (name === "danmen") {
        setActiveToolMode(activeToolMode === "danmen" ? null : "danmen");
      } else if (name === "splitwindow") {
        setCompareMode("split");
      } else if (name === "comparisonmap") {
        setCompareMode("swipe");
      } else if (name === "jihoku") {
        jihokuVisible = !jihokuVisible;
        setToolButtonOn("jihoku", jihokuVisible);
        refreshJihokuLines();
        if (jihokuVisible && map.getZoom() < JIHOKU_MIN_ZOOM) {
          showToast("磁北線はズームレベル " + JIHOKU_MIN_ZOOM + " 以上で表示されます");
        }
      } else if (name === "toukyoken") {
        updateToukyokenCenterText();
        openDialog("toukyokenModal");
      } else if (name === "houiline") {
        updateHouilineCenterText();
        openDialog("houilineModal");
      } else if (name === "placecode") {
        var mesh = getMeshCodes(c.lat, c.lng);
        openInfoModal({
          title: "場所情報コード（中心位置）",
          html:
            '<table class="popup-table">' +
            '<tr><td>緯度・経度（10進）</td><td>' + c.lat.toFixed(6) + ', ' + c.lng.toFixed(6) + '</td></tr>' +
            '<tr><td>緯度・経度（度分秒）</td><td>' + formatDms(c.lat) + ' / ' + formatDms(c.lng) + '</td></tr>' +
            '<tr><td>1次メッシュ</td><td>' + mesh.m1 + '</td></tr>' +
            '<tr><td>2次メッシュ</td><td>' + mesh.m2 + '</td></tr>' +
            '<tr><td>3次メッシュ（基準地域メッシュ）</td><td>' + mesh.m3 + '</td></tr>' +
            '</table>' +
            '<p style="margin-top:10px;"><a href="https://www.gsi.go.jp/sokuchikijun/uPlace.html" target="_blank" rel="noopener noreferrer">場所情報コード（国土地理院）</a></p>'
        });
      } else if (name === "outsidetile") {
        openDialog("outsideTileModal");
      }
    });
  });

  // 操作バー
  if (measureDistBtn) measureDistBtn.addEventListener("click", function () { setActiveToolMode("measure-dist"); });
  if (measureAreaBtn) measureAreaBtn.addEventListener("click", function () { setActiveToolMode("measure-area"); });
  if (toolDrawProfileBtn) toolDrawProfileBtn.addEventListener("click", runDanmenProfile);
  if (toolFinishShapeBtn) toolFinishShapeBtn.addEventListener("click", commitSakuzuDraft);
  if (toolExportGeojsonBtn) toolExportGeojsonBtn.addEventListener("click", function () { exportFeatures("geojson"); });
  if (toolExportKmlBtn) toolExportKmlBtn.addEventListener("click", function () { exportFeatures("kml"); });
  document.getElementById("toolUndoBtn").addEventListener("click", function () {
    if (activeToolMode === "measure-dist" || activeToolMode === "measure-area") measureCoords.pop();
    else if (activeToolMode === "danmen") danmenCoords.pop();
    refreshDrawLayers();
    updateToolActionBar();
  });
  document.getElementById("toolClearBtn").addEventListener("click", function () {
    if (activeToolMode === "measure-dist" || activeToolMode === "measure-area") measureCoords = [];
    else if (activeToolMode === "danmen") danmenCoords = [];
    refreshDrawLayers();
    updateToolActionBar();
  });
  document.getElementById("toolDoneBtn").addEventListener("click", function () { setActiveToolMode(null); });

  // 作図・ファイルパネル（本家 GSI.SakuzuDialog / SakuzuInfoEditDialog / LoadWindow / SaveWindow）
  document.getElementById("sakuzuPanelCloseBtn").addEventListener("click", closeSakuzuPanel);
  document.getElementById("sakuzuFileOpenBtn").addEventListener("click", function () {
    if (sakuzuLoadWindow) sakuzuLoadWindow.style.display = "block";
  });
  var loadCancelBtn = document.getElementById("sakuzuLoadCancelBtn");
  if (loadCancelBtn) {
    loadCancelBtn.addEventListener("click", function () {
      if (sakuzuLoadWindow) sakuzuLoadWindow.style.display = "none";
    });
  }
  document.getElementById("sakuzuFileSaveBtn").addEventListener("click", function () {
    if (allSakuzuItems().length === 0) return;
    updateSakuzuSavePreview();
    showSakuzuView("save");
  });
  document.getElementById("sakuzuSaveBackBtn").addEventListener("click", function () {
    if (sakuzuSaveWindow) sakuzuSaveWindow.style.display = "none";
  });
  document.querySelectorAll('input[name="sakuzuSaveFmt"]').forEach(function (r) {
    r.addEventListener("change", updateSakuzuSavePreview);
  });
  document.getElementById("sakuzuSaveName").addEventListener("input", updateSakuzuSavePreview);
  document.getElementById("sakuzuSaveExecBtn").addEventListener("click", function () {
    var name = (document.getElementById("sakuzuSaveName").value || "sakuzu").trim();
    var fmtRad = document.querySelector('input[name="sakuzuSaveFmt"]:checked');
    var fmt = fmtRad ? fmtRad.value : "geojson";
    var exportGroups = sakuzuGroups.filter(function (g) { return g.visible && g.items.length > 0; });
    if (exportGroups.length === 0) exportGroups = sakuzuGroups.filter(function (g) { return g.items.length > 0; });
    if (exportGroups.length === 0) {
      showToast("保存するデータがありません");
      return;
    }
    if (fmt === "kml") {
      downloadBlob(groupsToGsiKml(exportGroups, name), name + ".kml", "application/vnd.google-earth.kml+xml");
      showToast("KML を保存しました");
    } else {
      var feats = [];
      exportGroups.forEach(function (g) {
        g.items.forEach(function (it) {
          if (it.visible) feats.push(itemToGsiGeoJSON(it));
        });
      });
      downloadBlob(JSON.stringify({ type: "FeatureCollection", features: feats }, null, 2), name + ".geojson", "application/geo+json");
      showToast("GeoJSON を保存しました");
    }
    if (sakuzuSaveWindow) sakuzuSaveWindow.style.display = "none";
  });

  // アイコン選択ポップアップ（本家 GSI.IconSelector）
  var selectedIconImg = document.getElementById("sakuzuSelectedIconImg");
  if (selectedIconImg) {
    selectedIconImg.addEventListener("click", function () {
      populateSakuzuIconGrid();
      if (sakuzuIconPopup) {
        sakuzuIconPopup.style.display = sakuzuIconPopup.style.display === "none" ? "block" : "none";
      }
    });
  }

  // 本家準拠: ツールアイコン押下で即座に地図上作図モードを開始（作図完了後に独立ダイアログを開く）
  document.querySelectorAll("[data-sakuzu-type]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var drawType = btn.getAttribute("data-sakuzu-type");
      if (sakuzuEditingId) cancelSakuzuEdit();
      var targetMode = "sakuzu-" + drawType;
      if (activeToolMode === targetMode) {
        syncSakuzuToolbarActive(null);
        setActiveToolMode(null);
        return;
      }
      sakuzuDraft = [];
      syncSakuzuToolbarActive(drawType);
      setActiveToolMode(targetMode);
    });
  });

  // 編集フォームの入力変更を地図へリアルタイム反映
  [
    "sakuzuNameInput", "sakuzuDescInput", "sakuzuTextContent", "sakuzuTextSize",
    "sakuzuTextColor", "sakuzuTextBgColor", "sakuzuTextBgTransparent",
    "sakuzuIconScaleSelect", "sakuzuCircleRadius", "sakuzuCircleUnit", "sakuzuMarkerRadius",
    "sakuzuColorInput", "sakuzuWeightInput", "sakuzuLineTypeSelect",
    "sakuzuLineOpacityInput", "sakuzuFillColorInput", "sakuzuFillOpacityInput"
  ].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) {
      el.addEventListener("input", function () {
        if (id === "sakuzuLineOpacityInput") {
          var lt = document.getElementById("sakuzuLineOpacityText");
          if (lt) lt.value = el.value;
        } else if (id === "sakuzuFillOpacityInput") {
          var ft = document.getElementById("sakuzuFillOpacityText");
          if (ft) ft.value = el.value;
        } else if (id === "sakuzuTextColor" || id === "sakuzuTextBgColor" || id === "sakuzuTextBgTransparent") {
          syncTextColorBars();
        }
        applyLiveSakuzuEdit();
      });
      el.addEventListener("change", function () {
        if (id === "sakuzuTextColor" || id === "sakuzuTextBgColor" || id === "sakuzuTextBgTransparent") {
          syncTextColorBars();
        }
        applyLiveSakuzuEdit();
      });
    }
  });

  // 透過率テキスト入力 -> スライダー逆連動
  [
    { txt: "sakuzuLineOpacityText", rng: "sakuzuLineOpacityInput" },
    { txt: "sakuzuFillOpacityText", rng: "sakuzuFillOpacityInput" }
  ].forEach(function (pair) {
    var tEl = document.getElementById(pair.txt);
    var rEl = document.getElementById(pair.rng);
    if (!tEl || !rEl) return;
    tEl.addEventListener("input", function () {
      var v = parseInt(tEl.value, 10);
      if (isFinite(v) && v >= 0 && v <= 100) {
        rEl.value = String(v);
        applyLiveSakuzuEdit();
      }
    });
    tEl.addEventListener("blur", function () {
      var v = parseInt(tEl.value, 10);
      if (!isFinite(v) || v < 0 || v > 100) tEl.value = rEl.value;
    });
  });

  // テキスト / HTML 入力切替
  var textModeBtn = document.getElementById("sakuzuTextModeBtn");
  if (textModeBtn) {
    textModeBtn.addEventListener("click", function () {
      if (!sakuzuTextHtmlMode && sakuzuEditingId) {
        var target = findSakuzuItem(sakuzuEditingId);
        var htmlNow = target ? buildDivIconHtml(target.feature.properties || {}) : "";
        setSakuzuTextHtmlMode(true, htmlNow);
      } else {
        setSakuzuTextHtmlMode(false);
        if (sakuzuEditingId) {
          var t2 = findSakuzuItem(sakuzuEditingId);
          var parsed = parseDivIconHtml((document.getElementById("sakuzuTextContent") || {}).value || "");
          if (t2) {
            document.getElementById("sakuzuTextContent").value = parsed._text || "テキスト";
            sakuzuTextStyle.bold = !!parsed._textBold;
            sakuzuTextStyle.italic = !!parsed._textItalic;
            sakuzuTextStyle.underline = !!parsed._textUnderline;
            syncTextFormatButtons();
          }
        }
      }
      applyLiveSakuzuEdit();
    });
  }

  // 大圏航路 / 等角航路
  document.querySelectorAll('input[name="sakuzuGeodesic"]').forEach(function (r) {
    r.addEventListener("change", applyLiveSakuzuEdit);
  });

  // テキスト書式トグル（太字・斜体・下線）
  var bindTextToggle = function (id, key) {
    var btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener("click", function () {
      sakuzuTextStyle[key] = !sakuzuTextStyle[key];
      syncTextFormatButtons();
      applyLiveSakuzuEdit();
    });
  };
  bindTextToggle("sakuzuTextBoldBtn", "bold");
  bindTextToggle("sakuzuTextItalicBtn", "italic");
  bindTextToggle("sakuzuTextUnderlineBtn", "underline");

  // ポリゴン中抜き（本家オーバーレイ）
  var polyInnerBtn = document.getElementById("sakuzuPolyInnerBtn");
  if (polyInnerBtn) {
    polyInnerBtn.addEventListener("click", function () {
      if (!sakuzuEditingId) return;
      var target = findSakuzuItem(sakuzuEditingId);
      if (!target || target.type !== "polygon") return;
      sakuzuPolyInnerDraft = [];
      activeToolMode = "sakuzu-polyinner";
      map.doubleClickZoom.disable();
      if (sakuzuPolyInnerOverlay) sakuzuPolyInnerOverlay.style.display = "block";
      refreshDrawLayers();
    });
  }
  var polyInnerDoneBtn = document.getElementById("sakuzuPolyInnerDoneBtn");
  if (polyInnerDoneBtn) polyInnerDoneBtn.addEventListener("click", commitPolyInnerHole);
  var polyInnerCancelBtn = document.getElementById("sakuzuPolyInnerCancelBtn");
  if (polyInnerCancelBtn) polyInnerCancelBtn.addEventListener("click", stopPolyInnerMode);

  // この作図を削除
  var deleteItemBtn = document.getElementById("sakuzuDeleteItemBtn");
  if (deleteItemBtn) {
    deleteItemBtn.addEventListener("click", function () {
      if (!sakuzuEditingId) return;
      stopPolyInnerMode();
      removeSakuzuItem(sakuzuEditingId);
      sakuzuEditingId = null;
      sakuzuEditSnapshot = null;
      sakuzuEditIsNew = false;
      clearMarkers(sakuzuEditHandles);
      refreshDrawLayers();
      renderSakuzuList();
      showSakuzuView("list");
      syncSakuzuToolbarActive(null);
      showToast("作図を削除しました");
    });
  }

  // 自由文 / 表形式 切替
  document.getElementById("sakuzuToggleInfoMode").addEventListener("click", function () {
    setSakuzuInfoMode(sakuzuInfoMode === "free" ? "table" : "free");
    applyLiveSakuzuEdit();
  });

  document.getElementById("sakuzuCommitBtn").addEventListener("click", commitSakuzuDraft);
  document.getElementById("sakuzuBackBtn").addEventListener("click", cancelSakuzuEdit);

  // 複数ファイル読込（本家 GSI.SakuzuLoadFileWindow）
  var loadExecBtn = document.getElementById("sakuzuLoadExecBtn");
  if (loadExecBtn) {
    loadExecBtn.addEventListener("click", function () {
      var input = document.getElementById("sakuzuFileInput");
      var files = input && input.files ? Array.prototype.slice.call(input.files) : [];
      if (files.length === 0) {
        showToast("ファイルを選択してください");
        return;
      }
      var lastGroup = null;
      var loadedCount = 0;
      Promise.all(files.map(function (file) {
        return new Promise(function (resolve) {
          var reader = new FileReader();
          reader.onload = function () {
            try {
              var text = String(reader.result || "");
              var lower = file.name.toLowerCase();
              var feats = [];
              if (lower.endsWith(".kml") || lower.endsWith(".gpx")) {
                if (typeof toGeoJSON === "undefined") return resolve(0);
                var xmlDoc = new DOMParser().parseFromString(text, "text/xml");
                var fc = lower.endsWith(".kml") ? toGeoJSON.kml(xmlDoc) : toGeoJSON.gpx(xmlDoc);
                feats = ((fc && fc.features) || []).filter(function (f) { return f && f.geometry; });
              } else if (lower.endsWith(".csv")) {
                feats = parseCsvToFeatures(text);
              } else {
                var json = JSON.parse(text);
                feats = json.type === "FeatureCollection" ? (json.features || []) : (json.type === "Feature" ? [json] : []);
              }
              if (feats.length === 0) return resolve(0);
              var gid = "sakuzu_file_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5);
              var newGroup = {
                id: gid,
                title: file.name,
                isDrawnGroup: false,
                visible: true,
                showLabels: false,
                labelKey: "name",
                labelSize: "middle",
                expanded: false,
                items: []
              };
              feats.forEach(function (f, idx) {
                var item = gsiGeoJSONFeatureToItem(f, gid, idx);
                if (item) newGroup.items.push(item);
              });
              if (newGroup.items.length > 0) {
                sakuzuGroups.push(newGroup);
                lastGroup = newGroup;
                loadedCount += newGroup.items.length;
              }
              resolve(newGroup.items.length);
            } catch (err) {
              resolve(0);
            }
          };
          reader.onerror = function () { resolve(0); };
          reader.readAsText(file);
        });
      })).then(function () {
        if (input) input.value = "";
        if (sakuzuLoadWindow) sakuzuLoadWindow.style.display = "none";
        if (loadedCount > 0) {
          refreshDrawLayers();
          renderSakuzuList();
          if (lastGroup) flyToSakuzuGroup(lastGroup);
          showToast(files.length + " ファイル（計 " + loadedCount + " 件）を読み込みました");
        } else {
          showToast("読み込める地物がありませんでした");
        }
      });
    });
  }

  // 断面図モーダル
  document.querySelectorAll('input[name="danmenBase"]').forEach(function (r) {
    r.addEventListener("change", drawDanmenSvg);
  });
  document.getElementById("danmenFlatCheck").addEventListener("change", drawDanmenSvg);
  document.getElementById("danmenSavePngBtn").addEventListener("click", saveDanmenPng);
  document.getElementById("danmenSaveCsvBtn").addEventListener("click", function () {
    if (danmenResults.length === 0) return;
    var csv = "distance_m,lat,lng,elevation_m,source\n" +
      danmenResults.map(function (r) {
        return r.dist.toFixed(2) + "," + r.lat.toFixed(6) + "," + r.lng.toFixed(6) + "," + (r.elev === null ? "" : r.elev.toFixed(2)) + "," + r.hsrc;
      }).join("\n");
    downloadBlob(csv, "danmen_" + Date.now() + ".csv", "text/csv;charset=utf-8");
  });
  document.getElementById("danmenSaveGeojsonBtn").addEventListener("click", function () {
    if (danmenResults.length < 2) return;
    var fc = {
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        geometry: { type: "LineString", coordinates: danmenResults.map(function (r) { return [r.lng, r.lat, r.elev || 0]; }) },
        properties: { name: "断面図経路" }
      }]
    };
    downloadBlob(JSON.stringify(fc, null, 2), "danmen_" + Date.now() + ".geojson", "application/geo+json");
  });
  document.getElementById("danmenSaveKmlBtn").addEventListener("click", function () {
    if (danmenResults.length < 2) return;
    var feat = {
      type: "Feature",
      geometry: { type: "LineString", coordinates: danmenResults.map(function (r) { return [r.lng, r.lat, r.elev || 0]; }) },
      properties: { name: "断面図経路" }
    };
    downloadBlob(featuresToKml([feat], "Danmen"), "danmen_" + Date.now() + ".kml", "application/vnd.google-earth.kml+xml");
  });

  // 等距圏モーダル
  document.getElementById("toukyokenPickBtn").addEventListener("click", function () {
    closeDialog("toukyokenModal");
    setActiveToolMode("pick-toukyoken");
  });
  document.getElementById("toukyokenUseCenterBtn").addEventListener("click", function () {
    toukyokenState.center = null;
    updateToukyokenCenterText();
    if (toukyokenState.active) refreshToukyoken();
  });
  document.getElementById("toukyokenApplyBtn").addEventListener("click", function () {
    toukyokenState.interval = Number(document.getElementById("toukyokenInterval").value) || 100;
    toukyokenState.unit = document.getElementById("toukyokenUnit").value || "km";
    toukyokenState.count = Math.max(1, Math.min(10, Number(document.getElementById("toukyokenCount").value) || 5));
    toukyokenState.color = document.getElementById("toukyokenColor").value || "#00695c";
    toukyokenState.weight = Number(document.getElementById("toukyokenWeight").value) || 2;
    toukyokenState.opacity = Math.max(0.1, Math.min(1, (Number(document.getElementById("toukyokenOpacity").value) || 85) / 100));
    toukyokenState.active = true;
    setToolButtonOn("toukyoken", true);
    refreshToukyoken();
    closeDialog("toukyokenModal");
  });
  document.getElementById("toukyokenClearBtn").addEventListener("click", function () {
    toukyokenState.active = false;
    setToolButtonOn("toukyoken", false);
    refreshToukyoken();
    closeDialog("toukyokenModal");
  });

  // 方位線モーダル
  document.getElementById("houilinePickBtn").addEventListener("click", function () {
    closeDialog("houilineModal");
    setActiveToolMode("pick-houiline");
  });
  document.getElementById("houilineUseCenterBtn").addEventListener("click", function () {
    houilineState.center = null;
    updateHouilineCenterText();
    if (houilineState.active) refreshHouiline();
  });
  document.getElementById("houilineApplyBtn").addEventListener("click", function () {
    var rad = document.querySelector('input[name="houilineDir"]:checked');
    houilineState.dir = rad ? Number(rad.value) : 8;
    houilineState.angle = Number(document.getElementById("houilineAngle").value) || 90;
    houilineState.color = document.getElementById("houilineColor").value || "#b71c1c";
    houilineState.weight = Number(document.getElementById("houilineWeight").value) || 1.5;
    houilineState.opacity = Math.max(0.1, Math.min(1, (Number(document.getElementById("houilineOpacity").value) || 80) / 100));
    houilineState.active = true;
    setToolButtonOn("houiline", true);
    refreshHouiline();
    closeDialog("houilineModal");
  });
  document.getElementById("houilineClearBtn").addEventListener("click", function () {
    houilineState.active = false;
    setToolButtonOn("houiline", false);
    refreshHouiline();
    closeDialog("houilineModal");
  });

  // 外部タイルモーダル（TMS / minZoom / maxZoom / GeoJSON / PMTiles）
  document.getElementById("outsideTileAddBtn").addEventListener("click", function () {
    var titleEl = document.getElementById("outsideTileTitle");
    var urlEl = document.getElementById("outsideTileUrl");
    var tmsEl = document.getElementById("outsideTileTms");
    var minZ = Number((document.getElementById("outsideTileMinZoom") || {}).value) || 0;
    var maxZ = Number((document.getElementById("outsideTileMaxZoom") || {}).value) || 18;
    var url = urlEl ? urlEl.value.trim() : "";
    var title = (titleEl && titleEl.value.trim()) || "外部レイヤー";
    if (!/^https?:\/\//i.test(url)) {
      showToast("http:// または https:// で始まる URL を入力してください");
      return;
    }
    if (/\.pmtiles(\?.*)?$/i.test(url)) {
      var sid = "ext_pm_" + Date.now();
      map.addSource(sid, { type: "raster", url: "pmtiles://" + url, tileSize: 256, minzoom: minZ, maxzoom: maxZ });
      map.addLayer({ id: sid + "_layer", type: "raster", source: sid });
      showToast("PMTiles レイヤーを追加しました");
    } else if (url.indexOf("{z}") !== -1 && tmsEl && tmsEl.checked) {
      var tid = "ext_tms_" + Date.now();
      map.addSource(tid, { type: "raster", tiles: [url], tileSize: 256, scheme: "tms", minzoom: minZ, maxzoom: maxZ });
      map.addLayer({ id: tid + "_layer", type: "raster", source: tid });
      showToast("TMS タイルレイヤーを追加しました");
    } else {
      bridge.addLayerFromDef({
        id: "outside_" + Date.now(),
        type: "Layer",
        title: title,
        url: url,
        minNativeZoom: minZ,
        maxNativeZoom: maxZ,
        maxZoom: maxZ
      });
    }
    if (titleEl) titleEl.value = "";
    if (urlEl) urlEl.value = "";
    closeDialog("outsideTileModal");
  });

  // 比較コントロール
  document.getElementById("compareCloseBtn").addEventListener("click", function () { setCompareMode(null); });
  var compareSlider = document.getElementById("compareSlider");
  if (compareSlider) {
    var draggingSwipe = false;
    compareSlider.addEventListener("pointerdown", function (e) {
      draggingSwipe = true;
      compareSlider.setPointerCapture(e.pointerId);
    });
    compareSlider.addEventListener("pointermove", function (e) {
      if (!draggingSwipe || compareMode !== "swipe") return;
      setSwipePercent((e.clientX / window.innerWidth) * 100);
    });
    compareSlider.addEventListener("pointerup", function () { draggingSwipe = false; });
    compareSlider.addEventListener("keydown", function (e) {
      var cur = Number(compareSlider.getAttribute("aria-valuenow")) || 50;
      if (e.key === "ArrowLeft") setSwipePercent(cur - 5);
      if (e.key === "ArrowRight") setSwipePercent(cur + 5);
    });
  }

  window.SEISMAPS_TOOLS = {
    isInteractive: function () { return !!activeToolMode; }
  };
})();
