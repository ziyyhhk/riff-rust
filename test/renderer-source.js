const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'src', 'renderer');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

// Upstream v0.8.1 split the old monolithic app.js into modules/. Tests that
// used to inspect app.js now inspect the whole renderer source tree.
function allRendererJs() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith('.js')) files.push(p);
    }
  };
  walk(root);
  return files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
}

module.exports = { read, allRendererJs, root };
