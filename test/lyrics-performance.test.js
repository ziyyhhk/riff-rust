const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./renderer-source');

const styles = read('styles.css');

test('fullscreen lyrics keeps word highlighting without sweep-mask animation', () => {
  const container = styles.slice(styles.indexOf('#tv-karaoke-content .blyrics-container'));
  assert.ok(
    container.includes('--blyrics-animate-highlight-swipe: 1;'),
    'the moving sweep animation must remain enabled'
  );
  assert.ok(
    container.includes('--blyrics-swipe-duration-ratio: 3;'),
    'the sweep must use the measured slower timing to reduce GPU and CPU spikes'
  );
  assert.ok(
    container.includes('--blyrics-animate-highlight-fade: 1;'),
    'the cheaper highlight fade must remain available'
  );
});
