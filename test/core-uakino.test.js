'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var core = require('../src/core.js');

function brief(items) {
  return items.map(function (t) { return [t.id, t.title, t.year]; });
}

test('parseSearch: Дюна page 1 gives Titles in page order, news and franchise dropped', function () {
  var r = core.parseSearch(fixture('search-dune-uk.html'), 'movie');
  assert.equal(r.count, 10);
  assert.deepEqual(brief(r.items), [
    [33759, 'Дюна: Частина третя', 2026],
    [24872, 'Дюна: Пророцтво 1 сезон', 2024],
    [10458, 'Дюна 1 сезон', 2000],
    [12567, 'Дюна', 2021],
    [1445, 'Дюна', 1984],
    [20673, 'Дюна: Частина друга', 2024]
  ]);
});

test('parseSearch: Title carries source, kind, season from the deck title and the absolute URL', function () {
  var items = core.parseSearch(fixture('search-dune-uk.html'), 'movie').items;
  assert.deepEqual(items[5], {
    source: 'uakino', id: 20673, title: 'Дюна: Частина друга', year: 2024, season: null, kind: 'movie',
    url: 'https://uakino.best/filmy/genre-action/20673-dyuna-chastina-druga.html'
  });
  assert.equal(items[1].season, 1);
});

test('parseSearch: page 2 decodes HTML entities in the title', function () {
  var r = core.parseSearch(fixture('search-dune-uk-p2.html'), 'movie');
  assert.equal(r.count, 4);
  assert.deepEqual(brief(r.items), [[11009, '"Дюна" Ходоровського', 2013]]);
});

test('parseSearch: "Dune" in English finds the film (and the rest of the 9 results)', function () {
  var r = core.parseSearch(fixture('search-dune-en.html'), 'movie');
  assert.deepEqual(r.items.map(function (t) { return t.id; }),
    [33759, 24872, 10459, 10458, 12567, 1445, 20673, 21038, 11009]);
  assert.equal(r.items[2].season, 1, 'season comes from the title, not the slug');
});

test('norm: lower case, letters and digits only, ё → е, "N сезон" removed', function () {
  assert.equal(core.norm('Дюна: Частина друга'), 'дюначастинадруга');
  assert.equal(core.norm('Дюна: Пророцтво 1 сезон'), 'дюнапророцтво');
  assert.equal(core.norm('Шоу (2 сезон)'), 'шоу');
  assert.equal(core.norm('Ёлки'), 'елки');
  assert.equal(core.norm('Dune: Part Two'), 'duneparttwo');
});

test('norm: Latin look-alikes inside Cyrillic words become Cyrillic, Latin words stay', function () {
  assert.equal(core.norm('Ходячi мерцi 11 сезон'), core.norm('Ходячі мерці'));
  assert.equal(core.norm('Coco'), 'coco');
});

var DUNE2 = { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27' };

function t(title, year) { return { title: title, year: year }; }

test('score: equal name +3 and same year +2', function () {
  assert.equal(core.scoreTitle(t('Дюна: Частина друга', 2024), DUNE2), 5);
});

test('score: original title counts as a Card name too', function () {
  assert.equal(core.scoreTitle(t('Dune: Part Two', 2024), DUNE2), 5);
});

test('score: containment +1, year ±1 +1, further off −1', function () {
  var card = { title: 'Дюна', original_title: 'Dune', release_date: '2021-09-15' };
  assert.equal(core.scoreTitle(t('Дюна: Частина друга', 2022), card), 2);
  assert.equal(core.scoreTitle(t('Дюна: Частина друга', 2024), card), 0);
  assert.equal(core.scoreTitle(t('Аватар', 2021), card), 2);
});

test('score: +3 for equality and +1 for containment do not add up', function () {
  var card = { title: 'Дюна', original_title: 'Дюна: Частина друга', release_date: '2024-01-01' };
  assert.equal(core.scoreTitle(t('Дюна', 2024), card), 5);
});

test('score: each " / " variant is compared, the best one wins', function () {
  var card = { name: 'Ходячі мерці', original_name: 'The Walking Dead', first_air_date: '2010-10-31' };
  assert.equal(core.scoreTitle(t('І мертві підуть / Ходячі мерці 6 сезон', 2010), card), 5);
});

test('score: a missing year adds nothing', function () {
  assert.equal(core.scoreTitle(t('Дюна: Частина друга', null), DUNE2), 3);
});

test('matchFilms: «Дюна: Частина друга» 2024 is auto-selected from the Дюна search', function () {
  var items = core.parseSearch(fixture('search-dune-uk.html'), 'movie').items;
  var m = core.matchFilms(items, DUNE2);
  assert.equal(m.auto.id, 20673);
  assert.equal(m.titles[0].id, 20673);
});

test('matchFilms: same name, different years picks the Card year (T3)', function () {
  var items = core.parseSearch(fixture('search-dune-uk.html'), 'movie').items;
  assert.equal(core.matchFilms(items, { title: 'Дюна', original_title: 'Dune', release_date: '1984-12-14' }).auto.id, 1445);
  assert.equal(core.matchFilms(items, { title: 'Дюна', original_title: 'Dune', release_date: '2021-09-15' }).auto.id, 12567);
});

test('matchFilms: a tie at the top is not auto-selected', function () {
  var m = core.matchFilms([
    { id: 1, title: 'Дюна', year: 2021 }, { id: 2, title: 'Дюна', year: 2021 }
  ], { title: 'Дюна', release_date: '2021-01-01' });
  assert.equal(m.auto, null);
  assert.deepEqual(m.titles.map(function (x) { return x.id; }), [1, 2]);
});

test('matchFilms: under 5 points is not auto-selected, the menu is ordered by score', function () {
  var items = core.parseSearch(fixture('search-dune-en.html'), 'movie').items;
  var m = core.matchFilms(items, { title: 'Дюна 2', original_title: 'Dune: Part Two', release_date: '2024-02-27' });
  assert.equal(m.auto, null);
  assert.deepEqual(m.titles.slice(0, 2).map(function (x) { return x.id; }), [24872, 20673]);
  assert.equal(m.titles.length, 9);
});

test('matchFilms: the menu holds at most 20 Titles', function () {
  var many = [];
  for (var i = 0; i < 25; i++) many.push({ id: i, title: 'X' + i, year: 2000 });
  assert.equal(core.matchFilms(many, { title: 'Y' }).titles.length, 20);
});

test('titleLabel: "Назва (рік)", without year just the name', function () {
  assert.equal(core.titleLabel({ title: 'Дюна', year: 1984 }), 'Дюна (1984)');
  assert.equal(core.titleLabel({ title: 'Дюна', year: null }), 'Дюна');
});

test('mergeTitles: dedupes by URL, keeps first-seen order', function () {
  var a = [{ url: 'u1', id: 1 }, { url: 'u2', id: 2 }];
  var b = [{ url: 'u2', id: 2 }, { url: 'u3', id: 3 }];
  assert.deepEqual(core.mergeTitles(a, b).map(function (x) { return x.id; }), [1, 2, 3]);
});

test('parsePlaylist: film — each li[data-file] is a Voice with one Episode, voice_crating skipped', function () {
  assert.deepEqual(core.parsePlaylist(fixture('playlists-film.json')), [
    { name: 'багатоголосий закадровий', studio: 'багатоголосийзакадровий', player: 'ashdi', original: false,
      episodes: [{ n: 1, title: 'багатоголосий закадровий', file: 'https://ashdi.vip/vod/124579' }] },
    { name: 'Дубляж Postmodern', studio: 'дубляжpostmodern', player: 'ashdi', original: false,
      episodes: [{ n: 1, title: 'Дубляж Postmodern', file: 'https://ashdi.vip/vod/125331' }] }
  ]);
});

function filmPlaylist(lis) {
  return JSON.stringify({ success: true, response: '<div class="playlists-player"><div class="playlists-lists"></div>' +
    '<div class="playlists-videos"><div class="playlists-items"><ul>' + lis + '</ul></div></div></div>' });
}

test('parsePlaylist: "субтитри" / "оригінал" in any case marks the Voice original', function () {
  var v = core.parsePlaylist(filmPlaylist(
    '<li data-file="https://ashdi.vip/vod/1" data-id="0">Субтитри</li>' +
    '<li data-file="https://ashdi.vip/vod/2" data-id="0">ОРИГІНАЛ</li>' +
    '<li data-file="https://ashdi.vip/vod/3" data-id="0">Дубляж</li>'));
  assert.deepEqual(v.map(function (x) { return x.original; }), [true, true, false]);
});

test('parsePlaylist: protocol-relative data-file gets https:', function () {
  var v = core.parsePlaylist(filmPlaylist('<li data-file="//ashdi.vip/vod/7" data-id="0">A</li>'));
  assert.equal(v[0].episodes[0].file, 'https://ashdi.vip/vod/7');
});

test('parsePlaylist: hosts other than ashdi are skipped', function () {
  var v = core.parsePlaylist(filmPlaylist(
    '<li data-file="https://other.tv/vod/1" data-id="0">A</li><li data-file="https://ashdi.vip/vod/2" data-id="0">B</li>'));
  assert.deepEqual(v.map(function (x) { return x.name; }), ['B']);
});

test('parsePlaylist: "Error" body, success false or no videos give null (no playlist)', function () {
  assert.equal(core.parsePlaylist('Error'), null);
  assert.equal(core.parsePlaylist('{"success":false,"response":""}'), null);
  assert.equal(core.parsePlaylist(filmPlaylist('')), null);
});

test('studioKey: trailing brackets dropped, lower case, letters and digits', function () {
  assert.equal(core.studioKey('DniproFilm (1-20)'), core.studioKey('DniproFilm (1-8)'));
  assert.equal(core.studioKey('DniproFilm (1-20)'), 'dniprofilm');
});

test('parseSearch: a page with no results is empty', function () {
  assert.deepEqual(core.parseSearch('<html><body><div class="berrors">нічого</div></body></html>', 'movie'),
    { items: [], count: 0 });
});
