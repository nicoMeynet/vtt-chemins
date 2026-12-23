/* VTT Chemins – affichage des chemins praticables selon le type et la pente. */
(() => {
  "use strict";

  // Catégories produites par pipeline/build_region.py (propriété "t"),
  // alignées sur le dessin de la carte nationale swisstopo
  const TYPES = [
    { id: "route", nom: "Route", detail: "route blanche (dès 3 m)", dash: null, width: 3.4 },
    { id: "c2", nom: "Chemin 2 m", detail: "ligne noire continue", dash: null, width: 2.8 },
    { id: "s1", nom: "Chemin 1 m", detail: "traitillé large", dash: [2.2, 1.2], width: 2.6 },
    { id: "spur", nom: "Trace", detail: "pointillé, piétons", dash: [0.5, 1.3], width: 2.2 },
  ];

  const PRESETS = {
    ebike: { route: [true, 35, 35], c2: [true, 35, 35], s1: [true, 20, 30], spur: [false, 10, 15] },
    muscle: { route: [true, 20, 30], c2: [true, 18, 30], s1: [true, 12, 25], spur: [false, 8, 15] },
    cool: { route: [true, 12, 15], c2: [true, 10, 15], s1: [false, 6, 10], spur: [false, 5, 8] },
  };

  const SCHEMA = 2; // v2 : types alignés sur la carte (2 m = ligne continue, 1 m = traitillé)
  const DEFAULTS = {
    schema: SCHEMA,
    preset: "ebike",
    types: structuredClone(PRESETS.ebike),
    belag: { 0: true, 1: true, 2: true },
    hideClosed: true,
    hideRestricted: false,
    hideDeadEnds: false,
    hideIsolated: false,
    hideSteep: false,
    mtbRoutes: false,
    mode: "ok",
    fond: "gris",
    zone: { nom: "Vionnaz", centre: [6.90236, 46.31094], largeur: 20 },
    route: null,
    descentes: { niveau: "cool", goudron: 25 },
    dessin: { texte: "2027", max: 60 },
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
  let state, stored = {};
  try { stored = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { stored = {}; }
  state = { ...structuredClone(DEFAULTS), ...stored };
  if (stored.types && stored.schema !== SCHEMA) {
    // le sens des types a changé : on repart des valeurs du profil choisi
    state.types = structuredClone(PRESETS[state.preset] || PRESETS.ebike);
    state.preset = PRESETS[state.preset] ? state.preset : "ebike";
    state.schema = SCHEMA;
  }
  for (const t of TYPES) if (!state.types[t.id]) state.types[t.id] = [...PRESETS.ebike[t.id]];
  if (!state.route) state.route = Object.values(state.routes || {})[0] || []; // ancien format par région
  delete state.routes; delete state.region;
  const save = () => localStorage.setItem(KEY, JSON.stringify(state));

  // --- parcours partagé : ?z=lon,lat,largeur&n=ville&p=lon,lat;lon,lat&c=réglages --
  // Les réglages du lien remplacent les tiens, pour retrouver exactement le même tracé.
  const shared = (() => {
    const q = new URLSearchParams(location.search);
    if (!q.get("p")) return null;
    const pts = q.get("p").split(";").map((x) => x.split(",").map(Number))
      .filter((x) => x.length === 2 && x.every(Number.isFinite));
    if (!pts.length) return null;
    const c = (q.get("c") || "").split("_");
    if (c.length === TYPES.length) {
      TYPES.forEach((t, i) => {
        const v = c[i].split(".").map(Number);
        if (v.length === 3 && v.every(Number.isFinite)) state.types[t.id] = [v[0] === 1, v[1], v[2]];
      });
      state.preset = PRESETS[q.get("pr")] ? q.get("pr") : null;
    }
    const b = q.get("b") || "";
    if (/^[01]{3}$/.test(b)) [0, 1, 2].forEach((i) => { state.belag[i] = b[i] === "1"; });
    const l = q.get("l") || "";
    if (/^[01]{2,5}$/.test(l)) {
      state.hideClosed = l[0] === "1"; state.hideRestricted = l[1] === "1";
      state.hideDeadEnds = l[2] === "1"; state.hideIsolated = l[3] === "1";
      state.hideSteep = l[4] === "1";
    }
    const z = (q.get("z") || "").split(",").map(Number);
    if (z.length === 3 && z.every(Number.isFinite)) {
      state.zone = { nom: q.get("n") || "Zone partagée", centre: [z[0], z[1]], largeur: z[2] };
    }
    state.route = pts;
    save();
    history.replaceState(null, "", location.pathname + location.hash);
    return { pts };
  })();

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
    attributionControl: { compact: true, customAttribution: "© Nicolas Meynet" },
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
    if (state.hideDeadEnds) f.push(["!=", ["get", "de"], 1]);
    if (state.hideIsolated) f.push(["!=", ["get", "iso"], 1]);
    if (state.hideSteep) f.push(["any", ["!", ["has", "s"]], ["<=", ["get", "s"], byType(2)]]);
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

  // Culs-de-sac (propriété "de") : calculés une fois par région sur tout le réseau,
  // quel que soit le type coché. Chemins isolés ("iso") : recalculés quand les
  // chemins visibles changent (types, revêtement, légalité), pas les pentes.
  // Un chemin est « ouvert » s'il touche le bord de la zone ou une dalle non calculée :
  // il continue peut-être au-delà, ce n'est donc ni un cul-de-sac ni un chemin isolé.
  const openTest = (z) => {
    const m = 0.0004, b = z.bbox; // ~40 m
    return (c) => {
      if (c[0] < b[0] + m || c[0] > b[2] - m || c[1] < b[1] + m || c[1] > b[3] - m) return true;
      if (!z.missing.size) return false;
      const [E, N] = wgsToLv95(c[0], c[1]);
      for (const [dx, dy] of [[-40, -40], [40, -40], [-40, 40], [40, 40]]) {
        if (z.missing.has(cellKey(E + dx, N + dy))) return true;
      }
      return false;
    };
  };
  const visibleByType = (p) => {
    const ty = state.types[p.t];
    return !!(ty && ty[0] && state.belag[p.b] && !(state.hideClosed && p.r === 2000) &&
      !(state.hideRestricted && p.r === 1900));
  };

  function markDeadEnds(data, z) {
    const dead = R.deadEnds(data.features, () => true, openTest(z));
    data.features.forEach((f, i) => { if (dead[i]) f.properties.de = 1; else delete f.properties.de; });
  }

  // « trop raide » = tronçon rouge : au-dessus de la pente max en descente de son type
  const tooSteep = (p) => p.s !== undefined && p.s > state.types[p.t][2];
  const shown = (p) => visibleByType(p) && !(state.hideSteep && tooSteep(p));
  const linked = (p) => shown(p) && !(state.hideDeadEnds && p.de); // ce qui reste vraiment à l'écran

  let isoKey = null;
  function markIsolated() {
    if (!regionData) return;
    const key = state.hideIsolated
      ? JSON.stringify([zoneId, TYPES.map((t) => state.types[t.id][0]), state.belag, state.hideClosed, state.hideRestricted, state.hideDeadEnds,
        state.hideSteep && TYPES.map((t) => state.types[t.id][2])])
      : "off";
    if (key === isoKey) return;
    const fresh = isoKey === null; // données juste chargées : aucune marque à effacer
    isoKey = key;
    if (fresh && key === "off") return;
    const feats = regionData.features;
    if (!state.hideIsolated) {
      feats.forEach((f) => { delete f.properties.iso; });
    } else {
      const iso = R.isolated(feats, linked, openTest(zone));
      feats.forEach((f, i) => { if (iso[i]) f.properties.iso = 1; else delete f.properties.iso; });
    }
    map.getSource("chemins").setData(regionData);
    route.graph = null; route.graphLoose = null;
  }

  function renderNetworkInfo() {
    if (!regionData) return;
    let vis = 0, de = 0, iso = 0, steep = 0;
    for (const f of regionData.features) {
      const p = f.properties;
      if (!visibleByType(p)) continue;
      if (tooSteep(p)) steep += p.l;
      if (!shown(p)) continue;
      vis += p.l;
      if (p.de) de += p.l;
      if (p.iso && !(state.hideDeadEnds && p.de)) iso += p.l;
    }
    const km = (m) => `${Math.round(m / 1000)} km`;
    $("#steep-info").textContent = `${state.hideSteep ? "Masqués" : "À masquer"} : ${km(steep)}. ` +
      "Tronçons en rouge, au-dessus de ta pente max en descente.";
    $("#dead-info").textContent = `${state.hideDeadEnds ? "Masqués" : "À masquer"} : ${km(de)} sur ${km(vis)} affichés. ` +
      "Un chemin qui ne mène nulle part, quel que soit son type.";
    $("#iso-info").textContent = state.hideIsolated
      ? `Masqués : ${km(iso)}. Tient compte des types cochés et de ce qui est déjà masqué (trop raide, culs-de-sac).`
      : "Chemins qui ne rejoignent plus le réseau principal avec les types cochés.";
  }

  function applyStyle() {
    if (!map.getSource("chemins")) return;
    markIsolated();
    renderNetworkInfo();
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
    invalidateGraph();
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
    const small = window.matchMedia("(max-width: 720px)").matches;
    $("#toggle-panel").textContent = isOpen ? (small ? "✕" : "Carte") : (small ? "⚙︎" : "Réglages");
  };
  $("#toggle-panel").addEventListener("click", () => togglePanel());
  if (window.matchMedia("(max-width: 720px)").matches) togglePanel(false);
  else togglePanel(true);

  function symbolSvg(t) {
    if (t.id === "route") {
      return `<svg class="sym" viewBox="0 0 34 8"><line x1="1" y1="4" x2="33" y2="4" stroke="#222" stroke-width="6"/>` +
        `<line x1="1" y1="4" x2="33" y2="4" stroke="#fff" stroke-width="3.6"/></svg>`;
    }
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
  bindCheck("#hide-dead-ends", "hideDeadEnds", applyStyle);
  bindCheck("#hide-isolated", "hideIsolated", applyStyle);
  bindCheck("#hide-steep", "hideSteep", applyStyle);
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

  // --- tracé de parcours ----------------------------------------------------
  const R = window.VTTRoute;
  const route = { active: false, pts: [], markers: [], graph: null, res: null };
  let regionData = null;

  function accept(p) {
    const ty = state.types[p.t];
    const no = { up: false, down: false };
    if (!ty || !ty[0] || !state.belag[p.b]) return no;
    if (state.hideClosed && p.r === 2000) return no;
    if (state.hideRestricted && p.r === 1900) return no;
    if (state.hideDeadEnds && p.de) return no;
    if (state.hideIsolated && p.iso) return no;
    if (p.s === undefined) return { up: true, down: true };
    return { up: p.s <= ty[1], down: p.s <= ty[2] };
  }

  // même filtre mais pentes ignorées : les tronçons trop raides sont pénalisés et marqués
  function acceptLoose(p) {
    const strict = accept(p);
    const ty = state.types[p.t];
    if (!ty || !ty[0] || !state.belag[p.b]) return strict;
    if ((state.hideClosed && p.r === 2000) || (state.hideRestricted && p.r === 1900)) return strict;
    if ((state.hideDeadEnds && p.de) || (state.hideIsolated && p.iso)) return strict;
    return { up: true, down: true, upBad: !strict.up, downBad: !strict.down };
  }

  function getGraph(loose = false) {
    const k = loose ? "graphLoose" : "graph";
    if (!route[k] && regionData) route[k] = R.buildGraph(regionData.features, loose ? acceptLoose : accept);
    return route[k];
  }

  function invalidateGraph() {
    route.graph = null; route.graphLoose = null;
    if (route.pts.length) recompute();
    refreshIdeas();
  }

  function addRouteLayers() {
    map.addSource("parcours", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("curseur", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    if (!map.hasImage("fleche-route")) map.addImage("fleche-route", chevron("#ffffff", "#3d1f8f"), { pixelRatio: 2 });
    map.addLayer({ id: "parcours-casing", type: "line", source: "parcours", filter: ["==", ["get", "k"], "ok"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 7, 16, 12] } });
    map.addLayer({ id: "parcours-ligne", type: "line", source: "parcours", filter: ["==", ["get", "k"], "ok"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#5b3cc4", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 4, 16, 7], "line-opacity": 0.9 } });
    map.addLayer({ id: "parcours-trou", type: "line", source: "parcours", filter: ["==", ["get", "k"], "trou"],
      paint: { "line-color": "#d62828", "line-width": 3, "line-dasharray": [1.5, 1.5] } });
    map.addLayer({ id: "parcours-raide", type: "line", source: "parcours", filter: ["==", ["get", "k"], "raide"],
      layout: { "line-cap": "round" },
      paint: { "line-color": "#d62828", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 4, 16, 7] } });
    map.addLayer({ id: "parcours-sens", type: "symbol", source: "parcours", filter: ["==", ["get", "k"], "ok"],
      layout: { "symbol-placement": "line", "symbol-spacing": 90, "icon-image": "fleche-route",
                "icon-size": 0.8, "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true } });
    addIdeaLayers();
    map.addLayer({ id: "curseur", type: "circle", source: "curseur",
      paint: { "circle-radius": 7, "circle-color": "#5b3cc4", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
  }

  function chevron(halo, color) {
    const size = 32, c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    g.lineCap = "round"; g.lineJoin = "round";
    const path = () => { g.beginPath(); g.moveTo(12, 9); g.lineTo(20, 16); g.lineTo(12, 23); };
    g.strokeStyle = color; g.lineWidth = 8; path(); g.stroke();
    g.strokeStyle = halo; g.lineWidth = 3.5; path(); g.stroke();
    return g.getImageData(0, 0, size, size);
  }

  function markerEl(i, n) {
    const el = document.createElement("div");
    el.className = "wp" + (i === 0 ? " wp-start" : i === n - 1 && n > 1 ? " wp-end" : "");
    el.textContent = i === 0 ? "A" : i === n - 1 && n > 1 ? "B" : String(i);
    if (n > 12 && i > 0 && i < n - 1) el.classList.add("wp-mini"); // beaucoup d'étapes : de simples points
    el.title = "Glisser pour déplacer · double-clic pour supprimer";
    return el;
  }

  function renderMarkers() {
    route.markers.forEach((m) => m.remove());
    route.markers = route.pts.map((pt, i) => {
      const el = markerEl(i, route.pts.length);
      const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(pt).addTo(map);
      m.on("dragend", () => { const ll = m.getLngLat(); route.pts[i] = [ll.lng, ll.lat]; changed(); });
      el.addEventListener("dblclick", (ev) => { ev.stopPropagation(); route.pts.splice(i, 1); changed(); });
      return m;
    });
  }

  function changed() {
    state.route = route.pts; save();
    renderMarkers(); recompute();
  }

  function recompute() {
    const g = getGraph();
    const fc = { type: "FeatureCollection", features: [] };
    const res = { legs: [], dist: 0, up: 0, down: 0, maxSlope: 0, profile: [], line: [], problems: [] };
    if (g && route.pts.length) {
      const nodes = route.pts.map((p) => R.nearest(g, p));
      nodes.forEach((n, i) => { if (n < 0) res.problems.push(`Le point ${markerEl(i, nodes.length).textContent} est loin de tout chemin accepté.`); });
      for (let i = 0; i + 1 < nodes.length; i++) {
        const a = nodes[i], b = nodes[i + 1];
        const name = (j) => markerEl(j, nodes.length).textContent;
        let gg = g;
        let edges = a >= 0 && b >= 0 ? R.astar(g, a, b) : null;
        if (!edges && a >= 0 && b >= 0) {
          // repli : meilleur tracé en acceptant des tronçons trop raides
          gg = getGraph(true);
          const la = R.nearest(gg, route.pts[i]), lb = R.nearest(gg, route.pts[i + 1]);
          edges = la >= 0 && lb >= 0 ? R.astar(gg, la, lb) : null;
          if (edges) res.legStartZ = gg.z[la];
        }
        if (!edges) {
          fc.features.push({ type: "Feature", properties: { k: "trou" },
            geometry: { type: "LineString", coordinates: [route.pts[i], route.pts[i + 1]] } });
          if (a >= 0 && b >= 0) res.problems.push(`Aucun chemin accepté ne relie ${name(i)} et ${name(i + 1)}.`);
          continue;
        }
        const s = R.summarize(edges, gg === g ? g.z[a] : res.legStartZ);
        if (s.badLen > 0) {
          res.problems.push(`Pas de passage dans tes limites entre ${name(i)} et ${name(i + 1)} : ` +
            `le meilleur tracé a ${Math.round(s.badLen)} m trop raides (en rouge).`);
          s.badLines.forEach((c) => fc.features.push({ type: "Feature", properties: { k: "raide" },
            geometry: { type: "LineString", coordinates: c } }));
        }
        const off = res.dist;
        s.profile.forEach((pt) => res.profile.push([pt[0] + off, ...pt.slice(1)]));
        res.dist += s.dist; res.up += s.up; res.down += s.down;
        res.maxSlope = Math.max(res.maxSlope, s.maxSlope);
        res.line.push(...s.line);
        if (s.line.length > 1) fc.features.push({ type: "Feature", properties: { k: "ok" },
          geometry: { type: "LineString", coordinates: s.line } });
      }
    }
    route.res = res;
    if (map.getSource("parcours")) map.getSource("parcours").setData(fc);
    renderRouteCard();
  }

  const fmtKm = (m) => (m / 1000).toFixed(m < 10000 ? 2 : 1).replace(".", ",") + " km";

  function renderRouteCard() {
    const card = $("#route-card");
    card.hidden = !route.active;
    const r = route.res;
    const n = route.pts.length;
    $("#route-stats").innerHTML = n < 2
      ? `<p class="note">${n === 0 ? "Touche la carte pour placer le départ." : "Touche la carte pour placer l'arrivée ou une étape."}
         Les points se déplacent en les glissant ; double-clic pour en supprimer un.</p>`
      : `<div class="stats">
          <div><b>${fmtKm(r.dist)}</b><span>distance</span></div>
          <div><b>${Math.round(r.up)} m</b><span>montée</span></div>
          <div><b>${Math.round(r.down)} m</b><span>descente</span></div>
          <div><b>${r.maxSlope.toFixed(0)} %</b><span>pente max</span></div>
        </div>`;
    $("#route-problems").innerHTML = r && r.problems.length
      ? r.problems.map((p) => `<p class="warn">${p}</p>`).join("") : "";
    renderTab();
    drawProfile();
    $("#route-undo").disabled = !n;
    $("#route-loop").disabled = n < 2;
    $("#route-reverse").disabled = n < 2;
    $("#route-gpx").disabled = !(r && r.line.length > 1);
    $("#route-share").disabled = n < 2;
    $("#route-clear").disabled = !n;
  }

  function drawProfile() {
    const svg = $("#profile");
    const pr = route.res ? route.res.profile : [];
    if (pr.length < 2) { svg.innerHTML = ""; svg.style.display = "none"; return; }
    svg.style.display = "block";
    const W = Math.max(200, Math.round(svg.clientWidth || 440)), H = 96, pad = { l: 34, r: 6, t: 8, b: 16 };
    const dmax = pr[pr.length - 1][0] || 1;
    let zmin = Math.min(...pr.map((p) => p[1])), zmax = Math.max(...pr.map((p) => p[1]));
    if (zmax - zmin < 50) { const m = (zmax + zmin) / 2; zmin = m - 25; zmax = m + 25; }
    const x = (d) => pad.l + (d / dmax) * (W - pad.l - pad.r);
    const y = (z) => pad.t + (1 - (z - zmin) / (zmax - zmin)) * (H - pad.t - pad.b);
    const slopeColor = (gr) => {
      if (gr === null) return COLORS.na;
      const a = Math.abs(gr);
      let c = SLOPE_STOPS[0][1];
      for (const [v, col] of SLOPE_STOPS) if (a >= v) c = col;
      return c;
    };
    let bars = "";
    for (let i = 1; i < pr.length; i++) {
      const [d0, z0] = pr[i - 1], [d1, z1, , , gr] = pr[i];
      bars += `<path d="M${x(d0)},${H - pad.b} L${x(d0)},${y(z0)} L${x(d1)},${y(z1)} L${x(d1)},${H - pad.b}Z" fill="${slopeColor(gr)}" />`;
    }
    const line = pr.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML = `${bars}<path d="${line}" fill="none" stroke="#1d1f1c" stroke-width="1.5"/>
      <text x="2" y="${pad.t + 8}" class="ax">${Math.round(zmax)} m</text>
      <text x="2" y="${H - pad.b}" class="ax">${Math.round(zmin)} m</text>
      <text x="${W - pad.r}" y="${H - 3}" class="ax" text-anchor="end">${fmtKm(dmax)}</text>
      <line id="pcur" y1="${pad.t}" y2="${H - pad.b}" stroke="#5b3cc4" stroke-width="1.5" visibility="hidden"/>`;
    svg.onpointermove = (ev) => {
      const rect = svg.getBoundingClientRect();
      const d = ((ev.clientX - rect.left) / rect.width * W - pad.l) / (W - pad.l - pad.r) * dmax;
      let i = pr.findIndex((p) => p[0] >= d); if (i < 0) i = pr.length - 1;
      const p = pr[i];
      const cur = svg.querySelector("#pcur");
      cur.setAttribute("x1", x(p[0])); cur.setAttribute("x2", x(p[0])); cur.setAttribute("visibility", "visible");
      $("#profile-info").textContent = `${fmtKm(p[0])} · ${Math.round(p[1])} m` +
        (p[4] !== null ? ` · ${p[4] > 0 ? "+" : ""}${p[4]} %` : "");
      map.getSource("curseur").setData({ type: "Point", coordinates: [p[2], p[3]] });
    };
    svg.onpointerleave = () => {
      svg.querySelector("#pcur").setAttribute("visibility", "hidden");
      $("#profile-info").textContent = "";
      map.getSource("curseur").setData({ type: "FeatureCollection", features: [] });
    };
  }

  function exportGpx() {
    const r = route.res;
    if (!r || r.line.length < 2) return;
    const name = `VTT Chemins – ${state.zone.nom} – ${new Date().toLocaleDateString("fr-CH")}`;
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const pts = r.profile.map((p) =>
      `<trkpt lat="${p[3].toFixed(6)}" lon="${p[2].toFixed(6)}"><ele>${p[1].toFixed(1)}</ele></trkpt>`).join("\n      ");
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="VTT Chemins" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(name)}</name></metadata>
  <trk><name>${esc(name)}</name><type>cycling</type>
    <trkseg>
      ${pts}
    </trkseg>
  </trk>
</gpx>
`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([gpx], { type: "application/gpx+xml" }));
    const slug = state.zone.nom.normalize("NFD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
    a.download = `vtt-${slug}-${new Date().toISOString().slice(0, 10)}.gpx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function shareUrl() {
    const pts = route.pts.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(";");
    const c = TYPES.map((t) => { const [on, u, d] = state.types[t.id]; return `${on ? 1 : 0}.${u}.${d}`; }).join("_");
    const b = [0, 1, 2].map((i) => (state.belag[i] ? 1 : 0)).join("");
    const l = [state.hideClosed, state.hideRestricted, state.hideDeadEnds, state.hideIsolated, state.hideSteep].map((x) => (x ? 1 : 0)).join("");
    const z = state.zone;
    let q = `?z=${z.centre[0].toFixed(5)},${z.centre[1].toFixed(5)},${z.largeur}` +
      `&n=${encodeURIComponent(z.nom)}&p=${pts}&c=${c}&b=${b}&l=${l}`;
    if (state.preset) q += `&pr=${state.preset}`;
    return location.origin + location.pathname + q;
  }

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("show"), 2500);
  }

  async function shareRoute() {
    const url = shareUrl();
    const r = route.res;
    const text = `Parcours VTT : ${fmtKm(r.dist)}, ${Math.round(r.up)} m de montée`;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: "VTT Chemins", text, url }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); toast("Lien du parcours copié"); }
    catch { window.prompt("Copie ce lien :", url); }
  }

  function setRouteMode(on) {
    route.active = on;
    $("#toggle-route").classList.toggle("on", on);
    $("#toggle-route").setAttribute("aria-pressed", String(on));
    document.body.classList.toggle("routing", on);
    if (on && window.matchMedia("(max-width: 720px)").matches) togglePanel(false);
    renderRouteCard();
    setTab(on ? ideas.tab : "trace", !on);
  }

  // --- idées de parcours : descentes sympas et dessin --------------------------
  // Les deux onglets partagent la même mécanique : un calcul en arrière-plan (calcul.js)
  // propose des tracés, on en choisit un sur la carte ou dans la liste, puis il devient le parcours.
  const PALETTE = ["#d6336c", "#1c7ed6", "#e8590c", "#7048e8", "#0c8599", "#a61e4d", "#5c940d", "#c2255c", "#364fc7", "#b35c00"];
  const DIM = 0.25;
  const newIdeas = () => ({ key: null, list: [], sel: -1, busy: false, msg: "" });
  const ideas = { tab: "trace", descentes: newIdeas(), dessin: newIdeas(), worker: null, job: 0 };
  const VERSION = (document.currentScript.src.split("?")[1] || "");

  // tout ce qui change les chemins utilisables rend les propositions périmées
  const networkKey = () => JSON.stringify([zoneId, state.types, state.belag, state.hideClosed, state.hideRestricted,
    state.hideDeadEnds, state.hideIsolated, state.hideIsolated && state.hideSteep]);

  function compute(op, args) {
    if (ideas.worker) ideas.worker.terminate(); // un nouveau calcul remplace le précédent
    for (const k of ["descentes", "dessin"]) if (ideas[k].busy) { ideas[k].busy = false; ideas[k].key = null; }
    const feats = [], segs = [];
    for (const f of regionData.features) {
      const ok = accept(f.properties);
      if (!ok.up && !ok.down) continue;
      feats.push(f); segs.push({ c: f.geometry.coordinates, p: f.properties, up: ok.up, down: ok.down });
    }
    const w = ideas.worker = new Worker(`calcul.js?${VERSION}`);
    return new Promise((resolve, reject) => {
      w.onmessage = ({ data }) => {
        w.terminate(); if (ideas.worker === w) ideas.worker = null;
        if (data.error) { reject(new Error(data.error)); return; }
        data.results.forEach((r) => { r.path = r.edges.map(([i, rev]) => [feats[i], rev]); });
        resolve(data);
      };
      w.onerror = (e) => { w.terminate(); if (ideas.worker === w) ideas.worker = null; reject(new Error(e.message || "calcul impossible")); };
      w.postMessage({ op, segs, bbox: zone.bbox, args });
    });
  }

  async function runIdeas(op, args, onDone) {
    if (!regionData) return;
    const it = ideas[op] = newIdeas(), key = networkKey();
    renderIdeas();
    try {
      const pending = compute(op, args);
      it.busy = true; it.key = key; renderIdeas();
      const data = await pending;
      if (ideas[op] !== it) return;
      it.list = data.results; onDone(it, data);
    } catch (e) {
      if (ideas[op] !== it) return;
      it.msg = "Le calcul n'a pas abouti. Réessaie, ou choisis une zone plus petite.";
      console.error(e);
    }
    it.busy = false;
    renderIdeas();
    if (ideas.tab === op && it.list.length) fitIdeas(it.sel >= 0 ? [it.list[it.sel]] : it.list);
  }

  const runDescents = () => runIdeas("descentes",
    { niveau: state.descentes.niveau, goudron: state.descentes.goudron / 100 },
    (it) => { if (!it.list.length) it.msg = "Aucune descente avec ces critères. Essaie plus de goudron, un autre niveau ou une zone plus large."; });

  const runDrawing = () => {
    const text = $("#dessin-texte").value.trim();
    if (!text) { ideas.dessin = { ...newIdeas(), msg: "Écris d'abord un mot ou une date." }; renderIdeas(); return; }
    state.dessin = { texte: text, max: Number($("#dessin-max").value) }; save();
    runIdeas("dessin", { text, maxLen: state.dessin.max * 1000 }, (it, data) => {
      const skip = data.ignored.length ? `Caractères ignorés : ${data.ignored.join(" ")}. ` : "";
      if (it.list.length) { it.sel = 0; it.msg = skip; }
      else if (!data.text) it.msg = skip + "Utilise des lettres, des chiffres ou ♥.";
      else it.msg = skip + "Aucun dessin trouvé. Essaie une longueur plus grande, un texte plus court ou une zone plus large.";
    });
  };

  // réglages ou zone modifiés : on recalcule les descentes affichées, le dessin attend un clic
  let refreshTimer = 0;
  function refreshIdeas() {
    if (!zoneId) return;
    const key = networkKey();
    if (ideas.dessin.key && ideas.dessin.key !== key) {
      ideas.dessin = { ...newIdeas(), msg: "Les chemins ont changé : relance le dessin." };
    }
    if (ideas.descentes.key && ideas.descentes.key !== key) ideas.descentes = newIdeas();
    renderIdeas();
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { if (ideas.tab === "descentes" && ideas.descentes.key !== networkKey()) runDescents(); }, 400);
  }

  function setTab(tab, keep = false) {
    if (keep) { renderIdeas(tab); return; } // carte fermée : on garde l'onglet pour la prochaine fois
    ideas.tab = tab;
    renderRouteCard(); renderIdeas();
    if (tab === "descentes" && !ideas.descentes.busy && ideas.descentes.key !== networkKey()) runDescents();
  }

  function renderTab() {
    document.querySelectorAll("[data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === ideas.tab);
      b.setAttribute("aria-selected", String(b.dataset.tab === ideas.tab));
    });
    for (const t of ["trace", "descentes", "dessin"]) $(`#tab-${t}`).hidden = t !== ideas.tab;
    document.body.classList.toggle("ideas", route.active && ideas.tab !== "trace");
  }

  function addIdeaLayers() {
    map.addSource("idees", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const w = (a, b) => ["interpolate", ["linear"], ["zoom"], 11, ["case", ["==", ["get", "sel"], 1], a + 2, a],
                         16, ["case", ["==", ["get", "sel"], 1], b + 3, b]];
    const op = ["case", ["==", ["get", "sel"], 0], 0.45, 1]; // sel : 1 choisi, 0 pas choisi, -1 rien n'est choisi
    const lay = { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "sel"] };
    map.addLayer({ id: "idees-liaison", type: "line", source: "idees", filter: ["==", ["get", "k"], "liaison"],
      paint: { "line-color": "#9775fa", "line-width": 3, "line-dasharray": [1.2, 1.2] } });
    map.addLayer({ id: "idees-bord", type: "line", source: "idees", filter: ["==", ["get", "k"], "trait"], layout: lay,
      paint: { "line-color": "#ffffff", "line-width": w(6, 11), "line-opacity": op } });
    map.addLayer({ id: "idees-ligne", type: "line", source: "idees", filter: ["==", ["get", "k"], "trait"], layout: lay,
      paint: { "line-color": ["get", "color"], "line-width": w(3, 6), "line-opacity": op } });
    map.addLayer({ id: "idees-sens", type: "symbol", source: "idees", filter: ["all", ["==", ["get", "k"], "trait"], ["==", ["get", "sens"], 1]],
      layout: { "symbol-placement": "line", "symbol-spacing": 90, "icon-image": "fleche-route", "icon-size": 0.75,
                "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true } });
  }

  const pathLine = (path) => path.flatMap(([f, rev], i) => {
    const c = rev ? [...f.geometry.coordinates].reverse() : f.geometry.coordinates;
    return i ? c.slice(1) : c;
  });

  function renderIdeas(tab = ideas.tab) {
    const on = route.active && tab !== "trace", it = ideas[tab];
    if (map.getSource("idees")) {
      const features = [];
      if (on) it.list.forEach((r, i) => {
        if (tab === "dessin" && i !== it.sel) return; // un seul dessin à la fois, sinon c'est illisible
        const sel = it.sel < 0 ? -1 : i === it.sel ? 1 : 0;
        const add = (k, path) => features.push({ type: "Feature", properties: { k, i, sel, sens: tab === "descentes" ? 1 : 0,
          color: tab === "dessin" ? "#5b3cc4" : PALETTE[i % PALETTE.length] }, geometry: { type: "LineString", coordinates: pathLine(path) } });
        if (!r.pen) { add("trait", r.path); return; }
        for (let a = 0, b = 0; a < r.path.length; a = b) { // traits des lettres et liaisons, séparés
          while (b < r.path.length && r.pen[b] === r.pen[a]) b++;
          add(r.pen[a] ? "trait" : "liaison", r.path.slice(a, b));
        }
      });
      map.getSource("idees").setData({ type: "FeatureCollection", features });
      const dim = on && features.length ? DIM : 1;
      for (const t of TYPES) {
        map.setPaintProperty(`l-${t.id}`, "line-opacity", dim);
        map.setPaintProperty(`c-${t.id}`, "line-opacity", dim * 0.85);
      }
      map.setPaintProperty("fleches", "icon-opacity", dim === 1 ? 1 : 0);
      for (const l of ["parcours-casing", "parcours-ligne", "parcours-trou", "parcours-raide", "parcours-sens"]) {
        map.setLayoutProperty(l, "visibility", on ? "none" : "visible");
      }
    }
    if (!on) return;
    const pct = (x) => `${Math.round(x * 100)} %`;
    const info = $(`#${tab}-info`), list = $(`#${tab}-liste`);
    info.textContent = it.busy ? (tab === "dessin" ? "Je cherche où écrire… (quelques secondes)" : "Recherche des descentes…")
      : it.msg || (tab === "descentes" && it.list.length ? `${it.list.length} descente${it.list.length > 1 ? "s" : ""}, les plus sympas en haut` : "");
    list.innerHTML = it.list.map((r, i) => {
      const main = tab === "descentes"
        ? `<b>${fmtKm(r.len)}</b> · −${Math.round(r.drop)} m · ${Math.round(r.grade)} %`
        : `<b>${r.gap < 0.047 ? "Bien lisible" : r.gap < 0.06 ? "Lisible" : "Approximatif"}</b> · ${fmtKm(r.length)} · +${Math.round(r.climb)} m`;
      const sub = tab === "descentes"
        ? `goudron ${pct(r.paved)} · sentier 1 m ${pct(r.trail)}${r.up > 5 ? ` · remontée ${Math.round(r.up)} m` : ""}`
        : `lettres de ${(r.height / 1000).toFixed(1).replace(".", ",")} km de haut`;
      const color = tab === "dessin" ? "#5b3cc4" : PALETTE[i % PALETTE.length];
      return `<button class="idea${i === it.sel ? " active" : ""}" data-i="${i}" aria-pressed="${i === it.sel}">
        <span class="idea-sw" style="background:${color}"></span><span><span class="idea-main">${main}</span><small>${sub}</small></span></button>`;
    }).join("");
    $(`#${tab}-utiliser`).disabled = it.sel < 0;
  }

  function fitIdeas(list) {
    const b = new maplibregl.LngLatBounds();
    list.forEach((r) => pathLine(r.path).forEach((c) => b.extend(c)));
    // laisse libre la place prise par la carte d'infos (à gauche ou en bas) et par les réglages (à droite)
    const box = map.getContainer().getBoundingClientRect(), card = $("#route-card").getBoundingClientRect();
    const pad = { top: 40, left: 40, right: 40, bottom: 40 };
    if (window.matchMedia("(max-width: 720px)").matches) pad.bottom = Math.min(card.height + 30, box.height * 0.62);
    else {
      pad.left = card.right + 20;
      if (!panel.classList.contains("closed")) pad.right = panel.offsetWidth + 20;
      if (box.width - pad.left - pad.right < 200) { pad.left = 40; pad.bottom = Math.min(card.height + 30, box.height * 0.62); }
    }
    map.fitBounds(b, { padding: pad, duration: 600, maxZoom: 15 });
  }

  function selectIdea(i, { fit = true } = {}) {
    const it = ideas[ideas.tab];
    it.sel = i; renderIdeas();
    const el = $(`#${ideas.tab}-liste [data-i="${i}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
    if (fit) fitIdeas([it.list[i]]);
  }

  function useIdea() {
    const it = ideas[ideas.tab], r = it.list[it.sel];
    if (!r) return;
    route.pts = R.waypoints(getGraph(), r.path);
    ideas.tab = "trace"; // avant changed() : la carte d'infos se redessine avec le nouveau parcours
    changed();
    renderIdeas();
    toast("Parcours prêt : profil, GPX et partage");
  }

  document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
  for (const t of ["descentes", "dessin"]) {
    $(`#${t}-liste`).addEventListener("click", (e) => {
      const b = e.target.closest("[data-i]");
      if (b) selectIdea(Number(b.dataset.i));
    });
    $(`#${t}-utiliser`).addEventListener("click", useIdea);
  }
  $("#descentes-niveau").value = state.descentes.niveau;
  $("#descentes-goudron").value = String(state.descentes.goudron);
  for (const [sel, k] of [["#descentes-niveau", "niveau"], ["#descentes-goudron", "goudron"]]) {
    $(sel).addEventListener("change", (e) => {
      state.descentes[k] = k === "goudron" ? Number(e.target.value) : e.target.value; save(); runDescents();
    });
  }
  $("#dessin-texte").value = state.dessin.texte;
  $("#dessin-max").value = String(state.dessin.max);
  $("#dessin-form").addEventListener("submit", (e) => { e.preventDefault(); $("#dessin-texte").blur(); runDrawing(); });

  $("#toggle-route").addEventListener("click", () => setRouteMode(!route.active));
  $("#route-undo").addEventListener("click", () => { route.pts.pop(); changed(); });
  $("#route-loop").addEventListener("click", () => { route.pts.push([...route.pts[0]]); changed(); });
  $("#route-reverse").addEventListener("click", () => { route.pts.reverse(); changed(); });
  $("#route-clear").addEventListener("click", () => { route.pts = []; changed(); });
  $("#route-gpx").addEventListener("click", exportGpx);
  $("#route-share").addEventListener("click", shareRoute);
  $("#route-close").addEventListener("click", () => setRouteMode(false));

  // --- popup ----------------------------------------------------------------
  map.on("click", (e) => {
    if (route.active && ideas.tab !== "trace") {
      const hit = map.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: ["idees-ligne"] });
      if (hit.length) selectIdea(hit[0].properties.i, { fit: false });
      return;
    }
    if (route.active) {
      route.pts.push([e.lngLat.lng, e.lngLat.lat]);
      changed();
      return;
    }
    if (!map.getLayer(LINE_LAYERS[0])) return; // chemins pas encore chargés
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
    if (!map.getLayer(LINE_LAYERS[0])) return; // chemins pas encore chargés
    const f = map.queryRenderedFeatures(
      [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: LINE_LAYERS });
    map.getCanvas().style.cursor = f.length ? "pointer" : "";
  });

  // --- zone : ville + largeur, données en dalles de 5 km ----------------------
  // Conversion WGS84 -> LV95 (formules approchées swisstopo, précision ~1 m)
  function wgsToLv95(lon, lat) {
    const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
    const E = 2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3;
    const N = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3;
    return [E, N];
  }
  let CELL_KM = 5;
  const cellKey = (E, N) => {
    const s = CELL_KM * 1000;
    return `${Math.floor(E / s) * CELL_KM}_${Math.floor(N / s) * CELL_KM}`;
  };

  let index = null;           // dalles disponibles
  const cellCache = new Map();
  let zone = null;            // { bbox, missing:Set, cells }
  let zoneId = "";
  let fromHash = location.hash.length > 1;
  const mapReady = new Promise((res) => map.on("load", res));
  const WIDTHS = [4, 6, 10, 16, 20, 30];

  function zoneBbox(z) {
    const h = z.largeur / 2, [lon, lat] = z.centre;
    const dlat = h / 111.32, dlon = h / (111.32 * Math.cos(lat * Math.PI / 180));
    return [lon - dlon, lat - dlat, lon + dlon, lat + dlat];
  }

  function loadCell(k) {
    if (!cellCache.has(k)) {
      cellCache.set(k, fetch(`data/dalles/${k}.geojson`).then((r) => (r.ok ? r.json() : { features: [] })));
    }
    return cellCache.get(k);
  }

  async function loadZone({ sharedPts = null, fit = true } = {}) {
    const z = state.zone;
    save();
    renderZoneControls();
    $("#loading").classList.remove("hidden");
    if (!index) index = await fetch("data/dalles.json").then((r) => r.json());
    CELL_KM = index.taille_km || 5;
    const available = new Set(index.dalles);
    const bbox = zoneBbox(z);
    // dalles couvertes : à partir des 4 coins en LV95
    const corners = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]].map((c) => wgsToLv95(...c));
    const s = CELL_KM * 1000;
    // on néglige une dalle dans laquelle la zone ne déborde que de quelques mètres (< 250 m)
    const EDGE = 250;
    const emin = Math.min(...corners.map((c) => c[0])), emax = Math.max(...corners.map((c) => c[0]));
    const nmin = Math.min(...corners.map((c) => c[1])), nmax = Math.max(...corners.map((c) => c[1]));
    const e0 = Math.floor((emin + EDGE) / s), e1 = Math.floor((emax - EDGE) / s);
    const n0 = Math.floor((nmin + EDGE) / s), n1 = Math.floor((nmax - EDGE) / s);
    const cells = [], missing = new Set();
    for (let e = e0; e <= e1; e++) for (let n = n0; n <= n1; n++) {
      const k = `${e * CELL_KM}_${n * CELL_KM}`;
      if (available.has(k)) cells.push(k); else missing.add(k);
    }
    const [parts] = await Promise.all([Promise.all(cells.map(loadCell)), mapReady]);
    const inside = (c) => c[0] >= bbox[0] && c[0] <= bbox[2] && c[1] >= bbox[1] && c[1] <= bbox[3];
    const features = [];
    for (const part of parts) for (const f of part.features) {
      const g = f.geometry.coordinates;
      if (inside(g[0]) || inside(g[g.length - 1])) features.push(f);
    }
    const data = { type: "FeatureCollection", features };
    zone = { bbox, missing, cells };
    zoneId = `${z.centre.join(",")},${z.largeur}`;
    regionData = data;
    isoKey = null;
    markDeadEnds(data, zone);
    route.graph = null; route.graphLoose = null;
    route.pts = [...(state.route || [])];
    if (map.getSource("chemins")) map.getSource("chemins").setData(data);
    else { map.addSource("chemins", { type: "geojson", data, tolerance: 0.2 }); addPathLayers(); addRouteLayers(); }
    if (map.getSource("zone")) map.getSource("zone").setData(zoneOutline(bbox));
    else {
      map.addSource("zone", { type: "geojson", data: zoneOutline(bbox) });
      map.addLayer({ id: "zone-hors", type: "fill", source: "zone", paint: { "fill-color": "#1f2a24", "fill-opacity": 0.18 } }, "c-spur");
    }
    renderMarkers();
    applyBase();
    applyStyle();
    renderZoneWarning(cells.length, missing.size);
    const c = map.getCenter();
    if (sharedPts) {
      const line = route.res && route.res.line.length ? route.res.line : sharedPts;
      const all = [...sharedPts, ...line];
      map.fitBounds([[Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))],
                     [Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))]],
        { padding: { top: 40, left: 40, right: 40, bottom: 260 }, duration: 0, maxZoom: 16 });
      ideas.tab = "trace"; setRouteMode(true);
      toast("Parcours partagé chargé");
    } else if (fit && !(fromHash && inside([c.lng, c.lat]))) {
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 20, duration: fromHash ? 0 : 600 });
    }
    fromHash = false;
    $("#loading").classList.add("hidden");
  }

  // assombrit tout ce qui est hors de la zone
  function zoneOutline(b) {
    const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
    const hole = [[b[0], b[1]], [b[0], b[3]], [b[2], b[3]], [b[2], b[1]], [b[0], b[1]]];
    return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world, hole] } };
  }

  function renderZoneWarning(nOk, nMissing) {
    const el = $("#zone-warn");
    if (!nMissing) { el.hidden = true; return; }
    const rayon = Math.ceil(state.zone.largeur / 2);
    el.hidden = false;
    el.innerHTML = `<b>${nOk ? "Une partie de la zone n'est pas encore calculée" : "Cette zone n'est pas encore calculée"}</b>
      (${nMissing} dalle${nMissing > 1 ? "s" : ""} de 5 km manquante${nMissing > 1 ? "s" : ""}).
      Pour l'ajouter : sur GitHub, <a href="https://github.com/nicoMeynet/vtt-chemins/actions/workflows/ajouter-region.yml"
      target="_blank" rel="noopener">Actions → « Ajouter une région »</a> → Run workflow, avec
      lieu <code>${state.zone.centre[0].toFixed(5)},${state.zone.centre[1].toFixed(5)}</code> (centre de ${escapeHtml(state.zone.nom)})
      et rayon <code>${rayon}</code>. Environ 10 à 20 min.
      <button class="icon-btn" aria-label="Fermer">✕</button>`;
    el.querySelector("button").onclick = () => { el.hidden = true; };
  }
  const escapeHtml = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // --- recherche de ville (API geo.admin.ch) ---
  let suggestions = [];
  // Localités du gazetteer swisstopo : « Ort Bex (VD) - Bex » est centré sur le village,
  // contrairement à la commune (gg25) centrée sur tout son territoire.
  function placeLabel(label) {
    label = label.replace(/\s+/g, " ").replace(/ <\/b>/, "</b>"); // certains noms contiennent un retour à la ligne
    const name = (label.match(/<b>(.*?)<\/b>/) || [, ""])[1];
    const rest = label.replace(/<i>[^<]*<\/i>\s*/g, "").replace(/<b>.*?<\/b>/, "").replace(/<[^>]+>/g, "").trim();
    const m = rest.match(/^\(([A-Z]{2})\)\s*-\s*(.*)$/);
    if (!m) return name;
    return m[2] && m[2] !== name ? `${name} (${m[1]}) – ${m[2]}` : `${name} (${m[1]})`;
  }
  async function searchPlaces(text) {
    const url = "https://api3.geo.admin.ch/rest/services/api/SearchServer?type=locations&origins=gazetteer&limit=15&searchText=" +
      encodeURIComponent(text);
    const res = await fetch(url).then((r) => r.json()).catch(() => ({ results: [] }));
    const rank = (r) => (r.attrs.objectclass === "TLM_SIEDLUNGSNAME" ? 0 : /AREAL/.test(r.attrs.objectclass) ? 2 : 1);
    // « Martigny » doit donner la ville avant Martigny-Croix : à rang égal, le nom exact d'abord
    const plain = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const other = (r) => (plain((r.attrs.label.match(/<b>([^<]*)<\/b>/) || [, ""])[1]) === plain(text) ? 0 : 1);
    const seen = new Set();
    return res.results.sort((a, b) => rank(a) - rank(b) || other(a) - other(b))
      .map((r) => ({ nom: placeLabel(r.attrs.label), centre: [r.attrs.lon, r.attrs.lat] }))
      .filter((x) => x.nom && !seen.has(x.nom) && seen.add(x.nom)).slice(0, 8);
  }
  let searchTimer;
  $("#zone-ville").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const v = e.target.value.trim();
    const hit = suggestions.find((x) => x.nom === v);
    if (hit) { choosePlace(hit); return; }
    if (v.length < 2) return;
    searchTimer = setTimeout(async () => {
      suggestions = await searchPlaces(v);
      $("#zone-suggestions").innerHTML = suggestions.map((x) => `<option value="${escapeHtml(x.nom)}">`).join("");
    }, 250);
  });
  $("#zone-ville").addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = e.target.value.trim();
    const hit = suggestions.find((x) => x.nom === v) || (await searchPlaces(v))[0];
    if (hit) choosePlace(hit); else toast("Lieu introuvable");
  });
  $("#zone-ville").addEventListener("focus", (e) => e.target.select());
  function choosePlace(p) {
    $("#zone-ville").blur();
    state.zone = { ...state.zone, nom: p.nom.replace(/\s*\([A-Z]{2}\).*$/, ""), centre: p.centre };
    loadZone();
  }
  $("#zone-largeur").addEventListener("change", (e) => {
    state.zone = { ...state.zone, largeur: Number(e.target.value) };
    loadZone();
  });
  // --- liste des régions déjà calculées (tenue à jour par le pipeline) ---
  let regions = [];
  fetch("data/regions.json").then((r) => (r.ok ? r.json() : [])).catch(() => []).then((list) => {
    regions = list;
    $("#zone-region").innerHTML = `<option value="" disabled>Régions disponibles</option>` +
      regions.map((r, i) => `<option value="${i}">${escapeHtml(r.nom)}</option>`).join("");
    renderZoneControls();
  });
  $("#zone-region").addEventListener("change", (e) => {
    const r = regions[Number(e.target.value)];
    if (r) choosePlace(r);
  });
  function renderZoneControls() {
    $("#zone-ville").value = state.zone.nom;
    // coche la région affichée (à ~100 m près), sinon aucune
    const here = regions.findIndex((r) => r.centre.every((c, i) => Math.abs(c - state.zone.centre[i]) < 0.001));
    $("#zone-region").value = here < 0 ? "" : String(here);
    const sel = $("#zone-largeur");
    if (!sel.options.length) sel.innerHTML = WIDTHS.map((w) => `<option value="${w}">${w} km</option>`).join("");
    if (!WIDTHS.includes(state.zone.largeur)) sel.insertAdjacentHTML("beforeend", `<option value="${state.zone.largeur}">${state.zone.largeur} km</option>`);
    sel.value = String(state.zone.largeur);
  }

  renderTypes(); markPreset(); renderLegend();
  mapReady.then(applyBase);
  // copyright + date de la dernière publication (version.json est écrit par le déploiement GitHub Pages)
  fetch("version.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((v) => {
      const el = $("#copyright");
      if (!v || !v.date) { el.textContent = "© Nicolas Meynet · version locale"; return; }
      const [y, m, d] = v.date.split("-");
      el.textContent = `© ${y} Nicolas Meynet · dernière publication le ${d}.${m}.${y}`;
      el.title = `version ${v.commit || ""}`;
    });
  loadZone({ sharedPts: shared ? shared.pts : null });
})();
