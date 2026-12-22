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

// The Walking Dead: the Series screen opens on Season 1, DniproFilm (6 Episodes) → OK on card <n>.
function playEpisode(h, n) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: fixture('playlists-serial.json') });
  var root = h.cardRoot();
  h.openCard(root, TWD);
  root.find('.view--uak').trigger('hover:enter');
  assert.equal(h.activeComponent(), 'uak_series');
  h.respond({ ok: fixture('ashdi-serial.html') });
  for (var i = 1; i < n; i++) h.key('right');
  h.key('enter');
  return h.calls.play[0];
}

test('T9b: the external Програвач (Android, player = android) gets one Episode, no playlist', function () {
  var h = boot({ store: { player: 'android' } });
  var data = playEpisode(h, 2);
  assert.equal(data.url, SERIAL_FILE);
  assert.equal(data.playlist, undefined);
  assert.deepEqual(h.calls.playlist, []);
});

var BEST = 'https://ashdi.vip/video22/1/serials/fanvox_sousou_no_frieren/frren_knczya_shlyaxu__01_104245/hls/1080/BqiXj3SRlOVCmw33/index.m3u8';

test('ashdi by default: the master plays as is, no master request', function () {
  var h = boot({ store: { player: 'android' } });
  var data = playEpisode(h, 2);
  assert.deepEqual(h.calls.master, []);
  assert.equal(data.url, SERIAL_FILE);
  assert.equal(data.quality, undefined);
});

test('uak_best_quality: the highest variant of the master plays, URL only without a quality map', function () {
  var h = boot({ store: { player: 'android', uak_best_quality: true } });
  h.master({ ok: fixture('ashdi-master.m3u8') });
  var data = playEpisode(h, 2);
  assert.deepEqual(h.calls.master.map(function (c) { return c.url; }), [SERIAL_FILE]);
  assert.equal(data.url, BEST);
  assert.equal(data.quality, undefined);
  assert.equal(h.calls.play.length, 1);
});

test('uak_best_quality: a master that fails or is not a master → it plays as is, no error Noty', function () {
  var h = boot({ store: { player: 'android', uak_best_quality: true } });
  var data = playEpisode(h, 2);
  assert.equal(h.calls.master.length, 1);
  assert.equal(data.url, SERIAL_FILE);
  assert.deepEqual(h.calls.noty, []);
  var h2 = boot({ store: { player: 'android', uak_best_quality: true } });
  h2.master({ ok: '#EXTM3U\n#EXTINF:7.8,\nsegment1.ts\n' });
  assert.equal(playEpisode(h2, 2).url, SERIAL_FILE);
});

test('uak_best_quality: a lazy playlist item picks its highest variant too', function () {
  var h = boot({ store: { uak_best_quality: true } });
  var list = playEpisode(h, 1).playlist;
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.master({ ok: fixture('ashdi-master.m3u8') });
  list[1].url(function () {});
  assert.equal(list[1].url, BEST);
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
  assert.deepEqual(h.calls.noty, ['RKino: посилання на відео не знайдено']);
  assert.equal(calls, 1);
  h.respond({ err: [{ status: 0, message: 'request error: timeout' }] });
  list[2].url(function () { calls++; });
  assert.equal(h.calls.noty[1], 'RKino: сторінка / плеєр не відкрився');
  assert.equal(calls, 2);
});
