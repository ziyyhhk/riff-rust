const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const readText = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const readBytes = (rel) => fs.readFileSync(path.join(root, rel));

test('riff.svg embeds the Rust R logo as a self-contained SVG', () => {
  const svg = readText(path.join('assets', 'riff.svg'));

  assert.match(svg.trimStart(), /^<svg[\s>]/, 'riff.svg must start with an <svg> tag');
  assert.ok(
    svg.includes('data:image/png;base64,'),
    'riff.svg must embed the logo as a base64 PNG data URI'
  );
  assert.match(svg, /viewBox="0 0 1024 1024"/, 'riff.svg must use the 1024x1024 logo viewBox');
  assert.match(svg, /<image\b/, 'riff.svg must draw the embedded logo with an <image> element');

  const refs = [...svg.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const external = refs.filter((ref) => !ref.startsWith('data:'));
  assert.deepEqual(external, [], 'riff.svg must not reference the old external logo path');
});

test('all primary Riff marks use the background-free R mark', () => {
  const mark = readBytes(path.join('assets', 'riff-mark.png'));

  for (const rel of ['assets/icon.png', 'assets/riff-emblem.png']) {
    assert.ok(readBytes(rel).equals(mark), `${rel} must be byte-for-byte the transparent R mark`);
  }

  const homeIcon = readText(path.join('assets', '01-default.svg'));
  assert.ok(homeIcon.includes('data:image/png;base64,'), '01-default.svg must embed the R mark');
  assert.match(homeIcon, /<image\b/, '01-default.svg must draw the embedded R mark');
  assert.equal(homeIcon, readText(path.join('assets', 'riff.svg')), 'the home and Riff marks must stay identical');
});

test('library rail button uses the transparent R mark', () => {
  const html = readText(path.join('src', 'renderer', 'index.html'));
  const start = html.indexOf('id="btn-rail-expand-lib"');
  assert.ok(start >= 0, 'the library rail button must exist');
  const button = html.slice(start, html.indexOf('</button>', start));

  assert.ok(button.includes('class="rail-riff-logo"'), 'the rail button must use the Riff mark');
  assert.ok(button.includes('src="../../assets/riff.svg"'), 'the rail mark must use the background-free R');
  assert.ok(!button.includes('<svg'), 'the generic library glyph must be gone');

  const collapseStart = html.indexOf('id="btn-sb-collapse"');
  assert.ok(collapseStart >= 0, 'the library collapse button must exist');
  const collapse = html.slice(collapseStart, html.indexOf('</button>', collapseStart));
  assert.ok(collapse.includes('rail-riff-logo'), 'the collapse control must use the Riff mark');
  assert.ok(collapse.includes('src="../../assets/riff.svg"'), 'the collapse mark must be the background-free R');
  assert.ok(!collapse.includes('<svg'), 'the old collapse glyph must be gone');

  const css = readText(path.join('src', 'renderer', 'styles.css'));
  assert.ok(css.includes('#btn-rail-expand-lib .rail-riff-logo'), 'the rail mark needs an explicit size');
  assert.ok(css.includes('.sb-collapse-riff-logo'), 'the collapse mark needs an explicit size');
  assert.ok(
    css.includes(':not(.rail-riff-logo):not(.nav-badge)'),
    'the old nav-indicator hide rule must allow the Riff mark'
  );

  const mark = fs.readFileSync(path.join(root, 'assets', 'riff-mark.png'));
  assert.ok(mark.length > 0, 'the transparent R mark asset must exist');
});

test('About section shows Riff Rust branding without the old Riff wordmark', () => {
  const html = readText(path.join('src', 'renderer', 'index.html'));
  const start = html.indexOf('id="settings-section-about"');
  assert.ok(start >= 0, 'index.html must contain the About settings section');

  const credits = html.indexOf('class="settings-credits"', start);
  const about = html.slice(start, credits === -1 ? undefined : credits);

  assert.ok(about.includes('Riff Rust'), 'About section must show Riff Rust branding');
  assert.doesNotMatch(about, />Riff</, 'About section must not keep the standalone Riff wordmark');
  assert.doesNotMatch(about, /alt="Riff"/, 'About images must not keep the old Riff alt text');
});
