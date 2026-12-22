# Фікстури

Збережені відповіді живих сайтів для парсерів і тестів (SPEC §8.0). Зібрано curl'ом 21.12.2026 (задача 01) з IP поза Україною (Cloudflare colo VIE). Нічого не обрізано: кожен файл — тіло відповіді як є.

Спільні заголовки всіх запитів: `User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36`.

## uakino

Пошук — `POST https://uakino.best/index.php?do=search`, `Content-Type: application/x-www-form-urlencoded`, `Origin: https://uakino.best`, `Referer: https://uakino.best/`, тіло `do=search&subaction=search&story=<…>` (+ `from_page=2` для сторінки 2).

| Файл | `story` | Сторінка | Що всередині |
|---|---|---|---|
| `search-dune-uk.html` | `Дюна` | 1 | 10 із 14 результатів: фільми 1984/2021/2024/2026, серіали, новини, франшиза |
| `search-dune-uk-p2.html` | `Дюна` | 2 (`from_page=2`) | 4 результати |
| `search-dune-en.html` | `Dune` | 1 | 9 результатів, сторінки 2 немає |
| `search-walking-dead.html` | `Ходячі мерці` | 1 | 10 із 19; назви з « / » |
| `search-walking-dead-p2.html` | `Ходячі мерці` | 2 (`from_page=2`) | 9 результатів |

Плейлисти — `GET https://uakino.best/engine/ajax/playlists.php?news_id=<id>&xfield=playlist&time=1766318400000`, `X-Requested-With: XMLHttpRequest`, `Referer: <URL Тайтлу>`.

| Файл | `news_id` | Тайтл | Що всередині |
|---|---|---|---|
| `playlists-film.json` | 20673 | «Дюна: Частина друга» (фільм) | 2 Озвучки, `data-id="0"`, абсолютні `https://ashdi.vip/vod/N` |
| `playlists-serial.json` | 24872 | «Дюна: Пророцтво 1 сезон» | 4 Озвучки × 6 Серій, `//ashdi.vip/vod/N` |
| `playlists-serial-single-voice.json` | 10458 | «Дюна 1 сезон» (2000) | 1 Озвучка «Кіно (1-3)», без `voice_crating` |
| `playlists-anime.json` | 18290 | «Фрірен: після кінця пригоди 1 сезон» | 7 Озвучок (одна — «субтитри \| Робота Голосом»), 150 Серій |

Сторінки Тайтлів (задача 10, 21.12.2026) — `GET <URL Тайтлу>`, `Accept-Language: uk,en;q=0.8`. Без `Accept-Language` Cloudflare відповідає 403 з челенджем «Just a moment...», з ним — 200 (`User-Agent` значення не має: `okhttp/4.12.0` теж 200).

| Файл | URL | Що всередині |
|---|---|---|
| `title-film.html` | `https://uakino.best/filmy/genre-action/20673-dyuna-chastina-druga.html` | порожній `div.playlists-ajax[data-xfname="playlist"][data-news_id="20673"]`, трейлер `iframe#pre-trailer` (YouTube), `playlist_iframe_suffix = 'geoblock=ua&'` |
| `title-serial.html` | `https://uakino.best/animeukr/anime-series/18290-frren-pslya-kncya-prigodi-1-sezon.html` | те саме для серіалу (`data-news_id="18290"`), `playlist_iframe_suffix = ''` |
| `title-film-iframe.html` | `https://uakino.best/filmy/genre_comedy/8131-kompyuter-v-krosvkah.html` | фільм без `playlists.php` (`{"success":false,"message":"ERR_NOT_DATA"}`): без `playlists-ajax`, Плеєр — `iframe#pre-ashdivip[src="https://ashdi.vip/vod/312277"]`, Озвучка — у `.film-info` «Озвучення:» |

«Рейтинг озвучень» (задача 09 Екрана Серій, 21.12.2026) — те, що запитує `ShowVoiceStats()` у JS сторінки Тайтлу: `POST https://uakino.best/engine/ajax/voice_statsr.php`, тіло `id=<news_id>&action=dostats`, `X-Requested-With: XMLHttpRequest`, `Origin: https://uakino.best`, `Referer: <URL Тайтлу або https://uakino.best/>`, `Accept-Language: uk,en;q=0.8`. Сайт додає ще `user_hash` (`dle_login_hash` сторінки) — сервер відповідає й без нього. Без `X-Requested-With` — 200 з тілом `error`; без `Origin` — 403 «Just a moment...».

| Файл | `id` | Що всередині |
|---|---|---|
| `voice-stats-anime.html` | 18290 | 6 рядків «Студія (NN.NN%)» + `num_N`; «субтитри \| Робота Голосом» окремого рядка не має |
| `voice-stats-serial.html` | 24872 | 4 Озвучки «Дюна: Пророцтво» |
| `voice-stats-film.html` | 20673 | 2 Озвучки фільму, назви = `data-voice` плейлиста |
| `voice-stats-single.html` | 10458 | одна Озвучка «Кіно (100%)» (у плейлисті «Кіно (1-3)», без `voice_crating`) |
| `voice-stats-empty.html` | 8131 | «Недостатньо даних для рейтингу озвучень…», рядків немає |

## ashdi

`GET https://ashdi.vip/vod/<N>`, `Referer: https://uakino.best/`. curl потребував `-k`: ланцюжок сертифіката `ashdi.vip` закінчується коренем, якого немає в trust store macOS (SPEC §11 п. 8); сам сертифікат — `CN=*.ashdi.vip`, видавець SSL.com.

| Файл | N | Звідки N |
|---|---|---|
| `ashdi-serial.html` | 151834 | `playlists-serial.json`, DniproFilm, Серія 1 |
| `ashdi-film.html` | 124579 | `playlists-film.json`, «багатоголосий закадровий» |

`ashdi-master.m3u8` (22.12.2026, Node `fetch`, `User-Agent: Mozilla/5.0`) — HLS-master з `file` сторінки `https://ashdi.vip/vod/104245` («Фрірен», FanVoxUA, Серія 1): три варіанти 1920x1080 / 1280x720 / 854x480 з абсолютними URI, звук у самих варіантах.

## AniHub

| Файл | Запит |
|---|---|
| `anihub-openapi.json` | `GET https://dev.anihub.in.ua/openapi.json` |
| `anihub-search-imdb-frieren.json` | `GET https://api.anihub.in.ua/anime?imdb_id=tt22248376&page_size=20` |
| `anihub-search-imdb-aot.json` | `GET https://api.anihub.in.ua/anime?imdb_id=tt2560140&page_size=20` |
| `anihub-search-imdb-your-name.json` | `GET https://api.anihub.in.ua/anime?imdb_id=tt5311514&page_size=20` |
| `anihub-search-name-frieren.json` | `GET https://api.anihub.in.ua/anime?search=Sousou+no+Frieren&page_size=20` |
| `anihub-search-name-aot.json` | `GET https://api.anihub.in.ua/anime?search=Атака+титанів&page_size=20` (стор. 1 із 2) |
| `anihub-search-name-your-name.json` | `GET https://api.anihub.in.ua/anime?search=Твоє+ім'я&page_size=20` |
| `anihub-episode-sources.json` | `GET https://anihub.in.ua/api/anime/4802/episode-sources`, `X-API-Key: sha256hex(ANIHUB_SALT + '_2026-12-21')` |
| `anihub-dub-ratings.json` | `GET https://anihub.in.ua/api/anime/4802/dub-ratings`, `X-API-Key` як вище (21.12.2026): 7 Студій з `average`, `votes`, `viewers`; FutaShine — `average: null`, `votes: 0` |
| `anihub-dub-ratings-empty.json` | те саме для 6290 (спешл «Атаки титанів»): `items: []` |

`dub-ratings` знайдено в бандлі сайту (`/_next/static/chunks/*.js`, модуль з `fetchDubRatings` / `rateDub` / `removeDubRating` / `resolveStudioLabels`): `GET /anime/${id}/dub-ratings` через axios-клієнт з `baseURL` `/api` і тим самим інтерцептором `X-API-Key`. Без ключа — 404 (HTML nginx). Саме його плеєр сайту показує як «★ 5 /5» і «👁 11» біля Студії.

`anihub-episode-sources.json` (≈500 КБ, переважно `subtitles[]` у Серіях fenix) — Тайтл 4802 «Фрірен», 1 сезон, де є всі три Плеєри.

## fenix

| Файл | Запит |
|---|---|
| `fenix-player.html` | `GET <vod_url>` Серії 1 Студії Amanogawa з `anihub-episode-sources.json`, `Referer: https://anihub.in.ua/` |
| `fenix-episode.json` | `GET https://fenixplay.xyz/api/playback/friren-shcho-provodzhaye-v-ostannyu-put/episodes/tv/1`, `X-Fenix-Playback: <playback.token з fenix-player.html>`, той самий `User-Agent` |

`fenix-master.m3u8` (22.12.2026, Node `fetch`) — HLS-master Серії 1 Amanogawa (`hls_master_url` + `&token=`): звук окремою доріжкою `#EXT-X-MEDIA:TYPE=AUDIO`, варіанти 1080p HEVC і 480p AVC з відносними URI. Медіа-токени в ньому діють 24 год.

Токени в `fenix-player.html` (`playback.token`, `FENIX_MEDIA_ACCESS.token`, `FENIX_EMBED_SITE`) прострочені з 22.12.2026; для тестів важлива лише їхня форма.

## Не в git

`fixtures/site/` і `fixtures/fenix-js/` (у `.gitignore`) — завантажені JS-бандли й сторінки для дослідження: JS AniHub із сіллю, `player.js` uakino, сторінки Тайтлів uakino, отримані curl'ом задачею 01.
