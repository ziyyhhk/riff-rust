// "Translate lyrics" picker + fullscreen (Braccato) translated sub-lines.
//
// The picker opens from the Translate button, lists the curated languages,
// persists the choice, and runs the existing batched translation apply path.
// In fullscreen the Braccato renderer does not paint a Lyric's `translation`
// field by itself (it is only an identity key there): the consumer must hang
// a translated element off each built line, so these tests drive the real
// decoration code extracted from lyrics.js against a fake Braccato view.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read } = require('./renderer-source');

const lyrics = read('modules/lyrics.js');
const styles = read('styles.css');

const EXPECTED_LANGUAGES = [
  ['English', 'en'], ['Español', 'es'], ['Français', 'fr'], ['Deutsch', 'de'],
  ['Italiano', 'it'], ['Português', 'pt'], ['Nederlands', 'nl'], ['Polski', 'pl'],
  ['Türkçe', 'tr'], ['Русский', 'ru'], ['Українська', 'uk'], ['العربية', 'ar'],
  ['فارسی', 'fa'], ['हिन्दी', 'hi'], ['日本語', 'ja'], ['한국어', 'ko'],
  ['中文', 'zh-CN'], ['ไทย', 'th'], ['Tiếng Việt', 'vi'], ['Bahasa Indonesia', 'id'],
  ['Svenska', 'sv'], ['Dansk', 'da'], ['Norsk', 'nb'], ['Suomi', 'fi'],
  ['Čeština', 'cs'], ['Ελληνικά', 'el'], ['עברית', 'he'],
];

function sliceBetween(startMarker, endMarker) {
  const start = lyrics.indexOf(startMarker);
  assert.ok(start >= 0, `marker must exist in lyrics.js: ${startMarker}`);
  const end = lyrics.indexOf(endMarker, start);
  assert.ok(end > start, `end marker must follow ${startMarker}: ${endMarker}`);
  return lyrics.slice(start, end);
}

// The picker + fetch slice is the same region the translate-speed tests run.
const translateSlice = sliceBetween('var lyricsTranslationInFlight', 'function updateLyricsTranslationUI');
const decorationSlice = sliceBetween('function getTvkBraccatoRenderedLineElements', 'function resetTvkBraccatoClock');
const payloadSlice = sliceBetween('function computeTvkBraccatoSignature', 'function stopTvkBraccatoLoop');

class FakeEl {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this._cls = new Set();
    this._attrs = {};
    this._listeners = {};
    this.style = {};
    this.dataset = {};
    this.id = '';
    this.value = '';
    let text = '';
    Object.defineProperty(this, 'textContent', {
      get: () => text + this.children.map((c) => c.textContent).join(''),
      set: (v) => {
        text = String(v == null ? '' : v);
        for (const c of this.children) c.parentNode = null;
        this.children.length = 0;
      },
    });
    Object.defineProperty(this, 'className', {
      get: () => [...this._cls].join(' '),
      set: (v) => { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); },
    });
    this.classList = {
      add: (...cs) => cs.forEach((c) => this._cls.add(c)),
      remove: (...cs) => cs.forEach((c) => this._cls.delete(c)),
      toggle: (c, force) => {
        const on = force === undefined ? !this._cls.has(c) : !!force;
        if (on) this._cls.add(c); else this._cls.delete(c);
        return on;
      },
      contains: (c) => this._cls.has(c),
    };
  }
  appendChild(child) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }
  contains(node) {
    if (node === this) return true;
    return this.children.some((c) => c.contains(node));
  }
  setAttribute(name, value) {
    this._attrs[name] = String(value);
    if (name === 'id') this.id = String(value);
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this._attrs, name) ? this._attrs[name] : null;
  }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  fire(type, event = {}) {
    const ev = Object.assign({}, event);
    if (!ev.target) ev.target = this;
    ev.currentTarget = this;
    if (typeof ev.stopPropagation !== 'function') ev.stopPropagation = () => {};
    if (typeof ev.preventDefault !== 'function') ev.preventDefault = () => {};
    for (const fn of (this._listeners[type] || []).slice()) fn(ev);
    return ev;
  }
  _matches(sel) {
    if (sel.startsWith('.')) return this._cls.has(sel.slice(1));
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    return this.tagName.toLowerCase() === sel.toLowerCase();
  }
  _walk(out, sel) {
    for (const c of this.children) {
      if (c._matches(sel)) out.push(c);
      c._walk(out, sel);
    }
    return out;
  }
  querySelector(sel) {
    return this._walk([], sel)[0] || null;
  }
  querySelectorAll(sel) {
    return this._walk([], sel);
  }
  getBoundingClientRect() {
    return this._rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  focus() { this._focused = true; }
  scrollIntoView() {}
}

function makeDocument() {
  const listeners = {};
  const doc = {
    body: new FakeEl('body'),
    documentElement: new FakeEl('html'),
    _listeners: listeners,
    createElement: (tag) => new FakeEl(tag),
    getElementById(id) {
      const stack = [doc.body, doc.documentElement];
      while (stack.length) {
        const node = stack.pop();
        if (node.id === id) return node;
        stack.push(...node.children);
      }
      return null;
    },
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    dispatch(type, event = {}) {
      const ev = Object.assign({}, event);
      if (typeof ev.stopPropagation !== 'function') ev.stopPropagation = () => {};
      if (typeof ev.preventDefault !== 'function') ev.preventDefault = () => {};
      for (const fn of (listeners[type] || []).slice()) fn(ev);
      return ev;
    },
  };
  doc.documentElement.clientWidth = 1000;
  doc.documentElement.clientHeight = 800;
  return doc;
}

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    _map: map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const okFetch = (translations) => async () => ({ json: async () => ({ success: true, translations }) });

async function flush() {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}

function makeTranslateSandbox({ fetchImpl, trLang = 'en', storage = {}, extraSlice = '', setup = null } = {}) {
  const calls = [];
  const doc = makeDocument();
  const btn = new FakeEl('button');
  btn.id = 'btn-translate-lyrics';
  btn._rect = { left: 260, top: 10, right: 300, bottom: 40, width: 40, height: 30 };
  doc.body.appendChild(btn);

  const sandbox = {
    console,
    AbortSignal,
    document: doc,
    window: { innerWidth: 1000, innerHeight: 800 },
    localStorage: makeStorage(storage),
    el: { btnTranslateLyrics: btn, nativeAudio: null, tvKaraoke: null },
    lyricsTranslationCache: new Map(),
    renderLyricsView() { sandbox._renders = (sandbox._renders || 0) + 1; },
    updateSyncedLyricsHighlight() {},
    updateLyricsTranslationUI() { sandbox._uiUpdates = (sandbox._uiUpdates || 0) + 1; },
    getTvkBraccatoSongKey: () => 'song1',
    state: {
      serverPort: 38472,
      trLang,
      lyricsTranslationLang: trLang,
      trActive: false,
      currentTranslations: null,
      currentTrack: { title: 'Song', artist: 'Artist' },
      syncedLyrics: [{ text: 'Hello world' }, { text: 'Chorus line' }],
      isTvKaraokeOpen: false,
    },
    fetch: (url, init) => {
      calls.push({ url, init });
      return fetchImpl(url, init);
    },
  };
  if (setup) setup(sandbox, doc, btn);
  vm.createContext(sandbox);
  vm.runInContext(extraSlice, sandbox, { filename: 'lyrics-tv-decorate.js' });
  vm.runInContext(translateSlice, sandbox, { filename: 'lyrics-translate-ui.js' });
  vm.runInContext(
    'globalThis.__api = { handleTranslateLyricsButtonClick, openLyricsTranslatePicker, closeLyricsTranslatePicker, isLyricsTranslatePickerOpen, chooseLyricsTranslateLanguage, getEffectiveLyricsTranslateLang, fetchAndApplyTranslation };',
    sandbox
  );
  // Wire the fake button exactly like the real binding in lyrics.js does.
  btn.addEventListener('click', (e) => sandbox.__api.handleTranslateLyricsButtonClick(e));
  return { sandbox, calls, doc, btn, api: sandbox.__api };
}

function pickerOptions(doc) {
  const picker = doc.getElementById('lyrics-translate-picker');
  assert.ok(picker, 'picker element must be created');
  return picker.querySelectorAll('.m3-dropdown-option');
}

function openViaButton(ctx) {
  ctx.btn.fire('click');
  return ctx.doc.getElementById('lyrics-translate-picker');
}

test('Translate button opens a picker listing the curated languages', () => {
  const ctx = makeTranslateSandbox({ fetchImpl: okFetch(['a', 'b']) });
  const picker = openViaButton(ctx);
  assert.ok(picker, 'clicking Translate must create/open the picker');
  assert.ok(picker.classList.contains('open'), 'picker must be open after button click');
  assert.ok(!picker.classList.contains('hidden'), 'picker must not stay hidden');
  assert.ok(picker.textContent.includes('Translate lyrics to'), 'picker must have the "Translate lyrics to" heading');
  assert.ok(ctx.doc.getElementById('lyrics-translate-picker-search'), 'picker must have a search/filter input');

  const options = pickerOptions(ctx.doc);
  assert.equal(options.length, EXPECTED_LANGUAGES.length, 'picker must list exactly the curated languages');
  assert.deepEqual(
    options.map((o) => o.textContent),
    EXPECTED_LANGUAGES.map(([name, code]) => `${name} (${code})`)
  );
  assert.deepEqual(options.map((o) => o.dataset.value), EXPECTED_LANGUAGES.map(([, code]) => code));
});

test('picker pre-highlights the persisted previous choice', () => {
  const ctx = makeTranslateSandbox({
    fetchImpl: okFetch(['a', 'b']),
    trLang: 'en',
    storage: { riff_lyrics_translate_lang: 'de' },
  });
  openViaButton(ctx);
  const selected = pickerOptions(ctx.doc).filter((o) => o.classList.contains('selected'));
  assert.equal(selected.length, 1, 'exactly one language must be pre-highlighted');
  assert.equal(selected[0].dataset.value, 'de');
});

test('picker pre-highlights the existing default target when nothing was persisted', () => {
  const ctx = makeTranslateSandbox({ fetchImpl: okFetch(['a', 'b']), trLang: 'ru' });
  openViaButton(ctx);
  const selected = pickerOptions(ctx.doc).filter((o) => o.classList.contains('selected'));
  assert.equal(selected.length, 1);
  assert.equal(selected[0].dataset.value, 'ru');
});

test('choosing a language closes the picker, persists it and translates to it', async () => {
  const ctx = makeTranslateSandbox({ fetchImpl: okFetch(['Bonjour le monde', 'Ligne de refrain']) });
  openViaButton(ctx);
  const fr = pickerOptions(ctx.doc).find((o) => o.dataset.value === 'fr');
  assert.ok(fr, 'Français option must exist');
  fr.fire('click');
  await flush();

  assert.equal(ctx.calls.length, 1, 'choosing a language must run one translation request');
  assert.ok(ctx.calls[0].url.includes('/api/i18n-batch'));
  const body = JSON.parse(ctx.calls[0].init.body);
  assert.equal(body.target, 'fr', 'translation must target the chosen language');
  assert.equal(ctx.sandbox.localStorage.getItem('riff_lyrics_translate_lang'), 'fr', 'choice must persist');
  assert.equal(ctx.sandbox.localStorage.getItem('riff_tr_lang'), 'fr', 'settings key must stay in sync');
  assert.equal(ctx.sandbox.state.trLang, 'fr');
  assert.equal(ctx.sandbox.state.trActive, true);
  assert.deepEqual(ctx.sandbox.state.currentTranslations, ['Bonjour le monde', 'Ligne de refrain']);
  assert.ok(!ctx.api.isLyricsTranslatePickerOpen(), 'picker must close after choosing');
});

test('picker search filters the language list', () => {
  const ctx = makeTranslateSandbox({ fetchImpl: okFetch(['a', 'b']) });
  openViaButton(ctx);
  const search = ctx.doc.getElementById('lyrics-translate-picker-search');
  search.value = 'fran';
  search.fire('input', { target: search });
  const byValue = Object.fromEntries(pickerOptions(ctx.doc).map((o) => [o.dataset.value, o]));
  assert.notEqual(byValue.fr.style.display, 'none', 'matching language stays visible');
  assert.equal(byValue.en.style.display, 'none', 'non-matching languages are hidden');
});

test('Escape and outside click close the picker without translating', () => {
  const ctx = makeTranslateSandbox({ fetchImpl: okFetch(['a', 'b']) });

  openViaButton(ctx);
  ctx.doc.dispatch('keydown', { key: 'Escape', target: ctx.doc.body });
  assert.ok(!ctx.api.isLyricsTranslatePickerOpen(), 'Escape must close the picker');
  assert.equal(ctx.calls.length, 0, 'Escape must not translate');
  assert.equal(ctx.sandbox.state.trActive, false);

  openViaButton(ctx);
  assert.ok(ctx.api.isLyricsTranslatePickerOpen(), 'picker reopens for the outside-click check');
  ctx.doc.dispatch('click', { target: ctx.doc.body });
  assert.ok(!ctx.api.isLyricsTranslatePickerOpen(), 'outside click must close the picker');
  assert.equal(ctx.calls.length, 0, 'outside click must not translate');
});

test('pressing Translate while a translation is active reopens the picker to change language', async () => {
  const ctx = makeTranslateSandbox({ fetchImpl: okFetch(['Bonjour le monde', 'Ligne de refrain']) });
  openViaButton(ctx);
  pickerOptions(ctx.doc).find((o) => o.dataset.value === 'fr').fire('click');
  await flush();
  assert.equal(ctx.sandbox.state.trActive, true);

  ctx.btn.fire('click');
  assert.ok(ctx.api.isLyricsTranslatePickerOpen(), 'second press must reopen the picker, not toggle off');
  assert.equal(ctx.sandbox.state.trActive, true, 'reopening must not deactivate the translation');
  assert.deepEqual(ctx.sandbox.state.currentTranslations, ['Bonjour le monde', 'Ligne de refrain']);
  const selected = pickerOptions(ctx.doc).filter((o) => o.classList.contains('selected'));
  assert.equal(selected.length, 1);
  assert.equal(selected[0].dataset.value, 'fr', 'reopened picker highlights the active language');
});

// --- Fullscreen Braccato decoration -------------------------------------

function makeBraccatoView(payload) {
  const lineEls = payload.map(() => {
    const el = new FakeEl('div');
    el.className = 'blyrics--line';
    return el;
  });
  const view = new FakeEl('braccato-lyrics');
  view.lyrics = payload;
  view.renderer = {
    lines: lineEls.map((lyricElement) => ({ lyricElement })),
    scheduleCalls: 0,
    scheduleLyricPositionUpdate(isTicking, retick) {
      this.scheduleCalls += 1;
      this._isTicking = isTicking;
      this._retick = retick;
    },
  };
  return { view, lineEls };
}

function tvPayload(translations) {
  return [
    { startTimeMs: 0, durationMs: 3000, words: 'Hello world', translation: { text: translations[0], lang: 'fr' } },
    { startTimeMs: 4000, durationMs: 3000, words: '', isInstrumental: true },
    { startTimeMs: 8000, durationMs: 3000, words: 'Chorus line', translation: { text: translations[2], lang: 'fr' } },
  ];
}

function makeTvkSandbox(view, translations, stateOverrides = {}) {
  const doc = makeDocument();
  doc.body.appendChild(view);
  const sandbox = {
    console,
    document: doc,
    el: { nativeAudio: null, tvKaraokeContent: null },
    tvkBraccatoEl: view,
    getTvkBraccatoSongKey: () => 'song1',
    state: Object.assign({
      trActive: true,
      trLang: 'fr',
      currentTranslations: translations,
      currentTrack: { id: 'song1', title: 'Song', artist: 'Artist' },
      isTvKaraokeOpen: true,
    }, stateOverrides),
  };
  vm.createContext(sandbox);
  vm.runInContext(decorationSlice, sandbox, { filename: 'lyrics-tv-decorate.js' });
  vm.runInContext(
    'globalThis.__api = { applyTvkBraccatoTranslations, clearTvkBraccatoTranslations, getTvkBraccatoRenderedLineElements };',
    sandbox
  );
  return { sandbox, doc, api: sandbox.__api };
}

function translationChildren(lineEl) {
  return lineEl.children.filter((c) => c.classList.contains('blyrics--translated'));
}

test('fullscreen apply hangs a translated sub-line under each original line', () => {
  const payload = tvPayload(['Bonjour le monde', '', 'Ligne de refrain']);
  const { view, lineEls } = makeBraccatoView(payload);
  const { api } = makeTvkSandbox(view, ['Bonjour le monde', '', 'Ligne de refrain']);

  api.applyTvkBraccatoTranslations();

  const first = translationChildren(lineEls[0]);
  assert.equal(first.length, 1, 'first line must get one translated sub-line');
  assert.equal(first[0].textContent, 'Bonjour le monde');
  assert.ok(first[0].classList.contains('lyric-translation'), 'sub-line must carry the inline lyric-translation class');
  assert.ok(first[0].classList.contains('blyrics-content-line'), 'sub-line must carry the Braccato content-line class');
  assert.equal(first[0].dir, 'auto');
  assert.ok((first[0].lang || first[0].getAttribute('lang')) === 'fr', 'sub-line must be labelled with the target language');
  assert.equal(translationChildren(lineEls[1]).length, 0, 'instrumental/gap lines get no sub-line');
  assert.equal(translationChildren(lineEls[2])[0].textContent, 'Ligne de refrain');
});

test('fullscreen apply is idempotent and replaces stale translations', () => {
  const payload = tvPayload(['Bonjour le monde', '', 'Ligne de refrain']);
  const { view, lineEls } = makeBraccatoView(payload);
  const { api } = makeTvkSandbox(view, ['Bonjour le monde', '', 'Ligne de refrain']);

  api.applyTvkBraccatoTranslations();
  api.applyTvkBraccatoTranslations();
  assert.equal(translationChildren(lineEls[0]).length, 1, 're-applying must not duplicate sub-lines');

  payload[0].translation.text = 'Salut le monde';
  view.lyrics = payload;
  api.applyTvkBraccatoTranslations();
  const after = translationChildren(lineEls[0]);
  assert.equal(after.length, 1);
  assert.equal(after[0].textContent, 'Salut le monde', 'changed translation must replace the stale sub-line');
});

test('fullscreen translations re-apply after the Braccato view rebuilds its lines', () => {
  const translations = ['Bonjour le monde', '', 'Ligne de refrain'];
  const first = makeBraccatoView(tvPayload(translations));
  const { sandbox, api } = makeTvkSandbox(first.view, translations);
  api.applyTvkBraccatoTranslations();
  assert.equal(translationChildren(first.lineEls[0]).length, 1);

  // Braccato rebuilt bare line elements (new song / swap): decorate the new DOM.
  const rebuilt = makeBraccatoView(tvPayload(translations));
  sandbox.tvkBraccatoEl = rebuilt.view;
  api.applyTvkBraccatoTranslations();
  assert.equal(translationChildren(rebuilt.lineEls[0]).length, 1, 'rebuilt lines must be re-decorated');
  assert.equal(translationChildren(rebuilt.lineEls[2])[0].textContent, 'Ligne de refrain');
});

test('fullscreen translations clear when translation is no longer active', () => {
  const translations = ['Bonjour le monde', '', 'Ligne de refrain'];
  const { view, lineEls } = makeBraccatoView(tvPayload(translations));
  const { sandbox, api } = makeTvkSandbox(view, translations);
  api.applyTvkBraccatoTranslations();
  assert.equal(translationChildren(lineEls[0]).length, 1);

  sandbox.state.trActive = false;
  sandbox.state.currentTranslations = null;
  api.applyTvkBraccatoTranslations();
  assert.equal(translationChildren(lineEls[0]).length, 0, 'toggling off must remove fullscreen sub-lines');
  assert.equal(translationChildren(lineEls[2]).length, 0);
});

test('a completed translation decorates the fullscreen view through the fetch apply path', async () => {
  const translations = ['Bonjour le monde', '', 'Ligne de refrain'];
  const { view, lineEls } = makeBraccatoView(tvPayload(translations));
  const ctx = makeTranslateSandbox({
    fetchImpl: okFetch(['Bonjour le monde', 'Ligne de refrain']),
    trLang: 'fr',
    extraSlice: decorationSlice,
    setup: (sandbox) => {
      sandbox.state.trActive = true;
      sandbox.state.syncedLyrics = [{ text: 'Hello world' }, { text: '' }, { text: 'Chorus line' }];
      sandbox.tvkBraccatoEl = view;
    },
  });

  await ctx.api.fetchAndApplyTranslation();
  assert.deepEqual(ctx.sandbox.state.currentTranslations, translations);
  assert.equal(translationChildren(lineEls[0]).length, 1, 'fetch completion must hang sub-lines in fullscreen');
  assert.equal(translationChildren(lineEls[0])[0].textContent, 'Bonjour le monde');
  assert.equal(translationChildren(lineEls[2]).length, 1);
});

test('Braccato payload keeps translations aligned after gap insertion (native parsed path)', () => {
  const sandbox = {
    console,
    getTvkBraccatoSongKey: () => 'song1',
    getAdv: () => true,
    getLineStartTime: (i) => sandbox.state.syncedLyrics[i].time,
    getLineEndTime: (i) => sandbox.state.syncedLyrics[i].time + 3,
    tvkBraccatoEl: null,
    tvkBraccatoLastSig: '',
    tvkBraccatoLastSongKey: '',
    tvkBraccatoScroller: null,
    state: {
      currentTrack: { id: 'song1', title: 'Song', artist: 'Artist' },
      lyricsMode: 'line',
      isCustomLyrics: false,
      braccatoSongwriters: [],
      trActive: true,
      trLang: 'fr',
      // Synced lyrics gained a leading gap row, so synced indexes shift by one
      // relative to the natively parsed Braccato lyrics.
      syncedLyrics: [
        { time: 0, text: '', isGap: true },
        { time: 0, text: 'Hello world' },
        { time: 4, text: 'Chorus line' },
      ],
      currentTranslations: ['', 'Bonjour le monde', 'Ligne de refrain'],
      braccatoParsed: {
        songKey: 'song1',
        format: 'ttml',
        lyrics: [
          { startTimeMs: 0, durationMs: 3000, words: 'Hello world' },
          { startTimeMs: 4000, durationMs: 3000, words: 'Chorus line' },
        ],
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(payloadSlice, sandbox, { filename: 'lyrics-tv-payload.js' });
  vm.runInContext('globalThis.__api = { buildBraccatoLyricsPayload };', sandbox);

  const payload = sandbox.__api.buildBraccatoLyricsPayload();
  assert.equal(payload.lyrics.length, 2);
  assert.equal(payload.lyrics[0].translation && payload.lyrics[0].translation.text, 'Bonjour le monde');
  assert.equal(payload.lyrics[1].translation && payload.lyrics[1].translation.text, 'Ligne de refrain');
});

test('sync and fetch paths are hooked so fullscreen decorations survive rebuilds', () => {
  const syncStart = lyrics.indexOf('function syncTvkBraccatoLyrics');
  const syncEnd = lyrics.indexOf('function tickTvkBraccato', syncStart);
  assert.ok(syncStart >= 0 && syncEnd > syncStart, 'syncTvkBraccatoLyrics must exist');
  const syncBody = lyrics.slice(syncStart, syncEnd);
  const assignIdx = syncBody.indexOf('view.lyrics = payload.lyrics');
  assert.ok(assignIdx >= 0, 'sync must assign the Braccato payload');
  assert.ok(
    syncBody.indexOf('applyTvkBraccatoTranslations', assignIdx) > assignIdx,
    'sync must decorate lines right after assigning the payload'
  );

  const fetchStart = lyrics.indexOf('async function fetchAndApplyTranslation()');
  const fetchEnd = lyrics.indexOf('function updateLyricsTranslationUI', fetchStart);
  const fetchBody = lyrics.slice(fetchStart, fetchEnd);
  assert.ok(fetchBody.includes('syncTvkBraccatoLyrics(true)'), 'fetch apply must resync the fullscreen view');
  assert.ok(fetchBody.includes('applyTvkBraccatoTranslations'), 'fetch apply must decorate fullscreen lines');

  const tickStart = lyrics.indexOf('function tickTvkBraccato');
  const tickEnd = lyrics.indexOf('function stopTvkBraccatoLoop', tickStart);
  assert.ok(tickStart >= 0 && tickEnd > tickStart, 'tickTvkBraccato must exist');
  assert.ok(
    lyrics.slice(tickStart, tickEnd).includes('applyTvkBraccatoTranslations'),
    'tick must re-apply decorations when Braccato rebuilds its lines'
  );
});

test('picker styling reuses M3 dropdown classes and Braccato sweep settings are untouched', () => {
  assert.ok(styles.includes('.lyrics-translate-picker'), 'picker needs its own anchored styling');
  assert.ok(styles.includes('.lyrics-translate-picker-title'), 'picker heading needs styling');
  const container = styles.slice(styles.indexOf('#tv-karaoke-content .blyrics-container'));
  assert.ok(container.includes('--blyrics-animate-highlight-swipe: 1;'), 'the moving sweep must remain enabled');
  assert.ok(container.includes('--blyrics-animate-highlight-fade: 1;'), 'the highlight fade must remain');
});
