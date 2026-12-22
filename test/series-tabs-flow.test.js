'use strict';
// Tabs of the Series screen through the fake Lampa: Seasons of uakino, a Franchise of AniHub (SPEC §4.7.1).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var TWD = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
var PROPHECY = { id: 90228, name: 'Дюна: Пророцтво', original_name: 'Dune: Prophecy', first_air_date: '2024-11-17' };
var AOT = { id: 1429, name: 'Атака титанів', original_name: '進撃の巨人', first_air_date: '2013-04-07',
  genres: [{ id: 16 }], original_language: 'ja', external_ids: { imdb_id: 'tt2560140' } };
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

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

function tabs(h) {
  return h.screen().find('.uak-tab');
}

function labels(h) {
  return tabs(h).toArray().map(function (el) { return h.$(el).text(); });
}

function active(h) {
  return h.screen().find('.uak-tab--active').text();
}

function cards(h) {
  return h.screen().find('.uak-ep');
}

function shown(h) {
  return cards(h).toArray().map(function (el) {
    return h.$(el).find('.uak-ep__name').text() + ' / ' + h.$(el).find('.uak-ep__meta').text();
  });
}

// Remote: onto the tabs (up from the grid, down from the buttons), along to tab i, OK.
function openTab(h, i) {
  var at = h.$(h.focused());
  if (at.hasClass('uak-series__btn')) h.key('down');
  else if (!at.hasClass('uak-tab')) h.key('up');
  at = tabs(h).index(h.focused());
  for (; at < i; at++) h.key('right');
  for (; at > i; at--) h.key('left');
  h.key('enter');
}

// uakino playlists.php body: each Voice with Episodes 1..n on ashdi links tagged by base.
function playlist(voices, n, base) {
  var lists = '';
  var videos = '';
  voices.forEach(function (name, i) {
    lists += '<li data-id="0_' + i + '">' + name + '</li>';
    for (var e = 1; e <= n; e++) {
      videos += '<li data-file="//ashdi.vip/vod/' + (base + i * 100 + e) + '" data-id="0_' + i + '">Серія ' + e + '</li>';
    }
  });
  return JSON.stringify({ success: true, response: '<div class="playlists-player"><div class="playlists-lists">' +
    '<div class="playlists-items"><ul>' + lists + '</ul></div></div>' +
    '<div class="playlists-videos"><div class="playlists-items"><ul>' + videos + '</ul></div></div></div>' });
}

// Search (uk page 1 → original → uk page 2), then the playlist of Season 1.
function openWalkingDead(h, season1, opts) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond(season1 || { ok: fixture('playlists-serial.json') });
  press(h, TWD);
}

test('uakino: a tab per Season by number, the opened Season active', function () {
  var h = boot();
  openWalkingDead(h);
  assert.deepEqual(labels(h), ['Сезон 1', 'Сезон 3', 'Сезон 5', 'Сезон 6']);
  assert.equal(active(h), 'Сезон 1');
  assert.ok(tabs(h).first().hasClass('selector'), 'tabs are reachable by the remote');
});

test('remote: the grid has the focus first; up → the active tab, along the tabs, down → back to the card', function () {
  var h = boot();
  openWalkingDead(h);
  assert.equal(h.focused(), cards(h)[0]);
  h.key('right');
  h.key('up');
  assert.equal(h.focused(), tabs(h)[0], 'the active tab, not the one above the card');
  h.key('right');
  h.key('right');
  assert.equal(h.focused(), tabs(h)[2]);
  h.key('down');
  assert.equal(h.focused(), cards(h)[1], 'the card focused before');
  h.key('down');
  assert.equal(h.focused(), cards(h)[5], 'down moves a row of the grid');
});

test('remote: up from the tabs → the buttons, left past the tabs → menu; the tab row scrolls to the focused tab', function () {
  var h = boot();
  openWalkingDead(h);
  h.key('up');
  h.key('left');
  assert.equal(h.calls.toggle[h.calls.toggle.length - 1], 'menu');
  h.Lampa.Controller.toggle('content');
  assert.equal(h.focused(), tabs(h)[0], 'back from the menu onto the tabs');
  h.key('up');
  assert.equal(h.focused(), h.screen().find('.uak-series__btn--voice')[0]);
  assert.match(h.$('#uak-style').text(), /\.uak-series__tabs\{[^}]*overflow-x:auto/);
});

function lastScroll(h) {
  return h.calls.scroll[h.calls.scroll.length - 1];
}

test('the screen scrolls itself: it lives in a core Scroll that centres every focused element', function () {
  var h = boot();
  openWalkingDead(h);
  assert.equal(h.screen().find('.scroll .scroll__body > .uak-series').length, 1, 'core body has overflow hidden');
  assert.deepEqual(lastScroll(h), { el: cards(h)[0], center: true }, 'the first focus is scrolled to as well');
  h.key('down');
  assert.deepEqual(lastScroll(h), { el: cards(h)[4], center: true }, 'a row below the fold comes into view');
  h.key('up');
  h.key('up');
  assert.deepEqual(lastScroll(h), { el: tabs(h)[0], center: true });
  h.key('up');
  assert.deepEqual(lastScroll(h), { el: h.screen().find('.uak-series__btn--voice')[0], center: true });
});

test('down from the buttons → the active tab, not the one under the button; down again → the card left', function () {
  var h = boot();
  openWalkingDead(h);
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  openTab(h, 2);
  assert.equal(active(h), 'Сезон 5');
  h.key('up');
  assert.equal(h.focused(), h.screen().find('.uak-series__btn--voice')[0]);
  h.key('down');
  assert.equal(h.focused(), tabs(h)[2]);
  h.key('down');
  assert.equal(h.focused(), cards(h)[0]);
});

test('uak_debug: a controller that takes the remote from the open screen shows in a Noty, until the screen is gone', function () {
  var h = boot({ store: { uak_debug: true } });
  openWalkingDead(h);
  var before = h.calls.noty.length;
  h.Lampa.Controller.listener.send('toggle', { name: 'full_start' });
  assert.deepEqual(h.calls.noty.slice(before), ['RKino: пульт → full_start']);
  h.key('back');
  before = h.calls.noty.length;
  h.Lampa.Controller.listener.send('toggle', { name: 'head' });
  assert.equal(h.calls.noty.length, before, 'the listener is removed with the screen');
});

test('without uak_debug a controller toggle on the screen shows nothing', function () {
  var h = boot();
  openWalkingDead(h);
  var before = h.calls.noty.length;
  h.Lampa.Controller.listener.send('toggle', { name: 'full_start' });
  assert.equal(h.calls.noty.length, before);
});

test('OK on a tab opens its Season under the loader: its Episodes, the tab active, focus stays on the tab', function () {
  var h = boot();
  openWalkingDead(h);
  var before = h.calls.net.length;
  var loading = h.calls.loading.length;
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  openTab(h, 1);
  assert.equal(h.calls.net.length, before + 1);
  assert.match(h.calls.net[before].url, /news_id=5634&/);
  assert.deepEqual(h.calls.loading.slice(loading), ['start', 'stop']);
  assert.equal(active(h), 'Сезон 3');
  assert.deepEqual(shown(h), ['Серія 1 / Сезон 3 • DniproFilm', 'Серія 2 / Сезон 3 • DniproFilm', 'Серія 3 / Сезон 3 • DniproFilm']);
  assert.equal(h.focused(), tabs(h)[1], 'the new collection keeps the focus on the tab');
  h.key('down');
  assert.equal(h.focused(), cards(h)[0], 'the new grid from its first card');
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.key('enter');
  assert.equal(h.calls.net[h.calls.net.length - 1].url, 'https://ashdi.vip/vod/3001');
  assert.equal(h.calls.play[0].season, 3, 'plays as Season 3');
  assert.equal(JSON.parse(JSON.stringify(h.store.uak_choices)).tv_1402.studio, 'dniprofilm');
  loaderBalanced(h);
});

test('a tab opened once on this screen opens again with no request; the active tab does nothing', function () {
  var h = boot();
  openWalkingDead(h);
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  openTab(h, 1);
  var net = h.calls.net.length;
  var loading = h.calls.loading.length;
  openTab(h, 0);
  assert.equal(active(h), 'Сезон 1');
  assert.equal(cards(h).length, 6);
  openTab(h, 1);
  assert.equal(active(h), 'Сезон 3');
  assert.equal(cards(h).length, 3);
  openTab(h, 1);
  assert.equal(h.calls.net.length, net, 'no requests for tabs already opened');
  assert.equal(h.calls.loading.length, loading, 'no loader either');
});

test('the memory of opened tabs lives with the screen: reopened from the Card, a tab is requested again', function () {
  var h = boot();
  openWalkingDead(h);
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  openTab(h, 1);
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
  openWalkingDead(h);
  var net = h.calls.net.length;
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  openTab(h, 1);
  assert.equal(h.calls.net.length, net + 1);
});

test('a tab that fails → Noty, the previous tab and its grid stay; the loader closes once; OK tries again', function () {
  var h = boot();
  openWalkingDead(h);
  var loading = h.calls.loading.length;
  h.respond({ ok: '{"success":false,"message":"ERR_NOT_DATA"}' });
  h.respond({ err: [{ status: 403, message: 'request error: 403' }] });
  openTab(h, 1);
  assert.deepEqual(h.calls.noty, ['RKino: плейлист не отримано']);
  assert.deepEqual(h.calls.loading.slice(loading), ['start', 'stop']);
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(active(h), 'Сезон 1');
  assert.equal(cards(h).length, 6);
  assert.deepEqual(h.calls.select, [], 'no menu pops up');
  h.Lampa.Controller.toggle('content');
  assert.equal(h.focused(), tabs(h)[1], 'focus stays on the tab pressed');
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  h.key('enter');
  assert.equal(active(h), 'Сезон 3', 'a failed tab is not remembered');
  loaderBalanced(h);
});

test('cancelling the loader of a tab keeps the previous tab; the late answer is dropped and not remembered', function () {
  var h = boot();
  openWalkingDead(h);
  var loading = h.calls.loading.length;
  h.hold();
  openTab(h, 2);
  h.cancelLoading();
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 5000) });
  h.release();
  assert.deepEqual(h.calls.loading.slice(loading), ['start', 'stop']);
  assert.equal(active(h), 'Сезон 1');
  assert.equal(cards(h).length, 6);
  assert.deepEqual(h.calls.noty, []);
  var net = h.calls.net.length;
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 5000) });
  h.Lampa.Controller.toggle('content');
  h.key('enter');
  assert.equal(h.calls.net.length, net + 1, 'requested again');
  assert.equal(active(h), 'Сезон 5');
  loaderBalanced(h);
});

function voiceOf(h) {
  return cards(h).first().find('.uak-ep__meta').text();
}

test('the Voice on a tab change: the one shown, else the saved choice, else the first', function () {
  var h = boot({ store: { uak_choices: { tv_1402: { source: 'uakino', studio: 'amanogawa', player: 'ashdi', t: 1 } } } });
  openWalkingDead(h, { ok: playlist(['DniproFilm (1-2)', 'Кіно (1-2)'], 2, 1000) });
  assert.equal(voiceOf(h), 'Сезон 1 • DniproFilm', 'the saved Studio is not here: the first');
  h.respond({ ok: playlist(['Кіно (1-2)', 'DniproFilm (1-2)', 'Amanogawa (1-2)'], 2, 3000) });
  openTab(h, 1);
  assert.equal(voiceOf(h), 'Сезон 3 • DniproFilm', 'the Voice shown wins over the saved one and the first');
  h.respond({ ok: playlist(['Кіно (1-2)', 'Amanogawa (1-2)'], 2, 5000) });
  openTab(h, 2);
  assert.equal(voiceOf(h), 'Сезон 5 • Amanogawa', 'no DniproFilm here: the saved choice');
  h.respond({ ok: playlist(['Субтитри (1-2)', 'Кіно (1-2)', 'Sunnysiders (1-2)'], 2, 6000) });
  openTab(h, 3);
  assert.equal(voiceOf(h), 'Сезон 6 • Кіно', 'neither: the first Ukrainian Voice');
  openTab(h, 1);
  assert.equal(voiceOf(h), 'Сезон 3 • Кіно', 'a remembered tab follows the same rule');
});

test('a Voice picked with «Озвучка: …» is the one kept on the next tab; the Voice list follows the tab', function () {
  var h = boot();
  openWalkingDead(h, { ok: playlist(['DniproFilm (1-2)', 'Кіно (1-2)'], 2, 1000) });
  h.screen().find('.uak-series__btn--voice').trigger('hover:enter');
  h.lastSelect().onSelect(h.lastSelect().items[1]);
  assert.equal(voiceOf(h), 'Сезон 1 • Кіно');
  h.respond({ ok: playlist(['DniproFilm (1-2)', 'Amanogawa (1-2)', 'Кіно (1-2)'], 2, 3000) });
  openTab(h, 1);
  assert.equal(voiceOf(h), 'Сезон 3 • Кіно');
  assert.equal(h.screen().find('.uak-series__btn--voice').text(), 'Озвучка: Кіно');
  h.screen().find('.uak-series__btn--voice').trigger('hover:enter');
  assert.deepEqual(h.lastSelect().items.map(function (i) { return i.title; }),
    ['DniproFilm (1-2)', 'Amanogawa (1-2)', 'Кіно (1-2)']);
});

function sources(groups) {
  return JSON.stringify({ ashdi: groups, fenix: [], moonanime: [], statistics: { season_number: 1 } });
}

function group(studio, file) {
  return { studio_name: studio, display_name: studio, studio_slug: studio.toLowerCase(), voice_type: null, season_number: 1,
    episodes: [{ episode_number: 1, display_episode_number: 1, title: 'Серія 1', url: 'https://ashdi.vip/vod/' + file }] };
}

test('AniHub: a tab per Title of the Franchise by year, «<Тип> · <рік>»; a tab opens its episode-sources', function () {
  var h = boot({ store: { uak_choices: { tv_1429: { source: 'anihub', studio: 'inari', player: 'ashdi', t: 1 } } } });
  h.respond({ ok: fixture('anihub-search-imdb-aot.json') });
  h.respond({ ok: sources([group('Amanogawa', 1), group('Inari', 2)]) });
  press(h, AOT);
  assert.equal(h.activeComponent(), 'uak_series');
  assert.deepEqual(labels(h), ['TV · 2013', 'TV-спешл · 2013', 'TV · 2017', 'TV · 2018', 'Спешл · 2018', 'TV · 2019',
    'TV · 2020', 'Спешл · 2021', 'TV · 2022', 'TV-спешл · 2023']);
  assert.equal(active(h), 'TV · 2013');
  h.respond({ ok: sources([group('FanVoxUA', 3), group('Inari', 4)]) });
  openTab(h, 4);
  assert.equal(h.calls.net[2].url, 'https://anihub.in.ua/api/anime/6277/episode-sources');
  assert.equal(active(h), 'Спешл · 2018');
  assert.equal(voiceOf(h), 'Сезон 1 • Inari · ashdi');
  assert.equal(h.calls.net.length, 3);
  loaderBalanced(h);
});

test('one Season still shows its tab', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-dune-uk-p2.html') });
  h.respond({ ok: fixture('playlists-serial-single-voice.json') });
  press(h, PROPHECY);
  assert.deepEqual(labels(h), ['Сезон 1']);
  assert.equal(active(h), 'Сезон 1');
});
