'use strict';
// AniHub in core.js: key (sha256), isAnime, search → Titles, episode-sources → Voices (SPEC §4.5, §4.6).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var core = require('../src/core.js');

test('sha256hex: NIST vectors', function () {
  assert.equal(core.sha256hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(core.sha256hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(core.sha256hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
});

var ANIMATION = { id: 16, name: 'Мультфільм' };
var AOT = { id: 1429, name: 'Атака титанів', original_name: '進撃の巨人', first_air_date: '2013-04-07',
  genres: [ANIMATION, { id: 10759, name: 'Бойовик і Пригоди' }], original_language: 'ja', origin_country: ['JP'],
  external_ids: { imdb_id: 'tt2560140' } };
var ARCANE = { id: 94605, name: 'Аркейн', original_name: 'Arcane', first_air_date: '2021-11-06',
  genres: [ANIMATION, { id: 18 }], original_language: 'en', origin_country: ['US'] };
var SHREK = { id: 808, title: 'Шрек', original_title: 'Shrek', release_date: '2001-05-18', genres: [ANIMATION],
  original_language: 'en', production_countries: [{ iso_3166_1: 'US', name: 'United States of America' }] };

test('isAnime: animation from JP / CN / KR by language or country; western animation is not', function () {
  assert.equal(core.isAnime(AOT), true);
  assert.equal(core.isAnime(ARCANE), false);
  assert.equal(core.isAnime(SHREK), false);
  assert.equal(core.isAnime({ genres: [ANIMATION], original_language: 'en', production_countries: [{ iso_3166_1: 'KR' }] }), true);
  assert.equal(core.isAnime({ genres: [ANIMATION], original_language: 'zh' }), true);
  assert.equal(core.isAnime({ genres: [{ id: 18 }], original_language: 'ja', origin_country: ['JP'] }), false, 'live action');
  assert.equal(core.isAnime({}), false);
});

var YOUR_NAME = { id: 372058, title: 'Твоє ім\'я', original_title: '君の名は。', release_date: '2016-08-26',
  genres: [ANIMATION], original_language: 'ja', imdb_id: 'tt5311514' };
var FRIEREN = { id: 209867, name: 'Фрірен, що проводжає в останню путь', original_name: '葬送のフリーレン',
  first_air_date: '2023-09-29', genres: [ANIMATION], original_language: 'ja' };

function labels(r) {
  return r.titles.map(function (t) { return t.label; });
}

test('anihubImdb: card.imdb_id, else external_ids.imdb_id', function () {
  assert.equal(core.anihubImdb(YOUR_NAME), 'tt5311514');
  assert.equal(core.anihubImdb(AOT), 'tt2560140');
  assert.equal(core.anihubImdb(FRIEREN), '');
});

test('A3: the IMDb Franchise → every entry by year and id, with its type', function () {
  var r = core.anihubTitles(fixture('anihub-search-imdb-aot.json'), AOT, false);
  assert.equal(r.level, 'Франшиза', 'a Franchise is tabs of the Series screen, not an ambiguous Тайтл menu');
  assert.equal(r.auto, null);
  assert.deepEqual(labels(r), [
    'Атака титанів · TV · 2013',
    'Атака титанів: Від того дня — Переказ · TV-спешл · 2013',
    'Атака титанів: Сезон 2 · TV · 2017',
    'Атака титанів: Сезон 3 · TV · 2018',
    'Атака титанів: Сезон 3 — Мінітеатр: Розвідкорпус, загін Леві! · Спешл · 2018',
    'Атака титанів: Сезон 3, Частина 2 · TV · 2019',
    'Атака титанів: Фінальний сезон · TV · 2020',
    'Атака титанів: Фінальний сезон — Мінітеатр: Розвідкорпус, фінал! · Спешл · 2021',
    'Атака титанів: Фінальний сезон, Частина 2 · TV · 2022',
    'Атака титанів: Фінальний сезон — Завершальні розділи · TV-спешл · 2023'
  ]);
  var first = r.titles[0];
  assert.equal(first.source, 'anihub');
  assert.equal(first.id, 4915);
  assert.equal(first.title, 'Атака титанів');
  assert.equal(first.year, 2013);
});

test('A2: a film Card auto-selects the only movie entry of the Franchise', function () {
  var r = core.anihubTitles(fixture('anihub-search-imdb-your-name.json'), YOUR_NAME, false);
  assert.equal(r.auto.id, 4829);
  assert.deepEqual(labels(r), ['Твоє ім\'я · Фільм · 2016']);
});

test('a film Card with several movie entries gets a menu of the movies', function () {
  var body = JSON.stringify({ items: [
    { id: 2, type: 'movie', year: 2015, title_ukrainian: 'Б' },
    { id: 3, type: 'tv', year: 2010, title_ukrainian: 'В' },
    { id: 1, type: 'movie', year: 2014, title_ukrainian: 'А' }
  ] });
  var r = core.anihubTitles(body, YOUR_NAME, false);
  assert.equal(r.auto, null);
  assert.equal(r.level, 'Тайтл');
  assert.deepEqual(labels(r), ['А · Фільм · 2014', 'Б · Фільм · 2015']);
});

test('a serial Card with one entry skips the Title menu', function () {
  var body = JSON.stringify({ items: [{ id: 7, type: 'ona', year: 2020, title_ukrainian: 'Одне' }] });
  assert.equal(core.anihubTitles(body, FRIEREN, false).auto.id, 7);
});

test('name search keeps entries matching the Card names and drops fuzzy junk', function () {
  var r = core.anihubTitles(fixture('anihub-search-name-frieren.json'), FRIEREN, true);
  assert.deepEqual(r.titles.map(function (t) { return t.id; }), [4802, 28222, 24288, 28221, 27025]);
});

test('name search for a film Card ranks the movies: «Твоє ім\'я» 2016, not Bleach', function () {
  var r = core.anihubTitles(fixture('anihub-search-name-your-name.json'), YOUR_NAME, true);
  assert.equal(r.auto.id, 4829);
});

test('name search with no match → no Titles', function () {
  var r = core.anihubTitles(fixture('anihub-search-name-frieren.json'), SHREK, true);
  assert.deepEqual(r.titles, []);
  assert.equal(r.auto, null);
});

test('progress data: tv / ona wait for season_number, other types are season 1 of their own original name', function () {
  var r = core.anihubTitles(fixture('anihub-search-name-aot.json'), AOT, true);
  var byId = {};
  r.titles.forEach(function (t) { byId[t.id] = t; });
  assert.equal(byId[4928].season, null);
  assert.equal(byId[4997].season, 1);
  assert.equal(byId[4997].progressName, 'Shingeki no Kyojin: Kuinaki Sentaku');
  assert.equal(byId[5819].progressName, 'Shingeki no Kyojin Movie 1: Guren no Yumiya');
});

test('progress: an OVA of the Franchise ≠ season 1 of the Card', function () {
  var r = core.anihubTitles(fixture('anihub-search-name-aot.json'), AOT, true);
  var byId = {};
  r.titles.forEach(function (t) { byId[t.id] = t; });
  var season1 = byId[4915];
  season1.season = 1; // open fills it from season_number
  var ep = { n: 1 };
  var seasonHash = core.progressHash(core.progressOf(AOT, season1, ep));
  var ovaHash = core.progressHash(core.progressOf(AOT, byId[4997], ep));
  assert.equal(seasonHash, core.progressHash({ season: 1, episode: 1, name: '進撃の巨人' }));
  assert.equal(ovaHash, core.progressHash({ season: 1, episode: 1, name: 'Shingeki no Kyojin: Kuinaki Sentaku' }));
  assert.notEqual(ovaHash, seasonHash);
});

test('parseAnihubSources: one Voice per ashdi group, «Студія · ashdi», moonanime ignored', function () {
  var r = core.parseAnihubSources(fixture('anihub-episode-sources.json'));
  assert.equal(r.season, 1);
  r.voices = r.voices.filter(function (v) { return v.player === 'ashdi'; });
  assert.deepEqual(r.voices.map(function (v) { return v.name; }), [
    'FanVoxUA · ashdi', 'Субтитри · Рідний голос · ashdi', 'Inari · ashdi', 'Amanogawa · ashdi',
    'FutaShine · ashdi', 'Glass Moon · ashdi', 'Рідний голос · ashdi'
  ]);
  var inari = r.voices[2];
  assert.equal(inari.player, 'ashdi');
  assert.equal(inari.studio, 'inari');
  assert.equal(inari.original, false);
  assert.equal(inari.episodes.length, 28);
  assert.deepEqual(inari.episodes[0], { n: 1, title: 'Серія 1', file: 'https://ashdi.vip/vod/104218' });
  var subs = r.voices[1];
  assert.equal(subs.original, true, 'voice_type subtitles');
  assert.equal(subs.studio, 'robota-holosom:sub', 'subtitles and dub of one Studio share the slug');
  assert.equal(r.voices[6].studio, 'robota-holosom');
});

test('parseAnihubSources: fenix groups become «Студія · fenix» Voices; non-dub or non-uk tracks are original', function () {
  var r = core.parseAnihubSources(fixture('anihub-episode-sources.json'));
  var fenix = r.voices.filter(function (v) { return v.player === 'fenix'; });
  assert.equal(r.voices.length, 14, '7 ashdi + 7 fenix, no moonanime');
  assert.deepEqual(fenix.map(function (v) { return [v.name, v.studio, v.original]; }), [
    ['Amanogawa · fenix', 'amanogawa', false],
    ['FanVoxUa · fenix', 'fanwoxua', false],
    ['Glass Moon · fenix', 'glass-moon', false],
    ['Inari Dub · fenix', 'inari', false],
    ['Рідний голос · fenix', 'robota-holosom', false],
    ['English · fenix', 'english', true],
    ['Оригінал · fenix', 'оригінал', true]
  ]);
  assert.equal(fenix[0].episodes.length, 28);
  assert.deepEqual(fenix[0].episodes[0], { n: 1, title: 'Кінець пригоди',
    file: 'https://fenixplay.xyz/vod/eyJ0Ijoidm9kIiwicyI6ImZyaXJlbi1zaGNoby1wcm92b2R6aGF5ZS12LW9zdGFubnl1LXB1dCIsImUiOjEsInYiOiJ0diIsImwiOiJBbWFub2dhd2EifQ.NaobhCqqQQbBcLUxqfImAU61uqeQhNvSZiTouySZD44' });
});

test('parseAnihubSources: a Ukrainian fenix track that is not a dub is original too', function () {
  var body = JSON.stringify({ fenix: [{ studio_name: 'Субтитри', studio_slug: 'x', track_kind: 'original', language: 'uk',
    episodes: [{ episode_number: 1, vod_url: 'https://fenixplay.xyz/vod/a' }] }] });
  var v = core.parseAnihubSources(body).voices[0];
  assert.equal(v.original, true);
  assert.equal(v.studio, 'x:sub');
});

test('parseAnihubSources: Episode n is the season-wide episode_number, the title shows the display number', function () {
  var body = JSON.stringify({ statistics: { season_number: 3 }, ashdi: [{ studio_name: 'FanVoxUA', studio_slug: '',
    season_number: 3, episodes: [{ episode_number: 13, display_episode_number: 1, url: 'https://ashdi.vip/vod/9' }] }] });
  var r = core.parseAnihubSources(body);
  assert.equal(r.season, 3);
  assert.deepEqual(r.voices[0].episodes, [{ n: 13, title: 'Серія 1', file: 'https://ashdi.vip/vod/9' }]);
  assert.equal(r.voices[0].studio, 'fanvoxua', 'no slug → normalized studio_name');
});

test('parseAnihubSources: links off the Player host (§6) are skipped and listed for the debug log', function () {
  var body = JSON.stringify({
    ashdi: [{ studio_name: 'A', episodes: [{ episode_number: 1, url: 'https://ashdi.vip/vod/1' },
      { episode_number: 2, url: 'https://evil.example/vod/2' }, { episode_number: 3, url: 'https://ashdi.vip.evil.example/vod/3' }] }],
    fenix: [{ studio_name: 'F', track_kind: 'dub', language: 'uk', episodes: [{ episode_number: 1, vod_url: 'https://ashdi.vip/vod/4' }] }]
  });
  var r = core.parseAnihubSources(body);
  assert.deepEqual(r.voices.map(function (v) { return [v.name, v.episodes.length]; }), [['A · ashdi', 1]],
    'a fenix group with only foreign links is dropped');
  assert.deepEqual(r.skipped, ['https://evil.example/vod/2', 'https://ashdi.vip.evil.example/vod/3', 'https://ashdi.vip/vod/4']);
});

test('A9: a Title only in moonanime has no Voices', function () {
  var body = JSON.stringify({ moonanime: [{ studio_name: 'X', episodes: [{ episode_number: 1, iframe_url: 'https://moonanime.net/iframe/1' }] }],
    ashdi: [], fenix: [], statistics: { season_number: 1 } });
  assert.deepEqual(core.parseAnihubSources(body).voices, []);
});

test('errorText: AniHub rate limit and changed player access', function () {
  assert.equal(core.errorText({ status: 429, site: 'anihub' }), 'AniHub: забагато запитів, спробуйте за хвилину');
  assert.equal(core.errorText({ code: 'anihubkey' }), 'AniHub змінив доступ до плеєрів');
  assert.equal(core.errorText({ status: 429, site: 'ashdi' }), 'сторінка / плеєр не відкрився (HTTP 429)');
});

test('anihubKey: sha256 of salt + UTC date', function () {
  assert.equal(core.anihubKey(new Date('2026-12-21T12:00:00Z')),
    'cba0c072d0e2991c19877e0b2aeebd9df84604f8392b76cdfb03294530e77766');
  // 01:30 in Kyiv is still the 20th in UTC.
  assert.equal(core.anihubKey(new Date('2026-12-21T01:30:00+02:00')),
    'a2ff376c4a14cbe0598fc3b784e6a83d4cbe9e12a5d32b3f651633ca324f928a');
});
