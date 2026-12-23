/* Calculs longs (descentes, dessin) hors de la page, pour qu'elle reste fluide.
 * Reçoit { op, segs: [{c: coordonnées, p: propriétés, up, down}], bbox, args }
 * Renvoie { results, … } où chaque tracé est une liste [index du segment, sens inverse 0/1]. */
self.window = self;
const v = self.location.search;
importScripts("route.js" + v, "descentes.js" + v, "dessin.js" + v);

self.onmessage = ({ data: { op, segs, bbox, args } }) => {
  try {
    const feats = segs.map((s, i) => ({ i, up: s.up, down: s.down, properties: s.p, geometry: { coordinates: s.c } }));
    feats.forEach((f) => { f.properties = { ...f.properties, _i: f.i }; });
    const graph = VTTRoute.buildGraph(feats, (p) => feats[p._i]);
    const pack = (r) => ({ ...r, climb: r.edges.reduce((s, e) => s + e.up, 0), edges: r.edges.map((e) => [e.f.i, e.rev ? 1 : 0]) });
    if (op === "descentes") self.postMessage({ results: VTTDescentes.find(graph, args).map(pack) });
    else {
      const d = VTTDessin.draw(graph, bbox, args.text, args);
      self.postMessage({ ...d, results: d.results.map(pack) });
    }
  } catch (e) { self.postMessage({ error: String(e && e.message || e) }); }
};
