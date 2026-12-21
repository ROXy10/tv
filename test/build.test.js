'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var acorn = require('acorn');
var makeEnv = require('./helpers/fake-lampa.js');

var ROOT = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

['src/core.js', 'src/plugin.js', 'dist/uakino-lite.js'].forEach(function (rel) {
  test(rel + ' is plain ES5', function () {
    var src = read(rel);
    assert.doesNotThrow(function () { acorn.parse(src, { ecmaVersion: 5 }); });
    assert.doesNotMatch(src, /\bPromise\b|\bfetch\s*\(/);
  });
});

test('dist is the build of src/core.js + src/plugin.js (run npm run build)', function () {
  assert.equal(read('dist/uakino-lite.js'), read('src/core.js') + read('src/plugin.js'));
});

test('§7: dist is at most 100 KB unminified', function () {
  var size = fs.statSync(path.join(ROOT, 'dist/uakino-lite.js')).size;
  assert.ok(size <= 100 * 1024, 'dist/uakino-lite.js is ' + size + ' bytes');
});

test('dist boots in a browser-like context and adds the button', function () {
  var h = makeEnv({ platform: 'browser' });
  var sandbox = h.env;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('dist/uakino-lite.js'), sandbox, { filename: 'uakino-lite.js' });
  assert.equal(h.calls.components.length, 1);
  var root = h.cardRoot();
  h.openCard(root);
  root.find('.view--uak').trigger('hover:enter');
  assert.deepEqual(h.calls.noty, ['UAKino: потрібен Android-застосунок Lampa']);
});
