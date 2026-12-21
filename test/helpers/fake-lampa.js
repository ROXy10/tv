'use strict';
// Minimal fake Lampa + jsdom jQuery for driving src/plugin.js in Node.
var JSDOM = require('jsdom').JSDOM;
var jqueryFactory = require('jquery/factory').jQueryFactory;

function subscribe() {
  var listeners = {};
  return {
    follow: function (types, fn) {
      types.split(',').forEach(function (t) { (listeners[t] = listeners[t] || []).push(fn); });
    },
    send: function (type, e) {
      (listeners[type] || []).slice().forEach(function (fn) { fn(e); });
    }
  };
}

// Lampa Utils.hash (src/utils/utils.js).
function lampaHash(input) {
  var s = (input || '') + '';
  var h = 0;
  if (!s.length) return h;
  for (var i = 0; i < s.length; i++) {
    h = ((h << 5) - h) + s.charCodeAt(i);
    h = h & h;
  }
  return Math.abs(h) + '';
}

function makeEnv(opts) {
  opts = opts || {};
  var dom = new JSDOM('<!doctype html><html><body></body></html>');
  var $ = jqueryFactory(dom.window);
  var store = Object.assign({}, opts.store);
  var defaults = {};
  var calls = { noty: [], components: [], params: [], net: [], log: [], loading: [], toggle: [], select: [], play: [], playlist: [] };
  var responses = [];
  var held = null;
  var controller = opts.controller || 'full_start';
  var cancel = null;

  function Reguest() {
    var live = true;
    var self = this;
    this.clear = function () { live = false; };
    ['native', 'silent'].forEach(function (method) {
      self[method] = function (url, ok, err, post, params) {
        calls.net.push({ method: method, url: url, post: post, params: params });
        var r = responses.shift();
        function fire() {
          if (!live || !r) return;
          if ('err' in r) err.apply(null, r.err);
          else ok(r.ok);
        }
        if (held) held.push(fire);
        else fire();
      };
    });
  }

  var Lampa = {
    Listener: subscribe(),
    Platform: { is: function (p) { return p === (opts.platform || 'android'); } },
    Storage: {
      get: function (k, d) { return k in store ? store[k] : (d || ''); },
      set: function (k, v) { store[k] = v; },
      field: function (k) { return k in store ? store[k] : (k in defaults ? defaults[k] : 'undefined'); }
    },
    SettingsApi: {
      addComponent: function (c) { calls.components.push(c); },
      addParam: function (p) { calls.params.push(p); defaults[p.param.name] = p.param.default; }
    },
    Noty: { show: function (t) { calls.noty.push(t); } },
    Loading: {
      start: function (c) { calls.loading.push('start'); cancel = c; },
      stop: function () { calls.loading.push('stop'); }
    },
    Controller: {
      enabled: function () { return { name: controller }; },
      toggle: function (n) { controller = n; calls.toggle.push(n); }
    },
    Select: { show: function (o) { controller = 'select'; calls.select.push(o); } },
    Player: {
      play: function (d) { calls.play.push(d); },
      playlist: function (p) { calls.playlist.push(p); }
    },
    // opts.views = { <hash>: { percent, time, duration } } stands in for Storage 'file_view'.
    Timeline: {
      view: function (hash) {
        var v = (opts.views || {})[hash] || {};
        return { hash: hash, percent: v.percent || 0, time: v.time || 0, duration: v.duration || 0, handler: function () {} };
      },
      render: function (view) {
        return $('<div class="time-line" data-hash="' + view.hash + '"><div style="width:' + view.percent + '%"></div></div>');
      }
    },
    Utils: { hash: lampaHash },
    Reguest: Reguest
  };

  var env = {
    Lampa: Lampa,
    $: $,
    appready: opts.appready !== false,
    console: { log: function () { calls.log.push(Array.prototype.slice.call(arguments)); } }
  };
  if (opts.androidJS !== false && (opts.platform || 'android') === 'android') env.AndroidJS = {};

  return {
    env: env,
    Lampa: Lampa,
    $: $,
    calls: calls,
    store: store,
    respond: function (r) { responses.push(r); },
    // Requests made after hold() answer only on release(), like a slow network.
    hold: function () { held = []; },
    release: function () {
      var list = held || [];
      held = null;
      list.forEach(function (fire) { fire(); });
    },
    cancelLoading: function () { cancel(); },
    lastSelect: function () { return calls.select[calls.select.length - 1]; },
    // Card-screen root in the current `full_start_new` layout.
    cardRoot: function (html) {
      return $(html || '<div class="full-start-new">' +
        '<div class="full-start-new__buttons"><div class="full-start__button selector button--play">Смотреть</div></div>' +
        '<div class="hide buttons--container"><div class="full-start__button selector view--torrent hide">Торренты</div>' +
        '<div class="full-start__button selector view--trailer">Трейлер</div></div></div>');
    },
    openCard: function (root, movie, type) {
      Lampa.Listener.send('full', {
        type: type || 'complite',
        object: { activity: { render: function () { return root; } } },
        data: { movie: movie || { id: 1, title: 'Дюна' } }
      });
    }
  };
}

module.exports = makeEnv;
module.exports.hash = lampaHash;
