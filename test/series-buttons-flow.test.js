'use strict';
// The Voice and Source buttons of the Series screen through the fake Lampa (SPEC §4.7, §9 A1/A4/A10/A11).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var TWD = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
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

function titles(select) {
  return select.items.map(function (i) { return i.title; });
}

function cards(h) {
  return h.screen().find('.uak-ep');
}

function shownVoice(h) {
  return cards(h).first().find('.uak-ep__meta').text();
}

function button(h, name) {
  return h.screen().find('.uak-series__btn--' + name);
}

function serialPlaylist(voices) {
  var lists = '';
  var videos = '';
  voices.forEach(function (name, i) {
    lists += '<li data-id="0_' + i + '">' + name + '</li>';
    videos += '<li data-file="//ashdi.vip/vod/' + (i * 10 + 1) + '" data-id="0_' + i + '">Серія 1</li>' +
      '<li data-file="//ashdi.vip/vod/' + (i * 10 + 2) + '" data-id="0_' + i + '">Серія 2</li>';
  });
  return JSON.stringify({ success: true, response: '<div class="playlists-player"><div class="playlists-lists">' +
    '<div class="playlists-items"><ul>' + lists + '</ul></div></div>' +
    '<div class="playlists-videos"><div class="playlists-items"><ul>' + videos + '</ul></div></div></div>' });
}

var FOUR_VOICES = ['Субтитри (1-2)', 'DniproFilm (1-2)', 'Оригінал (1-2)', 'Кіно (1-2)'];

function searchWalkingDead(h, playlist) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: playlist || serialPlaylist(FOUR_VOICES) });
  press(h, TWD);
}

test('«Озвучка: …» names the shown Voice and lists the Voices in menu order, the shown one highlighted', function () {
  var h = boot({ store: { uak_choices: { tv_1402: { source: 'uakino', studio: 'кіно', player: 'ashdi', t: 1 } } } });
  searchWalkingDead(h);
  assert.equal(button(h, 'voice').text(), 'Озвучка: Кіно');
  button(h, 'voice').trigger('hover:enter');
  var s = h.lastSelect();
  assert.equal(s.title, 'UAKino — Озвучка');
  assert.deepEqual(titles(s), ['DniproFilm (1-2)', 'Кіно (1-2)',
    'Субтитри (1-2) · оригінал / субтитри', 'Оригінал (1-2) · оригінал / субтитри']);
  assert.deepEqual(s.items.map(function (i) { return !!i.selected; }), [false, true, false, false]);
});

test('without a saved choice the Voice list highlights the shown one; the remote reaches the button from the grid', function () {
  var h = boot();
  searchWalkingDead(h);
  assert.equal(button(h, 'voice').text(), 'Озвучка: DniproFilm');
  // Grid → tabs → buttons.
  h.key('up');
  h.key('up');
  h.key('enter');
  assert.deepEqual(h.lastSelect().items.map(function (i) { return !!i.selected; }), [true, false, false, false]);
});

test('picking a Voice redraws the grid with no request, keeps the focus on the button and is saved at once', function () {
  var h = boot();
  searchWalkingDead(h);
  var before = h.calls.net.length;
  h.key('up');
  h.key('up');
  h.key('enter');
  var picked = h.lastSelect().items[2].voice;
  h.lastSelect().onSelect(h.lastSelect().items[2]);
  assert.equal(h.calls.net.length, before, 'no request');
  assert.equal(shownVoice(h), 'Сезон 1 • Субтитри');
  assert.equal(button(h, 'voice').text(), 'Озвучка: Субтитри');
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'content');
  assert.equal(h.focused(), button(h, 'voice')[0]);
  var saved = h.store.uak_choices.tv_1402;
  assert.deepEqual([saved.source, saved.studio, saved.player], ['uakino', picked.studio, picked.player], 'saved before any play');
  h.key('enter');
  assert.deepEqual(h.lastSelect().items.map(function (i) { return !!i.selected; }), [false, false, true, false],
    'reopened, the list marks the picked Voice');
  h.lastSelect().onBack();
  h.key('down');
  h.key('down');
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.key('enter');
  assert.equal(h.calls.net[before].url, 'https://ashdi.vip/vod/1', 'the Episode of the picked Voice');
  assert.equal(h.calls.play.length, 1);
});

test('a Voice picked in the list is the one the screen shows when the Card is opened again', function () {
  var h = boot();
  searchWalkingDead(h);
  button(h, 'voice').trigger('hover:enter');
  h.lastSelect().onSelect(h.lastSelect().items[2]);
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
  searchWalkingDead(h);
  assert.equal(button(h, 'voice').text(), 'Озвучка: Субтитри');
  assert.equal(shownVoice(h), 'Сезон 1 • Субтитри');
});

test('remote between the rows ignores geometry: down from a button → the active tab, up from the tabs → the button left', function () {
  var h = boot();
  anihubScreen(h);
  var tabs = h.screen().find('.uak-tab');
  assert.ok(tabs.length > 1, 'a Franchise of several tabs');
  h.key('up');
  assert.equal(h.focused(), h.screen().find('.uak-tab--active')[0]);
  h.key('up');
  assert.equal(h.focused(), button(h, 'voice')[0], 'no button left yet → «Озвучка»');
  h.key('left');
  assert.equal(h.focused(), button(h, 'source')[0]);
  h.key('down');
  assert.equal(h.focused(), h.screen().find('.uak-tab--active')[0], 'the active tab, wherever it sits');
  h.key('up');
  assert.equal(h.focused(), button(h, 'source')[0], 'back to the button left');
});

test('Back from the Voice list returns the remote to the screen, the grid unchanged', function () {
  var h = boot();
  searchWalkingDead(h);
  h.key('up');
  h.key('up');
  h.key('enter');
  h.lastSelect().onBack();
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'content');
  assert.equal(h.focused(), button(h, 'voice')[0]);
  assert.equal(shownVoice(h), 'Сезон 1 • DniproFilm');
});

// An anime Card whose IMDb finds Frieren on AniHub and whose names hit the Walking Dead fixtures on uakino.
var ANIME = Object.assign({}, TWD, { genres: [{ id: 16 }], original_language: 'ja', external_ids: { imdb_id: 'tt22248376' } });

function anihubScreen(h) {
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  press(h, ANIME);
  assert.equal(h.activeComponent(), 'uak_series');
}

function uakinoAnswers(h) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: fixture('playlists-serial.json') });
}

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

test('A5 for the screen: a non-anime Card has no «Джерело» button', function () {
  var h = boot();
  searchWalkingDead(h);
  assert.equal(button(h, 'source').length, 0);
});

test('A1 for the screen: an anime screen names its Source; the button sits before «Озвучка»', function () {
  var h = boot();
  anihubScreen(h);
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');
  assert.deepEqual(h.screen().find('.uak-series__btn').toArray().map(function (el) { return h.$(el).text(); }),
    ['Джерело: AniHub', 'Озвучка: FanVoxUA · ashdi']);
});

test('A4 + A11 for the screen: «Джерело» searches uakino under the loader and replaces the screen; Back → Card screen', function () {
  var h = boot();
  anihubScreen(h);
  var before = h.calls.net.length;
  var loading = h.calls.loading.length;
  uakinoAnswers(h);
  button(h, 'source').trigger('hover:enter');
  assert.match(h.calls.net[before].url, /uakino\.best\/index\.php\?do=search/);
  assert.equal(h.calls.loading[loading], 'start');
  assert.deepEqual(h.calls.select, []);
  assert.deepEqual(h.calls.activity.map(function (a) { return a.type; }), ['push', 'replace']);
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(h.$('.uak-series').length, 1, 'the AniHub screen is gone');
  assert.equal(h.screen().find('.uak-series__meta').text(), 'The Walking Dead · 2010 · UAKino');
  assert.equal(button(h, 'source').text(), 'Джерело: UAKino');
  assert.equal(shownVoice(h), 'Сезон 1 • DniproFilm');
  assert.equal(h.focused(), cards(h)[0]);
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'full_start');
  loaderBalanced(h);
});

test('A10 for the screen: last watched on uakino → the uakino screen first, «Джерело» goes back to AniHub', function () {
  var h = boot({ store: { uak_choices: { tv_1402: { source: 'uakino', studio: 'dniprofilm', player: 'ashdi', t: 1 } } } });
  uakinoAnswers(h);
  press(h, ANIME);
  assert.equal(button(h, 'source').text(), 'Джерело: UAKino');
  var before = h.calls.net.length;
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  button(h, 'source').trigger('hover:enter');
  assert.equal(h.calls.net[before].url, 'https://api.anihub.in.ua/anime?imdb_id=tt22248376&page_size=20');
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');
  assert.equal(cards(h).length, 28);
  assert.deepEqual(h.calls.activity.map(function (a) { return a.type; }), ['push', 'replace']);
  loaderBalanced(h);
});

test('the switch works again from the replaced screen and Back still leads to the Card screen', function () {
  var h = boot();
  anihubScreen(h);
  uakinoAnswers(h);
  button(h, 'source').trigger('hover:enter');
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  button(h, 'source').trigger('hover:enter');
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
});

test('nothing found on the other Source → Noty, the screen stays with the remote on it, no menu', function () {
  var h = boot();
  anihubScreen(h);
  var before = h.calls.net.length;
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  button(h, 'source').trigger('hover:enter');
  assert.equal(h.calls.net.length - before, 4, 'Card names, then the AniHub uk / en names');
  assert.deepEqual(h.calls.noty, ['RKino: нічого не знайдено']);
  assert.deepEqual(h.calls.select, []);
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');
  assert.deepEqual(h.calls.activity.map(function (a) { return a.type; }), ['push']);
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'content');
  loaderBalanced(h);
});

test('Lampa in Russian: «Джерело» also searches uakino by the AniHub uk/en names and groups their Seasons', function () {
  var h = boot();
  var body = JSON.parse(fixture('anihub-search-imdb-frieren.json'));
  body.items[1].title_ukrainian = 'Ходячі мерці';
  body.items[1].title_english = 'The Walking Dead';
  h.respond({ ok: JSON.stringify(body) });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  press(h, Object.assign({}, ANIME, { name: 'Ходячие мертвецы', original_name: 'ウォーキング・デッド' }));
  var before = h.calls.net.length;
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  uakinoAnswers(h);
  button(h, 'source').trigger('hover:enter');
  var stories = h.calls.net.slice(before).filter(function (c) { return c.post; }).map(function (c) {
    return decodeURIComponent(/story=([^&]*)/.exec(c.post)[1]) + (/from_page=(\d)/.test(c.post) ? ' p2' : '');
  });
  assert.deepEqual(stories, ['Ходячие мертвецы', 'ウォーキング・デッド', 'Ходячі мерці', 'The Walking Dead', 'Ходячі мерці p2']);
  assert.deepEqual(h.calls.noty, []);
  assert.equal(button(h, 'source').text(), 'Джерело: UAKino');
  assert.equal(shownVoice(h), 'Сезон 1 • DniproFilm');
  assert.ok(h.screen().find('.uak-tab').length > 1, 'Seasons are tabs');
  loaderBalanced(h);
});

test('an error on the other Source → its Noty, the screen stays', function () {
  var h = boot();
  anihubScreen(h);
  h.respond({ err: [{ status: 0, message: 'request error: timeout' }] });
  button(h, 'source').trigger('hover:enter');
  assert.equal(h.calls.noty.length, 1);
  assert.deepEqual(h.calls.select, []);
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'content');
  loaderBalanced(h);
});

test('a failing playlist on the other Source → Noty, the screen stays', function () {
  var h = boot();
  anihubScreen(h);
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: '{"success":false,"message":"ERR_NOT_DATA"}' });
  h.respond({ err: [{ status: 403, message: 'request error: 403' }] });
  button(h, 'source').trigger('hover:enter');
  assert.deepEqual(h.calls.noty, ['RKino: плейлист не отримано']);
  assert.deepEqual(h.calls.select, []);
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'content');
  loaderBalanced(h);
});

test('cancelling the switch loader keeps the screen; the late answer is dropped', function () {
  var h = boot();
  anihubScreen(h);
  h.hold();
  button(h, 'source').trigger('hover:enter');
  h.cancelLoading();
  uakinoAnswers(h);
  h.release();
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');
  assert.deepEqual(h.calls.activity.map(function (a) { return a.type; }), ['push']);
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'content');
  loaderBalanced(h);
});

test('an ambiguous search on the other Source shows the «Тайтл» menu over the screen; the pick replaces it', function () {
  var h = boot();
  var card = Object.assign({}, ANIME, { name: 'Мерці', original_name: 'Dead' });
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  press(h, card);
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  button(h, 'source').trigger('hover:enter');
  var menu = h.lastSelect();
  assert.equal(menu.title, 'UAKino — Тайтл');
  assert.ok(titles(menu).every(function (t) { return !/Шукати/.test(t); }), 'no switch item: the screen has the button');
  menu.onBack();
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'content', 'Back → the screen');
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');

  button(h, 'source').trigger('hover:enter');
  h.respond({ ok: fixture('playlists-serial.json') });
  h.lastSelect().onSelect(h.lastSelect().items[0]);
  assert.deepEqual(h.calls.activity.map(function (a) { return a.type; }), ['push', 'replace']);
  assert.equal(button(h, 'source').text(), 'Джерело: UAKino');
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
});

test('A2 does not apply to serials: one AniHub Voice still opens the screen, the switch is its button', function () {
  var h = boot();
  var body = JSON.parse(fixture('anihub-episode-sources.json'));
  body.ashdi = body.ashdi.slice(0, 1);
  body.fenix = [];
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: JSON.stringify(body) });
  press(h, ANIME);
  assert.deepEqual(h.calls.select, []);
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(button(h, 'source').text(), 'Джерело: AniHub');
});
