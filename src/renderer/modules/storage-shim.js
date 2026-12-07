'use strict';

(() => {
  const DB_NAME = 'riff_storage_db';
  const STORE_NAME = 'kv';
  const DB_VERSION = 1;
  const MIGRATION_KEY = '__riff_idb_migrated_v1';

  let initPromise = null;
  let db = null;
  const mem = new Map();
  let pendingOps = [];
  let flushScheduled = false;
  let activeFlushPromise = Promise.resolve();
  // Write-through mirror to storage.json (see flushMirror below). Ready only
  // after a successful init seeded `mem` from IndexedDB + the boot snapshot.
  let mirrorTimer = null;
  let mirrorDirty = false;
  let storageMirrorReady = false;

  function isEmptyDefault(val) {
    if (val === undefined || val === null) return true;
    const s = String(val).trim();
    return s === '' || s === '[]' || s === '{}' || s === 'null';
  }

  function snapshotNativeStorage(nativeStorage) {
    const snap = new Map();
    if (!nativeStorage) return snap;
    try {
      const len = nativeStorage.length;
      for (let i = 0; i < len; i++) {
        const k = nativeStorage.key(i);
        if (k !== null && k !== undefined) {
          const v = nativeStorage.getItem(k);
          if (v !== null && v !== undefined) snap.set(String(k), String(v));
        }
      }
    } catch (_) {}
    return snap;
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      let req;
      try {
        req = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const upgradeDb = req.result;
        if (!upgradeDb.objectStoreNames.contains(STORE_NAME)) {
          upgradeDb.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
  }

  function readAllFromDb(database) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const keysReq = store.getAllKeys();
      const valsReq = store.getAll();
      let keys = [];
      let vals = [];
      keysReq.onsuccess = () => { keys = keysReq.result || []; };
      valsReq.onsuccess = () => { vals = valsReq.result || []; };
      tx.oncomplete = () => {
        const out = new Map();
        for (let i = 0; i < keys.length; i++) {
          const v = vals[i];
          if (v !== undefined && v !== null) {
            out.set(String(keys[i]), String(v));
          }
        }
        resolve(out);
      };
      tx.onerror = () => reject(tx.error || new Error('IndexedDB read failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB read aborted'));
    });
  }

  function writeBatchToDb(database, map) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const [k, v] of map.entries()) {
        store.put(v, k);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
    });
  }

  function enqueueOp(op) {
    if (op.type === 'clear') {
      pendingOps = [op];
    } else {
      pendingOps.push(op);
    }
    scheduleMirror();
    if (!flushScheduled) {
      flushScheduled = true;
      queueMicrotask(drainQueue);
    }
  }

  function drainQueue() {
    flushScheduled = false;
    if (!db || pendingOps.length === 0) return activeFlushPromise;
    const batch = pendingOps;
    pendingOps = [];
    activeFlushPromise = activeFlushPromise.then(() => new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (let i = 0; i < batch.length; i++) {
          const op = batch[i];
          if (op.type === 'set') {
            store.put(op.value, op.key);
          } else if (op.type === 'remove') {
            store.delete(op.key);
          } else if (op.type === 'clear') {
            store.clear();
            store.put('1', MIGRATION_KEY);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch (_) {
        resolve();
      }
    }));
    return activeFlushPromise;
  }

  function flushIdbStorage() {
    if (pendingOps.length > 0) {
      return drainQueue().then(() => (pendingOps.length > 0 ? flushIdbStorage() : undefined));
    }
    return activeFlushPromise;
  }

  // ------------------------------------------------------------------------
  // Write-through mirror to storage.json.
  //
  // Root cause of "playlists disappear after reboot": this shim used to be
  // the ONLY store (IndexedDB), while setting __riffStorageDaemonAttached
  // so the storage.json-backed daemon in state.js never ran. storage.json
  // froze at its pre-port contents, so any boot that lost IndexedDB data
  // (open failure, WebView profile reset) resurrected stale playlists and
  // dropped everything added since. Mirroring every mutation to
  // storage.json (debounced, same pattern state.js used pre-port) keeps a
  // single durable copy on disk regardless of which store survives.
  // ------------------------------------------------------------------------
  function buildStorageMapObject() {
    const out = {};
    for (const [k, v] of mem.entries()) {
      if (k === MIGRATION_KEY || k === 'undefined' || k === 'null') continue;
      out[k] = v;
    }
    return out;
  }

  function flushMirror() {
    if (mirrorTimer) {
      clearTimeout(mirrorTimer);
      mirrorTimer = null;
    }
    if (!storageMirrorReady || !mirrorDirty) return;
    if (!window.electronAPI || typeof window.electronAPI.storageSaveBatch !== 'function') return;
    mirrorDirty = false;
    try {
      const p = window.electronAPI.storageSaveBatch(buildStorageMapObject());
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }

  function scheduleMirror() {
    if (!storageMirrorReady) return;
    mirrorDirty = true;
    if (mirrorTimer) return;
    mirrorTimer = setTimeout(() => {
      mirrorTimer = null;
      flushMirror();
    }, 200);
  }

  function flushAllStorage() {
    flushMirror();
    return flushIdbStorage();
  }

  function installLocalStorageProxy() {
    const storageApi = {
      getItem(key) {
        const k = String(key);
        return mem.has(k) ? mem.get(k) : null;
      },
      setItem(key, value) {
        const k = String(key);
        const v = String(value);
        if (mem.get(k) === v) return;
        mem.set(k, v);
        enqueueOp({ type: 'set', key: k, value: v });
      },
      removeItem(key) {
        const k = String(key);
        if (!mem.has(k)) return;
        mem.delete(k);
        enqueueOp({ type: 'remove', key: k });
      },
      clear() {
        mem.clear();
        mem.set(MIGRATION_KEY, '1');
        enqueueOp({ type: 'clear' });
      },
      key(index) {
        const idx = Number(index);
        if (!Number.isFinite(idx) || idx < 0) return null;
        const i = Math.floor(idx);
        if (i >= mem.size) return null;
        let n = 0;
        for (const k of mem.keys()) {
          if (n === i) return k;
          n++;
        }
        return null;
      }
    };

    const proxy = new Proxy({}, {
      get(target, prop, receiver) {
        if (prop === 'length') return mem.size;
        if (prop === 'getItem') return storageApi.getItem;
        if (prop === 'setItem') return storageApi.setItem;
        if (prop === 'removeItem') return storageApi.removeItem;
        if (prop === 'clear') return storageApi.clear;
        if (prop === 'key') return storageApi.key;
        if (typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
        if (prop in Object.prototype) return Reflect.get(target, prop, receiver);
        return mem.has(prop) ? mem.get(prop) : undefined;
      },
      set(target, prop, value) {
        if (typeof prop === 'symbol') return Reflect.set(target, prop, value);
        if (prop === 'length' || prop === 'getItem' || prop === 'setItem' || prop === 'removeItem' || prop === 'clear' || prop === 'key') {
          return false;
        }
        storageApi.setItem(prop, value);
        return true;
      },
      deleteProperty(target, prop) {
        if (typeof prop === 'symbol') return Reflect.deleteProperty(target, prop);
        storageApi.removeItem(prop);
        return true;
      },
      has(target, prop) {
        if (typeof prop === 'symbol') return Reflect.has(target, prop);
        if (prop === 'length' || prop === 'getItem' || prop === 'setItem' || prop === 'removeItem' || prop === 'clear' || prop === 'key') {
          return true;
        }
        return mem.has(prop) || (prop in Object.prototype);
      },
      ownKeys() {
        return Array.from(mem.keys());
      },
      getOwnPropertyDescriptor(target, prop) {
        if (typeof prop === 'string' && mem.has(prop)) {
          return {
            value: mem.get(prop),
            writable: true,
            enumerable: true,
            configurable: true
          };
        }
        return undefined;
      }
    });

    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      enumerable: true,
      get() {
        return proxy;
      }
    });
  }

  function initStorageShim() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const nativeStorage = window.localStorage;
      const nativeSnapshot = snapshotNativeStorage(nativeStorage);

      try {
        db = await openDb();
        const existing = await readAllFromDb(db);
        mem.clear();
        for (const [k, v] of existing.entries()) {
          mem.set(k, v);
        }

        if (mem.get(MIGRATION_KEY) !== '1') {
          let legacyJson = null;
          try {
            if (window.electronAPI && typeof window.electronAPI.readLegacyStorageJson === 'function') {
              legacyJson = await window.electronAPI.readLegacyStorageJson();
            }
          } catch (_) {
            legacyJson = null;
          }

          const merged = new Map();
          if (legacyJson && typeof legacyJson === 'object' && !Array.isArray(legacyJson)) {
            for (const [k, rawVal] of Object.entries(legacyJson)) {
              if (!k || k === 'undefined' || k === 'null') continue;
              if (rawVal === undefined || rawVal === null) continue;
              const strVal = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
              merged.set(k, strVal);
            }
          }

          for (const [k, nativeVal] of nativeSnapshot.entries()) {
            if (!k || k === 'undefined' || k === 'null') continue;
            if (nativeVal === '') continue;
            const existingVal = merged.get(k);
            const existingPopulated = existingVal !== undefined && !isEmptyDefault(existingVal);
            if (existingPopulated && isEmptyDefault(nativeVal)) continue;
            merged.set(k, nativeVal);
          }

          for (const [k, idbVal] of mem.entries()) {
            if (!k || k === MIGRATION_KEY || k === 'undefined' || k === 'null') continue;
            // A populated IndexedDB value is NEWER than the storage.json /
            // native values merged above (IndexedDB was the live store).
            // Letting stale disk data win here is what made post-port
            // playlist additions vanish on re-migration boots.
            if (!isEmptyDefault(idbVal)) {
              merged.set(k, idbVal);
            } else if (!merged.has(k)) {
              merged.set(k, idbVal);
            }
          }

          merged.set(MIGRATION_KEY, '1');
          await writeBatchToDb(db, merged);
          mem.clear();
          for (const [k, v] of merged.entries()) {
            mem.set(k, v);
          }
        } else {
          // Normal boot (IndexedDB already migrated): IndexedDB is the live
          // store and wins populated-vs-populated, but fill keys that are
          // missing/empty here from the storage.json boot snapshot. That
          // heals sessions that ran on the disk daemon after an IndexedDB
          // failure and were killed before its debounced write landed.
          let legacyJson = null;
          try {
            if (window.electronAPI && typeof window.electronAPI.readLegacyStorageJson === 'function') {
              legacyJson = await window.electronAPI.readLegacyStorageJson();
            }
          } catch (_) {
            legacyJson = null;
          }
          if (legacyJson && typeof legacyJson === 'object' && !Array.isArray(legacyJson)) {
            const healed = new Map();
            for (const [k, rawVal] of Object.entries(legacyJson)) {
              if (!k || k === 'undefined' || k === 'null' || k === MIGRATION_KEY) continue;
              if (rawVal === undefined || rawVal === null) continue;
              const cur = mem.get(k);
              if (cur !== undefined && !isEmptyDefault(cur)) continue;
              const strVal = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
              if (isEmptyDefault(strVal)) continue;
              healed.set(k, strVal);
            }
            if (healed.size > 0) {
              await writeBatchToDb(db, healed);
              for (const [k, v] of healed.entries()) mem.set(k, v);
            }
          }
        }

        storageMirrorReady = true;
        installLocalStorageProxy();
        window.__riffIdbShimActive = true;
        window.__riffStorageDaemonAttached = true;
        window.__riffFlushIdbStorage = flushAllStorage;
        window.flushAsync = () => { scheduleMirror(); flushIdbStorage(); };
        window.flushSync = () => { flushAllStorage(); };
        // Heal storage.json from the just-loaded store right away so the
        // disk copy can never lag a whole session behind IndexedDB again.
        scheduleMirror();

        window.addEventListener('pagehide', () => { flushAllStorage(); });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') flushAllStorage();
        });

        return true;
      } catch (_) {
        db = null;
        storageMirrorReady = false;
        window.__riffIdbShimActive = false;
        // Do NOT mark the storage daemon attached here: no proxy was
        // installed, so state.js's storage.json-backed daemon
        // (attachRiffStorageDaemon) must be free to attach. Setting this
        // flag stranded the session on stale native localStorage (state.js
        // checks both flags) and lost every IndexedDB-era playlist
        // addition when IndexedDB later came back.
        window.__riffStorageDaemonAttached = false;
        return false;
      }
    })();
    return initPromise;
  }

  window.initStorageShim = initStorageShim;
})();
