# ТЗ: плагін UAKino Lite для Lampa

**Версія:** 1.6 · 21.12.2026
**Призначення:** особистий плагін для Lampa на Android TV. Він знаходить фільм або серіал на uakino та на AniHub (лише аніме), дає вибрати Озвучку й Серію і запускає відтворення. Жодних сторонніх серверів.
**Терміни:** [GLOSSARY.md](GLOSSARY.md) (Картка, Екран Картки, Джерело, Джерело за замовчуванням, Тайтл, Франшиза, Сезон, Студія, Озвучка, Серія, Плеєр, Програвач).
**Рішення:** [docs/adr/](docs/adr/) і журнал у §12.

**Що змінилося від 1.5** (задача 10, сторінки Тайтлів uakino curl'ом):
- §4.4: запасний варіант — звичайний шлях для фільмів: 22 з 35 фільмів вибірки не мають `playlists.php` (`ERR_NOT_DATA`) і показують `iframe#pre-ashdivip` на сторінці; сторінку Тайтлу Cloudflare віддає лише з `Accept-Language`; назва Озвучки — з «Озвучення:»; помилка мережі `playlists.php` теж веде на сторінку;
- §4.4: Плеєри інших хостів — `data-file` і `iframe[id^="pre-"]` (крім `pre-trailer`), пропускаються з логом під `uak_debug`;
- §8.2: dev-проксі ходить у мережу через глобальний `fetch` (Cloudflare не пускав `node:https`), у пісочниці Claude — з `NODE_USE_ENV_PROXY=1`;
- §11 п. 5 і 6 закрито.

**Що змінилося від 1.4** (задача 03, звірка з джерелами Lampa):
- §3: `search` віддає `ok(titles, auto)`; помилки Джерела — `{status, message, site}` або `{code}`; скасування гасить колбеки Джерела через спільний `request`;
- §4.2: сторінка 2 — для кожного запиту з повною першою сторінкою, після оригінальної назви;
- §4.7: контролер для «Назад» береться в момент натискання; `Loading.stop()` — перед `Select.show`; власний стек — бо вбудований є лише з жовтня 2026 і лише з `nohide`;
- §4.8: формула hash — як у ядрі Lampa (online_mod з нею не збігається); зовнішній Програвач бачить лише `playlist` з об'єкта `play()`;
- §4.9: скасування й помилка на вкладеному рівні повертають на поточний рівень меню.

**Що змінилося від 1.3** (фікстури curl, задача 01, §8.0):
- uakino: назва Тайтлу — з `.deck-title` (у `a.movie-title` немає «N сезон»); варіанти назви через « / » і латинські двійники; сторінка 2 не гарантує всіх сезонів;
- `playlists.php`: фільм без `.playlists-lists`, `original` без урахування регістру, не додавати `geoblock=ua`, новий запасний варіант через `data-xfname`;
- AniHub: пошук за IMDb не дає OVA й фільмів з власним IMDb ID; OpenAPI — на `dev.anihub.in.ua`; сервер приймає будь-який непорожній `X-API-Key`; Студія AniHub = `studio_slug`; `original` для ashdi-субтитрів;
- fenix: токен прив'язаний до `User-Agent`; master — 1080p HEVC + 480p AVC;
- §11: Referer для ashdi сервер не перевіряє; нові питання 8–10.

**Що змінилося від 1.2** (сесія 21.12.2026, §12):
- Озвучка = Студія × Плеєр; рівень AniHub називається «Тайтл», а не «Сезон»;
- Джерело за замовчуванням — те, де Картку востаннє дивились; вибір зберігається в одному ключі `uak_choices` (LRU 200);
- hash прогресу — формула ядра Lampa (з `':'` для сезонів > 10);
- рівень «Озвучка» не пропускається, якщо він перший видимий і є інше Джерело;
- ADR 0001–0003 записано; збір фікстур — крок 0 розробки (§8.0).

**Що змінилося від 1.1.** Вимоги тепер спираються на живі сайти (фікстури в `fixtures/`):
- uakino: Cloudflare, окрема сторінка на кожен сезон, `playlists.php` для фільмів і серіалів;
- AniHub: плеєри віддає лише внутрішній API;
- Lampa: заголовки в `native()`, лінивий плейлист.

Автоматичний перехід AniHub → uakino прибрано, натомість Джерела перемикаються вручну. Також:
- moonanime виключено;
- лінивий плейлист, прогрес перегляду і підсвічування останньої Озвучки перейшли у v1;
- кеш перенесено у v1.1.

---

## 1. Мета і межі

### 1.1. Мета
На Екрані Картки з'являється кнопка **«UAKino»**. Вона робить таке:
1. шукає Тайтли для Картки в Джерелі за замовчуванням (де Картку востаннє дивились; інакше для аніме — AniHub, для решти — uakino). На інше Джерело користувач перемикається вручну;
2. показує вибір Тайтлу / Сезону → Озвучки → Серії. Рівні, де варіант лише один, пропускаються (виняток — §4.7);
3. відтворює відео у вбудованому Програвачі Lampa: з плейлистом Серій і збереженням прогресу.

### 1.2. Обов'язкові вимоги
- Один файл `.js` на ES5: без `async/await`, стрілочних функцій, `class`, `Promise`, `fetch`.
- Ні проксі, ні серверів, ні телеметрії, ні підписок. Усі запити йдуть напряму з пристрою. Виняток — dev-проксі на `localhost`, лише для розробки (§8).
- Логін і пароль від сайтів не потрібні й не зберігаються, cookies теж не зберігаються.
- Стан мінімальний: налаштування (§4.10), збережений вибір Картки (Джерело + Озвучка, §4.7), прогрес (через `Lampa.Timeline`).

### 1.3. Поза межами v1
- Торенти й Toloka.
- Інші Джерела (uaserials, uafix, eneyida тощо). Інтерфейс `SOURCES` (§3) дозволяє додати їх пізніше.
- AniHub для не-аніме.
- Плеєр moonanime (ADR 0003).
- Кеш (v1.1) і субтитри як окремі доріжки (v1.2).
- Авторизація на сайтах і синхронізація між пристроями.

---

## 2. Цільові платформи

| Платформа | Статус | Мережа |
|---|---|---|
| Lampa APK на Android TV | **основна** | `Lampa.Reguest().native()` → `AndroidJS.httpReq` (нативний HTTP, довільні заголовки, без CORS) |
| Веб-Lampa на ПК | **лише dev** | через dev-проксі на `localhost` (§8.2) |
| Tizen / webOS | не підтримується | — |

**Визначення платформи:** `Lampa.Platform.is('android') && typeof AndroidJS !== 'undefined'`. Native-запити працюють, лише коли versionCode APK ≥ 16. Якщо це не так, `native()` повертає `{responseText: "No Native request"}`.

**Не-Android без dev-проксі.** Щоразу при натисканні кнопки показувати Noty «UAKino: потрібен Android-застосунок Lampa» і нічого не робити.

**Геоблок.** Частину контенту сайти віддають лише українським IP. Користувач в Україні, тож прямі запити — правильний варіант.

---

## 3. Архітектура

```
src/core.js      — чисті функції без Lampa.* (парсери, ранжування, sha256, побудова дерев меню)
src/plugin.js    — мережа, UI, плеєр, налаштування, init
dist/uakino-lite.js = cat src/core.js src/plugin.js
```

`core.js` наприкінці робить `if (typeof module !== 'undefined') module.exports = {...}`, щоб його можна було тестувати в Node.

**Модулі:**
```
config      — DEFAULT_HOST, ANIHUB_* константи, DEBUG, ключі Storage
net         — request(url, opts, ok, err)
util        — abs(), doc(), norm(), log(), fail()
sha256      — sha256hex(str), для ключа AniHub
uakino      — search → parseSearch → groupSeasons/rank → playlist(newsId) → parsePlaylist
anihub      — search(imdb | назви) → franchise → episodeSources(id) → parseSources
players     — ashdi(url) → m3u8; fenix(vodUrl) → m3u8
menu        — стек рівнів, «Назад», «Інше джерело», підсвічування останньої Озвучки
play        — Lampa.Player.play/playlist з лінивими url, Timeline
settings    — Lampa.SettingsApi
init        — Listener('full', complite) → кнопка
```

**Інтерфейс Джерела.** Обидва Джерела віддають однакову структуру, тож меню й плеєр від Джерела не залежать:
```js
var SOURCES = {
  uakino: { name: 'UAKino', search: function (card, ok, err) {}, open: function (title, ok, err) {} },
  anihub: { name: 'AniHub', search: function (card, ok, err) {}, open: function (title, ok, err) {} }
};
// search → ok([Title], auto); Title = { source, id, title, year, season, kind, url? }
//   [Title] — у порядку меню; auto — Тайтл для автовибору (§4.3, §4.5) або null; [] — нічого не знайдено
// open   → ok([Voice]); Voice (= Озвучка) = { name, studio, player, original (bool), episodes: [Episode] }
//   name — як на сайті ("DniproFilm (1-20)"); studio — нормалізована назва Студії (§4.7)
// Episode = { n, title, resolve: function (ok, err) }   // resolve → { url, quality? }
// err → { status, message, site } (мережа, §4.1; site — для тексту Noty) або { code } ('playlist', 'nofile', 'encoded')
```
Джерела ходять у мережу лише через `request` плагіна. Крок потоку (пошук, `open`, `resolve`) іде під лоадером; скасування гасить колбеки всіх запитів цього кроку, тож наступні запити Джерела вже не стартують. Парсери в `core.js` повертають Серії з `file` замість `resolve`, а `resolve` додає Джерело.

**Джерело за замовчуванням.**
1. Якщо в `uak_choices` для Картки є `source` і це Джерело зараз доступне — воно.
2. Інакше: якщо `isAnime(card)` і `uak_anihub` увімкнено — AniHub, інакше uakino.

Для не-аніме AniHub не пропонується взагалі; збережений `source: 'anihub'` при вимкненому `uak_anihub` ігнорується.

### 3.1. Потік даних

```
[Картка] → кнопка «UAKino»
  → Джерело за замовчуванням .search(card)
      ├─ 0 Тайтлів     → меню: [→ Шукати на <інше>] + «нічого не знайдено» (або Noty, якщо іншого немає)
      ├─ фільм         → автовибір (§4.3) або меню Тайтлів
      └─ серіал        → меню «Сезон» (uakino) / «Тайтл» (AniHub), якщо Тайтлів > 1
  → .open(Title) → меню «Озвучка» (якщо > 1 або це перший видимий рівень, §4.7) → меню «Серія» (для серіалу)
  → Episode.resolve() → Lampa.Player.play(...) + playlist з лінивими url сусідніх Серій
```
Перше меню, яке бачить користувач, починається з пункту **«→ Шукати на <інше Джерело>»** (лише для аніме).

---

## 4. Модулі

### 4.1. Мережа (`request`)

```js
// opts: { post, ajax, referer, origin, headers, timeout }
function request(url, opts, ok, err) { ... }
```
- На Android запити йдуть через `net.native(url, ok, err, post, params)`. Об'єкт `params` повністю серіалізується в `AndroidJS.httpReq`, тому заголовки доходять як є:
  - `params.headers`: `User-Agent`, `Referer`, `Origin`, `X-Requested-With`, `X-API-Key`, `X-Fenix-Playback`, `Accept-Language`;
  - `params.dataType: 'text'` — відповідь приходить сирим рядком;
  - `params.timeout: 20000` задається для кожного запиту. `net.timeout()` діє лише на наступний запит, тому його не використовуємо.
- POST: рядок `post` надсилається як `application/x-www-form-urlencoded`, а заголовок `Content-Type` задаємо явно.
- Помилки. `err` отримує нормалізований `{status, message}`:
  - native на Android повертає `{status, message}` без тіла відповіді: 0 означає мережу або таймаут, 403, 429 тощо — код сервера; `message` починається з `"request error: "`;
  - старий APK або немає `AndroidJS`: `{responseText: "No Native request"}` **без `status`** → нормалізуємо в `status: 0`;
  - dev-шлях (`$.ajax`): `err(jqXHR, exception)` → `status = jqXHR.status` (0 — мережа/таймаут), `message = exception`;
  - для 429 є окремий текст (§4.9).
- Відповідь із заголовком **`Content-Length` > 2 МіБ** native підміняє рядком `"[Response too large, skipped]"` і віддає його через **success**-колбек (chunked-відповіді приходять повністю). `request` перевіряє рядок у success і трактує його як помилку зі `status: -1`.
- Скасування. `request` повертає свій `Lampa.Reguest` (новий на кожен запит; спільний `Lampa.Network` не чіпаємо). `net.clear()` не перериває запит, а лише гасить його колбеки. Тому `Lampa.Loading.start(cancel)` у `cancel` робить `net.clear()` і сам викликає `Lampa.Loading.stop()`.
- Dev-режим. Якщо платформа не Android, а в `Storage` задано `uak_dev_proxy` (без UI), запит іде через `net.silent()` на `<proxy>?url=<enc>`, а заголовки передаються в `X-Uak-H-*` (§8.2).
- Повторів у v1 немає.

### 4.2. uakino: пошук

```
POST {host}/index.php?do=search
Origin: {host}                      ← без нього Cloudflare віддає 403
Content-Type: application/x-www-form-urlencoded
X-Requested-With не потрібен

do=search&subaction=search&story=<urlencoded>
```
**Запити:**
1. Українська назва (`title` / `name`).
2. Оригінальна назва (`original_title` / `original_name`), якщо вона відрізняється. Пошук англійською на uakino працює.
3. Якщо перша сторінка повна (10 результатів), додатково запитуємо сторінку 2 (`from_page=2` у тілі запиту). Так знаходиться більше сезонів довгих серіалів, але не обов'язково всі: пошук DLE ранжує за релевантністю, і новини та спін-офи займають місця. Фікстура: «Ходячі мерці» — 19 результатів на 2 сторінках, з 11 сезонів основного серіалу лише 1, 3, 5, 6; англійською («The Walking Dead») — 30 результатів на 3 сторінках, серед них сезон 11.

Загальна кількість результатів — у `.berrors` («За Вашим запитом знайдено N відповідей»), пагінація — `.navigation`. Без `Origin` сервер відповідає 403 (перевірено 21.12.2026).

Запити йдуть **по черзі** з раннім виходом: для фільму, щойно накопичені результати дають автовибір (§4.3), решту запитів не робимо. Порядок: укр. назва (стор. 1) → оригінальна (стор. 1) → стор. 2 кожного з них, якщо його перша сторінка повна. «Повна» рахується за всіма `div.movie-item.short-item`, разом із новинами. Найгірший випадок — 4 POST поспіль. Якщо пізніший запит падає, а щось уже знайдено, показуємо знайдене; помилка першого запиту — Noty.

Результати об'єднуються й дедуплікуються за URL.

**Парсинг (`parseSearch`)**, фікстури `search-dune-uk.html`, `search-dune-uk-p2.html`, `search-dune-en.html`, `search-walking-dead.html`, `search-walking-dead-p2.html`:
- Картка результату — `div.movie-item.short-item`. Елементи `a.full-movie` слайдера зверху не є результатами.
- Посилання й назва:
  - посилання — `a.movie-title[href]`, URL абсолютний;
  - назва — текст `.movie-desc .deck-title` (повна, з «N сезон»: «Дюна: Пророцтво 1 сезон»). Текст самого `a.movie-title` для цього не годиться: він без «N сезон» («Дюна: Пророцтво») і обрізаний для довгих назв;
  - назва українською, але інколи містить кілька варіантів через « / »: «І мертві підуть / Ходячі мерці 6 сезон», «Ходячі мерці: Світ за межами / І Мертві Підуть: Світ за межами 2 сезон». «N сезон» стоїть у кінці, після останнього варіанта;
  - у назвах трапляються латинські двійники кириличних літер: «І мертві підуть / Ходячi мерцi 11 сезон» (латинська `i`);
  - назва може містити HTML-сутності (`&quot;Дюна&quot; Ходоровського`); DOMParser їх розкодовує.
- Рік: `.movie-desk-item`, де `.fi-label` = «Рік виходу:», значення в `.deck-value a`. У новин і франшиз рік порожній (`.deck-value` без `a`).
- Шлях URL:
  - відкидаємо `/news/` і `/franchise/`;
  - `news_id` — це число на початку останнього сегмента (`/20673-dyuna-chastina-druga.html` → `20673`).
- Сезон: `(\d+)\s*сезон` у назві з `.deck-title`. Slug URL для цього ненадійний: «Діти Дюни 1 сезон» має URL `/10459-dti-dyuni.html`. `kind` = `serial`, якщо Картка серіальна, інакше `movie`.

```js
{ source: 'uakino', id: 20673, title: 'Дюна: Частина друга', year: 2024, season: null, url: '…' }
```

### 4.3. uakino: зіставлення з Карткою

Нормалізація назви: нижній регістр, лише літери й цифри, `ё → е`, прибрати «N сезон» і «(N сезон)». У словах, де є кирилиця, латинські двійники (`a c e i o p x y`) замінюються кириличними (§4.2: «Ходячi мерцi»). Назва uakino з « / » розбивається на варіанти, і з Карткою порівнюється кожен; Тайтл отримує найкращі бали серед варіантів.

**Фільм** (ранжування):

| Умова | Бали |
|---|---|
| нормалізована назва = нормалізована укр. або оригінальна назва Картки | +3 |
| інакше: одна містить іншу | +1 |
| рік збігається | +2 |
| рік ±1 | +1 |
| рік відрізняється більше ніж на 1 | −1 |

Автовибір спрацьовує, коли бали ≥ 5 і в другого результату їх менше. Інакше показуємо меню з топ-20 у форматі `Назва (рік)`.

**Серіал** (`groupSeasons`):
1. Залишаємо Тайтли, у яких нормалізована назва без «N сезон» дорівнює назві Картки (укр. або оригінальній). Якщо таких немає, показуємо меню з усіх результатів, як для фільму.
2. Відкидаємо Тайтли з роком, меншим за рік `first_air_date` (з допуском −1).
3. Сортуємо за номером сезону. Тайтл без номера вважається сезоном 1.
4. Якщо Тайтл один, меню «Сезон» пропускаємо. Інакше пункти мають вигляд «Сезон N (рік)».

### 4.4. uakino: плейлист Тайтлу (`open`)

Обґрунтування — ADR 0002. Спершу — `playlists.php`, без сторінки Тайтлу:
```
GET {host}/engine/ajax/playlists.php?news_id=<id>&xfield=playlist&time=<Date.now()>
X-Requested-With: XMLHttpRequest      ← єдиний обов'язковий заголовок
Referer: <URL Тайтлу>                 ← не обов'язковий, але надсилаємо
→ { "success": true, "response": "<div class=\"playlists-player\">…</div>" }
```
Без `X-Requested-With` сервер відповідає HTTP 200 з тілом `Error` (не JSON). Будь-яке тіло, що не розбирається як JSON, — це помилка.

**Розбір `response`.** Фікстури `playlists-{film,serial,serial-single-voice,anime}.json`:
- **Серіал** (`serial`: 4 Озвучки по 6 Серій; `serial-single-voice`: 1 Озвучка; `anime`: 7 Озвучок, одна з них субтитри):
  - Озвучки: `.playlists-lists .playlists-items li[data-id]`, текст — назва Озвучки, наприклад «DniproFilm (1-6)». Пропускаємо `li.voice_crating` («Рейтинг озвучень»); у серіалі з однією Озвучкою його немає.
  - Серії: `.playlists-videos .playlists-items li[data-file][data-id][data-voice]`, текст — «Серія N», `data-voice` — назва Озвучки без «(1-6)».
  - Серія належить Озвучці з таким самим `data-id`; у фікстурах `data-id` = `0_<i>`.
- **Фільм** (`film`): `.playlists-lists` порожній. Кожен `li[data-file]` у `.playlists-videos` — окрема Озвучка, `data-id="0"`, назва — текст `li` (= `data-voice`), наприклад «Дубляж Postmodern». `li.voice_crating` тут лежить у `.playlists-videos` і відсіюється тим, що в нього немає `data-file`.
- **Кілька рівнів.** JS сайту (`templates/uakino/playlists/player.js`) підтримує кілька блоків `.playlists-items` у `.playlists-lists` (наприклад, сезон → Озвучка) з ієрархічними `data-id` (`0_1` → `0_1_2`). У фікстурах такого немає. Якщо трапиться, Серія належить листку з рівно таким самим `data-id`, а назва Озвучки — назви рівнів через « · ».
- `data-file`:
  - у серіалах `//ashdi.vip/vod/N` → додати `https:`;
  - у фільмах — абсолютні `https://ashdi.vip/vod/N`.
  - Сайт додає до URL Плеєра `?geoblock=ua&` (`playlist_iframe_suffix`). Плагін цього **не робить**: з цим параметром ashdi поза Україною віддає сторінку «Плеєр недоступний для перегляду в цій країні» замість Плеєра.
- `original = true`, якщо в назві Озвучки є «субтитри» або «оригінал» **без урахування регістру**: у фікстурі `anime` Озвучка називається «субтитри | Робота Голосом (1-5)».
**Запасний варіант: сторінка Тайтлу.** `success != true` (зокрема `{"success":false,"message":"ERR_NOT_DATA"}`), порожній плейлист або помилка мережі ведуть до GET сторінки Тайтлу (URL з пошуку, переписаний на `uak_host`).
- Це не рідкість: 21.12.2026 з 35 фільмів вибірки 22 не мали `playlists.php` (переважно нові й перезалиті, «Старий плеєр … змінено на новий плеєр»), а серіали й аніме (10 з 10) мали (§11 п. 5).
- Запит: `Accept-Language: uk,en;q=0.8` **обов'язковий** — без нього Cloudflare відповідає 403 з челенджем «Just a moment...» (пошук і `playlists.php` пропускає і без нього). `Referer: {host}/`. `User-Agent` значення не має.
- Сторінки бувають двох видів (фікстури `title-film.html`, `title-serial.html`, `title-film-iframe.html`):
  - з `div.playlists-ajax[data-news_id][data-xfname]` — порожнім, сайт сам наповнює його через той самий `playlists.php` (`xfield=<data-xfname>`, `time=<dle_edittime>`); iframe Плеєра немає;
  - без `playlists-ajax`, з `<iframe id="pre-ashdivip" src="https://ashdi.vip/vod/N">` у `.full-text` (без `geoblock=ua`). Там же `iframe#pre-trailer` — трейлер YouTube.
- Порядок (`parseTitlePage` у `core.js`):
  1. якщо в сторінці вже є `.playlists-player` (сайт ставить `data-uk-prepared`), розбираємо його тим самим парсером, що й відповідь `playlists.php`;
  2. якщо `data-xfname` ≠ `playlist`, повторюємо `playlists.php` з `xfield=<data-xfname>`; якщо й він порожній — крок 3;
  3. `iframe[src*="ashdi"]` / `iframe[data-src*="ashdi"]` → одна Озвучка з однією Серією. Назва Озвучки — `.film-info .fi-item`, де `.fi-label` = «Озвучення:», значення `.fi-desc` («багатоголосий закадровий | LeDoyen»); якщо його немає — «ashdi».
- 403 від Cloudflare, будь-яка інша помилка сторінки або нічого не знайдено → «плейлист не отримано». Кроки 1–2 у вибірці не траплялися (усі `data-xfname="playlist"`, жодного `data-uk-prepared`), але JS сайту (`templates/uakino/playlists/player.js`) їх підтримує.
- Часті GET сторінок Cloudflare обмежує: ≈15 сторінок за ≈15 с → 429. Плагін робить не більше однієї сторінки на `open`.

Плеєр для `ashdi.vip` — `ashdi`. Інші хости в v1 не підтримуються: такі Серії пропускаємо, а під `uak_debug` логуємо `skipped: player not supported <url>`. Інший Плеєр — це `data-file` не на `ashdi.vip` (у `playlists.php` чи в Плеєрі на сторінці) або `iframe[id^="pre-"]` на сторінці, крім `pre-trailer` (id Плеєра має вигляд `pre-<хост без крапок>`). 21.12.2026 у 45 Тайтлах (571 `data-file` і 19 iframe) траплявся лише `ashdi.vip` (§11 п. 6).

### 4.5. AniHub: пошук (`search`)

Публічний API `https://api.anihub.in.ua` працює без ключа, ліміт — 40 запитів/хв з IP (сторінка `https://dev.anihub.in.ua/api-docs`). Схема — у фікстурі `anihub-openapi.json` (з `https://dev.anihub.in.ua/openapi.json`; `api.anihub.in.ua/openapi.json` відповідає 404, а `/docs` перенаправляє на `dev.anihub.in.ua/api-docs`), відповіді — у фікстурах `anihub-search-imdb-*.json` і `anihub-search-name-*.json`.

**Відповідь `/anime`:** `{ total, page, page_size, total_pages, next_page, previous_page, items: [Anime] }`. `page_size` — не більше 20. Порядок `items` не за роком (сортуємо самі). Пошук `search` нечіткий (pg_trgm), тож разом з потрібним Тайтлом приходять чужі («Sousou no Frieren» → ще й «Souten no Ken»), і ранжування з §4.3 обов'язкове.

**`isAnime(card)`:**
- у `card.genres` є `id === 16`;
- **і** виконується одне з двох: `card.original_language` ∈ {`ja`, `zh`, `ko`} **або** `card.origin_country` / `card.production_countries[].iso_3166_1` містить `JP`, `CN` чи `KR`.

**IMDb ID** береться так: `card.imdb_id || (card.external_ids && card.external_ids.imdb_id)`.

**Порядок спроб:**
1. Є IMDb ID → `GET /anime?imdb_id=<tt…>&page_size=20`. Результат — усі Тайтли з цим самим IMDb ID: TV-сезони, частини, `tv_special`, `special`. OVA й фільми з власним IMDb ID сюди **не** потрапляють: для «Атаки титанів» за IMDb — 10 записів, за назвою — 32 (OVA «Без жалю» має `tt4032858`, фільми — свої ID). Серед результатів бувають записи з `has_ukrainian_dub: false` («Твоє ім'я: Ролики Suntory»).
2. Немає IMDb ID або результат порожній → `GET /anime?search=<оригінальна назва>&page_size=20`, потім те саме з українською назвою. Далі ранжування з §4.3, де за назви беремо `title_original`, `title_english` і `title_ukrainian`.

Фільтр `has_ukrainian_dub=true` не застосовуємо: тайтли лише із субтитрами теж показуються (§4.7).

**Поля `Anime`:**
- `id`, `slug`;
- назви: `title_ukrainian`, `title_original` (ромаджі), `title_english`;
- `type`: `tv`, `tv_special`, `movie`, `ova`, `ona`, `special`;
- `year` — рік конкретного запису, не франшизи;
- `episodes_count`, `imdb_id`, `mal_id`.

Номера сезону й `tmdb_id` у відповіді немає (фільтр `season` у запиті є, але в записі номер не повертається).

**Меню «Тайтл» для AniHub** (не «Сезон»: у Франшизі є OVA, спешли й фільми) показує всі записи, відсортовані за `year`, а при однаковому році — за `id`. Формат пункту: `<title_ukrainian> · <Тип> · <рік>`, де Тип — TV / ONA / OVA / Спешл / TV-спешл / Фільм.
- **Фільмова Картка:** спершу записи з `type=movie`. Якщо такий запис один, його обирають автоматично, якщо кілька — показують меню.
- **Серіальна Картка:** меню з усіх записів. Якщо запис один, меню пропускається.

### 4.6. AniHub: Озвучки й Серії (`open`)

Обґрунтування — ADR 0001. Плеєри є лише у внутрішньому API сайту:
```
GET https://anihub.in.ua/api/anime/<id>/episode-sources
X-API-Key: <sha256hex(ANIHUB_SALT + '_' + YYYY-MM-DD за UTC)>
```
- `ANIHUB_SALT` — константа з бандла сайту (модуль HTTP-клієнта, функція, що ставить `X-API-Key` і `X-Api-Key` в інтерцепторі axios), лежить у config. Дата — `new Date().toISOString().split("T")[0]`, тобто UTC. Без заголовка сервер відповідає 404 (HTML nginx).
- Станом на 21.12.2026 сервер перевіряє лише наявність непорожнього `X-API-Key`: сіль без хешу, ключ за вчорашню дату і просто `x` теж дають 200. Сам бандл без `crypto.subtle` надсилає сіль без хешу. Ми все одно надсилаємо правильний ключ, як сучасний браузер: перевірку можуть увімкнути будь-коли.
- Ключ генерує власна реалізація SHA-256 на ES5 (`core.js`, ≈2 КБ), її перевіряє юніт-тест на відомому векторі.
- Параметр `season` не передаємо: кожен сезон франшизи — окремий `id`.
- URL і сіль зберігаються в константах, а запит і статус логуються під DEBUG.

**Відповідь** (фікстура `anihub-episode-sources.json`, Тайтл 4802 «Фрірен», 1 сезон: 7 груп ashdi, 7 fenix, 9 moonanime) має ключі `moonanime`, `ashdi`, `fenix`, `fenix_mini`, `fenix_editions`, `fenix_embed_url`, `filler_episodes`, `recap_episodes`, `statistics`. Кожен Плеєр — це масив груп, по одній на Студію; Серії групи — у `episodes`:

| Плеєр | Група | Серія | Посилання |
|---|---|---|---|
| ashdi | `id`, `studio_name`, `display_name`, `studio_slug`, `studio_brands[]`, `voice_type` (`null` або `subtitles`), `season_number`, `episodes_count` | `episode_number`, `display_episode_number`, `title`, `url`, `ashdi_episode_id` | `https://ashdi.vip/vod/<N>` |
| fenix | те саме, але `display_name` = `null`; + `track_kind` (`dub`/`english`/`original`), `language` (`uk`/`en`/`ja`), `voice_type` (`dub`/`sub+dub`/`original`), `edition` (`tv`), `embed_url` | `episode_number`, `display_episode_number`, `title`, `edition`, `language`, `track_type`, `track_label`, `vod_url`, `fenix_episode_id`, `subtitles[]` | `https://fenixplay.xyz/vod/<підписаний токен>` |
| moonanime | — | — | **ігнорується** (ADR 0003) |

**Меню «Озвучка».** Кожна пара «Студія + Плеєр» — окрема Озвучка й окремий пункт: `<display_name || studio_name> · ashdi` / `· fenix`. У fenix `display_name` завжди `null`, тож там береться `studio_name`.

`original = true`:
- для ashdi — коли `voice_type == 'subtitles'` (група «субтитри | Робота Голосом», `display_name` «Субтитри · Рідний голос»);
- для fenix — коли `track_kind != 'dub'` або `language != 'uk'` (групи «English» і «Оригінал»).

**Студія AniHub.** Назви однієї Студії в різних Плеєрах відрізняються: ashdi `InariDuB` / `display_name` «Inari» проти fenix «Inari Dub»; ashdi `studio_name` «Робота Голосом» / `display_name` «Рідний голос» проти fenix «Рідний голос». Спільний у них `studio_slug` (`inari`, `robota-holosom`, `fanwoxua`). Тому `studio` для Озвучки AniHub (§4.7) = `studio_slug`, а для груп з `original = true` — `studio_slug + ':sub'`, бо субтитри й дубляж однієї Студії мають той самий slug. Якщо `studio_slug` = `null` (fenix «English», «Оригінал»), береться нормалізована `studio_name`.

### 4.7. Меню (`menu`)

- **Рівні:** Тайтли / Сезон (uakino) / Тайтл (AniHub) → Озвучка → Серія. Рівень, де пункт лише один, пропускається.
  - **Виняток:** рівень «Озвучка» з одним пунктом показується, якщо він був би першим видимим рівнем **і** є інше Джерело. Інакше «→ Шукати на <інше>» нема де показати (A2). Для не-аніме або при `uak_anihub = false` — одразу відтворення (T1).
- **«Назад»** повертає на рівень вище, а з першого рівня — на Екран Картки (`Lampa.Controller.toggle('full_start')`).
  - Стек ведемо самі: `onBack` кожного рівня показує батьківський рівень. Звичайний `Lampa.Select` ховається (`hide()`) до `onSelect`, тож наступний рівень відкривається без батька. Вбудований стек батьків з'явився лише в `lampa-source@0e975aa` (16.10.2026) і працює тільки з `nohide: true`; старі збірки його не мають.
  - Контролер, на який веде «Назад» з першого рівня, беремо **в момент натискання кнопки**, до `Loading.start`: після `start` це `'loading'`, а при запуску зі списку «Смотреть» — `'select'` (уже закритий список). `'select'`, `'loading'` або порожнє значення замінюємо на `'full_start'`.
  - `Lampa.Loading.stop()` сам перемикає на контролер, збережений у `start`. Тому `stop()` викликаємо **до** `Select.show` (інакше він забере фокус у меню) і не більше одного разу на крок (пізній колбек після скасування — інакше повторне перемикання).
  - Рівень, на якому сталася помилка або скасування, показується знову; якщо рівнів ще немає — Екран Картки.
- **Перший видимий рівень** для аніме починається з пункту **«→ Шукати на <інше Джерело>»**. Він запускає `search` іншого Джерела з тією самою Карткою і **замінює** стек меню, а не додає рівень: «Назад» з першого рівня нового Джерела веде на Екран Картки.
- **Порядок Озвучок:** спершу українські, потім `original` з позначкою «· оригінал / субтитри». Субтитри як доріжки в Програвач у v1 не передаються (див. v1.2).
- **Збережений вибір Картки.**
  - Один ключ `uak_choices` = `{ '<movie|tv>_<card.id>': { source, studio, player, t } }`. Тип у ключі, бо TMDB id фільму й серіалу перетинаються. Понад 200 записів — витискається найстаріший за `t` (LRU).
  - Записується **лише на старті відтворення**: перемикання Джерела без перегляду нічого не змінює.
  - `source` визначає Джерело за замовчуванням (§3).
  - `studio` — нормалізована назва Студії: без дужок у кінці («DniproFilm (1-20)» → «dniprofilm»), нижній регістр, лише літери й цифри. Для AniHub — `studio_slug` (§4.6).
  - У меню «Озвучка» пункт отримує `selected: true`: спершу збіг Озвучки (studio + player), потім лише Студії. `source` у збігу не враховується; збіг Студій між uakino і AniHub — «як вийде».
  - Автоматично не обирається.
- **Заголовок меню:** `<Джерело> — <рівень>`, наприклад «AniHub — Озвучка».
- **Прогрес у меню Серій:** на кожному пункті смужка `Lampa.Timeline` (§4.8).

### 4.8. Відтворення (`play`)

**Плеєри (`players`):**
- **ashdi** (фікстури `ashdi-serial.html`, `ashdi-film.html`):
  - GET сторінки `https://ashdi.vip/vod/N` з `Referer: <host Джерела>/`. Referer не обов'язковий: без нього сторінка теж містить `file`, лише `parent_domain: ""` (перевірено curl 21.12.2026);
  - потім `file\s*:\s*['"]([^'"]+)['"]` → m3u8 (один HLS-master з токеном у шляху). У фікстурах — `file:'https://ashdi.vip/video21/…/hls/<токен>/index.m3u8'` в одинарних лапках у `new Playerjs({…})`; master містить 1080p/720p/480p.
  - `file`, що починається з `[`, означає мапу якостей. Тоді спрацьовує `quality()`: `[1080p]url,[720p]url` → `{ url: найвища, map }`. У фікстурах такого не трапилось.
  - `#2…` → Noty «посилання закодоване (#2)». На живих даних такого не траплялося, декодер — у v1.1.
  - Сторінка «Змініть країну перегляду» (без `file`) — це геоблок ashdi; трапляється з `?geoblock=ua` поза Україною (§4.4). Поводимось як із «посилання на відео не знайдено».
  - Поряд із `file` є `subtitle:"[Українські]https://…vtt"` (фільм) або `subtitle:""` — для v1.2.
- **fenix** (фікстури `fenix-player.html`, `fenix-episode.json`):
  1. GET `vod_url` → з HTML дістати `window.FENIX_PLAYLIST = {…};`. Звідти беремо `slug` і `playback.token` (діє 6 год: `exp − iat` = 21600). Також `window.FENIX_MEDIA_ACCESS={…};` → `token` (24 год, на одну Серію: `media_path_prefix` = `anime/<slug>/ep001/`). Пробіли навколо `=` різні (`FENIX_PLAYLIST = `, `FENIX_MEDIA_ACCESS=`), тож регулярний вираз — `window\.FENIX_PLAYLIST\s*=\s*(\{.*?\});` (так само для `FENIX_MEDIA_ACCESS`), кожен у своєму `<script>` в одному рядку. `FENIX_PLAYLIST.episodes` містить лише Серію цього `vod_url`. Referer не потрібен.
  2. GET `https://fenixplay.xyz/api/playback/<slug>/episodes/<edition>/<n>` із заголовком `X-Fenix-Playback: <playback.token>`. Звідти береться `episode.hls_master_url`.
     - `playback.token` прив'язаний до клієнта (claim `ctx`): з іншим `User-Agent` API відповідає 403. Тому кроки 1 і 2 йдуть з **однаковим** `User-Agent` (і з того самого пристрою).
     - Без токена — 403 `{"detail":"Open the Fenix player to access this episode"}`.
  3. URL відтворення — `hls_master_url + '&token=' + <media token>` (`hls_master_url` уже має `?v=…`). Referer не потрібен.

  Master fenix: 1080p HEVC (`hvc1`) + 480p AVC. `episode.tracks[].cast_avc_url` (`master_avc.m3u8`) містить лише 480p AVC. `episode.video_codec` = `hevc`.

  Сервер fenix обмежує кількість Серій на сесію. На 429 показується Noty з §4.9.

**Програвач Lampa:**
```js
Lampa.Player.play({ title: '<Картка> — <Серія>', url: url, quality: map, timeline: tl, card: card });
Lampa.Player.playlist(items);
```
- **Лінивий плейлист.** Для поточної Серії `url` — це рядок, для решти Серій Озвучки — функція:
  ```js
  item.url = function (call) { ep.resolve(function (r) { item.url = r.url; call(); },
                                          function () { item.url = ''; call(); }); };
  ```
  `call()` треба викликати **завжди**, навіть після помилки. Інакше Lampa перестає обробляти лінивих наступних.
- **Зовнішній Android-програвач** бачить лише поле `playlist` з об'єкта `Lampa.Player.play(data)`, відфільтроване до рядкових `url`; `Lampa.Player.playlist(items)` йому не передається. Тому список кладемо ще й у `data.playlist`: зовнішній отримає поточну Серію (і вже розв'язані), вбудований приймає обидва способи.
- **Прогрес.** Значення `timeline = Lampa.Timeline.view(hash)`. Формула — як у ядрі Lampa (`src/interaction/timeline.js`), щоб прогрес збігався з позначками самої Lampa. `online_mod` для серіалів бере лише `original_title`, тож з ядром не збігається, і його формулу не повторюємо:
  ```js
  hash = Lampa.Utils.hash(season
    ? [season, season > 10 ? ':' : '', episode, name].join('')
    : card.original_title);
  ```
  - Сезон: `season` — номер Сезону з Джерела, `name = card.original_name || card.original_title`.
  - Тайтл AniHub, що не є Сезоном (OVA, спешл, фільм Франшизи): та сама формула, але `name` = `title_original` цього Тайтлу, а `season` = 1. Так OVA не перезаписує прогрес першого сезону.
  - Фільм: лише `card.original_title`.
  - Без `':'` сезон 11 серія 2 і сезон 1 серія 12 дають однаковий hash.
  - Озвучки й Джерела в hash немає, тож прогрес переживає їхню зміну. Збіг сезонів між Джерелами працює за принципом «як вийде»: номер сезону uakino проти `season_number` AniHub.
- **Якість.** ashdi і fenix віддають HLS-master із кількома якостями всередині, тож `quality` потрібна лише для формату з дужками.

### 4.9. UI і повідомлення

**Кнопка:**
- спрацьовує на `Lampa.Listener.follow('full', e)` з `e.type === 'complite'`;
- корінь — `e.object.activity.render()`;
- класи: `full-start__button selector view--uak`;
- якщо `.view--uak` уже є, другу кнопку не додаємо;
- вставляється після `.view--torrent`, а якщо його немає — у `.full-start-new__buttons`, а далі у `.full-start__buttons`;
  - у поточному шаблоні (`full_start_new`) `.view--torrent` лежить у прихованому `div.hide.buttons--container`, тож окремої кнопки на екрані не видно: вона з'являється пунктом у списку «Смотреть» (назва — текст кнопки, підзаголовок — `data-subtitle`, іконка — її `<svg>`). Окрема видима кнопка буває лише у fallback `.full-start-new__buttons`; `.full-start__buttons` є тільки в старому шаблоні;
- натискання — `hover:enter`;
- дані Картки — `e.data.movie`;
- обробник обгорнуто в `try/catch`: `Listener.send` зупиняється на першому винятку й не викликає решту слухачів.

**Лоадер:** `Lampa.Loading.start(cancel)` / `Lampa.Loading.stop()`. Будь-яка гілка — успіх, помилка чи скасування — закінчується рівно одним `stop()`. Скасування (Back або стрілки в контролері `'loading'`) гасить колбеки запитів кроку й повертає на поточний рівень меню (§4.7). Текст із сайтів у пунктах меню екранується: `Template.get` і `Noty` вставляють HTML як є.

**Повідомлення** (`Lampa.Noty.show`, префікс `UAKino:`):

| Ситуація | Текст |
|---|---|
| обидва Джерела порожні / інше недоступне | нічого не знайдено |
| `playlists.php` без `success` або порожній, і запасний варіант не допоміг | плейлист не отримано |
| немає `file` на сторінці ashdi / немає токенів fenix | посилання на відео не знайдено |
| `#2` | посилання закодоване (#2) — потрібен декодер |
| 429 від AniHub | AniHub: забагато запитів, спробуйте за хвилину |
| 429 від fenix | fenix: ліміт серій, спробуйте пізніше або інший плеєр |
| 403 від uakino | сайт заблокував запит (Cloudflare) |
| AniHub `episode-sources` → 404 з ключем | AniHub змінив доступ до плеєрів |
| мережа / таймаут (status 0), завелика відповідь (−1) | сторінка / плеєр не відкрився |
| інший HTTP-статус | сторінка / плеєр не відкрився (HTTP N) |
| не Android і немає dev-проксі | потрібен Android-застосунок Lampa |

Кожна помилка в Джерелі лишає в меню пункт «→ Шукати на <інше>», якщо інше Джерело доступне.

### 4.10. Налаштування

`Lampa.SettingsApi.addComponent({ component: 'uak', name: 'UAKino Lite' })` + `addParam`:

| Ключ Storage | Тип | За замовчуванням | Опис |
|---|---|---|---|
| `uak_host` | `input` | `https://uakino.best` | дзеркало uakino |
| `uak_anihub` | `trigger` | `true` | AniHub для аніме |
| `uak_debug` | `trigger` | `false` | кроки й статуси в Noty та `console.log('UAK:', …)` |
| `uak_dev_proxy` | — (без UI) | `''` | адреса dev-проксі (§8.2) |
| `uak_choices` | — (без UI) | `{}` | збережений вибір Карток, LRU 200 (§4.7) |

Будь-який URL `uakino.*` у даних переписується на `uak_host`.

- `uak_host` реєструється з `values: ''` і `placeholder`: без `values` рендер параметра `input` кидає `TypeError` і ламає екран налаштувань, а без `placeholder` у HTML потрапляє `placeholder="undefined"`.
- `uak_dev_proxy` і `uak_choices` не зареєстровані через `addParam`, тож `Storage.field` для них повертає рядок `'undefined'`; читаємо їх через `Storage.get(key, default)`.

---

## 5. Порівняння з UAFresh

| Аспект | UAFresh | UAKino Lite |
|---|---|---|
| Джерела | 8 сайтів + торенти + Toloka | uakino + AniHub (аніме) |
| Плеєри | ashdi, moonanime, tortuga, … | ashdi, fenix |
| Мережа | native → WebView → проксі на Worker | лише native |
| Сервер автора, телеметрія, підписка | є | **немає** |
| Логін/пароль | зберігаються, йдуть на сервер | не потрібні |

**Взяли як ідеї:** `playlists.php`, кілька варіантів назви при пошуку (v1.1), переписування `uakino.*` на налаштований домен, детект трейлера (v1.1).

---

## 6. Безпека та приватність
- **Дозволені хости:** `uak_host`, `api.anihub.in.ua`, `anihub.in.ua`, `ashdi.vip`, `fenixplay.xyz`, `media.fenixplay.xyz`, а в dev — `localhost`. Інших запитів немає.
- Жодних device ID, cookies чи облікових даних.
- `console.log` лише з префіксом `UAK:` і лише при `uak_debug`.
- Плагін приватний: у каталоги розширень Lampa не публікується.
  - Репозиторій публічний, бо цього вимагає jsDelivr, і має нейтральну назву.
  - Імітація ключа AniHub у відкритому коді — свідомо прийнятий ризик (ADR 0001).

---

## 7. Нефункціональні вимоги

| Параметр | Ціль |
|---|---|
| Від натискання до меню | ≤ 5 с при нормальній мережі |
| Розмір `dist` | ≤ 30 КБ без мінімізації |
| Сумісність | Android WebView 60+, ES5 |
| Стійкість | будь-яка помилка → Noty, лоадер закрито, меню не зависає |
| Ліміти | AniHub ≤ 4 запити на один перегляд; fenix — лінивий резолв, без передзавантаження |

---

## 8. Розробка

### 8.0. Крок 0: збір фікстур
Перший крок розробки — зібрати фікстури (curl, а для того, що curl не отримує, — Claude in Chrome за §8.4) і заодно звірити з ними селектори §4. Фікстури, які віддає curl, зібрано 21.12.2026 (задача 01); перелік із запитами — у `fixtures/README.md`, селектори §4 з ними звірено:

| Фікстура | Звідки | Для |
|---|---|---|
| `search-dune-uk.html`, `search-dune-uk-p2.html`, `search-dune-en.html`, `search-walking-dead.html`, `search-walking-dead-p2.html` | POST пошуку uakino | §4.2 |
| `playlists-{film,serial,serial-single-voice,anime}.json` | `playlists.php` | §4.4 |
| `title-film.html`, `title-serial.html`, `title-film-iframe.html` | сторінки Тайтлів uakino, curl з `Accept-Language` (задача 10) | §4.4 запасний варіант, §11 п. 5 |
| `anihub-openapi.json`, `anihub-search-imdb-{frieren,aot,your-name}.json`, `anihub-search-name-{frieren,aot,your-name}.json` | `dev.anihub.in.ua/openapi.json`, `api.anihub.in.ua/anime` | §4.5 |
| `anihub-episode-sources.json` | `episode-sources` з ключем | §4.6 |
| `ashdi-serial.html`, `ashdi-film.html` | `ashdi.vip/vod/N` | §4.8 |
| `fenix-player.html`, `fenix-episode.json` | `vod_url` і API fenix | §4.8 |

Розбіжність фікстури з ТЗ виправляється в ТЗ, а не підганяється в парсері.

### 8.1. Структура репозиторію
```
src/core.js  src/plugin.js  dist/uakino-lite.js
test/*.test.js               # node:test + jsdom (DOMParser)
fixtures/                    # збережені відповіді сайтів
tools/dev-proxy.js           # §8.2
SPEC.md  GLOSSARY.md  docs/adr/
.scratch/  fixtures/site/  fixtures/fenix-js/   # у .gitignore
```
Збірка: `cat src/core.js src/plugin.js > dist/uakino-lite.js` (npm-скрипт `build`). Тести запускаються через `node --test` (`npm test`; devDependencies — `jsdom`, `jquery`, `acorn`). Тест збірки перевіряє, що `src/` і `dist/` парсяться як ES5 і що `dist/` відповідає `src/`.

`core.js` додає один глобал `UAKCore`; `plugin.js` — IIFE, що бере його і стартує, лише якщо є `window.Lampa` (у Node експортує фабрику для тестів).

### 8.2. Dev-проксі
Браузер завжди надсилає власний `Origin` і не дає підмінити `Referer` чи `User-Agent`. Через це Cloudflare uakino відповідає на пошук 403, навіть якщо CORS вимкнено.

`tools/dev-proxy.js` — це Node-сервер на `127.0.0.1:8787`, без залежностей:
- приймає `GET/POST /?url=<enc>`;
- відповідає на CORS-preflight `OPTIONS` (204, `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, `Access-Control-Allow-Headers` — запитані): заголовки `X-Uak-H-*` роблять кожен запит не-simple, і без цього браузер не надішле жодного;
- заголовки `X-Uak-H-<Name>` перетворює на `<Name>`; інші заголовки браузера (його `Origin`, `Referer`, `User-Agent`) не пересилає;
- виконує запит і повертає тіло зі статусом, додаючи `Access-Control-Allow-Origin: *`;
- поводиться як native: іде за редиректами, `User-Agent` за замовчуванням `Mozilla/5.0`, `Content-Length` > 2 МіБ → тіло `[Response too large, skipped]`, мережева помилка → розірване з'єднання (у браузері `status 0`);
- також роздає `dist/uakino-lite.js` (перечитує на кожен запит).

Запити вгору йдуть через глобальний `fetch` Node, а не `node:https`: на пошук uakino через `node:https` Cloudflare відповідав 403 (`cf-mitigated: challenge`), тоді як `fetch` і curl з тими самими заголовками отримують 200 (перевірено 21.12.2026). `fetch` сам розпаковує gzip (тому `Content-Encoding` браузеру не передається) і, якщо плагін не надіслав `Accept-Language`, додає `Accept-Language: *`. Через це dev-проксі пропускає сторінки Тайтлів і без заголовка плагіна, а native — ні (§4.4): тест на `Accept-Language` — юніт-тест плагіна, не dev.

Запуск: `npm run dev` (або `node tools/dev-proxy.js [port]`). У пісочниці Claude Code Node без проксі пісочниці не резолвить зовнішні хости (`ENOTFOUND`), тож запуск — `env NODE_USE_ENV_PROXY=1 node tools/dev-proxy.js`. У веб-Lampa в консолі виконати `Lampa.Storage.set('uak_dev_proxy', 'http://127.0.0.1:8787/')` → розширення `http://127.0.0.1:8787/uakino-lite.js`. На TV проксі не використовується.

### 8.3. Тести на фікстурах
Обов'язкові юніт-тести `core.js`:
- `parseSearch` + `rank`: «Дюна: Частина друга» 2024 → автовибір; «Dune» англійською → знайдено;
- `groupSeasons`: Тайтли «X N сезон» → правильний порядок, чужі назви відкинуто;
- `parsePlaylist`:
  - серіал з двома Озвучками;
  - серіал з однією Озвучкою;
  - фільм (`data-id="0"`);
  - аніме із сімома Озвучками, одна з яких — «субтитри | …» (`original`, регістр не важить);
  - пропуск `voice_crating`;
  - `//` → `https:`;
- `parseTitlePage` + `otherPlayers`: iframe ashdi з назвою з «Озвучення:», порожній `playlists-ajax` → нічого, `data-xfname` ≠ `playlist` → xfield, Плеєр на сторінці → як `parsePlaylist`, інші Плеєри → у лог;
- `parseAnihubSources`: пари студія × Плеєр, без moonanime, `original` для fenix не-dub і для ashdi `voice_type: 'subtitles'`, `studio` = `studio_slug`;
- `extractAshdiFile`, `quality`, `parseFenixPage`, `fenixStreamUrl`;
- `sha256hex`: вектори NIST + ключ AniHub для фіксованої дати;
- `isAnime`: «Атака титанів» → так, «Аркейн» → ні, «Шрек» → ні;
- `progressHash`: сезон 11 серія 2 ≠ сезон 1 серія 12; збіг із формулою ядра Lampa; OVA AniHub ≠ сезон 1;
- `studioKey`: «DniproFilm (1-20)» = «DniproFilm (1-8)»;
- `choices` (LRU): ключі `movie_N` і `tv_N` не перетинаються, 201-й запис витискає найстаріший.

### 8.4. Робота через браузер (Claude Code + Claude in Chrome)
Дослідження, збір фікстур і наскрізну перевірку в dev Claude Code виконує сам, через розширення Claude in Chrome. Сесію запускають з `claude --chrome` або вмикають командою `/chrome`. Браузер — звичайний профіль Chrome, тож Cloudflare пропускає його як живого користувача.

| Задача | Як |
|---|---|
| Фікстури, які curl не отримує (станом на 21.12.2026 таких немає: сторінки Тайтлів uakino curl отримує з `Accept-Language`, §4.4) | Claude відкриває сторінку у вкладці, читає DOM або відповідь із Network і зберігає її у `fixtures/` |
| Перевірка селекторів після змін на сайті | Claude відкриває пошук або Тайтл і звіряє DOM із парсерами `core.js` |
| Наскрізна перевірка плагіна | `tools/dev-proxy.js` запущено → Claude відкриває веб-Lampa, задає `uak_dev_proxy`, додає розширення `http://127.0.0.1:8787/uakino-lite.js` і проходить §9, крім пунктів, що вимагають TV. Потім читає `console` (`UAK:`) і Noty |
| Регресія після правок | після `npm run build` той самий прогін T1–T8, T12–T15, A1–A5, A7–A9 у браузері |

**Межі:**
- Dev-проксі все одно потрібен. JS плагіна у вкладці Lampa надсилає `Origin` Lampa, і на нього Cloudflare відповідає 403. Через розширення сторінки uakino можна лише відкрити напряму.
- Браузер не відповідає на питання 1–4 з §11 (`Referer` у вбудованому Програвачі Android, `native()`, HEVC, APK): їх перевіряємо лише на TV.
- Профіль Chrome для цього — окремий dev-профіль без входу в особисті акаунти.

### 8.5. Перевірка на Android TV
1. Комітимо `dist/` у публічний GitHub-репозиторій. URL плагіна: `https://cdn.jsdelivr.net/gh/<нік>/<репо>@<коміт>/dist/uakino-lite.js`.
2. Lampa → Розширення → додати → перезапуск → увімкнути `uak_debug`.
3. Пройти §9 і закрити відкриті питання з §11.

---

## 9. Тест-кейси (приймання)

| # | Сценарій | Очікуваний результат |
|---|---|---|
| T1 | Популярний фільм, точна укр. назва | автовибір → Озвучка → відтворення ≤ 5 с |
| T2 | Фільм, знайдений лише за оригінальною назвою | знайдено другим запитом |
| T3 | Однакові назви, різні роки | обрано правильний рік |
| T4 | Неоднозначний збіг | меню Тайтлів; «Назад» → Екран Картки |
| T5 | Серіал, один сезон, одна Озвучка | одразу список Серій |
| T6 | Серіал, кілька Озвучок | Озвучка → Серія |
| T7 | Серіал, кілька сезонів (окремі сторінки) | «Сезон N» за порядком → Озвучка → Серія |
| T8 | «Назад» на рівні Серій | повернення до Озвучок, потім до Сезонів, потім на Екран Картки |
| T9 | Кінець Серії | наступна Серія з тієї ж Озвучки стартує (лінивий url) |
| T10 | Повторне відкриття Серії | відтворення продовжується з позиції; у меню видно прогрес |
| T11 | Повторне відкриття Картки | Озвучка, яку дивились востаннє, підсвічена; якщо її немає — підсвічена та сама Студія в іншому Плеєрі |
| T12 | Тайтлу немає | «нічого не знайдено», лоадер закрито |
| T13 | Скасування під час завантаження | лоадер закрито, пізні відповіді проігноровано |
| T14 | Зміна `uak_host` | пошук іде на новий домен |
| T15 | Повторне відкриття Екрана Картки | одна кнопка |
| A1 | Аніме-серіал (Frieren), AniHub за замовчуванням | меню «AniHub — Тайтл» (S1, S2, …) → «Студія · ashdi/fenix» → Серія → відтворення |
| A2 | Аніме-фільм («Твоє ім'я») | автовибір запису `movie` → меню «Озвучка» навіть з одним пунктом, з «→ Шукати на UAKino» → відтворення |
| A3 | Франшиза зі спешлами («Атака титанів») | усі записи за роком з позначкою типу |
| A4 | Аніме, якого немає на AniHub | «→ Шукати на UAKino» → результати uakino |
| A5 | Західна анімація («Аркейн», «Шрек») | одразу uakino, пункту AniHub немає |
| A6 | Озвучка в fenix | відтворення через токени fenix |
| A7 | 429 від AniHub | Noty про ліміт, пункт «→ Шукати на UAKino» лишається |
| A8 | `uak_anihub` = false | аніме одразу на uakino, пункту AniHub немає |
| A9 | Тайтл лише з moonanime | у меню немає Озвучок moonanime; якщо інших немає — «посилання на відео не знайдено» + пункт іншого Джерела |
| A10 | Аніме переглянуто через «→ Шукати на UAKino», Картку відкрито знову | одразу uakino (Джерело за замовчуванням), пункт «→ Шукати на AniHub» є |
| A11 | На AniHub натиснуто «→ Шукати на UAKino», потім «Назад» | Екран Картки, а не меню AniHub |

**Критерії приймання v1** (на Android TV):
- T1–T9, T11–T15;
- A1, A3, A4, A5, A6, A7, A10, A11.

---

## 10. Roadmap

| Версія | Що |
|---|---|
| v1.0 | uakino (пошук із `Origin`, сезони, `playlists.php`), AniHub (публічний пошук + `episode-sources`), Плеєри ashdi і fenix, ручне перемикання Джерел, лінивий плейлист, прогрес, підсвічування останньої Озвучки, налаштування, dev-проксі |
| v1.1 | кеш у пам'яті (пошук — 30 хв, плейлисти — 10 хв), варіанти назви (без підзаголовка після `:` і без «Частина N»), декодер `#2` (якщо трапиться), детект трейлера → «перевірте VPN» |
| v1.2 | субтитри як доріжки (`subtitles` у `Player.play`: fenix `subtitles[]`, ashdi `subtitle`) |
| v2.0 | третє Джерело (uaserials / eneyida) через `SOURCES` |

---

## 11. Відкриті питання (перевірити на TV)

1. Чи грає m3u8 з ashdi у вбудованому Програвачі без `Referer`. Вбудований Програвач Lampa заголовків не передає, а сторінка ashdi містить `parent_domain:"uakino.best"`. Сервер Referer не перевіряє: 21.12.2026 curl без нього отримав сторінку з `file`, master, variant-плейлист і сегменти (`*.ashdi.vip`). Лишилось перевірити сам Програвач на TV. Якщо не грає, вирішити: зовнішній Android-програвач (він приймає `headers`) чи інший обхід.
2. Чи пропускає Cloudflare uakino `native()`-запит з `Origin` для пошуку. З curl пропускав (21.12.2026), без `Origin` — 403.
3. Чи грає Android TV fenix 1080p у HEVC, а якщо ні — чи перемикається Lampa на 480p AVC з master. Master fenix (21.12.2026): 1080p `hvc1` + 480p `avc1`; окремий `cast_avc_url` (`master_avc.m3u8`) — лише 480p.
4. Яка versionCode встановленого APK і чи поводиться `httpReq` так, як у `yumata/rabbit` HEAD.
5. ~~Чи бувають на uakino фільми без `playlists.php` (лише iframe на сторінці).~~ **Так, і часто** (задача 10, curl 21.12.2026, 45 Тайтлів з головної й розділів `/filmy/`, `/seriesss/`, `/animeukr/`): 22 з 35 фільмів відповідають `playlists.php` `{"success":false,"message":"ERR_NOT_DATA"}`, а на сторінці мають `iframe#pre-ashdivip` з `https://ashdi.vip/vod/N` і жодного `playlists-ajax` (перевірено 19 сторінок із 22, решта впиралась у 429). Серед них багато нових і перезалитих («Старий плеєр … змінено на новий плеєр»). Серіали й аніме — 10 з 10 з `playlists.php`. `data-xfname` ≠ `playlist` і `data-uk-prepared` не траплялися. Запасний варіант §4.4 це покриває.
6. ~~Чи є на uakino Плеєри, крім ashdi.~~ **Ні** (задача 10, та сама вибірка): 571 `data-file` у плейлистах і 19 iframe Плеєра на сторінках — усі на `ashdi.vip`. Id iframe `pre-ashdivip` натякає на схему `pre-<хост>` для інших Плеєрів; такі Серії пропускаються з логом (§4.4).
7. Чи збігаються номери сезонів uakino (`N сезон`) і `season_number` AniHub для спільного прогресу.
8. Чи довіряє Android TV сертифікату `ashdi.vip`. Його видав «SSL.com TLS Issuing RSA CA R1», а ланцюжок закінчується коренем, якого немає в `/etc/ssl/cert.pem` macOS: curl 21.12.2026 без `-k` відмовив («self signed certificate in certificate chain»). Якщо `native()` на TV відповідає status 0 на ashdi — причина, ймовірно, тут.
9. Фікстури зібрано з IP поза Україною (Cloudflare colo VIE). Заблоковано лише ashdi з `?geoblock=ua` (§4.4); з українського IP відповіді можуть відрізнятися (наприклад, трейлер замість фільму, v1.1).
10. Чи лишиться ключ AniHub «будь-яким непорожнім» (§4.6). Якщо сервер почне перевіряти ключ, а на TV неточний годинник, ключ за UTC-дату буде хибним біля півночі.

---

## 12. Журнал рішень (сесія 20.12.2026)

| Питання | Рішення |
|---|---|
| Хостинг `dist` | публічний GitHub + jsDelivr з комітом у URL |
| «Назад» у меню | на рівень вище |
| AniHub ↔ uakino | без автоматичного переходу; Джерело за замовчуванням за `isAnime` + пункт «→ Шукати на <інше>» |
| Кеш | немає у v1 |
| Остання Озвучка | підсвічувати у v1, без автовибору |
| Термін | «Озвучка» (не «переклад») |
| Кнопка | «UAKino» |
| AniHub у v1 | так, через внутрішній `episode-sources` з імітованим ключем (ADR 0001) |
| Серіали uakino | Сезон → Озвучка → Серія, сезони — окремі Тайтли |
| Лінивий плейлист | у v1 |
| Розробка на ПК | dev-проксі на localhost |
| Франшиза AniHub | усі записи за роком з позначкою типу |
| Прогрес | `Lampa.Timeline` у v1 |
| Плеєри | ashdi + fenix; moonanime не робимо (ADR 0003) |
| Озвучки AniHub | окремі пункти «Студія · Плеєр» |
| Не-дубляж | показувати наприкінці з позначкою |
| uakino без сторінки Тайтлу | `news_id` з URL → `playlists.php` (ADR 0002) |
| Дослідження, фікстури, dev-перевірка | через браузер: Claude Code + Claude in Chrome (§8.4); dev-проксі лишається через `Origin` |

### Сесія 21.12.2026

| Питання | Рішення |
|---|---|
| Що таке Озвучка | Студія × Плеєр: та сама Студія в ashdi і fenix — дві Озвучки; додано термін «Студія» |
| Рівень AniHub | «Тайтл», не «Сезон»: у Франшизі є OVA, спешли й фільми |
| Терміни | «Програвач» (вбудований / зовнішній) ≠ Плеєр (хостинг); «Екран Картки» ≠ Картка (запис TMDB) |
| ADR | відновлено 0001 (AniHub episode-sources) і 0002 (playlists.php); moonanime винесено в 0003 — дублює ashdi/fenix |
| Ключ вибору | один `uak_choices`, ключ `<movie\|tv>_<id>`, LRU 200 |
| Джерело за замовчуванням | те, де Картку востаннє дивились; інакше за `isAnime` |
| Коли зберігати вибір | лише на старті відтворення |
| Підсвічування | спершу та сама Озвучка, потім та сама Студія; назва Студії без «(…)» в кінці |
| Hash прогресу | формула ядра Lampa з `':'` для сезонів > 10 |
| Прогрес не-Сезонів AniHub | `season` = 1, `name` = `title_original` Тайтлу |
| Усі рівні пропущені | «Озвучка» показується з одним пунктом, якщо вона перший видимий рівень і є інше Джерело |
| «Назад» після зміни Джерела | на Екран Картки: перемикання замінює стек меню |
| Пошук uakino | запити по черзі з раннім виходом на автовиборі |
| Ранжування | +3 за рівність і +1 за входження не сумуються |
| Фікстури | у репо їх немає; збір — крок 0 (§8.0) |
| Студія AniHub для підсвічування (задача 01) | `studio_slug` (+ `:sub` для `original`): назви однієї Студії в ashdi і fenix різні |
| `geoblock=ua` у URL ashdi (задача 01) | не додаємо: з ним ashdi поза Україною віддає заглушку |
| Ключ AniHub, хоча сервер приймає будь-який (задача 01) | надсилаємо правильний sha256, як браузер |
| Запасний варіант `playlists.php` (задача 01) | `.playlists-player` на сторінці → `xfield` з `data-xfname` → iframe ashdi |
| Автовибір у контракті Джерела (задача 03) | `search` → `ok(titles, auto)`: ранжування — справа Джерела, меню лише показує |
| Помилка чи скасування на вкладеному рівні (задача 03) | Noty і той самий рівень меню знову; без рівнів — Екран Картки |
| Пізніший пошуковий запит упав (задача 03) | показуємо вже знайдене, Noty лише коли нічого немає |
| Порядок для фільмів без `playlists.php` (задача 10) | лишається «спершу `playlists.php`, потім сторінка Тайтлу» (ADR 0002): сторінка в 10–100 разів важча за плейлист |
| Назва Озвучки з iframe (задача 10) | «Озвучення:» зі сторінки, інакше «ashdi» |
| Помилка сторінки Тайтлу (задача 10) | будь-яка (403, мережа, 429) → «плейлист не отримано» |
| Dev-проксі (задача 10) | глобальний `fetch` замість `node:https` |
