'use strict';
// Pure helpers of the Series screen (SPEC §4.7).
var test = require('node:test');
var assert = require('node:assert/strict');
var core = require('../src/core.js');

test('episodeMeta: "Сезон N • Студія", the uakino episode range dropped', function () {
  assert.equal(core.episodeMeta({ season: 3 }, { name: 'DniproFilm (1-6)' }), 'Сезон 3 • DniproFilm');
  assert.equal(core.episodeMeta({ season: 12 }, { name: 'Кіно (Сезон 12) (1-20)' }), 'Сезон 12 • Кіно (Сезон 12)');
});

test('cardMeta: original name · year · Source; a repeated or missing original and a missing year are left out', function () {
  assert.equal(core.cardMeta({ name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' }, 'UAKino'),
    'The Walking Dead · 2010 · UAKino');
  assert.equal(core.cardMeta({ name: 'Аркейн', original_name: 'Аркейн', first_air_date: '2021-11-06' }, 'AniHub'), '2021 · AniHub');
  assert.equal(core.cardMeta({ name: 'Без року' }, 'UAKino'), 'UAKino');
});

test('watched: 90 % and up is watched; 89.9 %, 0 and no progress are not', function () {
  assert.equal(core.watched(90), true);
  assert.equal(core.watched(100), true);
  assert.equal(core.watched(89.9), false);
  assert.equal(core.watched(0), false);
  assert.equal(core.watched(undefined), false);
});

test('voiceName (the «Озвучка: …» button): the uakino range dropped, AniHub names and a missing name kept as is', function () {
  assert.equal(core.voiceName({ name: 'Кіно (Сезон 12) (1-20)' }), 'Кіно (Сезон 12)');
  assert.equal(core.voiceName({ name: 'Inari · ashdi' }), 'Inari · ashdi');
  assert.equal(core.voiceName({}), '');
});

test('episodeMeta: an AniHub Voice keeps «Студія · Плеєр»; a Title without a number is Season 1', function () {
  assert.equal(core.episodeMeta({ season: 2 }, { name: 'Inari · ashdi' }), 'Сезон 2 • Inari · ashdi');
  assert.equal(core.episodeMeta({ season: null }, { name: 'ashdi' }), 'Сезон 1 • ashdi');
});
