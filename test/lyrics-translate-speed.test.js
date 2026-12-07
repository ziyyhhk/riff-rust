// "Translate lyrics" must be ONE batched i18n-batch request (deduped lines,
// timeout-bounded, coalesced, cached) — not a call to the stub /api/translate
// endpoint or one slow round-trip after another.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { read } = require('./renderer-source');

const lyrics = read('modules/lyrics.js');
const server = fs.readFileSync(path.join(__dirname, '..', 'src-tauri', 'src', 'server.rs'), 'utf8');

// Slice out just the translation function (plus its in-flight map when present)
// and run it in a sandbox with mocked renderer globals.
function extractTranslationSource() {
  let start = lyrics.indexOf('var lyricsTranslationInFlight');
  if (start < 0) start = lyrics.indexOf('async function fetchAndApplyTranslation()');
  assert.ok(start >= 0, 'fetchAndApplyTranslation must exist in lyrics.js');
  const end = lyrics.indexOf('function updateLyricsTranslationUI', start);
  assert.ok(end > start, 'fetchAndApplyTranslation slice must end before updateLyricsTranslationUI');
  return lyrics.slice(start, end);
}

function makeSandbox(fetchImpl) {
  const calls = [];
  const sandbox = {
    console,
    AbortSignal,
    lyricsTranslationCache: new Map(),
    el: { nativeAudio: null },
    localStorage: { getItem: () => '', setItem() {}, removeItem() {} },
    renderLyricsView() {},
    updateSyncedLyricsHighlight() {},
    fetch: (url, init) => {
      calls.push({ url, init });
      return fetchImpl(url, init);
    },
    state: {
      serverPort: 38472,
      trLang: 'ru',
      trActive: true,
      currentTrack: { title: 'Song', artist: 'Artist' },
      syncedLyrics: [
        { text: 'Hello world' },
        { text: 'Chorus line' },
        { text: 'Hello world' },
        { text: '' },
        { text: 'Chorus line' },
      ],
      currentTranslations: null,
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(extractTranslationSource(), sandbox, { filename: 'lyrics-translate.js' });
  const run = () => vm.runInContext('fetchAndApplyTranslation()', sandbox);
  return { sandbox, calls, run };
}

const okFetch = (translations) => async () => ({ json: async () => ({ success: true, translations }) });

test('posts one batched request to the real i18n-batch endpoint with the target field', async () => {
  const { calls, run } = makeSandbox(okFetch(['Привет мир', 'Строка припева']));
  await run();
  assert.equal(calls.length, 1, 'one batched request expected');
  assert.ok(calls[0].url.includes('/api/i18n-batch'), `must call i18n-batch, got ${calls[0].url}`);
  assert.ok(!calls[0].url.endsWith('/api/translate'), 'must not call the stub /api/translate endpoint');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.target, 'ru', 'server expects { target }, not { targetLang }');
  assert.deepEqual(body.texts, ['Hello world', 'Chorus line'], 'repeated chorus lines are sent once, blanks are skipped');
});

test('expands deduped translations back to full line alignment', async () => {
  const { sandbox, run } = makeSandbox(okFetch(['Привет мир', 'Строка припева']));
  await run();
  assert.deepEqual(
    sandbox.state.currentTranslations,
    ['Привет мир', 'Строка припева', 'Привет мир', '', 'Строка припева'],
    'every original line position keeps its translation; blank lines pass through'
  );
});

test('sends a timeout signal so a dead provider cannot hang the button forever', async () => {
  const { calls, run } = makeSandbox(okFetch(['a', 'b']));
  await run();
  assert.ok(calls[0].init.signal, 'fetch must carry an AbortSignal timeout');
  assert.ok('aborted' in calls[0].init.signal, 'signal must be an AbortSignal');
});

test('coalesces duplicate in-flight calls for the same song and language', async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const { calls, run } = makeSandbox(() => pending);
  const first = run();
  const second = run();
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 1, 'second click while translating must not fire another request');
  release({ json: async () => ({ success: true, translations: ['a', 'b'] }) });
  await Promise.all([first, second]);
});

test('serves a repeat translation from cache without a network request', async () => {
  const { sandbox, calls, run } = makeSandbox(okFetch(['a', 'b']));
  await run();
  sandbox.state.currentTranslations = null;
  await run();
  assert.equal(calls.length, 1, 'cache hit must not refetch');
  assert.deepEqual(sandbox.state.currentTranslations, ['a', 'b', 'a', '', 'b']);
});

test('degrades to original lines on network failure and allows a retry', async () => {
  let fail = true;
  const { sandbox, calls, run } = makeSandbox(async () => {
    if (fail) throw new Error('provider down');
    return { json: async () => ({ success: true, translations: ['a', 'b'] }) };
  });
  await run();
  assert.equal(sandbox.state.currentTranslations, null, 'failure must leave original lyrics untouched');
  fail = false;
  await run();
  assert.equal(calls.length, 2, 'in-flight state must clear so a retry can fetch again');
  assert.deepEqual(sandbox.state.currentTranslations, ['a', 'b', 'a', '', 'b']);
});

test('ignores misaligned responses instead of applying shifted translations', async () => {
  const { sandbox, run } = makeSandbox(okFetch(['only-one']));
  await run();
  assert.equal(sandbox.state.currentTranslations, null, 'short translations array must not be applied');
});

test('renderer no longer references the stub translate endpoint', () => {
  assert.ok(!lyrics.includes('/api/translate'), 'lyrics.js must not call the stub /api/translate route');
});

test('server batches clients5 chunks concurrently', () => {
  const start = server.indexOf('async fn clients5_translate_batch');
  const end = server.indexOf('async fn google_translate_batch', start);
  assert.ok(start >= 0 && end > start, 'clients5_translate_batch must exist');
  const fn = server.slice(start, end);
  assert.ok(fn.includes('.buffered(4)'), 'clients5 chunks must run concurrently (bounded), not one-by-one');
});

test('server caps google mirror attempts per batch request', () => {
  const start = server.indexOf('async fn google_translate_request');
  const end = server.indexOf('async fn mymemory_translate', start);
  assert.ok(start >= 0 && end > start, 'google_translate_request must exist');
  const fn = server.slice(start, end);
  assert.ok(fn.includes('GOOGLE_BATCH_HOST_ATTEMPTS'), 'mirror attempts must be capped');
  assert.ok(fn.includes('tokio::time::timeout'), 'each mirror attempt must have a short timeout');
});

test('server caches translations and degrades per line instead of failing the batch', () => {
  const start = server.indexOf('async fn i18n_batch');
  const end = server.indexOf('async fn stub_unported', start);
  assert.ok(start >= 0 && end > start, 'i18n_batch must exist');
  const fn = server.slice(start, end);
  assert.ok(fn.includes('i18n_cache_get'), 'i18n_batch must consult the translation cache');
  assert.ok(fn.includes('i18n_cache_put'), 'i18n_batch must store translations in the cache');
});
