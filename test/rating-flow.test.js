'use strict';
// Voice rating on the Series screen, in the film Voice menu and on «Озвучка: …», through the fake Lampa (SPEC §4.7, §7).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var TWD = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
var DUNE2 = { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27' };
var ANIME = Object.assign({}, TWD, { genres: [{ id: 16 }], original_language: 'ja', external_ids: { imdb_id: 'tt22248376' } });
var EMPTY_SEARCH = '<html><body><div class="berrors">За Вашим запитом нічого не знайдено</div></body></html>';

function boot(opts) {
  var h = makeEnv(opts);
  h.plugin = create(h.env);
  h.plugin.start();
  return h;
}

function press(h, movie) {
  var root = h.cardRoot();
  h.openCard(root, movie);
  root.find('.view--uak').trigger('hover:enter');
}

function button(h, name) {
  return h.screen().find('.uak-series__btn--' + name);
}

function subtitles(select) {
  return select.items.map(function (i) { return i.subtitle || ''; });
}

function ratingCalls(h) {
  return h.calls.rating;
}

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

// The Walking Dead Seasons on uakino, the first one answering with the Frieren playlist and its «Рейтинг озвучень».
function uakinoScreen(h, rating) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: fixture('playlists-anime.json') });
  h.rate(rating || { ok: fixture('voice-stats-anime.html') });
  press(h, TWD);
  assert.equal(h.activeComponent(), 'uak_series');
}

test('uakino: the rating goes with the playlist, a POST to voice_statsr.php of the same host for the Title', function () {
  var h = boot();
  uakinoScreen(h);
  var playlist = h.calls.net.filter(function (c) { return /playlists\.php/.test(c.url); })[0];
  var newsId = /news_id=(\d+)/.exec(playlist.url)[1];
  var r = ratingCalls(h);
  assert.equal(r.length, 1);
  assert.equal(r[0].url, 'https://uakino.best/engine/ajax/voice_statsr.php');
  assert.equal(r[0].post, 'id=' + newsId + '&action=dostats');
  assert.equal(r[0].params.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(r[0].params.headers.Origin, 'https://uakino.best');
  assert.equal(r[0].params.headers.Referer, playlist.params.headers.Referer);
  loaderBalanced(h);
});

test('uakino: the Voice list shows each rating under its name, the button the rating of the shown Voice', function () {
  var h = boot();
  uakinoScreen(h);
  assert.equal(button(h, 'voice').text(), 'Озвучка: Amanogawa · 74,6 % · 👁 1 млн');
  button(h, 'voice').trigger('hover:enter');
  var s = h.lastSelect();
  assert.equal(s.items[0].title, 'Amanogawa (1-28)', 'the name as before');
  assert.deepEqual(subtitles(s), ['74,6 % · 👁 1 млн', '16,3 % · 👁 224 тис.', '7 % · 👁 96 тис.', '2,2 % · 👁 30 тис.',
    '0 % · 👁 242', '0 % · 👁 8', '']);
  s.onSelect(s.items[6]);
  assert.equal(button(h, 'voice').text(), 'Озвучка: субтитри | Робота Голосом', 'a Voice without rating looks as before');
});

test('uakino: a failed rating → the screen as before, no Noty, no subtitles', function () {
  var h = boot();
  uakinoScreen(h, { err: [{ status: 403, message: 'request error: 403' }] });
  assert.equal(button(h, 'voice').text(), 'Озвучка: Amanogawa');
  button(h, 'voice').trigger('hover:enter');
  assert.ok(h.lastSelect().items.every(function (i) { return !i.subtitle; }));
  assert.deepEqual(h.calls.noty, []);
  loaderBalanced(h);
});

test('uakino: a rating of unknown format ("error") is no rating', function () {
  var h = boot();
  uakinoScreen(h, { ok: 'error' });
  assert.equal(button(h, 'voice').text(), 'Озвучка: Amanogawa');
  assert.deepEqual(h.calls.noty, []);
});

test('a failed rating stays out of the Noty even under uak_debug; the console has it', function () {
  var h = boot({ store: { uak_debug: true } });
  uakinoScreen(h, { err: [{ status: 0, message: 'request error: timeout' }] });
  assert.ok(h.calls.noty.every(function (t) { return !/voice_statsr|failed/.test(t); }), 'noty: ' + h.calls.noty.join('\n'));
  assert.ok(h.calls.log.some(function (l) { return /rating/.test(l.join(' ')); }));
});

test('a hung rating holds the screen at most the grace time, then it opens without rating', function () {
  var h = boot();
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: fixture('playlists-anime.json') });
  h.rate({ never: true });
  press(h, TWD);
  assert.equal(h.activeComponent(), 'full', 'still waiting for the rating');
  h.tick(1499);
  assert.equal(h.activeComponent(), 'full');
  h.tick(1);
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(button(h, 'voice').text(), 'Озвучка: Amanogawa');
  assert.deepEqual(h.calls.noty, []);
  assert.equal(h.timers(), 0);
  loaderBalanced(h);
});

test('cancelling the loader while the rating hangs returns to the Card screen; the late timer does nothing', function () {
  var h = boot();
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: fixture('playlists-anime.json') });
  h.rate({ never: true });
  press(h, TWD);
  h.cancelLoading();
  h.tick(5000);
  assert.equal(h.activeComponent(), 'full');
  assert.deepEqual(h.calls.activity, []);
  loaderBalanced(h);
});

test('a playlist failure is the Noty it was; the rating does not hide it', function () {
  var h = boot();
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: '{"success":false,"message":"ERR_NOT_DATA"}' });
  h.respond({ err: [{ status: 403, message: 'request error: 403' }] });
  h.rate({ ok: fixture('voice-stats-anime.html') });
  press(h, TWD);
  assert.deepEqual(h.calls.noty, ['UAKino: плейлист не отримано']);
  assert.equal(h.timers(), 0);
  loaderBalanced(h);
});

test('a tab asks its rating once: a new tab requests it with its playlist, a tab opened before does not', function () {
  var h = boot();
  uakinoScreen(h);
  h.respond({ ok: fixture('playlists-serial.json') });
  h.rate({ ok: fixture('voice-stats-serial.html') });
  h.screen().find('.uak-tab').eq(1).trigger('hover:enter');
  assert.equal(ratingCalls(h).length, 2);
  assert.equal(button(h, 'voice').text(), 'Озвучка: DniproFilm · 85,5 % · 👁 22 тис.');
  var before = h.calls.net.length;
  h.screen().find('.uak-tab').eq(0).trigger('hover:enter');
  h.screen().find('.uak-tab').eq(1).trigger('hover:enter');
  assert.equal(h.calls.net.length, before, 'no request for opened tabs');
  assert.equal(ratingCalls(h).length, 2, 'nor their rating');
});

test('film: the Voice menu shows the rating under each Voice', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  h.rate({ ok: fixture('voice-stats-film.html') });
  press(h, DUNE2);
  var menu = h.lastSelect();
  assert.equal(menu.title, 'UAKino — Озвучка');
  assert.deepEqual(menu.items.map(function (i) { return i.title; }), ['багатоголосий закадровий', 'Дубляж Postmodern']);
  assert.deepEqual(subtitles(menu), ['95,1 % · 👁 3,9 млн', '4,9 % · 👁 204 тис.']);
  assert.equal(ratingCalls(h)[0].post, 'id=20673&action=dostats');
});

test('film: without a rating the Voice menu is as before', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE2);
  assert.deepEqual(subtitles(h.lastSelect()), ['', '']);
  assert.deepEqual(h.calls.noty, []);
});

function anihubScreen(h, rating) {
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  h.rate(rating || { ok: fixture('anihub-dub-ratings.json') });
  press(h, ANIME);
  assert.equal(h.activeComponent(), 'uak_series');
}

test('AniHub: dub-ratings of the Title comes from the site API with the key, alongside episode-sources', function () {
  var h = boot();
  anihubScreen(h);
  var r = ratingCalls(h);
  assert.equal(r.length, 1);
  assert.equal(r[0].url, 'https://anihub.in.ua/api/anime/4802/dub-ratings');
  assert.match(r[0].params.headers['X-API-Key'], /^[0-9a-f]{64}$/);
  assert.equal(r[0].post, false);
});

test('AniHub: ★ score and 👁 viewers on the list and the button; a Studio with no votes shows viewers only', function () {
  var h = boot();
  anihubScreen(h);
  assert.equal(button(h, 'voice').text(), 'Озвучка: FanVoxUA · ashdi · ★ 4,9 · 👁 47');
  button(h, 'voice').trigger('hover:enter');
  var s = h.lastSelect();
  var by = {};
  s.items.forEach(function (i) { by[i.title] = i.subtitle || ''; });
  assert.equal(by['Amanogawa · ashdi'], '★ 4,8 · 👁 179');
  assert.equal(by['Amanogawa · fenix'], '★ 4,8 · 👁 179');
  assert.equal(by['FutaShine · ashdi'], '👁 1');
  assert.equal(by['English · fenix · оригінал / субтитри'], '');
});

test('AniHub: an empty rating list or a 404 → Voices without rating, no Noty', function () {
  var h = boot();
  anihubScreen(h, { ok: fixture('anihub-dub-ratings-empty.json') });
  assert.equal(button(h, 'voice').text(), 'Озвучка: FanVoxUA · ashdi');
  var g = boot();
  anihubScreen(g, { err: [{ status: 404, message: 'request error: 404' }] });
  assert.equal(button(g, 'voice').text(), 'Озвучка: FanVoxUA · ashdi');
  assert.deepEqual(g.calls.noty, []);
});
