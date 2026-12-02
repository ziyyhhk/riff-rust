const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeSearch, tokenizeSearch } = require('../src/renderer/search-text.js');

test('normalizeSearch returns empty string for non-strings', () => {
  assert.equal(normalizeSearch(null), '');
  assert.equal(normalizeSearch(undefined), '');
  assert.equal(normalizeSearch(42), '');
  assert.equal(normalizeSearch({}), '');
  assert.equal(normalizeSearch(['a']), '');
});

test('normalizeSearch strips diacritics, lowercases and trims', () => {
  assert.equal(normalizeSearch('  Café   Ñandú  '), 'cafe nandu');
  assert.equal(normalizeSearch('Beyoncé'), 'beyonce');
  assert.equal(normalizeSearch('Straße'), 'straße');
  assert.equal(normalizeSearch('E\u0301CLAIR'), 'eclair'); // combining acute
  assert.equal(normalizeSearch('A\u030A'), 'a'); // combining ring
});

test('normalizeSearch collapses all whitespace runs to single spaces', () => {
  assert.equal(normalizeSearch('a\t\n  b\r\nc'), 'a b c');
});

test('normalizeSearch applies NFKD compatibility folding', () => {
  assert.equal(normalizeSearch('ﬁle'), 'file'); // ligature fi
  assert.equal(normalizeSearch('①'), '1'); // circled digit
  assert.equal(normalizeSearch('ｆｕｌｌ'), 'full'); // fullwidth
});

test('normalizeSearch applies upstream Arabic normalization', () => {
  assert.equal(normalizeSearch('كِتَابٌ'), 'كتاب'); // harakat stripped
  assert.equal(normalizeSearch('ــwordــ'), 'word'); // tatweel removed
  assert.equal(normalizeSearch('\u06a9'), '\u0643'); // keheh -> kaf
  assert.equal(normalizeSearch('\u06cc'), '\u064a'); // farsi yeh -> yeh
  assert.equal(normalizeSearch('\u0649'), '\u064a'); // alef maksura -> yeh
  assert.equal(normalizeSearch('\u0629'), '\u0647'); // teh marbuta -> heh
  assert.equal(normalizeSearch('\u06c1'), '\u0647'); // heh goal -> heh
});

test('tokenizeSearch returns empty array for empty or non-string input', () => {
  assert.deepEqual(tokenizeSearch(''), []);
  assert.deepEqual(tokenizeSearch('   '), []);
  assert.deepEqual(tokenizeSearch(null), []);
  assert.deepEqual(tokenizeSearch(undefined), []);
  assert.deepEqual(tokenizeSearch(12), []);
});

test('tokenizeSearch splits on separators and strips edge apostrophes', () => {
  assert.deepEqual(tokenizeSearch('Beyoncé – Halo (Remastered)'), ['beyonce', 'halo', 'remastered']);
  assert.deepEqual(tokenizeSearch('AC/DC — Back in Black'), ['ac', 'dc', 'back', 'in', 'black']);
  assert.deepEqual(tokenizeSearch('a_b-c.d,e:f;g!h?i'), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']);
  assert.deepEqual(tokenizeSearch('a\\b|c"d'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(tokenizeSearch('x«y»z'), ['x', 'y', 'z']);
  assert.deepEqual(tokenizeSearch('【タイトル】「名前」'), ['タイトル', '名前']);
});

test('tokenizeSearch keeps inner apostrophes and normalizes apostrophe variants', () => {
  assert.deepEqual(tokenizeSearch("don't stop"), ["don't", 'stop']);
  assert.deepEqual(tokenizeSearch('don\u2019t'), ["don't"]); // curly apostrophe
  assert.deepEqual(tokenizeSearch('don\u2018t'), ["don't"]); // curly opening quote
  assert.deepEqual(tokenizeSearch('don\u02bct'), ["don't"]); // modifier letter apostrophe
  assert.deepEqual(tokenizeSearch('don`t'), ["don't"]); // backtick
  assert.deepEqual(tokenizeSearch("'quoted'"), ['quoted']); // edge apostrophes stripped
});

test('tokenizeSearch inherits normalizeSearch folding', () => {
  assert.deepEqual(tokenizeSearch('CAFÉ-club'), ['cafe', 'club']);
  assert.deepEqual(tokenizeSearch('  spaced   out  '), ['spaced', 'out']);
});
