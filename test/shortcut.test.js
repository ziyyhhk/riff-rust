const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const lib = fs.readFileSync(path.join(__dirname, '..', 'src-tauri', 'src', 'lib.rs'), 'utf8');
const commands = fs.readFileSync(path.join(__dirname, '..', 'src-tauri', 'src', 'commands.rs'), 'utf8');

test('startup repairs Windows launcher shortcuts', () => {
  assert.ok(lib.includes('commands::repair_launcher_shortcuts();'));
  assert.ok(commands.includes('pub(crate) fn repair_launcher_shortcuts()'));
  assert.ok(commands.includes('programs.join("Startup\\\\Riff Rust.lnk")'));
  assert.ok(commands.includes('$s.TargetPath='));
});
