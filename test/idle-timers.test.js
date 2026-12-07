const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('./renderer-source');

const audio = read('modules/audio.js');
const utils = read('modules/utils.js');
const styles = read('styles.css');

test('loudness normalize watcher only runs while the feature is enabled', () => {
  const start = audio.indexOf('function startNormalizeWatcher()');
  const stop = audio.indexOf('function stopNormalizeWatcher()');
  const sync = audio.indexOf('function syncNormalizeWatcher()');
  assert.ok(start >= 0, 'a startNormalizeWatcher must exist');
  assert.ok(stop >= 0, 'a stopNormalizeWatcher must exist');
  assert.ok(sync >= 0, 'a syncNormalizeWatcher must exist');
  assert.ok(audio.includes('window.riffSyncNormalizeWatcher = syncNormalizeWatcher;'), 'the settings toggle must be able to start/stop the watcher');
  assert.ok(audio.includes('syncNormalizeWatcher();'), 'the watcher state must be initialized from the saved setting at startup');

  const tickStart = audio.indexOf('normalizeWatchTimer = setInterval', start);
  const tickEnd = audio.indexOf('}, 100);', tickStart);
  assert.ok(tickStart >= 0 && tickEnd > tickStart, 'the watcher tick must stay a 100ms interval');
  const tick = audio.slice(tickStart, tickEnd);
  assert.ok(!tick.includes('localStorage'), 'the 100ms tick must not read localStorage every time');
  assert.ok(!tick.includes('normalizeEnabled()'), 'the 100ms tick must not re-check the setting every time');
});

test('normalize toggle and audio reset keep the watcher in sync', () => {
  const calls = utils.split('riffSyncNormalizeWatcher').length - 1;
  assert.ok(calls >= 2, 'both the toggle and the reset handler must sync the watcher');
});

test('queue panel polling sleeps while the panel is closed or the app is hidden', () => {
  const refreshStart = audio.indexOf('const refresh = (animateSwitch = false) => {');
  assert.ok(refreshStart >= 0, 'queue refresh must exist');
  const refreshBlock = audio.slice(refreshStart, audio.indexOf('window.refreshQueuePanel', refreshStart));
  const openCheck = refreshBlock.indexOf("panel.classList.contains('open')");
  const syncSwitch = refreshBlock.indexOf('syncAutoplaySwitch();');
  assert.ok(openCheck >= 0, 'refresh must check whether the panel is open');
  assert.ok(syncSwitch >= 0 && openCheck < syncSwitch, 'the open check must run before any DOM/storage work');

  const timerStart = audio.indexOf("setInterval(() => refresh(false), 700);");
  const guardedTimer = "if (document.hidden || !panel.classList.contains('open')) return;";
  assert.ok(timerStart < 0, 'the old unguarded 700ms interval must be gone');
  assert.ok(audio.includes(guardedTimer), 'the 700ms poll must skip closed/hidden states');
});

test('last.fm authorization polling stops after a bounded number of attempts', () => {
  const pollStart = audio.indexOf('lastfmState.pollTimer = setInterval');
  assert.ok(pollStart >= 0, 'last.fm auth polling must exist');
  const pollBlock = audio.slice(pollStart, pollStart + 1200);
  assert.ok(pollBlock.includes('pollAttempts'), 'polling must count its attempts');
  assert.ok(/pollAttempts > \d+/.test(pollBlock), 'polling must stop after a maximum number of attempts');
  assert.ok(pollBlock.includes('clearInterval(lastfmState.pollTimer)'), 'stopping must clear the poll timer');
});

test('vinyl spin pauses while unfocused, hidden, or in performance mode', () => {
  assert.ok(styles.includes('body.unfocused .cover-container.spinning'), 'unfocused windows must pause the vinyl spin');
  assert.ok(styles.includes('body.app-paused .cover-container.spinning'), 'a paused app must pause the vinyl spin');
  assert.ok(styles.includes('body.perf .cover-container.spinning'), 'performance mode must pause the vinyl spin');
});
