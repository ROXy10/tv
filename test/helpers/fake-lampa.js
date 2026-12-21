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
  var calls = { noty: [], components: [], params: [], net: [], log: [], loading: [], toggle: [], select: [], play: [], playlist: [], focus: [] };
  var responses = [];
  var held = null;
  var controller = opts.controller || 'full_start';
  var cancel = null;
  var focused = null;
  var activeRoot = null;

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
      listener: subscribe(),
      enabled: function () { return { name: controller }; },
      toggle: function (n) { controller = n; calls.toggle.push(n); },
      collectionFocus: function (target) {
        target = target && target.jquery ? target[0] : target;
        focused = target;
        calls.focus.push(target);
        $(target).trigger('hover:focus');
      }
    },
    Activity: { active: function () { return { activity: { render: function () { return activeRoot; } } }; } },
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

  // Core buttons.js onPriorityButton: drops every .button--priority, prepends a fresh clone.
  function groupButtons(screen) {
    if (!screen.priority) return;
    var btn = screen.root.find('.buttons--container > .full-start__button' + screen.priority);
    var cont = screen.root.find('.full-start-new__buttons');
    cont.find('.button--priority').remove();
    var clon = btn.clone().addClass('button--priority').removeClass('view--torrent');
    clon.on('hover:enter', function () { btn.trigger('hover:enter'); });
    cont.prepend(clon);
  }

  // Core start.js toggle(): groupButtons, focus this.last or the first selector, then Controller.listener 'toggle'.
  function toggleCard(screen) {
    activeRoot = screen.root;
    controller = 'full_start';
    groupButtons(screen);
    Lampa.Controller.collectionFocus(screen.last || screen.root.find('.selector').not('.hide').first()[0]);
    Lampa.Controller.listener.send('toggle', { name: 'full_start' });
  }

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
    },
    /**
     * Card screen opened the way core full.js does it: complite, groupButtons, then the full_start toggle.
     * opts.priority = selector of the .buttons--container button saved as full_btn_priority.
     */
    showCard: function (root, movie, opts) {
      var screen = { root: root, last: null, priority: (opts || {}).priority };
      // Start.create() tracks this.last only on row buttons that exist before complite.
      root.find('.full-start-new__buttons .selector').on('hover:focus hover:enter', function () { screen.last = this; });
      activeRoot = root;
      this.openCard(root, movie);
      groupButtons(screen);
      toggleCard(screen);
      return screen;
    },
    // Return to the Card screen (after Select, loader or Програвач): the full_start toggle again.
    backToCard: function (screen) { toggleCard(screen); },
    focused: function () { return focused; }
  };
}

module.exports = makeEnv;
module.exports.hash = lampaHash;
