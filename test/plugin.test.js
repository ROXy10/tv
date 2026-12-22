'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var create = require('../src/plugin.js');
var makeEnv = require('./helpers/fake-lampa.js');

function boot(opts) {
  var h = makeEnv(opts);
  h.plugin = create(h.env);
  h.plugin.start();
  return h;
}

function param(h, name) {
  return h.calls.params.filter(function (p) { return p.param.name === name; })[0];
}

test('settings component RKino has uak_host, uak_anihub, uak_debug', function () {
  var h = boot();
  assert.equal(h.calls.components.length, 1);
  assert.equal(h.calls.components[0].component, 'uak');
  assert.equal(h.calls.components[0].name, 'RKino');
  assert.equal(h.calls.components[0].before, 'interface');
  assert.match(h.calls.components[0].icon, /#0057B7[\s\S]*#FFD700/);

  var host = param(h, 'uak_host');
  assert.equal(host.component, 'uak');
  assert.equal(host.param.type, 'input');
  assert.equal(host.param.values, '');
  assert.equal(host.param.default, 'https://uakino.best');
  assert.equal(host.param.placeholder, 'https://uakino.best');

  assert.deepEqual([param(h, 'uak_anihub').param.type, param(h, 'uak_anihub').param.default], ['trigger', true]);
  assert.deepEqual([param(h, 'uak_debug').param.type, param(h, 'uak_debug').param.default], ['trigger', false]);
  assert.deepEqual([param(h, 'uak_best_quality').param.type, param(h, 'uak_best_quality').param.default], ['trigger', false]);
  assert.equal(param(h, 'uak_best_quality').field.name, 'Найвища якість ashdi');
});

test('settings show «Версія: dev» as a row without action when src is not built', function () {
  var h = boot();
  var rows = h.calls.params.filter(function (p) { return /^Версія/.test(p.field.name); });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].component, 'uak');
  assert.equal(rows[0].field.name, 'Версія: dev');
  // Core renders 'static' as a row whose OK does nothing (settings/component.js, params.js).
  assert.equal(rows[0].param.type, 'static');
});

test('plugin loaded before app ready initialises on the app ready event', function () {
  var h = boot({ appready: false });
  assert.equal(h.calls.components.length, 0);
  h.Lampa.Listener.send('app', { type: 'start' });
  assert.equal(h.calls.components.length, 0);
  h.Lampa.Listener.send('app', { type: 'ready' });
  assert.equal(h.calls.components.length, 1);
});

test('RKino button goes right after .view--torrent on complite', function () {
  var h = boot();
  var root = h.cardRoot();
  h.openCard(root);
  var btn = root.find('.view--uak');
  assert.equal(btn.length, 1);
  assert.ok(btn.hasClass('full-start__button'));
  assert.ok(btn.hasClass('selector'));
  assert.equal(btn.text(), 'RKino');
  assert.equal(btn.attr('data-subtitle'), 'на базі uakino і AniHub');
  assert.ok(btn.prev().hasClass('view--torrent'));
});

test('visible RKino button with the Ukrainian flag goes first in .full-start-new__buttons', function () {
  var h = boot();
  var root = h.cardRoot();
  h.showCard(root);
  var first = root.find('.full-start-new__buttons').children().first();
  assert.ok(first.hasClass('full-start__button'));
  assert.ok(first.hasClass('selector'));
  assert.ok(!first.hasClass('button--priority'));
  assert.equal(first.text(), 'RKino');
  var fills = first.find('svg [fill]').map(function () { return this.getAttribute('fill'); }).get();
  assert.deepEqual(fills, ['#0057B7', '#FFD700']);
  assert.equal(root.find('.buttons--container .view--uak').length, 1, 'the Смотреть item stays');
});

var UAFRESH = '<div class="full-start__button selector view--uafresh"><span>UAFresh</span></div>';

// Card screen whose "Смотреть" list also holds UAFresh, saved as Lampa's priority button.
function uafreshRoot(h) {
  var root = h.cardRoot();
  root.find('.buttons--container').append(UAFRESH);
  return root;
}

function row(root) {
  return root.find('.full-start-new__buttons').children().map(function () {
    return this.className.indexOf('uak-flag') !== -1 ? 'uak' :
      this.className.indexOf('button--priority') !== -1 ? 'priority' : this.textContent;
  }).get();
}

test('the visible button has the focus when the Card screen opens', function () {
  var h = boot();
  var root = h.cardRoot();
  h.showCard(root);
  assert.ok(h.$(h.focused()).hasClass('uak-flag'));
});

test('with a Lampa priority button the visible button stays first and focused, UAFresh right after', function () {
  var h = boot();
  var root = uafreshRoot(h);
  h.showCard(root, null, { priority: '.view--uafresh' });
  assert.deepEqual(row(root), ['uak', 'priority', 'Смотреть']);
  assert.equal(root.find('.button--priority').text(), 'UAFresh');
  assert.ok(h.$(h.focused()).hasClass('uak-flag'));
});

test('back on the Card screen after the visible button: it is first and focused again', function () {
  var h = boot({ platform: 'browser' });
  var root = uafreshRoot(h);
  var screen = h.showCard(root, null, { priority: '.view--uafresh' });
  root.find('.uak-flag').trigger('hover:enter');
  h.backToCard(screen);
  assert.deepEqual(row(root), ['uak', 'priority', 'Смотреть']);
  assert.ok(h.$(h.focused()).hasClass('uak-flag'));
});

test('back on the Card screen after «Смотреть»: Lampa keeps the focus on it, the visible button stays first', function () {
  var h = boot();
  var root = uafreshRoot(h);
  var screen = h.showCard(root, null, { priority: '.view--uafresh' });
  var play = root.find('.button--play');
  h.Lampa.Controller.collectionFocus(play[0]);
  play.trigger('hover:enter');
  h.backToCard(screen);
  assert.equal(h.focused(), play[0]);
  assert.deepEqual(row(root), ['uak', 'priority', 'Смотреть']);
});

test('back on the Card screen after the UAFresh priority button: the focus stays on UAFresh', function () {
  var h = boot();
  var root = uafreshRoot(h);
  var screen = h.showCard(root, null, { priority: '.view--uafresh' });
  root.find('.button--priority').trigger('hover:enter');
  h.backToCard(screen);
  assert.ok(h.$(h.focused()).hasClass('button--priority'));
  assert.deepEqual(row(root), ['uak', 'priority', 'Смотреть']);
});

test('RKino itself as the Lampa priority button: no flag button, its copy keeps the focus and opens the search', function () {
  var h = boot();
  var root = h.cardRoot();
  var screen = h.showCard(root, null, { priority: '.view--uak' });
  assert.deepEqual(row(root), ['priority', 'Смотреть']);
  assert.equal(root.find('.uak-flag').length, 0);
  assert.ok(h.$(h.focused()).is('.button--priority.view--uak'));
  h.backToCard(screen);
  assert.deepEqual(row(root), ['priority', 'Смотреть']);
  assert.ok(h.$(h.focused()).hasClass('button--priority'));
  h.key('enter');
  assert.equal(h.calls.net[0].url, 'https://uakino.best/index.php?do=search');
});

test('Lampa priority moved from RKino to UAFresh on the open Card screen: the flag button is back, first', function () {
  var h = boot();
  var root = uafreshRoot(h);
  var screen = h.showCard(root, null, { priority: '.view--uak' });
  screen.priority = '.view--uafresh';
  h.backToCard(screen);
  assert.deepEqual(row(root), ['uak', 'priority', 'Смотреть']);
  assert.equal(root.find('.button--priority').text(), 'UAFresh');
  assert.ok(h.$(h.focused()).hasClass('uak-flag'));
});

function uakButtons(root) {
  return [root.find('.uak-flag').length, root.find('.view--uak').length];
}

test('one visible button and one Смотреть item per Card screen, also when re-opened (T15)', function () {
  var h = boot();
  var root = uafreshRoot(h);
  var screen = h.showCard(root, null, { priority: '.view--uafresh' });
  h.openCard(root);
  h.backToCard(screen);
  assert.deepEqual(uakButtons(root), [1, 1]);
  assert.deepEqual(row(root), ['uak', 'priority', 'Смотреть']);
  var again = h.cardRoot();
  h.showCard(again);
  assert.deepEqual(uakButtons(again), [1, 1]);
});

test('the wide-button CSS goes into <head> once and keeps the label shown without focus', function () {
  var h = boot();
  create(h.env).start();
  h.showCard(h.cardRoot());
  h.showCard(h.cardRoot());
  var styles = h.$('head style').filter(function () { return /\.uak-flag/.test(this.textContent); });
  assert.equal(styles.length, 1);
  assert.match(styles.text(), /\.full-start-new__buttons \.full-start__button\.uak-flag\.selector span\s*\{[^}]*display:\s*inline/);
});

test('plugin loaded twice still adds one visible button and one item', function () {
  var h = boot();
  var other = create(h.env);
  other.start();
  var root = h.cardRoot();
  h.showCard(root);
  assert.deepEqual(uakButtons(root), [1, 1]);
});

test('the visible button and the Смотреть item open the same search', function () {
  var h = boot();
  var movie = { id: 7, title: 'Дюна' };
  var root = h.cardRoot();
  h.showCard(root, movie);
  root.find('.uak-flag').trigger('hover:enter');
  root.find('.view--uak').trigger('hover:enter');
  assert.equal(h.calls.net.length, 2);
  assert.equal(h.calls.net[0].url, 'https://uakino.best/index.php?do=search');
  assert.deepEqual(h.calls.net[1], h.calls.net[0]);
});

test('old template without .full-start-new__buttons: no visible button, the item goes after .view--torrent', function () {
  var h = boot();
  var root = h.cardRoot('<div><div class="full-start__buttons">' +
    '<div class="full-start__button selector view--torrent">Торренты</div></div></div>');
  h.openCard(root);
  h.Lampa.Controller.listener.send('toggle', { name: 'full_start' });
  assert.deepEqual(uakButtons(root), [0, 1]);
  assert.ok(root.find('.view--uak').prev().hasClass('view--torrent'));
});

test('a Lampa without Controller.listener still gets both buttons', function () {
  var h = makeEnv();
  delete h.Lampa.Controller.listener;
  create(h.env).start();
  var root = h.cardRoot();
  h.openCard(root);
  assert.deepEqual(uakButtons(root), [1, 1]);
});

test('button ignores full events other than complite', function () {
  var h = boot();
  var root = h.cardRoot();
  h.openCard(root, null, 'start');
  h.openCard(root, null, 'build');
  assert.equal(root.find('.view--uak').length, 0);
});

test('without .view--torrent only the visible button goes into .full-start-new__buttons', function () {
  var h = boot();
  var root = h.cardRoot('<div><div class="full-start-new__buttons"><div class="button--play"></div></div></div>');
  h.openCard(root);
  assert.deepEqual(uakButtons(root), [1, 0]);
  assert.ok(root.find('.full-start-new__buttons').children().first().hasClass('uak-flag'));
});

test('legacy layout falls back to .full-start__buttons', function () {
  var h = boot();
  var root = h.cardRoot('<div><div class="full-start__buttons"></div></div>');
  h.openCard(root);
  assert.equal(root.find('.full-start__buttons > .view--uak').length, 1);
});

test('a broken full event does not throw into Lampa listeners', function () {
  var h = boot();
  assert.doesNotThrow(function () {
    h.Lampa.Listener.send('full', { type: 'complite', data: {} });
  });
  assert.doesNotThrow(function () {
    h.Lampa.Listener.send('full', null);
  });
});

var NEED_ANDROID = 'RKino: потрібен Android-застосунок Lampa';

function press(h, movie) {
  var root = h.cardRoot();
  h.openCard(root, movie);
  root.find('.view--uak').trigger('hover:enter');
  return root;
}

test('without Android and dev proxy every press shows the Android Noty', function () {
  var h = boot({ platform: 'browser' });
  var root = press(h);
  root.find('.view--uak').trigger('hover:enter');
  assert.deepEqual(h.calls.noty, [NEED_ANDROID, NEED_ANDROID]);
});

test('Android platform without AndroidJS counts as unsupported', function () {
  var h = boot({ platform: 'android', androidJS: false });
  press(h);
  assert.deepEqual(h.calls.noty, [NEED_ANDROID]);
});

test('Android with AndroidJS opens the Card without the Noty', function () {
  var h = boot({ platform: 'android' });
  press(h);
  assert.deepEqual(h.calls.noty, []);
});

test('web Lampa with uak_dev_proxy set opens the Card without the Noty', function () {
  var h = boot({ platform: 'browser', store: { uak_dev_proxy: 'http://127.0.0.1:8787/' } });
  press(h);
  assert.deepEqual(h.calls.noty, []);
});

test('uak_debug off: nothing goes to console', function () {
  var h = boot();
  press(h);
  assert.deepEqual(h.calls.log, []);
});

test('uak_debug on: logs go to console with the UAK: prefix', function () {
  var h = boot({ store: { uak_debug: true } });
  press(h, { id: 42, title: 'Дюна' });
  assert.ok(h.calls.log.length > 0);
  h.calls.log.forEach(function (args) { assert.equal(args[0], 'UAK:'); });
  assert.ok(h.calls.log.some(function (args) { return args.indexOf(42) !== -1; }), 'press logs the Card id');
});

test('uak_debug on: steps and statuses also go to Noty with the RKino: prefix, single requests only to console', function () {
  var h = boot({ store: { uak_debug: true } });
  h.respond({ err: [{ status: 403, message: 'request error: 403' }] });
  press(h, { id: 42, title: 'Дюна <2>' });
  assert.ok(h.calls.noty.some(function (t) { return /^RKino: open uakino 42 Дюна &lt;2&gt;/.test(t); }), h.calls.noty.join('\n'));
  assert.ok(h.calls.noty.some(function (t) { return /^RKino: request failed 403/.test(t); }), h.calls.noty.join('\n'));
  assert.ok(h.calls.noty.every(function (t) { return !/^RKino: (request (GET|POST)|response)/.test(t); }), h.calls.noty.join('\n'));
  assert.equal(h.calls.noty[h.calls.noty.length - 1], 'RKino: сайт заблокував запит (Cloudflare)');
});

test('uak_debug off: no step Noty', function () {
  var h = boot();
  h.respond({ err: [{ status: 403, message: 'request error: 403' }] });
  press(h, { id: 42, title: 'Дюна' });
  assert.deepEqual(h.calls.noty, ['RKino: сайт заблокував запит (Cloudflare)']);
});

test('the uak_debug setting says where steps go: Noty and console', function () {
  var h = boot();
  assert.equal(param(h, 'uak_debug').field.description, 'Кроки й статуси в Noty (RKino:) і console (UAK:)');
});

function capture(h, url, opts) {
  var out = { ok: [], err: [] };
  h.plugin.request(url, opts || {}, function (b) { out.ok.push(b); }, function (e) { out.err.push(e); });
  return out;
}

test('request on Android goes through native() with headers and a 20 s timeout', function () {
  var h = boot({ platform: 'android' });
  h.respond({ ok: '<html>ok</html>' });
  var out = capture(h, 'https://uakino.best/index.php?do=search', { post: 'story=x', origin: 'https://uakino.best' });
  assert.deepEqual(out, { ok: ['<html>ok</html>'], err: [] });
  assert.deepEqual(h.calls.net, [{
    method: 'native',
    url: 'https://uakino.best/index.php?do=search',
    post: 'story=x',
    params: {
      dataType: 'text',
      timeout: 20000,
      headers: { 'Origin': 'https://uakino.best', 'Content-Type': 'application/x-www-form-urlencoded' }
    }
  }]);
});

test('request in web Lampa with uak_dev_proxy goes to the proxy with X-Uak-H-* headers', function () {
  var h = boot({ platform: 'browser', store: { uak_dev_proxy: 'http://127.0.0.1:8787/' } });
  h.respond({ ok: '{}' });
  var out = capture(h, 'https://api.anihub.in.ua/anime?search=x', { referer: 'https://anihub.in.ua/' });
  assert.deepEqual(out.ok, ['{}']);
  assert.equal(h.calls.net[0].url, 'http://127.0.0.1:8787/?url=https%3A%2F%2Fapi.anihub.in.ua%2Fanime%3Fsearch%3Dx');
  assert.deepEqual(h.calls.net[0].params.headers, { 'X-Uak-H-Referer': 'https://anihub.in.ua/' });
  assert.equal(h.calls.net[0].post, false);
});

test('request reports "[Response too large, skipped]" as an error', function () {
  var h = boot();
  h.respond({ ok: '[Response too large, skipped]' });
  var out = capture(h, 'https://h/x');
  assert.deepEqual(out.ok, []);
  assert.deepEqual(out.err, [{ status: -1, message: 'response too large' }]);
});

test('request normalises native and jqXHR errors to {status, message}', function () {
  var h = boot();
  h.respond({ err: [{ status: 403, message: 'request error: 403' }] });
  h.respond({ err: [{ status: 0, responseText: '', statusText: 'error' }, 'timeout'] });
  h.respond({ err: [{ responseText: 'No Native request' }] });
  var a = capture(h, 'https://h/a');
  var b = capture(h, 'https://h/b');
  var c = capture(h, 'https://h/c');
  assert.deepEqual([a.err, b.err, c.err], [
    [{ status: 403, message: 'request error: 403' }],
    [{ status: 0, message: 'timeout' }],
    [{ status: 0, message: 'No Native request' }]
  ]);
});

test('loading the plugin twice registers settings once', function () {
  var h = boot();
  create(h.env).start();
  assert.equal(h.calls.components.length, 1);
  assert.equal(h.calls.params.length, 5);
});
