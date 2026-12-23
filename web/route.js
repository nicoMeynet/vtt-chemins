/* Moteur d'itinéraire : graphe des segments acceptés + A*.
 *
 * Chaque segment est dessiné dans le sens de la descente (voir pipeline/build_region.py) :
 * le parcourir dans le sens de sa géométrie = descendre, à l'envers = monter.
 */
(() => {
  "use strict";

  const CLIMB_WEIGHT = 3;  // 1 m de montée « coûte » comme 3 m de plat
  const BAD_PENALTY = 25;  // un tronçon hors limites coûte 25× sa longueur

  const key = (c) => c[0].toFixed(6) + "," + c[1].toFixed(6);

  function haversine(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  class Heap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(item, pri) {
      const a = this.a; a.push([pri, item]);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p][0] <= a[i][0]) break;
        [a[p], a[i]] = [a[i], a[p]]; i = p;
      }
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top[1];
    }
  }

  /**
   * @param features  segments GeoJSON de la région
   * @param accept    (props) => {up, down, upBad?, downBad?} – sens autorisés pour ce segment ;
   *                  « Bad » = autorisé mais hors limites (fortement pénalisé, signalé en rouge)
   */
  function buildGraph(features, accept) {
    const ids = new Map();
    const coords = [];
    const z = [];
    const adj = [];
    const node = (c, alt) => {
      const k = key(c);
      let i = ids.get(k);
      if (i === undefined) {
        i = coords.length; ids.set(k, i); coords.push(c); z.push(alt); adj.push([]);
      } else if (z[i] === undefined && alt !== undefined) z[i] = alt;
      return i;
    };
    for (const f of features) {
      const p = f.properties;
      const ok = accept(p);
      if (!ok.up && !ok.down) continue;
      const g = f.geometry.coordinates;
      const top = node(g[0], p.zh);           // début = point haut
      const bottom = node(g[g.length - 1], p.zb);
      if (top === bottom) continue;
      const dz = p.zh !== undefined ? p.zh - p.zb : 0;
      const pen = (bad) => (bad ? BAD_PENALTY : 1);
      if (ok.down) adj[top].push({ from: top, to: bottom, cost: p.l * pen(ok.downBad), f, rev: false,
                                   up: 0, down: dz, bad: !!ok.downBad });
      if (ok.up) adj[bottom].push({ from: bottom, to: top, cost: (p.l + CLIMB_WEIGHT * dz) * pen(ok.upBad), f, rev: true,
                                    up: dz, down: 0, bad: !!ok.upBad });
    }
    return { coords, z, adj, ids };
  }

  /** Nœud le plus proche ayant au moins une arête praticable. */
  function nearest(graph, lngLat, maxDist = 400) {
    let best = -1, bd = Infinity;
    const { coords, adj } = graph;
    const lat = lngLat[1] * Math.PI / 180, kx = Math.cos(lat);
    for (let i = 0; i < coords.length; i++) {
      if (!adj[i].length) continue;
      const dx = (coords[i][0] - lngLat[0]) * kx, dy = coords[i][1] - lngLat[1];
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0 || haversine(coords[best], lngLat) > maxDist) return -1;
    return best;
  }

  /** A* entre deux nœuds ; renvoie la liste des arêtes ou null. */
  function astar(graph, from, to) {
    if (from === to) return [];
    const { coords, adj } = graph;
    const g = new Map([[from, 0]]);
    const prev = new Map();
    const heap = new Heap();
    const goal = coords[to];
    heap.push(from, haversine(coords[from], goal));
    const done = new Set();
    while (heap.size) {
      const u = heap.pop();
      if (u === to) break;
      if (done.has(u)) continue;
      done.add(u);
      const gu = g.get(u);
      for (const e of adj[u]) {
        const ng = gu + e.cost;
        if (ng < (g.get(e.to) ?? Infinity)) {
          g.set(e.to, ng); prev.set(e.to, e);
          heap.push(e.to, ng + haversine(coords[e.to], goal));
        }
      }
    }
    if (!prev.has(to)) return null;
    const path = [];
    for (let v = to; v !== from;) {
      const e = prev.get(v); path.push(e); v = e.from;
    }
    return path.reverse();
  }

  /**
   * Points de passage minimaux pour que le tracé (A* entre points successifs) redonne exactement
   * ce chemin. `path` = [[feature, sens inverse], …]. Un morceau de plus court chemin étant
   * lui-même un plus court chemin, on avance par recherche dichotomique.
   */
  function waypoints(graph, path) {
    const end = (x, last) => { const c = x[0].geometry.coordinates; return c[(x[1] ? !last : last) ? c.length - 1 : 0]; };
    const nodes = [end(path[0], false), ...path.map((x) => end(x, true))].map((c) => graph.ids.get(key(c)));
    const same = (i, j) => {
      const r = astar(graph, nodes[i], nodes[j]);
      return !!r && r.length === j - i && r.every((e, k) => e.f === path[i + k][0]);
    };
    const out = [0];
    for (let i = 0; i < path.length;) {
      let lo = i + 1, step = 8, hi = null;
      while (hi === null) {
        const j = Math.min(path.length, lo + step);
        if (j === lo) break;
        if (same(i, j)) { lo = j; step *= 2; } else hi = j;
      }
      while (hi !== null && hi - lo > 1) { const m = (lo + hi) >> 1; if (same(i, m)) lo = m; else hi = m; }
      out.push(lo); i = lo;
    }
    return out.map((i) => graph.coords[nodes[i]]);
  }

  /** Assemble la géométrie, le profil et les statistiques d'une liste d'arêtes. */
  function summarize(edges, startZ) {
    const line = [];
    const profile = []; // [distance m, altitude m, lon, lat, pente signée %]
    let dist = 0, up = 0, down = 0, maxSlope = 0, zCur = startZ;
    for (const e of edges) {
      const p = e.f.properties;
      let c = e.f.geometry.coordinates;
      if (e.rev) c = [...c].reverse();
      const zA = e.rev ? p.zb : p.zh, zB = e.rev ? p.zh : p.zb;
      const segLen = p.l;
      let acc = 0;
      const total = c.slice(1).reduce((s, pt, i) => s + haversine(c[i], pt), 0) || 1;
      c.forEach((pt, i) => {
        if (i > 0) acc += haversine(c[i - 1], pt);
        if (line.length && i === 0) return;
        line.push(pt);
        const zz = zA !== undefined ? zA + (zB - zA) * (acc / total) : zCur;
        const grade = p.s === undefined ? null : (e.rev ? p.s : -p.s);
        profile.push([dist + acc * (segLen / total), zz, pt[0], pt[1], grade]);
      });
      dist += segLen; up += e.up; down += e.down;
      if (p.s !== undefined) maxSlope = Math.max(maxSlope, p.s);
      if (zB !== undefined) zCur = zB;
    }
    const bad = edges.filter((e) => e.bad);
    return { line, profile, dist, up, down, maxSlope, badLen: bad.reduce((a, e) => a + e.f.properties.l, 0),
             badLines: bad.map((e) => e.f.geometry.coordinates) };
  }

  /**
   * Impasses : élague itérativement les segments dont une extrémité ne mène nulle part
   * (nœud de degré 1). Il reste les chemins qui relient au moins deux autres chemins,
   * boucles comprises. Les extrémités « ouvertes » (bord de la région) ne sont pas élaguées.
   * @returns Uint8Array, 1 = segment dans une impasse
   */
  function deadEnds(features, visible, isOpen) {
    const ids = new Map();
    const deg = [];
    const open = [];
    const inc = []; // segments incidents à chaque nœud
    const ends = new Int32Array(features.length * 2).fill(-1);
    const node = (c) => {
      const k = key(c);
      let i = ids.get(k);
      if (i === undefined) { i = deg.length; ids.set(k, i); deg.push(0); inc.push([]); open.push(isOpen(c)); }
      return i;
    };
    const out = new Uint8Array(features.length);
    features.forEach((f, fi) => {
      if (!visible(f.properties)) return;
      const g = f.geometry.coordinates;
      const a = node(g[0]), b = node(g[g.length - 1]);
      if (a === b) return; // petite boucle fermée : on la garde
      ends[2 * fi] = a; ends[2 * fi + 1] = b;
      deg[a]++; deg[b]++; inc[a].push(fi); inc[b].push(fi);
    });
    const removed = new Uint8Array(features.length);
    const stack = [];
    deg.forEach((d, i) => { if (d === 1 && !open[i]) stack.push(i); });
    while (stack.length) {
      const n = stack.pop();
      if (deg[n] !== 1) continue;
      const fi = inc[n].find((x) => !removed[x]);
      if (fi === undefined) continue;
      removed[fi] = 1; out[fi] = 1;
      const a = ends[2 * fi], b = ends[2 * fi + 1];
      deg[a]--; deg[b]--;
      const other = a === n ? b : a;
      if (deg[other] === 1 && !open[other]) stack.push(other);
    }
    return out;
  }

  /**
   * Chemins isolés : morceaux de réseau qui ne se raccordent pas au réseau principal
   * (la plus grande composante connexe). Un morceau qui touche le bord de la région
   * continue peut-être au-delà : il est gardé s'il fait au moins `minOpen` mètres.
   * @returns Uint8Array, 1 = segment isolé
   */
  function isolated(features, visible, isOpen, minOpen = 3000) {
    const ids = new Map();
    const parent = [];
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const node = (c) => {
      const k = key(c);
      let i = ids.get(k);
      if (i === undefined) { i = parent.length; ids.set(k, i); parent.push(i); }
      return i;
    };
    const seg = new Int32Array(features.length).fill(-1);
    const openNodes = [];
    features.forEach((f, fi) => {
      if (!visible(f.properties)) return;
      const g = f.geometry.coordinates;
      const a = node(g[0]), b = node(g[g.length - 1]);
      parent[find(a)] = find(b);
      seg[fi] = a;
      if (isOpen(g[0])) openNodes.push(a);
      if (isOpen(g[g.length - 1])) openNodes.push(b);
    });
    const size = new Map();
    features.forEach((f, fi) => {
      if (seg[fi] < 0) return;
      const r = find(seg[fi]);
      size.set(r, (size.get(r) || 0) + f.properties.l);
    });
    let main = -1, best = -1;
    size.forEach((v, r) => { if (v > best) { best = v; main = r; } });
    const keep = new Set([main, ...openNodes.map(find).filter((r) => size.get(r) >= minOpen)]);
    const out = new Uint8Array(features.length);
    features.forEach((f, fi) => { if (seg[fi] >= 0 && !keep.has(find(seg[fi]))) out[fi] = 1; });
    return out;
  }

  window.VTTRoute = { Heap, buildGraph, nearest, astar, waypoints, summarize, haversine, deadEnds, isolated };
})();
