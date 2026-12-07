// Regression tests for "songs added to playlists disappear after reboot".
//
// Root cause (verified in code + live data audit): since the v0.8.1 port,
// storage-shim.js backs localStorage with IndexedDB only and sets
// __riffStorageDaemonAttached, so the proven storage.json disk daemon in
// state.js never runs and storage.json goes stale (live mtime frozen at
// 2026-12-03). Post-12-03 playlist additions then exist only in WebView2
// IndexedDB; any boot where IDB open fails (shim catch at
// storage-shim.js:317-321 still sets __riffStorageDaemonAttached=true,
// blocking the state.js daemon at state.js:5) or the WebView profile is
// reset loses them, and the stale storage.json wins the next migration.
//
// These tests run the real storage-shim.js in a vm with a fake IndexedDB
// whose backing Map survives a simulated restart (unless wiped), and a fake
// electronAPI capturing every storageSaveBatch/storageSaveSync call — i.e.
// exactly what would land in %LOCALAPPDATA%\Riff Rust\storage.json.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const shimSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'modules', 'storage-shim.js'), 'utf8');
const electronShimSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'electron-shim.js'), 'utf8');
const uiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'modules', 'ui.js'), 'utf8');

function makeFakeIndexedDB(backing, { failOpen = false } = {}) {
  function makeRequest(result) {
    return { result, error: null, onsuccess: null, onerror: null, onblocked: null, onupgradeneeded: null };
  }
  function makeDb() {
    return {
      objectStoreNames: {
        contains(name) { return backing.has('__store__:' + name); }
      },
      transaction() {
        const tx = { oncomplete: null, onerror: null, onabort: null };
        tx.objectStore = () => ({
          getAllKeys() {
            const req = makeRequest([...backing.keys()].filter(k => !k.startsWith('__store__:')).sort());
            queueMicrotask(() => { if (req.onsuccess) req.onsuccess(); });
            return req;
          },
          getAll() {
            const keys = [...backing.keys()].filter(k => !k.startsWith('__store__:')).sort();
            const req = makeRequest(keys.map(k => backing.get(k)));
            queueMicrotask(() => { if (req.onsuccess) req.onsuccess(); });
            return req;
          },
          put(value, key) {
            backing.set(String(key), String(value));
            const req = makeRequest(undefined);
            queueMicrotask(() => { if (req.onsuccess) req.onsuccess(); });
            return req;
          },
          delete(key) { backing.delete(String(key)); },
          clear() {
            for (const k of [...backing.keys()]) if (!k.startsWith('__store__:')) backing.delete(k);
          }
        });
        setImmediate(() => { if (tx.oncomplete) tx.oncomplete(); });
        return tx;
      }
    };
  }
  return {
    open() {
      const req = makeRequest(null);
      queueMicrotask(() => {
        if (failOpen) {
          req.error = new Error('IndexedDB open failed (simulated)');
          if (req.onerror) req.onerror();
          return;
        }
        const db = makeDb();
        req.result = db;
        if (!backing.has('__store__:kv')) {
          backing.set('__store__:kv', '1');
          if (req.onupgradeneeded) req.onupgradeneeded();
        }
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    }
  };
}

function makeNativeStorage(initial) {
  const m = new Map(Object.entries(initial || {}));
  return {
    _map: m,
    get length() { return m.size; },
    key(i) { const ks = [...m.keys()]; return i >= 0 && i < ks.length ? ks[i] : null; },
    getItem(k) { k = String(k); return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); },
    clear() { m.clear(); }
  };
}

function tick() { return new Promise(r => setImmediate(r)); }
async function settle() { for (let i = 0; i < 6; i++) await tick(); }

async function bootSession({ idbBacking, bootStorage, nativeInit, failIdb }) {
  const storageJsonCalls = [];
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.console = console;
  sandbox.queueMicrotask = queueMicrotask;
  sandbox.setTimeout = setTimeout;
  sandbox.clearTimeout = clearTimeout;
  sandbox.setImmediate = setImmediate;
  sandbox.indexedDB = makeFakeIndexedDB(idbBacking, { failOpen: !!failIdb });
  sandbox.localStorage = makeNativeStorage(nativeInit);
  const listeners = {};
  sandbox.addEventListener = (name, cb) => { (listeners[name] = listeners[name] || []).push(cb); };
  sandbox.document = { addEventListener() {}, visibilityState: 'visible' };
  sandbox.navigator = { userAgent: 'node-test' };
  const capture = (data) => {
    storageJsonCalls.push(JSON.parse(JSON.stringify(data || {})));
    return Promise.resolve(true);
  };
  sandbox.electronAPI = {
    readLegacyStorageJson: async () => JSON.parse(JSON.stringify(bootStorage || {})),
    storageSaveBatch: capture,
    storageSaveSync: capture
  };
  vm.createContext(sandbox);
  vm.runInContext(shimSrc, sandbox, { filename: 'storage-shim.js' });
  const ok = await sandbox.initStorageShim();
  await settle();
  return {
    sandbox, ok, storageJsonCalls,
    lastStorageJson() { return storageJsonCalls.length ? storageJsonCalls[storageJsonCalls.length - 1] : {}; },
    playlists() {
      const raw = sandbox.localStorage.getItem('devsize_playlists');
      return raw == null ? null : JSON.parse(raw);
    }
  };
}

const TRACK_A = { id: 'aaaaaaaaaaa', title: 'Song A', artist: 'Artist A', duration: 200 };
const TRACK_B = { id: 'bbbbbbbbbbb', title: 'Song B', artist: 'Artist B', duration: 210 };

test('add track to playlist -> restart with wiped IndexedDB -> still present via storage.json mirror', async () => {
  const backing = new Map();
  const s1 = await bootSession({ idbBacking: backing, bootStorage: {} });
  assert.equal(s1.ok, true, 'session 1 shim should init');

  // The exact write addTracksToPlaylistWithDuplicateCheck performs (library.js:5234).
  s1.sandbox.localStorage.setItem('devsize_playlists', JSON.stringify([
    { id: 'pl_mix', name: 'Mix', tracks: [TRACK_A] }
  ]));
  s1.sandbox.flushSync();
  await settle();

  // storage.json must have been written through during session 1; before the
  // fix the shim never calls storageSaveBatch and storage.json stays stale.
  const disk = s1.lastStorageJson();
  assert.ok(
    typeof disk.devsize_playlists === 'string' && disk.devsize_playlists.includes('Song A'),
    'storage.json mirror must contain the added track, got calls=' + s1.storageJsonCalls.length
  );

  // Simulated reboot after a WebView profile reset: IndexedDB empty, boot
  // snapshot is whatever storage.json held at shutdown.
  const s2 = await bootSession({ idbBacking: new Map(), bootStorage: disk });
  assert.equal(s2.ok, true, 'session 2 shim should init');
  const pls = s2.playlists();
  assert.ok(Array.isArray(pls), 'playlists must survive restart, got ' + JSON.stringify(pls));
  assert.equal(pls.length, 1);
  assert.equal(pls[0].tracks.length, 1);
  assert.equal(pls[0].tracks[0].title, 'Song A');
});

test('playlist created -> restart (IndexedDB intact) -> still present', async () => {
  const backing = new Map();
  const s1 = await bootSession({ idbBacking: backing, bootStorage: {} });
  s1.sandbox.localStorage.setItem('devsize_playlists', JSON.stringify([
    { id: 'pl_new', name: 'Fresh', tracks: [] }
  ]));
  s1.sandbox.flushSync();
  await settle();

  // Normal reboot: same IndexedDB backing, boot snapshot from storage.json.
  const s2 = await bootSession({ idbBacking: backing, bootStorage: s1.lastStorageJson() });
  assert.equal(s2.ok, true);
  const pls = s2.playlists();
  assert.ok(Array.isArray(pls) && pls.length === 1 && pls[0].name === 'Fresh',
    'created playlist must survive restart, got ' + JSON.stringify(pls));
});

test('removing one track does not wipe other playlists or favorites', async () => {
  const backing = new Map();
  const s1 = await bootSession({ idbBacking: backing, bootStorage: {} });
  const ls = s1.sandbox.localStorage;
  ls.setItem('devsize_favorites', JSON.stringify([TRACK_B]));
  ls.setItem('devsize_playlists', JSON.stringify([
    { id: 'pl_a', name: 'A', tracks: [TRACK_A, TRACK_B] },
    { id: 'pl_b', name: 'B', tracks: [TRACK_B] }
  ]));
  s1.sandbox.flushSync();
  await settle();

  // Remove TRACK_A from playlist A only.
  ls.setItem('devsize_playlists', JSON.stringify([
    { id: 'pl_a', name: 'A', tracks: [TRACK_B] },
    { id: 'pl_b', name: 'B', tracks: [TRACK_B] }
  ]));
  s1.sandbox.flushSync();
  await settle();

  const disk = s1.lastStorageJson();
  assert.ok(typeof disk.devsize_playlists === 'string', 'storage.json mirror must be written');
  assert.ok(typeof disk.devsize_favorites === 'string' && disk.devsize_favorites.includes('Song B'),
    'favorites must survive in the storage.json mirror');

  const s2 = await bootSession({ idbBacking: new Map(), bootStorage: disk });
  const pls = s2.playlists();
  assert.ok(Array.isArray(pls) && pls.length === 2, 'both playlists must survive, got ' + JSON.stringify(pls));
  const plA = pls.find(p => p.id === 'pl_a');
  const plB = pls.find(p => p.id === 'pl_b');
  assert.equal(plA.tracks.length, 1, 'removed track stays removed');
  assert.equal(plA.tracks[0].title, 'Song B');
  assert.equal(plB.tracks.length, 1, 'other playlist untouched');
  assert.ok(s2.sandbox.localStorage.getItem('devsize_favorites').includes('Song B'));
});

test('IndexedDB failure must not poison the storage.json disk-daemon fallback', async () => {
  // state.js:5 refuses to attach its storage.json-backed daemon when
  // __riffStorageDaemonAttached is already true. If the IDB shim fails to
  // open but still sets that flag, the whole session is stranded on stale
  // native WebView2 localStorage and IDB-era additions vanish.
  const s = await bootSession({ idbBacking: new Map(), bootStorage: {}, failIdb: true });
  assert.equal(s.ok, false, 'init reports failure when IDB is unavailable');
  assert.notEqual(s.sandbox.__riffIdbShimActive, true, 'IDB shim must not claim active on failure');
  assert.notEqual(s.sandbox.__riffStorageDaemonAttached, true,
    'failed IDB init must leave __riffStorageDaemonAttached false so state.js daemon can attach');
});

test('migration: existing storage.json playlists are preserved, not orphaned', async () => {
  const boot = {
    devsize_playlists: JSON.stringify([
      { id: 'pl_bleuh', name: 'Bleuh', tracks: [TRACK_A] },
      { id: 'pl_oh', name: 'Oh', tracks: [TRACK_A, TRACK_B] }
    ])
  };
  const s = await bootSession({ idbBacking: new Map(), bootStorage: boot });
  assert.equal(s.ok, true);
  const pls = s.playlists();
  assert.ok(Array.isArray(pls) && pls.length === 2, 'storage.json playlists must migrate into IDB store');
});

test('migration precedence: newer IndexedDB playlists beat stale storage.json values', async () => {
  // IDB already holds post-12-03 data (MIGRATION_KEY present in an older
  // shape is simulated by a backing that has values but the merge must still
  // prefer the populated IDB value over a stale disk value when both exist
  // and IDB was the active store). We simulate the re-migration path: IDB
  // backing has values, no __store__ gate issue — shim only merges when
  // MIGRATION_KEY is absent, so seed values without the migration key.
  const backing = new Map();
  backing.set('devsize_playlists', JSON.stringify([
    { id: 'pl_newer', name: 'Newer', tracks: [TRACK_A, TRACK_B] }
  ]));
  const boot = {
    devsize_playlists: JSON.stringify([
      { id: 'pl_stale', name: 'Stale', tracks: [TRACK_A] }
    ])
  };
  const s = await bootSession({ idbBacking: backing, bootStorage: boot });
  assert.equal(s.ok, true);
  const pls = s.playlists();
  assert.ok(Array.isArray(pls) && pls.length === 1 && pls[0].id === 'pl_newer',
    'populated IDB value must win over stale storage.json, got ' + JSON.stringify(pls));
});

test('electron-shim storage saves return the invoke promise so flushes can be awaited', () => {
  assert.ok(
    electronShimSrc.includes("storageSaveSync: (data) => invoke('storage_save_batch', { data })"),
    'storageSaveSync must return the invoke promise'
  );
  assert.ok(
    electronShimSrc.includes("storageSaveBatch: (data) => invoke('storage_save_batch', { data })"),
    'storageSaveBatch must return the invoke promise'
  );
});

test('ui.js playlist load merges boot storage.json so an empty local copy cannot clobber saved playlists', () => {
  assert.ok(uiSrc.includes('loadPlaylistsWithBootMerge'),
    'ui.js must merge localStorage playlists with the boot storage.json snapshot on load');
  assert.ok(uiSrc.includes("storageInitSync"),
    'ui.js merge must read the boot storage snapshot via storageInitSync');
  assert.ok(uiSrc.includes('playlists: loadPlaylistsWithBootMerge()'),
    'state.playlists must be initialized from the merged load');
});
