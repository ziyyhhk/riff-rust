const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'src', 'renderer');
const audio = fs.readFileSync(path.join(root, 'modules', 'audio.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'modules', 'ui.js'), 'utf8');
const state = fs.readFileSync(path.join(root, 'modules', 'state.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('smart shuffle is restored in the modular renderer', () => {
  assert.ok(state.includes('smartShuffle'));
  assert.ok(ui.includes('function setSmartShuffle'));
  assert.ok(ui.includes('function syncSmartShuffleButtons'));
  assert.ok(audio.includes('function pickSmartShuffleV2Index'));
  for (const id of ['btn-smart-shuffle', 'btn-tvk-smart-shuffle', 'btn-playlist-smart-shuffle']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing toggle: ' + id);
  }
});

test('renderer RAM prefetch is capped for low memory', () => {
  assert.ok(audio.includes('RAM_PREFETCH_MAX_TRACKS = 1'));
  assert.ok(audio.includes('RAM_PREFETCH_MAX_BYTES = 12 * 1024 * 1024'));
  assert.ok(audio.includes('RAM_PREFETCH_SINGLE_CAP = 10 * 1024 * 1024'));
});

test('boot port is initialized synchronously and branding is Riff Rust', () => {
  assert.ok(state.includes('serverPort: (window.__RIFF_BOOT__ && window.__RIFF_BOOT__.port)'));
  assert.ok(ui.includes('serverPort: (window.__RIFF_BOOT__ && window.__RIFF_BOOT__.port) || 38472'));
  assert.ok(!ui.includes('serverPort: 38472,'), 'hardcoded 38472 must not override the boot port');
  assert.ok(ui.includes('Support the original Creator'));
  assert.ok(!html.includes('aria-label="Riff"'));
  assert.ok(html.includes('aria-label="Riff Rust"'));
  assert.ok(!ui.includes('Support me!'));
});

test('local file import is available in the create menu', () => {
  assert.ok(ui.includes("label: 'Add local files'"));
  assert.ok(ui.includes("typeof importLocalFiles === 'function'"));
});

test('top chart hardens port, timeout and fallback', () => {
  assert.ok(ui.includes('window.__RIFF_BOOT__ && window.__RIFF_BOOT__.port'));
  assert.ok(ui.includes('AbortSignal.timeout(45000)'));
  assert.ok(ui.includes("/api/hot"));
  assert.ok(ui.includes('top chart failed:'));
});
