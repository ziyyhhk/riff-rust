const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { read } = require('./renderer-source');

const server = fs.readFileSync(path.join(__dirname, '..', 'src-tauri', 'src', 'server.rs'), 'utf8');
const artist = read('modules/artist.js');
const audio = read('modules/audio.js');

test('deezer album_tracks populates cover art and album name from the album object', () => {
  const start = server.indexOf('async fn album_tracks');
  const end = server.indexOf('fn http_client', start);
  assert.ok(start >= 0 && end > start, 'album_tracks handler must exist');
  const block = server.slice(start, end);
  assert.ok(block.includes('cover_big'), 'album cover must be read from the Deezer album object');
  assert.ok(!block.includes('"thumbnail": ""'), 'tracks must not be emitted with an empty thumbnail');
  assert.ok(block.includes('"cover": album_cover'), 'tracks must carry the album cover field');
});

test('artist album cards use the shared cover candidate chain', () => {
  assert.ok(artist.includes('window.getAlbumCoverCandidates'), 'artist.js must resolve album art via the shared helper');
  assert.ok((artist.split('window.getAlbumCoverCandidates').length - 1) >= 2, 'both album card renderers must use the chain');
  assert.ok(artist.includes('data-cover-candidates'), 'artist.js album imgs must carry the candidate chain');
});

test('audio cache/RPC thumbnails fall back to the shared candidate chain', () => {
  assert.ok(audio.includes('window.getTrackThumbCandidates'), 'audio.js must consult the shared chain');
  assert.ok(audio.includes('chainThumb'), 'Discord RPC thumb must fall back to chain candidates');
});
