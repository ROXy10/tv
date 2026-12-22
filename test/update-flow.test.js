'use strict';
// Offer to update to a new Release on the Card screen (SPEC §4.9, T20), through the fake Lampa.
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var core = require('../src/core.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var PAGES = 'https://roxy10.github.io/tv/dist/';
// Lampa appends reset, email, logged and origin to a plugin URL.
var SCRIPT = PAGES + 'rkino.js?reset=0.42&logged=false&origin=bGFtcGE%3D';
var VERSION_URL = PAGES + core.VERSION_FILE;
var OWN = '1a2b3c4d';
var RELEASE = '9f8e7d6c';
var DUNE2 = { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27' };
var HOUR = 60 * 60 * 1000;
var MIN15 = 15 * 60 * 1000;

/** opts.script / opts.version override the own script address and the embedded Version (null = none). */
function boot(opts) {
  opts = opts || {};
  var h = makeEnv({ script: 'script' in opts ? opts.script : SCRIPT, store: opts.store, at: opts.at, platform: opts.platform });
  // As tools/build.js does: UAKCore.VERSION is set before plugin.js runs.
  core.VERSION = 'version' in opts ? opts.version : OWN;
  try {
    create(h.env).start();
  } finally {
    delete core.VERSION;
  }
  return h;
}

/** Lampa after location.reload(): a fresh plugin over the same Storage, ms later; opts.version = the build the CDN gave. */
function reboot(h, ms, opts) {
  return boot(Object.assign({ store: h.store, at: h.now() + ms }, opts));
}

/** «Оновити зараз» on a new Release, then the reload ms later, where the CDN still gave the old rkino.js. */
function updateToStale(ms) {
  var h = boot();
  h.respond({ ok: RELEASE });
  pressRKino(openCard(h));
  pick(h, 'Оновити зараз');
  return reboot(h, ms);
}

function openCard(h, movie) {
  return h.showCard(h.cardRoot(), movie || DUNE2);
}

function pressRKino(screen) {
  screen.root.find('.uak-flag').trigger('hover:enter');
}

function pick(h, title) {
  var s = h.lastSelect();
  var item = s.items.filter(function (i) { return i.title === title; })[0];
  assert.ok(item, 'menu item ' + title + ' in ' + s.items.map(function (i) { return i.title; }));
  s.onSelect(item);
}

function urls(h) {
  return h.calls.net.map(function (n) { return n.url; });
}

test('T20: a new Release → «Є нова версія RKino» before the search → «Оновити зараз» reloads Lampa', function () {
  var h = boot();
  h.respond({ ok: RELEASE });
  var screen = openCard(h);
  assert.deepEqual(urls(h), [VERSION_URL], 'the Version file is asked on the Card screen');
  pressRKino(screen);
  var menu = h.lastSelect();
  assert.equal(menu.title, 'Є нова версія RKino');
  assert.deepEqual(menu.items.map(function (i) { return i.title; }), ['Оновити зараз', 'Пізніше']);
  assert.deepEqual(urls(h), [VERSION_URL], 'no search before the answer');
  pick(h, 'Оновити зараз');
  assert.equal(h.calls.reload, 1);
  assert.deepEqual(urls(h), [VERSION_URL]);
  assert.deepEqual(h.calls.noty, []);
});

test('«Оновити зараз» writes uak_update — the Release Version and the time — before the reload', function () {
  var h = boot();
  h.respond({ ok: RELEASE });
  var screen = openCard(h);
  h.tick(5000);
  pressRKino(screen);
  pick(h, 'Оновити зараз');
  assert.deepEqual(h.store.uak_update, { version: RELEASE, t: Date.UTC(2026, 11, 22, 12, 0, 5) });
});

test('after the reload the CDN still gives the old build, < 15 min → no update menu, the search goes on', function () {
  var h = updateToStale(30 * 1000);
  h.respond({ ok: RELEASE });
  var screen = openCard(h);
  assert.deepEqual(urls(h), [VERSION_URL], 'the first Card after the reload asks');
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  h.tick(MIN15 - 30 * 1000 - 1);
  pressRKino(screen);
  assert.equal(h.calls.net[1].url, 'https://uakino.best/index.php?do=search');
  assert.equal(h.calls.select.length, 1);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
});

test('15 min after «Оновити зараз» the same Release Version is offered again', function () {
  var h = updateToStale(30 * 1000);
  h.respond({ ok: RELEASE });
  var screen = openCard(h);
  h.tick(MIN15 - 30 * 1000);
  pressRKino(screen);
  assert.equal(h.lastSelect().title, 'Є нова версія RKino');
  assert.deepEqual(urls(h), [VERSION_URL], 'no search before the answer');
});

test('right after the reload the Release Version is another one → the menu at once', function () {
  var h = updateToStale(30 * 1000);
  h.respond({ ok: 'abcdef01' });
  pressRKino(openCard(h));
  assert.equal(h.lastSelect().title, 'Є нова версія RKino');
});

test('garbage or an old format in uak_update counts as no record', function () {
  var junk = ['', 'garbage', 42, null, [], { version: RELEASE }, { version: RELEASE, t: 'now' }, { v: RELEASE, t: Date.UTC(2026, 11, 22, 12) }];
  junk.forEach(function (value) {
    var h = boot({ store: { uak_update: value } });
    h.respond({ ok: RELEASE });
    pressRKino(openCard(h));
    assert.equal(h.lastSelect().title, 'Є нова версія RKino', JSON.stringify(value));
  });
});

test('«Пізніше» → the usual search starts; the next Card does not offer that Version again', function () {
  var h = boot();
  h.respond({ ok: RELEASE });
  var screen = openCard(h);
  pressRKino(screen);
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  pick(h, 'Пізніше');
  assert.equal(h.calls.reload, 0);
  assert.equal(h.calls.net[1].url, 'https://uakino.best/index.php?do=search', 'search after «Пізніше»');
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');

  var net = h.calls.net.length;
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  pressRKino(openCard(h));
  assert.equal(h.calls.net[net].url, 'https://uakino.best/index.php?do=search', 'straight to the search, no Version request');
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  assert.equal(h.calls.select.filter(function (s) { return s.title === 'Є нова версія RKino'; }).length, 1);
});

test('«Пізніше» without the Android app → the Android Noty and the remote back on the Card screen', function () {
  var h = boot({ platform: 'browser' });
  h.respond({ ok: RELEASE });
  pressRKino(openCard(h));
  pick(h, 'Пізніше');
  assert.deepEqual(h.calls.noty, ['RKino: потрібен Android-застосунок Lampa']);
  assert.equal(h.Lampa.Controller.enabled().name, 'full_start', 'not left on the hidden Select');
  assert.deepEqual(urls(h), [VERSION_URL], 'no search');
});

test('«Назад» in the update menu → the Card screen without a search, and the Version is deferred', function () {
  var h = boot();
  h.respond({ ok: RELEASE });
  var screen = openCard(h);
  pressRKino(screen);
  h.lastSelect().onBack();
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'full_start');
  assert.deepEqual(urls(h), [VERSION_URL], 'no search');
  assert.equal(h.calls.reload, 0);

  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  pressRKino(screen);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка', 'the next press searches');
});

test('the same Version as the Release → no update menu', function () {
  var h = boot();
  h.respond({ ok: OWN });
  var screen = openCard(h);
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  pressRKino(screen);
  assert.equal(h.calls.select.length, 1);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
});

test('the Version file failed or is not a Version → no menu and no Noty', function () {
  [{ err: [{ status: 0 }, 'timeout'] }, { err: [{ status: 404 }] }, { ok: '' }, { ok: '<html>Not Found</html>' }].forEach(function (answer) {
    var h = boot({ store: { uak_debug: true } });
    h.respond(answer);
    var screen = openCard(h);
    h.respond({ ok: fixture('search-dune-uk.html') });
    h.respond({ ok: fixture('playlists-film.json') });
    pressRKino(screen);
    assert.equal(h.lastSelect().title, 'UAKino — Озвучка', JSON.stringify(answer));
    // uak_debug shows steps as Noty; a failed request of the check stays in the console.
    assert.ok(h.calls.noty.every(function (t) { return t.indexOf(core.VERSION_FILE) === -1; }), JSON.stringify(answer));
  });
});

test('no answer yet when «RKino» is pressed → the search goes on without waiting', function () {
  var h = boot();
  h.hold();
  var screen = openCard(h);
  pressRKino(screen);
  assert.equal(h.calls.net[1].url, 'https://uakino.best/index.php?do=search');
  assert.equal(h.calls.select.length, 0);
});

test('a second Card within the hour asks nothing; after the hour it asks again', function () {
  var h = boot();
  h.respond({ ok: OWN });
  openCard(h);
  h.tick(HOUR - 1);
  openCard(h, { id: 2, title: 'Інша' });
  assert.deepEqual(urls(h), [VERSION_URL]);
  h.tick(1);
  h.respond({ ok: RELEASE });
  var screen = openCard(h, { id: 3, title: 'Третя' });
  assert.deepEqual(urls(h), [VERSION_URL, VERSION_URL]);
  pressRKino(screen);
  assert.equal(h.lastSelect().title, 'Є нова версія RKino');
});

test('no own script address (a copy from Lampa\'s cache) or no embedded Version → nothing is asked', function () {
  [{ script: null }, { script: '' }, { version: undefined }].forEach(function (opts) {
    var h = boot(opts);
    openCard(h);
    assert.deepEqual(urls(h), [], JSON.stringify(opts));
  });
});

test('the Version file is asked on the own script\'s host and folder, quietly and with a short timeout', function () {
  var cases = [
    ['https://cdn.jsdelivr.net/gh/roxy10/tv@0123abc/dist/rkino.js', 'https://cdn.jsdelivr.net/gh/roxy10/tv@0123abc/dist/rkino.version.txt'],
    ['http://127.0.0.1:8787/rkino.js?reset=1', 'http://127.0.0.1:8787/rkino.version.txt']
  ];
  cases.forEach(function (c) {
    var h = boot({ script: c[0] });
    openCard(h);
    assert.deepEqual(urls(h), [c[1]]);
    assert.ok(h.calls.net[0].params.timeout <= 5000, 'short timeout');
  });
});
