const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { allRendererJs } = require('./renderer-source');

const lib = fs.readFileSync(path.join(__dirname, '..', 'src-tauri', 'src', 'lib.rs'), 'utf8');
const all = allRendererJs();

test('WebView2 stays in low memory mode and trims working sets when hidden', () => {
  assert.ok(lib.includes('COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW'));
  assert.ok(lib.includes('SetMemoryUsageTargetLevel(level)'));
  assert.ok(lib.includes('trim_working_sets()'));
});

test('upstream renderer throttles visual work and bounds its caches', () => {
  assert.ok(all.includes('requestAnimationFrame'));
  assert.ok(all.includes('ResizeObserver'));
  assert.ok(all.includes('boundMap('));
});
