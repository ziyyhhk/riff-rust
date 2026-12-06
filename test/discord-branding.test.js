const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const discord = fs.readFileSync(
  path.join(__dirname, '..', 'src-tauri', 'src', 'discord_rpc.rs'),
  'utf8'
);

const LOGO_URL =
  'https://raw.githubusercontent.com/ziyyhhk/riff-rust/v0.1.36/assets/riff-rust-logo.png';

function section(startMarker, endMarker) {
  const start = discord.indexOf(startMarker);
  assert.ok(start >= 0, 'missing marker: ' + startMarker);
  const end = discord.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, 'missing end marker: ' + endMarker);
  return discord.slice(start, end);
}

test('Discord presence uses the stable public Riff Rust logo URL', () => {
  assert.ok(discord.includes('LOGO_URL'), 'missing LOGO_URL constant');
  assert.ok(discord.includes('"' + LOGO_URL + '"'), 'logo must be the pinned raw GitHub asset');
});

test('browsing presence always provides a large image labelled Riff Rust', () => {
  const browsing = section('Some("browsing")', 'let title = match value.get("title")');
  assert.ok(browsing.includes('unwrap_or(LOGO_URL)'), 'browsing must fall back to the logo');
  assert.ok(browsing.includes('"large_image"'), 'browsing must always set a large image');
  assert.ok(browsing.includes('"large_text": "Riff Rust"'));
});

test('track presence keeps track art and adds the Riff Rust small image', () => {
  const track = section('let title = match value.get("title")', 'fn call_set_activity');
  assert.ok(track.includes('"large_text": title'), 'track art must stay labelled with the title');
  assert.ok(track.includes('"large_image": LOGO_URL'), 'track presence must fall back to the logo');
  assert.ok(track.includes('"small_image": LOGO_URL'));
  assert.ok(track.includes('"small_text": "Riff Rust"'));
});

test('activity name is always Riff Rust, never just Riff', () => {
  assert.ok(discord.includes('"name": "Riff Rust"'));
  assert.ok(!discord.includes('"name": "Riff"'), 'app must never be labelled just Riff');
  const names = [...discord.matchAll(/"name"\s*:\s*"([^"]*)"/g)].map((m) => m[1]);
  assert.ok(names.length >= 2, 'expected browsing and track activity names');
  assert.deepEqual([...new Set(names)], ['Riff Rust']);
});
