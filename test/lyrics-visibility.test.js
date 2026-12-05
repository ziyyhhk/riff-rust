const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./renderer-source');

const lyrics = read('modules/lyrics.js');
const theme = read('modules/theme.js');

test('fullscreen lyrics toggle refreshes already loaded panel state', () => {
  assert.ok(
    lyrics.includes('function syncRightPanelLyricsForCurrentTrack()'),
    'lyrics.js must define the current-track panel synchronizer'
  );
  assert.ok(
    lyrics.includes('window.syncRightPanelLyricsForCurrentTrack = syncRightPanelLyricsForCurrentTrack;'),
    'the panel synchronizer must be available to the theme toggle'
  );
  assert.ok(lyrics.includes('state.lyricsLoaded'), 'loaded lyrics must drive the panel state');
  assert.ok(lyrics.includes('!line.isGap'), 'gap rows must not count as displayable lyrics');
  assert.ok(lyrics.includes("String(line.text || '').trim()"), 'blank lyric rows must not count as displayable lyrics');
  assert.ok(
    lyrics.includes('setRightPanelLyricsEmptySmooth(!hasLyrics)'),
    'the helper must reuse the existing panel-state transition'
  );

  const start = theme.indexOf("btnLyricsFullscreenOnly.addEventListener('click'");
  const end = theme.indexOf('});', start);
  assert.ok(start >= 0 && end > start, 'fullscreen-only click handler must exist');
  const handler = theme.slice(start, end);
  assert.ok(
    handler.includes('window.syncRightPanelLyricsForCurrentTrack();'),
    'the preference toggle must immediately synchronize already-loaded lyrics'
  );
});
