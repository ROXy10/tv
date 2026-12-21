'use strict';
// Pure helpers of the Series screen (SPEC §4.7).
var test = require('node:test');
var assert = require('node:assert/strict');
var core = require('../src/core.js');

test('episodeMeta: "Сезон N • Студія", the uakino episode range dropped', function () {
  assert.equal(core.episodeMeta({ season: 3 }, { name: 'DniproFilm (1-6)' }), 'Сезон 3 • DniproFilm');
  assert.equal(core.episodeMeta({ season: 12 }, { name: 'Кіно (Сезон 12) (1-20)' }), 'Сезон 12 • Кіно (Сезон 12)');
});

test('episodeMeta: an AniHub Voice keeps «Студія · Плеєр»; a Title without a number is Season 1', function () {
  assert.equal(core.episodeMeta({ season: 2 }, { name: 'Inari · ashdi' }), 'Сезон 2 • Inari · ashdi');
  assert.equal(core.episodeMeta({ season: null }, { name: 'ashdi' }), 'Сезон 1 • ashdi');
});
