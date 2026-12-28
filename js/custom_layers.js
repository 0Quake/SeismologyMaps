(function () {
  "use strict";

  if (typeof GSI === "undefined" || !GSI.GeoJSON) {
    return;
  }

  var JMA_MAG_KIND = {
    J: "旧観測網における坪井変位M",
    D: "坪井変位Mに準拠の変位M",
    d: "坪井変位Mに準拠の変位M(2地点)",
    V: "坪井変位Mに準拠の速度M",
    v: "坪井変位Mに準拠の速度M(2-3地点)"
  };

  var RASTER_LAYERS = {
    "sources/blank4.geojson": {
      id: "PAC_3d",
      url: "sources/plate_3d/pac.mbtiles",
      minNativeZoom: 0,
      maxNativeZoom: 6
    },
    "sources/blank5.geojson": {
      id: "PHS_3d",
      url: "sources/plate_3d/phs.mbtiles",
      minNativeZoom: 0,
      maxNativeZoom: 6
    }
  };

  var loadingCount = 0;

  function beginLoading() {
    loadingCount += 1;
    if (loadingCount === 1 && GSI.Modal && GSI.Modal.LoadingMessage) {
      GSI.Modal.LoadingMessage.show("ファイルを読み込んでいます...");
    }
  }

  function endLoading() {
    if (loadingCount <= 0) return;
    loadingCount -= 1;
    if (loadingCount === 0 && GSI.Modal && GSI.Modal.LoadingMessage) {
      GSI.Modal.LoadingMessage.hide();
    }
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
      light = 50 + 25 * ((50 - dep) / 100);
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
    return "hsl(" + hue + ", 100%, " + light + "%)";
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

  function fetchJson(url, signal) {
    return fetch(url, { signal: signal }).then(function (res) {
      if (!res.ok) {
        throw new Error("HTTP " + res.status + " for " + url);
      }
      return res.json();
    });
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

  function ensureRasterLayer(geojsonLayer, map) {
    var cfg = RASTER_LAYERS[geojsonLayer.url];
    if (!cfg || !L.tileLayer || !L.tileLayer.mbTiles || !map) return false;

    if (!geojsonLayer._customRasterLayer) {
      var loadingDone = false;
      var finishLoading = function () {
        if (!loadingDone) {
          loadingDone = true;
          endLoading();
        }
      };

      beginLoading();
      var rasterLayer = L.tileLayer.mbTiles(cfg.url, {
        minZoom: 0,
        maxZoom: 18,
        minNativeZoom: cfg.minNativeZoom,
        maxNativeZoom: cfg.maxNativeZoom,
        opacity: geojsonLayer.opacity != null ? geojsonLayer.opacity : 1
      });
      rasterLayer.on("load", function () {
        rasterLayer.options.maxZoom = 18;
        finishLoading();
      });
      rasterLayer.on("databaseerror", finishLoading);
      rasterLayer.on("remove", finishLoading);
      geojsonLayer._customRasterLayer = rasterLayer;
      geojsonLayer._customRasterLoadingDone = finishLoading;
    }

    if (!map.hasLayer(geojsonLayer._customRasterLayer)) {
      geojsonLayer._customRasterLayer.addTo(map);
    }
    if (geojsonLayer.opacity != null && geojsonLayer._customRasterLayer.setOpacity) {
      geojsonLayer._customRasterLayer.setOpacity(geojsonLayer.opacity);
    }
    return true;
  }

  function removeRasterLayer(geojsonLayer) {
    if (!geojsonLayer._customRasterLayer) return;
    if (geojsonLayer._customRasterLoadingDone) {
      geojsonLayer._customRasterLoadingDone();
    }
    geojsonLayer._customRasterLayer.remove();
    geojsonLayer._customRasterLayer = null;
    geojsonLayer._customRasterLoadingDone = null;
  }

  var sharedCanvasRenderer = null;

  function getSharedCanvasRenderer() {
    if (!sharedCanvasRenderer && L.canvas) {
      sharedCanvasRenderer = L.canvas({ padding: 0.5 });
    }
    return sharedCanvasRenderer;
  }

  function isStationLayerUrl(url) {
    return typeof url === "string" && url.indexOf("sources/station/") === 0;
  }

  function extractUnderscoreOptions(props) {
    var options = {};
    for (var key in props) {
      if (!Object.prototype.hasOwnProperty.call(props, key)) continue;
      if (!props[key] && props[key] !== 0) continue;
      if (key !== "" && key.charAt(0) === "_" && key !== "_markerType") {
        options[key.slice(1)] = props[key];
      }
    }
    return options;
  }

  function hasPopupContent(props) {
    if (!props) return false;
    if (props.name || props.description) return true;
    var special = (typeof CONFIG !== "undefined" && CONFIG.GEOJSONSPECIALKEYS) || {};
    for (var key in props) {
      if (!Object.prototype.hasOwnProperty.call(props, key)) continue;
      if (key !== "" && key !== "name" && !special[key]) {
        return true;
      }
    }
    return false;
  }

  function buildPopupContent(feature) {
    var props = feature && feature.properties;
    if (!props) return "";

    var popupContent = "";
    if (props.name) {
      popupContent += "<h2>" + GSI.Utils.encodeHTML(props.name) + "</h2>";
    }

    if (props.description) {
      popupContent += props.description;
    } else {
      var special = (typeof CONFIG !== "undefined" && CONFIG.GEOJSONSPECIALKEYS) || {};
      var table = "";
      for (var key in props) {
        if (!Object.prototype.hasOwnProperty.call(props, key)) continue;
        if (key === "" || key === "name" || special[key]) continue;

        var featureValue = props[key] ? props[key] : "";
        var displayKey = key && key.replace ? key.replace(/\n/g, "<br>") : key;
        var displayVal = featureValue && featureValue.replace ? featureValue.replace(/\n/g, "<br>") : featureValue;

        table += "<tr><td>" + displayKey + "</td><td>" + displayVal + "</td></tr>";
      }
      if (table !== "") {
        popupContent += "<table>" + table + "</table>";
      }
    }
    return popupContent;
  }

  var origLoad = GSI.GeoJSON.prototype._load;
  var origOnAdd = GSI.GeoJSON.prototype.onAdd;
  var origOnRemove = GSI.GeoJSON.prototype.onRemove;
  var origSetOpacity = GSI.GeoJSON.prototype.setOpacity;
  var origPointToLayer = GSI.GeoJSON.prototype.onPointToLayer;
  var origOnEachFeature = GSI.GeoJSON.prototype.onEachFeature;

  GSI.GeoJSON.prototype.onPointToLayer = function (feature, latlng) {
    var props = feature && feature.properties;
    var renderer = getSharedCanvasRenderer();

    if (props && props._markerType === "CircleMarker") {
      var circleOpts = extractUnderscoreOptions(props);
      if (renderer) circleOpts.renderer = renderer;
      var marker = L.circleMarker(latlng, circleOpts);
      if (circleOpts.radius != null) {
        marker.setRadius(circleOpts.radius);
      }
      return marker;
    }

    if (isStationLayerUrl(this.url) && (!props || (!props._markerType && !props._iconUrl))) {
      var stationOpts = {
        radius: 3.5,
        stroke: true,
        color: "#222",
        weight: 0.8,
        opacity: 0.9,
        fill: true,
        fillColor: "#1f78b4",
        fillOpacity: 0.8
      };
      if (renderer) stationOpts.renderer = renderer;
      return L.circleMarker(latlng, stationOpts);
    }

    return origPointToLayer.call(this, feature, latlng);
  };

  GSI.GeoJSON.prototype.onEachFeature = function (feature, layer) {
    var props = feature && feature.properties;
    if (!hasPopupContent(props)) return;
    if (layer && typeof layer.bindPopup === "function") {
      layer.bindPopup(function () {
        return buildPopupContent(feature);
      }, {
        maxWidth: 5000
      });
    } else if (origOnEachFeature) {
      origOnEachFeature.call(this, feature, layer);
    }
  };

  GSI.GeoJSON.prototype._load = function () {
    var self = this;

    if (RASTER_LAYERS[this.url]) {
      if (this._map) {
        ensureRasterLayer(this, this._map);
      }
      this.fire("load", { src: this });
      return;
    }

    var handler = CUSTOM_GEOJSON_HANDLERS[this.url];
    if (!handler) {
      return origLoad.call(this);
    }

    if (this._customAbortController) {
      this._customAbortController.abort();
    }
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    this._customAbortController = controller;

    handler(controller ? controller.signal : undefined)
      .then(function (geojson) {
        if (controller && controller.signal.aborted) return;
        self._customAbortController = null;
        if (geojson) {
          self.addData(geojson);
        }
        self.fire("load", { src: self });
      })
      .catch(function (err) {
        if (controller && controller.signal.aborted) return;
        self._customAbortController = null;
        if (window.console && console.error) {
          console.error("Failed to load custom GeoJSON layer:", self.url, err);
        }
        self.fire("load", { src: self });
      });
  };

  GSI.GeoJSON.prototype.onAdd = function (map) {
    origOnAdd.call(this, map);
    if (RASTER_LAYERS[this.url]) {
      ensureRasterLayer(this, map);
    }
  };

  GSI.GeoJSON.prototype.onRemove = function (map) {
    if (this._customAbortController) {
      this._customAbortController.abort();
      this._customAbortController = null;
    }
    if (RASTER_LAYERS[this.url]) {
      removeRasterLayer(this);
    }
    origOnRemove.call(this, map);
  };

  GSI.GeoJSON.prototype.setOpacity = function (opacity) {
    origSetOpacity.call(this, opacity);
    if (this._customRasterLayer && this._customRasterLayer.setOpacity) {
      this._customRasterLayer.setOpacity(opacity);
    }
  };
})();
