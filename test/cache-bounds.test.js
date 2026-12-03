const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');

test('home cache evicts old entries instead of growing forever', () => {
  assert.ok(app.includes('if (keys.length > 120)'));
  assert.ok(app.includes('for (const old of keys.slice(0, keys.length - 120)) delete this.store[old];'));
});

test('playlist recommendation cache is bounded', () => {
  assert.ok(app.includes('const CAP = 40;'));
  assert.ok(app.includes('if (!m.has(k) && m.size >= CAP) m.delete(m.keys().next().value);'));
});
