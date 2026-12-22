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
    },
    remove: function (type, fn) {
      var list = listeners[type] || [];
      if (list.indexOf(fn) !== -1) list.splice(list.indexOf(fn), 1);
    },
    count: function (type) { return (listeners[type] || []).length; }
  };
}

// Stand-in for Lampa's geometric Navigator: left/right within a row, up/down to the row above / below.
var GRID_COLS = 4;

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
  // Core params.js defaults; the plugin's own come from addParam.
  var defaults = { player: 'inner', playlist_next: true };
  // Controlled clock: env.setTimeout fires only from tick(), env.Date reads EPOCH + the ticked time.
  var EPOCH = Date.UTC(2026, 11, 22, 12, 0, 0);
  var timers = [];
  // opts.at = ms on env.Date's clock at start, e.g. another env's now() to continue its time after a reload.
  var now = opts.at ? opts.at - EPOCH : 0;
  var timerSeq = 0;
  var calls = { noty: [], components: [], params: [], net: [], rating: [], master: [], log: [], loading: [], toggle: [], select: [], play: [], playlist: [], focus: [], reload: 0 };
  var responses = [];
  // Voice rating requests log to calls.rating and answer from their own queue, so flows that ignore the rating keep theirs.
  var ratings = [];
  var RATING_URL = /voice_statsr\.php|dub-ratings/;
  var NO_RATING = { err: [{ status: 404, message: 'request error: no rating in this test' }] };
  // HLS master requests (quality pick) likewise: none queued → 404, so the master plays as is.
  var masters = [];
  var MASTER_URL = /\.m3u8(\?|$)/;
  var NO_MASTER = { err: [{ status: 404, message: 'request error: no master in this test' }] };
  var held = null;
  var controller = opts.controller || 'full_start';
  var cancel = null;
  var focused = null;
  var activeRoot = null;
  var controllers = {};
  var collection = [];
  var components = {};
  // The Card screen is the activity below everything the plugin pushes.
  var activities = [{ component: 'full', activity: { render: function () { return activeRoot; } } }];
  var views = Object.assign({}, opts.views);
  calls.activity = [];
  calls.navigator = [];
  // Scroll.update targets: { el, center }.
  calls.scroll = [];

  // Core Scroll: .scroll > .scroll__content > .scroll__body; update() records where it would scroll to.
  function Scroll(params) {
    var html = $('<div class="scroll"><div class="scroll__content"><div class="scroll__body"></div></div></div>');
    var body = html.find('.scroll__body');
    this.params = function () { return params || {}; };
    this.minus = function () { html.addClass('layer--wheight'); };
    this.append = function (object) { body.append(object); };
    this.body = function (js) { return js ? body[0] : body; };
    this.render = function (js) { return js ? html[0] : html; };
    this.update = function (el, center) { calls.scroll.push({ el: el && el.jquery ? el[0] : el, center: !!center }); };
    this.destroy = function () { html.remove(); };
  }

  function Reguest() {
    var live = true;
    var self = this;
    this.clear = function () { live = false; };
    ['native', 'silent'].forEach(function (method) {
      self[method] = function (url, ok, err, post, params) {
        var kind = RATING_URL.test(url) ? 'rating' : MASTER_URL.test(url) ? 'master' : 'net';
        calls[kind].push({ method: method, url: url, post: post, params: params });
        var r = kind === 'rating' ? ratings.shift() || NO_RATING : kind === 'master' ? masters.shift() || NO_MASTER : responses.shift();
        function fire() {
          if (!live || !r || r.never) return;
          if ('err' in r) err.apply(null, r.err);
          else ok(r.ok);
        }
        if (held) held.push(fire);
        else fire();
      };
    });
  }

  // Core Controller.focus: hover:focus on the element, which becomes the one OK acts on.
  function focus(el) {
    if (!el) return;
    focused = el;
    $(el).trigger('hover:focus');
  }

  // Core ActivitySlide: create() → render(true) into the slide → start() with a default 'content' controller.
  function pushActivity(object) {
    var Comp = components[object.component];
    var comp = new Comp(object);
    var slide = $('<div class="activity"><div class="activity__body"></div></div>');
    comp.create();
    slide.find('.activity__body').append(comp.render(true));
    $('body').append(slide);
    object.activity = { component: comp, render: function () { return slide; } };
    activities.push(object);
    startActivity(object);
  }

  function startActivity(object) {
    Lampa.Controller.add('content', { back: function () { Lampa.Activity.backward(); } });
    Lampa.Controller.toggle('content');
    object.activity.component.start();
  }

  function destroyActivity(object) {
    object.activity.component.destroy();
    object.activity.render().remove();
  }

  // Selectors sharing a parent form a row; a *__grid parent wraps every GRID_COLS.
  function rows() {
    var out = [];
    var prev = null;
    collection.forEach(function (el) {
      var p = el.parentNode;
      var row = out[out.length - 1];
      if (p !== prev || (/__grid\b/.test(p.className) && row.length === GRID_COLS)) out.push(row = []);
      prev = p;
      row.push(el);
    });
    return out;
  }

  function target(dir) {
    var r = rows();
    for (var y = 0; y < r.length; y++) {
      var x = r[y].indexOf(focused);
      if (x < 0) continue;
      if (dir === 'left') return r[y][x - 1];
      if (dir === 'right') return r[y][x + 1];
      var row = r[y + (dir === 'up' ? -1 : 1)];
      return row && row[Math.min(x, row.length - 1)];
    }
  }

  var Navigator = {
    canmove: function (dir) { return !!target(dir); },
    move: function (dir) {
      calls.navigator.push(dir);
      var t = target(dir);
      if (t) focus(t);
    },
    focus: focus
  };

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
      enabled: function () { return { name: controller, controller: controllers[controller] }; },
      toggle: function (n) {
        controller = n;
        calls.toggle.push(n);
        if (controllers[n] && controllers[n].toggle) controllers[n].toggle();
      },
      add: function (n, c) { controllers[n] = c; },
      clear: function () { collection = []; focused = null; },
      // Core clearSelects: a new collection drops the focus until collectionFocus.
      collectionSet: function (html) {
        collection = $(html).find('.selector').toArray();
        focused = null;
      },
      // Core skips an invisible target; jsdom has no layout, so every element counts as visible.
      collectionFocus: function (target, html) {
        target = target && target.jquery ? target[0] : target;
        if (!target && html) target = $(html).find('.selector').not('.hide')[0];
        focused = target;
        calls.focus.push(target);
        if (target) $(target).trigger('hover:focus');
      }
    },
    Component: { add: function (n, c) { components[n] = c; } },
    Activity: {
      push: function (object) {
        calls.activity.push({ type: 'push', object: object });
        pushActivity(object);
      },
      replace: function (r) {
        var cur = activities.pop();
        destroyActivity(cur);
        var object = Object.assign({}, cur, r);
        delete object.activity;
        calls.activity.push({ type: 'replace', object: object });
        pushActivity(object);
      },
      backward: function () {
        calls.activity.push({ type: 'backward' });
        if (activities.length === 1) return;
        destroyActivity(activities.pop());
        if (activities.length > 1) startActivity(activities[activities.length - 1]);
        else Lampa.Controller.toggle('full_start');
      },
      active: function () { return activities[activities.length - 1]; }
    },
    Api: { img: function (path, size) { return 'https://image.tmdb.test/t/p/' + (size || 'w200') + path; } },
    Select: { show: function (o) { controller = 'select'; calls.select.push(o); } },
    Player: {
      play: function (d) { calls.play.push(d); },
      playlist: function (p) { calls.playlist.push(p); }
    },
    // opts.views = { <hash>: { percent, time, duration } } stands in for Storage 'file_view'.
    Timeline: {
      listener: subscribe(),
      view: function (hash) {
        var v = views[hash] || {};
        return { hash: hash, percent: v.percent || 0, time: v.time || 0, duration: v.duration || 0, handler: function (percent, time, duration) {
          Lampa.Timeline.update({ hash: hash, percent: percent, time: time, duration: duration });
        } };
      },
      // As core: store, redraw every bar with the hash, then tell the listener.
      update: function (params) {
        var road = { percent: params.percent, time: params.time || 0, duration: params.duration || 0 };
        views[params.hash] = road;
        var line = $('.time-line[data-hash="' + params.hash + '"]').toggleClass('hide', !params.percent);
        line.children().css({ width: params.percent + '%' });
        Lampa.Timeline.listener.send('update', { data: { hash: params.hash, road: road } });
      },
      render: function (view) {
        return $('<div class="time-line" data-hash="' + view.hash + '"><div style="width:' + view.percent + '%"></div></div>');
      }
    },
    Utils: { hash: lampaHash },
    Scroll: Scroll,
    Reguest: Reguest
  };

  var env = {
    Lampa: Lampa,
    $: $,
    Navigator: Navigator,
    appready: opts.appready !== false,
    setTimeout: function (fn, ms) {
      timers.push({ id: ++timerSeq, at: now + (ms || 0), fn: fn });
      return timerSeq;
    },
    clearTimeout: function (id) {
      timers = timers.filter(function (t) { return t.id !== id; });
    },
    console: { log: function () { calls.log.push(Array.prototype.slice.call(arguments)); } },
    // opts.script = src of the plugin's own <script>; none = Lampa ran its cached copy.
    document: { currentScript: opts.script ? { src: opts.script } : null },
    location: { reload: function () { calls.reload++; } },
    // A constructor returning an object makes `new env.Date()` that object.
    Date: function () { return new Date(EPOCH + now); }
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
    // Answer of the next Voice rating request; none queued → 404. { never: true } stays silent like a hung request.
    rate: function (r) { ratings.push(r); },
    // Answer of the next HLS master request; none queued → 404.
    master: function (r) { masters.push(r); },
    // Requests made after hold() answer only on release(), like a slow network.
    hold: function () { held = []; },
    release: function () {
      var list = held || [];
      held = null;
      list.forEach(function (fire) { fire(); });
    },
    cancelLoading: function () { cancel(); },
    lastSelect: function () { return calls.select[calls.select.length - 1]; },
    // Root of the active activity the plugin pushed, or null on the Card screen.
    screen: function () {
      return activities.length > 1 ? activities[activities.length - 1].activity.render() : null;
    },
    activeComponent: function () { return activities[activities.length - 1].component; },
    // A remote key on the active controller; OK without an own enter handler fires hover:enter like core.
    key: function (name) {
      var c = controllers[controller] || {};
      if (name === 'enter' && !c.enter) return focused && $(focused).trigger('hover:enter');
      if (typeof c[name] === 'function') c[name]();
    },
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
    // Advances the clock by ms, firing due timers in time order, including ones they set.
    tick: function (ms) {
      var end = now + ms;
      for (;;) {
        var due = timers.filter(function (t) { return t.at <= end; }).sort(function (a, b) { return a.at - b.at || a.id - b.id; })[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        now = due.at;
        due.fn();
      }
      now = end;
    },
    timers: function () { return timers.length; },
    now: function () { return EPOCH + now; },
    // As core android.js timeCall after the external Програвач closes: the handler of the last play's timeline.
    returnFromPlayer: function (percent) {
      var data = calls.play[calls.play.length - 1];
      data.timeline.handler(percent, percent * 30, 3000);
    },
    focused: function () { return focused; }
  };
}

module.exports = makeEnv;
module.exports.hash = lampaHash;
