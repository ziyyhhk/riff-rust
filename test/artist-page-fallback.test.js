const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const artistSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'renderer', 'modules', 'artist.js'),
  'utf8'
);

const START = '// === artist-fallback-helpers-start ===';
const END = '// === artist-fallback-helpers-end ===';

function loadHelpers() {
  const from = artistSource.indexOf(START);
  const to = artistSource.indexOf(END, from);
  assert.ok(from >= 0 && to > from, 'artist fallback helpers section not found in artist.js');
  const context = vm.createContext({ console });
  vm.runInContext(artistSource.slice(from, to), context, { filename: 'artist-fallback-helpers.js' });
  return {
    normalizeArtistMatchKey: vm.runInContext('normalizeArtistMatchKey', context),
    artistNameMatches: vm.runInContext('artistNameMatches', context),
    collectLocalArtistTracks: vm.runInContext('collectLocalArtistTracks', context),
    normalizeArtistReleasesPayload: vm.runInContext('normalizeArtistReleasesPayload', context),
  };
}

// Real track shape as played in the player bar for the reported bug:
// "Honeypie" by JAWNY is the currently playing track.
const honeypie = {
  id: 'dQw4w9WgXcQ1',
  title: 'Honeypie',
  artist: 'JAWNY',
  duration: 199,
  thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ1/hqdefault.jpg',
  platform: 'youtube',
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ1',
};

test('artist matching is case/whitespace tolerant and strips Topic/feat suffixes', () => {
  const { artistNameMatches, normalizeArtistMatchKey } = loadHelpers();
  assert.equal(normalizeArtistMatchKey('  JAWNY  '), 'jawny');
  assert.equal(artistNameMatches('jawny', 'JAWNY'), true);
  assert.equal(artistNameMatches('  Jawny - Topic ', 'JAWNY'), true);
  assert.equal(artistNameMatches('JAWNY feat. someone', 'jawny'), true);
  assert.equal(artistNameMatches('someone & JAWNY', 'Jawny'), true);
  assert.equal(artistNameMatches('Other Artist', 'JAWNY'), false);
  assert.equal(artistNameMatches('', 'JAWNY'), false);
});

test('local fallback finds the currently playing track when external lookup fails', () => {
  const { collectLocalArtistTracks } = loadHelpers();
  const out = collectLocalArtistTracks('JAWNY', { currentTrack: honeypie });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, 'Honeypie');
  assert.equal(out[0].id, honeypie.id);
});

test('local fallback searches queue/history/favorites/search/local/playlists and dedupes', () => {
  const { collectLocalArtistTracks } = loadHelpers();
  const other = { id: 'x1', title: 'Not Yours', artist: 'Someone Else' };
  const localCopy = { id: 'local_abc', title: 'honeypie', artist: ' jawny ', platform: 'local' };
  const out = collectLocalArtistTracks('jawny', {
    hintTrack: other,
    currentTrack: honeypie,
    queue: [honeypie, other],
    history: [honeypie, { id: 'h2', title: 'Sabotage', artist: 'Jawny' }],
    favorites: [localCopy],
    searchResults: [{ id: 's1', title: 'Honeypie', artist: 'JAWNY' }],
    localTracks: [localCopy],
    playlists: [{ tracks: [honeypie, { id: 'p1', title: 'Good', artist: 'JAWNY feat. X' }] }],
  });
  const titles = out.map((t) => t.title.toLowerCase());
  // Honeypie appears once (currentTrack wins), other JAWNY tracks are kept, non-matching excluded.
  assert.equal(titles.filter((t) => t === 'honeypie').length, 1);
  assert.ok(titles.includes('sabotage'));
  assert.ok(titles.includes('good'));
  assert.ok(!titles.includes('not yours'));
  assert.equal(out[0].id, honeypie.id);
});

test('local fallback returns [] when nothing local matches', () => {
  const { collectLocalArtistTracks } = loadHelpers();
  // (vm-realm arrays fail deepStrictEqual prototype checks, compare lengths)
  assert.equal(collectLocalArtistTracks('Nope Artist', { currentTrack: honeypie, history: [honeypie] }).length, 0);
  assert.equal(collectLocalArtistTracks('JAWNY', {}).length, 0);
  assert.equal(collectLocalArtistTracks('JAWNY', null).length, 0);
});

test('payload parser accepts the canonical /api/artist shape (artist wrapper)', () => {
  const { normalizeArtistReleasesPayload } = loadHelpers();
  const parsed = normalizeArtistReleasesPayload(
    {
      success: true,
      artist: {
        name: 'Jawny',
        avatar: 'https://img.example/jawny.jpg',
        fans: 12345,
        tracks: [
          { id: 'dz-111', title: 'Honeypie', artist: 'Jawny', thumbnail: 'c.jpg', duration: 199, platform: 'youtube' },
          { id: 'dz-112', title: '', artist: 'Jawny' },
        ],
        albums: [
          { id: 'dz-555', title: 'Honeypie', artist: 'Jawny', cover: 'single.jpg', year: '2020', trackCount: 1, recordType: 'single' },
        ],
      },
    },
    'JAWNY'
  );
  assert.equal(parsed.name, 'Jawny');
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].title, 'Honeypie');
  assert.equal(parsed.albums.length, 1);
  assert.equal(parsed.albums[0].recordType, 'single');
});

test('payload parser tolerates top-level tracks/releases/results shapes', () => {
  const { normalizeArtistReleasesPayload } = loadHelpers();
  const a = normalizeArtistReleasesPayload(
    { success: true, tracks: [{ title: 'Honeypie', artist: { name: 'JAWNY' } }], releases: [{ title: 'The Story of Honeypie', nb_tracks: 9 }] },
    'jawny'
  );
  assert.equal(a.tracks.length, 1);
  assert.equal(a.tracks[0].artist, 'JAWNY');
  assert.equal(a.albums.length, 1);
  assert.equal(a.albums[0].trackCount, 9);
  assert.equal(a.name, 'jawny');

  const b = normalizeArtistReleasesPayload(
    { success: true, results: [{ title: 'Honeypie', artist: 'JAWNY' }] },
    'JAWNY'
  );
  assert.equal(b.tracks.length, 1);
});

test('payload parser returns empty (not throws) on failure/null payloads', () => {
  const { normalizeArtistReleasesPayload } = loadHelpers();
  for (const bad of [null, undefined, { success: false, error: 'NOT_PORTED' }, 'nope', 42]) {
    const parsed = normalizeArtistReleasesPayload(bad, 'JAWNY');
    assert.equal(parsed.tracks.length, 0);
    assert.equal(parsed.albums.length, 0);
    assert.equal(parsed.name, 'JAWNY');
  }
});

test('stub {success:false} response + library Honeypie shows the track, not the empty message', () => {
  const { collectLocalArtistTracks, normalizeArtistReleasesPayload } = loadHelpers();
  // Exact shape the unrouted sub-endpoints returned live (server fallback):
  const stub = { success: false, error: 'NOT_PORTED: /api/artist/tracks' };
  const parsed = normalizeArtistReleasesPayload(stub, 'JAWNY');
  assert.equal(parsed.tracks.length, 0);
  assert.equal(parsed.albums.length, 0);
  // Library containing the playing track (live-data audit fixture):
  const libraryHoneypie = {
    id: '_pwPm_VHWHU',
    title: 'Honeypie',
    artist: 'JAWNY',
    album: 'Teen Summer',
    duration: 199,
    thumbnail: 'https://i.ytimg.com/vi/_pwPm_VHWHU/hqdefault.jpg',
    platform: 'youtube',
  };
  const fallback = collectLocalArtistTracks('JAWNY', {
    favorites: [libraryHoneypie],
    history: [libraryHoneypie],
  });
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].id, '_pwPm_VHWHU');
  // Page decision: empty message only when BOTH external and local are empty.
  const showEmptyMessage = parsed.tracks.length === 0 && parsed.albums.length === 0 && fallback.length === 0;
  assert.equal(showEmptyMessage, false);
});

test('openArtistProfile calls the routed canonical /api/artist endpoint and falls back locally', () => {
  const from = artistSource.indexOf('async function openArtistProfile');
  assert.ok(from >= 0, 'openArtistProfile not found');
  const to = artistSource.indexOf('var btnArtistBioMore', from);
  const body = artistSource.slice(from, to > from ? to : from + 12000);
  // The old code only called /api/artist/meta|albums|tracks|similar, none of
  // which are routed in server.rs, so every call returned success:false.
  assert.ok(body.includes('/api/artist?'), 'openArtistProfile must call canonical /api/artist? endpoint');
  assert.ok(body.includes('collectLocalArtistTracks'), 'openArtistProfile must use local fallback');
});
