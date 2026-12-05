const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const commands = fs.readFileSync(
  path.join(__dirname, '..', 'src-tauri', 'src', 'commands.rs'),
  'utf8'
);

function commandSection(startMarker, endMarker) {
  const start = commands.indexOf(startMarker);
  const end = commands.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Could not isolate ${startMarker}`);
  return commands.slice(start, end);
}

test('list_themes returns file CSS for renderer previews and enabled styles', () => {
  const listThemes = commandSection('pub fn list_themes()', 'pub fn import_themes');
  assert.ok(listThemes.includes('fs::read_to_string(&path)'), 'list_themes must read each CSS file');
  assert.ok(listThemes.includes('"css":'), 'list_themes must include the CSS in each theme object');
});

test('import_themes returns imported CSS for immediate previews and toggling', () => {
  const importThemes = commandSection('pub fn import_themes', '/// Install a theme supplied as raw CSS');
  assert.ok(importThemes.includes('fs::read_to_string(&src)'), 'import_themes must read the imported CSS file');
  assert.ok(importThemes.includes('"css":'), 'import_themes must include the CSS in each theme object');
});
