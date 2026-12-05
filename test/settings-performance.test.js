const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./renderer-source');

const ui = read('modules/ui.js');
const theme = read('modules/theme.js');
const visualizer = read('modules/visualizer.js');
const styles = read('styles.css');

test('visible renderer does not force GC on a periodic timer', () => {
  assert.ok(
    !visualizer.includes('setInterval(triggerRendererMemoryTrim'),
    'visible rendering must not be interrupted by a recurring synchronous GC'
  );
  assert.ok(
    visualizer.includes("window.addEventListener('blur'") &&
      visualizer.includes('setTimeout(triggerRendererMemoryTrim, 800)'),
    'memory cleanup must remain available when the window loses focus'
  );
});

test('settings theme indicators batch layout reads before style writes', () => {
  const start = ui.indexOf('function syncAllThemeToggleIndicators()');
  const end = ui.indexOf('window.syncAllThemeToggleIndicators = syncAllThemeToggleIndicators;', start);
  assert.ok(start >= 0 && end > start, 'theme indicator synchronizer must exist');
  const fn = ui.slice(start, end);
  const layouts = fn.indexOf('const layouts');
  const writeLoop = fn.indexOf('for (const entry of layouts)');
  assert.ok(layouts >= 0, 'geometry must be collected into layouts');
  assert.ok(writeLoop > layouts, 'the style write loop must follow geometry collection');
  assert.ok(
    fn.indexOf('getBoundingClientRect()', layouts) > layouts &&
      fn.indexOf('getBoundingClientRect()', layouts) < writeLoop,
    'all geometry reads must happen before the write loop'
  );
});

test('settings modal suspends and restores the custom background video', () => {
  assert.ok(
    theme.includes('window.syncBgVideoPlayback = syncBgVideoPlayback;'),
    'background-video synchronization must be callable by the settings modal'
  );
  assert.ok(
    theme.includes("document.body.classList.contains('settings-open')"),
    'an open settings modal must pause the background video'
  );

  const openStart = ui.indexOf('function openSettingsModal(cat)');
  const openEnd = ui.indexOf('window.openSettingsModal = openSettingsModal;', openStart);
  const closeStart = ui.indexOf('function closeSettingsModal()');
  const closeEnd = ui.indexOf('window.closeSettingsModal = closeSettingsModal;', closeStart);
  assert.ok(openStart >= 0 && openEnd > openStart, 'settings open function must exist');
  assert.ok(closeStart >= 0 && closeEnd > closeStart, 'settings close function must exist');
  const open = ui.slice(openStart, openEnd);
  const close = ui.slice(closeStart, closeEnd);

  assert.ok(open.includes("classList.add('settings-open')"), 'opening settings must mark the modal open');
  assert.ok(open.includes('settingsBgVideoResume = bgVideo ? !bgVideo.paused : null'), 'opening must capture pre-open playback state');
  assert.ok(open.includes('window.syncBgVideoPlayback();'), 'opening settings must synchronize video playback');
  assert.ok(close.includes("classList.remove('settings-open')"), 'closing settings must clear the modal state');
  assert.ok(close.includes('const wasSettingsOpen ='), 'video restoration must be conditional on an actually open modal');
  assert.ok(
    close.includes('if (wasSettingsOpen && typeof window.syncBgVideoPlayback'),
    'a no-op close must not start a previously paused background video'
  );
  assert.ok(close.includes('window.syncBgVideoPlayback();'), 'closing settings must restore video playback');
  assert.ok(close.includes('settingsBgVideoResume === false'), 'a video paused before opening must remain paused');
  assert.ok(close.includes('bgVideo.pause()'), 'restoring pre-open state must explicitly preserve a paused video');
});

test('decorative animations stop while idle or hidden', () => {
  assert.match(
    styles,
    /\.play-loading-dots\s*\{[^}]*display:\s*none;/,
    'the invisible playbar spinner must not keep animating'
  );
  assert.ok(
    styles.includes('body:not(.is-playing) .bg-mesh-layer'),
    'the blurred mesh layer must pause when nothing is playing'
  );
  assert.ok(
    styles.includes('body:not(.is-playing) .cover-bg-blob'),
    'the blurred cover-background blobs must pause when nothing is playing'
  );
  assert.ok(
    styles.includes('.modal-backdrop.hidden .mesh-preview-bg'),
    'the mesh preview must pause while its modal is hidden'
  );
});

test('settings categories do not animate the entire large section', () => {
  assert.ok(
    styles.includes('.settings-section:not(.cat-hidden) { animation: none; }'),
    'category switches must not repaint the whole section through settingsIn'
  );
  assert.ok(
    !styles.includes('.settings-section:not(.cat-hidden) { animation: settingsIn'),
    'the measured settingsIn animation must stay removed from large category content'
  );
});
