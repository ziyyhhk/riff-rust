const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rendererRoot = path.join(__dirname, '..', 'src', 'renderer');
const shimSource = fs.readFileSync(path.join(rendererRoot, 'electron-shim.js'), 'utf8');
const librarySource = fs.readFileSync(path.join(rendererRoot, 'modules', 'library.js'), 'utf8');

function loadLocalPicker(method) {
  const selected = method === 'pickLocalFolder' ? 'C:\\Music' : 'C:\\Music\\song.mp3';
  const metadata = [{
    id: 'local_song',
    title: 'Song',
    artist: 'Artist',
    album: 'Album',
    duration: 12,
    path: 'C:\\Music\\song.mp3',
    filePath: 'C:\\Music\\song.mp3',
    coverPath: 'C:\\Covers\\song.jpg',
    platform: 'local',
    source: 'local',
    isLocal: true
  }];
  const window = {
    __RIFF_BOOT__: { token: '', port: 38472, storage: {} },
    __TAURI__: {
      core: {
        convertFileSrc: value => `asset:${value}`,
        invoke: async command => command === 'local_file_metadata' ? metadata : null
      }
    },
    __TAURI_INTERNALS__: {
      invoke: async command => command === 'plugin:dialog|open' ? selected : null
    }
  };
  const context = vm.createContext({
    window,
    navigator: { userAgent: 'Windows' },
    localStorage: { getItem: () => null, setItem: () => {} },
    console
  });
  vm.runInContext(shimSource, context, { filename: 'electron-shim.js' });
  return window.electronAPI[method]();
}

for (const method of ['pickLocalFiles', 'pickLocalFolder']) {
  test(`${method} converts metadata URLs with the Tauri core API`, async () => {
    const items = await loadLocalPicker(method);
    assert.equal(items.length, 1);
    assert.equal(items[0].url, 'asset:C:\\Music\\song.mp3');
    assert.equal(items[0].cover, 'asset:C:\\Covers\\song.jpg');
    assert.equal(items[0].thumbnail, 'asset:C:\\Covers\\song.jpg');
  });
}

function librarySection(start, end) {
  const from = librarySource.indexOf(start);
  const to = librarySource.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Could not isolate ${start}`);
  return librarySource.slice(from, to);
}

test('audio import merges Rust library tracks into visible and persisted local state', async () => {
  const existingTrack = {
    id: 'local_existing',
    title: 'Existing track',
    path: 'C:\\Music\\existing.mp3',
    platform: 'local',
    isLocal: true
  };
  const importedItem = {
    id: 'local_imported',
    file: 'local_imported.mp3',
    ext: 'mp3',
    name: 'raw-file-name'
  };
  const storedTrack = {
    ...importedItem,
    title: 'Tagged title',
    artist: 'Tagged artist',
    album: 'Tagged album',
    duration: 123,
    cleanId: importedItem.id,
    platform: 'local',
    isLocal: true,
    addedAt: 1234567890
  };
  const state = {
    serverPort: 38472,
    currentView: 'local',
    localFiles: [existingTrack],
    localTracks: [existingTrack]
  };
  const toasts = [];
  const storage = new Map();
  const localStorage = {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, String(value))
  };
  const window = {
    electronAPI: {
      importAudioFiles: async () => [importedItem]
    }
  };

  class Audio {
    constructor(url) {
      this.url = url;
      this.duration = 0;
      queueMicrotask(() => {
        if (this.onerror) this.onerror();
      });
    }
  }

  const context = vm.createContext({
    window,
    state,
    localStorage,
    safeJson: (key, fallback) => {
      try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
      } catch (_) {
        return fallback;
      }
    },
    fetch: async url => {
      if (url.endsWith('/api/library-add')) {
        return { ok: true, status: 200, json: async () => ({ success: true, added: 1 }) };
      }
      if (url.endsWith('/api/library')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, tracks: [storedTrack], count: 1 })
        };
      }
      throw new Error(`Unexpected request: ${url}`);
    },
    Audio,
    renderLocalView: async () => {},
    renderLocalFiles: () => {},
    showToast: message => toasts.push(message),
    console,
    setTimeout: (callback, delay) => {
      const timer = setTimeout(callback, delay);
      timer.unref();
      return timer;
    },
    clearTimeout
  });
  const functions = [
    librarySection('function mergeLocalFiles(', 'async function addLocalFolder()'),
    librarySection('async function importLocalFiles()', 'function proxiedThumb(src)')
  ].join('\n');
  vm.runInContext(functions, context, { filename: 'library-import.js' });
  await vm.runInContext('importLocalFiles()', context);

  assert.equal(state.localFiles.length, 2, 'existing local files must remain visible');
  const imported = state.localFiles.find(track => track.id === importedItem.id);
  assert.ok(imported, 'the imported Rust library track must be visible immediately');
  assert.equal(imported.title, 'Tagged title');
  assert.strictEqual(state.localTracks, state.localFiles);
  assert.equal(toasts.length, 1, 'import must not show duplicate success notifications');

  for (const key of [
    'riff_local_files',
    'devsize_local_files',
    'riff_local_tracks',
    'devsize_local_tracks'
  ]) {
    const restored = JSON.parse(storage.get(key));
    assert.equal(restored.length, 2, `${key} must preserve existing and imported tracks`);
    assert.equal(
      restored.find(track => track.id === importedItem.id).title,
      'Tagged title',
      `${key} must restore the imported track after restart`
    );
  }
});

test('later imports do not resurrect unrelated removed tracks', async () => {
  const selectedItem = { id: 'local_b', file: 'local_b.mp3', ext: 'mp3' };
  const removedTrack = { id: 'local_a', title: 'Removed A', platform: 'local' };
  const selectedTrack = { id: 'local_b', title: 'Selected B', platform: 'local', isLocal: true };
  const state = { serverPort: 38472, currentView: 'local', localFiles: [], localTracks: [] };
  const storage = new Map([['riff_removed_local_paths', JSON.stringify(['local_a'])]]);
  const localStorage = {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, String(value))
  };
  const window = { electronAPI: { importAudioFiles: async () => [selectedItem] } };

  class Audio {
    constructor() {
      this.duration = 0;
      queueMicrotask(() => { if (this.onerror) this.onerror(); });
    }
  }

  const context = vm.createContext({
    window,
    state,
    localStorage,
    safeJson: (key, fallback) => {
      try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
      } catch (_) {
        return fallback;
      }
    },
    fetch: async url => {
      if (url.endsWith('/api/library-add')) {
        return { ok: true, status: 200, json: async () => ({ success: true, added: 1 }) };
      }
      if (url.endsWith('/api/library')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, tracks: [removedTrack, selectedTrack], count: 2 })
        };
      }
      throw new Error(`Unexpected request: ${url}`);
    },
    Audio,
    renderLocalView: async () => {},
    renderLocalFiles: () => {},
    showToast: () => {},
    console,
    setTimeout: (callback, delay) => {
      const timer = setTimeout(callback, delay);
      timer.unref();
      return timer;
    },
    clearTimeout
  });
  const functions = [
    librarySection('function mergeLocalFiles(', 'async function addLocalFolder()'),
    librarySection('async function importLocalFiles()', 'function proxiedThumb(src)')
  ].join('\n');
  vm.runInContext(functions, context, { filename: 'library-import-removed.js' });
  await vm.runInContext('importLocalFiles()', context);

  assert.deepEqual(state.localFiles.map(track => track.id), ['local_b']);
  assert.deepEqual(
    JSON.parse(storage.get('riff_removed_local_paths')),
    ['local_a'],
    'an unrelated removal blacklist entry must survive later imports'
  );
});
