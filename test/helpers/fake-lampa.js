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

function makeEnv(opts) {
  opts = opts || {};
  var dom = new JSDOM('<!doctype html><html><body></body></html>');
  var $ = jqueryFactory(dom.window);
  var store = Object.assign({}, opts.store);
  var defaults = {};
  var calls = { noty: [], components: [], params: [], net: [], log: [] };
  var responses = [];

  function Reguest() {
    var live = true;
    var self = this;
    this.clear = function () { live = false; };
    ['native', 'silent'].forEach(function (method) {
      self[method] = function (url, ok, err, post, params) {
        calls.net.push({ method: method, url: url, post: post, params: params });
        var r = responses.shift();
        if (!live || !r) return;
        if ('err' in r) err.apply(null, r.err);
        else ok(r.ok);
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
