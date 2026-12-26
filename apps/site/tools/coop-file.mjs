// One co-op's piece of a whole-landscape design, as a Landscape Package that VergeCommon can import.
//   node tools/coop-file.mjs <dir with streams.geojson, blocks.geojson, barriers.geojson> <west,south,east,north> <out.json> [name]
// A watershed design is far larger than one co-op's map may be (200 KB), so a client who wants to use it in
// VergeCommon gets a file per neighborhood. Rules, tested in test/coop-file.test.mjs:
//   CF1 the file holds public layers only: streams, roads, and hearts and corridors drawn from them. No parcel, no owner;
//   CF2 a heart is a circle inside one forest block and inside the box, entered as a candidate to grow old, never as old growth;
//   CF3 corridors are the engine's own draft at the stated widths, with the source of the widths in the file;
//   CF4 the smallest streams are left out first until the file fits, and the file says which orders it holds;
//   CF5 every place a corridor meets a road is an assumed passage, never a verified one: someone has to go and look;
//   CF6 roads that come nowhere near a corridor are left out, and the file says so;
//   CF7 the engine must accept the file, or nothing is written.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { deriveSpine, toLandscapePackage, validateInput, checkConnectivitySync } from '../../../packages/dfm-core/src/index.mjs';

export const MAX_BYTES = 190_000; // VergeCommon takes 200 KB of layers; leave room for the IDs it adds.
export const HEART_MAX_M = 400;
export const ROAD_NEAR_M = 250;
const SOURCE = 'DFM standard corridor widths, temperate forest, version 1';
export const PARAMS = {
  minWidthM: 100, minWidthSource: SOURCE, roadWidthM: 6,
  spineWidthByOrderM: { 1: 115, 2: 140, 3: 180, 4: 180, 5: 220, 6: 220, 7: 220, 8: 220 }, spineWidthSource: SOURCE,
  connectorWidthM: 115, connectorWidthSource: SOURCE,
};
const M = 111_320, r7 = (v) => Math.round(v * 1e7) / 1e7;
const feature = (geometry, properties) => ({ type: 'Feature', properties, geometry });
const inBox = ([x, y], [w, s, e, n]) => x >= w && x <= e && y >= s && y <= n;

/** The runs of a line that lie inside the box, each at least two points long. */
export function clipLine(line, box) {
  const runs = [];
  let run = [];
  for (const p of line) {
    const q = [r7(p[0]), r7(p[1])], last = run.at(-1);
    if (inBox(p, box)) {
      if (last && last[0] === q[0] && last[1] === q[1]) continue; // public maps repeat points
      if (run.some((o) => o[0] === q[0] && o[1] === q[1])) { runs.push(run); run = [last]; } // a loop road becomes two lines
      run.push(q);
    }
    else { if (run.length > 1) runs.push(run); run = []; }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

const ringsOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
/** Signed distance in meters to the nearest edge of a polygon with holes; negative outside. */
function depth([x, y], rings, k) {
  let least = Infinity, inside = false;
  for (const ring of rings) for (let i = 0; i < ring.length - 1; i++) {
    const ax = ring[i][0] * k, ay = ring[i][1] * M, bx = ring[i + 1][0] * k, by = ring[i + 1][1] * M, dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? least : -least;
}
/** CF2: the deepest circle of a block that touches a stream the file keeps, or null. */
export function heart(geometry, box, points) {
  const k = Math.cos((((box[1] + box[3]) / 2) * Math.PI) / 180) * M;
  let best = null;
  for (const rings of ringsOf(geometry)) for (const [lon, lat] of points) {
    const x = lon * k, y = lat * M;
    const edge = Math.min(x - box[0] * k, box[2] * k - x, y - box[1] * M, box[3] * M - y);
    const d = Math.min(edge, depth([x, y], rings, k), HEART_MAX_M);
    if (d > 60 && (!best || d > best.d)) best = { d, x, y };
  }
  if (!best) return null;
  const r = best.d * 0.98;
  const ring = Array.from({ length: 32 }, (_, i) => [r7((best.x + r * Math.cos((i * Math.PI) / 16)) / k), r7((best.y + r * Math.sin((i * Math.PI) / 16)) / M)]);
  return { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
}

const cross = (a, b, c, d) => {
  const o = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (!o) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / o, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / o;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [r7(a[0] + t * (b[0] - a[0])), r7(a[1] + t * (b[1] - a[1]))] : null;
};
/** CF6: whether a line comes within ROAD_NEAR_M of any of the others. */
function near(line, others, k) {
  const at = ([x, y]) => [x * k, y * M];
  const gap = ([x, y], a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); };
  const close = (p, l) => l.some((_, i) => i && gap(at(p), at(l[i - 1]), at(l[i])) < ROAD_NEAR_M);
  return others.some((l) => line.some((p) => close(p, l)) || l.some((p) => close(p, line)));
}
/** CF5: where kept streams meet roads. */
export function meetings(streams, roads) {
  const at = [];
  for (const s of streams) for (const r of roads) {
    const a = s.geometry.coordinates, b = r.geometry.coordinates;
    for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) { const p = cross(a[i - 1], a[i], b[j - 1], b[j]); if (p) at.push(p); }
  }
  return at;
}

export function coopFile({ streams, blocks, barriers }, box, { name = 'Co-op corridor', params = PARAMS, created } = {}) {
  const clip = (list, props) => list.flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).flatMap((line) => clipLine(line, box)).map((coordinates) => feature({ type: 'LineString', coordinates }, props(f))));
  const number = (list, prefix) => list.map((f, i) => ({ ...f, properties: { dfm_id: `${prefix}-${i + 1}`, ...f.properties } }));
  const lines = clip(streams, (f) => ({ stream_order: f.properties.stream_order }));
  const allRoads = clip(barriers, (f) => (f.properties.name ? { name: f.properties.name } : {}));
  const k = Math.cos((((box[1] + box[3]) / 2) * Math.PI) / 180) * M;
  const orders = [...new Set(lines.map((f) => f.properties.stream_order))].sort((a, b) => a - b);
  for (const least of orders) { // CF4
    const kept = number(lines.filter((f) => f.properties.stream_order >= least), 'stream');
    const points = kept.flatMap((f) => f.geometry.coordinates);
    const coreAreas = number(blocks.map((f) => heart(f.geometry, box, points)).filter(Boolean).map((g) => feature(g, { core_class: 'old-growth-candidate' })), 'heart');
    if (coreAreas.length < 2) break;
    const roads = number(allRoads.filter((f) => near(f.geometry.coordinates, [...kept.map((l) => l.geometry.coordinates), ...coreAreas.map((c) => c.geometry.coordinates[0])], k)), 'road'); // CF6
    const crossings = number(meetings(kept, roads).map((p) => feature({ type: 'Point', coordinates: p }, { passage: 'assumed' })), 'crossing');
    const draft = deriveSpine({ streams: kept, connectors: [], water: [], params });
    if (draft.status !== 'ok') continue;
    const input = { coreAreas, retained: draft.features, roads, water: [], crossings, streams: kept, params };
    const pkg = toLandscapePackage(input, { name, generator: 'dendriticforest.com co-op file', ...(created ? { created } : {}), sources: {
      streams: `Public stream map. Streams of order ${least} and larger; smaller ones are left out so the file fits.`,
      roads: `Public road map. Roads more than ${ROAD_NEAR_M} m from a corridor are left out.`, coreAreas: 'Circles inside mapped forest blocks. Candidates to grow old, not old growth.',
      retained: 'Corridors drafted by dfm-core at the widths in params.', crossings: 'Every place a corridor meets a road. Passage is assumed: nobody has looked.' } });
    if (Buffer.byteLength(JSON.stringify(pkg.layers)) > MAX_BYTES) continue;
    const { errors } = validateInput({ ...input, treatments: [], parcels: [] }); // CF7
    if (errors.length) throw new Error(errors.join(' '));
    return { pkg, leastOrder: least, check: checkConnectivitySync({ ...input, treatments: [], parcels: [] }) };
  }
  throw new Error('No file fits this box: draw it smaller, or around at least two forest blocks a stream runs through.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, box, out, name] = process.argv.slice(2);
  const read = (f) => JSON.parse(readFileSync(`${dir}/${f}.geojson`, 'utf8')).features;
  const { pkg, leastOrder, check } = coopFile({ streams: read('streams'), blocks: read('blocks'), barriers: read('barriers') }, box.split(',').map(Number), { name });
  writeFileSync(out, JSON.stringify(pkg));
  const n = (k) => pkg.layers[k]?.length ?? 0;
  console.log(JSON.stringify({ bytes: JSON.stringify(pkg).length, leastOrder, hearts: n('coreAreas'), streams: n('streams'), corridors: n('retained'), roads: n('roads'), crossings: n('crossings'), check: check.status, linked: check.linkedBefore?.length }));
}
