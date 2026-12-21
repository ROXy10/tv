'use strict';
// uakino serials: Season grouping, serial playlists, Voice order (SPEC §4.3, §4.4, §4.7).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var core = require('../src/core.js');

function brief(voices) {
  return voices.map(function (v) { return [v.name, v.original, v.episodes.length]; });
}

test('parsePlaylist: serial with 4 Voices × 6 Episodes, "Рейтинг озвучень" skipped', function () {
  var v = core.parsePlaylist(fixture('playlists-serial.json'));
  assert.deepEqual(brief(v), [
    ['DniproFilm (1-6)', false, 6],
    ['Sunnysiders (1-6)', false, 6],
    ['BaibaKoTV (1-6)', false, 6],
    ['Мова жестів (1-6)', false, 6]
  ]);
  assert.equal(v[0].studio, 'dniprofilm');
  assert.equal(v[0].player, 'ashdi');
  assert.deepEqual(v[0].episodes[0], { n: 1, title: 'Серія 1', file: 'https://ashdi.vip/vod/151834' });
  assert.deepEqual(v[1].episodes[5], { n: 6, title: 'Серія 6', file: 'https://ashdi.vip/vod/157578' });
});

test('parsePlaylist: serial with one Voice (no "Рейтинг озвучень"), // becomes https:', function () {
  var v = core.parsePlaylist(fixture('playlists-serial-single-voice.json'));
  assert.deepEqual(brief(v), [['Кіно (1-3)', false, 3]]);
  assert.deepEqual(v[0].episodes.map(function (e) { return e.file; }),
    ['https://ashdi.vip/vod/231869', 'https://ashdi.vip/vod/231870', 'https://ashdi.vip/vod/231871']);
});

test('parsePlaylist: anime with 7 Voices, lower-case "субтитри | …" is original', function () {
  var v = core.parsePlaylist(fixture('playlists-anime.json'));
  assert.deepEqual(brief(v), [
    ['Amanogawa (1-28)', false, 28],
    ['FanVoxUA (1-28)', false, 28],
    ['Glass Moon (1-28)', false, 28],
    ['InariDuB (1-28)', false, 28],
    ['FutaShine (1-28)', false, 28],
    ['Робота Голосом (1-5)', false, 5],
    ['субтитри | Робота Голосом (1-5)', true, 5]
  ]);
  var total = v.reduce(function (s, x) { return s + x.episodes.length; }, 0);
  assert.equal(total, 150);
});

var TWD = { id: 1402, name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };

function walkingDead() {
  return core.parseSearch(fixture('search-walking-dead.html'), 'serial').items
    .concat(core.parseSearch(fixture('search-walking-dead-p2.html'), 'serial').items);
}

test('groupSeasons: Ходячі мерці — only the main series, by Season number, spin-offs dropped', function () {
  var r = core.groupSeasons(walkingDead(), TWD);
  assert.deepEqual(r.titles.map(function (t) { return [t.id, t.season, t.label]; }), [
    [5632, 1, 'Сезон 1 (2010)'],
    [5634, 3, 'Сезон 3 (2012)'],
    [5636, 5, 'Сезон 5 (2014)'],
    [5637, 6, 'Сезон 6 (2015)']
  ]);
  assert.equal(r.auto, null);
  assert.equal(r.level, 'Сезон');
});

test('groupSeasons: a Card in Russian groups its Seasons by the uak_alt names another Source gave', function () {
  var ru = { id: 1402, name: 'Ходячие мертвецы', original_name: 'ウォーキング・デッド', first_air_date: '2010-10-31' };
  assert.equal(core.groupSeasons(walkingDead(), ru).level, 'Тайтл');
  var card = core.withAltNames(ru, { names: ['Ходячі мерці', 'The Walking Dead', 'ходячие мертвецы'] });
  assert.equal(ru.uak_alt, undefined, 'the Card itself stays as Lampa gave it');
  assert.deepEqual(core.altNames(card), ['Ходячі мерці', 'The Walking Dead'], 'the Card own names are not repeated');
  assert.deepEqual(core.groupSeasons(walkingDead(), card).titles.map(function (t) { return t.season; }), [1, 3, 5, 6]);
});

// The live uakino answers for «Річер» / «Reacher» (21.12.2026): the site names the serial «Джек Річер».
var REACHER = [
  { id: 35617, title: 'Джек Річер 4 сезон', year: 2026, season: 4 },
  { id: 26631, title: 'Джек Річер 3 сезон', year: 2025, season: 3 },
  { id: 1841, title: 'Джек Річер: Не відступай', year: 2016, season: null },
  { id: 447, title: 'Джек Річер', year: 2012, season: null },
  { id: 26192, title: 'Дикі Скрічери 4 сезон', year: 2022, season: 4 },
  { id: 19228, title: 'Джек Річер 2 сезон', year: 2023, season: 2 },
  { id: 13929, title: 'Дикі Скрічери 3 сезон', year: 2021, season: 3 },
  { id: 15000, title: 'Джек Річер 1 сезон', year: 2022, season: 1 }
];

test('groupSeasons: no exact name → the one fuller name holding the Card name as words («Джек Річер» for «Річер»)', function () {
  var r = core.groupSeasons(REACHER, { name: 'Річер', original_name: 'Reacher', first_air_date: '2022-02-03' });
  assert.equal(r.level, 'Сезон');
  assert.deepEqual(r.titles.map(function (t) { return t.label; }),
    ['Сезон 1 (2022)', 'Сезон 2 (2023)', 'Сезон 3 (2025)', 'Сезон 4 (2026)'], '«Дикі Скрічери» only contain the letters');
});

test('groupSeasons: a Card named in Latin (no uk TMDB name) matches the Cyrillic spelling: «Loki» → «Локі»', function () {
  var items = [
    { id: 18317, title: 'Локі 2 сезон', year: 2023, season: 2 },
    { id: 12461, title: 'Сімпсони: Добрий, Бартистий і Локістий', year: 2021, season: null },
    { id: 12190, title: 'Локі 1 сезон', year: 2021, season: 1 }
  ];
  var r = core.groupSeasons(items, { name: 'Loki', original_name: 'Loki', first_air_date: '2021-06-09' });
  assert.equal(r.level, 'Сезон');
  assert.deepEqual(r.titles.map(function (t) { return t.label; }), ['Сезон 1 (2021)', 'Сезон 2 (2023)']);
});

test('the Latin spelling match is whole-name only: «Loki» is not «Лука», «Sherlock» is «Шерлок»', function () {
  var card = { name: 'Loki' };
  assert.equal(core.scoreTitle({ title: 'Лука' }, card), 0);
  assert.equal(core.scoreTitle({ title: 'Шерлок' }, { name: 'Sherlock' }), 3);
  assert.equal(core.scoreTitle({ title: 'Гаррі Поттер' }, { name: 'Harry Potter' }), 3);
});

test('groupSeasons: several fuller names holding the Card name stay a «Тайтл» menu (spin-offs)', function () {
  var r = core.groupSeasons(walkingDead(), { name: 'Мерці', first_air_date: '2010-10-31' });
  assert.equal(r.level, 'Тайтл');
});

test('groupSeasons: Titles older than first_air_date − 1 are dropped (Дюна 2000 keeps 2021, not 1984)', function () {
  var items = core.parseSearch(fixture('search-dune-uk.html'), 'serial').items;
  var r = core.groupSeasons(items, { name: 'Дюна', original_name: 'Dune', first_air_date: '2000-12-03' });
  assert.deepEqual(r.titles.map(function (t) { return t.id; }), [10458, 12567]);
  var edge = core.groupSeasons([{ title: 'X 2 сезон', year: 2009, season: 2 }, { title: 'X 1 сезон', year: 2008, season: 1 }],
    { name: 'X', first_air_date: '2010-01-01' });
  assert.deepEqual(edge.titles.map(function (t) { return t.season; }), [2], 'one year early is tolerated');
});

test('groupSeasons: a Title without a number is Season 1 and sorts first', function () {
  var r = core.groupSeasons([
    { id: 2, title: 'Шоу 2 сезон', year: 2021, season: 2 },
    { id: 1, title: 'Шоу', year: 2020, season: null }
  ], { name: 'Шоу', first_air_date: '2020-05-01' });
  assert.deepEqual(r.titles.map(function (t) { return [t.id, t.label]; }), [[1, 'Сезон 1 (2020)'], [2, 'Сезон 2 (2021)']]);
});

test('groupSeasons: a single Season is auto-selected (no Season menu)', function () {
  var items = core.parseSearch(fixture('search-dune-uk.html'), 'serial').items;
  var r = core.groupSeasons(items, { name: 'Дюна: Пророцтво', original_name: 'Dune: Prophecy', first_air_date: '2024-11-17' });
  assert.equal(r.auto.id, 24872);
  assert.equal(r.titles.length, 1);
});

test('groupSeasons: no Title with the Card name → all results ranked as for a film', function () {
  var items = core.parseSearch(fixture('search-dune-en.html'), 'serial').items;
  var r = core.groupSeasons(items, { name: 'Діти Дюни: Пролог', first_air_date: '2003-03-16' });
  assert.equal(r.titles.length, 9);
  assert.equal(r.titles[0].id, 10459, 'containment ranks first');
  assert.equal(r.auto, null);
  assert.equal(r.level, 'Тайтл');
});

test('orderVoices: Ukrainian Voices first in site order, originals / subtitles after them', function () {
  var v = [
    { name: 'Субтитри', original: true }, { name: 'A', original: false },
    { name: 'Оригінал', original: true }, { name: 'B', original: false }
  ];
  assert.deepEqual(core.orderVoices(v).map(function (x) { return x.name; }), ['A', 'B', 'Субтитри', 'Оригінал']);
  assert.equal(v[0].name, 'Субтитри', 'input not mutated');
});

test('voiceLabel: original Voices are marked "· оригінал / субтитри"', function () {
  assert.equal(core.voiceLabel({ name: 'субтитри | Робота Голосом (1-5)', original: true }),
    'субтитри | Робота Голосом (1-5) · оригінал / субтитри');
  assert.equal(core.voiceLabel({ name: 'DniproFilm (1-6)', original: false }), 'DniproFilm (1-6)');
});

function serialPlaylist(lists, videos) {
  return JSON.stringify({ success: true, response: '<div class="playlists-player"><div class="playlists-lists">' + lists +
    '</div><div class="playlists-videos"><div class="playlists-items"><ul>' + videos + '</ul></div></div></div>' });
}

test('parsePlaylist: nested levels — Episodes go to the leaf with the same data-id, names joined with " · "', function () {
  var v = core.parsePlaylist(serialPlaylist(
    '<div class="playlists-items"><ul><li data-id="0_0">Сезон 1</li><li data-id="0_1">Сезон 2</li></ul></div>' +
    '<div class="playlists-items"><ul><li data-id="0_0_0">A (1-2)</li><li data-id="0_1_0">A (1)</li><li data-id="0_1_1">B (1)</li></ul></div>',
    '<li data-file="//ashdi.vip/vod/1" data-id="0_0_0" data-voice="A">Серія 1</li>' +
    '<li data-file="//ashdi.vip/vod/2" data-id="0_0_0" data-voice="A">Серія 2</li>' +
    '<li data-file="//ashdi.vip/vod/3" data-id="0_1_0" data-voice="A">Серія 1</li>' +
    '<li data-file="//ashdi.vip/vod/4" data-id="0_1_1" data-voice="B">Серія 1</li>'));
  assert.deepEqual(brief(v), [['Сезон 1 · A (1-2)', false, 2], ['Сезон 2 · A (1)', false, 1], ['Сезон 2 · B (1)', false, 1]]);
  assert.equal(v[2].episodes[0].file, 'https://ashdi.vip/vod/4');
});

test('parsePlaylist: serial Episodes on other hosts are skipped, a Voice left empty is dropped', function () {
  var v = core.parsePlaylist(serialPlaylist(
    '<div class="playlists-items"><ul><li data-id="0_0">A</li><li data-id="0_1">B</li></ul></div>',
    '<li data-file="https://other.tv/1" data-id="0_0">Серія 1</li><li data-file="//ashdi.vip/vod/2" data-id="0_1">Серія 1</li>'));
  assert.deepEqual(brief(v), [['B', false, 1]]);
});
