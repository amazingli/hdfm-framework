// A file handed over by the window or app that opened the page (FA1 to FA5 in src/js/file-arrival.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {listenForFile, readArrival} from '../src/js/file-arrival.js';

const file = (over = {}) => ({land_file: 'file', version: 1, name: 'north-woods.json', text: '{"dfm_package":"1.0"}', ...over});
function page({withOpener = true} = {}) {
  const heard = [], attrs = {}, events = [], posted = [];
  const opener = withOpener ? {postMessage: (data, origin) => posted.push([data, origin])} : null;
  const win = {opener, location: {origin: 'https://dendriticforest.com'}, Event: class { constructor(type) { this.type = type; } },
    document: {documentElement: {setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: k => { delete attrs[k]; }}},
    addEventListener: (_, f) => heard.push(f), removeEventListener: (_, f) => heard.splice(heard.indexOf(f), 1), dispatchEvent: e => events.push(e.type)};
  const got = [], stop = listenForFile({maxBytes: 1000, onFile: f => got.push(f), win});
  return {win, opener, attrs, events, posted, got, stop, heard, send: (source, origin, data) => heard.forEach(f => f({source, origin, data}))};
}

test('FA2, FA5: a file from the opener arrives with its sender named, and the opener learns only that it did', () => {
  const p = page();
  assert.deepEqual(p.posted, [[{land_file: 'ready', version: 1}, '*']]);
  p.send(p.opener, 'https://field.example', file());
  assert.deepEqual(p.got, [{name: 'north-woods.json', text: '{"dfm_package":"1.0"}', from: 'field.example'}]);
  assert.deepEqual(p.posted[1], [{land_file: 'received', version: 1}, 'https://field.example']);
});
test('FA2: an app showing the page hands the file to the page itself; any other window is ignored', () => {
  const p = page({withOpener: false});
  assert.equal(p.attrs['data-land-file'], 'ready');
  assert.deepEqual(p.events, ['land-file-ready']);
  p.send({}, 'https://elsewhere.example', file());
  p.send(null, 'https://dendriticforest.com', file());
  p.send(p.win, 'https://elsewhere.example', file());
  assert.equal(p.got.length, 0);
  p.send(p.win, 'https://dendriticforest.com', file());
  assert.equal(p.got[0].from, 'the app you are using');
  p.stop();
  assert.equal(p.heard.length, 0);
  assert.equal(p.attrs['data-land-file'], undefined);
});
test('FA4: only the one shape is a file, the size is limited, and a name cannot disguise itself', () => {
  for (const bad of [null, 'text', {}, file({version: 2}), file({land_file: 'ready'}), file({text: 5}), file({text: ' '}), file({name: undefined})]) assert.equal(readArrival(bad, 1000), null);
  assert.match(readArrival(file({text: 'x'.repeat(1001)}), 1000).problem, /larger than/);
  assert.equal(readArrival(file({name: 'a\u202Egnp.json\n'}), 1000).name, 'agnp.json');
  assert.equal(readArrival(file({name: '\u200b'}), 1000).name, 'A file without a name');
});
