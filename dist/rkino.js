/* RKino: pure functions (no Lampa.*). ES5 only. */
var UAKCore = (function () {
  'use strict';

  // --- config ---

  var DEFAULT_HOST = 'https://uakino.best';
  var REQUEST_TIMEOUT = 20000;
  var KEYS = {
    host: 'uak_host',
    anihub: 'uak_anihub',
    debug: 'uak_debug',
    bestQuality: 'uak_best_quality',
    devProxy: 'uak_dev_proxy',
    choices: 'uak_choices',
    update: 'uak_update'
  };
  var PROXY_HEADER_PREFIX = 'X-Uak-H-';
  // Menu level names (§4.7).
  // Сезон and Франшиза results are the Series screen's tabs; Тайтл is a menu to pick from.
  var LEVEL = { title: 'Тайтл', season: 'Сезон', franchise: 'Франшиза', voice: 'Озвучка', episode: 'Серія' };

  // --- objects ---

  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  /** Copies src's own properties onto out, keys prefixed; returns out. */
  function copyOwn(out, src, prefix) {
    for (var k in src) {
      if (own(src, k)) out[(prefix || '') + k] = src[k];
    }
    return out;
  }

  // --- net ---

  function hasHeader(headers, name) {
    var low = name.toLowerCase();
    for (var k in headers) {
      if (own(headers, k) && k.toLowerCase() === low) return true;
    }
    return false;
  }

  function proxyUrl(proxy, url) {
    var base = proxy.charAt(proxy.length - 1) === '/' ? proxy : proxy + '/';
    return base + '?url=' + encodeURIComponent(url);
  }

  /** Turns request() opts into Lampa.Reguest arguments; proxy is the dev proxy address or ''. */
  function buildRequest(url, opts, proxy) {
    opts = opts || {};
    var headers = copyOwn({}, opts.headers);
    if (opts.referer) headers['Referer'] = opts.referer;
    if (opts.origin) headers['Origin'] = opts.origin;
    if (opts.ajax) headers['X-Requested-With'] = 'XMLHttpRequest';
    if (opts.post && !hasHeader(headers, 'Content-Type')) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    if (proxy) {
      url = proxyUrl(proxy, url);
      headers = copyOwn({}, headers, PROXY_HEADER_PREFIX);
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

  /** JSON.parse that gives null for a body that is not JSON. */
  function parseJson(s) {
    try {
      return JSON.parse(s);
    } catch (e) {
      return null;
    }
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

  /** norm, keeping word breaks as single spaces. */
  function normWords(s) {
    var words = String(s || '').toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\(?\s*\d+\s*сезон\s*\)?/g, ' ')
      .split(/\s+/);
    for (var i = 0; i < words.length; i++) {
      if (CYRILLIC.test(words[i])) {
        words[i] = words[i].replace(/[aceiopxy]/g, function (ch) { return HOMOGLYPHS[ch]; });
      }
    }
    return words.join(' ').replace(NOT_ALNUM, ' ').replace(/\s+/g, ' ').replace(/^ | $/g, '');
  }

  function norm(s) {
    return normWords(s).replace(/ /g, '');
  }

  function cardKind(card) {
    return card && (card.first_air_date || (card.name && !card.title)) ? 'serial' : 'movie';
  }

  function cardNames(card) {
    card = card || {};
    return [card.title || card.name || '', card.original_title || card.original_name || ''];
  }

  /** uak_alt: names another Source gave the Card (Lampa in Russian has no uk name), minus its own; unique. */
  function altNames(card) {
    var seen = {};
    cardNames(card).forEach(function (n) { seen[norm(n)] = true; });
    return ((card && card.uak_alt) || []).filter(function (n) {
      var k = norm(n);
      if (!k || seen[k]) return false;
      seen[k] = true;
      return true;
    });
  }

  function searchNames(card) {
    return cardNames(card).concat(altNames(card));
  }

  /** Card copy carrying a Title's names into the other Source's search. */
  function withAltNames(card, title) {
    var c = copyOwn({}, card);
    c.uak_alt = (title && title.names) || [];
    return c;
  }

  function cardYear(card) {
    var y = parseInt(String((card && (card.release_date || card.first_air_date)) || '').slice(0, 4), 10);
    return isNaN(y) ? null : y;
  }

  var TRANSLIT = {
    а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
    ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', ы: 'y', э: 'e', ъ: ''
  };

  /** A normalized name spelled in Latin with the usual spelling differences folded («Локі» = «Loki», «Шерлок» = «Sherlock»). */
  function latin(s) {
    return s.replace(/[а-яєіїґ]/g, function (ch) { return own(TRANSLIT, ch) ? TRANSLIT[ch] : ch; })
      .replace(/ck|c|q/g, 'k').replace(/y/g, 'i').replace(/w/g, 'v').replace(/x/g, 'ks')
      .replace(/(.)\1+/g, '$1');
  }

  function nameScore(variant, names) {
    var best = 0;
    for (var i = 0; i < names.length; i++) {
      if (!names[i] || !variant) continue;
      // A Card without a uk TMDB name keeps its Latin one, while uakino writes it in Cyrillic.
      if (variant === names[i] || latin(variant) === latin(names[i])) return 3;
      if (variant.indexOf(names[i]) !== -1 || names[i].indexOf(variant) !== -1) best = 1;
    }
    return best;
  }

  function yearScore(year, cardY) {
    if (!year || !cardY) return 0;
    var d = Math.abs(year - cardY);
    return d === 0 ? 2 : d === 1 ? 1 : -1;
  }

  /** Best nameScore among name variants against the normalized Card names. */
  function bestName(variants, names) {
    var best = 0;
    for (var i = 0; i < variants.length; i++) best = Math.max(best, nameScore(norm(variants[i]), names));
    return best;
  }

  function titleVariants(title) {
    return String(title.title || '').split(' / ');
  }

  /** Points of a Title against the Card, best " / " variant of its name. */
  function scoreTitle(title, card) {
    return bestName(titleVariants(title), searchNames(card).map(norm)) + yearScore(title.year, cardYear(card));
  }

  var MENU_MAX = 20;

  /** Auto-select rule (§4.3): the top of [{ t, s }] sorted by s desc when ≥ 5 points and strictly ahead of the second. */
  function autoPick(ranked) {
    var top = ranked[0];
    return top && top.s >= 5 && (!ranked[1] || ranked[1].s < top.s) ? top.t : null;
  }

  /** Film ranking → { titles: top 20 by score, auto: autoPick or null }. */
  function matchFilms(items, card) {
    var scored = items.map(function (t, i) { return { t: t, s: scoreTitle(t, card), i: i }; });
    scored.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    return { titles: scored.slice(0, MENU_MAX).map(function (x) { return x.t; }), auto: autoPick(scored) };
  }

  function sameName(title, names) {
    return bestName(titleVariants(title), names) === 3;
  }

  /**
   * Serial Titles → { titles: Seasons by number labelled "Сезон N (рік)", auto: the only Season or null, level: Сезон };
   * no Season left → all results ranked as for a film, level Тайтл.
   */
  /** The normalized " / " variant of a Title holding one of the names as whole words, else ''. */
  function wordMatch(title, words) {
    var variants = titleVariants(title);
    for (var i = 0; i < variants.length; i++) {
      var v = normWords(variants[i]);
      for (var j = 0; j < words.length; j++) {
        if (words[j] && (' ' + v + ' ').indexOf(' ' + words[j] + ' ') !== -1) return v;
      }
    }
    return '';
  }

  function collectSeasons(items, minYear, keep) {
    var seasons = [];
    for (var i = 0; i < items.length; i++) {
      if ((items[i].year && items[i].year < minYear) || !keep(items[i])) continue;
      var t = copyOwn({}, items[i]);
      t.season = t.season || 1;
      t.label = seasonLabel(t) + (t.year ? ' (' + t.year + ')' : '');
      seasons.push({ t: t, i: i });
    }
    return seasons;
  }

  function groupSeasons(items, card) {
    var names = searchNames(card).map(norm);
    var minYear = cardYear(card) ? cardYear(card) - 1 : 0;
    var seasons = collectSeasons(items, minYear, function (t) { return sameName(t, names); });
    if (!seasons.length) {
      // uakino's fuller name («Джек Річер» for «Річер»); several such names are spin-offs, so ambiguous.
      var words = searchNames(card).map(normWords);
      var bases = {};
      var loose = collectSeasons(items, minYear, function (t) {
        var v = wordMatch(t, words);
        if (v) bases[v] = true;
        return !!v;
      });
      if (Object.keys(bases).length === 1) seasons = loose;
    }
    if (!seasons.length) {
      var m = matchFilms(items, card);
      return { titles: m.titles, auto: null, level: LEVEL.title };
    }
    seasons.sort(function (a, b) { return a.t.season - b.t.season || a.i - b.i; });
    var titles = seasons.map(function (x) { return x.t; });
    return { titles: titles, auto: titles.length === 1 ? titles[0] : null, level: LEVEL.season };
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

  // Allowed Player hosts (§6): a link elsewhere is skipped.
  var PLAYER_HOSTS = {
    ashdi: /^https?:\/\/(www\.)?ashdi\.vip\//,
    fenix: /^https?:\/\/fenixplay\.xyz\//
  };

  function playerOf(url) {
    return PLAYER_HOSTS.ashdi.test(url) ? 'ashdi' : '';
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
    var data = parseJson(body);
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
    var data = parseJson(body);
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

  // --- Voice rating (§4.4, §4.6) ---

  /** voice_statsr.php body → [{ studio, share (%), views }]; [] when the site has too little data; null for any other body. */
  function parseUakinoRating(html) {
    var root = doc(html).querySelector('#dlevotespopupcontent');
    if (!root) return null;
    return toArray(root.querySelectorAll('.vote')).map(function (el) {
      var m = /^(.*)\(([\d.]+)%\)$/.exec(text(el));
      var num = /\bnum_(\d+)\b/.exec(el.parentNode.innerHTML);
      return m && num ? { studio: studioKey(m[1]), share: parseFloat(m[2]), views: parseInt(num[1], 10) } : null;
    }).filter(Boolean);
  }

  /** Voices with .rating from the rating entry of their Studio (AniHub subtitles share the dub's); input not mutated. */
  function rateVoices(voices, rating) {
    var by = {};
    (rating || []).forEach(function (r) { by[r.studio] = r; });
    return voices.map(function (v) {
      var r = by[String(v.studio).replace(/:sub$/, '')];
      return r ? copyOwn({ rating: r }, v) : v;
    });
  }

  function decimal(x) {
    return String(Math.round(x * 10) / 10).replace('.', ',');
  }

  // Up to millions of uakino views fit a short line.
  function compact(n) {
    function part(x) { return x < 10 ? decimal(x) : String(Math.round(x)); }
    if (n < 1000) return String(n);
    return n < 1e6 ? part(n / 1000) + ' тис.' : part(n / 1e6) + ' млн';
  }

  /** «★ 4,8 · 👁 179» (AniHub), «74,6 % · 👁 1 млн» (uakino share of viewers); '' without a rating. */
  function ratingLabel(r) {
    if (!r) return '';
    var parts = [];
    if (r.score != null) parts.push('★ ' + decimal(r.score));
    if (r.share != null) parts.push(decimal(r.share) + ' %');
    parts.push('👁 ' + compact(r.views));
    return parts.join(' · ');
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

  // --- Series screen (§4.7) ---

  var WATCHED_PERCENT = 90;

  /** An Episode counts as watched (the eye on its card) from 90 % of Timeline progress. */
  function watched(percent) {
    return Number(percent) >= WATCHED_PERCENT;
  }

  /** Header line "original name · year · Source"; the original is left out when it repeats the name. */
  function cardMeta(card, sourceName) {
    var names = cardNames(card);
    return [names[1] !== names[0] ? names[1] : '', cardYear(card), sourceName].filter(Boolean).join(' · ');
  }

  /** «Сезон N»; a Title without a number is Season 1. */
  function seasonLabel(title) {
    return LEVEL.season + ' ' + ((title && title.season) || 1);
  }

  /** Tab of a Title: «Сезон N» for uakino, «<Тип> · <рік>» for AniHub. */
  function tabLabel(title) {
    if (title.source !== 'anihub') return seasonLabel(title);
    return [ANIHUB_TYPES[title.type] || title.type, title.year].filter(Boolean).join(' · ');
  }

  /** Voice name without the "(1-6)" Episode range of a uakino Voice. */
  function voiceName(voice) {
    return String(voice.name || '').replace(/\s*\([^)]*\)\s*$/, '');
  }

  /** "Сезон N • Студія" under an Episode card. */
  function episodeMeta(title, voice) {
    return seasonLabel(title) + ' • ' + voiceName(voice);
  }

  /** Index of the tab to open first: the saved choice's Title (same Source), else 0. */
  function resumeTab(tabs, choice) {
    if (!choice || choice.title == null) return 0;
    for (var i = 0; i < tabs.length; i++) {
      // uakino and AniHub ids are both numbers and may collide.
      if (tabs[i].source === choice.source && String(tabs[i].id) === String(choice.title)) return i;
    }
    return 0;
  }

  /** The Episode after ep in its Voice; null after the last (no jump to the next Title, US 49). */
  function nextEpisode(voice, ep) {
    var i = voice.episodes.indexOf(ep);
    return i < 0 ? null : voice.episodes[i + 1] || null;
  }

  /** Episode to focus (US 42–43): the last one with progress, the next once it is watched; none → the first. */
  function resumeEpisode(voice, percents) {
    for (var i = voice.episodes.length - 1; i >= 0; i--) {
      var ep = voice.episodes[i];
      if (Number(percents[i]) > 0) return watched(percents[i]) ? nextEpisode(voice, ep) || ep : ep;
    }
    return voice.episodes[0];
  }

  // --- Autonext after the external Програвач (§4.8) ---

  /**
   * What the Series screen does when the external Програвач returns ep with percent: { next } counts down to it,
   * { tab } focuses the next Title's tab after the last Episode, null does nothing.
   * o = { percent, active, enabled (playlist_next), voice, ep, tab, tabCount }.
   */
  function autoNext(o) {
    if (!o.active || !watched(o.percent)) return null;
    var next = nextEpisode(o.voice, o.ep);
    if (next) return o.enabled ? { next: next } : null;
    return o.tab + 1 < o.tabCount ? { tab: o.tab + 1 } : null;
  }

  // --- saved Card choice: uak_choices = { '<movie|tv>_<id>': { source, studio, player, title, t } } ---

  var CHOICES_MAX = 200;

  // TMDB ids of films and serials overlap.
  function choiceKey(card) {
    return (cardKind(card) === 'movie' ? 'movie' : 'tv') + '_' + card.id;
  }

  /** Storage value (object, JSON string or junk) → choices object. */
  function readChoices(raw) {
    if (typeof raw === 'string') raw = parseJson(raw);
    return raw && typeof raw === 'object' && !(raw instanceof Array) ? raw : {};
  }

  /** New choices with key = value; over CHOICES_MAX the entry with the smallest t goes. Input is not mutated. */
  function saveChoice(choices, key, value) {
    var out = {};
    var keys = [];
    for (var k in choices) {
      if (own(choices, k) && k !== key) {
        out[k] = choices[k];
        keys.push(k);
      }
    }
    out[key] = value;
    keys.sort(function (a, b) { return ((out[a] && out[a].t) || 0) - ((out[b] && out[b].t) || 0); });
    for (var i = 0; i < keys.length - (CHOICES_MAX - 1); i++) delete out[keys[i]];
    return out;
  }

  /**
   * Index of the Voice to pick: same studio + player, else same studio; -1 if none. Source is not compared.
   * current (the Voice shown before a tab change) is matched the same way before the saved choice.
   */
  function pickVoice(voices, choice, current) {
    var i = matchVoice(voices, current);
    return i >= 0 ? i : matchVoice(voices, choice);
  }

  function matchVoice(voices, choice) {
    if (!choice || !choice.studio) return -1;
    var studio = -1;
    for (var i = 0; i < voices.length; i++) {
      if (voices[i].studio !== choice.studio) continue;
      if (voices[i].player === choice.player) return i;
      if (studio < 0) studio = i;
    }
    return studio;
  }

  /** Available Source ids with the saved choice's Source first (§3); an unavailable one is ignored. */
  function orderSources(ids, choice) {
    var i = choice ? ids.indexOf(choice.source) : -1;
    if (i <= 0) return ids.slice();
    return [ids[i]].concat(ids.slice(0, i), ids.slice(i + 1));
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

  // A playlist URI against the master URL: absolute, host-rooted or relative to its folder.
  function absUrl(uri, base) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(uri)) return uri;
    if (uri.indexOf('//') === 0) return base.split(':')[0] + ':' + uri;
    if (uri.charAt(0) === '/') return (/^[a-z]+:\/\/[^\/?#]+/i.exec(base) || [''])[0] + uri;
    return base.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + uri;
  }

  /**
   * HLS master → { url, quality } of its tallest variant, the map highest first; null when not a master.
   * Null too with separate audio renditions: a lone video variant would play mute (fenix).
   */
  function bestVariant(body, base) {
    if (typeof body !== 'string' || body.indexOf('#EXT-X-STREAM-INF') < 0) return null;
    if (/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*URI=/.test(body)) return null;
    var lines = body.split(/\r?\n/);
    var variants = [];
    for (var i = 0; i < lines.length; i++) {
      var m = /^#EXT-X-STREAM-INF:(.*)$/.exec(lines[i]);
      var uri = m && lines[i + 1] && lines[i + 1].trim();
      if (!uri || uri.charAt(0) === '#') continue;
      var res = /RESOLUTION=\d+x(\d+)/.exec(m[1]);
      var bw = /BANDWIDTH=(\d+)/.exec(m[1]);
      variants.push({ height: res ? +res[1] : 0, bw: bw ? +bw[1] : 0, url: absUrl(uri, base) });
    }
    if (!variants.length) return null;
    variants.sort(function (a, b) { return b.height - a.height || b.bw - a.bw; });
    var map = {};
    variants.forEach(function (v) {
      var label = v.height ? v.height + 'p' : Math.round(v.bw / 1000) + 'k';
      if (!(label in map)) map[label] = v.url;
    });
    return { url: variants[0].url, quality: map };
  }

  /** ashdi page → { url, quality? }, { encoded: true } for "#2…", or null when there is no file (geo stub). */
  function extractAshdiFile(html) {
    var m = /(?:^|[^\w$])file\s*:\s*['"]([^'"]+)['"]/.exec(html);
    if (!m) return null;
    if (m[1].indexOf('#2') === 0) return { encoded: true };
    return quality(m[1]);
  }

  var FENIX_API = 'https://fenixplay.xyz/api/playback/';

  // Spacing around '=' differs between the two globals.
  function fenixGlobal(html, name) {
    var m = new RegExp('window\\.FENIX_' + name + '\\s*=\\s*(\\{.*?\\});').exec(html);
    return (m && parseJson(m[1])) || {};
  }

  /** fenix vod page → { api: episode API URL, playback, media: tokens }, or null when anything is missing. */
  function parseFenixPage(html) {
    var pl = fenixGlobal(html, 'PLAYLIST');
    var media = fenixGlobal(html, 'MEDIA_ACCESS').token;
    var ep = (pl.episodes || [])[0];
    var playback = pl.playback && pl.playback.token;
    if (!pl.slug || !ep || !playback || !media) return null;
    return { api: FENIX_API + pl.slug + '/episodes/' + (ep.edition || pl.default_edition) + '/' + ep.number,
      playback: playback, media: media };
  }

  /** Episode API body + media token → playable master URL, or null. */
  function fenixStreamUrl(body, media) {
    var url = ((parseJson(body) || {}).episode || {}).hls_master_url;
    return url ? url + (url.indexOf('?') < 0 ? '?' : '&') + 'token=' + media : null;
  }

  // --- sha256 (for the AniHub key, ADR 0001) ---

  var SHA_K = [];
  (function () {
    var n = 2;
    while (SHA_K.length < 64) {
      for (var d = 2; d * d <= n && n % d; d++);
      if (d * d > n) SHA_K.push(Math.pow(n, 1 / 3) * 4294967296 | 0);
      n++;
    }
  })();

  /** Hex SHA-256 of the UTF-8 bytes of str. */
  function sha256hex(str) {
    var s = unescape(encodeURIComponent(str));
    var len = s.length;
    var words = [];
    var i, j;
    for (i = 0; i < len; i++) words[i >> 2] |= s.charCodeAt(i) << (24 - (i % 4) * 8);
    words[len >> 2] |= 0x80 << (24 - (len % 4) * 8);
    var total = ((len + 8) >> 6 << 4) + 16;
    for (i = (len >> 2) + 1; i < total; i++) words[i] = words[i] | 0;
    words[total - 1] = len * 8;
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var w = [];
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (i = 0; i < total; i += 16) {
      var a = h.slice();
      for (j = 0; j < 64; j++) {
        if (j < 16) w[j] = words[i + j];
        else {
          var x = w[j - 15];
          var y = w[j - 2];
          w[j] = (w[j - 16] + (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) + w[j - 7] +
            (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10))) | 0;
        }
        var e = a[4];
        var t1 = a[7] + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & a[5]) ^ (~e & a[6])) + SHA_K[j] + w[j];
        var b = a[0];
        var t2 = (rotr(b, 2) ^ rotr(b, 13) ^ rotr(b, 22)) + ((b & a[1]) ^ (b & a[2]) ^ (a[1] & a[2]));
        a.pop();
        a.unshift((t1 + t2) | 0);
        a[4] = (a[4] + t1) | 0;
      }
      for (j = 0; j < 8; j++) h[j] = (h[j] + a[j]) | 0;
    }
    var hex = '';
    for (i = 0; i < 8; i++) hex += ('0000000' + (h[i] >>> 0).toString(16)).slice(-8);
    return hex;
  }

  // --- anihub (§4.5, §4.6) ---

  var ANIHUB_API = 'https://api.anihub.in.ua';
  var ANIHUB_SITE = 'https://anihub.in.ua';
  // From the site bundle's axios interceptor (ADR 0001).
  var ANIHUB_SALT = 'Ukr@in1anAn1me-S3curity-Key-2025';

  /** X-API-Key for episode-sources: sha256hex(salt + '_' + UTC date). */
  function anihubKey(date) {
    return sha256hex(ANIHUB_SALT + '_' + date.toISOString().split('T')[0]);
  }

  var ANIME_LANGS = /^(ja|zh|ko)$/;
  var ANIME_COUNTRIES = /^(JP|CN|KR)$/;

  function some(list, fn) {
    list = list || [];
    for (var i = 0; i < list.length; i++) {
      if (fn(list[i])) return true;
    }
    return false;
  }

  /** Animation genre (16) and a JP / CN / KR language or country: western animation stays on uakino. */
  function isAnime(card) {
    card = card || {};
    if (!some(card.genres, function (g) { return g && g.id === 16; })) return false;
    return ANIME_LANGS.test(card.original_language || '') ||
      some(card.origin_country, function (c) { return ANIME_COUNTRIES.test(c); }) ||
      some(card.production_countries, function (c) { return c && ANIME_COUNTRIES.test(c.iso_3166_1); });
  }

  function anihubImdb(card) {
    card = card || {};
    return card.imdb_id || (card.external_ids && card.external_ids.imdb_id) || '';
  }

  var ANIHUB_TYPES = { tv: 'TV', ona: 'ONA', ova: 'OVA', special: 'Спешл', tv_special: 'TV-спешл', movie: 'Фільм' };

  function anihubTitle(a, kind) {
    var name = a.title_ukrainian || a.title_original || a.title_english || '';
    // tv / ona are Seasons (number from episode-sources); the rest hash progress as season 1 of their own name (§4.8).
    var isSeason = a.type === 'tv' || a.type === 'ona';
    return {
      source: 'anihub',
      id: a.id,
      title: name,
      year: a.year || null,
      season: isSeason ? null : 1,
      progressName: isSeason ? null : a.title_original || name,
      // uk / en only: uakino names Titles so; romaji would cost a request for nothing.
      names: [a.title_ukrainian, a.title_english].filter(Boolean),
      kind: kind,
      type: a.type,
      label: [name, ANIHUB_TYPES[a.type] || a.type, a.year].filter(Boolean).join(' · ')
    };
  }

  /**
   * /anime body → { titles by year and id, auto, level: Франшиза for a serial Card, else Тайтл }; a film Card sees only movie entries when there are any.
   * byName: fuzzy search results, so only entries matching the Card names stay and movies are ranked (§4.3).
   */
  function anihubTitles(body, card, byName) {
    var kind = cardKind(card);
    var names = cardNames(card).map(norm);
    var cardY = cardYear(card);
    var minYear = kind === 'serial' && cardY ? cardY - 1 : 0;
    var all = [];
    var items = JSON.parse(body).items || [];
    for (var i = 0; i < items.length; i++) {
      var a = items[i];
      var s = byName ? bestName([a.title_original, a.title_english, a.title_ukrainian], names) : 0;
      if (byName && (!s || (a.year && a.year < minYear))) continue;
      all.push({ t: anihubTitle(a, kind), s: s + yearScore(a.year, cardY) });
    }
    all.sort(function (x, y) { return (x.t.year || 0) - (y.t.year || 0) || x.t.id - y.t.id; });
    var movies = kind === 'movie' ? all.filter(function (x) { return x.t.type === 'movie'; }) : [];
    var list = movies.length ? movies : all;
    var auto = list.length === 1 ? list[0].t : null;
    if (!auto && byName && movies.length) auto = autoPick(movies.slice().sort(function (x, y) { return y.s - x.s; }));
    return { titles: list.map(function (x) { return x.t; }), auto: auto, level: kind === 'serial' ? LEVEL.franchise : LEVEL.title };
  }

  // Players read from episode-sources, in menu order; moonanime never (ADR 0003).
  var ANIHUB_PLAYERS = {
    ashdi: { link: 'url', original: function (g) { return g.voice_type === 'subtitles'; } },
    fenix: { link: 'vod_url', original: function (g) { return g.track_kind !== 'dub' || g.language !== 'uk'; } }
  };

  function anihubVoice(g, player, skipped) {
    var p = ANIHUB_PLAYERS[player];
    var original = p.original(g);
    var episodes = [];
    var list = g.episodes || [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var file = abs(e[p.link]);
      if (!file) continue;
      if (!PLAYER_HOSTS[player].test(file)) {
        skipped.push(file);
        continue;
      }
      var shown = e.display_episode_number || e.episode_number || i + 1;
      // n stays season-wide (parts continue it: 13, 14…), so progress of two parts never collides.
      episodes.push({ n: e.episode_number || shown, title: e.title || 'Серія ' + shown, file: file });
    }
    return {
      name: (g.display_name || g.studio_name || '') + ' · ' + player,
      studio: g.studio_slug ? g.studio_slug + (original ? ':sub' : '') : studioKey(g.studio_name),
      player: player,
      original: original,
      episodes: episodes
    };
  }

  /** episode-sources body → { voices: [Voice] with Episode.file, season: season_number, skipped: off-host links }. */
  function parseAnihubSources(body) {
    var data = JSON.parse(body) || {};
    var voices = [];
    var skipped = [];
    var season = (data.statistics && data.statistics.season_number) || null;
    for (var player in ANIHUB_PLAYERS) {
      var groups = data[player] || [];
      for (var i = 0; i < groups.length; i++) {
        var v = anihubVoice(groups[i], player, skipped);
        if (v.episodes.length) voices.push(v);
        season = season || groups[i].season_number;
      }
    }
    return { voices: voices, season: season || 1, skipped: skipped };
  }

  /** dub-ratings body → [{ studio: slug, name, score (null without votes), votes, views }]; null when not that shape. */
  function parseAnihubRating(body) {
    var data = parseJson(body);
    if (!data || !(data.items instanceof Array)) return null;
    return data.items.map(function (r) {
      return { studio: r.studio_slug || studioKey(r.studio_name), score: r.average == null ? null : r.average,
        votes: r.votes || 0, views: r.viewers || 0 };
    });
  }

  // --- host and messages ---

  /** uak_host value → "https://host" without trailing slash; empty or unset → default. */
  function hostOf(value) {
    var v = String(value || '').trim();
    if (!v || v === 'undefined') return DEFAULT_HOST;
    if (!/^https?:\/\//.test(v)) v = 'https://' + v;
    return v.replace(/\/+$/, '');
  }

  /** "https://Host:port/path" → "host:port"; '' when not an http(s) URL. */
  function urlHost(url) {
    var m = /^https?:\/\/([^\/?#]+)/i.exec(String(url || ''));
    return m ? m[1].toLowerCase() : '';
  }

  function rewriteHost(url, host) {
    return String(url).replace(/^https?:\/\/(?:[a-z0-9-]+\.)*uakino\.[a-z]+(?=[\/?#]|$)/i, host);
  }

  // --- Release (§4.9) ---

  var VERSION_FILE = 'rkino.version.txt';

  /** Own script src → URL of the Version file in the same folder; '' when src is not an http(s) URL. */
  function versionUrl(src) {
    var m = /^(https?:\/\/[^?#]*\/)[^\/?#]*(?:[?#]|$)/i.exec(String(src || ''));
    return m ? m[1] + VERSION_FILE : '';
  }

  /** Version file body → the Version (8 hex), or null for anything else. */
  function parseVersion(body) {
    var v = String(body == null ? '' : body).trim();
    return /^[0-9a-f]{8}$/.test(v) ? v : null;
  }

  var CODE_TEXT = {
    notfound: 'нічого не знайдено',
    playlist: 'плейлист не отримано',
    nofile: 'посилання на відео не знайдено',
    encoded: 'посилання закодоване (#2) — потрібен декодер',
    anihubkey: 'AniHub змінив доступ до плеєрів'
  };

  /** Noty text (without the "RKino:" prefix) for an error { code } or { status, site }. */
  function errorText(e) {
    e = e || {};
    if (e.code && CODE_TEXT[e.code]) return CODE_TEXT[e.code];
    if (e.status === 403 && e.site === 'uakino') return 'сайт заблокував запит (Cloudflare)';
    if (e.status === 429 && e.site === 'anihub') return 'AniHub: забагато запитів, спробуйте за хвилину';
    if (e.status === 429 && e.site === 'fenix') return 'fenix: ліміт серій, спробуйте пізніше або інший плеєр';
    if (e.status > 0) return 'сторінка / плеєр не відкрився (HTTP ' + e.status + ')';
    return 'сторінка / плеєр не відкрився';
  }

  var api = {
    DEFAULT_HOST: DEFAULT_HOST,
    REQUEST_TIMEOUT: REQUEST_TIMEOUT,
    KEYS: KEYS,
    LEVEL: LEVEL,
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
    altNames: altNames,
    withAltNames: withAltNames,
    scoreTitle: scoreTitle,
    matchFilms: matchFilms,
    groupSeasons: groupSeasons,
    titleLabel: titleLabel,
    mergeTitles: mergeTitles,
    studioKey: studioKey,
    parsePlaylist: parsePlaylist,
    parseTitlePage: parseTitlePage,
    otherPlayers: otherPlayers,
    parseUakinoRating: parseUakinoRating,
    rateVoices: rateVoices,
    ratingLabel: ratingLabel,
    orderVoices: orderVoices,
    voiceLabel: voiceLabel,
    episodeMeta: episodeMeta,
    tabLabel: tabLabel,
    resumeTab: resumeTab,
    nextEpisode: nextEpisode,
    resumeEpisode: resumeEpisode,
    voiceName: voiceName,
    cardMeta: cardMeta,
    watched: watched,
    autoNext: autoNext,
    choiceKey: choiceKey,
    readChoices: readChoices,
    saveChoice: saveChoice,
    pickVoice: pickVoice,
    orderSources: orderSources,
    lampaHash: lampaHash,
    progressHash: progressHash,
    progressOf: progressOf,
    quality: quality,
    bestVariant: bestVariant,
    extractAshdiFile: extractAshdiFile,
    parseFenixPage: parseFenixPage,
    fenixStreamUrl: fenixStreamUrl,
    sha256hex: sha256hex,
    ANIHUB_API: ANIHUB_API,
    ANIHUB_SITE: ANIHUB_SITE,
    anihubKey: anihubKey,
    isAnime: isAnime,
    anihubImdb: anihubImdb,
    anihubTitles: anihubTitles,
    ANIHUB_PLAYERS: ANIHUB_PLAYERS,
    parseAnihubSources: parseAnihubSources,
    parseAnihubRating: parseAnihubRating,
    hostOf: hostOf,
    urlHost: urlHost,
    rewriteHost: rewriteHost,
    VERSION_FILE: VERSION_FILE,
    versionUrl: versionUrl,
    parseVersion: parseVersion,
    errorText: errorText
  };
  return api;
})();

if (typeof module !== 'undefined' && module.exports) module.exports = UAKCore;
UAKCore.VERSION = '4b4b0d1a';
/* RKino: Lampa glue (network, UI, settings, init). ES5 only. */
(function (root, core) {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';

  /** Builds the plugin against env (window in Lampa, a fake in tests); start() wires it up. */
  function create(env) {
    var Lampa = env.Lampa;
    var KEYS = core.KEYS;
    // Both are read while the script runs: later currentScript is another script or null.
    var script = env.document && env.document.currentScript;
    // tools/build.js sets core.VERSION before this file runs; unbuilt src has none.
    var VERSION = core.VERSION;

    // --- util ---

    function jq() {
      return env.$ || env.jQuery;
    }

    function flag(key) {
      var v = Lampa.Storage.field(key);
      return v === true || v === 'true';
    }

    function log() {
      if (!flag(KEYS.debug) || !env.console) return;
      var args = ['UAK:'].concat(Array.prototype.slice.call(arguments));
      env.console.log.apply(env.console, args);
    }

    function noty(text) {
      Lampa.Noty.show('RKino: ' + text);
    }

    // env.Date so tests can move the clock of every Storage timestamp.
    function now() {
      return new (env.Date || Date)().getTime();
    }

    /** err callback that tags the error with its site for errorText. */
    function siteErr(site, err) {
      return function (e) {
        e.site = site;
        err(e);
      };
    }

    /** A step or status: console like log(), plus a Noty under uak_debug (single requests stay console-only). */
    function logStep() {
      log.apply(null, arguments);
      if (flag(KEYS.debug)) noty(core.escapeHtml(Array.prototype.slice.call(arguments).join(' ')));
    }

    // --- net ---

    // For keys not registered via addParam, where Storage.field would return 'undefined'.
    function stored(key) {
      return Lampa.Storage.get(key, '');
    }

    function devProxy() {
      return String(stored(KEYS.devProxy) || '');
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
     * opts.quiet keeps a failure out of the debug Noty (the Voice rating, §4.7).
     */
    function request(url, opts, ok, err) {
      var proxied = netMode() === 'proxy';
      var r = core.buildRequest(url, opts, proxied ? devProxy() : '');
      var net = new Lampa.Reguest();
      function fail(e) {
        (opts && opts.quiet ? log : logStep)('request failed', e.status, e.message, url);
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
      // Right after «Синхронізація» (account); before, not after: without account_use core drops that folder and `after` would hide ours.
      api.addComponent({ component: 'uak', name: 'RKino', icon: FLAG_ICON, before: 'interface' });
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
        param: { name: KEYS.bestQuality, type: 'trigger', default: false },
        field: { name: 'Найвища якість ashdi', description: '1080p, інакше 720p, інакше 480p. Якщо відео не вмикається — вимкніть' }
      });
      api.addParam({
        component: 'uak',
        param: { name: KEYS.debug, type: 'trigger', default: false },
        field: { name: 'Режим налагодження', description: 'Кроки й статуси в Noty (RKino:) і console (UAK:)' }
      });
      api.addParam({
        component: 'uak',
        param: { name: 'uak_version', type: 'static' },
        field: { name: 'Версія: ' + (VERSION || 'dev') }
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
          logStep('parse failed', url, ex && ex.message);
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
        logStep('cancel');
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
        menu.reshow(true);
      });
    }

    // --- menu: own level stack, since Select hides itself before onSelect ---

    /** other = { title, run } puts the Source switch atop the first visible level (§4.7). */
    function makeMenu(back, sourceName, other) {
      var stack = [];
      function withSwitch(level) {
        return {
          name: level.name,
          items: [{ title: core.escapeHtml(other.title), uakSwitch: true }].concat(level.items),
          select: function (item) {
            if (item.uakSwitch) other.run();
            else level.select(item);
          }
        };
      }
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
          if (!stack.length && other) level = withSwitch(level);
          stack.push(level);
          show(level);
        },
        /** After an error with no level yet, the switch alone stays reachable (§4.9). */
        reshow: function (failed) {
          if (stack.length) show(stack[stack.length - 1]);
          else if (failed && other) menu.push({ name: core.LEVEL.title, items: [], select: function () {} });
          else Lampa.Controller.toggle(back);
        },
        /** True when the next pushed level is the first visible one and carries the Source switch. */
        switchNext: function () { return !!other && !stack.length; }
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

    var MASTER_TIMEOUT = 5000;

    // Under uak_best_quality: the tallest variant of the HLS master, URL only (SPEC §4.8); any failure plays the master.
    function bestQuality(url, ok) {
      srcRequest(url, { quiet: true, timeout: MASTER_TIMEOUT }, function (body) {
        var best = core.bestVariant(body, url);
        log('quality', best ? Object.keys(best.quality)[0] : 'master as is');
        ok({ url: best ? best.url : url });
      }, function () { ok({ url: url }); });
    }

    var players = {
      ashdi: function (url, referer, ok, err) {
        srcRequest(url, { referer: referer }, function (html) {
          var r = core.extractAshdiFile(html);
          if (!r) return err({ code: 'nofile' });
          if (r.encoded) return err({ code: 'encoded' });
          if (r.quality || !flag(KEYS.bestQuality)) return ok(r);
          bestQuality(r.url, ok);
        }, siteErr('ashdi', err));
      },
      // The playback token is bound to the User-Agent, so both requests rely on the same client default.
      fenix: function (url, referer, ok, err) {
        var fenixErr = siteErr('fenix', err);
        srcRequest(url, {}, function (html) {
          var p = core.parseFenixPage(html);
          if (!p) return err({ code: 'nofile' });
          srcRequest(p.api, { headers: { 'X-Fenix-Playback': p.playback } }, function (body) {
            var stream = core.fenixStreamUrl(body, p.media);
            if (stream) ok({ url: stream });
            else err({ code: 'nofile' });
          }, fenixErr);
        }, fenixErr);
      }
    };

    // --- sources (SPEC §3): search(card, ok(titles, auto, level), err), open(title, ok(voices), err) ---

    var SEARCH_PAGE_SIZE = 10;
    var ACCEPT_LANGUAGE = 'uk,en;q=0.8';

    function logOthers(urls) {
      for (var i = 0; i < urls.length; i++) log('skipped: player not supported', urls[i]);
    }

    /** Gives each Episode resolve() through its Voice's Player, with the Source referer. */
    function playable(voices, referer) {
      voices.forEach(function (v) {
        v.episodes = v.episodes.map(function (ep) {
          return { n: ep.n, title: ep.title, resolve: function (ok, err) { players[v.player](ep.file, referer, ok, err); } };
        });
      });
      return voices;
    }

    // How long ready Voices wait for a late rating (§7); its request itself may run up to RATING_TIMEOUT.
    var RATING_GRACE = 1500;
    var RATING_TIMEOUT = 5000;

    /**
     * open(ok, err) and rate(ok(rating), err) run in parallel; ok gets the Voices rated (core.rateVoices).
     * A failed, unparsable or late rating gives unrated Voices, console-only: the rating is optional, the Voices are not.
     */
    function withRating(open, rate, ok, err) {
      var voices = null;
      var rating = null;
      var waiting = true;
      var done = false;
      var timer = null;
      function finish() {
        if (done || !voices || waiting) return;
        done = true;
        ok(core.rateVoices(voices, rating));
      }
      function settle(r, why) {
        if (!waiting) return;
        if (why) log('rating skipped:', why);
        waiting = false;
        rating = r;
        env.clearTimeout(timer);
        finish();
      }
      open(function (v) {
        voices = v;
        if (waiting) timer = env.setTimeout(function () { settle(null, 'timeout'); }, RATING_GRACE);
        finish();
      }, function (e) {
        done = true;
        env.clearTimeout(timer);
        err(e);
      });
      // Not after an open that already failed: nothing would show it.
      if (!done) rate(function (r) { settle(r, r ? '' : 'unknown format'); }, function (e) { settle(null, 'HTTP ' + e.status); });
    }

    /** A Source's open(title, ok, err): its openVoices and rate of the Title under withRating. */
    function ratedOpen(openVoices, rate) {
      return function (title, ok, err) {
        withRating(function (ok, err) { openVoices(title, ok, err); }, function (ok, err) { rate(title, ok, err); }, ok, err);
      };
    }

    function makeUakino() {
      function searchPage(q, kind, ok, err) {
        var host = uakHost();
        var post = 'do=search&subaction=search&story=' + encodeURIComponent(q.story) +
          (q.page > 1 ? '&from_page=' + q.page : '');
        srcRequest(host + '/index.php?do=search', { post: post, origin: host }, function (html) {
          var r = core.parseSearch(html, kind);
          for (var i = 0; i < r.items.length; i++) r.items[i].url = core.rewriteHost(r.items[i].url, host);
          ok(r);
        }, siteErr('uakino', err));
      }

      // Sequential: uk name → original → page 2 of full pages → if still unsettled, the other Source's names; a film stops at the first auto-select.
      function search(card, ok, err) {
        var kind = core.cardKind(card);
        var names = core.cardNames(card);
        var alt = core.altNames(card);
        var queries = [];
        if (names[0]) queries.push({ story: names[0], page: 1 });
        if (names[1] && core.norm(names[1]) !== core.norm(names[0])) queries.push({ story: names[1], page: 1 });
        var found = [];
        var next = 0;

        function match() {
          return kind === 'movie' ? core.matchFilms(found, card) : core.groupSeasons(found, card);
        }

        function done() {
          var m = match();
          ok(m.titles, m.auto, m.level);
        }

        function step() {
          if (next >= queries.length && alt.length) {
            var m = match();
            if (!m.auto && m.level !== core.LEVEL.season) alt.forEach(function (n) { queries.push({ story: n, page: 1 }); });
            alt = [];
          }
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

      // «Рейтинг озвучень» of the site's ShowVoiceStats(); without X-Requested-With it answers "error", without Origin 403.
      function rate(title, ok, err) {
        var host = uakHost();
        srcRequest(host + '/engine/ajax/voice_statsr.php', { post: 'id=' + title.id + '&action=dostats', ajax: true, origin: host,
          referer: core.rewriteHost(title.url, host), quiet: true, timeout: RATING_TIMEOUT }, function (html) {
          ok(core.parseUakinoRating(html));
        }, err);
      }

      // playlists.php → on failure the Title page: player on it → xfield from data-xfname → ashdi iframe (§4.4).
      function openVoices(title, ok, err) {
        var host = uakHost();
        var page = core.rewriteHost(title.url, host);

        function done(voices) {
          ok(playable(voices, host + '/'));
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
          // Allowed hosts (§6): a search href that rewriteHost left elsewhere is not requested.
          if (core.urlHost(page) !== core.urlHost(host)) {
            logStep('skipped: Title page off uak_host', page);
            return noPlaylist();
          }
          logStep('playlist empty, trying the Title page', page);
          // Without Accept-Language Cloudflare answers Title pages with a challenge (403).
          srcRequest(page, { referer: host + '/', headers: { 'Accept-Language': ACCEPT_LANGUAGE } }, function (html) {
            var p = core.parseTitlePage(html);
            logOthers(p.others);
            if (p.player) return done(p.player);
            if (p.xfield) return playlist(p.xfield, function () { return p.iframe ? done(p.iframe) : noPlaylist(); });
            if (p.iframe) return done(p.iframe);
            noPlaylist();
          }, function (e) {
            logStep('Title page failed', e.status);
            noPlaylist();
          });
        }

        playlist('playlist', titlePage);
      }

      return { id: 'uakino', name: 'UAKino', search: search, open: ratedOpen(openVoices, rate) };
    }

    function makeAnihub() {
      // IMDb first, then the original and the Ukrainian name; the first query with Titles wins (≤ 3 requests).
      function search(card, ok, err) {
        var names = core.cardNames(card);
        var imdb = core.anihubImdb(card);
        var queries = [];
        if (imdb) queries.push({ q: 'imdb_id=' + encodeURIComponent(imdb), byName: false });
        if (names[1]) queries.push({ q: 'search=' + encodeURIComponent(names[1]), byName: true });
        if (names[0] && core.norm(names[0]) !== core.norm(names[1])) {
          queries.push({ q: 'search=' + encodeURIComponent(names[0]), byName: true });
        }
        var next = 0;
        function step() {
          if (next >= queries.length) return ok([], null, core.LEVEL.title);
          var q = queries[next++];
          srcRequest(core.ANIHUB_API + '/anime?' + q.q + '&page_size=20', {}, function (body) {
            var r = core.anihubTitles(body, card, q.byName);
            if (r.titles.length) return ok(r.titles, r.auto, r.level);
            step();
          }, siteErr('anihub', err));
        }
        step();
      }

      // The site's per-Studio ★ and viewers (fetchDubRatings in its bundle), same key as episode-sources.
      function rate(title, ok, err) {
        srcRequest(core.ANIHUB_SITE + '/api/anime/' + title.id + '/dub-ratings',
          { headers: { 'X-API-Key': core.anihubKey(new Date()) }, quiet: true, timeout: RATING_TIMEOUT }, function (body) {
            ok(core.parseAnihubRating(body));
          }, err);
      }

      function openVoices(title, ok, err) {
        var url = core.ANIHUB_SITE + '/api/anime/' + title.id + '/episode-sources';
        srcRequest(url, { headers: { 'X-API-Key': core.anihubKey(new Date()) } }, function (body) {
          var r = core.parseAnihubSources(body);
          logOthers(r.skipped);
          if (title.season === null) title.season = r.season;
          if (!r.voices.length) return err({ code: 'nofile' });
          ok(playable(r.voices, core.ANIHUB_SITE + '/'));
        }, function (e) {
          // 404 here means the key or the endpoint changed (ADR 0001), not a missing Title.
          if (e.status === 404) e.code = 'anihubkey';
          siteErr('anihub', err)(e);
        });
      }

      return { id: 'anihub', name: 'AniHub', search: search, open: ratedOpen(openVoices, rate) };
    }

    var SOURCES = { uakino: makeUakino(), anihub: makeAnihub() };

    /** Source ids for the Card, default first (§3): the saved Source, else AniHub for anime with uak_anihub on. */
    function cardSources(card) {
      var ids = core.isAnime(card) && flag(KEYS.anihub) ? ['anihub', 'uakino'] : ['uakino'];
      return core.orderSources(ids, savedChoice(card));
    }

    // --- saved Card choice (§4.7) ---

    function choices() {
      return core.readChoices(stored(KEYS.choices));
    }

    function savedChoice(card) {
      return choices()[core.choiceKey(card)];
    }

    function saveChoice(ctx, voice) {
      var value = { source: ctx.source.id, studio: voice.studio, player: voice.player, title: ctx.title && ctx.title.id,
        t: now() };
      Lampa.Storage.set(KEYS.choices, core.saveChoice(choices(), core.choiceKey(ctx.card), value));
    }

    // --- flow ---

    // The Програвач reads time to resume and calls handler to save; Lampa's own hash so marks match the core's.
    function timeline(ctx, ep) {
      return Lampa.Timeline.view(core.progressHash(core.progressOf(ctx.card, ctx.title, ep), Lampa.Utils.hash));
    }

    // The Програвач plays a playlist item as is, so each item carries its own title, card and timeline.
    function playItem(ctx, ep) {
      var item = { title: core.cardNames(ctx.card)[0] + ' — ' + ep.title, card: ctx.card, timeline: timeline(ctx, ep) };
      // Lampa's Playlist falls back to season/episode when the url no longer matches (a quality switch).
      var p = core.progressOf(ctx.card, ctx.title, ep);
      if (p.season) {
        item.season = p.season;
        item.episode = p.episode;
      }
      return item;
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
          noty(core.errorText(e));
          item.url = '';
          call();
        });
      };
    }

    // Lampa core's own test for its external Програвач (player.js, f553640).
    function externalPlayer() {
      return Lampa.Platform.is('android') && Lampa.Storage.field('player') === 'android';
    }

    /** ctx.played(voice, ep, hash), if set, hears of an Episode sent to the external Програвач. */
    function playEpisode(ctx, voice, ep) {
      runTask(ctx.menu, function (ok, err) { ep.resolve(ok, err); }, function (r) {
        var data = playItem(ctx, ep);
        var external = externalPlayer();
        setStream(data, r);
        // The external Програвач drops lazy items, so it gets none rather than a stale list.
        var list = voice.episodes.length > 1 && !external ? voice.episodes.map(function (e) {
          var item = playItem(ctx, e);
          if (e === ep) setStream(item, r);
          else item.url = lazyUrl(item, e);
          return item;
        }) : null;
        if (list) data.playlist = list;
        logStep('play', r.url);
        saveChoice(ctx, voice);
        if (external && ctx.played) ctx.played(voice, ep, data.timeline.hash);
        Lampa.Player.play(data);
        if (list) Lampa.Player.playlist(list);
      });
    }

    // A film Voice has one Episode and plays at once.
    function chooseVoice(ctx, voice) {
      if (voice.episodes.length === 1) return playEpisode(ctx, voice, voice.episodes[0]);
      ctx.menu.push({
        name: core.LEVEL.episode,
        items: voice.episodes.map(function (ep) {
          return { title: core.escapeHtml(ep.title), ep: ep, timeline: timeline(ctx, ep) };
        }),
        select: function (item) { playEpisode(ctx, voice, item.ep); }
      });
    }

    // The rating is a subtitle, not part of the title: core Select drops an empty one, so unrated items look plain.
    function voiceItem(v, selected) {
      var item = { title: core.escapeHtml(core.voiceLabel(v)), voice: v, selected: selected };
      if (v.rating) item.subtitle = core.escapeHtml(core.ratingLabel(v.rating));
      return item;
    }

    // tabs: the Titles the Series screen offers (Seasons, a Franchise); a serial Card never reaches the Voice menu.
    function openTitle(ctx, title, tabs) {
      runTask(ctx.menu, function (ok, err) { ctx.source.open(title, ok, err); }, function (voices) {
        ctx.title = title;
        voices = core.orderVoices(voices);
        if (core.cardKind(ctx.card) === 'serial') {
          return openScreen({ card: ctx.card, source: ctx.source, ids: ctx.ids, tabs: tabs || [title], title: title, voices: voices }, ctx.fromScreen);
        }
        // As the first visible level a lone Voice still shows: it carries the Source switch (A2).
        if (voices.length === 1 && !ctx.menu.switchNext()) return chooseVoice(ctx, voices[0]);
        // Highlight only: Select focuses the first .selected item, the user still picks.
        var last = core.pickVoice(voices, savedChoice(ctx.card));
        ctx.menu.push({
          name: core.LEVEL.voice,
          items: voices.map(function (v, i) { return voiceItem(v, i === last); }),
          select: function (item) { chooseVoice(ctx, item.voice); }
        });
      });
    }

    /**
     * ids[0] is searched, ids[1] is offered by the switch; switching starts a fresh menu, so Back leads to the Card screen.
     * fromScreen: the Series screen's Source button, whose screen stays on failure and is replaced on success (A11).
     */
    function openSource(card, ids, back, fromScreen) {
      var source = SOURCES[ids[0]];
      var other = ids[1] && !fromScreen && {
        title: '→ Шукати на ' + SOURCES[ids[1]].name,
        run: function () { openSource(card, [ids[1], ids[0]], back); }
      };
      var ctx = { card: card, source: source, ids: ids, fromScreen: !!fromScreen, menu: makeMenu(back, source.name, other) };
      logStep('open', source.id, card.id, core.cardNames(card)[0], netMode());
      runTask(ctx.menu, function (ok, err) { source.search(card, ok, err); }, function (titles, auto, level) {
        if (!titles.length) {
          noty(core.errorText({ code: 'notfound' }));
          return ctx.menu.reshow(true);
        }
        if (auto) return openTitle(ctx, auto, titles);
        // Seasons and a Franchise are tabs, the last watched opens; a Тайтл level is an ambiguous search and stays a menu.
        if (core.cardKind(card) === 'serial' && level !== core.LEVEL.title) {
          return openTitle(ctx, titles[core.resumeTab(titles, savedChoice(card))], titles);
        }
        ctx.menu.push({
          name: level || core.LEVEL.title,
          items: titles.map(function (t) { return { title: core.escapeHtml(t.label || core.titleLabel(t)), item: t }; }),
          select: function (it) { openTitle(ctx, it.item); }
        });
      });
    }

    function openCard(card, back) {
      card = card || {};
      openSource(card, cardSources(card), back);
    }

    // --- Series screen (Екран Серій, §4.7): a Lampa activity for serial Cards ---

    var SCREEN = 'uak_series';
    // Episode cards a row; SCREEN_CSS sizes .uak-ep from it, and the remote's up from the grid relies on it.
    var GRID_COLS = 4;
    var AUTONEXT = 'uak_autonext';
    var AUTONEXT_SECONDS = 5;
    var EYE = '<svg class="uak-ep__eye" viewBox="0 0 24 24" fill="currentColor"><path d="M12 5C6 5 2 12 2 12s4 7 10 7 10-7 ' +
      '10-7-4-7-10-7zm0 11a4 4 0 110-8 4 4 0 010 8z"/></svg>';
    // Lampa stores the activity object as JSON, so the live data stays here, keyed by uak_screen.
    var screens = {};
    var screenSeq = 0;
    var SCREENS_KEPT = 10;

    /** data = { card, source, ids: Source ids as for openSource, tabs: [Title], title, voices: [Voice] in menu order }. */
    function openScreen(data, replace) {
      screenSeq++;
      screens[screenSeq] = data;
      delete screens[screenSeq - SCREENS_KEPT];
      Lampa.Activity[replace ? 'replace' : 'push']({ url: '', title: core.cardNames(data.card)[0], component: SCREEN, card: data.card, uak_screen: screenSeq });
    }

    /** Lampa component (create/start/render/destroy): a tab per Title over the Episode cards of the current Voice. */
    function SeriesScreen(object) {
      var $ = jq();
      var data = screens[object.uak_screen];
      // Core body has overflow hidden: a screen scrolls itself, like core components.
      var scroll = new Lampa.Scroll({ mask: true, over: true, step: 300 });
      var html = $('<div class="uak-series"></div>');
      // The Autonext notice is position:fixed, so it stays out of the transformed Scroll body.
      var root = $('<div class="uak-series-root"></div>').append(scroll.render(true));
      var tabsRow = $('<div class="uak-series__tabs"></div>');
      var grid = $('<div class="uak-series__grid"></div>');
      var bar = $('<div class="uak-series__buttons"></div>');
      var voiceBtn = button('voice');
      // last: any element focused last (a button, tab or card); zone: where it is.
      var last = null;
      var lastCard = null;
      var lastButton = null;
      // The card "where I stopped" in the grid shown, focused when nothing else was.
      var resume = null;
      var zone = 'grid';
      // Voices of the tabs opened on this screen, by tab index; gone with the screen.
      var opened = [];
      var cur = -1;
      var ctx = null;
      var shown = null;
      // The Episode last sent from here to the external Програвач, until its Timeline update comes back.
      var pending = null;
      var timer = null;
      var notice = null;

      function button(name) {
        var el = $('<div class="uak-series__btn uak-series__btn--' + name + ' selector"></div>');
        return el.on('hover:focus', function () { focused(el[0], 'buttons'); });
      }

      function focused(el, where) {
        last = el;
        zone = where;
        if (where === 'grid') lastCard = el;
        if (where === 'buttons') lastButton = el;
        scroll.update(el, true);
      }

      // uak_debug: who takes the remote while this screen is on top (TV only, other plugins).
      function onController(e) {
        if (Lampa.Activity.active() === object && flag(KEYS.debug)) noty('пульт → ' + core.escapeHtml(String(e && e.name)));
      }

      // Select hides itself before onSelect and onBack, so both hand the remote back to the screen.
      // The pick is saved at once, so the list and the next visit both show it.
      function showVoiceSelect(ctx) {
        Lampa.Select.show({
          title: ctx.source.name + ' — ' + core.LEVEL.voice,
          items: ctx.voices.map(function (v) { return voiceItem(v, v === shown); }),
          onSelect: function (item) {
            saveChoice(ctx, item.voice);
            draw(ctx, item.voice);
            last = voiceBtn[0];
            Lampa.Controller.toggle('content');
          },
          onBack: function () { Lampa.Controller.toggle('content'); }
        });
      }

      // Card data only: Api.img builds an image URL on the host Lampa already loads posters from.
      function head(card, sourceName) {
        var el = $('<div class="uak-series__head"><div class="uak-series__poster"></div><div class="uak-series__info">' +
          '<div class="uak-series__title"></div><div class="uak-series__meta"></div><div class="uak-series__descr"></div></div></div>');
        if (card.poster_path) el.find('.uak-series__poster').append($('<img>').attr('src', Lampa.Api.img(card.poster_path, 'w300')));
        el.find('.uak-series__title').text(core.cardNames(card)[0]);
        el.find('.uak-series__meta').text(core.cardMeta(card, sourceName));
        el.find('.uak-series__descr').text(card.overview || '');
        return el;
      }

      function draw(ctx, voice) {
        if (last && $.contains(grid[0], last)) last = null;
        lastCard = null;
        shown = voice;
        grid.empty();
        voiceBtn.text(['Озвучка: ' + core.voiceName(voice), core.ratingLabel(voice.rating)].filter(Boolean).join(' · '));
        var meta = core.episodeMeta(ctx.title, voice);
        var backdrop = ctx.card.backdrop_path ? Lampa.Api.img(ctx.card.backdrop_path, 'w300') : '';
        var percents = [];
        voice.episodes.forEach(function (ep) {
          var view = timeline(ctx, ep);
          percents.push(view.percent);
          var el = $('<div class="uak-ep selector"><div class="uak-ep__img"></div><div class="uak-ep__num"></div>' + EYE +
            '<div class="uak-ep__body"><div class="uak-ep__name"></div><div class="uak-ep__meta"></div></div></div>');
          el.attr('data-uak-hash', view.hash).toggleClass('uak-ep--watched', core.watched(view.percent));
          if (backdrop) el.find('.uak-ep__img').css('background-image', 'url("' + backdrop + '")');
          el.find('.uak-ep__num').text(ep.n);
          el.find('.uak-ep__name').text(ep.title);
          el.find('.uak-ep__meta').text(meta);
          // Core Timeline.update redraws this bar by data-hash after the Програвач saves progress.
          el.find('.uak-ep__body').append(Lampa.Timeline.render(view));
          el.on('hover:focus', function () { focused(el[0], 'grid'); });
          // A failure leaves the Noty; Loading.stop returns to this controller, so focus stays on the card.
          el.on('hover:enter', function () { playEpisode(ctx, voice, ep); });
          grid.append(el);
        });
        resume = grid.children()[voice.episodes.indexOf(core.resumeEpisode(voice, percents))];
      }

      // The bar redraws itself; the eye is ours.
      function onTimeline(e) {
        var d = (e && e.data) || {};
        var percent = d.road && d.road.percent;
        grid.find('.uak-ep[data-uak-hash="' + d.hash + '"]').toggleClass('uak-ep--watched', core.watched(percent));
        if (!pending || d.hash !== pending.hash) return;
        var p = pending;
        pending = null;
        var step = core.autoNext({
          percent: percent,
          // Another activity on top, or another Title or Voice on the grid, is not where the Episode was started.
          active: Lampa.Activity.active() === object && cur === p.tab && shown === p.voice,
          enabled: flag('playlist_next'),
          voice: p.voice,
          ep: p.ep,
          tab: p.tab,
          tabCount: data.tabs.length
        });
        if (step && step.next) countdown(p.voice, step.next);
        else if (step) focusOn(tabsRow.children()[step.tab]);
      }

      function cardOf(voice, ep) {
        return grid.children()[voice.episodes.indexOf(ep)];
      }

      function stopCountdown() {
        env.clearTimeout(timer);
        timer = null;
        if (notice) notice.remove();
        notice = null;
      }

      // Back and the arrows cancel with the focus on the next card; OK or the end of the count plays it.
      function countdown(voice, ep) {
        var left = AUTONEXT_SECONDS;
        var card = cardOf(voice, ep);
        notice = $('<div class="uak-autonext"><div class="uak-autonext__text"></div><div class="uak-autonext__name"></div>' +
          '<div class="uak-autonext__hint">ОК — зараз, «Назад» — скасувати</div></div>');
        notice.find('.uak-autonext__name').text(ep.title);
        root.append(notice);
        function cancel() {
          stopCountdown();
          Lampa.Controller.toggle('content');
        }
        // Loading.start saves the controller to return to, so 'content' goes first.
        function go() {
          cancel();
          playEpisode(ctx, voice, ep);
        }
        function tick() {
          if (Lampa.Activity.active() !== object) return stopCountdown();
          if (!left) return go();
          notice.find('.uak-autonext__text').text('Наступна Серія через ' + left + ' с');
          left--;
          timer = env.setTimeout(tick, 1000);
        }
        Lampa.Controller.add(AUTONEXT, {
          toggle: function () {
            Lampa.Controller.collectionSet(html);
            focusOn(card);
          },
          enter: go,
          back: cancel,
          left: cancel,
          right: cancel,
          up: cancel,
          down: cancel
        });
        Lampa.Controller.toggle(AUTONEXT);
        tick();
      }

      // Arrows past the screen edge go where Lampa sends them from any content.
      function move(dir, edge) {
        if (env.Navigator.canmove(dir)) env.Navigator.move(dir);
        else if (edge) Lampa.Controller.toggle(edge);
      }

      // A long row scrolls itself: Navigator moves focus but does not scroll an overflow box.
      function scrollTo(el) {
        var box = tabsRow[0];
        box.scrollLeft = Math.max(0, el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2);
      }

      // Voice on a tab change: the one shown, its Studio, the saved choice, else the first.
      function show(i) {
        var voices = opened[i];
        cur = i;
        ctx.title = data.tabs[i];
        ctx.voices = voices;
        tabsRow.children().removeClass('uak-tab--active').eq(i).addClass('uak-tab--active');
        draw(ctx, voices[Math.max(0, core.pickVoice(voices, savedChoice(data.card), shown))]);
      }

      // The redrawn grid is handed to the Navigator; collectionSet drops the focus, so it goes back on the tab.
      function switchTab(i) {
        show(i);
        Lampa.Controller.collectionSet(html);
        focusOn(tabsRow.children()[i]);
      }

      // A failure or cancel keeps the previous tab: runTask closes the loader and the Noty is its own.
      function openTab(i) {
        if (i === cur) return;
        if (opened[i]) return switchTab(i);
        runTask(ctx.menu, function (ok, err) { data.source.open(data.tabs[i], ok, err); }, function (voices) {
          opened[i] = core.orderVoices(voices);
          switchTab(i);
        });
      }

      function drawTabs() {
        data.tabs.forEach(function (t, i) {
          var el = $('<div class="uak-tab selector"></div>').text(core.tabLabel(t));
          el.on('hover:focus', function () {
            focused(el[0], 'tabs');
            scrollTo(el[0]);
          });
          el.on('hover:enter', function () { openTab(i); });
          tabsRow.append(el);
        });
      }

      this.create = function () {
        scroll.minus();
        // Element.append, not jQuery: core Scroll appends to a DOM node.
        scroll.append(html[0]);
        // Restored after a restart, the screen has no data and stays empty.
        if (!data) return;
        ctx = { card: data.card, source: data.source, title: data.title, voices: data.voices, menu: { reshow: function () {} } };
        ctx.played = function (voice, ep, hash) { pending = { hash: hash, voice: voice, ep: ep, tab: cur }; };
        var ids = data.ids;
        // Shown on the same rule as «→ Шукати на <інше>»: only when the Card has another Source.
        if (ids[1]) {
          bar.append(button('source').text('Джерело: ' + data.source.name).on('hover:enter', function () {
            openSource(core.withAltNames(data.card, data.tabs[0]), [ids[1], ids[0]], 'content', true);
          }));
        }
        voiceBtn.on('hover:enter', function () { showVoiceSelect(ctx); });
        drawTabs();
        html.append(head(data.card, data.source.name), bar.append(voiceBtn), tabsRow, grid);
        var i = data.tabs.indexOf(data.title);
        opened[i] = data.voices;
        show(i);
        Lampa.Timeline.listener.follow('update', onTimeline);
        if (Lampa.Controller.listener) Lampa.Controller.listener.follow('toggle', onController);
      };

      function focusOn(el) {
        Lampa.Controller.collectionFocus(el, html);
      }

      function activeTab() {
        return tabsRow.find('.uak-tab--active')[0];
      }

      // Between the rows the remote goes to the active tab, the card or button it left, not by geometry:
      // core Navigator moves only straight, so a short tab or button row has nothing under it.
      this.start = function () {
        Lampa.Controller.add('content', {
          toggle: function () {
            Lampa.Controller.collectionSet(html);
            // First visit: the Episode where I stopped, not the buttons above the grid.
            focusOn(last || resume);
          },
          left: function () { move('left', 'menu'); },
          right: function () { move('right'); },
          up: function () {
            if (zone === 'grid' && grid.children().index(lastCard) < GRID_COLS) focusOn(activeTab());
            else if (zone === 'tabs') focusOn(lastButton || voiceBtn[0]);
            else move('up', 'head');
          },
          down: function () {
            if (zone === 'tabs') focusOn(lastCard || resume);
            else if (zone === 'buttons') focusOn(activeTab());
            else move('down');
          },
          back: function () { Lampa.Activity.backward(); }
        });
        Lampa.Controller.toggle('content');
      };

      this.pause = function () {};
      this.stop = function () {};
      this.render = function (js) { return js ? root[0] : root; };
      this.destroy = function () {
        Lampa.Timeline.listener.remove('update', onTimeline);
        if (Lampa.Controller.listener) Lampa.Controller.listener.remove('toggle', onController);
        stopCountdown();
        scroll.destroy();
        root.remove();
      };
    }

    // --- Release (§4.9): the Version file next to the own script, asked on the Card screen ---

    var VERSION_TIMEOUT = 5000;
    var CHECK_EVERY = 60 * 60 * 1000;
    // Pages CDN keeps files up to 10 min (max-age=600).
    var UPDATE_WINDOW = 15 * 60 * 1000;
    var VERSION_URL = core.versionUrl(script && script.src);
    // Memory only: after a reload the first Card screen asks again.
    var release = { version: null, checked: null, deferred: null };

    function checkRelease(e) {
      try {
        if (e.type !== 'complite' || !VERSION || !VERSION_URL) return;
        if (release.checked !== null && now() - release.checked < CHECK_EVERY) return;
        release.checked = now();
        request(VERSION_URL, { quiet: true, timeout: VERSION_TIMEOUT }, function (body) {
          var v = core.parseVersion(body);
          if (v) release.version = v;
          else log('Version file: unknown format');
        }, function () {});
      } catch (err) {
        log('Version check failed', err && err.message);
      }
    }

    // Decided on the press, not on the answer: a slow Version file must not hold up the search.
    function offerUpdate() {
      return !!release.version && release.version !== VERSION && release.version !== release.deferred &&
        !justUpdated(release.version);
    }

    // The CDN caches rkino.js and the Version file apart, so right after a reload the old build may still come.
    function justUpdated(version) {
      var u = stored(KEYS.update);
      return !!u && u.version === version && typeof u.t === 'number' && now() - u.t < UPDATE_WINDOW;
    }

    // «Пізніше» goes on with the button's flow; Back defers the same way but stays on the Card screen.
    function showUpdate(card, back) {
      var version = release.version;
      Lampa.Select.show({
        title: 'Є нова версія RKino',
        items: [{ title: 'Оновити зараз', reload: true }, { title: 'Пізніше' }],
        onSelect: function (item) {
          if (item.reload) {
            Lampa.Storage.set(KEYS.update, { version: version, t: now() });
            return env.location.reload();
          }
          release.deferred = version;
          search(card, back);
        },
        onBack: function () {
          release.deferred = version;
          Lampa.Controller.toggle(back);
        }
      });
    }

    // --- init ---

    function search(card, back) {
      if (!netMode()) {
        noty('потрібен Android-застосунок Lampa');
        // After «Пізніше» the hidden Select still holds the remote.
        return Lampa.Controller.toggle(back);
      }
      openCard(card, back);
    }

    function onButton(card) {
      var back = returnController();
      if (offerUpdate()) showUpdate(card, back);
      else search(card, back);
    }

    var BUTTON_HTML = '<div class="full-start__button selector view--uak" data-subtitle="на базі uakino і AniHub">' +
      ICON + '<span>RKino</span></div>';

    var FLAG_ICON = '<svg viewBox="0 0 24 16"><rect width="24" height="8" fill="#0057B7"/>' +
      '<rect y="8" width="24" height="8" fill="#FFD700"/></svg>';
    var FLAG_HTML = '<div class="full-start__button selector uak-flag">' + FLAG_ICON + '<span>RKino</span></div>';

    /**
     * The visible flag button opens the row of .full-start-new__buttons; the plain one goes after .view--torrent,
     * which in the current layout sits in the hidden list behind "Смотреть", so it shows up there as an item.
     */
    function addButton(e) {
      try {
        if (e.type !== 'complite') return;
        var $ = jq();
        var root = e.object.activity.render();
        var card = e.data.movie;
        var box = root.find('.full-start-new__buttons').first();
        if (box.length && !box.data('uakFlag')) {
          var flag = $(FLAG_HTML).data('uakOwn', true);
          box.data('uakFlag', flag).prepend(flag.on('hover:enter', function () {
            flag.data('uakOwn', true);
            onButton(card);
          }));
        }
        if (root.find('.view--uak').length) return;
        var btn = $(BUTTON_HTML).on('hover:enter', function () { onButton(card); });
        var torrent = root.find('.view--torrent');
        // Without .view--torrent the new layout already has the flag button; only the old one gets this.
        if (torrent.length) torrent.first().after(btn);
        else if (!box.length) root.find('.full-start__buttons').first().append(btn);
      } catch (err) {
        // Subscribe.send stops at the first throw, which would break other plugins' listeners.
        log('button failed', err && err.message);
      }
    }

    /**
     * Core re-prepends its priority button and focuses this.last || the first button on every full_start toggle (§4.9).
     * Ours takes the focus back unless another button was pressed since: core's this.last never tracks ours.
     */
    function onToggle(e) {
      if (e.name !== 'full_start') return;
      try {
        var root = Lampa.Activity.active().activity.render();
        var box = root.find('.full-start-new__buttons').first();
        var flag = box.data('uakFlag');
        if (!flag) return;
        // Core's priority copy of our own item already launches RKino; kept detached in case the priority moves.
        if (box.find('.button--priority.view--uak').length) return void flag.detach();
        if (box.children()[0] !== flag[0]) box.prepend(flag);
        flag.siblings('.selector').each(function () {
          var other = jq()(this);
          if (other.data('uakSeen')) return;
          other.data('uakSeen', true).on('hover:enter', function () { flag.data('uakOwn', false); });
        });
        if (flag.data('uakOwn')) Lampa.Controller.collectionFocus(flag[0], root);
      } catch (err) {
        log('button toggle failed', err && err.message);
      }
    }

    // Core hides the label of unfocused row buttons with 0,3,1 specificity; ours is wide, so it outranks that.
    var FLAG_CSS = '.full-start-new__buttons .full-start__button.uak-flag.selector span{display:inline}' +
      '.full-start__button.uak-flag>svg{height:1em;border-radius:0.15em}';

    var SCREEN_CSS = '.uak-series{padding:1.5em 2em}.uak-series__head{display:flex;margin-bottom:1.5em}' +
      '.uak-series__poster{width:9em;flex-shrink:0;margin-right:1.5em}.uak-series__poster img{width:100%;border-radius:.5em}' +
      '.uak-series__title{font-size:2.2em;font-weight:600}.uak-series__meta{opacity:.7;margin:.4em 0 .8em}' +
      '.uak-series__descr{opacity:.8;line-height:1.4;max-height:5.6em;overflow:hidden}' +
      '.uak-series__buttons{display:flex;margin-bottom:1em}' +
      '.uak-series__btn{padding:.5em 1em;margin-right:.8em;border-radius:.4em;background:rgba(255,255,255,.1)}' +
      '.uak-series__btn.focus{background:#fff;color:#000}' +
      '.uak-series__tabs{position:relative;display:flex;overflow-x:auto;white-space:nowrap;margin-bottom:1em;scrollbar-width:none}' +
      '.uak-series__tabs::-webkit-scrollbar{display:none}' +
      '.uak-tab{flex-shrink:0;padding:.5em 1.1em;margin-right:.6em;border-radius:1em;background:rgba(255,255,255,.08)}' +
      '.uak-tab--active{background:rgba(255,255,255,.25)}.uak-tab.focus{background:#fff;color:#000}' +
      '.uak-series__grid{display:flex;flex-wrap:wrap;margin:0 -.5em}' +
      '.uak-ep{position:relative;width:calc(' + 100 / GRID_COLS + '% - 1em);margin:.5em;border-radius:.6em;overflow:hidden;background:#1d1d1d}' +
      '.uak-ep.focus{box-shadow:0 0 0 .25em #fff}' +
      '.uak-ep__img{padding-top:56%;background-size:cover;background-position:center;opacity:.35}' +
      '.uak-ep__num{position:absolute;top:.15em;left:.35em;font-size:3.4em;font-weight:700}' +
      '.uak-ep__eye{position:absolute;top:.6em;right:.6em;width:1.6em;height:1.6em;display:none}' +
      '.uak-ep--watched .uak-ep__eye{display:block}' +
      '.uak-ep__body{position:absolute;left:0;right:0;bottom:0;padding:.6em .8em}' +
      '.uak-ep__name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.uak-ep__meta{opacity:.7;font-size:.85em}' +
      '.uak-autonext{position:fixed;right:2em;bottom:2em;z-index:50;padding:1em 1.5em;border-radius:.6em;background:rgba(0,0,0,.85)}' +
      '.uak-autonext__text{font-size:1.4em;font-weight:600}.uak-autonext__name{margin:.3em 0}.uak-autonext__hint{opacity:.6;font-size:.85em}';

    function addStyle() {
      var $ = jq();
      if (!$('#uak-style').length) $('head').append($('<style id="uak-style"></style>').text(FLAG_CSS + SCREEN_CSS));
    }

    function init() {
      addSettings();
      addStyle();
      Lampa.Component.add(SCREEN, SeriesScreen);
      Lampa.Listener.follow('full', addButton);
      Lampa.Listener.follow('full', checkRelease);
      if (Lampa.Controller.listener) Lampa.Controller.listener.follow('toggle', onToggle);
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
