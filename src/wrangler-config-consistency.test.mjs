import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [velaText, velatvText] = await Promise.all([
  readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'),
  readFile(new URL('../wrangler.velatv.jsonc', import.meta.url), 'utf8'),
]);
const vela = JSON.parse(velaText);
const velatv = JSON.parse(velatvText);

test('vela and velatv use the same Worker source, compatibility date and distribution revision', () => {
  assert.equal(vela.main, velatv.main);
  assert.equal(vela.compatibility_date, velatv.compatibility_date);
  assert.equal(vela.vars.VELA_DISTRIBUTION_REVISION, velatv.vars.VELA_DISTRIBUTION_REVISION);
});

test('both production entrypoints deploy the same static asset contract and Worker-first routes', () => {
  assert.deepEqual(velatv.assets, vela.assets);
  assert.equal(vela.assets.binding, 'ASSETS');
  assert.ok(vela.assets.run_worker_first.includes('/live.m3u'));
  assert.ok(vela.assets.run_worker_first.includes('/sports.m3u'));
  assert.ok(vela.assets.run_worker_first.includes('/vod-source/*'));
  for (const path of ['/vod.json','/sources/vod.json','/ktv.json','/sources/ktv.json']) {
    assert.ok(vela.assets.run_worker_first.includes(path), path+' must bypass SPA static fallback and execute the Worker route');
  }
});
