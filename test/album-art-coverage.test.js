const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const librarySource = fs.readFileSync(path.join(root, 'src', 'renderer', 'modules', 'library.js'), 'utf8');
const uiSource = fs.readFileSync(path.join(root, 'src', 'renderer', 'modules', 'ui.js'), 'utf8');

const YT_ID = 'dQw4w9WgXcQ';
const YT_THUMB = `https://i.ytimg.com/vi/${YT_ID}/hqdefault.jpg`;
const YT_MQ = `https://i.ytimg.com/vi/${YT_ID}/mqdefault.jpg`;

function librarySection(start, end) {
  const from = librarySource.indexOf(start);
  const to = librarySource.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Could not isolate ${start}`);
  return librarySource.slice(from, to);
}

// Load the thumb-helper block from library.js in a vm sandbox, the same way
// album-art-fallback.test.js does. `state`/`window` stubs are supplied so
// local-thumbnail / asset-url derivation can be exercised.
function loadHelpers(extra) {
  const context = {
    getTrackArt: () => ({}),
    console,
    state: { serverPort: 38472 },
    window: {
      electronAPI: {
        toAssetUrl: (p) => 'asset://' + String(p).replace(/\\/g, '/'),
      },
    },
    ...(extra || {}),
  };
  context.window.window = context.window;
  vm.createContext(context);
  const source = librarySection('function proxiedThumb(src)', 'function renderPlaylistCover(');
  vm.runInContext(source, context, { filename: 'library-thumb-helpers.js' });
  return {
    getTrackThumbUrl: vm.runInContext('getTrackThumbUrl', context),
    getTrackThumbCandidates: vm.runInContext('getTrackThumbCandidates', context),
    getAlbumCoverCandidates: vm.runInContext('getAlbumCoverCandidates', context),
    coverImgError: vm.runInContext('coverImgError', context),
    coverCandidatesAttr: vm.runInContext('coverCandidatesAttr', context),
  };
}

test('library.json riff-<id>-mp3 shape (no thumb fields at all) yields YouTube thumb + fallbacks', () => {
  const { getTrackThumbUrl, getTrackThumbCandidates } = loadHelpers();
  const t = {
    id: `riff-${YT_ID}-mp3`,
    cleanId: `riff-${YT_ID}-mp3`,
    platform: 'local',
    isLocal: true,
    title: 'Honeypie',
    artist: 'Someone',
    album: 'Some Album',
    file: 'riff-' + YT_ID + '-mp3.mp3',
    ext: 'mp3',
    name: 'Honeypie',
    duration: 180,
  };
  assert.equal(getTrackThumbUrl(t), YT_THUMB);
  const cands = getTrackThumbCandidates(t);
  assert.ok(cands.includes(YT_THUMB), JSON.stringify(cands));
  assert.ok(cands.includes(YT_MQ), JSON.stringify(cands));
});

test('dz- Deezer track with empty-string art fields does not fabricate a YouTube thumb', () => {
  const { getTrackThumbUrl, getTrackThumbCandidates } = loadHelpers();
  const t = {
    id: 'dz-1842063887',
    title: 'strawberry chainsaw',
    artist: 'Someone',
    album: '',
    thumbnail: '',
    cover: '',
    platform: 'deezer',
  };
  assert.equal(getTrackThumbUrl(t), '');
  assert.deepEqual([...getTrackThumbCandidates(t)], []);
});

test('empty-string thumbnail/cover fall through to the derived YouTube thumb', () => {
  const { getTrackThumbUrl } = loadHelpers();
  assert.equal(getTrackThumbUrl({ id: YT_ID, thumbnail: '', cover: '' }), YT_THUMB);
});

test('a present-but-dead thumbnail keeps first place but YouTube fallbacks follow it', () => {
  const { getTrackThumbCandidates } = loadHelpers();
  const dead = `https://i.ytimg.com/vi/${YT_ID}/maxresdefault.jpg`;
  const cands = getTrackThumbCandidates({ id: `riff-${YT_ID}-mp3`, thumbnail: dead, cover: dead });
  assert.equal(cands[0], dead);
  assert.equal(cands[1], YT_THUMB);
  assert.ok(cands.includes(YT_MQ), JSON.stringify(cands));
});

test('thumbnail aliases beyond thumbnail/cover are honoured', () => {
  const { getTrackThumbUrl } = loadHelpers();
  assert.equal(getTrackThumbUrl({ id: 'x1', coverUrl: 'https://e.com/a.jpg' }), 'https://e.com/a.jpg');
  assert.equal(getTrackThumbUrl({ id: 'x2', imageUrl: 'https://e.com/b.jpg' }), 'https://e.com/b.jpg');
  assert.equal(getTrackThumbUrl({ id: 'x3', thumb: 'https://e.com/c.jpg' }), 'https://e.com/c.jpg');
  assert.equal(getTrackThumbUrl({ id: 'x4', artwork: 'https://e.com/d.jpg' }), 'https://e.com/d.jpg');
  assert.equal(getTrackThumbUrl({ id: 'x5', artwork: { url: 'https://e.com/e.jpg' } }), 'https://e.com/e.jpg');
});

test('thumbnails array (strings or {url} objects) contributes candidates', () => {
  const { getTrackThumbCandidates } = loadHelpers();
  const cands = getTrackThumbCandidates({
    id: 'dz-999',
    thumbnails: [{ url: 'https://e.com/small.jpg' }, { url: 'https://e.com/big.jpg' }],
  });
  assert.ok(cands.includes('https://e.com/big.jpg'), JSON.stringify(cands));
  assert.ok(cands.includes('https://e.com/small.jpg'), JSON.stringify(cands));
});

test('YouTube id is found in youtubeId/video_id fields and underscore-separated ids', () => {
  const { getTrackThumbUrl } = loadHelpers();
  assert.equal(getTrackThumbUrl({ youtubeId: YT_ID }), YT_THUMB);
  assert.equal(getTrackThumbUrl({ video_id: YT_ID }), YT_THUMB);
  assert.equal(getTrackThumbUrl({ id: `riff_${YT_ID}_mp3` }), YT_THUMB);
  assert.equal(getTrackThumbUrl({ id: `yt:${YT_ID}` }), YT_THUMB);
});

test('rescanned local track coverPath (raw windows path) becomes an asset candidate', () => {
  const { getTrackThumbCandidates } = loadHelpers();
  const cands = getTrackThumbCandidates({
    id: 'local_ab12cd34ef56',
    platform: 'local',
    isLocal: true,
    path: 'C:\\Music\\song.mp3',
    coverPath: 'C:\\Riff\\covers\\local_ab12cd34ef56.jpg',
  });
  assert.ok(
    cands.some((c) => c.includes('local_ab12cd34ef56.jpg')),
    JSON.stringify(cands)
  );
});

test('local platform track without fields gets the local-thumbnail endpoint as a later candidate', () => {
  const { getTrackThumbCandidates } = loadHelpers();
  const cands = getTrackThumbCandidates({
    id: 'local_ab12cd34ef56',
    platform: 'local',
    isLocal: true,
    title: 'Embedded art song',
    artist: 'Someone',
    album: 'Alb',
  });
  assert.ok(
    cands.some((c) => c.includes('/api/local-thumbnail?id=local_ab12cd34ef56')),
    JSON.stringify(cands)
  );
  // Bare local_ id with no local markers must stay art-less (existing contract).
  assert.deepEqual([...getTrackThumbCandidates({ id: 'local_ab12cd34ef56' })], []);
});

test('album candidates scan past a coverless first track to a derivable later track', () => {
  const { getAlbumCoverCandidates } = loadHelpers();
  const alb = {
    title: 'Alb',
    cover: '',
    tracks: [
      { id: 'dz-111', thumbnail: '', cover: '', title: 'one' },
      { id: `riff-${YT_ID}-mp3`, title: 'two' },
    ],
  };
  const cands = getAlbumCoverCandidates(alb);
  assert.equal(cands[0], YT_THUMB);
});

test('album candidates honour cover arrays and thumbnail fields on the album object', () => {
  const { getAlbumCoverCandidates } = loadHelpers();
  assert.deepEqual(
    [...getAlbumCoverCandidates({ title: 'A', cover: ['https://e.com/1.jpg', 'https://e.com/2.jpg'] })].slice(0, 2),
    ['https://e.com/1.jpg', 'https://e.com/2.jpg']
  );
  assert.ok(
    getAlbumCoverCandidates({ title: 'B', thumbnail: 'https://e.com/t.jpg' }).includes('https://e.com/t.jpg')
  );
  assert.ok(
    getAlbumCoverCandidates({ title: 'C', thumbnails: [{ url: 'https://e.com/th.jpg' }] }).includes('https://e.com/th.jpg')
  );
});

test('coverImgError walks the candidate list then applies the fail action once', () => {
  const { coverImgError, coverCandidatesAttr } = loadHelpers();
  const img = {
    dataset: {
      coverCandidates: coverCandidatesAttr(['https://e.com/dead.jpg', YT_THUMB, YT_MQ]),
      coverIdx: '0',
      coverFail: 'hide',
    },
    style: {},
    src: 'https://e.com/dead.jpg',
    removed: false,
    remove() { this.removed = true; },
  };
  coverImgError(img);
  assert.equal(img.src, YT_THUMB);
  coverImgError(img);
  assert.equal(img.src, YT_MQ);
  coverImgError(img);
  assert.equal(img.style.display, 'none');
  // Exhausted: further errors are no-ops (no loop, no src churn).
  coverImgError(img);
  assert.equal(img.src, YT_MQ);
  assert.equal(img.dataset.coverDone, '1');
});

test('coverImgError with fail=remove removes the img when candidates are exhausted', () => {
  const { coverImgError, coverCandidatesAttr } = loadHelpers();
  const img = {
    dataset: {
      coverCandidates: coverCandidatesAttr(['https://e.com/dead.jpg']),
      coverIdx: '0',
      coverFail: 'remove',
    },
    style: {},
    src: 'https://e.com/dead.jpg',
    removed: false,
    remove() { this.removed = true; },
  };
  coverImgError(img);
  assert.equal(img.removed, true);
});

test('ui.js coverCandidates delegates to the shared library candidate chain', () => {
  const from = uiSource.indexOf('function coverCandidates(track)');
  const to = uiSource.indexOf('function coverCandidatesFromTracks', from);
  assert.ok(from >= 0 && to > from, 'coverCandidates not found in ui.js');
  const body = uiSource.slice(from, to);
  assert.ok(body.includes('getTrackThumbCandidates'), 'ui coverCandidates must delegate to getTrackThumbCandidates');
});

test('library local-albums builder derives art via getTrackThumbUrl, not cover/thumbnail fields only', () => {
  const from = librarySource.indexOf('const albumMap = new Map()');
  const to = librarySource.indexOf('localAlbumsRow.innerHTML', from);
  assert.ok(from >= 0 && to > from, 'local album builder not found');
  const body = librarySource.slice(from, to);
  assert.ok(body.includes('getTrackThumbUrl'), 'local album builder must use getTrackThumbUrl');
});

test('inline track-row thumbs in ui.js carry a candidate chain instead of hide-on-first-error', () => {
  assert.ok(
    uiSource.includes('data-cover-candidates'),
    'ui.js inline cover imgs must carry data-cover-candidates for the shared onerror chain'
  );
  assert.ok(
    librarySource.includes('data-cover-candidates'),
    'library.js inline cover imgs must carry data-cover-candidates for the shared onerror chain'
  );
});
