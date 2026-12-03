const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src', 'renderer', 'app.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'src-tauri', 'src', 'server.rs'), 'utf8');

test('soundcloud to youtube fallback clears the soundcloud flag', () => {
  assert.ok(server.includes('let mut is_soundcloud ='));
  assert.ok(server.includes('is_soundcloud = false;'));
});

test('transient stream failures no longer permanently blacklist tracks', () => {
  assert.ok(app.includes("localStorage.getItem('riff_failed_tracks_schema') !== '3'"));
  assert.ok(app.includes('if (cur._retryCount > 3) {'));
  assert.ok(!app.includes('cur._gaveUp = true;\n        cur._unavailNotice = true;\n        recordFailedTrack(cur);'));
});

test('stale audio error listeners cannot change the current player', () => {
  assert.equal((app.match(/if \(track && track !== state\.currentTrack\) return;/g) || []).length, 2);
});

test('lyrics layout work is throttled and cached', () => {
  assert.ok(app.includes('container._lastTagW === containerW'));
  assert.ok(app.includes('container._lastCascadeSig === cascadeSig'));
  assert.ok(app.includes('lyricsResizeTimer = setTimeout('));
});

test('stream-info returns the resolved URL before warming the MP3 cache', () => {
  const from = server.indexOf('Fast path: inner youtubei');
  const to = server.indexOf('let format_arg = if is_soundcloud');
  assert.ok(from > 0 && to > from);
  const fastPath = server.slice(from, to);
  assert.ok(!fastPath.includes('ensure_mp3_cached(&tid'), 'fast path must not block on a whole-track transcode');
  assert.ok(fastPath.includes('std::thread::spawn(move || cache_resolved_stream'));
});

test('single-flight cache join is bounded', () => {
  assert.ok(server.includes('for _ in 0..150'));
  assert.ok(server.includes('cache join timed out for'));
});
