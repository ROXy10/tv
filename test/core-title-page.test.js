'use strict';
// uakino Title page fallback (SPEC §4.4): player on the page → xfield → ashdi iframe.
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var core = require('../src/core.js');

test('parseTitlePage: iframe-only film (playlists.php ERR_NOT_DATA) gives one ashdi Voice named by «Озвучення»', function () {
  var page = core.parseTitlePage(fixture('title-film-iframe.html'));
  assert.equal(page.player, null);
  assert.equal(page.xfield, null);
  assert.deepEqual(page.iframe, [{
    name: 'багатоголосий закадровий | LeDoyen',
    studio: 'багатоголосийзакадровийledoyen',
    player: 'ashdi',
    original: false,
    episodes: [{ n: 1, title: 'багатоголосий закадровий | LeDoyen', file: 'https://ashdi.vip/vod/312277' }]
  }]);
  assert.deepEqual(page.others, []);
});

['title-film.html', 'title-serial.html'].forEach(function (name) {
  test('parseTitlePage: ' + name + ' has only an empty playlists-ajax (xfname "playlist") and a YouTube trailer → nothing', function () {
    assert.deepEqual(core.parseTitlePage(fixture(name)), { player: null, xfield: null, iframe: null, others: [] });
  });
});

test('parseTitlePage: data-xfname other than "playlist" is handed back as the xfield to retry with', function () {
  var html = fixture('title-film.html').replace('data-xfname="playlist"', 'data-xfname="playlist_ua"');
  assert.equal(core.parseTitlePage(html).xfield, 'playlist_ua');
});

test('parseTitlePage: a player iframe of another host goes to others (for the debug log), the trailer does not', function () {
  var html = fixture('title-film-iframe.html').replace('src="https://ashdi.vip/vod/312277"', 'src="//tortuga.wtf/vod/5"');
  var page = core.parseTitlePage(html);
  assert.equal(page.iframe, null);
  assert.deepEqual(page.others, ['https://tortuga.wtf/vod/5']);
});

test('otherPlayers: playlists.php Episodes on hosts other than ashdi are listed, ashdi ones are not', function () {
  var body = JSON.stringify({ success: true, response: '<div class="playlists-player"><div class="playlists-videos"><ul>' +
    '<li data-file="https://ashdi.vip/vod/1" data-id="0">A</li><li data-file="//tortuga.wtf/vod/2" data-id="0">B</li></ul></div></div>' });
  assert.deepEqual(core.otherPlayers(body), ['https://tortuga.wtf/vod/2']);
  assert.deepEqual(core.otherPlayers(fixture('playlists-anime.json')), []);
  assert.deepEqual(core.otherPlayers('Error'), []);
});

// The site JS starts at once when the server already rendered .playlists-player[data-uk-prepared] inside the box.
function preparedPage(xfname) {
  var player = JSON.parse(fixture('playlists-film.json')).response.replace('class="playlists-player"', 'class="playlists-player" data-uk-prepared="1"');
  return fixture('title-film.html').replace('data-xfname="playlist" data-news_id="20673"></div>',
    'data-xfname="' + xfname + '" data-news_id="20673">' + player + '</div>');
}

test('parseTitlePage: a player already on the page is parsed like playlists.php, and no xfield retry is needed', function () {
  var html = preparedPage('playlist_ua');
  assert.notEqual(html, fixture('title-film.html'), 'fixture placeholder found');
  var page = core.parseTitlePage(html);
  assert.deepEqual(page.player, core.parsePlaylist(fixture('playlists-film.json')));
  assert.deepEqual(page.player.map(function (v) { return v.name; }), ['багатоголосий закадровий', 'Дубляж Postmodern']);
  assert.equal(page.xfield, null);
  assert.deepEqual(page.others, []);
});

test('parseTitlePage: other-host Episodes of the player on the page go to others', function () {
  var html = preparedPage('playlist').replace('<li data-file="https://ashdi.vip/vod/125331"', '<li data-file="https://tortuga.wtf/vod/9"');
  var page = core.parseTitlePage(html);
  assert.deepEqual(page.player.map(function (v) { return v.name; }), ['багатоголосий закадровий']);
  assert.deepEqual(page.others, ['https://tortuga.wtf/vod/9']);
});
