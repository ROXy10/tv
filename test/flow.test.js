'use strict';
// Button press → search → Titles / Voice menus → ashdi → Player, through the fake Lampa.
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var DUNE2 = { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27' };
var FILM_FILE = 'https://ashdi.vip/video21/3/films/dune._part_two_2024_webdlrip_1080p_2xukr.eng_sub.eng_hurtom_124579/hls/BKiBlHaMlvtVhA7+AA==/index.m3u8';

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

function pick(h, title) {
  var s = h.lastSelect();
  var item = s.items.filter(function (i) { return i.title === title; })[0];
  assert.ok(item, 'menu item ' + title + ' in ' + s.items.map(function (i) { return i.title; }));
  s.onSelect(item);
}

function titles(select) {
  return select.items.map(function (i) { return i.title; });
}

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

test('T1: exact film name → auto-selected Title → Voice menu → ashdi → Player', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE2);

  assert.equal(h.calls.net.length, 2, 'search stops after the auto-select');
  assert.equal(h.calls.net[0].url, 'https://uakino.best/index.php?do=search');
  assert.equal(h.calls.net[0].post, 'do=search&subaction=search&story=' + encodeURIComponent('Дюна: Частина друга'));
  assert.equal(h.calls.net[0].params.headers.Origin, 'https://uakino.best');
  assert.match(h.calls.net[1].url, /^https:\/\/uakino\.best\/engine\/ajax\/playlists\.php\?news_id=20673&xfield=playlist&time=\d+$/);
  assert.equal(h.calls.net[1].params.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(h.calls.net[1].params.headers.Referer, 'https://uakino.best/filmy/genre-action/20673-dyuna-chastina-druga.html');

  var menu = h.lastSelect();
  assert.equal(menu.title, 'UAKino — Озвучка');
  assert.deepEqual(titles(menu), ['багатоголосий закадровий', 'Дубляж Postmodern']);

  h.respond({ ok: fixture('ashdi-film.html') });
  pick(h, 'багатоголосий закадровий');
  assert.equal(h.calls.net[2].url, 'https://ashdi.vip/vod/124579');
  assert.equal(h.calls.net[2].params.headers.Referer, 'https://uakino.best/');
  assert.equal(h.calls.play.length, 1);
  assert.equal(h.calls.play[0].url, FILM_FILE);
  assert.equal(h.calls.play[0].title, 'Дюна: Частина друга — багатоголосий закадровий');
  assert.equal(h.calls.play[0].card, DUNE2);
  assert.deepEqual(h.calls.noty, []);
  loaderBalanced(h);
});

var EMPTY_SEARCH = '<html><body><div class="berrors">За Вашим запитом нічого не знайдено</div></body></html>';
var DUNE2_OTHER_UK = { id: 693134, title: 'Дюна 2', original_title: 'Dune: Part Two', release_date: '2024-02-27' };

function posts(h) {
  return h.calls.net.filter(function (n) { return n.post; }).map(function (n) { return decodeURIComponent(n.post); });
}

test('T2: a film found only by the original name comes from the second request', function () {
  var h = boot();
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-dune-en.html') });
  press(h, DUNE2_OTHER_UK);
  assert.deepEqual(posts(h), [
    'do=search&subaction=search&story=Дюна 2',
    'do=search&subaction=search&story=Dune: Part Two'
  ]);
  var menu = h.lastSelect();
  assert.equal(menu.title, 'UAKino — Тайтл');
  assert.ok(titles(menu).indexOf('Дюна: Частина друга (2024)') !== -1);
  loaderBalanced(h);
});

test('a full first page (10 results) also asks for page 2, after the original name', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('search-dune-en.html') });
  h.respond({ ok: fixture('search-dune-uk-p2.html') });
  press(h, DUNE2_OTHER_UK);
  assert.deepEqual(posts(h), [
    'do=search&subaction=search&story=Дюна 2',
    'do=search&subaction=search&story=Dune: Part Two',
    'do=search&subaction=search&story=Дюна 2&from_page=2'
  ]);
  var menu = titles(h.lastSelect());
  assert.equal(menu.length, 9, 'merged and deduped by URL');
  assert.ok(menu.indexOf('&quot;Дюна&quot; Ходоровського (2013)') !== -1, 'site text is HTML-escaped');
});

test('the original name equal to the Ukrainian one is not searched twice', function () {
  var h = boot();
  h.respond({ ok: EMPTY_SEARCH });
  press(h, { id: 5, title: 'Coco', original_title: 'coco', release_date: '2017-01-01' });
  assert.equal(posts(h).length, 1);
});

test('T4: ambiguous match shows the Titles menu; Back from it returns to the Card screen', function () {
  var h = boot();
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-dune-en.html') });
  press(h, DUNE2_OTHER_UK);
  h.lastSelect().onBack();
  assert.deepEqual(h.calls.toggle, ['full_start']);
  assert.equal(h.calls.select.length, 1);
});

test('Back from the Voice menu shows the Titles menu again, then the Card screen', function () {
  var h = boot();
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-dune-en.html') });
  press(h, DUNE2_OTHER_UK);
  h.respond({ ok: fixture('playlists-film.json') });
  pick(h, 'Дюна: Частина друга (2024)');
  assert.match(h.calls.net[2].url, /news_id=20673&/);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');

  h.lastSelect().onBack();
  assert.equal(h.lastSelect().title, 'UAKino — Тайтл');
  assert.deepEqual(h.calls.toggle, []);
  h.lastSelect().onBack();
  assert.deepEqual(h.calls.toggle, ['full_start']);
  loaderBalanced(h);
});

test('T12: nothing found → Noty, loader closed, back on the Card screen', function () {
  var h = boot();
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  press(h, DUNE2);
  assert.deepEqual(h.calls.noty, ['UAKino: нічого не знайдено']);
  assert.deepEqual(h.calls.toggle, ['full_start']);
  assert.equal(h.calls.select.length, 0);
  loaderBalanced(h);
});

test('launched from the "Смотреть" list (controller "select") Back still goes to full_start', function () {
  var h = boot({ controller: 'select' });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  press(h, DUNE2);
  assert.deepEqual(h.calls.toggle, ['full_start']);
});

test('T13: cancel during search closes the loader once and ignores the late response', function () {
  var h = boot();
  h.hold();
  h.respond({ ok: fixture('search-dune-uk.html') });
  press(h, DUNE2);
  assert.deepEqual(h.calls.loading, ['start']);
  h.cancelLoading();
  assert.deepEqual(h.calls.loading, ['start', 'stop']);
  assert.deepEqual(h.calls.toggle, ['full_start']);
  h.release();
  assert.equal(h.calls.net.length, 1, 'no follow-up request after cancel');
  assert.equal(h.calls.select.length, 0);
  assert.deepEqual(h.calls.noty, []);
  h.cancelLoading();
  assert.deepEqual(h.calls.loading, ['start', 'stop'], 'a second cancel does not stop twice');
});

test('T13: cancel while a Title opens returns to the Titles menu, the late playlist is dropped', function () {
  var h = boot();
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-dune-en.html') });
  press(h, DUNE2_OTHER_UK);
  h.hold();
  h.respond({ ok: fixture('playlists-film.json') });
  pick(h, 'Дюна: Частина друга (2024)');
  h.cancelLoading();
  assert.equal(h.lastSelect().title, 'UAKino — Тайтл');
  var shown = h.calls.select.length;
  h.release();
  assert.equal(h.calls.select.length, shown);
  loaderBalanced(h);
});

test('403 from uakino search → Cloudflare Noty and back to the Card screen', function () {
  var h = boot();
  h.respond({ err: [{ status: 403, message: 'request error: 403' }] });
  press(h, DUNE2);
  assert.deepEqual(h.calls.noty, ['UAKino: сайт заблокував запит (Cloudflare)']);
  assert.deepEqual(h.calls.toggle, ['full_start']);
  loaderBalanced(h);
});

test('network failure or timeout (status 0) → "сторінка / плеєр не відкрився"', function () {
  var h = boot();
  h.respond({ err: [{ status: 0, message: 'request error: timeout' }] });
  press(h, DUNE2);
  assert.deepEqual(h.calls.noty, ['UAKino: сторінка / плеєр не відкрився']);
  loaderBalanced(h);
});

test('a failing later search request keeps what was already found', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ err: [{ status: 0, message: 'request error: timeout' }] });
  press(h, DUNE2_OTHER_UK);
  assert.deepEqual(h.calls.noty, []);
  assert.equal(h.lastSelect().title, 'UAKino — Тайтл');
});

test('playlists.php answering "Error" and an empty Title page → "плейлист не отримано"', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: 'Error' });
  h.respond({ ok: fixture('title-film.html') });
  press(h, DUNE2);
  assert.deepEqual(h.calls.noty, ['UAKino: плейлист не отримано']);
  assert.deepEqual(h.calls.toggle, ['full_start']);
  loaderBalanced(h);
});

test('ashdi page without file → "посилання на відео не знайдено", Voice menu shown again', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE2);
  h.respond({ ok: '<title>Змініть країну перегляду</title>' });
  pick(h, 'Дубляж Postmodern');
  assert.deepEqual(h.calls.noty, ['UAKino: посилання на відео не знайдено']);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  assert.equal(h.calls.play.length, 0);
  loaderBalanced(h);
});

test('ashdi "#2" link → Noty about the encoded link', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE2);
  h.respond({ ok: "new Playerjs({file:'#2abc'})" });
  pick(h, 'Дубляж Postmodern');
  assert.deepEqual(h.calls.noty, ['UAKino: посилання закодоване (#2) — потрібен декодер']);
});

function onePlaylist(lis) {
  return JSON.stringify({ success: true, response: '<div class="playlists-player"><div class="playlists-lists"></div>' +
    '<div class="playlists-videos"><div class="playlists-items"><ul>' + lis + '</ul></div></div></div>' });
}

test('a single Voice skips the Voice menu and plays at once, quality map passed on', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: onePlaylist('<li data-file="https://ashdi.vip/vod/9" data-id="0">Дубляж</li>') });
  h.respond({ ok: "file:'[720p]https://a/720.m3u8,[1080p]https://a/1080.m3u8'" });
  press(h, DUNE2);
  assert.equal(h.calls.select.length, 0);
  assert.equal(h.calls.play.length, 1);
  assert.equal(h.calls.play[0].url, 'https://a/1080.m3u8');
  assert.deepEqual(h.calls.play[0].quality, { '720p': 'https://a/720.m3u8', '1080p': 'https://a/1080.m3u8' });
  loaderBalanced(h);
});

test('T14: uak_host moves search and playlist to the mirror and rewrites uakino.* URLs', function () {
  var h = boot({ store: { uak_host: 'https://uakino.club/' } });
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE2);
  assert.equal(h.calls.net[0].url, 'https://uakino.club/index.php?do=search');
  assert.equal(h.calls.net[0].params.headers.Origin, 'https://uakino.club');
  assert.match(h.calls.net[1].url, /^https:\/\/uakino\.club\/engine\/ajax\/playlists\.php\?news_id=20673&/);
  assert.equal(h.calls.net[1].params.headers.Referer, 'https://uakino.club/filmy/genre-action/20673-dyuna-chastina-druga.html');
  h.respond({ ok: fixture('ashdi-film.html') });
  pick(h, 'Дубляж Postmodern');
  assert.equal(h.calls.net[2].params.headers.Referer, 'https://uakino.club/');
});

test('a broken response that throws in a parser still closes the loader with a Noty', function () {
  var h = boot();
  h.respond({ ok: { toString: function () { throw new Error('boom'); } } });
  press(h, DUNE2);
  assert.equal(h.calls.noty.length, 1);
  loaderBalanced(h);
});
