'use strict';
// AniHub flow and Source switch through the fake Lampa (SPEC §3, §4.5–§4.7, §4.9, §7).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

var ANIMATION = { id: 16 };
var FRIEREN = { id: 209867, name: 'Фрірен, що проводжає в останню путь', original_name: '葬送のフリーレン',
  first_air_date: '2023-09-29', genres: [ANIMATION], original_language: 'ja', external_ids: { imdb_id: 'tt22248376' } };
var YOUR_NAME = { id: 372058, title: 'Твоє ім\'я', original_title: '君の名は。', release_date: '2016-08-26',
  genres: [ANIMATION], original_language: 'ja', imdb_id: 'tt5311514' };
// An anime Card whose uakino search hits the Дюна fixtures.
var DUNE_ANIME = { id: 693134, title: 'Дюна: Частина друга', original_title: 'Dune: Part Two', release_date: '2024-02-27',
  genres: [ANIMATION], origin_country: ['JP'] };
var ARCANE = { id: 94605, name: 'Аркейн', original_name: 'Arcane', first_air_date: '2021-11-06',
  genres: [ANIMATION], original_language: 'en', origin_country: ['US'] };
var EMPTY_ANIHUB = JSON.stringify({ total: 0, page: 1, page_size: 20, total_pages: 0, items: [] });
var EMPTY_SEARCH = '<html><body><div class="berrors">За Вашим запитом нічого не знайдено</div></body></html>';
var TO_UAKINO = '→ Шукати на UAKino';
var TO_ANIHUB = '→ Шукати на AniHub';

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

function anihubCalls(h) {
  return h.calls.net.filter(function (c) { return /anihub\.in\.ua/.test(c.url); });
}

function loaderBalanced(h) {
  var starts = h.calls.loading.filter(function (x) { return x === 'start'; }).length;
  var stops = h.calls.loading.filter(function (x) { return x === 'stop'; }).length;
  assert.equal(stops, starts, 'every Loading.start has its stop: ' + h.calls.loading);
}

function sources(groups) {
  return JSON.stringify({ ashdi: groups, fenix: [], moonanime: [], statistics: { season_number: 1 } });
}

var FILM_SOURCES = sources([{ studio_name: 'Amanogawa', display_name: 'Amanogawa', studio_slug: 'amanogawa', voice_type: null,
  season_number: 1, episodes: [{ episode_number: 1, display_episode_number: 1, title: 'Серія 1', url: 'https://ashdi.vip/vod/77' }] }]);

function cards(h) {
  return h.screen().find('.uak-ep');
}

function shownVoice(h) {
  return cards(h).first().find('.uak-ep__meta').text();
}

// Remote: from the first card right (n − 1) times, then OK.
function enter(h, n) {
  for (var i = 1; i < n; i++) h.key('right');
  h.key('enter');
}

function choice(studio, player) {
  return { store: { uak_choices: { tv_209867: { source: 'anihub', studio: studio, player: player, t: 1 } } } };
}

// Frieren by IMDb: the Franchise (S1 2023, S2 2026) → the Series screen on its first Title.
function openFrieren(h, sources) {
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ ok: sources || fixture('anihub-episode-sources.json') });
  press(h, FRIEREN);
}

test('A1: anime by IMDb → the Franchise opens the Series screen on its first Title → OK → ashdi → Player', function () {
  var h = boot(choice('inari', 'ashdi'));
  openFrieren(h);
  assert.equal(h.calls.net[0].url, 'https://api.anihub.in.ua/anime?imdb_id=tt22248376&page_size=20');
  var req = h.calls.net[1];
  assert.equal(req.url, 'https://anihub.in.ua/api/anime/4802/episode-sources');
  assert.match(req.params.headers['X-API-Key'], /^[0-9a-f]{64}$/);
  assert.deepEqual(h.calls.select, [], 'a Franchise is not an ambiguous Тайтл menu');
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(h.screen().find('.uak-series__meta').text(), '葬送のフリーレン · 2023 · AniHub');
  assert.equal(cards(h).length, 28);
  assert.equal(shownVoice(h), 'Сезон 1 • Inari · ashdi');

  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 1);
  assert.equal(h.calls.net[2].url, 'https://ashdi.vip/vod/104218');
  assert.equal(h.calls.net[2].params.headers.Referer, 'https://anihub.in.ua/');
  assert.equal(h.calls.play.length, 1);
  assert.equal(h.calls.play[0].playlist.length, 28);
  assert.deepEqual(h.calls.noty, []);
  loaderBalanced(h);
});

var FENIX_STREAM = 'https://media.fenixplay.xyz/anime/friren-shcho-provodzhaye-v-ostannyu-put/ep001/audio/' +
  '52cbdbc6e4284bc0b65a2c0bf64edbe5_stream_1/retimed/62bae0ba-0d96-4486-9ab2-6bba6b6e5fde/master.m3u8' +
  '?v=62bae0ba-0d96-4486-9ab2-6bba6b6e5fde&token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.';

// The screen of Frieren S1 with the saved Voice Amanogawa · fenix.
function toFenixEpisodes(h) {
  openFrieren(h);
  assert.equal(shownVoice(h), 'Сезон 1 • Amanogawa · fenix');
}

test('A1: without a saved choice the screen shows the first Voice in menu order, a Ukrainian ashdi one', function () {
  var h = boot();
  openFrieren(h);
  assert.equal(shownVoice(h), 'Сезон 1 • FanVoxUA · ashdi');
});

test('A1 fenix: the same Studio saved in another Player shows that Studio («Студія · fenix» → its ashdi Voice)', function () {
  var h = boot(choice('amanogawa', 'moonanime'));
  openFrieren(h);
  assert.equal(shownVoice(h), 'Сезон 1 • Amanogawa · ashdi');
});

test('A6: fenix plays via the vod page tokens and the episode API; neighbours resolve lazily', function () {
  var opts = choice('amanogawa', 'fenix');
  opts.store.uak_best_quality = true;
  var h = boot(opts);
  toFenixEpisodes(h);
  assert.equal(cards(h).first().find('.uak-ep__name').text(), 'Кінець пригоди');
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ ok: fixture('fenix-episode.json') });
  enter(h, 1);
  var page = h.calls.net[2];
  var api = h.calls.net[3];
  assert.match(page.url, /^https:\/\/fenixplay\.xyz\/vod\/eyJ0Ijoidm9kIiwicyI6ImZyaXJlbi1/);
  assert.equal(api.url, 'https://fenixplay.xyz/api/playback/friren-shcho-provodzhaye-v-ostannyu-put/episodes/tv/1');
  assert.match(api.params.headers['X-Fenix-Playback'], /\.wZWp64D83dBwKP0Ipoq-5yHRljfao-gHZ6HpTNaIfSg$/);
  // The playback token is bound to the User-Agent: both requests go out with the same one.
  assert.equal(page.params.headers['User-Agent'], api.params.headers['User-Agent']);
  assert.equal(h.calls.net.length, 4, 'no preloading of other Episodes');
  assert.deepEqual(h.calls.master, [], 'even under uak_best_quality: fenix audio is a separate rendition, its master plays whole');
  var play = h.calls.play[0];
  assert.equal(play.url.indexOf(FENIX_STREAM), 0);
  assert.match(play.url, /\.1jm4LI3o7ITEjMbxjxNh71l9tjBVjfCYM449fRkaAKc$/);
  assert.deepEqual(h.calls.noty, []);
  loaderBalanced(h);

  var next = h.calls.playlist[0][1];
  assert.equal(typeof next.url, 'function');
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ ok: fixture('fenix-episode.json') });
  var called = 0;
  next.url(function () { called++; });
  assert.equal(called, 1);
  assert.equal(h.calls.net.length, 6);
  assert.match(h.calls.net[4].url, /^https:\/\/fenixplay\.xyz\/vod\//);
  assert.equal(next.url.indexOf(FENIX_STREAM), 0);
});

test('429 from fenix → "ліміт серій" Noty, the screen stays with no Player', function () {
  var h = boot(choice('amanogawa', 'fenix'));
  toFenixEpisodes(h);
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ err: [{ status: 429, message: 'request error: 429' }] });
  enter(h, 1);
  assert.deepEqual(h.calls.noty, ['RKino: fenix: ліміт серій, спробуйте пізніше або інший плеєр']);
  assert.equal(h.activeComponent(), 'uak_series');
  assert.equal(h.calls.play.length, 0);
  loaderBalanced(h);
});

test('a fenix page without tokens → "посилання на відео не знайдено", no API call', function () {
  var h = boot(choice('amanogawa', 'fenix'));
  toFenixEpisodes(h);
  h.respond({ ok: '<html><body>Episode is unavailable</body></html>' });
  enter(h, 1);
  assert.deepEqual(h.calls.noty, ['RKino: посилання на відео не знайдено']);
  assert.equal(h.calls.net.length, 3);
  assert.equal(h.calls.play.length, 0);
});

test('an episode API answer without hls_master_url → "посилання на відео не знайдено"', function () {
  var h = boot(choice('amanogawa', 'fenix'));
  toFenixEpisodes(h);
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ ok: '{"episode":{}}' });
  enter(h, 1);
  assert.deepEqual(h.calls.noty, ['RKino: посилання на відео не знайдено']);
});

test('a non-JSON 200 from the episode API → "посилання на відео не знайдено", not the network text', function () {
  var h = boot(choice('amanogawa', 'fenix'));
  toFenixEpisodes(h);
  h.respond({ ok: fixture('fenix-player.html') });
  h.respond({ ok: '<html><body>Bad Gateway</body></html>' });
  enter(h, 1);
  assert.deepEqual(h.calls.noty, ['RKino: посилання на відео не знайдено']);
  loaderBalanced(h);
});

test('an AniHub Season hashes progress with its season_number from episode-sources', function () {
  var h = boot(choice('inari', 'ashdi'));
  var body = JSON.parse(fixture('anihub-episode-sources.json'));
  body.statistics.season_number = 2;
  openFrieren(h, JSON.stringify(body));
  assert.equal(shownVoice(h), 'Сезон 2 • Inari · ashdi');
  assert.equal(cards(h).eq(2).find('.time-line').attr('data-hash'), makeEnv.hash('23葬送のフリーレン'));
});

test('A2: an anime film auto-selects the movie entry and shows the one-item Voice menu with the switch', function () {
  var h = boot();
  h.respond({ ok: fixture('anihub-search-imdb-your-name.json') });
  h.respond({ ok: FILM_SOURCES });
  press(h, YOUR_NAME);
  assert.equal(h.calls.net[1].url, 'https://anihub.in.ua/api/anime/4829/episode-sources');
  assert.equal(h.lastSelect().title, 'AniHub — Озвучка');
  assert.deepEqual(titles(h.lastSelect()), [TO_UAKINO, 'Amanogawa · ashdi']);
  h.respond({ ok: fixture('ashdi-film.html') });
  pick(h, 'Amanogawa · ashdi');
  assert.equal(h.calls.play.length, 1);
});

test('§6: an AniHub link off the Player host is never requested and is logged under uak_debug', function () {
  var h = boot({ store: { uak_debug: true } });
  h.respond({ ok: fixture('anihub-search-imdb-your-name.json') });
  h.respond({ ok: sources([{ studio_name: 'Amanogawa', studio_slug: 'amanogawa', episodes: [
    { episode_number: 1, url: 'https://evil.example/vod/77' }] }]) });
  press(h, YOUR_NAME);
  assert.deepEqual(h.calls.noty.filter(function (t) { return /не знайдено/.test(t); }),
    ['RKino: посилання на відео не знайдено']);
  assert.equal(h.calls.net.length, 2);
  assert.ok(h.calls.log.some(function (args) {
    return args.join(' ') === 'UAK: skipped: player not supported https://evil.example/vod/77';
  }), JSON.stringify(h.calls.log));
});

test('A4 + A11: not on AniHub → switch to UAKino replaces the stack; Back → Card screen', function () {
  var h = boot();
  h.respond({ ok: EMPTY_ANIHUB });
  h.respond({ ok: EMPTY_ANIHUB });
  press(h, DUNE_ANIME);
  assert.equal(h.calls.net[0].url, 'https://api.anihub.in.ua/anime?search=Dune%3A%20Part%20Two&page_size=20');
  assert.equal(h.calls.net[1].url,
    'https://api.anihub.in.ua/anime?search=' + encodeURIComponent('Дюна: Частина друга') + '&page_size=20');
  assert.deepEqual(h.calls.noty, ['RKino: нічого не знайдено']);
  assert.equal(h.lastSelect().title, 'AniHub — Тайтл');
  assert.deepEqual(titles(h.lastSelect()), [TO_UAKINO]);

  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  pick(h, TO_UAKINO);
  assert.match(h.calls.net[2].url, /uakino\.best\/index\.php\?do=search/);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  assert.deepEqual(titles(h.lastSelect()), [TO_ANIHUB, 'багатоголосий закадровий', 'Дубляж Postmodern']);

  h.lastSelect().onBack();
  assert.deepEqual(h.calls.toggle, ['full_start'], 'not back to the AniHub menu');
  loaderBalanced(h);
});

test('the switch works both ways: UAKino → AniHub searches AniHub again', function () {
  var h = boot();
  h.respond({ ok: EMPTY_ANIHUB });
  h.respond({ ok: EMPTY_ANIHUB });
  press(h, DUNE_ANIME);
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  pick(h, TO_UAKINO);
  h.respond({ ok: EMPTY_ANIHUB });
  h.respond({ ok: EMPTY_ANIHUB });
  pick(h, TO_ANIHUB);
  assert.equal(anihubCalls(h).length, 4);
  assert.equal(h.lastSelect().title, 'AniHub — Тайтл');
  assert.deepEqual(titles(h.lastSelect()), [TO_UAKINO]);
});

test('A5: western animation goes straight to uakino, no AniHub item', function () {
  var h = boot();
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  press(h, ARCANE);
  assert.equal(anihubCalls(h).length, 0);
  assert.deepEqual(h.calls.select, []);
  assert.deepEqual(h.calls.toggle, ['full_start']);
});

test('A8: uak_anihub off → anime goes straight to uakino, no AniHub item', function () {
  var h = boot({ store: { uak_anihub: false } });
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE_ANIME);
  assert.equal(anihubCalls(h).length, 0);
  assert.deepEqual(titles(h.lastSelect()), ['багатоголосий закадровий', 'Дубляж Postmodern']);
});

function saved(source) {
  return { uak_choices: { movie_693134: { source: source, studio: 'x', player: 'ashdi', t: 1 } } };
}

test('A10: anime last watched on uakino → straight to uakino, the AniHub switch stays', function () {
  var h = boot({ store: saved('uakino') });
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE_ANIME);
  assert.equal(anihubCalls(h).length, 0);
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  assert.deepEqual(titles(h.lastSelect()), [TO_ANIHUB, 'багатоголосий закадровий', 'Дубляж Postmodern']);

  h.respond({ ok: EMPTY_ANIHUB });
  h.respond({ ok: EMPTY_ANIHUB });
  pick(h, TO_ANIHUB);
  assert.equal(h.lastSelect().title, 'AniHub — Тайтл');
  assert.deepEqual(titles(h.lastSelect()), [TO_UAKINO]);
});

test('a saved AniHub is ignored with uak_anihub off: straight to uakino, no AniHub item', function () {
  var h = boot({ store: Object.assign(saved('anihub'), { uak_anihub: false }) });
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE_ANIME);
  assert.equal(anihubCalls(h).length, 0);
  assert.deepEqual(titles(h.lastSelect()), ['багатоголосий закадровий', 'Дубляж Postmodern']);
});

test('a saved AniHub is ignored for a non-anime Card: straight to uakino, no AniHub item', function () {
  var h = boot({ store: { uak_choices: { tv_94605: { source: 'anihub', studio: 'x', player: 'ashdi', t: 1 } } } });
  h.respond({ ok: EMPTY_SEARCH });
  h.respond({ ok: EMPTY_SEARCH });
  press(h, ARCANE);
  assert.equal(anihubCalls(h).length, 0);
  assert.match(h.calls.net[0].url, /uakino\.best/);
  assert.deepEqual(h.calls.select, []);
});

function switchToUakino(h) {
  h.respond({ ok: EMPTY_ANIHUB });
  h.respond({ ok: EMPTY_ANIHUB });
  press(h, DUNE_ANIME);
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  pick(h, TO_UAKINO);
}

test('switching to uakino without watching keeps AniHub as the default', function () {
  var h = boot();
  switchToUakino(h);
  h.lastSelect().onBack();
  var before = h.calls.net.length;
  h.respond({ ok: EMPTY_ANIHUB });
  h.respond({ ok: EMPTY_ANIHUB });
  press(h, DUNE_ANIME);
  assert.match(h.calls.net[before].url, /anihub\.in\.ua/);
  assert.equal(h.lastSelect().title, 'AniHub — Тайтл');
});

test('A10 end to end: watched via «→ Шукати на UAKino», the Card reopens on uakino', function () {
  var h = boot();
  switchToUakino(h);
  h.respond({ ok: fixture('ashdi-film.html') });
  pick(h, 'Дубляж Postmodern');
  assert.equal(h.calls.play.length, 1);
  var before = h.calls.net.length;
  h.respond({ ok: fixture('search-dune-uk.html') });
  h.respond({ ok: fixture('playlists-film.json') });
  press(h, DUNE_ANIME);
  assert.match(h.calls.net[before].url, /uakino\.best/);
  assert.equal(anihubCalls(h).length, 2, 'only the first open searched AniHub');
  assert.equal(h.lastSelect().title, 'UAKino — Озвучка');
  assert.equal(titles(h.lastSelect())[0], TO_ANIHUB);
});

test('A7: 429 from AniHub → rate-limit Noty, the switch item stays', function () {
  var h = boot();
  h.respond({ err: [{ status: 429, message: 'request error: 429' }] });
  press(h, FRIEREN);
  assert.deepEqual(h.calls.noty, ['RKino: AniHub: забагато запитів, спробуйте за хвилину']);
  assert.deepEqual(titles(h.lastSelect()), [TO_UAKINO]);
  loaderBalanced(h);
});

test('404 from episode-sources before the screen → "AniHub змінив доступ до плеєрів", the switch item, no screen', function () {
  var h = boot();
  h.respond({ ok: fixture('anihub-search-imdb-frieren.json') });
  h.respond({ err: [{ status: 404, message: 'request error: 404' }] });
  press(h, FRIEREN);
  assert.deepEqual(h.calls.noty, ['RKino: AniHub змінив доступ до плеєрів']);
  assert.equal(h.activeComponent(), 'full');
  assert.equal(h.lastSelect().title, 'AniHub — Тайтл');
  assert.deepEqual(titles(h.lastSelect()), [TO_UAKINO]);
  loaderBalanced(h);
});

test('A9: an auto-selected Title only in moonanime → "посилання на відео не знайдено" + the switch item', function () {
  var h = boot();
  h.respond({ ok: fixture('anihub-search-imdb-your-name.json') });
  h.respond({ ok: JSON.stringify({ ashdi: [], fenix: [], moonanime: [{ studio_name: 'X', episodes: [{ episode_number: 1 }] }] }) });
  press(h, YOUR_NAME);
  assert.deepEqual(h.calls.noty, ['RKino: посилання на відео не знайдено']);
  assert.deepEqual(titles(h.lastSelect()), [TO_UAKINO]);
  h.lastSelect().onBack();
  assert.deepEqual(h.calls.toggle, ['full_start']);
});

test('§7: at most 5 AniHub requests per watch (IMDb empty → original → Ukrainian → episode-sources + dub-ratings)', function () {
  var h = boot();
  var card = Object.assign({}, FRIEREN, { original_name: 'Sousou no Frieren' });
  h.respond({ ok: EMPTY_ANIHUB });
  h.respond({ ok: EMPTY_ANIHUB });
  h.respond({ ok: fixture('anihub-search-name-frieren.json') });
  h.respond({ ok: fixture('anihub-episode-sources.json') });
  h.rate({ ok: fixture('anihub-dub-ratings.json') });
  press(h, card);
  assert.equal(h.activeComponent(), 'uak_series');
  h.respond({ ok: fixture('ashdi-serial.html') });
  enter(h, 3);
  var all = anihubCalls(h).concat(h.calls.rating);
  assert.equal(all.length, 5);
  assert.ok(all.every(function (c) { return /anihub\.in\.ua/.test(c.url); }));
  assert.equal(h.calls.play.length, 1);
});

test('a name search that finds the Title skips the Ukrainian query', function () {
  var h = boot();
  var card = Object.assign({}, FRIEREN, { original_name: 'Sousou no Frieren', external_ids: {} });
  h.respond({ ok: fixture('anihub-search-name-frieren.json') });
  press(h, card);
  var searches = anihubCalls(h).filter(function (c) { return /\/anime\?/.test(c.url); });
  assert.equal(searches.length, 1);
  assert.equal(h.calls.net[0].url, 'https://api.anihub.in.ua/anime?search=Sousou%20no%20Frieren&page_size=20');
});
