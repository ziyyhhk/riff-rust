const test = require('node:test');
const assert = require('node:assert/strict');

const {
  TRACK_SORT_MODES,
  sortTracks,
  backfillAddedAt,
  enableTrackSort,
  initTrackSort
} = require('../src/renderer/track-sort.js');

test('TRACK_SORT_MODES exposes upstream 11 sort modes', () => {
  assert.deepEqual(TRACK_SORT_MODES, [
    'manual',
    'added-desc',
    'added-asc',
    'title-asc',
    'title-desc',
    'album-asc',
    'album-desc',
    'plays-desc',
    'plays-asc',
    'duration-asc',
    'duration-desc'
  ]);
});

test('sortTracks returns an unmodified copy for manual, empty or unknown modes', () => {
  const tracks = [{ title: 'b' }, { title: 'a' }];
  for (const mode of [undefined, null, '', 'manual', 'not-a-mode']) {
    const out = sortTracks(tracks, mode);
    assert.deepEqual(out, tracks);
    assert.notEqual(out, tracks); // fresh array, input untouched
  }
  assert.deepEqual(sortTracks(null, 'title-asc'), []);
  assert.deepEqual(sortTracks('nope', 'title-asc'), []);
});

test('sortTracks does not mutate the input array', () => {
  const tracks = [{ title: 'b', addedAt: 1 }, { title: 'a', addedAt: 2 }];
  sortTracks(tracks, 'title-asc');
  sortTracks(tracks, 'added-desc');
  assert.deepEqual(tracks.map(t => t.title), ['b', 'a']);
});

test('added-asc / added-desc sort by numeric addedAt with missing values first when ascending', () => {
  const tracks = [
    { title: 'c', addedAt: 3 },
    { title: 'a' }, // missing addedAt counts as 0
    { title: 'b', addedAt: 2 }
  ];
  assert.deepEqual(sortTracks(tracks, 'added-asc').map(t => t.title), ['a', 'b', 'c']);
  assert.deepEqual(sortTracks(tracks, 'added-desc').map(t => t.title), ['c', 'b', 'a']);
});

test('title-asc / title-desc use case-insensitive numeric-aware collation with empties last', () => {
  const tracks = [
    { title: 'a10' },
    { title: 'B' },
    { title: 'a2' },
    { title: '' },
    { title: '  ' }
  ];
  const asc = sortTracks(tracks, 'title-asc').map(t => t.title.trim());
  assert.deepEqual(asc.slice(0, 3), ['a2', 'a10', 'B']);
  assert.deepEqual(asc.slice(3), ['', '']); // blank titles always last
  const desc = sortTracks(tracks, 'title-desc').map(t => t.title.trim());
  assert.deepEqual(desc.slice(0, 3), ['B', 'a10', 'a2']);
  assert.deepEqual(desc.slice(3), ['', '']);
});

test('album-asc / album-desc sort by album with empties last', () => {
  const tracks = [
    { title: '1', album: 'Y' },
    { title: '2', album: 'x' },
    { title: '3', album: 'Z' },
    { title: '4' } // missing album
  ];
  assert.deepEqual(sortTracks(tracks, 'album-asc').map(t => t.title), ['2', '1', '3', '4']);
  assert.deepEqual(sortTracks(tracks, 'album-desc').map(t => t.title), ['3', '1', '2', '4']);
});

test('plays-desc / plays-asc use max of playCount/plays/listeners with zeros last', () => {
  const tracks = [
    { title: 'low', playCount: 10 },
    { title: 'high', plays: 900 },
    { title: 'mid', listeners: 100 },
    { title: 'none' },
    { title: 'zero', plays: 0 }
  ];
  assert.deepEqual(sortTracks(tracks, 'plays-desc').map(t => t.title), ['high', 'mid', 'low', 'none', 'zero']);
  assert.deepEqual(sortTracks(tracks, 'plays-asc').map(t => t.title), ['low', 'mid', 'high', 'none', 'zero']);
});

test('plays sorting parses listenersText / playsText shorthand (K/M/B, commas)', () => {
  const tracks = [
    { title: 'k', playsText: '1.5K' },
    { title: 'm', listenersText: '2M' },
    { title: 'b', playsText: '1B' },
    { title: 'n', playsText: '1,000' },
    { title: 'raw', playsText: '999' }
  ];
  assert.deepEqual(sortTracks(tracks, 'plays-desc').map(t => t.title), ['b', 'm', 'k', 'n', 'raw']);
});

test('duration-asc / duration-desc sort numerically with missing durations last', () => {
  const tracks = [
    { title: 'long', duration: 300 },
    { title: 'short', duration: 50 },
    { title: 'mid', duration: 100 },
    { title: 'none' }
  ];
  assert.deepEqual(sortTracks(tracks, 'duration-asc').map(t => t.title), ['short', 'mid', 'long', 'none']);
  assert.deepEqual(sortTracks(tracks, 'duration-desc').map(t => t.title), ['long', 'mid', 'short', 'none']);
});

test('backfillAddedAt is preserved: fills missing addedAt, keeps existing, same ref when unchanged', () => {
  const tracks = [{ title: 'a' }, { title: 'b', addedAt: 123 }, { title: 'c' }];
  const out = backfillAddedAt(tracks, true);
  assert.notEqual(out, tracks);
  assert.equal(out.length, 3);
  assert.equal(out[1].addedAt, 123); // existing value untouched
  assert.equal(out[1], tracks[1]); // untouched entries keep identity
  assert.equal(typeof out[0].addedAt, 'number');
  assert.equal(typeof out[2].addedAt, 'number');
  // newestFirst: earlier entries get larger addedAt
  assert.ok(out[0].addedAt > out[2].addedAt);
  assert.equal(out[0].addedAt - out[2].addedAt, 2000);

  const oldestFirst = backfillAddedAt([{ title: 'a' }, { title: 'b' }], false);
  assert.ok(oldestFirst[0].addedAt < oldestFirst[1].addedAt);
  assert.equal(oldestFirst[1].addedAt - oldestFirst[0].addedAt, 1000);

  const already = [{ title: 'a', addedAt: 1 }];
  assert.equal(backfillAddedAt(already, true), already); // no change -> same reference
  assert.equal(backfillAddedAt(null, true), null);
});

test('enableTrackSort is preserved and initTrackSort aliases it', () => {
  assert.equal(typeof enableTrackSort, 'function');
  assert.equal(initTrackSort, enableTrackSort);
  assert.equal(enableTrackSort(null), undefined); // no container -> no-op
  assert.equal(enableTrackSort({}), undefined);
});
