'use strict';
// uakino open() falling back to the Title page (SPEC §4.4), through the fake Lampa.
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var DUNE2 = { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27' };
var DUNE2_URL = 'https://uakino.best/filmy/genre-action/20673-dyuna-chastina-druga.html';
var NO_DATA = '{"success":false,"message":"ERR_NOT_DATA"}';

function boot(opts) {
  var h = makeEnv(opts);
  create(h.env).start();
  return h;
}

// Search auto-selects «Дюна: Частина друга» (news_id 20673); then come `responses`, in request order.
function openDune(h, responses) {
  h.respond({ ok: fixture('search-dune-uk.html') });
  responses.forEach(h.respond);
  var root = h.cardRoot();
  h.openCard(root, DUNE2);
  root.find('.view--uak').trigger('hover:enter');
}

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

test('playlists.php without data → Title page with Accept-Language → its ashdi iframe plays', function () {
  var h = boot();
  openDune(h, [{ ok: NO_DATA }, { ok: fixture('title-film-iframe.html') }, { ok: fixture('ashdi-film.html') }]);

  var page = h.calls.net[2];
  assert.equal(page.url, DUNE2_URL);
  assert.equal(page.post, false);
  assert.equal(page.params.headers['Accept-Language'], 'uk,en;q=0.8', 'Cloudflare challenges Title pages without it');
  assert.equal(page.params.headers['X-Requested-With'], undefined);
  assert.equal(h.calls.net[3].url, 'https://ashdi.vip/vod/312277');
  assert.equal(h.calls.select.length, 0, 'a single Voice plays at once');
  assert.equal(h.calls.play.length, 1);
  assert.equal(h.calls.play[0].title, 'Дюна: Частина друга — багатоголосий закадровий | LeDoyen');
  assert.deepEqual(h.calls.noty, []);
  loaderBalanced(h);
});

test('403 from Cloudflare on the Title page → "плейлист не отримано", back on the Card screen', function () {
  var h = boot();
  openDune(h, [{ ok: NO_DATA }, { err: [{ status: 403, message: 'request error: 403' }] }]);
  assert.equal(h.calls.net.length, 3);
  assert.deepEqual(h.calls.noty, ['UAKino: плейлист не отримано']);
  assert.deepEqual(h.calls.toggle, ['full_start']);
  loaderBalanced(h);
});

test('a Title page with no player, xfield or iframe → "плейлист не отримано"', function () {
  var h = boot();
  openDune(h, [{ ok: NO_DATA }, { ok: fixture('title-film.html') }]);
  assert.equal(h.calls.net.length, 3);
  assert.deepEqual(h.calls.noty, ['UAKino: плейлист не отримано']);
  loaderBalanced(h);
});

test('data-xfname other than "playlist" → playlists.php again with that xfield → Voice menu', function () {
  var h = boot();
  var page = fixture('title-film.html').replace('data-xfname="playlist"', 'data-xfname="playlist_ua"');
  openDune(h, [{ ok: NO_DATA }, { ok: page }, { ok: fixture('playlists-film.json') }]);
  assert.match(h.calls.net[3].url, /^https:\/\/uakino\.best\/engine\/ajax\/playlists\.php\?news_id=20673&xfield=playlist_ua&time=\d+$/);
  assert.equal(h.calls.net[3].params.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  assert.equal(h.lastSelect().items.length, 2);
  loaderBalanced(h);
});

test('the xfield retry failing too → "плейлист не отримано"', function () {
  var h = boot();
  var page = fixture('title-film.html').replace('data-xfname="playlist"', 'data-xfname="playlist_ua"');
  openDune(h, [{ ok: NO_DATA }, { ok: page }, { ok: NO_DATA }]);
  assert.equal(h.calls.net.length, 4);
  assert.deepEqual(h.calls.noty, ['UAKino: плейлист не отримано']);
  loaderBalanced(h);
});

test('a network error on playlists.php also falls back to the Title page', function () {
  var h = boot();
  openDune(h, [{ err: [{ status: 0, message: 'request error: timeout' }] }, { ok: fixture('title-film-iframe.html') },
    { ok: fixture('ashdi-film.html') }]);
  assert.equal(h.calls.net[2].url, DUNE2_URL);
  assert.equal(h.calls.play.length, 1);
  assert.deepEqual(h.calls.noty, []);
});

test('§6: a search href off the uak_host host → no Title page request, "плейлист не отримано"', function () {
  var h = boot();
  var search = fixture('search-dune-uk.html').split(DUNE2_URL).join('https://evil.example/filmy/20673-dyuna-chastina-druga.html');
  h.respond({ ok: search });
  h.respond({ ok: NO_DATA });
  var root = h.cardRoot();
  h.openCard(root, DUNE2);
  root.find('.view--uak').trigger('hover:enter');
  assert.match(h.calls.net[1].url, /^https:\/\/uakino\.best\/engine\/ajax\/playlists\.php\?news_id=20673&/);
  assert.equal(h.calls.net.length, 2, 'the foreign Title page is never requested');
  assert.deepEqual(h.calls.noty, ['UAKino: плейлист не отримано']);
  loaderBalanced(h);
});

test('cancel while the Title page loads closes the loader once and returns to the Card screen', function () {
  var h = boot();
  openDune(h, [{ ok: NO_DATA }]);
  assert.equal(h.calls.net.length, 3, 'the Title page request never answers');
  h.cancelLoading();
  assert.deepEqual(h.calls.toggle, ['full_start']);
  assert.deepEqual(h.calls.noty, []);
  loaderBalanced(h);
});

function tortugaPlaylist() {
  return JSON.stringify({ success: true, response: '<div class="playlists-player"><div class="playlists-lists"></div>' +
    '<div class="playlists-videos"><div class="playlists-items"><ul>' +
    '<li data-file="https://ashdi.vip/vod/9" data-id="0">Дубляж</li><li data-file="https://tortuga.wtf/vod/7" data-id="0">Інший</li>' +
    '</ul></div></div></div>' });
}

test('other-player Episodes are skipped and logged under uak_debug', function () {
  var h = boot({ store: { uak_debug: true } });
  openDune(h, [{ ok: tortugaPlaylist() }, { ok: fixture('ashdi-film.html') }]);
  assert.equal(h.calls.play.length, 1, 'the ashdi Voice is the only one, so it plays at once');
  assert.ok(h.calls.log.some(function (args) {
    return args.join(' ') === 'UAK: skipped: player not supported https://tortuga.wtf/vod/7';
  }), JSON.stringify(h.calls.log));
});

test('without uak_debug the skipped player is not logged', function () {
  var h = boot();
  openDune(h, [{ ok: tortugaPlaylist() }, { ok: fixture('ashdi-film.html') }]);
  assert.deepEqual(h.calls.log, []);
});
