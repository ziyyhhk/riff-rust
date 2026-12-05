const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { read } = require('./renderer-source');

const server = fs.readFileSync(path.join(__dirname, '..', 'src-tauri', 'src', 'server.rs'), 'utf8');
const lyrics = read('modules/lyrics.js');

test('custom lyrics save accepts renderer metadata and empty deletion', () => {
  const start = server.indexOf('async fn save_custom_lyrics');
  const end = server.indexOf('async fn lyrics(', start);
  assert.ok(start >= 0 && end > start, 'custom lyrics handler must exist');
  const handler = server.slice(start, end);
  assert.ok(
    handler.includes('Query(q): Query<HashMap<String, String>>'),
    'the handler must accept the renderer query string'
  );
  for (const key of ['title', 'artist']) {
    assert.ok(
      handler.includes(`.or_else(|| q.get("${key}").map(|s| s.as_str()))`),
      `${key} must be accepted from the query when absent from the JSON body`
    );
  }
  assert.ok(
    handler.includes('let Some(lyrics) = body.get("lyrics").and_then(|v| v.as_str()) else'),
    'missing or wrongly typed lyrics must be rejected instead of becoming an empty deletion request'
  );
  assert.ok(handler.includes('if lyrics.trim().is_empty()'), 'empty text must enter a deletion path');
  assert.ok(handler.includes('for ext in ["lrc", "txt"]'), 'deletion must cover every extension accepted by the loader');
  assert.ok(handler.includes('fs::remove_file'), 'empty text must remove the custom LRC file');
});

test('word-level karaoke accepts Rust line timestamps', () => {
  const matches = lyrics.match(/const lineStart = Number\.isFinite\(Number\(l\.start\)\) \? Number\(l\.start\) : Number\(l\.time\);/g) || [];
  assert.ok(matches.length >= 2, 'both word-line adoption paths must normalize their line start');
  assert.ok(
    lyrics.includes('const lineStart = Number.isFinite(Number(l.start)) ? Number(l.start) : Number(l.time);'),
    'word-line adoption must fall back from upstream start to Rust time'
  );
  assert.ok(!/return \{ time: l\.start,/.test(lyrics), 'renderer lines must not copy an undefined start timestamp');
});
