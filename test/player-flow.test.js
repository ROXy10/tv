'use strict';
// Built-in vs external Програвач at play time (SPEC §4.8, T9a/T9b).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var TWD = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
var EMPTY_SEARCH = '<html><body><div class="berrors">За Вашим запитом нічого не знайдено</div></body></html>';
var SERIAL_FILE = 'https://ashdi.vip/video21/2/new/s_1_ep_1_151834/hls/BKiBlHaMlvtVhA7+AA==/index.m3u8';

function boot(opts) {
  var h = makeEnv(opts);
  create(h.env).start();
  return h;
}

function pick(h, title) {
  var s = h.lastSelect();
  var item = s.items.filter(function (i) { return i.title === title; })[0];
  assert.ok(item, 'menu item ' + title);
  s.onSelect(item);
}

// The Walking Dead, Season 1, DniproFilm (6 Episodes) → Серія <n>.
function playEpisode(h, n) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  var root = h.cardRoot();
  h.openCard(root, TWD);
  root.find('.view--uak').trigger('hover:enter');
  h.respond({ ok: fixture('playlists-serial.json') });
  pick(h, 'Сезон 1 (2010)');
  pick(h, 'DniproFilm (1-6)');
  h.respond({ ok: fixture('ashdi-serial.html') });
  pick(h, 'Серія ' + n);
  return h.calls.play[0];
}

test('T9b: the external Програвач (Android, player = android) gets one Episode, no playlist', function () {
  var h = boot({ store: { player: 'android' } });
  var data = playEpisode(h, 2);
  assert.equal(data.url, SERIAL_FILE);
  assert.equal(data.playlist, undefined);
  assert.deepEqual(h.calls.playlist, []);
});

test('T9a: the built-in Програвач gets season and episode in data and in every playlist item', function () {
  var h = boot();
  var data = playEpisode(h, 2);
  assert.equal(data.season, 1);
  assert.equal(data.episode, 2);
  assert.deepEqual(data.playlist.map(function (i) { return [i.season, i.episode]; }),
    [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6]]);
});

test('T9a: a failing lazy resolve shows the error Noty and still calls back', function () {
  var h = boot();
  var list = playEpisode(h, 1).playlist;
  var calls = 0;
  h.respond({ ok: '<title>Змініть країну перегляду</title>' });
  list[1].url(function () { calls++; });
  assert.deepEqual(h.calls.noty, ['UAKino: посилання на відео не знайдено']);
  assert.equal(calls, 1);
  h.respond({ err: [{ status: 0, message: 'request error: timeout' }] });
  list[2].url(function () { calls++; });
  assert.equal(h.calls.noty[1], 'UAKino: сторінка / плеєр не відкрився');
  assert.equal(calls, 2);
});
