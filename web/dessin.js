/* Mode dessin : écrit un texte avec un parcours sur les vrais chemins.
 *
 * 1. le texte devient une ligne continue (chaque lettre est tracée d'un seul trait) ;
 * 2. on cherche où, à quelle taille et avec quelle inclinaison la poser pour coller au réseau ;
 * 3. on suit la ligne sur le graphe des chemins acceptés (Viterbi : un Dijkstra par étape).
 */
(() => {
  "use strict";
  const { Heap } = window.VTTRoute;

  // --- alphabet : [x, y] dans une case de hauteur 1, y vers le haut ----------
  const pts = (s) => s.split(" ").map((p) => p.split(",").map(Number));
  // aller-retour : revient par le même chemin jusqu'au début de `s`, puis continue avec `then`
  const back = (s, then = "") => {
    const a = pts(s);
    return [...a, ...a.slice(0, -1).reverse(), ...(then ? pts(then) : [])];
  };
  const O = pts(".15,0 0,.15 0,.85 .15,1 .45,1 .6,.85 .6,.15 .45,0 .15,0 .45,0");
  const GLYPHS = {
    A: pts("0,0 .3,1 .45,.5 .15,.5 .45,.5 .6,0"),
    B: pts("0,0 0,1 .4,1 .55,.87 .55,.63 .4,.5 0,.5 .4,.5 .6,.37 .6,.13 .45,0 0,0 .45,0"),
    C: back(".15,0 0,.15 0,.85 .15,1 .6,1", ".6,0"),
    D: pts("0,0 0,1 .35,1 .6,.75 .6,.25 .35,0 0,0 .35,0"),
    E: pts("0,0 0,1 .6,1 0,1 0,.5 .5,.5 0,.5 0,0 .6,0"),
    F: pts("0,0 0,1 .6,1 0,1 0,.5 .5,.5 0,.5 0,0"),
    G: back(".15,0 0,.15 0,.85 .15,1 .6,1", ".6,0 .6,.45 .3,.45 .6,.45 .6,0"),
    H: pts("0,0 0,1 0,.5 .6,.5 .6,1 .6,0"),
    I: pts("0,0 0,1 0,0"),
    J: pts(".15,0 0,.2 .15,0 .4,0 .55,.15 .55,1 .55,.15 .4,0"),
    K: pts("0,0 0,1 0,.45 .6,1 0,.45 .6,0"),
    L: pts("0,0 0,1 0,0 .55,0"),
    M: pts("0,0 0,1 .35,.4 .7,1 .7,0"),
    N: pts("0,0 0,1 .6,0 .6,1 .6,0"),
    O, 0: O,
    P: pts("0,0 0,1 .45,1 .6,.87 .6,.63 .45,.5 0,.5 0,0"),
    Q: [...O, ...pts(".3,.25 .6,0")],
    R: pts("0,0 0,1 .45,1 .6,.87 .6,.63 .45,.5 0,.5 .3,.5 .6,0"),
    S: back(".45,0 .6,.13 .6,.37 .45,.5 .15,.5 0,.63 0,.87 .15,1 .6,1", "0,0 .45,0"),
    T: pts(".3,0 .3,1 0,1 .6,1 .3,1 .3,0"),
    U: pts(".15,0 0,.15 0,1 0,.15 .15,0 .45,0 .6,.15 .6,1 .6,.15 .45,0"),
    V: pts(".3,0 0,1 .3,0 .6,1 .3,0"),
    W: pts(".2,0 0,1 .2,0 .4,.6 .6,0 .8,1 .6,0"),
    X: pts("0,0 .6,1 .3,.5 0,1 .3,.5 .6,0"),
    Y: pts(".3,0 .3,.5 0,1 .3,.5 .6,1 .3,.5 .3,0"),
    Z: pts("0,0 .6,1 0,1 .6,1 0,0 .6,0"),
    1: pts(".25,0 .25,1 0,.75 .25,1 .25,0"),
    2: back("0,0 .6,.6 .6,.85 .45,1 .15,1 0,.85", ".6,0"),
    3: back(".45,0 .6,.13 .6,.37 .45,.5 .15,.5 .45,.5 .6,.63 .6,.87 .45,1 0,1", "0,0 .45,0"),
    4: pts(".45,0 .45,1 0,.35 .6,.35 .45,.35 .45,0"),
    5: back(".45,0 .6,.15 .6,.45 .45,.6 0,.6 0,1 .6,1", "0,0 .45,0"),
    6: pts(".15,0 0,.15 0,.85 .15,1 .55,1 .15,1 0,.85 0,.5 .45,.5 .6,.37 .6,.13 .45,0 .15,0 .45,0"),
    7: pts(".2,0 .6,1 0,1 .6,1 .2,0"),
    8: pts(".15,0 0,.13 0,.37 .15,.5 .45,.5 .6,.63 .6,.87 .45,1 .15,1 0,.87 0,.63 .15,.5 .45,.5 .6,.37 .6,.13 .45,0 .15,0 .45,0"),
    9: pts("0,0 .45,0 .6,.15 .6,.85 .45,1 .15,1 0,.87 0,.63 .15,.5 .6,.5 .6,.15 .45,0"),
    "♥": pts(".5,0 0,.6 0,.8 .2,1 .4,1 .5,.8 .6,1 .8,1 1,.8 1,.6 .5,0"),
  };
  const GAP = 0.32, SPACE = 0.35, LEAD = 1.5; // espace entre lettres, entre mots, interligne

  /** Texte -> lettres dessinables (sans accents) ; `ignored` = caractères non pris en charge. */
  function normalize(text) {
    const up = text.replace(/<3|❤️?/g, "♥").replace(/œ/gi, "oe").replace(/æ/gi, "ae")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[-'’\s]+/g, " ").trim();
    const ignored = [...new Set([...up].filter((c) => c !== " " && !Object.hasOwn(GLYPHS, c)))];
    return { text: [...up].filter((c) => c === " " || Object.hasOwn(GLYPHS, c)).join("").replace(/ +/g, " ").trim(), ignored };
  }

  /** Lignes de texte -> suite de points {x, y, pen} ; pen=false : liaison entre deux lettres. */
  function layout(lines) {
    let gi = -1;
    const rows = lines.map((line) => {
      let x = 0; const out = [];
      for (const ch of line) {
        if (ch === " ") { x += SPACE; continue; }
        const g = GLYPHS[ch];
        gi++;
        g.forEach((p, i) => out.push({ x: x + p[0], y: p[1], pen: i > 0, g: gi }));
        x += Math.max(...g.map((p) => p[0])) + GAP;
      }
      return { out, w: x - GAP };
    });
    const w = Math.max(...rows.map((r) => r.w)), h = 1 + (rows.length - 1) * LEAD;
    const path = [];
    rows.forEach((r, i) => {
      const dx = (w - r.w) / 2, dy = h - 1 - i * LEAD;
      if (i > 0) { // passe sous la ligne précédente, puis à gauche de la nouvelle
        const last = path[path.length - 1], yy = last.y - (LEAD - 1) / 2, xl = dx - GAP;
        path.push({ x: last.x, y: yy, pen: false }, { x: xl, y: yy, pen: false }, { x: xl, y: dy, pen: false });
      }
      r.out.forEach((p) => path.push({ x: p.x + dx, y: p.y + dy, pen: p.pen, g: p.g }));
    });
    return { path, w, h };
  }

  /** Toutes les façons raisonnables de couper le texte en lignes (jusqu'à 3). */
  function splits(text) {
    const words = text.split(" "), out = [[text]];
    for (let i = 1; i < words.length; i++) {
      out.push([words.slice(0, i).join(" "), words.slice(i).join(" ")]);
      for (let j = i + 1; j < words.length; j++) {
        out.push([words.slice(0, i).join(" "), words.slice(i, j).join(" "), words.slice(j).join(" ")]);
      }
    }
    return out;
  }

  const pathLen = (p) => p.reduce((s, q, i) => (i ? s + Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);
  function resample(path, step) {
    const out = [{ ang: 0, ...path[0] }];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let k = 1; k <= n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n, pen: b.pen, g: b.g, ang: Math.atan2(b.y - a.y, b.x - a.x) });
    }
    return out;
  }
  function segDist(px, py, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2)) : 0;
    return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
  }

  const DIRS = 6; // directions distinguées, de 0 à 180°
  const dirOf = (ang) => (((ang / Math.PI) % 1 + 1) % 1) * DIRS;

  // transformée de distance approchée, en deux passages
  function distances(dt, nx, ny, C) {
    const D = C * Math.SQRT2;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = y * nx + x; let v = dt[i];
      if (x) v = Math.min(v, dt[i - 1] + C);
      if (y) { v = Math.min(v, dt[i - nx] + C); if (x) v = Math.min(v, dt[i - nx - 1] + D); if (x < nx - 1) v = Math.min(v, dt[i - nx + 1] + D); }
      dt[i] = v;
    }
    for (let y = ny - 1; y >= 0; y--) for (let x = nx - 1; x >= 0; x--) {
      const i = y * nx + x; let v = dt[i];
      if (x < nx - 1) v = Math.min(v, dt[i + 1] + C);
      if (y < ny - 1) { v = Math.min(v, dt[i + nx] + C); if (x) v = Math.min(v, dt[i + nx - 1] + D); if (x < nx - 1) v = Math.min(v, dt[i + nx + 1] + D); }
      dt[i] = v;
    }
  }

  /** Graphe -> mètres locaux, index spatial et carte des distances au réseau. */
  function prepare(graph, bbox) {
    const kx = Math.cos((bbox[1] + bbox[3]) / 2 * Math.PI / 180) * 111320, ky = 111132;
    const W = (bbox[2] - bbox[0]) * kx, H = (bbox[3] - bbox[1]) * ky, C = 50;
    const nx = Math.ceil(W / C) + 1, ny = Math.ceil(H / C) + 1;
    const n = graph.coords.length, X = new Float64Array(n), Y = new Float64Array(n);
    const cells = new Map();
    // seul le réseau principal compte : une lettre ne doit pas tomber sur un morceau non relié
    const comp = mainComponent(graph);
    for (let i = 0; i < n; i++) {
      X[i] = (graph.coords[i][0] - bbox[0]) * kx; Y[i] = (graph.coords[i][1] - bbox[1]) * ky;
      if (!comp[i]) continue;
      const cx = Math.floor(X[i] / 200), cy = Math.floor(Y[i] / 200), k = cx * 10007 + cy;
      if (cells.has(k)) cells.get(k).push(i); else cells.set(k, [i]);
    }
    // une carte des distances par direction de chemin : un trait vertical doit tomber sur un chemin vertical
    const dts = Array.from({ length: DIRS }, () => new Float32Array(nx * ny).fill(1e6));
    const mark = (x, y, k) => {
      const a = Math.round(x / C), b = Math.round(y / C);
      if (a >= 0 && b >= 0 && a < nx && b < ny) dts[k][b * nx + a] = 0;
    };
    for (let i = 0; i < n; i++) if (comp[i]) for (const e of graph.adj[i]) {
      const j = e.to, t = dirOf(Math.atan2(Y[j] - Y[i], X[j] - X[i]));
      for (const k of [Math.floor(t) % DIRS, Math.ceil(t) % DIRS]) {
        mark(X[i], Y[i], k); mark((X[i] + X[j]) / 2, (Y[i] + Y[j]) / 2, k);
      }
    }
    dts.forEach((dt) => distances(dt, nx, ny, C));
    const around = (x, y, r) => {
      const out = [];
      for (let a = Math.floor((x - r) / 200); a <= Math.floor((x + r) / 200); a++)
        for (let b = Math.floor((y - r) / 200); b <= Math.floor((y + r) / 200); b++)
          for (const i of cells.get(a * 10007 + b) || []) {
            const d = Math.hypot(X[i] - x, Y[i] - y);
            if (d <= r) out.push([d, i]);
          }
      return out.sort((p, q) => p[0] - q[0]);
    };
    const toLngLat = (x, y) => [bbox[0] + x / kx, bbox[1] + y / ky];
    return { graph, X, Y, W, H, C, nx, ny, dts, around, toLngLat };
  }

  function mainComponent(graph) {
    const n = graph.coords.length, par = Int32Array.from({ length: n }, (_, i) => i), size = new Map();
    const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    graph.adj.forEach((a, i) => a.forEach((e) => { par[find(i)] = find(e.to); }));
    let best = -1, bn = 0;
    for (let i = 0; i < n; i++) { const r = find(i), s = (size.get(r) || 0) + 1; size.set(r, s); if (s > bn) { bn = s; best = r; } }
    return Uint8Array.from({ length: n }, (_, i) => (find(i) === best ? 1 : 0));
  }

  const VARIANTS = 10, TRACED = 18; // variantes par lettre, emplacements suivis pour de vrai
  const ANGLES = [0, -12, 12, -25, 25];

  /** Meilleurs emplacements d'après la seule distance au réseau (rapide, avant tout calcul de route). */
  function placements(net, text, maxLen) {
    const all = [];
    for (const lines of splits(text)) {
      const L = layout(lines), unit = pathLen(L.path);
      for (let h = 700; h <= 6000; h *= 1.22) {
        if (unit * h * 1.5 > maxLen) break;
        const sm = resample(L.path, Math.max(0.08, 60 / h));
        for (const deg of ANGLES) {
          const c = Math.cos(deg * Math.PI / 180) * h, s = Math.sin(deg * Math.PI / 180) * h;
          const P = sm.map((p) => [p.x * c - p.y * s, p.x * s + p.y * c, p.pen ? 1 : 0.1,
            net.dts[Math.round(dirOf(p.ang + deg * Math.PI / 180)) % DIRS]]);
          const x0 = Math.min(...P.map((p) => p[0])), x1 = Math.max(...P.map((p) => p[0]));
          const y0 = Math.min(...P.map((p) => p[1])), y1 = Math.max(...P.map((p) => p[1]));
          if (x1 - x0 > net.W || y1 - y0 > net.H) continue;
          const wsum = P.reduce((a, p) => a + p[2], 0), step = Math.max(150, h / 8);
          for (let ox = -x0; ox + x1 <= net.W; ox += step) for (let oy = -y0; oy + y1 <= net.H; oy += step) {
            let sum = 0; const stop = 0.22 * h * wsum;
            for (let i = 0; i < P.length && sum < stop; i++) {
              const p = P[i], a = Math.round((p[0] + ox) / net.C), b = Math.round((p[1] + oy) / net.C);
              const d = p[3][b * net.nx + a];
              sum += p[2] * d;
            }
            if (sum >= stop) continue;
            all.push({ score: sum / wsum / h + Math.abs(deg) * 0.0006, L, lines, h, deg, c, s, ox, oy, w: x1 - x0 });
          }
        }
      }
    }
    all.sort((a, b) => a.score - b.score);
    const keep = [];
    for (const p of all) {
      if (keep.length >= 160) break;
      if (keep.some((q) => q.L === p.L && Math.abs(q.h - p.h) < 0.3 * p.h && Math.hypot(q.ox - p.ox, q.oy - p.oy) < 0.35 * p.h)) continue;
      keep.push(p);
    }
    keep.forEach((p) => fitLetters(net, p));
    return keep.sort((a, b) => a.score - b.score).slice(0, TRACED);
  }

  /** Chaque lettre peut glisser et s'étirer un peu pour tomber sur les chemins : le mot reste lisible. */
  function fitLetters(net, pl) {
    const { path } = pl.L, h = pl.h, rot = pl.deg * Math.PI / 180;
    const nG = Math.max(...path.map((p) => p.g ?? -1)) + 1;
    pl.adj = []; pl.vars = []; let tot = 0, worst = 0;
    for (let g = 0; g < nG; g++) {
      const own = path.filter((p) => p.g === g);
      const x0 = Math.min(...own.map((p) => p.x)), x1 = Math.max(...own.map((p) => p.x)), y0 = Math.min(...own.map((p) => p.y));
      const cx = (x0 + x1) / 2, cy = y0 + 0.5;
      const vars = [];
      for (const sx of [0.8, 1, 1.25]) for (const sy of [0.85, 1, 1.15]) {
        const sm = resample(own.map((p) => ({ ...p, x: cx + (p.x - cx) * sx, y: cy + (p.y - cy) * sy })), Math.max(0.05, 50 / h)).slice(1);
        const P = sm.map((p) => [p.x * pl.c - p.y * pl.s + pl.ox, p.x * pl.s + p.y * pl.c + pl.oy,
                                 net.dts[Math.round(dirOf(p.ang + rot)) % DIRS]]);
        const st = Math.max(50, h * 0.05), room = 0.22;
        for (let dx = -0.14 * h; dx <= 0.14 * h + 1; dx += st) for (let dy = -room * h; dy <= room * h + 1; dy += st) {
          let sum = 0;
          for (const p of P) {
            const a = Math.round((p[0] + dx) / net.C), b = Math.round((p[1] + dy) / net.C);
            const d = a >= 0 && b >= 0 && a < net.nx && b < net.ny ? p[2][b * net.nx + a] : 1e4;
            sum += d + d * d / (0.15 * h); // un gros trou gâche une lettre
          }
          const v = sum / P.length / h + 0.05 * (Math.hypot(dx, dy) / h) + 0.02 * (Math.abs(sx - 1) + Math.abs(sy - 1));
          vars.push({ v, dx, dy, sx, sy, cx, cy });
        }
      }
      // quelques variantes différentes, à départager plus tard en suivant les chemins
      vars.sort((a, b) => a.v - b.v);
      const best = vars[0], few = [];
      for (const q of vars) {
        if (few.length >= VARIANTS || q.v > best.v + 0.08) break;
        if (!few.some((r) => Math.hypot(r.dx - q.dx, r.dy - q.dy) < 0.09 * h && r.sx === q.sx)) few.push(q);
      }
      pl.vars.push(few);
      pl.adj.push(best); tot += best.v; worst = Math.max(worst, best.v);
    }
    pl.score = tot / nG * 0.6 + worst * 0.4 + Math.abs(pl.deg) * 0.0006;
  }

  /** Points posés sur le terrain (tout le texte, ou une seule lettre avec la variante `one`). */
  function place(pl, g, one) {
    const path = g === undefined ? pl.L.path : pl.L.path.filter((p) => p.g === g);
    return path.map((p) => {
      const j = p.g === undefined ? null : one || pl.adj[p.g];
      const x = j ? j.cx + (p.x - j.cx) * j.sx : p.x, y = j ? j.cy + (p.y - j.cy) * j.sy : p.y;
      return { x: x * pl.c - y * pl.s + pl.ox + (j ? j.dx : 0), y: x * pl.s + y * pl.c + pl.oy + (j ? j.dy : 0), pen: p.pen };
    });
  }

  /** Pour chaque lettre, garde la variante la plus ressemblante une fois tracée sur les chemins. */
  function chooseLetters(net, pl) {
    pl.vars.forEach((few, g) => {
      let best = null;
      for (const one of few) {
        const t = trace(net, place(pl, g, one), pl.h);
        if (!t) continue;
        const v = t.gap + 0.03 * Math.hypot(one.dx, one.dy) / pl.h;
        if (!best || v < best.v) best = { v, one };
      }
      if (best) pl.adj[g] = best.one;
    });
  }

  /** Suit la ligne posée sur le réseau. Renvoie {edges:[{e, pen}], gap} ou null. */
  function trace(net, poly, h) {
    const { X, Y, graph } = net;
    // étapes le long de la ligne ; celles qui tombent dans un vide du réseau sont sautées
    const legs = [], cands = [];
    for (const p of resample(poly, Math.max(300, h / 4))) {
      const c = net.around(p.x, p.y, Math.max(200, h * 0.14)).slice(0, 24);
      if (c.length) { legs.push(p); cands.push(c); }
    }
    if (legs.length < 2) return null;
    const sigma = Math.max(45, h * 0.035);
    const run = (used) => {
      let cur = new Map(cands[0].map(([d, i]) => [i, d * d / sigma]));
      const back = [];
      for (let k = 1, wide = 1; k < legs.length; k++) {
        const a = legs[k - 1], b = legs[k], dist = new Map(cur), prev = new Map(), done = new Set(), heap = new Heap();
        cur.forEach((d, i) => heap.push(i, d));
        const goal = new Map(cands[k].map(([d, i]) => [i, d * d / sigma]));
        const next = new Map(); let left = goal.size;
        const wd = b.pen ? 1 : 0.1; // les liaisons entre lettres sont libres
        const reach = (b.pen ? h * 0.35 + 250 : h + 800) * wide;
        while (heap.size && left) {
          const u = heap.pop();
          if (done.has(u)) continue;
          done.add(u);
          if (goal.has(u)) { next.set(u, dist.get(u) + goal.get(u)); left--; }
          for (const e of graph.adj[u]) {
            const v = e.to, off = segDist((X[u] + X[v]) / 2, (Y[u] + Y[v]) / 2, a, b);
            if (off > reach) continue;
            const l = e.f.properties.l;
            const nd = dist.get(u) + l * (0.7 + wd * (off / sigma) ** 2) * (used && used.has(e.f) ? 0.4 : 1);
            if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, e); heap.push(v, nd); }
          }
        }
        if (!next.size) { // obstacle (rivière, autoroute…) : on cherche plus loin
          if (wide > 4) return null;
          wide *= 3; k--; continue;
        }
        wide = 1; back.push(prev); cur = next;
      }
      let u = [...cur].reduce((m, x) => (x[1] < m[1] ? x : m))[0];
      const edges = [];
      for (let k = legs.length - 1; k > 0; k--) {
        for (let e = back[k - 1].get(u); e; e = back[k - 1].get(u)) { edges.push({ e, pen: legs[k].pen, k }); u = e.from; }
      }
      return edges.reverse();
    };
    let edges = run(null);
    if (!edges) return null;
    edges = run(new Set(edges.filter((x) => x.pen).map((x) => x.e.f))) || edges; // 2e passage : repasse par les mêmes chemins
    if (!edges.length) return null;
    // demi-tours inutiles : u→v→u entre deux étapes d'un même trait
    const clean = [];
    for (const x of edges) {
      const p = clean[clean.length - 1];
      if (p && p.e.f === x.e.f && p.e.from === x.e.to && x.k - p.k <= 1 && x.e.f.properties.l < h * 0.12) clean.pop();
      else clean.push(x);
    }
    // écart moyen, dans les deux sens : parcours -> lettres et lettres -> parcours
    let s1 = 0, l1 = 0;
    const penSegs = []; for (let i = 1; i < poly.length; i++) if (poly[i].pen) penSegs.push([poly[i - 1], poly[i]]);
    const mids = [];
    for (const { e, pen } of clean) if (pen) {
      const x = (X[e.from] + X[e.to]) / 2, y = (Y[e.from] + Y[e.to]) / 2, l = e.f.properties.l;
      s1 += l * Math.min(...penSegs.map(([a, b]) => segDist(x, y, a, b))); l1 += l; mids.push([x, y], [X[e.to], Y[e.to]]);
    }
    if (!l1) return null;
    const sm = resample(poly, 60).filter((p) => p.pen);
    const s2 = sm.reduce((s, p) => { let m = Infinity; for (const q of mids) { const d = (q[0] - p.x) ** 2 + (q[1] - p.y) ** 2; if (d < m) m = d; } return s + Math.sqrt(m); }, 0) / sm.length;
    // les zigzags (lacets) brouillent la lettre même s'ils restent près du trait
    const want = penSegs.reduce((s, [a, b]) => s + Math.hypot(b.x - a.x, b.y - a.y), 0);
    return { edges: clean, gap: (s1 / l1 + s2) / 2 / h + 0.05 * Math.max(0, l1 / want - 1.1) };
  }

  /**
   * @returns {results: [{edges:[arêtes], pen:[bool], gap, length, height, lines, model:[[lon,lat],…]}], ignored, text}
   *          triés du plus au moins ressemblant ; gap = écart moyen / hauteur des lettres
   */
  function draw(graph, bbox, rawText, { maxLen = 60000, count = 5 } = {}) {
    const { text, ignored } = normalize(rawText);
    if (!text) return { results: [], ignored, text };
    const net = prepare(graph, bbox);
    const found = [];
    for (const pl of placements(net, text, maxLen)) {
      chooseLetters(net, pl);
      const poly = place(pl), t = trace(net, poly, pl.h);
      if (!t) continue;
      const length = t.edges.reduce((s, x) => s + x.e.f.properties.l, 0);
      if (length > maxLen) continue;
      found.push({ edges: t.edges.map((x) => x.e), pen: t.edges.map((x) => x.pen), gap: t.gap, length, height: pl.h, lines: pl.lines,
                   cx: pl.ox, cy: pl.oy, model: poly.map((p) => [...net.toLngLat(p.x, p.y), p.pen]) });
    }
    found.sort((a, b) => a.gap - b.gap);
    const results = [];
    for (const f of found) {
      if (results.length >= count) break;
      if (!results.some((r) => Math.hypot(r.cx - f.cx, r.cy - f.cy) < 0.5 * f.height)) results.push(f);
    }
    return { results, ignored, text };
  }

  window.VTTDessin = { draw, normalize, layout, GLYPHS };
})();
