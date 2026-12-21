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
