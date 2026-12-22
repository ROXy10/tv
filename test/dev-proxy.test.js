'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var http = require('node:http');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var zlib = require('node:zlib');
var vm = require('node:vm');
var devProxy = require('../tools/dev-proxy.js');
var build = require('../tools/build.js');

function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, '127.0.0.1', function () { resolve('http://127.0.0.1:' + server.address().port); });
  });
}

// Upstream that echoes what it received, plus a few canned routes.
function upstream() {
  var seen = [];
  var server = http.createServer(function (req, res) {
    var body = '';
    req.on('data', function (c) { body += c; });
    req.on('end', function () {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: body });
      if (req.url === '/403') { res.writeHead(403, { 'Content-Type': 'text/html' }); return res.end('cf block'); }
      if (req.url === '/redirect') { res.writeHead(302, { Location: '/final' }); return res.end(); }
      if (req.url === '/final') { res.writeHead(200); return res.end('landed'); }
      if (req.url === '/gzip') {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
        return res.end(zlib.gzipSync('<p>стиснуто</p>'));
      }
      if (req.url === '/huge') { res.writeHead(200, { 'Content-Length': String(3 * 1024 * 1024) }); return res.end(Buffer.alloc(3 * 1024 * 1024)); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  return { server: server, seen: seen };
}

async function setup(t) {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uak-proxy-'));
  var dist = path.join(dir, 'rkino.js');
  fs.writeFileSync(dist, '/* plugin */');
  var up = upstream();
  var upBase = await listen(up.server);
  var proxy = devProxy.createServer({ dist: dist, lampa: upBase + '/web', log: function () {} });
  var base = await listen(proxy);
  t.after(function () { up.server.close(); proxy.close(); proxy.closeAllConnections(); up.server.closeAllConnections(); });
  return { base: base, upBase: upBase, seen: up.seen };
}

function via(s, target) {
  return s.base + '/?url=' + encodeURIComponent(target);
}

test('answers the CORS preflight that X-Uak-H-* headers trigger', async function (t) {
  var s = await setup(t);
  var res = await fetch(via(s, s.upBase + '/x'), {
    method: 'OPTIONS',
    headers: { 'Origin': 'http://lampa.mx', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-uak-h-origin,x-uak-h-referer' }
  });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.match(res.headers.get('access-control-allow-methods'), /GET/);
  assert.match(res.headers.get('access-control-allow-methods'), /POST/);
  assert.equal(res.headers.get('access-control-allow-headers'), 'x-uak-h-origin,x-uak-h-referer');
  assert.equal(res.headers.get('access-control-allow-private-network'), 'true');
  assert.equal(s.seen.length, 0);
});

test('GET forwards only X-Uak-H-* headers, renamed, and returns body with CORS', async function (t) {
  var s = await setup(t);
  var res = await fetch(via(s, s.upBase + '/api?q=1'), {
    headers: {
      'Origin': 'http://lampa.mx',
      'X-Uak-H-Referer': 'https://uakino.best/a.html',
      'X-Uak-H-User-Agent': 'Mozilla/5.0 TV',
      'X-Uak-H-X-Requested-With': 'XMLHttpRequest'
    }
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(await res.json(), { ok: true });
  var got = s.seen[0];
  assert.equal(got.method, 'GET');
  assert.equal(got.url, '/api?q=1');
  assert.equal(got.headers['referer'], 'https://uakino.best/a.html');
  assert.equal(got.headers['user-agent'], 'Mozilla/5.0 TV');
  assert.equal(got.headers['x-requested-with'], 'XMLHttpRequest');
  assert.equal(got.headers['origin'], undefined);
  assert.equal(Object.keys(got.headers).filter(function (k) { return /^x-uak-h-/.test(k); }).length, 0);
});

test('POST forwards the body, method and the mapped Content-Type and Origin', async function (t) {
  var s = await setup(t);
  var res = await fetch(via(s, s.upBase + '/index.php?do=search'), {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain',
      'X-Uak-H-Content-Type': 'application/x-www-form-urlencoded',
      'X-Uak-H-Origin': 'https://uakino.best'
    },
    body: 'do=search&story=dune'
  });
  assert.equal(res.status, 200);
  var got = s.seen[0];
  assert.equal(got.method, 'POST');
  assert.equal(got.body, 'do=search&story=dune');
  assert.equal(got.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(got.headers['origin'], 'https://uakino.best');
  assert.equal(got.headers['user-agent'], 'Mozilla/5.0', 'native default User-Agent');
});

test('upstream status and body pass through', async function (t) {
  var s = await setup(t);
  var res = await fetch(via(s, s.upBase + '/403'));
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(await res.text(), 'cf block');
});

test('redirects are followed like the native client does', async function (t) {
  var s = await setup(t);
  var res = await fetch(via(s, s.upBase + '/redirect'));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'landed');
});

test('a gzip upstream body reaches the browser decoded, without Content-Encoding', async function (t) {
  var s = await setup(t);
  var res = await fetch(via(s, s.upBase + '/gzip'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-encoding'), null);
  assert.equal(await res.text(), '<p>стиснуто</p>');
});

test('Content-Length over 2 MiB becomes the native "[Response too large, skipped]" body', async function (t) {
  var s = await setup(t);
  var res = await fetch(via(s, s.upBase + '/huge'));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '[Response too large, skipped]');
});

test('serves the built plugin at /rkino.js', async function (t) {
  var s = await setup(t);
  var res = await fetch(s.base + '/rkino.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  var body = await res.text();
  assert.ok(body.endsWith('/* plugin */'), 'the build follows the dev prelude');
  assert.ok(body.indexOf("Lampa.Storage.set('uak_dev_proxy', '" + s.base + "/')") !== -1, 'the prelude points uak_dev_proxy at this proxy');
});

test('/rkino.version.txt is the Version embedded in the served build, not a file beside it', async function (t) {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uak-proxy-build-'));
  build.build(dir);
  fs.writeFileSync(path.join(dir, build.VERSION_FILE), 'ffffffff');
  var proxy = devProxy.createServer({ dist: path.join(dir, 'rkino.js'), log: function () {} });
  var base = await listen(proxy);
  t.after(function () { proxy.close(); proxy.closeAllConnections(); });

  var res = await fetch(base + '/' + build.VERSION_FILE);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  var version = await res.text();
  assert.match(version, /^[0-9a-f]{8}$/);

  // The served script runs as in a page without Lampa: the prelude skips, UAKCore stays global.
  var sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(await (await fetch(base + '/rkino.js')).text(), sandbox);
  assert.equal(sandbox.UAKCore.VERSION, version);
});

test('a dist without an embedded Version → no Version file (404)', async function (t) {
  var s = await setup(t);
  var res = await fetch(s.base + '/' + build.VERSION_FILE);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});

test('the dev prelude sets uak_dev_proxy in Lampa and is harmless without Lampa', async function (t) {
  var s = await setup(t);
  var body = await (await fetch(s.base + '/rkino.js')).text();
  var prelude = body.slice(0, body.length - '/* plugin */'.length);
  var set = {};
  new Function('window', 'Lampa', prelude)({}, { Storage: { set: function (k, v) { set[k] = v; } } });
  assert.deepEqual(set, { uak_dev_proxy: s.base + '/' });
  new Function('window', 'Lampa', prelude)({}, undefined);
});

test('/lampa/ mirrors web Lampa, so page and plugin share the 127.0.0.1 origin', async function (t) {
  var s = await setup(t);
  var res = await fetch(s.base + '/lampa/app.min.js?v=1');
  assert.equal(res.status, 200);
  assert.equal(s.seen[0].url, '/web/app.min.js?v=1');
  assert.deepEqual(await res.json(), { ok: true });
  assert.match(res.headers.get('content-type'), /json/);
});

test('/lampa without the slash redirects so relative assets resolve under /lampa/', async function (t) {
  var s = await setup(t);
  var res = await fetch(s.base + '/lampa', { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/lampa/');
});

test('missing or non-http url is a 400', async function (t) {
  var s = await setup(t);
  assert.equal((await fetch(s.base + '/')).status, 400);
  assert.equal((await fetch(s.base + '/?url=' + encodeURIComponent('file:///etc/passwd'))).status, 400);
});

test('unreachable upstream drops the connection, which the browser sees as status 0', async function (t) {
  var s = await setup(t);
  await assert.rejects(fetch(via(s, 'http://127.0.0.1:1/')));
});
