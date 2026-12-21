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
