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
