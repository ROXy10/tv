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

  // --- util ---

  function doc(html) {
    return new DOMParser().parseFromString(html, 'text/html');
  }

  function toArray(list) {
    return Array.prototype.slice.call(list || []);
  }

  function text(el) {
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : '';
  }

  // Select templates and Noty insert raw HTML; "$" would also be mangled by Template's String.replace.
  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/\$/g, '&#36;');
  }

  /** Protocol-relative //host/... becomes https://host/... */
  function abs(url) {
    url = String(url || '').trim();
    return url.indexOf('//') === 0 ? 'https:' + url : url;
  }

  // --- uakino: search ---

  function seasonOf(title) {
    var m = /(\d+)\s*сезон/i.exec(title);
    return m ? parseInt(m[1], 10) : null;
  }

  function yearOf(item) {
    var rows = toArray(item.querySelectorAll('.movie-desk-item'));
    for (var i = 0; i < rows.length; i++) {
      if (text(rows[i].querySelector('.fi-label')) !== 'Рік виходу:') continue;
      var y = parseInt(text(rows[i].querySelector('.deck-value a')), 10);
      return isNaN(y) ? null : y;
    }
    return null;
  }

  /** Search page → { items: [Title], count: result cards on the page, news included }. */
  function parseSearch(html, kind) {
    var cards = toArray(doc(html).querySelectorAll('div.movie-item.short-item'));
    var items = [];
    for (var i = 0; i < cards.length; i++) {
      var link = cards[i].querySelector('a.movie-title[href]');
      if (!link) continue;
      var url = link.getAttribute('href');
      if (/\/(news|franchise)\//.test(url)) continue;
      var m = /\/(\d+)[^\/]*$/.exec(url);
      if (!m) continue;
      var title = text(cards[i].querySelector('.movie-desc .deck-title')) || text(link);
      items.push({
        source: 'uakino',
        id: parseInt(m[1], 10),
        title: title,
        year: yearOf(cards[i]),
        season: seasonOf(title),
        kind: kind,
        url: url
      });
    }
    return { items: items, count: cards.length };
  }

  // --- matching (§4.3) ---

  var HOMOGLYPHS = { a: 'а', c: 'с', e: 'е', i: 'і', o: 'о', p: 'р', x: 'х', y: 'у' };
  var CYRILLIC = /[Ѐ-ӿ]/;
  var NOT_ALNUM = /[^0-9a-zÀ-ɏЀ-ӿ]/g;

  function norm(s) {
    var words = String(s || '').toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\(?\s*\d+\s*сезон\s*\)?/g, ' ')
      .split(/\s+/);
    for (var i = 0; i < words.length; i++) {
      if (CYRILLIC.test(words[i])) {
        words[i] = words[i].replace(/[aceiopxy]/g, function (ch) { return HOMOGLYPHS[ch]; });
      }
    }
    return words.join('').replace(NOT_ALNUM, '');
  }

  function cardKind(card) {
    return card && (card.first_air_date || (card.name && !card.title)) ? 'serial' : 'movie';
  }

  function cardNames(card) {
    card = card || {};
    return [card.title || card.name || '', card.original_title || card.original_name || ''];
  }

  function cardYear(card) {
    var y = parseInt(String((card && (card.release_date || card.first_air_date)) || '').slice(0, 4), 10);
    return isNaN(y) ? null : y;
  }

  function nameScore(variant, names) {
    var best = 0;
    for (var i = 0; i < names.length; i++) {
      if (!names[i] || !variant) continue;
      if (variant === names[i]) return 3;
      if (variant.indexOf(names[i]) !== -1 || names[i].indexOf(variant) !== -1) best = 1;
    }
    return best;
  }

  function yearScore(year, cardY) {
    if (!year || !cardY) return 0;
    var d = Math.abs(year - cardY);
    return d === 0 ? 2 : d === 1 ? 1 : -1;
  }

  /** Points of a Title against the Card, best " / " variant of its name. */
  function scoreTitle(title, card) {
    var names = cardNames(card).map(norm);
    var variants = String(title.title || '').split(' / ');
    var best = 0;
    for (var i = 0; i < variants.length; i++) best = Math.max(best, nameScore(norm(variants[i]), names));
    return best + yearScore(title.year, cardYear(card));
  }

  var MENU_MAX = 20;

  /** Film ranking → { titles: top 20 by score, auto: Title when ≥ 5 points and ahead of the second, else null }. */
  function matchFilms(items, card) {
    var scored = items.map(function (t, i) { return { t: t, s: scoreTitle(t, card), i: i }; });
    scored.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    var top = scored[0];
    var auto = top && top.s >= 5 && (!scored[1] || scored[1].s < top.s) ? top.t : null;
    return { titles: scored.slice(0, MENU_MAX).map(function (x) { return x.t; }), auto: auto };
  }

  function sameName(title, names) {
    var variants = String(title.title || '').split(' / ');
    for (var i = 0; i < variants.length; i++) {
      if (nameScore(norm(variants[i]), names) === 3) return true;
    }
    return false;
  }

  /**
   * Serial Titles → { titles: Seasons by number labelled "Сезон N (рік)", auto: the only Season or null, level: 'Сезон' };
   * no Season left → all results ranked as for a film, level 'Тайтл'.
   */
  function groupSeasons(items, card) {
    var names = cardNames(card).map(norm);
    var minYear = cardYear(card) ? cardYear(card) - 1 : 0;
    var seasons = [];
    for (var i = 0; i < items.length; i++) {
      if (!sameName(items[i], names) || (items[i].year && items[i].year < minYear)) continue;
      var t = {};
      for (var k in items[i]) {
        if (items[i].hasOwnProperty(k)) t[k] = items[i][k];
      }
      t.season = t.season || 1;
      t.label = 'Сезон ' + t.season + (t.year ? ' (' + t.year + ')' : '');
      seasons.push({ t: t, i: i });
    }
    if (!seasons.length) {
      var m = matchFilms(items, card);
      return { titles: m.titles, auto: null, level: 'Тайтл' };
    }
    seasons.sort(function (a, b) { return a.t.season - b.t.season || a.i - b.i; });
    var titles = seasons.map(function (x) { return x.t; });
    return { titles: titles, auto: titles.length === 1 ? titles[0] : null, level: 'Сезон' };
  }

  function titleLabel(t) {
    return t.year ? t.title + ' (' + t.year + ')' : t.title;
  }

  function mergeTitles(a, b) {
    var seen = {};
    return a.concat(b).filter(function (t) {
      if (seen[t.url]) return false;
      seen[t.url] = true;
      return true;
    });
  }

  // --- uakino: playlist (§4.4) ---

  function studioKey(name) {
    return norm(String(name || '').replace(/\s*\([^)]*\)\s*$/, ''));
  }

  function isOriginal(name) {
    return /субтитри|оригінал/i.test(name);
  }

  function playerOf(url) {
    return /^https?:\/\/(www\.)?ashdi\.vip\//.test(url) ? 'ashdi' : '';
  }

  function voice(name, episodes) {
    return { name: name, studio: studioKey(name), player: 'ashdi', original: isOriginal(name), episodes: episodes };
  }

  // Film: .playlists-lists is empty, every li[data-file] is its own Voice.
  function filmVoices(root) {
    var lis = toArray(root.querySelectorAll('.playlists-videos li[data-file]'));
    var out = [];
    for (var i = 0; i < lis.length; i++) {
      var file = abs(lis[i].getAttribute('data-file'));
      if (!playerOf(file)) continue;
      var name = text(lis[i]) || lis[i].getAttribute('data-voice') || '';
      out.push(voice(name, [{ n: 1, title: name, file: file }]));
    }
    return out;
  }

  function episodeOf(li, i) {
    var title = text(li);
    var m = /(\d+)/.exec(title);
    return { n: m ? parseInt(m[1], 10) : i + 1, title: title, file: abs(li.getAttribute('data-file')) };
  }

  // Nested levels (0_1 → 0_1_2): the leaf's name is its ancestors' names joined with " · ".
  function leafName(lists, id) {
    var names = [];
    for (var i = 0; i < lists.length; i++) {
      var other = lists[i].getAttribute('data-id');
      if (other === id || id.indexOf(other + '_') === 0) names.push(text(lists[i]));
    }
    return names.join(' · ');
  }

  // Serial: Voices are li[data-id] of .playlists-lists, an Episode belongs to the Voice with its data-id.
  function serialVoices(root, lists) {
    var lis = toArray(root.querySelectorAll('.playlists-videos li[data-file][data-id]'));
    var out = [];
    for (var i = 0; i < lists.length; i++) {
      var id = lists[i].getAttribute('data-id');
      var episodes = [];
      for (var j = 0; j < lis.length; j++) {
        if (lis[j].getAttribute('data-id') !== id) continue;
        var ep = episodeOf(lis[j], episodes.length);
        if (playerOf(ep.file)) episodes.push(ep);
      }
      if (episodes.length) out.push(voice(leafName(lists, id), episodes));
    }
    return out;
  }

  /** playlists.php body → [Voice] with Episode.file instead of resolve; null when there is no playlist. */
  function parsePlaylist(body) {
    var data;
    try {
      data = JSON.parse(body);
    } catch (e) {
      return null;
    }
    if (!data || data.success !== true || !data.response) return null;
    var root = doc(data.response);
    var lists = toArray(root.querySelectorAll('.playlists-lists li[data-id]'));
    var voices = lists.length ? serialVoices(root, lists) : filmVoices(root);
    return voices.length ? voices : null;
  }

  // --- uakino: Title page fallback (§4.4) ---

  function otherFiles(root) {
    return toArray(root.querySelectorAll('[data-file]')).map(function (li) {
      return abs(li.getAttribute('data-file'));
    }).filter(function (file) { return file && !playerOf(file); });
  }

  /** playlists.php body → data-file URLs of players other than ashdi, which the parsers skip. */
  function otherPlayers(body) {
    var data;
    try {
      data = JSON.parse(body);
    } catch (e) {
      return [];
    }
    return data && data.response ? otherFiles(doc(data.response)) : [];
  }

  function infoValue(root, label) {
    var rows = toArray(root.querySelectorAll('.film-info .fi-item'));
    for (var i = 0; i < rows.length; i++) {
      if (text(rows[i].querySelector('.fi-label')) === label) return text(rows[i].querySelector('.fi-desc'));
    }
    return '';
  }

  /** Title page → { player, xfield, iframe, others }; see SPEC §4.4 for the order the plugin tries them in. */
  function parseTitlePage(html) {
    var root = doc(html);
    var name = infoValue(root, 'Озвучення:') || 'ashdi';
    var frames = toArray(root.querySelectorAll('iframe'));
    var iframe = [];
    var others = [];
    for (var i = 0; i < frames.length; i++) {
      var src = abs(frames[i].getAttribute('src') || frames[i].getAttribute('data-src'));
      var id = frames[i].getAttribute('id') || '';
      if (playerOf(src)) iframe.push(voice(name, [{ n: 1, title: name, file: src }]));
      // Player iframes are id="pre-<host>" (pre-ashdivip); pre-trailer is the YouTube trailer.
      else if (id.indexOf('pre-') === 0 && id !== 'pre-trailer') others.push(src);
    }
    var box = root.querySelector('.playlists-ajax[data-xfname]');
    var xfname = box ? box.getAttribute('data-xfname') : '';
    var prepared = root.querySelector('.playlists-player');
    // Through parsePlaylist itself, so the page follows every playlist layout it knows.
    var player = prepared ? parsePlaylist(JSON.stringify({ success: true, response: prepared.outerHTML })) : null;
    return {
      player: player,
      xfield: !player && xfname && xfname !== 'playlist' ? xfname : null,
      iframe: iframe.length ? iframe : null,
      others: prepared ? others.concat(otherFiles(prepared)) : others
    };
  }

  // --- menu (§4.7) ---

  /** Ukrainian Voices first, then original / subtitles, each group in source order. */
  function orderVoices(voices) {
    return voices.filter(function (v) { return !v.original; })
      .concat(voices.filter(function (v) { return v.original; }));
  }

  function voiceLabel(v) {
    return v.original ? v.name + ' · оригінал / субтитри' : v.name;
  }

  // --- saved Card choice: uak_choices = { '<movie|tv>_<id>': { source, studio, player, t } } ---

  var CHOICES_MAX = 200;

  // TMDB ids of films and serials overlap.
  function choiceKey(card) {
    return (cardKind(card) === 'movie' ? 'movie' : 'tv') + '_' + card.id;
  }

  /** Storage value (object, JSON string or junk) → choices object. */
  function readChoices(raw) {
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw);
      } catch (e) {
        return {};
      }
    }
    return raw && typeof raw === 'object' && !(raw instanceof Array) ? raw : {};
  }

  /** New choices with key = value; over CHOICES_MAX the entry with the smallest t goes. Input is not mutated. */
  function saveChoice(choices, key, value) {
    var out = {};
    var keys = [];
    for (var k in choices) {
      if (Object.prototype.hasOwnProperty.call(choices, k) && k !== key) {
        out[k] = choices[k];
        keys.push(k);
      }
    }
    out[key] = value;
    keys.sort(function (a, b) { return ((out[a] && out[a].t) || 0) - ((out[b] && out[b].t) || 0); });
    for (var i = 0; i < keys.length - (CHOICES_MAX - 1); i++) delete out[keys[i]];
    return out;
  }

  /** Index of the Voice to highlight: same studio + player, else same studio; -1 if none. Source is not compared. */
  function pickVoice(voices, choice) {
    if (!choice || !choice.studio) return -1;
    var studio = -1;
    for (var i = 0; i < voices.length; i++) {
      if (voices[i].studio !== choice.studio) continue;
      if (voices[i].player === choice.player) return i;
      if (studio < 0) studio = i;
    }
    return studio;
  }

  // --- progress (§4.8) ---

  /** Port of Lampa Utils.hash: Java String.hashCode, abs, as a string; '' → 0 (Timeline ignores it). */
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

  /**
   * Timeline hash as in Lampa core: { season, episode, name } for an Episode, { name } (original title) for a film.
   * hash defaults to lampaHash; the plugin passes Lampa.Utils.hash.
   */
  function progressHash(p, hash) {
    hash = hash || lampaHash;
    // Without ':' season 11 episode 2 and season 1 episode 12 collide.
    return hash(p.season ? [p.season, p.season > 10 ? ':' : '', p.episode, p.name].join('') : p.name);
  }

  /** progressHash input for an Episode of a Title; Title.progressName (AniHub non-Season Title) replaces the Card name. */
  function progressOf(card, title, ep) {
    card = card || {};
    title = title || {};
    if (cardKind(card) === 'movie') return { name: card.original_title };
    return { season: title.season || 1, episode: ep.n, name: title.progressName || card.original_name || card.original_title };
  }

  // --- players (§4.8) ---

  /** "[1080p]u1,[720p]u2" → { url: highest, quality: map }; a plain URL → { url }. */
  function quality(file) {
    if (file.charAt(0) !== '[') return { url: file };
    var map = {};
    var best = null;
    var re = /\[([^\]]+)\]([^,\[]+)/g;
    var m;
    while ((m = re.exec(file))) {
      var url = m[2].trim();
      var label = m[1].trim();
      map[label] = url;
      if (!best || (parseInt(label, 10) || 0) > (parseInt(best, 10) || 0)) best = label;
    }
    return best ? { url: map[best], quality: map } : { url: file };
  }

  /** ashdi page → { url, quality? }, { encoded: true } for "#2…", or null when there is no file (geo stub). */
  function extractAshdiFile(html) {
    var m = /(?:^|[^\w$])file\s*:\s*['"]([^'"]+)['"]/.exec(html);
    if (!m) return null;
    if (m[1].indexOf('#2') === 0) return { encoded: true };
    return quality(m[1]);
  }

  // --- host and messages ---

  /** uak_host value → "https://host" without trailing slash; empty or unset → default. */
  function hostOf(value) {
    var v = String(value || '').trim();
    if (!v || v === 'undefined') return DEFAULT_HOST;
    if (!/^https?:\/\//.test(v)) v = 'https://' + v;
    return v.replace(/\/+$/, '');
  }

  function rewriteHost(url, host) {
    return String(url).replace(/^https?:\/\/(?:[a-z0-9-]+\.)*uakino\.[a-z]+(?=[\/?#]|$)/i, host);
  }

  var CODE_TEXT = {
    notfound: 'нічого не знайдено',
    playlist: 'плейлист не отримано',
    nofile: 'посилання на відео не знайдено',
    encoded: 'посилання закодоване (#2) — потрібен декодер'
  };

  /** Noty text (without the "UAKino:" prefix) for an error { code } or { status, site }. */
  function errorText(e) {
    e = e || {};
    if (e.code && CODE_TEXT[e.code]) return CODE_TEXT[e.code];
    if (e.status === 403 && e.site === 'uakino') return 'сайт заблокував запит (Cloudflare)';
    if (e.status > 0) return 'сторінка / плеєр не відкрився (HTTP ' + e.status + ')';
    return 'сторінка / плеєр не відкрився';
  }

  var api = {
    DEFAULT_HOST: DEFAULT_HOST,
    REQUEST_TIMEOUT: REQUEST_TIMEOUT,
    KEYS: KEYS,
    ERR_TOO_LARGE: ERR_TOO_LARGE,
    buildRequest: buildRequest,
    classifyError: classifyError,
    bodyError: bodyError,
    abs: abs,
    escapeHtml: escapeHtml,
    parseSearch: parseSearch,
    norm: norm,
    cardKind: cardKind,
    cardNames: cardNames,
    scoreTitle: scoreTitle,
    matchFilms: matchFilms,
    groupSeasons: groupSeasons,
    titleLabel: titleLabel,
    mergeTitles: mergeTitles,
    studioKey: studioKey,
    parsePlaylist: parsePlaylist,
    parseTitlePage: parseTitlePage,
    otherPlayers: otherPlayers,
    orderVoices: orderVoices,
    voiceLabel: voiceLabel,
    choiceKey: choiceKey,
    readChoices: readChoices,
    saveChoice: saveChoice,
    pickVoice: pickVoice,
    lampaHash: lampaHash,
    progressHash: progressHash,
    progressOf: progressOf,
    quality: quality,
    extractAshdiFile: extractAshdiFile,
    hostOf: hostOf,
    rewriteHost: rewriteHost,
    errorText: errorText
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

    // --- task: one loader-wrapped step of the flow ---

    var activeTask = null;

    /** Network for Sources: callbacks of a cancelled task are dropped, so its later steps never run. */
    function srcRequest(url, opts, ok, err) {
      var task = activeTask;
      function live() { return !task || task.live; }
      var net = request(url, opts, function (body) {
        if (!live()) return;
        try {
          ok(body);
        } catch (ex) {
          log('parse failed', url, ex && ex.message);
          err({ status: 0, message: String(ex && ex.message) });
        }
      }, function (e) {
        if (live()) err(e);
      });
      if (task) task.nets.push(net);
      return net;
    }

    /**
     * Runs work(ok, err) under Lampa.Loading; ok/err close the loader once, err shows a Noty and goes back to the menu.
     * Cancel clears the task's requests and returns to the current menu level (or the Card screen).
     */
    function runTask(menu, work, ok) {
      var task = { live: true, nets: [] };
      function finish() {
        task.live = false;
        if (activeTask === task) activeTask = null;
        Lampa.Loading.stop();
      }
      activeTask = task;
      Lampa.Loading.start(function () {
        if (!task.live) return;
        log('cancel');
        finish();
        for (var i = 0; i < task.nets.length; i++) task.nets[i].clear();
        menu.reshow();
      });
      work(function () {
        if (!task.live) return;
        finish();
        ok.apply(null, arguments);
      }, function (e) {
        if (!task.live) return;
        finish();
        log('failed', e && e.status, e && (e.code || e.message));
        noty(core.errorText(e));
        menu.reshow();
      });
    }

    // --- menu: own level stack, since Select hides itself before onSelect ---

    function makeMenu(back, sourceName) {
      var stack = [];
      function show(level) {
        Lampa.Select.show({
          title: sourceName + ' — ' + level.name,
          items: level.items,
          onSelect: function (item) { level.select(item); },
          // Core Select has no Timeline support; Timeline.update refreshes the bar by data-hash.
          onDraw: function ($item, item) {
            if (item.timeline) $item.append(Lampa.Timeline.render(item.timeline));
          },
          onBack: function () {
            stack.pop();
            menu.reshow();
          }
        });
      }
      var menu = {
        /** level = { name, items: [{ title, selected?, timeline? }], select(item) }; items' titles must be HTML-escaped. */
        push: function (level) {
          stack.push(level);
          show(level);
        },
        reshow: function () {
          if (stack.length) show(stack[stack.length - 1]);
          else Lampa.Controller.toggle(back);
        }
      };
      return menu;
    }

    // Launched from the "Смотреть" list the controller is the closed select; that and 'loading' mean the card buttons.
    function returnController() {
      var c = Lampa.Controller.enabled();
      var name = c && c.name;
      return !name || name === 'select' || name === 'loading' ? 'full_start' : name;
    }

    // --- players ---

    function uakHost() {
      return core.hostOf(Lampa.Storage.field(KEYS.host));
    }

    var players = {
      ashdi: function (url, referer, ok, err) {
        srcRequest(url, { referer: referer }, function (html) {
          var r = core.extractAshdiFile(html);
          if (!r) return err({ code: 'nofile' });
          if (r.encoded) return err({ code: 'encoded' });
          ok(r);
        }, function (e) {
          e.site = 'ashdi';
          err(e);
        });
      }
    };

    // --- sources (SPEC §3): search(card, ok(titles, auto, level), err), open(title, ok(voices), err) ---

    var SEARCH_PAGE_SIZE = 10;
    var ACCEPT_LANGUAGE = 'uk,en;q=0.8';

    function makeUakino() {
      function uakErr(err) {
        return function (e) {
          e.site = 'uakino';
          err(e);
        };
      }

      function searchPage(q, kind, ok, err) {
        var host = uakHost();
        var post = 'do=search&subaction=search&story=' + encodeURIComponent(q.story) +
          (q.page > 1 ? '&from_page=' + q.page : '');
        srcRequest(host + '/index.php?do=search', { post: post, origin: host }, function (html) {
          var r = core.parseSearch(html, kind);
          for (var i = 0; i < r.items.length; i++) r.items[i].url = core.rewriteHost(r.items[i].url, host);
          ok(r);
        }, uakErr(err));
      }

      // Sequential: uk name → original → page 2 of full pages; a film stops at the first auto-select.
      function search(card, ok, err) {
        var kind = core.cardKind(card);
        var names = core.cardNames(card);
        var queries = [];
        if (names[0]) queries.push({ story: names[0], page: 1 });
        if (names[1] && core.norm(names[1]) !== core.norm(names[0])) queries.push({ story: names[1], page: 1 });
        var found = [];
        var next = 0;

        function done() {
          var m = kind === 'movie' ? core.matchFilms(found, card) : core.groupSeasons(found, card);
          ok(m.titles, m.auto, m.level);
        }

        function step() {
          if (next >= queries.length) return done();
          var q = queries[next++];
          searchPage(q, kind, function (r) {
            found = core.mergeTitles(found, r.items);
            if (q.page === 1 && r.count >= SEARCH_PAGE_SIZE) queries.push({ story: q.story, page: 2 });
            if (kind === 'movie' && core.matchFilms(found, card).auto) return done();
            step();
          }, function (e) {
            if (found.length) done();
            else err(e);
          });
        }

        step();
      }

      function episode(ep, referer) {
        return {
          n: ep.n,
          title: ep.title,
          resolve: function (ok, err) { players.ashdi(ep.file, referer, ok, err); }
        };
      }

      function logOthers(urls) {
        for (var i = 0; i < urls.length; i++) log('skipped: player not supported', urls[i]);
      }

      // playlists.php → on failure the Title page: player on it → xfield from data-xfname → ashdi iframe (§4.4).
      function open(title, ok, err) {
        var host = uakHost();
        var page = core.rewriteHost(title.url, host);

        function done(voices) {
          for (var i = 0; i < voices.length; i++) {
            voices[i].episodes = voices[i].episodes.map(function (ep) { return episode(ep, host + '/'); });
          }
          ok(voices);
        }

        function noPlaylist() {
          err({ code: 'playlist' });
        }

        function playlist(xfield, fail) {
          var url = host + '/engine/ajax/playlists.php?news_id=' + title.id + '&xfield=' + encodeURIComponent(xfield) +
            '&time=' + new Date().getTime();
          srcRequest(url, { ajax: true, referer: page }, function (body) {
            logOthers(core.otherPlayers(body));
            var voices = core.parsePlaylist(body);
            if (voices) done(voices);
            else fail();
          }, function () { fail(); });
        }

        function titlePage() {
          log('playlist empty, trying the Title page', page);
          // Without Accept-Language Cloudflare answers Title pages with a challenge (403).
          srcRequest(page, { referer: host + '/', headers: { 'Accept-Language': ACCEPT_LANGUAGE } }, function (html) {
            var p = core.parseTitlePage(html);
            logOthers(p.others);
            if (p.player) return done(p.player);
            if (p.xfield) return playlist(p.xfield, function () { return p.iframe ? done(p.iframe) : noPlaylist(); });
            if (p.iframe) return done(p.iframe);
            noPlaylist();
          }, function (e) {
            log('Title page failed', e.status);
            noPlaylist();
          });
        }

        playlist('playlist', titlePage);
      }

      return { id: 'uakino', name: 'UAKino', search: search, open: open };
    }

    var SOURCES = { uakino: makeUakino() };

    // --- saved Card choice (§4.7) ---

    // Not registered via addParam, so Storage.field would return 'undefined'.
    function choices() {
      return core.readChoices(Lampa.Storage.get(KEYS.choices, ''));
    }

    function savedChoice(card) {
      return choices()[core.choiceKey(card)];
    }

    function saveChoice(ctx, voice) {
      var value = { source: ctx.source.id, studio: voice.studio, player: voice.player, t: new Date().getTime() };
      Lampa.Storage.set(KEYS.choices, core.saveChoice(choices(), core.choiceKey(ctx.card), value));
    }

    // --- flow ---

    // The Programme reads time to resume and calls handler to save; Lampa's own hash so marks match the core's.
    function timeline(ctx, ep) {
      return Lampa.Timeline.view(core.progressHash(core.progressOf(ctx.card, ctx.title, ep), Lampa.Utils.hash));
    }

    // The Programme plays a playlist item as is, so each item carries its own title, card and timeline.
    function playItem(ctx, ep) {
      var card = ctx.card;
      return { title: (card.title || card.name || '') + ' — ' + ep.title, card: card, timeline: timeline(ctx, ep) };
    }

    function setStream(item, r) {
      item.url = r.url;
      if (r.quality) item.quality = r.quality;
    }

    // Lampa ignores every later lazy item until call() runs, so it runs on failure too.
    function lazyUrl(item, ep) {
      return function (call) {
        ep.resolve(function (r) {
          setStream(item, r);
          call();
        }, function (e) {
          log('lazy resolve failed', ep.title, e && (e.code || e.status));
          item.url = '';
          call();
        });
      };
    }

    function playEpisode(ctx, voice, ep) {
      runTask(ctx.menu, function (ok, err) { ep.resolve(ok, err); }, function (r) {
        var data = playItem(ctx, ep);
        setStream(data, r);
        // The external Programme sees only data.playlist (string urls), the built-in one also Player.playlist.
        var list = voice.episodes.length > 1 ? voice.episodes.map(function (e) {
          var item = playItem(ctx, e);
          if (e === ep) setStream(item, r);
          else item.url = lazyUrl(item, e);
          return item;
        }) : null;
        if (list) data.playlist = list;
        log('play', r.url);
        saveChoice(ctx, voice);
        Lampa.Player.play(data);
        if (list) Lampa.Player.playlist(list);
      });
    }

    // A film Voice has one Episode and plays at once.
    function chooseVoice(ctx, voice) {
      if (voice.episodes.length === 1) return playEpisode(ctx, voice, voice.episodes[0]);
      ctx.menu.push({
        name: 'Серія',
        items: voice.episodes.map(function (ep) {
          return { title: core.escapeHtml(ep.title), ep: ep, timeline: timeline(ctx, ep) };
        }),
        select: function (item) { playEpisode(ctx, voice, item.ep); }
      });
    }

    function openTitle(ctx, title) {
      runTask(ctx.menu, function (ok, err) { ctx.source.open(title, ok, err); }, function (voices) {
        ctx.title = title;
        voices = core.orderVoices(voices);
        if (voices.length === 1) return chooseVoice(ctx, voices[0]);
        // Highlight only: Select focuses the first .selected item, the user still picks.
        var last = core.pickVoice(voices, savedChoice(ctx.card));
        ctx.menu.push({
          name: 'Озвучка',
          items: voices.map(function (v, i) {
            return { title: core.escapeHtml(core.voiceLabel(v)), voice: v, selected: i === last };
          }),
          select: function (item) { chooseVoice(ctx, item.voice); }
        });
      });
    }

    function openCard(card) {
      card = card || {};
      var source = SOURCES.uakino;
      var ctx = { card: card, source: source, menu: makeMenu(returnController(), source.name) };
      log('open', card.id, card.title || card.name, netMode());
      runTask(ctx.menu, function (ok, err) { source.search(card, ok, err); }, function (titles, auto, level) {
        if (!titles.length) {
          noty(core.errorText({ code: 'notfound' }));
          return ctx.menu.reshow();
        }
        if (auto) return openTitle(ctx, auto);
        ctx.menu.push({
          name: level || 'Тайтл',
          items: titles.map(function (t) { return { title: core.escapeHtml(t.label || core.titleLabel(t)), item: t }; }),
          select: function (it) { openTitle(ctx, it.item); }
        });
      });
    }

    // --- init ---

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
