'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var core = require('../src/core.js');

test('native GET request is text with a 20 s timeout and no body', function () {
  var r = core.buildRequest('https://uakino.best/x', {}, '');
  assert.equal(r.url, 'https://uakino.best/x');
  assert.equal(r.post, false);
  assert.deepEqual(r.params, { dataType: 'text', timeout: 20000, headers: {} });
});

test('native request maps referer, origin, ajax and extra headers', function () {
  var r = core.buildRequest('https://uakino.best/engine/ajax/playlists.php', {
    referer: 'https://uakino.best/a.html',
    origin: 'https://uakino.best',
    ajax: true,
    headers: { 'X-API-Key': 'k' },
    timeout: 5000
  }, '');
  assert.deepEqual(r.params.headers, {
    'X-API-Key': 'k',
    'Referer': 'https://uakino.best/a.html',
    'Origin': 'https://uakino.best',
    'X-Requested-With': 'XMLHttpRequest'
  });
  assert.equal(r.params.timeout, 5000);
});

test('POST sends the string body as form-urlencoded with an explicit Content-Type', function () {
  var r = core.buildRequest('https://uakino.best/index.php?do=search', { post: 'do=search&story=dune' }, '');
  assert.equal(r.post, 'do=search&story=dune');
  assert.equal(r.params.headers['Content-Type'], 'application/x-www-form-urlencoded');
});

test('caller Content-Type wins over the POST default', function () {
  var r = core.buildRequest('https://h/x', { post: '{}', headers: { 'content-type': 'application/json' } }, '');
  assert.deepEqual(r.params.headers, { 'content-type': 'application/json' });
});

test('buildRequest does not mutate caller headers', function () {
  var h = { 'X-A': '1' };
  core.buildRequest('https://h/x', { headers: h, referer: 'https://h/' }, 'http://127.0.0.1:8787/');
  assert.deepEqual(h, { 'X-A': '1' });
});

test('dev proxy request goes to <proxy>?url=<enc> with X-Uak-H-* headers', function () {
  var r = core.buildRequest('https://uakino.best/index.php?do=search', {
    post: 'story=a b', origin: 'https://uakino.best'
  }, 'http://127.0.0.1:8787/');
  assert.equal(r.url, 'http://127.0.0.1:8787/?url=https%3A%2F%2Fuakino.best%2Findex.php%3Fdo%3Dsearch');
  assert.equal(r.post, 'story=a b');
  assert.deepEqual(r.params.headers, {
    'X-Uak-H-Origin': 'https://uakino.best',
    'X-Uak-H-Content-Type': 'application/x-www-form-urlencoded'
  });
});

test('dev proxy address without a trailing slash still yields /?url=', function () {
  var r = core.buildRequest('https://h/x', {}, 'http://127.0.0.1:8787');
  assert.equal(r.url, 'http://127.0.0.1:8787/?url=https%3A%2F%2Fh%2Fx');
});

test('Android HTTP error keeps the server status and message', function () {
  assert.deepEqual(
    core.classifyError({ status: 403, message: 'request error: Invalid response from server: 403 Forbidden' }),
    { status: 403, message: 'request error: Invalid response from server: 403 Forbidden' });
});

test('Android network failure or timeout is status 0', function () {
  assert.deepEqual(core.classifyError({ status: 0, message: 'request error: timeout' }),
    { status: 0, message: 'request error: timeout' });
});

test('"No Native request" (old APK, no status) is status 0', function () {
  assert.deepEqual(core.classifyError({ responseText: 'No Native request' }),
    { status: 0, message: 'No Native request' });
});

test('jqXHR failure from the dev path uses jqXHR.status and the exception text', function () {
  assert.deepEqual(core.classifyError({ status: 0, responseText: '', statusText: 'error' }, 'timeout'),
    { status: 0, message: 'timeout' });
  assert.deepEqual(core.classifyError({ status: 429, responseText: 'slow down', statusText: 'Too Many Requests' }, 'error'),
    { status: 429, message: 'error' });
});

test('missing error object is status 0', function () {
  assert.deepEqual(core.classifyError(undefined), { status: 0, message: '' });
});

test('"[Response too large, skipped]" body is an error, a normal body is not', function () {
  assert.deepEqual(core.bodyError('[Response too large, skipped]'),
    { status: core.ERR_TOO_LARGE, message: 'response too large' });
  assert.equal(core.bodyError('<html></html>'), null);
  assert.equal(core.bodyError(''), null);
});
