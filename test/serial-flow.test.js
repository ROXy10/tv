'use strict';
// Serial flow through the fake Lampa: the Series screen instead of Select levels, lazy playlist (SPEC §4.3, §4.7, §4.8).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var TWD = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
var PROPHECY = { id: 90228, name: 'Дюна: Пророцтво', original_name: 'Dune: Prophecy', first_air_date: '2024-11-17' };
var EMPTY_SEARCH = '<html><body><div class="berrors">За Вашим запитом нічого не знайдено</div></body></html>';
var SERIAL_FILE = 'https://ashdi.vip/video21/2/new/s_1_ep_1_151834/hls/BKiBlHaMlvtVhA7+AA==/index.m3u8';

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

function titles(select) {
  return select.items.map(function (i) { return i.title; });
}

function pick(h, title) {
  var s = h.lastSelect();
  var item = s.items.filter(function (i) { return i.title === title; })[0];
  assert.ok(item, 'menu item ' + title + ' in ' + titles(s));
  s.onSelect(item);
}

function cards(h) {
  return h.screen().find('.uak-ep');
}

function names(h) {
  return cards(h).toArray().map(function (el) { return h.$(el).find('.uak-ep__name').text(); });
}

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

// uk page 1 (full) → original name → uk page 2 → playlists.php of Season 1 (or the given answer).
function searchWalkingDead(h, playlist) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond(playlist || { ok: fixture('playlists-serial.json') });
  press(h, TWD);
}

test('T7: several Seasons → the Series screen on Season 1, first Voice, no Season / Voice menus', function () {
  var h = boot();
  searchWalkingDead(h);
  assert.equal(h.calls.net.length, 4, 'every search request, then the playlist of Season 1 only');
  assert.match(h.calls.net[3].url, /news_id=5632&/);
  assert.deepEqual(h.calls.select, []);
  assert.deepEqual(names(h), ['Серія 1', 'Серія 2', 'Серія 3', 'Серія 4', 'Серія 5', 'Серія 6']);
  assert.equal(cards(h).first().find('.uak-ep__meta').text(), 'Сезон 1 • DniproFilm');
  assert.equal(cards(h).eq(2).find('.uak-ep__num').text(), '3');
  loaderBalanced(h);
});

test('T5: one Season and one Voice → the Series screen with its Episodes; Back → Card screen', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-dune-uk-p2.html') });
  h.respond({ ok: fixture('playlists-serial-single-voice.json') });
  press(h, PROPHECY);
  assert.match(h.calls.net[3].url, /news_id=24872&/);
  assert.deepEqual(h.calls.select, [], 'no Select levels for a serial');
  assert.equal(h.activeComponent(), 'uak_series');
  assert.deepEqual(names(h), ['Серія 1', 'Серія 2', 'Серія 3']);
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
  assert.equal(h.screen(), null);
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'full_start');
  loaderBalanced(h);
});

function serialPlaylist(voices) {
  var lists = '';
  var videos = '';
  voices.forEach(function (name, i) {
    lists += '<li data-id="0_' + i + '">' + name + '</li>';
    videos += '<li data-file="//ashdi.vip/vod/' + (i * 10 + 1) + '" data-id="0_' + i + '">Серія 1</li>' +
      '<li data-file="//ashdi.vip/vod/' + (i * 10 + 2) + '" data-id="0_' + i + '">Серія 2</li>';
  });
  return JSON.stringify({ success: true, response: '<div class="playlists-player"><div class="playlists-lists">' +
    '<div class="playlists-items"><ul>' + lists + '<li class="voice_crating"><span>Рейтинг озвучень</span></li></ul></div></div>' +
    '<div class="playlists-videos"><div class="playlists-items"><ul>' + videos + '</ul></div></div></div>' });
}

test('an ambiguous serial search keeps the «Тайтл» menu; the picked Title opens the Series screen', function () {
  var h = boot();
  // Only partial name matches: no Season keeps the Card name, so the results are ranked as for a film.
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  press(h, { id: 7, name: 'Мерці', original_name: 'Dead', first_air_date: '2010-10-31' });
  var menu = h.lastSelect();
  assert.equal(menu.title, 'UAKino — Тайтл');
  assert.equal(h.activeComponent(), 'full');
  h.respond({ ok: fixture('playlists-serial.json') });
  menu.onSelect(menu.items[0]);
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(names(h).length, 6);
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
  loaderBalanced(h);
});

test('an error before the screen behaves as before: Noty, no screen, back on the Card screen', function () {
  var h = boot();
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: '{"success":false,"message":"ERR_NOT_DATA"}' });
  h.respond({ err: [{ status: 403, message: 'request error: 403' }] });
  press(h, TWD);
  assert.equal(h.calls.net.length, 5, 'playlists.php, then the Title page (§4.4)');
  assert.equal(h.activeComponent(), 'full');
  assert.equal(h.calls.activity.length, 0);
  assert.deepEqual(h.calls.noty.slice(-1), ['UAKino: плейлист не отримано']);
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'full_start');
  loaderBalanced(h);
});

test('cancelling the loader while the playlist loads returns to the Card screen, no screen opens', function () {
  var h = boot();
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  // playlists.php gets no answer yet.
  press(h, TWD);
  assert.equal(h.calls.net.length, 4);
  h.cancelLoading();
  assert.equal(h.activeComponent(), 'full');
  assert.equal(h.calls.activity.length, 0);
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'full_start');
  loaderBalanced(h);
});

test('the screen is a Lampa activity whose object stays JSON-safe: the Card and an id, no Voices', function () {
  var h = boot();
  searchWalkingDead(h);
  var object = h.calls.activity[0].object;
  assert.equal(object.component, 'uak_series');
  assert.equal(object.title, 'Ходячі мерці');
  assert.equal(object.card, TWD);
  // Core saves the object to Storage 'activity' (without activity / props / params) as JSON.
  var saved = JSON.parse(JSON.stringify(Object.assign({}, object, { activity: undefined })));
  assert.deepEqual(Object.keys(saved).sort(), ['card', 'component', 'title', 'uak_screen', 'url']);
});

test('a screen restored by Lampa after a restart has no data: it stays empty and Back still leaves it', function () {
  var h = boot();
  h.Lampa.Activity.push({ url: '', title: 'x', component: 'uak_series', card: TWD, uak_screen: 999 });
  assert.equal(h.screen().find('.uak-ep').length, 0);
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
});

test('the screen styles go in once, with the flag button ones', function () {
  var h = boot();
  create(h.env).start();
  var style = h.$('head style#uak-style');
  assert.equal(style.length, 1);
  assert.match(style.text(), /\.uak-ep\{/);
  assert.match(style.text(), /uak-flag/);
});

test('the header comes from the Card alone: poster, name, original · year · Source, description; no requests', function () {
  var h = boot();
  var card = Object.assign({}, TWD, { poster_path: '/p.jpg', backdrop_path: '/b.jpg', overview: 'Шериф <Рік> прокидається.' });
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: fixture('playlists-serial.json') });
  press(h, card);
  assert.equal(h.calls.net.length, 4, 'the screen itself requests nothing');
  var head = h.screen().find('.uak-series__head');
  assert.equal(head.find('img').attr('src'), 'https://image.tmdb.test/t/p/w300/p.jpg');
  assert.equal(head.find('.uak-series__title').text(), 'Ходячі мерці');
  assert.equal(head.find('.uak-series__meta').text(), 'The Walking Dead · 2010 · UAKino');
  assert.equal(head.find('.uak-series__descr').text(), 'Шериф <Рік> прокидається.');
  assert.match(cards(h).first().find('.uak-ep__img').attr('style'), /background-image: url\("?https:\/\/image\.tmdb\.test\/t\/p\/w300\/b\.jpg"?\)/);
});

test('a Card without images or overview still opens the screen, with no img and no background', function () {
  var h = boot();
  searchWalkingDead(h);
  assert.equal(h.screen().find('.uak-series__head img').length, 0);
  assert.equal(cards(h).first().find('.uak-ep__img').attr('style'), undefined);
  assert.equal(h.screen().find('.uak-series__descr').text(), '');
});

test('T6: several Voices, no saved choice → the grid of the first Ukrainian Voice, not an original listed before it', function () {
  var h = boot();
  searchWalkingDead(h, { ok: serialPlaylist(['Субтитри (1-2)', 'DniproFilm (1-2)', 'Оригінал (1-2)', 'Кіно (1-2)']) });
  assert.deepEqual(names(h), ['Серія 1', 'Серія 2']);
  assert.equal(cards(h).first().find('.uak-ep__meta').text(), 'Сезон 1 • DniproFilm');
  enter(h, 1);
  assert.equal(h.calls.net[h.calls.net.length - 1].url, 'https://ashdi.vip/vod/11');
});

// Remote: from the first card right (n − 1) times, then OK.
function enter(h, n) {
  for (var i = 1; i < n; i++) h.key('right');
  h.key('enter');
}

test('T9: OK on an Episode card plays it with a playlist of the Voice, neighbours unresolved', function () {
  var h = boot();
  searchWalkingDead(h);
  var before = h.calls.net.length;
  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 2);
  assert.deepEqual(h.calls.navigator, ['right']);
  assert.equal(h.calls.net.length, before + 1, 'only the picked Episode is resolved');
  assert.equal(h.calls.net[before].url, 'https://ashdi.vip/vod/153200');

  var data = h.calls.play[0];
  assert.equal(data.url, SERIAL_FILE);
  assert.equal(data.title, 'Ходячі мерці — Серія 2');
  var list = data.playlist;
  assert.equal(list.length, 6);
  assert.deepEqual(h.calls.playlist, [list], 'the same list goes to Player.playlist for the built-in Програвач');
  assert.equal(list[1].url, SERIAL_FILE);
  assert.equal(list[1].title, 'Ходячі мерці — Серія 2');
  assert.equal(list[0].card, TWD);
  assert.equal(typeof list[0].url, 'function');
  assert.equal(typeof list[2].url, 'function');
  assert.equal(list[2].title, 'Ходячі мерці — Серія 3');
  loaderBalanced(h);
});

test('T9: a lazy url resolves its Episode on demand and calls back with the stream', function () {
  var h = boot();
  searchWalkingDead(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 1);
  var item = h.calls.play[0].playlist[1];
  var loading = h.calls.loading.length;
  var calls = 0;
  h.respond({ ok: "new Playerjs({file:'https://ashdi.vip/next/index.m3u8'})" });
  item.url(function () { calls++; });
  assert.equal(h.calls.net[h.calls.net.length - 1].url, 'https://ashdi.vip/vod/153200');
  assert.equal(item.url, 'https://ashdi.vip/next/index.m3u8');
  assert.equal(calls, 1);
  assert.equal(h.calls.loading.length, loading, 'no loader of our own: the Програвач shows its own');
  assert.deepEqual(h.calls.noty, []);
});

test('T9: a failing lazy url still calls back, with an empty url', function () {
  var h = boot();
  searchWalkingDead(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 1);
  var list = h.calls.play[0].playlist;
  var calls = 0;
  h.respond({ err: [{ status: 0, message: 'request error: timeout' }] });
  list[2].url(function () { calls++; });
  assert.equal(list[2].url, '');
  assert.equal(calls, 1);
  h.respond({ ok: '<title>Змініть країну перегляду</title>' });
  list[3].url(function () { calls++; });
  assert.equal(list[3].url, '');
  assert.equal(calls, 2);
});

test('a failing Episode shows the Noty and stays on the screen with the focus on its card', function () {
  var h = boot();
  searchWalkingDead(h);
  h.respond({ ok: '<title>Змініть країну перегляду</title>' });
  enter(h, 4);
  assert.deepEqual(h.calls.noty, ['UAKino: посилання на відео не знайдено']);
  assert.equal(h.calls.play.length, 0);
  assert.equal(h.activeComponent(), 'uak_series');
  // Core Loading.stop toggles the controller saved at start back on.
  h.Lampa.Controller.toggle('content');
  assert.equal(h.focused(), cards(h)[3]);
  assert.deepEqual(h.calls.select, []);
  loaderBalanced(h);
});

test('cancelling the loader of an Episode keeps the screen and the focus, the late answer is dropped', function () {
  var h = boot();
  searchWalkingDead(h);
  h.hold();
  enter(h, 2);
  h.cancelLoading();
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.release();
  assert.equal(h.calls.play.length, 0);
  h.Lampa.Controller.toggle('content');
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(h.focused(), cards(h)[1]);
  loaderBalanced(h);
});

test('a film Voice (one Episode) plays without a playlist', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27' });
  h.respond({ ok: fixture('ashdi-film.html') });
  pick(h, 'Дубляж Postmodern');
  assert.equal(h.calls.play[0].playlist, undefined);
  assert.deepEqual(h.calls.playlist, []);
});

test('T8: Back from the Series screen → Card screen in one step, the screen is destroyed', function () {
  var h = boot();
  searchWalkingDead(h);
  h.key('right');
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
  assert.equal(h.$('.uak-series').length, 0);
  assert.deepEqual(h.calls.activity.map(function (a) { return a.type; }), ['push', 'backward']);
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'full_start');
});

test('arrows: left past the grid → Lampa\'s menu; up → the tabs, the buttons, then head; down moves a row', function () {
  var h = boot();
  searchWalkingDead(h);
  h.key('left');
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'menu');
  h.Lampa.Controller.toggle('content');
  h.key('down');
  assert.equal(h.focused(), cards(h)[4], 'down moves a row of the grid');
  h.key('up');
  h.key('up');
  assert.ok(h.$(h.focused()).hasClass('uak-tab'), 'up from the grid lands on the tabs');
  h.key('up');
  assert.equal(h.focused(), h.screen().find('.uak-series__btn--voice')[0]);
  h.key('down');
  assert.ok(h.$(h.focused()).hasClass('uak-tab'), 'down from the buttons → the tabs');
  h.key('down');
  assert.equal(h.focused(), cards(h)[0], 'down from the tabs → the card left');
  h.key('up');
  h.key('up');
  h.key('up');
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'head');
});
