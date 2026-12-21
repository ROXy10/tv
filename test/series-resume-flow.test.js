'use strict';
// Focus "where I stopped" on the Series screen through the fake Lampa (SPEC §4.7.1, US 41–43, 60).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');
var core = require('../src/core.js');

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

function tabs(h) {
  return h.screen().find('.uak-tab');
}

function active(h) {
  return h.screen().find('.uak-tab--active').text();
}

function cards(h) {
  return h.screen().find('.uak-ep');
}

// Index of the focused Episode card, -1 when the focus is elsewhere.
function focusedCard(h) {
  return cards(h).index(h.focused());
}

function choice(h) {
  return JSON.parse(JSON.stringify(h.store.uak_choices)).tv_1402;
}

// Timeline hash of Episode e of Season s of The Walking Dead, as the Програвач saves it.
function hash(s, e) {
  return core.progressHash({ season: s, episode: e, name: TWD.original_name }, makeEnv.hash);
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

// Search (uk page 1 → original → uk page 2), then the playlist of the tab that opens first.
function openWalkingDead(h, first) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond(first || { ok: fixture('playlists-serial.json') });
  press(h, TWD);
}

test('an Episode played → the choice keeps its Title; the Card reopened → the same tab, focus on the next Episode', function () {
  var h = boot();
  openWalkingDead(h);
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  h.key('up');
  h.key('right');
  h.key('enter');
  assert.equal(active(h), 'Сезон 3');
  h.Lampa.Controller.toggle('content');
  h.key('down');
  h.key('right');
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.key('enter');
  assert.equal(h.calls.play.length, 1);
  assert.equal(choice(h).title, 5634, 'the id of the Season 3 Title');
  assert.equal(choice(h).studio, 'dniprofilm');
  // The Програвач saves 95 % of Episode 2 and closes.
  h.calls.play[0].timeline.handler(95, 1900, 2000);
  h.key('back');
  assert.equal(h.activeComponent(), 'full');

  var net = h.calls.net.length;
  openWalkingDead(h, { ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  assert.match(h.calls.net[net + 3].url, /news_id=5634&/, 'Season 3 is the one requested');
  assert.equal(h.calls.net.length, net + 4, 'no request for Season 1');
  assert.equal(active(h), 'Сезон 3');
  assert.equal(focusedCard(h), 2, 'Episode 3: Episode 2 was watched');
});

test('the choice is written only when playback starts: opening the screen and a tab write nothing', function () {
  var h = boot();
  openWalkingDead(h);
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  h.key('up');
  h.key('right');
  h.key('enter');
  assert.equal(h.store.uak_choices, undefined);
});

test('an old choice without title: the first tab, focus on the last Episode with progress', function () {
  var views = {};
  views[hash(1, 2)] = { percent: 100 };
  views[hash(1, 5)] = { percent: 40 };
  var h = boot({ views: views, store: { uak_choices: { tv_1402: { source: 'uakino', studio: 'dniprofilm', player: 'ashdi', t: 1 } } } });
  openWalkingDead(h);
  assert.equal(active(h), 'Сезон 1');
  assert.equal(focusedCard(h), 4, 'Episode 5 at 40 %');
});

test('a saved Title no longer among the tabs → the first tab; the last Episode of the tab watched → focus stays on it', function () {
  var views = {};
  views[hash(1, 6)] = { percent: 97 };
  var h = boot({ views: views, store: { uak_choices: { tv_1402: { source: 'uakino', studio: 'dniprofilm', player: 'ashdi', title: 1, t: 1 } } } });
  openWalkingDead(h);
  assert.equal(active(h), 'Сезон 1');
  assert.equal(cards(h).length, 6);
  assert.equal(focusedCard(h), 5);
});

test('AniHub: the saved Title of the Franchise opens first, with no request for the first tab', function () {
  var AOT = { id: 1429, name: 'Атака титанів', original_name: '進撃の巨人', first_air_date: '2013-04-07',
    genres: [{ id: 16 }], original_language: 'ja', external_ids: { imdb_id: 'tt2560140' } };
  var h = boot({ store: { uak_choices: { tv_1429: { source: 'anihub', studio: 'inari', player: 'ashdi', title: 6277, t: 1 } } } });
  h.respond({ ok: fixture('anihub-search-imdb-aot.json') });
  h.respond({ ok: JSON.stringify({ ashdi: [{ studio_name: 'Inari', display_name: 'Inari', studio_slug: 'inari', voice_type: null,
    season_number: 1, episodes: [{ episode_number: 1, display_episode_number: 1, title: 'Серія 1', url: 'https://ashdi.vip/vod/1' }] }],
  fenix: [], moonanime: [], statistics: { season_number: 1 } }) });
  press(h, AOT);
  assert.equal(h.calls.net.length, 2);
  assert.equal(h.calls.net[1].url, 'https://anihub.in.ua/api/anime/6277/episode-sources');
  assert.equal(active(h), 'Спешл · 2018');
});

test('down from a tab opened later lands on its resume Episode', function () {
  var views = {};
  views[hash(3, 1)] = { percent: 92 };
  var h = boot({ views: views });
  openWalkingDead(h);
  h.respond({ ok: playlist(['DniproFilm (1-3)'], 3, 3000) });
  h.key('up');
  h.key('right');
  h.key('enter');
  h.Lampa.Controller.toggle('content');
  assert.equal(h.focused(), tabs(h)[1]);
  h.key('down');
  assert.equal(focusedCard(h), 1, 'Episode 2: Episode 1 was watched');
});
