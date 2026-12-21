# uakino: плейлист через playlists.php за news_id, без сторінки Тайтлу

Сторінку Тайтлу uakino захищає Cloudflare, а пошукова видача вже містить URL з `news_id` на початку останнього сегмента. Тому `open` одразу робить `GET /engine/ajax/playlists.php?news_id=<id>&xfield=playlist` (потрібен лише `X-Requested-With: XMLHttpRequest`), а сторінку Тайтлу завантажує тільки як запасний варіант, коли плейлист порожній або без `success`. Так на один Тайтл менше запитів і менше шансів отримати 403.

## Consequences

- Якщо uakino змінить формат URL або прибере `playlists.php`, зламається основний шлях, а запасний (iframe ashdi на сторінці) може впертися в Cloudflare.
