'use strict';
// Voice rating of uakino («Рейтинг озвучень») and AniHub (dub-ratings): parsing, matching and the label (SPEC §4.4, §4.6, §4.7).
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var core = require('../src/core.js');

test('uakino: «Рейтинг озвучень» gives each Voice name its share of viewers and its count', function () {
  assert.deepEqual(core.parseUakinoRating(fixture('voice-stats-anime.html')), [
    { studio: 'amanogawa', share: 74.58, views: 1029801 },
    { studio: 'fanvoxua', share: 16.25, views: 224336 },
    { studio: 'glassmoon', share: 6.98, views: 96310 },
    { studio: 'inaridub', share: 2.18, views: 30038 },
    { studio: 'futashine', share: 0.02, views: 242 },
    { studio: 'роботаголосом', share: 0, views: 8 }
  ]);
});

test('uakino: «Недостатньо даних» is an empty rating; "error", a challenge page or junk is no rating at all', function () {
  assert.deepEqual(core.parseUakinoRating(fixture('voice-stats-empty.html')), []);
  assert.equal(core.parseUakinoRating('error'), null);
  assert.equal(core.parseUakinoRating(''), null);
  assert.equal(core.parseUakinoRating('<html><title>Just a moment...</title></html>'), null);
});

test('AniHub: dub-ratings gives each Studio slug its average, votes and viewers; no votes → no average', function () {
  var r = core.parseAnihubRating(fixture('anihub-dub-ratings.json'));
  assert.equal(r.length, 7);
  assert.deepEqual(r[3], { studio: 'amanogawa', score: 4.79, votes: 56, views: 179 });
  assert.deepEqual(r[6], { studio: 'futashine', score: null, votes: 0, views: 1 });
});

function ratedNames(voices) {
  return voices.filter(function (v) { return v.rating; }).map(function (v) { return v.name; });
}

test('rateVoices: uakino Voices get the rating of their name; the subtitles Voice of the same Studio has none', function () {
  var voices = core.parsePlaylist(fixture('playlists-anime.json'));
  var rated = core.rateVoices(voices, core.parseUakinoRating(fixture('voice-stats-anime.html')));
  assert.deepEqual(ratedNames(rated), ['Amanogawa (1-28)', 'FanVoxUA (1-28)', 'Glass Moon (1-28)', 'InariDuB (1-28)',
    'FutaShine (1-28)', 'Робота Голосом (1-5)']);
  assert.deepEqual(rated[0].rating, { studio: 'amanogawa', share: 74.58, views: 1029801 });
  assert.equal(rated[6].rating, undefined, 'субтитри | Робота Голосом is not in the stats');
  assert.equal(voices[0].rating, undefined, 'input not mutated');
  assert.equal(rated[0].episodes, voices[0].episodes);
});

test('rateVoices: a film and a one-Voice serial match by name too', function () {
  var film = core.rateVoices(core.parsePlaylist(fixture('playlists-film.json')), core.parseUakinoRating(fixture('voice-stats-film.html')));
  assert.deepEqual(film.map(function (v) { return v.rating.share; }), [95.06, 4.94]);
  var one = core.rateVoices(core.parsePlaylist(fixture('playlists-serial-single-voice.json')),
    core.parseUakinoRating(fixture('voice-stats-single.html')));
  assert.equal(one[0].rating.views, 20020);
});

test('rateVoices: AniHub Voices match by Studio slug in every Player, subtitles of the Studio included', function () {
  var voices = core.parseAnihubSources(fixture('anihub-episode-sources.json')).voices;
  var rated = core.rateVoices(voices, core.parseAnihubRating(fixture('anihub-dub-ratings.json')));
  assert.deepEqual(ratedNames(rated), ['FanVoxUA · ashdi', 'Субтитри · Рідний голос · ashdi', 'Inari · ashdi', 'Amanogawa · ashdi',
    'FutaShine · ashdi', 'Glass Moon · ashdi', 'Рідний голос · ashdi', 'Amanogawa · fenix', 'FanVoxUa · fenix',
    'Glass Moon · fenix', 'Inari Dub · fenix', 'Рідний голос · fenix']);
  assert.equal(rated[3].rating.score, 4.79);
});

test('rateVoices: no rating (null) or an empty one leaves the Voices as they are', function () {
  var voices = core.parsePlaylist(fixture('playlists-serial.json'));
  assert.deepEqual(ratedNames(core.rateVoices(voices, null)), []);
  assert.deepEqual(ratedNames(core.rateVoices(voices, [])), []);
});

test('ratingLabel: one format for both Sources — ★ score, share, 👁 views; nothing without a rating', function () {
  assert.equal(core.ratingLabel({ studio: 'amanogawa', score: 4.79, votes: 56, views: 179 }), '★ 4,8 · 👁 179');
  assert.equal(core.ratingLabel({ studio: 'x', score: 5, votes: 3, views: 6 }), '★ 5 · 👁 6');
  assert.equal(core.ratingLabel({ studio: 'futashine', score: null, votes: 0, views: 1 }), '👁 1');
  assert.equal(core.ratingLabel({ studio: 'amanogawa', share: 74.58, views: 1029801 }), '74,6 % · 👁 1 млн');
  assert.equal(core.ratingLabel({ studio: 'fanvoxua', share: 16.25, views: 224336 }), '16,3 % · 👁 224 тис.');
  assert.equal(core.ratingLabel({ studio: 'baibakotv', share: 2.14, views: 3106 }), '2,1 % · 👁 3,1 тис.');
  assert.equal(core.ratingLabel({ studio: 'роботаголосом', share: 0, views: 8 }), '0 % · 👁 8');
  assert.equal(core.ratingLabel({ studio: 'x', share: 100, views: 2500000 }), '100 % · 👁 2,5 млн');
  assert.equal(core.ratingLabel(undefined), '');
});

test('AniHub: an empty list is an empty rating; not JSON or no items is no rating', function () {
  assert.deepEqual(core.parseAnihubRating(fixture('anihub-dub-ratings-empty.json')), []);
  assert.equal(core.parseAnihubRating('<html>404</html>'), null);
  assert.equal(core.parseAnihubRating('{"detail":"Not Found"}'), null);
  assert.equal(core.parseAnihubRating('null'), null);
});
