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

test('icon.png is the same R logo as riff-rust-logo.png', () => {
  const icon = readBytes(path.join('assets', 'icon.png'));
  const logo = readBytes(path.join('assets', 'riff-rust-logo.png'));

  assert.ok(icon.equals(logo), 'assets/icon.png must be byte-for-byte the R logo');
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
