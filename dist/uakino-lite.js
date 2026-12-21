/* UAKino Lite: pure functions (no Lampa.*). ES5 only. */
var UAKCore = (function () {
  'use strict';

  // --- config ---

  var DEFAULT_HOST = 'https://uakino.best';
  var REQUEST_TIMEOUT = 20000;
  var KEYS = {
    host: 'uak_host',
    anihub: 'uak_anihub',
    debug: 'uak_debug',
    devProxy: 'uak_dev_proxy',
    choices: 'uak_choices'
  };
  var PROXY_HEADER_PREFIX = 'X-Uak-H-';

  // --- net ---

  function hasHeader(headers, name) {
    var low = name.toLowerCase();
    for (var k in headers) {
      if (headers.hasOwnProperty(k) && k.toLowerCase() === low) return true;
    }
    return false;
  }

  function proxyUrl(proxy, url) {
    var base = proxy.charAt(proxy.length - 1) === '/' ? proxy : proxy + '/';
    return base + '?url=' + encodeURIComponent(url);
  }

  function proxyHeaders(headers) {
    var out = {};
    for (var k in headers) {
      if (headers.hasOwnProperty(k)) out[PROXY_HEADER_PREFIX + k] = headers[k];
    }
    return out;
  }

  /** Turns request() opts into Lampa.Reguest arguments; proxy is the dev proxy address or ''. */
  function buildRequest(url, opts, proxy) {
    opts = opts || {};
    var headers = {};
    var src = opts.headers || {};
    for (var k in src) {
      if (src.hasOwnProperty(k)) headers[k] = src[k];
    }
    if (opts.referer) headers['Referer'] = opts.referer;
    if (opts.origin) headers['Origin'] = opts.origin;
    if (opts.ajax) headers['X-Requested-With'] = 'XMLHttpRequest';
    if (opts.post && !hasHeader(headers, 'Content-Type')) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    if (proxy) {
      url = proxyUrl(proxy, url);
      headers = proxyHeaders(headers);
    }
    return {
      url: url,
      post: opts.post || false,
      params: { dataType: 'text', timeout: opts.timeout || REQUEST_TIMEOUT, headers: headers }
    };
  }

  /** Normalizes native {status, message}, {responseText} (old APK) and jqXHR + exception into {status, message}. */
  function classifyError(e, exception) {
    e = e || {};
    var status = typeof e.status === 'number' ? e.status : 0;
    var message = exception || e.message || e.responseText || '';
    return { status: status, message: String(message) };
  }

  // Native substitutes this marker via the success callback when Content-Length > 2 MiB.
  var TOO_LARGE_MARKER = '[Response too large, skipped]';
  var ERR_TOO_LARGE = -1;

  /** Returns an error for a success body that is really a failure, else null. */
  function bodyError(body) {
    if (body === TOO_LARGE_MARKER) return { status: ERR_TOO_LARGE, message: 'response too large' };
    return null;
  }

  var api = {
    DEFAULT_HOST: DEFAULT_HOST,
    REQUEST_TIMEOUT: REQUEST_TIMEOUT,
    KEYS: KEYS,
    ERR_TOO_LARGE: ERR_TOO_LARGE,
    buildRequest: buildRequest,
    classifyError: classifyError,
    bodyError: bodyError
  };
  return api;
})();

if (typeof module !== 'undefined' && module.exports) module.exports = UAKCore;
/* UAKino Lite: Lampa glue (network, UI, settings, init). ES5 only. */
(function (root, core) {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';

  /** Builds the plugin against env (window in Lampa, a fake in tests); start() wires it up. */
  function create(env) {
    var Lampa = env.Lampa;
    var KEYS = core.KEYS;

    // --- util ---

    function debugOn() {
      var v = Lampa.Storage.field(KEYS.debug);
      return v === true || v === 'true';
    }

    function log() {
      if (!debugOn() || !env.console) return;
      var args = ['UAK:'].concat(Array.prototype.slice.call(arguments));
      env.console.log.apply(env.console, args);
    }

    function noty(text) {
      Lampa.Noty.show('UAKino: ' + text);
    }

    // --- net ---

    // Not registered via addParam, so Storage.field would return 'undefined'.
    function devProxy() {
      return String(Lampa.Storage.get(KEYS.devProxy, '') || '');
    }

    function hasNative() {
      return Lampa.Platform.is('android') && typeof env.AndroidJS !== 'undefined';
    }

    /** 'native' on the Android app, 'proxy' in web Lampa with uak_dev_proxy, '' when unsupported. */
    function netMode() {
      if (hasNative()) return 'native';
      return devProxy() ? 'proxy' : '';
    }

    /**
     * The single network seam: ok(body) with the raw text, err({status, message}); status 0 = network/timeout.
     * Returns the Lampa.Reguest so a cancel can clear() it (that silences callbacks, it does not abort).
     */
    function request(url, opts, ok, err) {
      var proxied = netMode() === 'proxy';
      var r = core.buildRequest(url, opts, proxied ? devProxy() : '');
      var net = new Lampa.Reguest();
      function fail(e) {
        log('request failed', e.status, e.message, url);
        err(e);
      }
      log('request', r.post ? 'POST' : 'GET', url);
      // silent() is always $.ajax; native() is AndroidJS on Android.
      net[proxied ? 'silent' : 'native'](r.url, function (body) {
        var e = core.bodyError(body);
        if (e) return fail(e);
        log('response', url, body && body.length);
        ok(body);
      }, function (a, b) {
        fail(core.classifyError(a, b));
      }, r.post, r.params);
      return net;
    }

    // --- settings ---

    function addSettings() {
      var api = Lampa.SettingsApi;
      api.addComponent({ component: 'uak', name: 'UAKino Lite', icon: ICON });
      api.addParam({
        component: 'uak',
        // input needs values: '' or the settings screen throws on render.
        param: { name: KEYS.host, type: 'input', values: '', default: core.DEFAULT_HOST, placeholder: core.DEFAULT_HOST },
        field: { name: 'Дзеркало uakino', description: 'Адреса сайту uakino' }
      });
      api.addParam({
        component: 'uak',
        param: { name: KEYS.anihub, type: 'trigger', default: true },
        field: { name: 'AniHub для аніме', description: 'Шукати аніме на AniHub' }
      });
      api.addParam({
        component: 'uak',
        param: { name: KEYS.debug, type: 'trigger', default: false },
        field: { name: 'Режим налагодження', description: 'Кроки й статуси в console з префіксом UAK:' }
      });
    }

    // --- init ---

    // Seam for the Source flow; until Sources exist it only logs.
    function openCard(card) {
      card = card || {};
      log('open', card.id, card.title || card.name, netMode());
    }

    function onButton(card) {
      if (!netMode()) {
        noty('потрібен Android-застосунок Lampa');
        return;
      }
      openCard(card);
    }

    var BUTTON_HTML = '<div class="full-start__button selector view--uak" data-subtitle="UAKino Lite">' +
      ICON + '<span>UAKino</span></div>';

    // In the current layout .view--torrent sits in the hidden list behind "Смотреть", so the button shows up there.
    function addButton(e) {
      if (e.type !== 'complite') return;
      try {
        var root = e.object.activity.render();
        if (root.find('.view--uak').length) return;
        var btn = (env.$ || env.jQuery)(BUTTON_HTML);
        var card = e.data.movie;
        btn.on('hover:enter', function () { onButton(card); });
        var torrent = root.find('.view--torrent');
        if (torrent.length) {
          torrent.first().after(btn);
          return;
        }
        var box = root.find('.full-start-new__buttons');
        if (!box.length) box = root.find('.full-start__buttons');
        box.first().append(btn);
      } catch (err) {
        // Subscribe.send stops at the first throw, which would break other plugins' listeners.
        log('button failed', err && err.message);
      }
    }

    function init() {
      addSettings();
      Lampa.Listener.follow('full', addButton);
    }

    function start() {
      if (env.uak_lite_started) return;
      env.uak_lite_started = true;
      if (env.appready) init();
      else Lampa.Listener.follow('app', function (e) { if (e.type === 'ready') init(); });
    }

    return { start: start, request: request };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = create;
  if (root && root.Lampa && root.Lampa.Listener) create(root).start();
})(typeof window !== 'undefined' ? window : this, typeof UAKCore !== 'undefined' ? UAKCore : require('./core.js'));
