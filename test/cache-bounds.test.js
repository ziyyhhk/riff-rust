const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./renderer-source');

const library = read('modules/library.js');
const artist = read('modules/artist.js');

test('home cache evicts old entries instead of growing forever', () => {
  assert.ok(library.includes('var HomeCache = {'));
  assert.ok(library.includes('if (keys.length > 120)'));
  assert.ok(library.includes('for (const old of keys.slice(0, keys.length - 120)) delete this.store[old];'));
});

test('upstream module caches are bounded', () => {
  assert.ok(artist.includes('boundMap(artistBioCache, 20)'));
});
