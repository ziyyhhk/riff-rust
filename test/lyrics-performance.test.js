const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./renderer-source');

const styles = read('styles.css');
const lyrics = read('modules/lyrics.js');

function declarationsFor(selector) {
  let declarations = '';
  let from = 0;
  while (true) {
    const start = styles.indexOf(selector, from);
    if (start < 0) break;
    const open = styles.indexOf('{', start);
    const close = styles.indexOf('}', open);
    assert.ok(open >= 0 && close > open, `${selector} must belong to a declaration block`);
    declarations += styles.slice(open + 1, close) + '\n';
    from = start + selector.length;
  }
  return declarations;
}

test('fullscreen lyrics keeps the moving sweep and fade, without the inert duration ratio', () => {
  const container = styles.slice(styles.indexOf('#tv-karaoke-content .blyrics-container'));
  assert.ok(
    container.includes('--blyrics-animate-highlight-swipe: 1;'),
    'the moving sweep animation must remain enabled'
  );
  assert.ok(
    container.includes('--blyrics-animate-highlight-fade: 1;'),
    'the cheaper highlight fade must remain available'
  );
  assert.ok(
    !container.includes('--blyrics-swipe-duration-ratio'),
    'the swipe duration ratio is a Braccato theme setting, not a CSS variable; declaring it here is inert'
  );
});

test('sweep mask and text do not force compositor layers', () => {
  for (const selector of [
    '#tv-karaoke-content .blyrics-sweep-mask',
    '#tv-karaoke-content .blyrics-sweep-text',
  ]) {
    const declarations = declarationsFor(selector);
    assert.ok(!declarations.includes('will-change'), `${selector} must not force a will-change layer`);
    assert.ok(!declarations.includes('backface-visibility'), `${selector} must not force a backface layer`);
  }
  assert.ok(!styles.includes('will-change: translate'), 'no rule may force a translate layer');
});

test('sweep mask keeps only the vertical allowance the disabled effects need', () => {
  const mask = declarationsFor('#tv-karaoke-content .blyrics-sweep-mask');
  assert.ok(mask.includes('padding-block: 0.2em;'), 'the mask halo allowance must shrink to 0.2em');
  assert.ok(mask.includes('margin-block: -0.2em;'), 'the mask margin must match its padding');
  const cell = declarationsFor('#tv-karaoke-content .blyrics-sweep-cell');
  assert.ok(cell.includes('overflow-clip-margin: 0.2em;'), 'the cell clip allowance must shrink to 0.2em');
  assert.ok(!cell.includes('overflow-clip-margin: 0.4em;'), 'the old 0.4em clip allowance must be gone');
});

test('Braccato letter wave is disabled through the theme string', () => {
  const marker = '/* blyrics-letter-wave = false; */';
  const view = lyrics.slice(
    lyrics.indexOf('function ensureTvkBraccatoView()'),
    lyrics.indexOf('return tvkBraccatoEl;')
  );
  assert.ok(view.includes(marker), 'ensureTvkBraccatoView must opt out of Braccato letter wave');
  assert.ok(view.includes('tvkBraccatoEl.theme ='), 'the opt-out must be applied through the theme string');
  assert.ok(view.includes("tvkBraccatoEl.theme || ''"), 'an existing theme string must be preserved');
  assert.ok(view.includes('_riffBraccatoLetterWaveOff'), 'a per-element guard must prevent duplicate appends');
});

test('fullscreen translation text stays readable next to the original line', () => {
  const declarations = declarationsFor('.tv-karaoke-content .lyric-translation');
  assert.ok(declarations.includes('font-size: 0.8em;'), 'fullscreen translation must be 0.8em of the line size');
  assert.ok(!declarations.includes('font-size: 0.55em;'), 'the old tiny 0.55em fullscreen translation size must be gone');
});
