const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { read } = require('./renderer-source');

const server = fs.readFileSync(path.join(__dirname, '..', 'src-tauri', 'src', 'server.rs'), 'utf8');
const audio = read('modules/audio.js');
const library = read('modules/library.js');
const lyrics = read('modules/lyrics.js');

test('soundcloud to youtube fallback clears the soundcloud flag', () => {
  assert.ok(server.includes('let mut is_soundcloud ='));
  assert.ok(server.includes('is_soundcloud = false;'));
});

test('stream recovery retries transient failures and forces MP3 on the last pass', () => {
  assert.ok(audio.includes('recoverCurrentStreamOnce'));
  assert.ok(audio.includes("cur._retryCount = (cur._retryCount || 0) + 1;"));
  assert.ok(audio.includes("(cur._retryCount >= 2) ? '&forceYtDlp=1' : ''"));
  assert.ok(library.includes("var FAILED_TRACKS_KEY = 'riff_failed_tracks'"));
});

test('lyrics layout work is throttled and bounded', () => {
  assert.ok(lyrics.includes('new ResizeObserver('));
  assert.ok(lyrics.includes('boundMap(m, 30)'));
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
