// node --test tests/*.test.js
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
global.window = {};
for (const f of ["route", "descentes", "dessin"]) require(`../web/${f}.js`);
const R = window.VTTRoute, D = window.VTTDescentes, W = window.VTTDessin;

const seg = (a, b, p = {}) => ({ properties: { t: "c2", b: 2, l: Math.round(R.haversine(a, b)), s: 0, zh: 500, zb: 500, ...p },
                                 geometry: { coordinates: [a, b] } });
const all = () => ({ up: true, down: true });

// vraies données autour de Vionnaz (10 km), limites VTT électrique
const C = [6.90236, 46.31094], dy = 5 / 111.2, dx = dy / Math.cos(C[1] * Math.PI / 180);
const bbox = [C[0] - dx, C[1] - dy, C[0] + dx, C[1] + dy];
const inside = (c) => c[0] >= bbox[0] && c[0] <= bbox[2] && c[1] >= bbox[1] && c[1] <= bbox[3];
const dir = path.join(__dirname, "../web/data/dalles");
const feats = fs.readdirSync(dir).flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f))).features)
  .filter((f) => inside(f.geometry.coordinates[0]));
const UP = { route: 35, c2: 35, s1: 20 }, DOWN = { route: 35, c2: 35, s1: 30 };
const real = R.buildGraph(feats, (p) => (!UP[p.t] ? {} : p.s === undefined ? all() : { up: p.s <= UP[p.t], down: p.s <= DOWN[p.t] }));
const pathOf = (edges) => edges.map((e) => [e.f, e.rev ? 1 : 0]);
const continuous = (edges) => edges.every((e, i) => !i || edges[i - 1].to === e.from);

test("chemins isolés : un petit bout au bord de la zone est masqué, un grand réseau est gardé", () => {
  const f = [seg([7, 46], [7.1, 46]), seg([7.2, 46], [7.201, 46]), seg([7.3, 46], [7.35, 46])];
  const open = (c) => c[0] >= 7.2;
  assert.deepEqual([...R.isolated(f, () => true, open)], [0, 1, 0]);
});

test("descentes : critères respectés, tracé continu, moitié au moins différente", () => {
  for (const [niveau, goudron] of [["cool", 0.25], ["moyen", 0.1], ["sportif", 0.5]]) {
    const list = D.find(real, { niveau, goudron }), used = new Set();
    if (niveau === "cool") assert.ok(list.length > 5);
    list.forEach((d, i) => {
      assert.ok(d.len >= 1500 && d.drop >= 200 && d.paved <= goudron && d.share >= 0.6 && d.up <= 0.1 * d.drop + 10);
      assert.ok(continuous(d.edges));
      const len = d.edges.reduce((s, e) => s + e.f.properties.l, 0);
      assert.ok(Math.abs(len - d.len) < 1);
      if (i) assert.ok(d.v <= list[i - 1].v);
      const common = d.edges.reduce((s, e) => s + (used.has(e.f) ? e.f.properties.l : 0), 0);
      assert.ok(common <= d.len / 2);
      d.edges.forEach((e) => used.add(e.f));
    });
  }
});

test("descentes : zone vide ou plate → aucune, sans erreur", () => {
  assert.deepEqual(D.find(R.buildGraph([], all)), []);
  assert.deepEqual(D.find(R.buildGraph([seg([7, 46], [7.1, 46])], all)), []);
});

test("dessin : texte nettoyé, caractères inconnus signalés", () => {
  assert.deepEqual(W.normalize("Bonne  année <3"), { text: "BONNE ANNEE ♥", ignored: [] });
  assert.deepEqual(W.normalize("a@b"), { text: "AB", ignored: ["@"] });
  assert.equal(W.draw(real, bbox, "@").results.length, 0);
  assert.equal(W.draw(R.buildGraph([], all), bbox, "A").results.length, 0);
});

test("dessin : chaque lettre part et finit près de la ligne de base", () => {
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789♥") {
    const g = W.GLYPHS[c];
    assert.ok(g && g[0][1] === 0 && g[g.length - 1][1] === 0, c);
  }
});

test("dessin 2027 : trouvé, continu, dans la limite, lisible ; points de passage fidèles", () => {
  const { results } = W.draw(real, bbox, "2027", { maxLen: 60000 });
  assert.ok(results.length > 0 && results[0].gap < 0.06);
  for (const r of results) { assert.ok(r.length <= 60000 && continuous(r.edges) && r.pen.length === r.edges.length); }
  for (const edges of [results[0].edges, D.find(real)[0].edges]) {
    const pts = R.waypoints(real, pathOf(edges)).map((c) => c.map((x) => Number(x.toFixed(5)))); // arrondi du lien de partage
    const nodes = pts.map((p) => R.nearest(real, p));
    const again = nodes.slice(1).flatMap((n, i) => R.astar(real, nodes[i], n));
    const len = (x) => x.reduce((s, e) => s + e.f.properties.l, 0);
    const same = new Set(edges.map((e) => e.f));
    assert.ok(len(again.filter((e) => same.has(e.f))) > 0.99 * len(again));
    assert.ok(Math.abs(len(again) - len(edges)) < 0.02 * len(edges));
    console.log("points de passage", pts.length, "pour", (len(edges) / 1000).toFixed(1), "km");
  }
});
