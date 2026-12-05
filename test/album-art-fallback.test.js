const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const librarySource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'renderer', 'modules', 'library.js'),
  'utf8'
);

const YT_ID = 'dQw4w9WgXcQ';
const YT_THUMB = `https://i.ytimg.com/vi/${YT_ID}/hqdefault.jpg`;

function librarySection(start, end) {
  const from = librarySource.indexOf(start);
  const to = librarySource.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Could not isolate ${start}`);
  return librarySource.slice(from, to);
}

function loadGetTrackThumbUrl() {
  const context = vm.createContext({ getTrackArt: () => ({}), console });
  const source = librarySection('function proxiedThumb(src)', 'function renderPlaylistCover(');
  vm.runInContext(source, context, { filename: 'library-thumb-helpers.js' });
  return vm.runInContext('getTrackThumbUrl', context);
}

test('embedded riff-<youtube-id>-mp3 id yields the YouTube thumbnail', () => {
  const getTrackThumbUrl = loadGetTrackThumbUrl();
  assert.equal(getTrackThumbUrl({ id: `riff-${YT_ID}-mp3` }), YT_THUMB);
});

test('YouTube watch URL yields the YouTube thumbnail', () => {
  const getTrackThumbUrl = loadGetTrackThumbUrl();
  assert.equal(
    getTrackThumbUrl({ id: 'riff-cached-1', url: `https://www.youtube.com/watch?v=${YT_ID}` }),
    YT_THUMB
  );
});

test('exact 11-char id still yields the YouTube thumbnail', () => {
  const getTrackThumbUrl = loadGetTrackThumbUrl();
  assert.equal(getTrackThumbUrl({ id: YT_ID }), YT_THUMB);
});

test('local hex ids do not yield a YouTube thumbnail', () => {
  const getTrackThumbUrl = loadGetTrackThumbUrl();
  assert.equal(getTrackThumbUrl({ id: 'local_ab12cd34ef56' }), '');
  assert.equal(getTrackThumbUrl({ id: 'local_abcde' }), '');
});

test('numeric SoundCloud ids do not yield a YouTube thumbnail', () => {
  const getTrackThumbUrl = loadGetTrackThumbUrl();
  assert.equal(getTrackThumbUrl({ id: '12345678901' }), '');
});

test('unrelated file names do not yield a YouTube thumbnail', () => {
  const getTrackThumbUrl = loadGetTrackThumbUrl();
  assert.equal(getTrackThumbUrl({ id: 'local_x', file: '03 - Autumn Leaves.mp3' }), '');
  assert.equal(getTrackThumbUrl({ id: 'local_y', path: 'C:\\Music\\some-track.flac' }), '');
});

test('existing thumbnail wins over the YouTube fallback', () => {
  const getTrackThumbUrl = loadGetTrackThumbUrl();
  const thumb = 'https://example.com/cover.jpg';
  assert.equal(getTrackThumbUrl({ id: `riff-${YT_ID}-mp3`, thumbnail: thumb }), thumb);
});
