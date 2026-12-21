'use strict';
// Progress hash and the saved Card choice (SPEC §4.7, §4.8, §8.3).
var test = require('node:test');
var assert = require('node:assert/strict');
var core = require('../src/core.js');

function same(s) { return s; }

test('progressHash: the default hasher is Lampa Utils.hash (Java String.hashCode, abs, as a string)', function () {
  assert.equal(core.progressHash({ name: 'hello' }), '99162322');
  assert.equal(core.progressHash({ name: 'Hello World' }), '862545276');
});

test('progressHash: an Episode hashes "<season>[:]<episode><name>" like Lampa core', function () {
  assert.equal(core.progressHash({ season: 1, episode: 12, name: 'The Walking Dead' }, same), '112The Walking Dead');
  assert.equal(core.progressHash({ season: 11, episode: 2, name: 'The Walking Dead' }, same), '11:2The Walking Dead');
  assert.equal(core.progressHash({ season: 10, episode: 3, name: 'X' }, same), '103X');
});

test('progressHash: season 11 episode 2 ≠ season 1 episode 12', function () {
  assert.notEqual(
    core.progressHash({ season: 11, episode: 2, name: 'The Walking Dead' }),
    core.progressHash({ season: 1, episode: 12, name: 'The Walking Dead' })
  );
});

test('progressHash: a film hashes only its original title', function () {
  assert.equal(core.progressHash({ name: 'Dune: Part Two' }, same), 'Dune: Part Two');
});

test('progressOf: a film Card → its original title only', function () {
  var card = { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27' };
  assert.deepEqual(core.progressOf(card, { season: null }, { n: 1 }), { name: 'Dune: Part Two' });
});

test('progressOf: a serial Card → Season of the Title, Episode n, original_name of the Card', function () {
  var card = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
  assert.deepEqual(core.progressOf(card, { season: 11 }, { n: 2 }), { season: 11, episode: 2, name: 'The Walking Dead' });
  assert.deepEqual(core.progressOf(card, { season: null }, { n: 3 }), { season: 1, episode: 3, name: 'The Walking Dead' },
    'a Title without a number is season 1');
});

test('progressOf: Title.progressName replaces the Card name (AniHub non-Season Title)', function () {
  var card = { id: 1429, name: 'Атака титанів', original_name: 'Shingeki no Kyojin', first_air_date: '2013-04-07' };
  var ova = { season: 1, progressName: 'Shingeki no Kyojin: Kuinaki Sentaku' };
  assert.deepEqual(core.progressOf(card, ova, { n: 1 }), { season: 1, episode: 1, name: 'Shingeki no Kyojin: Kuinaki Sentaku' });
});

test('choiceKey: a film and a serial with the same TMDB id do not collide', function () {
  assert.equal(core.choiceKey({ id: 100, title: 'Фільм', release_date: '2020-01-01' }), 'movie_100');
  assert.equal(core.choiceKey({ id: 100, name: 'Серіал', first_air_date: '2020-01-01' }), 'tv_100');
});

function choice(t) {
  return { source: 'uakino', studio: 'dniprofilm', player: 'ashdi', t: t };
}

test('saveChoice: the 201st entry evicts the oldest by t', function () {
  var choices = {};
  for (var i = 1; i <= 200; i++) choices = core.saveChoice(choices, 'tv_' + i, choice(1000 + i));
  assert.equal(Object.keys(choices).length, 200);
  // Re-saving tv_2 refreshes its t, so tv_1 stays the oldest.
  choices = core.saveChoice(choices, 'tv_2', choice(5000));
  choices = core.saveChoice(choices, 'movie_7', choice(6000));
  assert.equal(Object.keys(choices).length, 200);
  assert.ok(!('tv_1' in choices), 'the oldest is gone');
  assert.deepEqual(choices.tv_2, choice(5000));
  assert.deepEqual(choices.movie_7, choice(6000));
  assert.ok('tv_3' in choices);
});

test('saveChoice: overwriting a key evicts nothing and leaves the input untouched', function () {
  var before = { tv_1: choice(1), movie_1: choice(2) };
  var after = core.saveChoice(before, 'tv_1', choice(3));
  assert.deepEqual(after, { tv_1: choice(3), movie_1: choice(2) });
  assert.deepEqual(before.tv_1, choice(1));
});

test('readChoices: a stored object, a JSON string, or junk → a choices object', function () {
  assert.deepEqual(core.readChoices({ tv_1: choice(1) }), { tv_1: choice(1) });
  assert.deepEqual(core.readChoices(JSON.stringify({ tv_1: choice(1) })), { tv_1: choice(1) });
  assert.deepEqual(core.readChoices(''), {});
  assert.deepEqual(core.readChoices('not json'), {});
  assert.deepEqual(core.readChoices([1, 2]), {});
  assert.deepEqual(core.readChoices(null), {});
});

function v(name, player) {
  return { name: name, studio: core.studioKey(name), player: player || 'ashdi' };
}

test('pickVoice: the same Voice (studio + player) first, then the same Studio', function () {
  var voices = [v('Inari', 'ashdi'), v('Кіно'), v('Inari', 'fenix')];
  assert.equal(core.pickVoice(voices, { source: 'anihub', studio: 'inari', player: 'fenix', t: 1 }), 2);
  assert.equal(core.pickVoice(voices, { source: 'anihub', studio: 'inari', player: 'moon', t: 1 }), 0);
});

test('pickVoice: «DniproFilm (1-20)» matches «DniproFilm (1-8)»; source is not compared', function () {
  var saved = v('DniproFilm (1-8)');
  var voices = [v('Sunnysiders (1-20)'), v('DniproFilm (1-20)')];
  assert.equal(core.pickVoice(voices, { source: 'anihub', studio: saved.studio, player: 'ashdi', t: 1 }), 1);
});

test('pickVoice: no saved choice or no match → -1 (nothing is picked)', function () {
  var voices = [v('DniproFilm (1-6)')];
  assert.equal(core.pickVoice(voices, undefined), -1);
  assert.equal(core.pickVoice(voices, { studio: 'baibakotv', player: 'ashdi', t: 1 }), -1);
  assert.equal(core.pickVoice(voices, { studio: '', player: 'ashdi', t: 1 }), -1);
});

var SAVED_KINO = { source: 'anihub', studio: 'кіно', player: 'ashdi', t: 1 };

test('pickVoice on a tab change: the current Voice wins over the saved choice', function () {
  var voices = [v('Кіно'), v('Inari', 'fenix'), v('Inari')];
  assert.equal(core.pickVoice(voices, SAVED_KINO, v('Inari', 'ashdi')), 2);
});

test('pickVoice on a tab change: no current Voice → its Studio in another Player, still before the saved choice', function () {
  var voices = [v('Кіно'), v('Inari', 'fenix')];
  assert.equal(core.pickVoice(voices, SAVED_KINO, v('Inari', 'ashdi')), 1);
});

test('pickVoice on a tab change: no current Studio → the saved choice, else -1 (the first)', function () {
  var voices = [v('Amanogawa'), v('Кіно (1-8)')];
  assert.equal(core.pickVoice(voices, SAVED_KINO, v('Inari')), 1);
  assert.equal(core.pickVoice(voices, undefined, v('Inari')), -1);
  assert.equal(core.pickVoice(voices, { studio: 'baibakotv', player: 'ashdi', t: 1 }, v('Inari')), -1);
});

test('orderSources: the saved Source goes first when it is available', function () {
  assert.deepEqual(core.orderSources(['anihub', 'uakino'], { source: 'uakino', studio: 'x', player: 'ashdi', t: 1 }),
    ['uakino', 'anihub']);
  assert.deepEqual(core.orderSources(['anihub', 'uakino'], { source: 'anihub', studio: 'x', player: 'ashdi', t: 1 }),
    ['anihub', 'uakino']);
});

test('orderSources: a saved Source that is not available, or no choice → the rule order as is', function () {
  assert.deepEqual(core.orderSources(['uakino'], { source: 'anihub', studio: 'x', player: 'fenix', t: 1 }), ['uakino']);
  assert.deepEqual(core.orderSources(['anihub', 'uakino'], undefined), ['anihub', 'uakino']);
  assert.deepEqual(core.orderSources(['anihub', 'uakino'], { studio: 'x', player: 'ashdi', t: 1 }), ['anihub', 'uakino']);
});

test('progressHash: an AniHub OVA as season 1 with its own title ≠ season 1 of the Card', function () {
  assert.notEqual(
    core.progressHash({ season: 1, episode: 1, name: 'Shingeki no Kyojin: Kuinaki Sentaku' }),
    core.progressHash({ season: 1, episode: 1, name: 'Attack on Titan' })
  );
});
