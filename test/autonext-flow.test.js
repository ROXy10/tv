'use strict';
// Autonext on the Series screen after the external Програвач (SPEC §4.8, T18).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var TWD = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
var EMPTY_SEARCH = '<html><body><div class="berrors">За Вашим запитом нічого не знайдено</div></body></html>';
var EXTERNAL = { player: 'android' };

function boot(store) {
  var h = makeEnv({ store: store });
  create(h.env).start();
  return h;
}

function cards(h) {
  return h.screen().find('.uak-ep');
}

function countdown(h) {
  return h.screen() ? h.screen().find('.uak-autonext') : h.$();
}

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

// The Walking Dead on uakino: tabs Сезон 1/3/5/6, the screen on Season 1, DniproFilm (6 Episodes) first.
function openWalkingDead(h) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: fixture('playlists-serial.json') });
  var root = h.cardRoot();
  h.openCard(root, TWD);
  root.find('.view--uak').trigger('hover:enter');
  assert.equal(h.activeComponent(), 'uak_series');
}

// Remote from the first card to card n, OK; ashdi answers.
function play(h, n) {
  for (var i = 1; i < n; i++) h.key('right');
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.key('enter');
}

function played(h) {
  return h.calls.play.map(function (d) { return d.episode; });
}

test('external: back at ≥ 90 % → «Наступна Серія через 5 с» on the screen, then the next Episode of the Voice plays', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 2);
  assert.deepEqual(played(h), [2]);
  h.returnFromPlayer(95);
  assert.equal(countdown(h).find('.uak-autonext__text').text(), 'Наступна Серія через 5 с');
  assert.equal(countdown(h).find('.uak-autonext__name').text(), 'Серія 3');
  assert.equal(countdown(h).closest('.scroll').length, 0, 'position:fixed would move with the transformed Scroll body');
  assert.equal(h.focused(), cards(h)[2], 'the next Episode card is focused');
  var net = h.calls.net.length;
  h.tick(4000);
  assert.equal(countdown(h).find('.uak-autonext__text').text(), 'Наступна Серія через 1 с');
  assert.equal(h.calls.net.length, net, 'nothing is resolved before the countdown ends');
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.tick(1000);
  assert.equal(h.calls.net[net].url, 'https://ashdi.vip/vod/153892');
  assert.deepEqual(played(h), [2, 3]);
  assert.equal(h.calls.play[1].playlist, undefined, 'still one Episode for the external Програвач');
  assert.equal(countdown(h).length, 0);
  assert.equal(h.timers(), 0);
  loaderBalanced(h);
});

test('Back during the countdown cancels it: the screen stays, the focus on the next Episode, nothing plays', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 2);
  h.returnFromPlayer(97);
  h.tick(2000);
  h.key('back');
  assert.equal(countdown(h).length, 0);
  assert.equal(h.activeComponent(), 'uak_series', 'Back leaves only the countdown, not the screen');
  assert.equal(h.focused(), cards(h)[2]);
  h.tick(10000);
  assert.deepEqual(played(h), [2]);
  h.key('right');
  assert.equal(h.focused(), cards(h)[3], 'the remote is back on the grid');
});

test('OK during the countdown plays the next Episode at once, under the loader, and writes the choice', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 1);
  delete h.store.uak_choices;
  h.returnFromPlayer(100);
  var loading = h.calls.loading.length;
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.key('enter');
  assert.deepEqual(played(h), [1, 2]);
  assert.deepEqual(h.calls.loading.slice(loading), ['start', 'stop']);
  assert.equal(JSON.parse(JSON.stringify(h.store.uak_choices)).tv_1402.studio, 'dniprofilm');
  assert.equal(countdown(h).length, 0);
  h.tick(10000);
  assert.deepEqual(played(h), [1, 2], 'the count does not fire again');
});

function autoplay(h) {
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.tick(5000);
}

test('a chain 4 → 5 → 6; after the last Episode of the Title no countdown, the focus on the next Season tab', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 4);
  h.returnFromPlayer(95);
  autoplay(h);
  h.returnFromPlayer(92);
  autoplay(h);
  assert.deepEqual(played(h), [4, 5, 6]);
  h.returnFromPlayer(99);
  assert.equal(countdown(h).length, 0);
  assert.equal(h.timers(), 0);
  assert.equal(h.focused(), h.screen().find('.uak-tab')[1]);
  assert.equal(h.screen().find('.uak-tab--active').text(), 'Сезон 1', 'the next Season is focused, not opened');
  h.tick(10000);
  assert.deepEqual(played(h), [4, 5, 6]);
  loaderBalanced(h);
});

test('the last Episode of the last tab: no countdown, the focus stays', function () {
  var h = boot(EXTERNAL);
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-dune-uk-p2.html') });
  h.respond({ ok: fixture('playlists-serial-single-voice.json') });
  var root = h.cardRoot();
  h.openCard(root, { id: 90228, name: 'Дюна: Пророцтво', original_name: 'Dune: Prophecy', first_air_date: '2024-11-17' });
  root.find('.view--uak').trigger('hover:enter');
  var last = cards(h).length;
  play(h, last);
  h.returnFromPlayer(95);
  assert.equal(countdown(h).length, 0);
  assert.equal(h.focused(), cards(h)[last - 1]);
});

test('an Episode that fails in the chain → Noty, the chain stops with the focus on it', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 2);
  h.returnFromPlayer(95);
  h.respond({ ok: '<title>Змініть країну перегляду</title>' });
  h.tick(5000);
  assert.deepEqual(h.calls.noty, ['RKino: посилання на відео не знайдено']);
  assert.deepEqual(played(h), [2]);
  assert.equal(h.activeComponent(), 'uak_series');
  // Core Loading.stop toggles the saved controller back on.
  h.Lampa.Controller.toggle('content');
  assert.equal(h.focused(), cards(h)[2]);
  h.returnFromPlayer(95);
  assert.equal(countdown(h).length, 0, 'the update of the Episode played before starts nothing');
  assert.equal(h.timers(), 0);
  loaderBalanced(h);
});

// The Програвач closed on Episode 2 with percent: no countdown and nothing more plays.
function noAutonext(h, percent) {
  var toggles = h.calls.toggle.length;
  h.returnFromPlayer(percent);
  assert.deepEqual(h.calls.toggle.slice(toggles), [], 'the remote stays where it is');
  assert.equal(h.$('.uak-autonext').length, 0);
  assert.equal(h.timers(), 0);
  h.tick(10000);
  assert.deepEqual(played(h), [2]);
}

test('left before 90 % → no Autonext; the eye stays off', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 2);
  noAutonext(h, 89);
  assert.equal(cards(h).eq(1).hasClass('uak-ep--watched'), false);
  assert.equal(h.focused(), cards(h)[1]);
});

test('Lampa «Наступна серія» (playlist_next) off → no Autonext', function () {
  [false, 'false'].forEach(function (off) {
    var h = boot({ player: 'android', playlist_next: off });
    openWalkingDead(h);
    play(h, 2);
    noAutonext(h, 95);
  });
});

test('the screen closed before the Програвач returns → no Autonext, no listener left', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 2);
  h.key('back');
  assert.equal(h.activeComponent(), 'full');
  assert.equal(h.Lampa.Timeline.listener.count('update'), 0);
  noAutonext(h, 95);
});

test('another activity over the screen when the Програвач returns → no Autonext', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 2);
  h.Lampa.Component.add('other', function () {
    var el = h.$('<div></div>');
    this.create = function () {};
    this.start = function () {};
    this.render = function () { return el; };
    this.destroy = function () {};
  });
  h.Lampa.Activity.push({ url: '', component: 'other' });
  noAutonext(h, 95);
});

test('another activity over the screen during the countdown stops it without taking the remote', function () {
  var h = boot(EXTERNAL);
  openWalkingDead(h);
  play(h, 2);
  h.returnFromPlayer(95);
  h.tick(1000);
  h.Lampa.Component.add('other', function () {
    var el = h.$('<div></div>');
    this.create = function () {};
    this.start = function () {};
    this.render = function () { return el; };
    this.destroy = function () {};
  });
  h.Lampa.Activity.push({ url: '', component: 'other' });
  var toggles = h.calls.toggle.length;
  h.tick(10000);
  assert.deepEqual(h.calls.toggle.slice(toggles), []);
  assert.deepEqual(played(h), [2]);
  assert.equal(h.$('.uak-autonext').length, 0);
  assert.equal(h.timers(), 0);
});

var FRIEREN = { id: 209867, name: 'Фрірен, що проводжає в останню путь', original_name: '葬送のフリーレン',
  first_air_date: '2023-09-29', genres: [{ id: 16 }], original_language: 'ja', external_ids: { imdb_id: 'tt22248376' } };

test('fenix: the next Episode resolves its vod page and episode API only when the countdown ends', function () {
  var h = boot({ player: 'android', uak_choices: { tv_209867: { source: 'anihub', studio: 'amanogawa', player: 'fenix', t: 1 } } });
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  var root = h.cardRoot();
  h.openCard(root, FRIEREN);
  root.find('.view--uak').trigger('hover:enter');
  assert.equal(cards(h).first().find('.uak-ep__meta').text(), 'Сезон 1 • Amanogawa · fenix');
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ ok: fixture('fenix-episode.json') });
  h.key('enter');
  assert.equal(h.calls.play[0].playlist, undefined);
  var net = h.calls.net.length;
  h.returnFromPlayer(93);
  h.tick(4999);
  assert.equal(h.calls.net.length, net, 'no preloading: fenix limits Episodes per session');
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ ok: fixture('fenix-episode.json') });
  h.tick(1);
  assert.equal(h.calls.net.length, net + 2);
  assert.match(h.calls.net[net].url, /^https:\/\/fenixplay\.xyz\/vod\//);
  assert.match(h.calls.net[net + 1].url, /^https:\/\/fenixplay\.xyz\/api\/playback\//);
  assert.deepEqual(played(h), [1, 2]);
  h.returnFromPlayer(95);
  assert.equal(countdown(h).find('.uak-autonext__name').text(), cards(h).eq(2).find('.uak-ep__name').text(), 'the chain goes on');
  loaderBalanced(h);
});

test('fenix 429 in the chain → the fenix Noty, the chain stops on that Episode', function () {
  var h = boot({ player: 'android', uak_choices: { tv_209867: { source: 'anihub', studio: 'amanogawa', player: 'fenix', t: 1 } } });
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  var root = h.cardRoot();
  h.openCard(root, FRIEREN);
  root.find('.view--uak').trigger('hover:enter');
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ ok: fixture('fenix-episode.json') });
  h.key('enter');
  h.returnFromPlayer(95);
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ err: [{ status: 429, message: 'request error: 429' }] });
  h.tick(5000);
  assert.deepEqual(h.calls.noty, ['RKino: fenix: ліміт серій, спробуйте пізніше або інший плеєр']);
  assert.deepEqual(played(h), [1]);
  h.Lampa.Controller.toggle('content');
  assert.equal(h.focused(), cards(h)[1]);
  assert.equal(h.timers(), 0);
  loaderBalanced(h);
});

test('the built-in Програвач: Lampa moves to the next Episode itself, the plugin starts no countdown', function () {
  var h = boot();
  openWalkingDead(h);
  play(h, 2);
  assert.equal(h.calls.play[0].playlist.length, 6);
  noAutonext(h, 95);
});
