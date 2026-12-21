'use strict';
// Progress and the saved Card choice through the fake Lampa (SPEC §4.7, §4.8; T10, T11).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var TWD = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
var DUNE2 = { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27' };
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

function pick(h, title) {
  var s = h.lastSelect();
  var item = s.items.filter(function (i) { return i.title === title; })[0];
  assert.ok(item, 'menu item ' + title);
  s.onSelect(item);
}

// The Series screen of The Walking Dead, Season 1.
function openScreen(h) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  h.respond({ ok: fixture('playlists-serial.json') });
  press(h, TWD);
  assert.equal(h.activeComponent(), 'uak_series');
}

function cards(h) {
  return h.screen().find('.uak-ep');
}

// Remote: from the first card right (n − 1) times, then OK.
function enter(h, n) {
  for (var i = 1; i < n; i++) h.key('right');
  h.key('enter');
}

function shownVoice(h) {
  return cards(h).first().find('.uak-ep__meta').text();
}

// Lampa core: Utils.hash([season, season > 10 ? ':' : '', episode, original_name].join('')).
var S1E2 = '12The Walking Dead';

test('T10: the Episode plays with its Timeline view, so the Програвач resumes from the saved position', function () {
  var views = {};
  views[makeEnv.hash(S1E2)] = { percent: 25, time: 600, duration: 2400 };
  var h = boot({ views: views });
  openScreen(h);
  assert.equal(cards(h).index(h.focused()), 1, 'the screen opens on Episode 2, where I stopped');
  h.respond({ ok: fixture('ashdi-serial.html') });
  h.key('enter');
  var data = h.calls.play[0];
  assert.equal(data.timeline.hash, h.Lampa.Utils.hash(S1E2));
  assert.equal(data.timeline.time, 600);
  assert.equal(typeof data.timeline.handler, 'function');
});

test('T10: every playlist item carries the Timeline of its own Episode', function () {
  var h = boot();
  openScreen(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 2);
  var list = h.calls.play[0].playlist;
  assert.equal(list[1].timeline.hash, h.Lampa.Utils.hash(S1E2));
  assert.equal(list[2].timeline.hash, h.Lampa.Utils.hash('13The Walking Dead'));
});

test('T10: every Episode card draws the Timeline bar of its Episode', function () {
  var views = {};
  views[makeEnv.hash(S1E2)] = { percent: 40, time: 900, duration: 2400 };
  var h = boot({ views: views });
  openScreen(h);
  var bar = cards(h).eq(1).find('.time-line');
  assert.equal(bar.length, 1);
  assert.equal(bar.attr('data-hash'), makeEnv.hash(S1E2));
  assert.equal(bar.children().first().attr('style'), 'width:40%');
  assert.equal(cards(h).eq(0).find('.time-line').attr('data-hash'), makeEnv.hash('11The Walking Dead'));
});

test('an Episode watched to ≥ 90 % carries the eye, one under 90 % does not', function () {
  var views = {};
  views[makeEnv.hash('11The Walking Dead')] = { percent: 90, time: 2160, duration: 2400 };
  views[makeEnv.hash(S1E2)] = { percent: 89, time: 2136, duration: 2400 };
  var h = boot({ views: views });
  openScreen(h);
  assert.equal(cards(h).eq(0).hasClass('uak-ep--watched'), true);
  assert.equal(cards(h).eq(1).hasClass('uak-ep--watched'), false);
  assert.equal(cards(h).eq(2).hasClass('uak-ep--watched'), false);
});

test('back from the Програвач the card shows the fresh progress (Timeline.update by hash), eye included', function () {
  var h = boot();
  openScreen(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 2);
  // The Програвач saves the position through the handler of the Timeline it was given.
  h.calls.play[0].timeline.handler(95, 2280, 2400);
  var card = cards(h).eq(1);
  assert.equal(card.find('.time-line').children().first().css('width'), '95%');
  assert.equal(card.hasClass('uak-ep--watched'), true);
  assert.equal(cards(h).eq(0).hasClass('uak-ep--watched'), false);
});

test('a closed screen no longer listens to Timeline updates', function () {
  var h = boot();
  var before = h.Lampa.Timeline.listener.count('update');
  openScreen(h);
  assert.equal(h.Lampa.Timeline.listener.count('update'), before + 1);
  h.key('back');
  assert.equal(h.Lampa.Timeline.listener.count('update'), before);
});

test('a film Voice menu draws no bar', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE2);
  var menu = h.lastSelect();
  assert.equal(menu.title, 'UAKino — Озвучка');
  var $item = h.$('<div class="selectbox-item selector"></div>');
  menu.onDraw($item, menu.items[0]);
  assert.equal($item.find('.time-line').length, 0);
});

function saved(h) {
  return h.store.uak_choices;
}

test('the Card choice is written on play start, keyed by Card type, keeping other Cards', function () {
  var other = { source: 'uakino', studio: 'kino', player: 'ashdi', t: 1 };
  var h = boot({ store: { uak_choices: { movie_1402: other } } });
  openScreen(h);
  assert.equal(saved(h).tv_1402, undefined, 'opening the screen writes nothing');
  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 2);
  var c = saved(h).tv_1402;
  assert.deepEqual({ source: c.source, studio: c.studio, player: c.player }, { source: 'uakino', studio: 'dniprofilm', player: 'ashdi' });
  assert.equal(typeof c.t, 'number');
  assert.deepEqual(saved(h).movie_1402, other);
});

test('a failed Episode writes no choice', function () {
  var h = boot();
  openScreen(h);
  h.respond({ ok: '<title>Змініть країну перегляду</title>' });
  enter(h, 4);
  assert.equal(saved(h), undefined);
});

test('a film Card is saved under movie_<id>', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE2);
  h.respond({ ok: fixture('ashdi-film.html') });
  pick(h, 'Дубляж Postmodern');
  assert.equal(saved(h).movie_693134.studio, 'дубляжpostmodern');
});

test('T11: the screen shows the Voice watched last, nothing plays by itself', function () {
  var h = boot({ store: { uak_choices: { tv_1402: { source: 'uakino', studio: 'sunnysiders', player: 'ashdi', t: 1 } } } });
  openScreen(h);
  assert.equal(shownVoice(h), 'Сезон 1 • Sunnysiders');
  assert.equal(h.calls.play.length, 0);
});

test('T11: without the same Voice, the same Studio in another Player is shown', function () {
  var h = boot({ store: { uak_choices: JSON.stringify({ tv_1402: { source: 'anihub', studio: 'baibakotv', player: 'fenix', t: 1 } }) } });
  openScreen(h);
  assert.equal(shownVoice(h), 'Сезон 1 • BaibaKoTV');
});

test('T11: a film choice does not apply to the serial with the same id', function () {
  var h = boot({ store: { uak_choices: { movie_1402: { source: 'uakino', studio: 'sunnysiders', player: 'ashdi', t: 1 } } } });
  openScreen(h);
  assert.equal(shownVoice(h), 'Сезон 1 • DniproFilm');
});

test('T11: the choice saved on play is the Voice of the screen when the Card is opened again', function () {
  var h = boot({ store: { uak_choices: JSON.stringify({ tv_1402: { source: 'uakino', studio: 'sunnysiders', player: 'fenix', t: 1 } }) } });
  openScreen(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 1);
  assert.equal(saved(h).tv_1402.player, 'ashdi');
  h.key('back');
  openScreen(h);
  assert.equal(shownVoice(h), 'Сезон 1 • Sunnysiders');
});

test('T10: a film plays with the Timeline of the Card original title', function () {
  var h = boot();
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE2);
  h.respond({ ok: fixture('ashdi-film.html') });
  pick(h, 'Дубляж Postmodern');
  assert.equal(h.calls.play[0].timeline.hash, h.Lampa.Utils.hash('Dune: Part Two'));
});
