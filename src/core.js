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
