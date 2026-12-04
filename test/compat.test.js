const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const shim = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'electron-shim.js'), 'utf8');

test('AbortSignal.timeout is polyfilled for older WebView2 builds', () => {
  assert.ok(shim.includes("typeof AbortSignal.timeout !== 'function'"));
  assert.ok(shim.includes('AbortSignal.timeout = function (ms)'));
});

test('v0.8.1 renderer contracts are present in the shim', () => {
  for (const name of [
    'readLegacyStorageJson',
    'getCacheLimit',
    'setCacheLimit',
    'mktFetch',
    'installThemeRaw',
    'installPluginRaw',
    'parseBraccatoLyrics',
    'lanSync'
  ]) {
    assert.ok(shim.includes(name + ':'), 'missing shim method: ' + name);
  }
});
