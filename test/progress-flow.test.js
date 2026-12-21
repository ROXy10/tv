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

function titles(select) {
  return select.items.map(function (i) { return i.title; });
}

function pick(h, title) {
  var s = h.lastSelect();
  var item = s.items.filter(function (i) { return i.title === title; })[0];
  assert.ok(item, 'menu item ' + title + ' in ' + titles(s));
  s.onSelect(item);
}

function openVoices(h) {
  h.respond({ ok: fixture('search-walking-dead.html') });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: fixture('search-walking-dead-p2.html') });
  press(h, TWD);
  h.respond({ ok: fixture('playlists-serial.json') });
  pick(h, 'Сезон 1 (2010)');
}

function openEpisodes(h) {
  openVoices(h);
  pick(h, 'DniproFilm (1-6)');
}

// Lampa core: Utils.hash([season, season > 10 ? ':' : '', episode, original_name].join('')).
var S1E2 = '12The Walking Dead';

test('T10: the Episode plays with its Timeline view, so the Програвач resumes from the saved position', function () {
  var views = {};
  views[makeEnv.hash(S1E2)] = { percent: 25, time: 600, duration: 2400 };
  var h = boot({ views: views });
  openEpisodes(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  pick(h, 'Серія 2');
  var data = h.calls.play[0];
  assert.equal(data.timeline.hash, h.Lampa.Utils.hash(S1E2));
  assert.equal(data.timeline.time, 600);
  assert.equal(typeof data.timeline.handler, 'function');
});

test('T10: every playlist item carries the Timeline of its own Episode', function () {
  var h = boot();
  openEpisodes(h);
  h.respond({ ok: fixture('ashdi-serial.html') });
  pick(h, 'Серія 2');
  var list = h.calls.play[0].playlist;
  assert.equal(list[1].timeline.hash, h.Lampa.Utils.hash(S1E2));
  assert.equal(list[2].timeline.hash, h.Lampa.Utils.hash('13The Walking Dead'));
});

test('T10: every item of the Серія menu draws the Timeline bar of its Episode', function () {
  var views = {};
  views[makeEnv.hash(S1E2)] = { percent: 40, time: 900, duration: 2400 };
  var h = boot({ views: views });
  openEpisodes(h);
  var menu = h.lastSelect();
  assert.equal(menu.title, 'UAKino — Серія');
  var $item = h.$('<div class="selectbox-item selector"><div class="selectbox-item__title">Серія 2</div></div>');
  menu.onDraw($item, menu.items[1]);
  var bar = $item.find('.time-line');
  assert.equal(bar.length, 1);
  assert.equal(bar.attr('data-hash'), makeEnv.hash(S1E2));
  assert.equal(bar.children().first().attr('style'), 'width:40%');
});

test('menus without progress draw no bar', function () {
  var h = boot();
  openVoices(h);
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
  openEpisodes(h);
  assert.equal(saved(h).tv_1402, undefined, 'navigating the menu writes nothing');
  h.respond({ ok: fixture('ashdi-serial.html') });
  pick(h, 'Серія 2');
  var c = saved(h).tv_1402;
  assert.deepEqual({ source: c.source, studio: c.studio, player: c.player }, { source: 'uakino', studio: 'dniprofilm', player: 'ashdi' });
  assert.equal(typeof c.t, 'number');
  assert.deepEqual(saved(h).movie_1402, other);
});

test('a failed Episode writes no choice', function () {
  var h = boot();
  openEpisodes(h);
  h.respond({ ok: '<title>Змініть країну перегляду</title>' });
  pick(h, 'Серія 4');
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

function selected(select) {
  return select.items.filter(function (i) { return i.selected; }).map(function (i) { return i.title; });
}

test('T11: the Voice watched last is highlighted, nothing is picked for the user', function () {
  var h = boot({ store: { uak_choices: { tv_1402: { source: 'uakino', studio: 'sunnysiders', player: 'ashdi', t: 1 } } } });
  openVoices(h);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  assert.deepEqual(selected(h.lastSelect()), ['Sunnysiders (1-6)']);
  assert.equal(h.calls.play.length, 0);
});

test('T11: without the same Voice, the same Studio in another Player is highlighted', function () {
  var h = boot({ store: { uak_choices: JSON.stringify({ tv_1402: { source: 'anihub', studio: 'baibakotv', player: 'fenix', t: 1 } }) } });
  openVoices(h);
  assert.deepEqual(selected(h.lastSelect()), ['BaibaKoTV (1-6)']);
});

test('T11: a film choice does not highlight in the serial with the same id', function () {
  var h = boot({ store: { uak_choices: { movie_1402: { source: 'uakino', studio: 'sunnysiders', player: 'ashdi', t: 1 } } } });
  openVoices(h);
  assert.deepEqual(selected(h.lastSelect()), []);
});

test('T11: the choice saved on play is highlighted when the Card is opened again', function () {
  var h = boot();
  openVoices(h);
  pick(h, 'Sunnysiders (1-6)');
  h.respond({ ok: fixture('ashdi-serial.html') });
  pick(h, 'Серія 1');
  openVoices(h);
  assert.deepEqual(selected(h.lastSelect()), ['Sunnysiders (1-6)']);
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
