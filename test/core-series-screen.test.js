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

test('tabLabel: a uakino Title is «Сезон N»; one without a number is Season 1', function () {
  assert.equal(core.tabLabel({ source: 'uakino', season: 3, year: 2012, title: 'Ходячі мерці 3 сезон' }), 'Сезон 3');
  assert.equal(core.tabLabel({ source: 'uakino', season: null, title: 'Мерці' }), 'Сезон 1');
});

test('tabLabel: an AniHub Title is «<Тип> · <рік>» for every type', function () {
  function label(type, year) {
    return core.tabLabel({ source: 'anihub', type: type, year: year, title: 'Атака титанів', season: null });
  }
  assert.equal(label('tv', 2013), 'TV · 2013');
  assert.equal(label('ona', 2021), 'ONA · 2021');
  assert.equal(label('ova', 2024), 'OVA · 2024');
  assert.equal(label('special', 2018), 'Спешл · 2018');
  assert.equal(label('tv_special', 2023), 'TV-спешл · 2023');
  assert.equal(label('movie', 2025), 'Фільм · 2025');
});

test('tabLabel: an AniHub Title without a year is its type alone; an unknown type shows as is', function () {
  assert.equal(core.tabLabel({ source: 'anihub', type: 'ova', year: null }), 'OVA');
  assert.equal(core.tabLabel({ source: 'anihub', type: 'music', year: 2020 }), 'music · 2020');
});

test('voiceName (the «Озвучка: …» button): the uakino range dropped, AniHub names and a missing name kept as is', function () {
  assert.equal(core.voiceName({ name: 'Кіно (Сезон 12) (1-20)' }), 'Кіно (Сезон 12)');
  assert.equal(core.voiceName({ name: 'Inari · ashdi' }), 'Inari · ashdi');
  assert.equal(core.voiceName({}), '');
});

var SEASONS = [{ source: 'uakino', id: 5600, season: 1 }, { source: 'uakino', id: 5634, season: 3 }, { source: 'uakino', id: 5700, season: 5 }];

test('resumeTab: the tab of the saved Title', function () {
  assert.equal(core.resumeTab(SEASONS, { source: 'uakino', studio: 'kino', title: 5634, t: 1 }), 1);
  assert.equal(core.resumeTab(SEASONS, { source: 'uakino', studio: 'kino', title: 5700, t: 1 }), 2);
});

test('resumeTab: no choice, an old choice without title, or a Title no longer among the tabs → the first tab', function () {
  assert.equal(core.resumeTab(SEASONS, undefined), 0);
  assert.equal(core.resumeTab(SEASONS, { source: 'uakino', studio: 'kino', player: 'ashdi', t: 1 }), 0);
  assert.equal(core.resumeTab(SEASONS, { source: 'uakino', studio: 'kino', title: 9999, t: 1 }), 0);
});

test('resumeTab: a Title id saved from the other Source does not pick a tab', function () {
  assert.equal(core.resumeTab(SEASONS, { source: 'anihub', studio: 'inari', title: 5634, t: 1 }), 0);
});

var E1 = { n: 1, title: 'Серія 1' };
var E2 = { n: 2, title: 'Серія 2' };
var E3 = { n: 3, title: 'Серія 3' };
var VOICE = { name: 'Кіно (1-3)', episodes: [E1, E2, E3] };

test('nextEpisode: the Episode after it in the same Voice; after the last, or one not in the Voice → null', function () {
  assert.equal(core.nextEpisode(VOICE, E1), E2);
  assert.equal(core.nextEpisode(VOICE, E2), E3);
  assert.equal(core.nextEpisode(VOICE, E3), null);
  assert.equal(core.nextEpisode(VOICE, { n: 1, title: 'Серія 1' }), null);
});

test('resumeEpisode: no progress → the first Episode', function () {
  assert.equal(core.resumeEpisode(VOICE, [0, 0, 0]), E1);
  assert.equal(core.resumeEpisode(VOICE, []), E1);
});

test('resumeEpisode: the last Episode with progress under 90 % → that Episode', function () {
  assert.equal(core.resumeEpisode(VOICE, [100, 40, 0]), E2);
  assert.equal(core.resumeEpisode(VOICE, [12, 0, 0]), E1);
});

test('resumeEpisode: the last Episode with progress watched (≥ 90 %) → the next one; the last of the tab → stays on it', function () {
  assert.equal(core.resumeEpisode(VOICE, [100, 90, 0]), E3);
  assert.equal(core.resumeEpisode(VOICE, [0, 0, 95]), E3);
});

test('resumeEpisode: the last Episode by order wins, not the most watched one', function () {
  assert.equal(core.resumeEpisode(VOICE, [30, 100, 5]), E3);
});

test('episodeMeta: an AniHub Voice keeps «Студія · Плеєр»; a Title without a number is Season 1', function () {
  assert.equal(core.episodeMeta({ season: 2 }, { name: 'Inari · ashdi' }), 'Сезон 2 • Inari · ashdi');
  assert.equal(core.episodeMeta({ season: null }, { name: 'ashdi' }), 'Сезон 1 • ashdi');
});
