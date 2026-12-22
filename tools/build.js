#!/usr/bin/env node
'use strict';
/*
 * Build (SPEC §3, §8.1). Dependency-free.
 *   <out>/rkino.js          = src/core.js + "UAKCore.VERSION = '<Version>';" + src/plugin.js
 *   <out>/rkino.version.txt = the Version alone, next to rkino.js
 * Version = first 8 hex of sha256 over core.js + plugin.js, so the same src gives the same bytes.
 * Usage: node tools/build.js [outDir]; outDir defaults to dist/.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { VERSION_FILE } = require('../src/core.js');

const ROOT = path.join(__dirname, '..');

function build(outDir) {
  const core = fs.readFileSync(path.join(ROOT, 'src', 'core.js'));
  const plugin = fs.readFileSync(path.join(ROOT, 'src', 'plugin.js'));
  const version = crypto.createHash('sha256').update(core).update(plugin).digest('hex').slice(0, 8);
  // Between the two files: UAKCore exists by then, and plugin.js reads it on its synchronous start.
  const line = Buffer.from(`UAKCore.VERSION = '${version}';\n`);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'rkino.js'), Buffer.concat([core, line, plugin]));
  fs.writeFileSync(path.join(outDir, VERSION_FILE), version);
  return version;
}

/** The Version that build() embedded in a rkino.js text, or null when there is none. */
function embeddedVersion(js) {
  const m = /^UAKCore\.VERSION = '([0-9a-f]{8})';$/m.exec(String(js));
  return m ? m[1] : null;
}

if (require.main === module) {
  const out = path.resolve(process.argv[2] || path.join(ROOT, 'dist'));
  console.log(`RKino ${build(out)} -> ${out}`);
}

module.exports = { build, embeddedVersion, VERSION_FILE };
