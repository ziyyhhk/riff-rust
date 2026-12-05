const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./renderer-source');

const html = read('index.html');

test('fullscreen lyrics loads the Braccato element as a relative ES module', () => {
  assert.ok(
    html.includes("await import('./vendor/braccato/element.js')"),
    'the vendor path must start with ./ so the browser resolves it relative to index.html'
  );
  assert.ok(
    !html.includes("await import('vendor/braccato/element.js')"),
    'a bare vendor specifier fails before the Braccato custom element can register'
  );
  assert.ok(
    html.includes("console.error('[Riff] Failed to load Braccato renderer:'"),
    'module loading failures must be visible instead of swallowed silently'
  );
});
