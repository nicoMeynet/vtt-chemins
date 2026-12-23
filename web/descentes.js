/* Descentes sympas : toutes les descentes agréables d'une zone.
 *
 * Depuis chaque point haut, un Dijkstra cherche les chemins les plus agréables (naturels, dans la
 * plage de pente du niveau, sans remontée). On note les arrivées, puis on garde les descentes
 * dont au moins la moitié du tracé est nouvelle par rapport aux mieux classées.
 */
(() => {
  "use strict";
  const { Heap, haversine } = window.VTTRoute;

  // plage de pente agréable (%) ; `max` : au-delà, le tronçon est « raide » pour ce niveau
  const NIVEAUX = {
    cool: { nom: "Cool", min: 3, top: 15, max: 20 },
    moyen: { nom: "Moyen", min: 5, top: 22, max: 28 },
    sportif: { nom: "Sportif", min: 8, top: 32, max: 40 },
  };
  const MIN_LEN = 1500, MIN_DROP = 200, MIN_SHARE = 0.6, MAX_STEEP = 0.05, MAX_COST = 30000;
  const SPACING = 500, ENDS = 6, MAX_OVERLAP = 0.5;

  /** @returns [{edges, len, drop, up, grade, paved, trail, share}] triées de la plus à la moins sympa (parts de 0 à 1) */
  function find(graph, { niveau = "cool", goudron = 0.25 } = {}) {
    const lv = NIVEAUX[niveau], { coords, z, adj } = graph, n = coords.length;
    const wPaved = 1 + 4 * (1 - goudron);
    const cost = (e) => {
      const p = e.f.properties, s = p.s || 0;
      const slope = e.rev ? 1.5 : s <= lv.top ? 1 : s <= lv.max ? 2 : 6;
      return p.l * slope * (p.b === 1 ? wPaved : 1) + 15 * e.up;
    };
    const known = []; let zmin = Infinity;
    for (let i = 0; i < n; i++) if (adj[i].length && z[i] !== undefined) { known.push(i); if (z[i] < zmin) zmin = z[i]; }
    known.sort((a, b) => z[b] - z[a]);
    // départs : du plus haut au plus bas, espacés
    const seeds = [], cell = new Map(), key = (c, dx = 0, dy = 0) => `${Math.floor(c[0] / 0.0065) + dx},${Math.floor(c[1] / 0.0045) + dy}`;
    for (const i of known) {
      if (z[i] < zmin + MIN_DROP) break;
      let near = false;
      for (let dx = -1; dx <= 1 && !near; dx++) for (let dy = -1; dy <= 1 && !near; dy++) {
        near = (cell.get(key(coords[i], dx, dy)) || []).some((j) => haversine(coords[i], coords[j]) < SPACING);
      }
      if (near) continue;
      seeds.push(i);
      const k = key(coords[i]); if (cell.has(k)) cell.get(k).push(i); else cell.set(k, [i]);
    }
    const dist = new Float64Array(n).fill(Infinity), prev = new Array(n), st = new Float64Array(n * 6), touched = [];
    const cands = [];
    for (const s of seeds) {
      for (const i of touched) { dist[i] = Infinity; prev[i] = undefined; }
      touched.length = 0;
      const heap = new Heap(), done = new Set(), ends = [];
      dist[s] = 0; touched.push(s); st.fill(0, s * 6, s * 6 + 6); heap.push(s, 0);
      while (heap.size) {
        const u = heap.pop();
        if (done.has(u)) continue;
        done.add(u);
        if (dist[u] > MAX_COST) break;
        const o = u * 6, len = st[o], paved = st[o + 1], good = st[o + 2], up = st[o + 3], steep = st[o + 4], trail = st[o + 5];
        const drop = z[s] - z[u];
        if (drop >= MIN_DROP && len >= MIN_LEN && paved <= goudron * len && good >= MIN_SHARE * len &&
            steep <= MAX_STEEP * len && up <= 0.1 * drop + 10) {
          ends.push({ v: len * (good / len) * (1 - paved / len), u, len, drop, up, paved: paved / len, share: good / len, trail: trail / len });
        }
        for (const e of adj[u]) {
          const v = e.to, d = dist[u] + cost(e);
          if (d >= dist[v]) continue;
          if (dist[v] === Infinity) touched.push(v);
          dist[v] = d; prev[v] = e;
          const p = e.f.properties, q = v * 6, sl = p.s || 0, l = p.l;
          st[q] = len + l; st[q + 1] = paved + (p.b === 1 ? l : 0);
          st[q + 2] = good + (!e.rev && sl >= lv.min && sl <= lv.top ? l : 0);
          st[q + 3] = up + e.up; st[q + 4] = steep + (sl > lv.max ? l : 0); st[q + 5] = trail + (p.t === "s1" || p.t === "spur" ? l : 0);
          heap.push(v, d);
        }
      }
      ends.sort((a, b) => b.v - a.v);
      const kept = [];
      for (const c of ends) {
        if (kept.length >= ENDS) break;
        if (kept.some((k) => haversine(coords[k.u], coords[c.u]) < SPACING)) continue;
        kept.push(c);
        const edges = [];
        for (let v = c.u; v !== s; v = prev[v].from) edges.push(prev[v]);
        cands.push({ edges: edges.reverse(), len: c.len, drop: c.drop, up: c.up, grade: c.drop / c.len * 100,
                     paved: c.paved, trail: c.trail, share: c.share, v: c.v });
      }
    }
    cands.sort((a, b) => b.v - a.v);
    const used = new Set(), out = [];
    for (const c of cands) {
      let common = 0;
      for (const e of c.edges) if (used.has(e.f)) common += e.f.properties.l;
      if (common > MAX_OVERLAP * c.len) continue;
      c.edges.forEach((e) => used.add(e.f));
      out.push(c);
    }
    return out;
  }

  window.VTTDescentes = { find, NIVEAUX };
})();
