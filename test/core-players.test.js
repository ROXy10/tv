'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fixture = require('./helpers/fixtures.js');
var core = require('../src/core.js');

test('extractAshdiFile: film page gives the HLS master from Playerjs file', function () {
  assert.deepEqual(core.extractAshdiFile(fixture('ashdi-film.html')), {
    url: 'https://ashdi.vip/video21/3/films/dune._part_two_2024_webdlrip_1080p_2xukr.eng_sub.eng_hurtom_124579/hls/BKiBlHaMlvtVhA7+AA==/index.m3u8'
  });
});

test('extractAshdiFile: serial page works too', function () {
  assert.deepEqual(core.extractAshdiFile(fixture('ashdi-serial.html')), {
    url: 'https://ashdi.vip/video21/2/new/s_1_ep_1_151834/hls/BKiBlHaMlvtVhA7+AA==/index.m3u8'
  });
});

test('extractAshdiFile: double quotes and spaces around the colon', function () {
  assert.deepEqual(core.extractAshdiFile('new Playerjs({id:"p", file : "https://ashdi.vip/a.m3u8"})'),
    { url: 'https://ashdi.vip/a.m3u8' });
  assert.deepEqual(core.extractAshdiFile("{profile:'x', file:'https://ashdi.vip/b.m3u8'}"),
    { url: 'https://ashdi.vip/b.m3u8' });
});

test('extractAshdiFile: a bracketed quality map plays the highest quality and carries the map', function () {
  assert.deepEqual(core.extractAshdiFile("file:'[480p]https://a/480.m3u8,[1080p]https://a/1080.m3u8,[720p]https://a/720.m3u8'"), {
    url: 'https://a/1080.m3u8',
    quality: { '1080p': 'https://a/1080.m3u8', '720p': 'https://a/720.m3u8', '480p': 'https://a/480.m3u8' }
  });
});

test('extractAshdiFile: "#2…" is reported as encoded', function () {
  assert.deepEqual(core.extractAshdiFile("file:'#2aGVsbG8='"), { encoded: true });
});

test('extractAshdiFile: geo stub page without file gives null', function () {
  assert.equal(core.extractAshdiFile('<title>Змініть країну перегляду</title><p>Плеєр недоступний для перегляду</p>'), null);
});

test('parseFenixPage: episode API URL from FENIX_PLAYLIST, playback and media tokens from both globals', function () {
  var p = core.parseFenixPage(fixture('fenix-player.html'));
  assert.equal(p.api, 'https://fenixplay.xyz/api/playback/friren-shcho-provodzhaye-v-ostannyu-put/episodes/tv/1');
  assert.match(p.playback, /^eyJhbGciOiJIUzI1NiIs.*\.wZWp64D83dBwKP0Ipoq-5yHRljfao-gHZ6HpTNaIfSg$/);
  assert.match(p.media, /^eyJhbGciOiJIUzI1NiIs.*\.1jm4LI3o7ITEjMbxjxNh71l9tjBVjfCYM449fRkaAKc$/);
});

test('parseFenixPage: a page without either token gives null', function () {
  var playlist = '<script>window.FENIX_PLAYLIST = {"slug":"s","default_edition":"tv","episodes":[{"number":2,"edition":"tv"}],' +
    '"playback":{"token":"p"}};</script>';
  var media = '<script>window.FENIX_MEDIA_ACCESS={"token":"m"};</script>';
  assert.deepEqual(core.parseFenixPage(playlist + media),
    { api: 'https://fenixplay.xyz/api/playback/s/episodes/tv/2', playback: 'p', media: 'm' });
  assert.equal(core.parseFenixPage(playlist), null);
  assert.equal(core.parseFenixPage(media), null);
  assert.equal(core.parseFenixPage(playlist.replace('"token":"p"', '"token":""') + media), null);
  assert.equal(core.parseFenixPage('<html>Not found</html>'), null);
});

test('fenixStreamUrl: hls_master_url + &token=<media token>', function () {
  assert.equal(core.fenixStreamUrl(fixture('fenix-episode.json'), 'MT'),
    'https://media.fenixplay.xyz/anime/friren-shcho-provodzhaye-v-ostannyu-put/ep001/audio/' +
    '52cbdbc6e4284bc0b65a2c0bf64edbe5_stream_1/retimed/62bae0ba-0d96-4486-9ab2-6bba6b6e5fde/master.m3u8' +
    '?v=62bae0ba-0d96-4486-9ab2-6bba6b6e5fde&token=MT');
  assert.equal(core.fenixStreamUrl('{"episode":{"hls_master_url":"https://m/x.m3u8"}}', 'MT'), 'https://m/x.m3u8?token=MT');
  assert.equal(core.fenixStreamUrl('{"episode":{}}', 'MT'), null);
  assert.equal(core.fenixStreamUrl('<html>Bad Gateway</html>', 'MT'), null, 'a non-JSON body is no link, not a throw');
});

var ASHDI_MASTER = 'https://ashdi.vip/video22/1/serials/fanvox_sousou_no_frieren/frren_knczya_shlyaxu__01_104245/hls/BqiXj3SRlOVCmw33/index.m3u8';

function ashdiVariant(h) {
  return ASHDI_MASTER.replace('/hls/', '/hls/' + h + '/');
}

// The ashdi master without the variants of the given heights.
function without(heights) {
  var lines = fixture('ashdi-master.m3u8').split('\n');
  var out = [];
  for (var i = 0; i < lines.length; i++) {
    var drop = heights.some(function (h) { return lines[i].indexOf('x' + h + ',') >= 0; });
    if (drop) i++;
    else out.push(lines[i]);
  }
  return out.join('\n');
}

test('bestVariant: the ashdi master plays 1080p and carries the map, highest first', function () {
  var r = core.bestVariant(fixture('ashdi-master.m3u8'), ASHDI_MASTER);
  assert.equal(r.url, ashdiVariant(1080));
  assert.deepEqual(Object.keys(r.quality), ['1080p', '720p', '480p']);
  assert.equal(r.quality['720p'], ashdiVariant(720));
});

test('bestVariant: no 1080p → 720p; only 480p → 480p', function () {
  assert.equal(core.bestVariant(without([1080]), ASHDI_MASTER).url, ashdiVariant(720));
  assert.equal(core.bestVariant(without([1080, 720]), ASHDI_MASTER).url, ashdiVariant(480));
});

test('bestVariant: order in the master does not matter, the height does', function () {
  var body = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=700000,RESOLUTION=854x480\nlow/index.m3u8\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=2100000,RESOLUTION=1920x1080\nhigh/index.m3u8\n';
  var r = core.bestVariant(body, 'https://h.test/a/b/master.m3u8?t=1');
  assert.equal(r.url, 'https://h.test/a/b/high/index.m3u8', 'relative to the master folder, without its query');
  assert.equal(core.bestVariant('#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1280x720\n/root/v.m3u8\n', 'https://h.test/a/m.m3u8').url,
    'https://h.test/root/v.m3u8');
});

test('bestVariant: separate audio (the fenix master) → null, a lone video variant would play mute', function () {
  assert.equal(core.bestVariant(fixture('fenix-master.m3u8'), 'https://media.fenixplay.xyz/x/master.m3u8'), null);
});

test('bestVariant: a media playlist or anything else → null', function () {
  assert.equal(core.bestVariant('#EXTM3U\n#EXTINF:7.8,\nsegment1.ts\n', ASHDI_MASTER), null);
  assert.equal(core.bestVariant('<html>403</html>', ASHDI_MASTER), null);
  assert.equal(core.bestVariant(null, ASHDI_MASTER), null);
});

test('quality: one entry is still a map; plain URL is not a map', function () {
  assert.deepEqual(core.quality('[720p]https://a/720.m3u8'), { url: 'https://a/720.m3u8', quality: { '720p': 'https://a/720.m3u8' } });
  assert.deepEqual(core.quality('https://a/x.m3u8'), { url: 'https://a/x.m3u8' });
});

test('hostOf: settings value without trailing slash, empty falls back to the default', function () {
  assert.equal(core.hostOf('https://uakino.club/'), 'https://uakino.club');
  assert.equal(core.hostOf(''), 'https://uakino.best');
  assert.equal(core.hostOf('undefined'), 'https://uakino.best');
  assert.equal(core.hostOf('  uakino.me '), 'https://uakino.me');
});

test('rewriteHost: any uakino.* URL moves to the configured host', function () {
  assert.equal(core.rewriteHost('https://uakino.best/filmy/20673-dyuna.html', 'https://uakino.club'),
    'https://uakino.club/filmy/20673-dyuna.html');
  assert.equal(core.rewriteHost('http://www.uakino.me/x.html?a=1', 'https://uakino.club'),
    'https://uakino.club/x.html?a=1');
});

test('rewriteHost: other hosts are left alone', function () {
  assert.equal(core.rewriteHost('https://ashdi.vip/vod/1', 'https://uakino.club'), 'https://ashdi.vip/vod/1');
  assert.equal(core.rewriteHost('https://notuakino.best/x', 'https://uakino.club'), 'https://notuakino.best/x');
});

test('escapeHtml: site text is safe for Select templates and their String.replace', function () {
  assert.equal(core.escapeHtml('<b>"A" & $1</b>'), '&lt;b&gt;&quot;A&quot; &amp; &#36;1&lt;/b&gt;');
});

test('errorText: Noty text per error', function () {
  assert.equal(core.errorText({ code: 'notfound' }), 'нічого не знайдено');
  assert.equal(core.errorText({ code: 'playlist' }), 'плейлист не отримано');
  assert.equal(core.errorText({ code: 'nofile' }), 'посилання на відео не знайдено');
  assert.equal(core.errorText({ code: 'encoded' }), 'посилання закодоване (#2) — потрібен декодер');
  assert.equal(core.errorText({ status: 403, site: 'uakino' }), 'сайт заблокував запит (Cloudflare)');
  assert.equal(core.errorText({ status: 0, message: 'timeout' }), 'сторінка / плеєр не відкрився');
  assert.equal(core.errorText({ status: 403, site: 'ashdi' }), 'сторінка / плеєр не відкрився (HTTP 403)');
  assert.equal(core.errorText({ status: -1 }), 'сторінка / плеєр не відкрився');
});
