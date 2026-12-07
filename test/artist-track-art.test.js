const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const discovery = fs.readFileSync(path.join(root, 'src-tauri', 'src', 'discovery.rs'), 'utf8');
const artistSource = fs.readFileSync(path.join(root, 'src', 'renderer', 'modules', 'artist.js'), 'utf8');
const uiSource = fs.readFileSync(path.join(root, 'src', 'renderer', 'modules', 'ui.js'), 'utf8');

function sliceBetween(source, startMarker, endMarker) {
  const from = source.indexOf(startMarker);
  assert.ok(from >= 0, `marker not found: ${startMarker}`);
  const to = endMarker ? source.indexOf(endMarker, from) : source.length;
  assert.ok(to > from, `end marker not found after: ${startMarker}`);
  return source.slice(from, to);
}

// --- Rust: discovery.rs -------------------------------------------------

test('artist() top-tracks shaping reads the nested Deezer album cover', () => {
  const artistFn = sliceBetween(discovery, 'pub async fn artist(', '#[cfg(test)]');
  // Deezer top-track items nest art under item.album.* — reading
  // item.cover_big at top level yields "" (Weezer Buddy Holly rows).
  assert.ok(
    artistFn.includes('deezer_cover_url(item)') || artistFn.includes('deezer_track_cover(item)'),
    'artist() top-tracks must resolve cover via the nested-album helper'
  );
  assert.ok(
    !/item\s*\.\s*get\("cover_big"\)/.test(artistFn),
    'artist() must not read cover_big at the top level of a Deezer track item'
  );
});

test('deezer cover helper checks nested album keys in big/xl/medium/small/cover order', () => {
  const helper = sliceBetween(discovery, 'fn deezer_cover_url', '\nfn ');
  assert.ok(helper.includes('get("album")'), 'helper must read the nested album object first');
  const keys = ['cover_big', 'cover_xl', 'cover_medium', 'cover_small', '"cover"'];
  let last = -1;
  for (const key of keys) {
    const idx = helper.indexOf(key);
    assert.ok(idx > last, `helper must check ${key} after the previous keys, in order`);
    last = idx;
  }
});

test('all Deezer track shapers use the nested-album cover helper', () => {
  const uses = discovery.split('deezer_cover_url(').length - 1;
  // related-artist top tracks, hot picks (&item), artist top tracks, artist albums
  assert.ok(uses >= 4, `expected >=4 deezer_cover_url(...) call sites, got ${uses}`);
  assert.ok(
    !discovery.includes('.get("cover_big")'),
    'no shaper may read cover_big at the top level of a Deezer item outside the helper'
  );
});

test('json_track sets BOTH thumbnail and cover from its cover param', () => {
  const fn = sliceBetween(discovery, 'fn json_track(', '\nfn ');
  assert.ok(fn.includes('map.insert("thumbnail".to_string(), json!(thumbnail.clone()))'));
  assert.ok(fn.includes('map.insert("cover".to_string(), json!(thumbnail))'));
});

// --- artist.js: static contract -----------------------------------------

test('applyArtistTracksSection (Popular + All tracks) hydrates art via the shared chain', () => {
  const body = sliceBetween(artistSource, 'function applyArtistTracksSection(', 'function applyArtistSimilarSection(');
  const helpers = sliceBetween(artistSource, '// === artist-fallback-helpers-start ===', '// === artist-fallback-helpers-end ===');
  assert.ok(helpers.includes('window.getTrackThumbCandidates'), 'track-art hydration must consult window.getTrackThumbCandidates');
  assert.ok(helpers.includes('window.getTrackThumbUrl'), 'track-art hydration must consult getTrackThumbUrl (guarded)');
  assert.ok(body.includes('hydrateArtistTrackArt'), 'applyArtistTracksSection must hydrate each track before rendering');
  // Popular rows and All-tracks rows both go through createTrackRow/renderTracks.
  assert.ok(body.includes('renderArtistPopularTracks'), 'popular section must be rendered');
  assert.ok(body.includes("renderTracks(allTracksList"), 'all-tracks section must be rendered');
});

test('renderArtistPopularTracks hydrates each row before createTrackRow', () => {
  const body = sliceBetween(artistSource, 'function renderArtistPopularTracks(', 'function applyArtistHeroMeta(');
  assert.ok(body.includes('hydrateArtistTrackArt'), 'popular rows must be hydrated from the candidate chain');
  assert.ok(body.includes('createTrackRow'), 'popular rows must render via createTrackRow');
});

test('createTrackRow (ui.js) carries the candidate chain on its img', () => {
  const body = sliceBetween(uiSource, 'function createTrackRow(', 'function renderTracks(');
  assert.ok(body.includes('getTrackThumbCandidates'), 'row thumb must come from the shared candidates');
  assert.ok(body.includes('data-cover-candidates'), 'row img must carry data-cover-candidates');
  assert.ok(body.includes('data-cover-fail="hide"'), 'row img must hide only after the chain is exhausted');
});

// --- artist.js: behavioral (vm over the fallback-helpers section) --------
const HELP_START = '// === artist-fallback-helpers-start ===';
const HELP_END = '// === artist-fallback-helpers-end ===';

function loadHelpers(extraGlobals) {
  const from = artistSource.indexOf(HELP_START);
  const to = artistSource.indexOf(HELP_END, from);
  assert.ok(from >= 0 && to > from, 'artist fallback helpers section not found');
  const context = vm.createContext(Object.assign({ console }, extraGlobals || {}));
  vm.runInContext(artistSource.slice(from, to), context, { filename: 'artist-fallback-helpers.js' });
  const get = (name) => vm.runInContext(name, context);
  const getOpt = (name) => vm.runInContext(`typeof ${name} === 'function' ? ${name} : null`, context);
  return {
    normalizeArtistReleasesPayload: get('normalizeArtistReleasesPayload'),
    hydrateArtistTrackArt: getOpt('hydrateArtistTrackArt'),
    artistTrackCoverUrl: getOpt('artistTrackCoverUrl'),
  };
}

test('behavioral: normalize picks nested album.cover_big when thumbnail/cover are empty', () => {
  const { normalizeArtistReleasesPayload } = loadHelpers();
  const parsed = normalizeArtistReleasesPayload({
    success: true,
    artist: {
      name: 'Weezer',
      tracks: [
        {
          id: 'dz-2544628', title: 'Island In The Sun', artist: 'Weezer',
          thumbnail: '', cover: '',
          album: { title: 'Weezer (Green Album)', cover_big: 'https://img/big.jpg', cover_medium: 'https://img/med.jpg' },
          duration: 202, platform: 'youtube',
        },
      ],
      albums: [],
    },
  }, 'Weezer');
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].thumbnail, 'https://img/big.jpg');
  assert.equal(parsed.tracks[0].cover, 'https://img/big.jpg');
});

test('behavioral: normalize falls back to nested album.cover_xl when cover_big is absent', () => {
  const { normalizeArtistReleasesPayload } = loadHelpers();
  const parsed = normalizeArtistReleasesPayload({
    success: true,
    artist: {
      name: 'JAWNY',
      tracks: [
        {
          id: 'dz-1114455122', title: 'Honeypie', artist: 'JAWNY',
          thumbnail: '', cover: '',
          album: { cover_xl: 'https://img/xl.jpg', cover_medium: 'https://img/med.jpg' },
          duration: 199, platform: 'youtube',
        },
      ],
      albums: [],
    },
  }, 'JAWNY');
  assert.equal(parsed.tracks[0].thumbnail, 'https://img/xl.jpg');
  assert.equal(parsed.tracks[0].cover, 'https://img/xl.jpg');
});

test('behavioral: hydrate uses window.getTrackThumbCandidates first, then getTrackThumbUrl', () => {
  // Chain-only stub: candidates win over every plain field.
  const withChain = loadHelpers({
    window: {
      getTrackThumbCandidates: (t) => [t.image, t.thumbnail].filter(Boolean),
      getTrackThumbUrl: () => 'https://img/proxied.jpg',
    },
  });
  assert.ok(withChain.hydrateArtistTrackArt, 'hydrateArtistTrackArt helper must exist');
  const viaChain = { title: 'X', artist: 'Weezer', image: 'https://img/chain.jpg', thumbnail: '', cover: '' };
  withChain.hydrateArtistTrackArt(viaChain);
  assert.equal(viaChain.thumbnail, 'https://img/chain.jpg');
  assert.equal(viaChain.cover, 'https://img/chain.jpg');

  // No candidates, but getTrackThumbUrl knows a URL: use it (guarded style).
  const withUrlOnly = loadHelpers({
    window: {
      getTrackThumbCandidates: () => [],
      getTrackThumbUrl: () => 'https://img/proxied.jpg',
    },
  });
  const viaUrl = { title: 'Y', artist: 'Weezer', thumbnail: '', cover: '' };
  withUrlOnly.hydrateArtistTrackArt(viaUrl);
  assert.equal(viaUrl.thumbnail, 'https://img/proxied.jpg');
  assert.equal(viaUrl.cover, 'https://img/proxied.jpg');
});

test('behavioral: hydrate leaves art empty when the whole chain is empty (placeholder case)', () => {
  const { hydrateArtistTrackArt, artistTrackCoverUrl } = loadHelpers({
    window: { getTrackThumbCandidates: () => [], getTrackThumbUrl: () => '' },
  });
  assert.ok(hydrateArtistTrackArt && artistTrackCoverUrl, 'art helpers must exist');
  const bare = { title: 'NoArt', artist: 'Weezer', thumbnail: '', cover: '' };
  assert.equal(artistTrackCoverUrl(bare), '');
  hydrateArtistTrackArt(bare);
  assert.equal(bare.thumbnail, '');
  assert.equal(bare.cover, '');
});

test('behavioral: normalize hydrates via the window candidate chain (image-only track)', () => {
  const { normalizeArtistReleasesPayload } = loadHelpers({
    window: {
      getTrackThumbCandidates: (t) => [t.image, t.thumbnail, t.cover].filter(Boolean),
      getTrackThumbUrl: () => '',
    },
  });
  const parsed = normalizeArtistReleasesPayload({
    success: true,
    artist: {
      name: 'Weezer',
      tracks: [{ id: 'dz-9', title: 'Buddy Holly', artist: 'Weezer', image: 'https://img/bh.jpg', duration: 158 }],
      albums: [],
    },
  }, 'Weezer');
  assert.equal(parsed.tracks[0].thumbnail, 'https://img/bh.jpg');
  assert.equal(parsed.tracks[0].cover, 'https://img/bh.jpg');
});
