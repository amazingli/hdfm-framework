// One co-op's piece of a landscape design (CF1 to CF7 in tools/coop-file.mjs). Synthetic ground at the equator.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_BYTES, PARAMS, clipLine, coopFile } from '../tools/coop-file.mjs';
import { fromLandscapePackage, checkConnectivitySync } from '../../../packages/dfm-core/src/index.mjs';

const M = 111_320, at = (x, y) => [x / M, y / M];
const line = (points, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: points.map((p) => at(...p)) } });
const block = (x0, y0, x1, y1) => ({ type: 'Feature', properties: { acres: 1, owner: 'must not travel' }, geometry: { type: 'Polygon', coordinates: [[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)]] } });
const stream = [];
for (let x = 0; x <= 6000; x += 100) stream.push([x, 2000]);
const src = {
  streams: [line(stream, { stream_order: 3, name: 'Brook' }), line([[3000, 2000], [3000, 2600], [3000, 3200]], { stream_order: 1 })],
  blocks: [block(200, 1000, 2000, 3000), block(4000, 1000, 5800, 3000)],
  barriers: [line([[3000, 500], [3000, 1500], [3000, 2500]], { name: 'Mill Road' }), line([[100, 3800], [900, 3800]], { name: 'Far Road' })],
};
const box = [...at(0, 0), ...at(6000, 4000)];

test('CF1 CF2 CF7 the piece imports, joins its hearts, and carries no owner', () => {
  const { pkg, check } = coopFile(src, box, { name: 'Test', created: '2026-12-26T00:00:00Z' });
  assert.equal(pkg.layers.coreAreas.length, 2);
  for (const f of pkg.layers.coreAreas) assert.equal(f.properties.core_class, 'old-growth-candidate');
  assert.equal(check.status, 'pass');
  assert.equal(check.linkedBefore.length, 1);
  assert.equal(checkConnectivitySync({ ...fromLandscapePackage(pkg), treatments: [], parcels: [] }).linkedBefore.length, 1);
  assert.ok(!JSON.stringify(pkg).includes('must not travel'));
  assert.deepEqual(pkg.layers.parcels, []);
  assert.match(pkg.sources.coreAreas, /not old growth/);
});
test('CF3 the widths and their source are in the file', () => {
  const { pkg } = coopFile(src, box);
  assert.deepEqual(pkg.params, PARAMS);
  assert.match(pkg.params.minWidthSource, /standard corridor widths/);
});
test('CF4 the file fits, and says which streams it holds', () => {
  const { pkg, leastOrder } = coopFile(src, box);
  assert.ok(Buffer.byteLength(JSON.stringify(pkg.layers)) <= MAX_BYTES);
  assert.equal(leastOrder, 1);
  assert.match(pkg.sources.streams, /order 1 and larger/);
});
test('CF5 CF6 a road over the corridor gets an assumed passage, and a far road is left out', () => {
  const { pkg } = coopFile(src, box);
  assert.ok(pkg.layers.crossings.length >= 1);
  assert.ok(pkg.layers.crossings.every((c) => c.properties.passage === 'assumed'));
  assert.deepEqual(pkg.layers.roads.map((r) => r.properties.name), ['Mill Road']);
});
test('a line is cut at the box, and repeated points are dropped', () => {
  assert.deepEqual(clipLine([[0, 0], [1, 1], [1, 1], [2, 2], [9, 9], [3, 3], [4, 4]], [0.5, 0.5, 5, 5]), [[[1, 1], [2, 2]], [[3, 3], [4, 4]]]);
  // A loop road ends where it began; the importer refuses a line that visits a point twice.
  assert.deepEqual(clipLine([[1, 1], [2, 1], [2, 2], [1, 1]], [0, 0, 5, 5]), [[[1, 1], [2, 1], [2, 2]], [[2, 2], [1, 1]]]);
});
test('a box with fewer than two forest blocks is refused in plain words', () => {
  assert.throws(() => coopFile({ ...src, blocks: src.blocks.slice(0, 1) }, box), /at least two forest blocks/);
});
