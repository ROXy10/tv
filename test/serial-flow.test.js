'use strict';
// Serial flow through the fake Lampa: Сезон → Озвучка → Серія, own Back stack, lazy playlist (SPEC §4.3, §4.7, §4.8).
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

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

// uk page 1 (full) → original name → uk page 2.
function searchWalkingDead(h) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  press(h, TWD);
}

test('T7: several Seasons → "UAKino — Сезон" by number → Озвучка → Серія', function () {
  var h = boot();
  searchWalkingDead(h);
  assert.equal(h.calls.net.length, 3, 'a serial runs every search request');
  var menu = h.lastSelect();
  assert.equal(menu.title, 'UAKino — Сезон');
  assert.deepEqual(titles(menu), ['Сезон 1 (2010)', 'Сезон 3 (2012)', 'Сезон 5 (2014)', 'Сезон 6 (2015)']);

  h.respond({ ok: fixture('playlists-serial.json') });
  pick(h, 'Сезон 3 (2012)');
  assert.match(h.calls.net[3].url, /news_id=5634&/);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  assert.deepEqual(titles(h.lastSelect()), ['DniproFilm (1-6)', 'Sunnysiders (1-6)', 'BaibaKoTV (1-6)', 'Мова жестів (1-6)']);

  pick(h, 'Sunnysiders (1-6)');
  assert.equal(h.calls.net.length, 4, 'the Episode menu needs no request');
  assert.equal(h.lastSelect().title, 'UAKino — Серія');
  assert.deepEqual(titles(h.lastSelect()), ['Серія 1', 'Серія 2', 'Серія 3', 'Серія 4', 'Серія 5', 'Серія 6']);
  loaderBalanced(h);
});

test('T5: one Season and one Voice → straight to the Episode menu; Back → Card screen', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-dune-uk-p2.html') });
  h.respond({ ok: fixture('playlists-serial-single-voice.json') });
  press(h, PROPHECY);
  assert.match(h.calls.net[3].url, /news_id=24872&/);
  assert.equal(h.calls.select.length, 1);
  assert.equal(h.lastSelect().title, 'UAKino — Серія');
  assert.deepEqual(titles(h.lastSelect()), ['Серія 1', 'Серія 2', 'Серія 3']);
  h.lastSelect().onBack();
  assert.deepEqual(h.calls.toggle, ['full_start']);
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

test('Voice menu: Ukrainian first, originals last with the mark, "Рейтинг озвучень" absent', function () {
  var h = boot();
  searchWalkingDead(h);
  h.respond({ ok: serialPlaylist(['Субтитри (1-2)', 'DniproFilm (1-2)', 'Оригінал (1-2)', 'Кіно (1-2)']) });
  pick(h, 'Сезон 1 (2010)');
  assert.deepEqual(titles(h.lastSelect()), [
    'DniproFilm (1-2)', 'Кіно (1-2)', 'Субтитри (1-2) · оригінал / субтитри', 'Оригінал (1-2) · оригінал / субтитри'
  ]);
});

function openEpisodes(h) {
  searchWalkingDead(h);
  h.respond({ ok: fixture('playlists-serial.json') });
  pick(h, 'Сезон 1 (2010)');
  pick(h, 'DniproFilm (1-6)');
}

test('T9: the picked Episode plays with a playlist of the Voice, neighbours unresolved', function () {
  var h = boot();
  openEpisodes(h);
  var before = h.calls.net.length;
  h.respond({ ok: fixture('ashdi-serial.html') });
  pick(h, 'Серія 2');
  assert.equal(h.calls.net.length, before + 1, 'only the picked Episode is resolved');
  assert.equal(h.calls.net[before].url, 'https://ashdi.vip/vod/153200');

  var data = h.calls.play[0];
  assert.equal(data.url, SERIAL_FILE);
  assert.equal(data.title, 'Ходячі мерці — Серія 2');
  var list = data.playlist;
  assert.equal(list.length, 6);
  assert.deepEqual(h.calls.playlist, [list], 'the same list goes to Player.playlist for the built-in Programme');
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
  openEpisodes(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  pick(h, 'Серія 1');
  var item = h.calls.play[0].playlist[1];
  var loading = h.calls.loading.length;
  var calls = 0;
  h.respond({ ok: "new Playerjs({file:'https://ashdi.vip/next/index.m3u8'})" });
  item.url(function () { calls++; });
  assert.equal(h.calls.net[h.calls.net.length - 1].url, 'https://ashdi.vip/vod/153200');
  assert.equal(item.url, 'https://ashdi.vip/next/index.m3u8');
  assert.equal(calls, 1);
  assert.equal(h.calls.loading.length, loading, 'no loader of our own: the Programme shows its own');
  assert.deepEqual(h.calls.noty, []);
});

test('T9: a failing lazy url still calls back, with an empty url', function () {
  var h = boot();
  openEpisodes(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  pick(h, 'Серія 1');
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

test('a failing Episode shows the Noty and the Episode menu again', function () {
  var h = boot();
  openEpisodes(h);
  h.respond({ ok: '<title>Змініть країну перегляду</title>' });
  pick(h, 'Серія 4');
  assert.deepEqual(h.calls.noty, ['UAKino: посилання на відео не знайдено']);
  assert.equal(h.lastSelect().title, 'UAKino — Серія');
  assert.equal(h.calls.play.length, 0);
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

test('T8: Back from Серія → Озвучка → Сезон → Card screen', function () {
  var h = boot();
  searchWalkingDead(h);
  h.respond({ ok: fixture('playlists-serial.json') });
  pick(h, 'Сезон 1 (2010)');
  pick(h, 'DniproFilm (1-6)');

  h.lastSelect().onBack();
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  h.lastSelect().onBack();
  assert.equal(h.lastSelect().title, 'UAKino — Сезон');
  assert.deepEqual(h.calls.toggle, []);
  h.lastSelect().onBack();
  assert.deepEqual(h.calls.toggle, ['full_start']);
});
