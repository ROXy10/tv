'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var os = require('node:os');
var crypto = require('node:crypto');
var childProcess = require('node:child_process');
var acorn = require('acorn');
var makeEnv = require('./helpers/fake-lampa.js');

var VERSION_FILE = require('../tools/build.js').VERSION_FILE;

var ROOT = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

['src/core.js', 'src/plugin.js', 'dist/rkino.js'].forEach(function (rel) {
  test(rel + ' is plain ES5', function () {
    var src = read(rel);
    assert.doesNotThrow(function () { acorn.parse(src, { ecmaVersion: 5 }); });
    assert.doesNotMatch(src, /\bPromise\b|\bfetch\s*\(/);
  });
});

// Version = first 8 hex of sha256 over core.js + plugin.js, as SPEC §3 defines it.
function srcVersion() {
  var hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(path.join(ROOT, 'src/core.js')));
  hash.update(fs.readFileSync(path.join(ROOT, 'src/plugin.js')));
  return hash.digest('hex').slice(0, 8);
}

function boot(code, script) {
  var h = makeEnv({ platform: 'browser', script: script });
  var sandbox = h.env;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'rkino.js' });
  return h;
}

function versionRow(h) {
  return h.calls.params.filter(function (p) { return /^Версія/.test(p.field.name); })[0].field.name;
}

function buildInto(dir) {
  childProcess.execFileSync(process.execPath, [path.join(ROOT, 'tools/build.js'), dir]);
  return {
    dist: fs.readFileSync(path.join(dir, 'rkino.js')),
    version: fs.readFileSync(path.join(dir, VERSION_FILE))
  };
}

test('dist is src/core.js and src/plugin.js with the Version of their content (run npm run build)', function () {
  var dist = read('dist/rkino.js');
  assert.ok(dist.indexOf(read('src/core.js')) === 0, 'dist starts with core.js');
  assert.ok(dist.endsWith(read('src/plugin.js')), 'dist ends with plugin.js');
  assert.match(srcVersion(), /^[0-9a-f]{8}$/);
  assert.equal(boot(dist).env.UAKCore.VERSION, srcVersion());
});

test('the Version file next to dist holds only the Version embedded in dist', function () {
  assert.equal(read('dist/' + VERSION_FILE), srcVersion());
});

test('the build is deterministic: rebuilding unchanged src gives the same bytes of both files', function () {
  var a = buildInto(fs.mkdtempSync(path.join(os.tmpdir(), 'rkino-build-')));
  var b = buildInto(fs.mkdtempSync(path.join(os.tmpdir(), 'rkino-build-')));
  assert.ok(a.dist.equals(b.dist));
  assert.ok(a.version.equals(b.version));
  assert.ok(a.dist.equals(fs.readFileSync(path.join(ROOT, 'dist/rkino.js'))), 'committed dist is up to date');
  assert.ok(a.version.equals(fs.readFileSync(path.join(ROOT, 'dist', VERSION_FILE))), 'committed Version file is up to date');
});

test('dist settings show «Версія: <8 hex>» of the build', function () {
  assert.equal(versionRow(boot(read('dist/rkino.js'))), 'Версія: ' + srcVersion());
});

test('§7: dist is at most 100 KB unminified', function () {
  var size = fs.statSync(path.join(ROOT, 'dist/rkino.js')).size;
  assert.ok(size <= 100 * 1024, 'dist/rkino.js is ' + size + ' bytes');
});

test('dist offers an update only when the Version file next to it differs from its own Version', function () {
  var script = 'https://cdn.jsdelivr.net/gh/roxy10/tv@0123abc/dist/rkino.js';
  [[srcVersion(), 'RKino: потрібен Android-застосунок Lampa'], ['ffffffff', null]].forEach(function (c) {
    var h = boot(read('dist/rkino.js'), script);
    h.respond({ ok: c[0] });
    var root = h.cardRoot();
    h.openCard(root);
    assert.deepEqual(h.calls.net.map(function (n) { return n.url; }), ['https://cdn.jsdelivr.net/gh/roxy10/tv@0123abc/dist/' + VERSION_FILE]);
    root.find('.view--uak').trigger('hover:enter');
    if (c[1]) assert.deepEqual([h.calls.select.length, h.calls.noty], [0, [c[1]]], 'same Version: the usual flow');
    else assert.equal(h.lastSelect().title, 'Є нова версія RKino');
  });
});

test('dist boots in a browser-like context and adds the button', function () {
  var h = boot(read('dist/rkino.js'));
  assert.equal(h.calls.components.length, 1);
  var root = h.cardRoot();
  h.openCard(root);
  root.find('.view--uak').trigger('hover:enter');
  assert.deepEqual(h.calls.noty, ['RKino: потрібен Android-застосунок Lampa']);
});
