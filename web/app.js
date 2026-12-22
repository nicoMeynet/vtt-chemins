/* VTT Chemins – affichage des chemins praticables selon le type et la pente. */
(() => {
  "use strict";

  // Catégories produites par pipeline/build_region.py (propriété "t")
  const TYPES = [
    { id: "route", nom: "Route", detail: "route blanche, ≥ 4 m", dash: null, width: 3.2 },
    { id: "r3", nom: "Route 3 m", detail: "ligne noire continue", dash: null, width: 3 },
    { id: "c2", nom: "Chemin 2 m", detail: "traitillé large, agricole/forestier", dash: [2.2, 1.2], width: 2.8 },
    { id: "s1", nom: "Sentier 1 m", detail: "traitillé fin / pointillé", dash: [0.6, 1.1], width: 2.4 },
    { id: "spur", nom: "Trace balisée", detail: "pas de chemin visible", dash: [0.4, 1.6], width: 2 },
  ];

  const PRESETS = {
    ebike: {
      route: [true, 35, 35], r3: [true, 35, 35], c2: [true, 35, 35],
      s1: [false, 18, 25], spur: [false, 10, 15],
    },
    muscle: {
      route: [true, 20, 30], r3: [true, 20, 30], c2: [true, 18, 30],
      s1: [false, 12, 25], spur: [false, 8, 15],
    },
    cool: {
      route: [true, 12, 15], r3: [true, 12, 15], c2: [true, 10, 15],
      s1: [false, 6, 10], spur: [false, 5, 8],
    },
  };

  const DEFAULTS = {
    preset: "ebike",
    types: structuredClone(PRESETS.ebike),
    belag: { 0: true, 1: true, 2: true },
    hideClosed: true,
    hideRestricted: false,
    mtbRoutes: false,
    mode: "ok",
    fond: "gris",
    region: null,
  };

  const RESTRICTIONS = {
    100: "Aucune", 1400: "Pistes pour véhicules blindés", 1800: "Limité temporellement",
    1900: "Interdiction générale de circulation", 2000: "Barré", 999998: "—",
  };
  const OBJEKTART = {
    4: "Liaison", 5: "Accès", 6: "Accès de service", 8: "Route 10 m", 9: "Route 6 m", 10: "Route 4 m",
    11: "Route 3 m", 12: "Place", 15: "Chemin de 2 m", 16: "Chemin de 1 m", 17: "Chemin de 1 m (fragment)",
    18: "Chemin de 2 m (fragment)", 19: "Trace balisée", 20: "Route 8 m",
  };
  const COLORS = { ok: "#1f9d55", down: "#f08c00", no: "#d62828", na: "#7a7f87" };
  const SLOPE_STOPS = [[0, "#1a9850"], [6, "#66bd63"], [12, "#d9ef8b"], [18, "#fee08b"],
                       [25, "#fdae61"], [32, "#f46d43"], [40, "#d73027"], [55, "#67001f"]];

  // --- état -----------------------------------------------------------------
  const KEY = "vtt-chemins:v1";
  let state;
  try { state = { ...structuredClone(DEFAULTS), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; }
  catch { state = structuredClone(DEFAULTS); }
  for (const t of TYPES) if (!state.types[t.id]) state.types[t.id] = [...PRESETS.ebike[t.id]];
  const save = () => localStorage.setItem(KEY, JSON.stringify(state));

  // --- carte ----------------------------------------------------------------
  const wmts = (layer, ext = "jpeg") =>
    `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
  const attribution = '© <a href="https://www.swisstopo.admin.ch/" target="_blank">swisstopo</a>';

  const map = new maplibregl.Map({
    container: "map",
    center: [6.9, 46.31],
    zoom: 12,
    maxZoom: 18.5,
    hash: true,
    attributionControl: { compact: true },
    style: {
      version: 8,
      sources: {
        couleur: { type: "raster", tiles: [wmts("ch.swisstopo.pixelkarte-farbe")], tileSize: 256, maxzoom: 18, attribution },
        gris: { type: "raster", tiles: [wmts("ch.swisstopo.pixelkarte-grau")], tileSize: 256, maxzoom: 18, attribution },
        photo: { type: "raster", tiles: [wmts("ch.swisstopo.swissimage")], tileSize: 256, maxzoom: 19, attribution },
        mtb: { type: "raster", tiles: [wmts("ch.astra.mountainbikeland", "png")], tileSize: 256, maxzoom: 18,
               attribution: "© SuisseMobile / OFROU" },
      },
      layers: [
        { id: "fond-couleur", type: "raster", source: "couleur" },
        { id: "fond-gris", type: "raster", source: "gris" },
        { id: "fond-photo", type: "raster", source: "photo" },
        { id: "mtb", type: "raster", source: "mtb", paint: { "raster-opacity": 0.85 } },
      ],
    },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-left");
  map.addControl(new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true }, trackUserLocation: true,
  }), "top-left");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

  // --- expressions ----------------------------------------------------------
  const byType = (idx) => {
    const m = ["match", ["get", "t"]];
    for (const t of TYPES) m.push(t.id, state.types[t.id][idx]);
    m.push(0);
    return m;
  };

  function colorExpr() {
    if (state.mode === "pente") {
      const e = ["interpolate", ["linear"], ["get", "s"]];
      for (const [v, c] of SLOPE_STOPS) e.push(v, c);
      return ["case", ["!", ["has", "s"]], COLORS.na, e];
    }
    return ["case",
      ["!", ["has", "s"]], COLORS.na,
      ["<=", ["get", "s"], byType(1)], COLORS.ok,
      ["<=", ["get", "s"], byType(2)], COLORS.down,
      COLORS.no];
  }

  function baseFilter() {
    const enabled = TYPES.filter((t) => state.types[t.id][0]).map((t) => t.id);
    const belag = Object.keys(state.belag).filter((k) => state.belag[k]).map(Number);
    const f = ["all",
      ["in", ["get", "t"], ["literal", enabled]],
      ["in", ["get", "b"], ["literal", belag]]];
    if (state.hideClosed) f.push(["!=", ["get", "r"], 2000]);
    if (state.hideRestricted) f.push(["!=", ["get", "r"], 1900]);
    return f;
  }

  const LINE_LAYERS = TYPES.map((t) => `l-${t.id}`);

  function addPathLayers() {
    for (const t of [...TYPES].reverse()) {
      map.addLayer({
        id: `c-${t.id}`, type: "line", source: "chemins",
        filter: ["==", ["get", "t"], t.id],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffffff", "line-opacity": 0.85,
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, t.width * 0.6 + 2, 16, t.width * 1.6 + 3],
        },
      });
    }
    for (const t of [...TYPES].reverse()) {
      const layer = {
        id: `l-${t.id}`, type: "line", source: "chemins",
        filter: ["==", ["get", "t"], t.id],
        layout: { "line-cap": t.dash ? "butt" : "round", "line-join": "round" },
        paint: {
          "line-color": COLORS.ok,
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, t.width * 0.6, 16, t.width * 1.6],
        },
      };
      if (t.dash) layer.paint["line-dasharray"] = t.dash;
      map.addLayer(layer);
    }
    // flèches dans le sens de la descente sur les tronçons « descente seulement »
    if (!map.hasImage("fleche")) map.addImage("fleche", arrowImage(), { pixelRatio: 2 });
    map.addLayer({
      id: "fleches", type: "symbol", source: "chemins", minzoom: 13.5,
      layout: {
        "symbol-placement": "line", "symbol-spacing": 60,
        "icon-image": "fleche", "icon-size": ["interpolate", ["linear"], ["zoom"], 13.5, 0.7, 17, 1.1],
        "icon-rotation-alignment": "map", "icon-keep-upright": false,
        "icon-allow-overlap": true, "icon-ignore-placement": true,
      },
    });
  }

  // chevron pointant vers la fin de la ligne (= sens de la descente)
  function arrowImage() {
    const size = 32, c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    g.lineCap = "round"; g.lineJoin = "round";
    const path = () => { g.beginPath(); g.moveTo(11, 8); g.lineTo(21, 16); g.lineTo(11, 24); };
    g.strokeStyle = "#ffffff"; g.lineWidth = 9; path(); g.stroke();
    g.strokeStyle = "#6b3a00"; g.lineWidth = 4.5; path(); g.stroke();
    return g.getImageData(0, 0, size, size);
  }

  function applyStyle() {
    if (!map.getSource("chemins")) return;
    const base = baseFilter();
    const color = colorExpr();
    for (const t of TYPES) {
      const f = ["all", ["==", ["get", "t"], t.id], base];
      map.setFilter(`l-${t.id}`, f);
      map.setFilter(`c-${t.id}`, f);
      map.setPaintProperty(`l-${t.id}`, "line-color", color);
    }
    const arrows = state.mode === "pente"
      ? [">=", ["get", "s"], 4]
      : ["all", [">", ["get", "s"], byType(1)], ["<=", ["get", "s"], byType(2)]];
    map.setFilter("fleches", ["all", base, ["has", "s"], arrows]);
  }

  function applyBase() {
    for (const f of ["couleur", "gris", "photo"]) {
      map.setLayoutProperty(`fond-${f}`, "visibility", state.fond === f ? "visible" : "none");
    }
    map.setLayoutProperty("mtb", "visibility", state.mtbRoutes ? "visible" : "none");
  }

  // --- panneau --------------------------------------------------------------
  const $ = (s) => document.querySelector(s);
  const panel = $("#panel");
  const togglePanel = (open) => {
    const isOpen = open ?? panel.classList.contains("closed");
    panel.classList.toggle("closed", !isOpen);
    $("#toggle-panel").setAttribute("aria-expanded", String(isOpen));
    $("#toggle-panel").textContent = isOpen ? "Carte" : "Réglages";
  };
  $("#toggle-panel").addEventListener("click", () => togglePanel());
  if (window.matchMedia("(max-width: 720px)").matches) togglePanel(false);
  else togglePanel(true);

  function symbolSvg(t) {
    const dash = t.dash ? `stroke-dasharray="${t.dash.map((d) => d * 4).join(" ")}"` : "";
    return `<svg class="sym" viewBox="0 0 34 8"><line x1="1" y1="4" x2="33" y2="4" stroke="#222" stroke-width="${t.width}" ${dash}/></svg>`;
  }

  function renderTypes() {
    $("#types").innerHTML = TYPES.map((t) => {
      const [on, up, down] = state.types[t.id];
      return `<div class="type-row ${on ? "" : "off"}" data-type="${t.id}">
        <label><input type="checkbox" ${on ? "checked" : ""}>${symbolSvg(t)}
          <span>${t.nom}<small>${t.detail}</small></span></label>
        <input type="number" min="0" max="100" step="1" value="${up}" aria-label="Pente max montée ${t.nom}">
        <input type="number" min="0" max="100" step="1" value="${down}" aria-label="Pente max descente ${t.nom}">
      </div>`;
    }).join("");
    $("#types").querySelectorAll(".type-row").forEach((row) => {
      const id = row.dataset.type;
      const [cb, up, down] = row.querySelectorAll("input");
      const update = () => {
        const u = Math.max(0, +up.value || 0);
        const d = Math.max(u, +down.value || 0);
        state.types[id] = [cb.checked, u, d];
        row.classList.toggle("off", !cb.checked);
        state.preset = null;
        markPreset();
        save(); applyStyle();
      };
      cb.addEventListener("change", update);
      up.addEventListener("input", update);
      down.addEventListener("input", update);
      down.addEventListener("change", () => { down.value = state.types[id][2]; });
    });
  }

  function markPreset() {
    document.querySelectorAll("[data-preset]").forEach((b) =>
      b.classList.toggle("active", b.dataset.preset === state.preset));
  }
  document.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => {
    state.preset = b.dataset.preset;
    state.types = structuredClone(PRESETS[state.preset]);
    renderTypes(); markPreset(); save(); applyStyle();
  }));

  document.querySelectorAll("[data-belag]").forEach((cb) => {
    cb.checked = state.belag[cb.dataset.belag];
    cb.addEventListener("change", () => { state.belag[cb.dataset.belag] = cb.checked; save(); applyStyle(); });
  });
  const bindCheck = (sel, key, fn) => {
    const el = $(sel); el.checked = state[key];
    el.addEventListener("change", () => { state[key] = el.checked; save(); fn(); });
  };
  bindCheck("#hide-closed", "hideClosed", applyStyle);
  bindCheck("#hide-restricted", "hideRestricted", applyStyle);
  bindCheck("#mtb-routes", "mtbRoutes", applyBase);

  document.querySelectorAll('input[name="mode"]').forEach((r) => {
    r.checked = r.value === state.mode;
    r.addEventListener("change", () => { state.mode = r.value; save(); applyStyle(); renderLegend(); });
  });
  document.querySelectorAll('input[name="fond"]').forEach((r) => {
    r.checked = r.value === state.fond;
    r.addEventListener("change", () => { state.fond = r.value; save(); applyBase(); });
  });

  function renderLegend() {
    const el = $("#legend");
    if (state.mode === "pente") {
      const g = SLOPE_STOPS.map(([v, c]) => `${c} ${(v / 55) * 100}%`).join(",");
      el.innerHTML = `<h2>Légende – pente</h2>
        <div class="grad" style="background:linear-gradient(90deg,${g})"></div>
        <div class="ticks"><span>0 %</span><span>12</span><span>25</span><span>40</span><span>55 %</span></div>
        <p class="note">Les flèches › indiquent le sens de la descente.</p>`;
    } else {
      el.innerHTML = `<h2>Légende</h2>
        <div class="row"><span class="sw" style="background:${COLORS.ok}"></span>Praticable dans les deux sens</div>
        <div class="row"><span class="sw" style="background:${COLORS.down}"></span>Seulement en descente (flèche ›)</div>
        <div class="row"><span class="sw" style="background:${COLORS.no}"></span>Trop raide</div>
        <div class="row"><span class="sw" style="background:${COLORS.na}"></span>Pente inconnue</div>`;
    }
  }

  // --- popup ----------------------------------------------------------------
  map.on("click", (e) => {
    const feats = map.queryRenderedFeatures(
      [[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: LINE_LAYERS });
    if (!feats.length) return;
    const p = feats[0].properties;
    const t = TYPES.find((x) => x.id === p.t);
    const [, up, down] = state.types[p.t];
    let verdict = "Pente inconnue", vc = COLORS.na;
    if (p.s !== undefined) {
      if (p.s <= up) { verdict = "Praticable dans les deux sens"; vc = COLORS.ok; }
      else if (p.s <= down) { verdict = "Seulement en descente"; vc = COLORS.down; }
      else { verdict = "Trop raide"; vc = COLORS.no; }
    }
    const belag = { 0: "inconnu", 1: "dur", 2: "naturel" }[p.b];
    const rows = [
      ["Type", OBJEKTART[p.o] || t.nom],
      ["Revêtement", belag],
      p.s !== undefined && ["Pente moyenne", `${p.s} %`],
      p.m !== undefined && ["Pente max (20 m)", `${p.m} %`],
      p.zb !== undefined && ["Altitude", `${p.zb} – ${p.zh} m`],
      ["Longueur segment", `${p.l} m`],
      p.r && p.r !== 100 && ["Restriction", RESTRICTIONS[p.r] || p.r],
    ].filter(Boolean);
    new maplibregl.Popup({ maxWidth: "280px" })
      .setLngLat(e.lngLat)
      .setHTML(`<div class="pop"><h3>${p.n ? p.n : t.nom}</h3>
        <table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>
        <div class="verdict" style="color:${vc}">${verdict}</div></div>`)
      .addTo(map);
  });
  map.on("mousemove", (e) => {
    const f = map.queryRenderedFeatures(
      [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: LINE_LAYERS });
    map.getCanvas().style.cursor = f.length ? "pointer" : "";
  });

  // --- régions --------------------------------------------------------------
  let regions = [];
  let fromHash = location.hash.length > 1;
  const mapReady = new Promise((res) => map.on("load", res));

  async function loadRegion(id) {
    const r = regions.find((x) => x.id === id) || regions[0];
    state.region = r.id; save();
    $("#region").value = r.id;
    $("#loading").classList.remove("hidden");
    const [data] = await Promise.all([fetch(r.fichier).then((res) => res.json()), mapReady]);
    if (map.getSource("chemins")) map.getSource("chemins").setData(data);
    else { map.addSource("chemins", { type: "geojson", data, tolerance: 0.2 }); addPathLayers(); }
    applyBase();
    applyStyle();
    const inside = (c) => c.lng > r.bbox[0] && c.lng < r.bbox[2] && c.lat > r.bbox[1] && c.lat < r.bbox[3];
    if (!fromHash || !inside(map.getCenter())) {
      map.fitBounds([[r.bbox[0], r.bbox[1]], [r.bbox[2], r.bbox[3]]], { padding: 20, duration: 0 });
    }
    fromHash = false;
    $("#loading").classList.add("hidden");
  }

  renderTypes(); markPreset(); renderLegend();
  mapReady.then(applyBase);
  (async () => {
    regions = await fetch("data/regions.json").then((r) => r.json());
    $("#region").innerHTML = regions.map((r) =>
      `<option value="${r.id}">${r.nom} (±${r.rayon_km} km)</option>`).join("");
    $("#region").addEventListener("change", (e) => loadRegion(e.target.value));
    // un lien #zoom/lat/lon choisit la région qui contient ce point
    const h = location.hash.slice(1).split("/").map(Number);
    const hit = h.length >= 3 && regions.find((r) =>
      h[2] > r.bbox[0] && h[2] < r.bbox[2] && h[1] > r.bbox[1] && h[1] < r.bbox[3]);
    await loadRegion(hit ? hit.id : state.region);
  })();
})();
