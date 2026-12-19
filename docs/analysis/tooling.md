# Трек «tooling» — сборка, тесты, установщик, общий загрузчик ресурсов

## 0. Исходное состояние ветки

Рабочая копия трека была создана от `main` (коммит `2c0fe39 Initial commit`, в нём только `README.md`),
хотя проект лежит в ветке `claude/eloquent-albattani-invxut` (`c8b5790`). Ветка трека перемотана
fast-forward на `c8b5790` (`git merge --ff-only claude/eloquent-albattani-invxut`), история не переписана.

## 1. Анализ текущего кода (до изменений)

### Как запускается игра
- `index.html`: стили (шрифты DejaVu через `@font-face` с jsDelivr), `importmap` `three` →
  `https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js`, разметка меню,
  `<script>window.__MESH_B64 = true; window.__FONTS = {bold, cond, body}</script>` (CDN-адреса),
  `<script type="module" src="./src/main.js">`.
- `src/main.js` → `boot()`: грузит шрифты через `FontFace(window.__FONTS.*)`, затем `loadAll()` из
  `src/data.js`, строит мир, показывает меню; `?test` — низкое качество и автостарт, `window.__ggg`
  (`G, THREE, Vehicle, step, start, render`), `window.__gggManual` останавливает цикл RAF.
- `src/data.js` → `loadAll()`: если в странице есть `#emb-mesh` — режим одного файла
  (`loadEmbedded`: base64 → `fetch(data:)` → gunzip через `DecompressionStream`, JSON из `#emb-city`,
  `#emb-world`, картинка из `#emb-map`), иначе многофайловый режим: `fetch` `data/city_mesh.b64.txt`
  (или `.bin.gz`), `data/city.json`, `data/world.json`, `data/map.png` с прогрессом.
- Других загрузок файлов в `src/` нет: звук синтезируется в WebAudio (`audio.js`), голоса — `voice.js`.
  Общего механизма для новых файлов (рельеф, музыка, звуки) нет — его даёт этот трек (`src/assets.js`).

### Существующая офлайн-сборка `dist/GrandTheftGlubokoye.html` (14 980 415 байт)
Разобрана скриптом (не целиком). Структура:
1. `<head>` байт-в-байт как в `index.html` до `<style>`; в `<style>` три `@font-face` с
   `data:font/ttf;base64,…` вместо CDN; `importmap` удалён.
2. `<body>` как в `index.html` до `<div id="err"></div>`, затем блоки:
   - `<script type="application/octet-stream" id="emb-mesh">` — ровно содержимое `data/city_mesh.b64.txt` (5 622 076 симв.);
   - `<script type="application/json" id="emb-city">` — ровно `data/city.json`;
   - `<script type="application/json" id="emb-world">` — ровно `data/world.json`;
   - `<script type="text/plain" id="emb-map">` — `data:image/png;base64,` + `data/map.png`;
   - `<script>window.__FONTS = {"bold": "data:font/ttf;base64,…", "cond": …, "body": …};</script>`
     (`__MESH_B64` не нужен — данные встроены);
   - `<script type="module">` — ESM-бандл esbuild (не минифицирован, 1 306 805 симв.): первым модулем
     `vendor/three.module.min.js` (namespace через `__export`), дальше `src/*.js` в порядке импорта.
3. Шрифты: `tools/vendor/fonts/subset/*.ttf` **байт-в-байт совпадают** со встроенными в оригинал
   (SHA-1 `079d023c…` Bold 31 188 Б, `5ac52835…` Condensed-Bold 31 088 Б, `5273ed81…` Sans 34 868 Б).
   Подмножество: Basic Latin, Latin-1, кириллица U+0400–045F (в т.ч. белорусские і, ў), Ґґ,
   пунктуация U+2010–203A, №, ™, стрелки, ●★☆♪⚑✓✔. Сейчас все не-ASCII символы `src/` и `index.html`
   (79 шт.) покрыты.

### Существующий установщик `dist/GrandTheftGlubokoye_Setup.exe` (9 075 680 байт)
`7z l`: NSIS-3 Unicode, LZMA solid. Заголовок NSIS распакован и разобран (таблица строк, страницы,
инструкции секций), поэтому поведение воспроизводится точно:
- Файлы: `$INSTDIR\GrandTheftGlubokoye.exe` (лаунчер, 57 344 Б), `$INSTDIR\gtg.ico` (= `dist/gtg.ico`),
  `$INSTDIR\game\GrandTheftGlubokoye.html` (= `dist/GrandTheftGlubokoye.html`), `Uninstall.exe`.
  Свои картинки MUI2: `modern-wizard.bmp` 164×314, `modern-header.bmp` 150×57 (не стандартные NSIS).
- `RequestExecutionLevel user` (манифест `asInvoker`), DPI-aware; `InstallDir
  $LOCALAPPDATA\Programs\Grand Theft Glubokoye`, `InstallDirRegKey HKCU Software\GrandTheftGlubokoye InstallDir`.
- Язык — русский (LANGID 0x419); `Name "Grand Theft Glubokoye"`, `Caption "Grand Theft Glubokoye — установка"`,
  `BrandingText "Grand Theft Glubokoye 1.1.0"`; версия файла 1.1.0 (`FileDescription "Установщик Grand Theft
  Glubokoye"`, `LegalCopyright "Фан-проект. Данные карты © участники OpenStreetMap (ODbL)"`).
- Страницы: MUI2 Welcome («Добро пожаловать в Глубокое!» + свой текст), Directory, InstFiles, Finish
  («Готово!», свой текст с управлением, флажок «Запустить игру» → `$INSTDIR\GrandTheftGlubokoye.exe`);
  `MUI_ABORTWARNING`. Деинсталлятор: Confirm + InstFiles.
- Секция «Игра» (14 722 КБ): файлы, `WriteRegStr HKCU Software\GrandTheftGlubokoye InstallDir`, ярлыки
  `$SMPROGRAMS\Grand Theft Glubokoye\{Grand Theft Glubokoye, Удалить Grand Theft Glubokoye}.lnk`,
  `$DESKTOP\Grand Theft Glubokoye.lnk` (иконка `gtg.ico`), `WriteUninstaller`, ключ
  `HKCU …\Uninstall\GrandTheftGlubokoye` (DisplayName, DisplayVersion 1.1.0, Publisher, DisplayIcon,
  InstallLocation, UninstallString, QuietUninstallString, NoModify=1, NoRepair=1, EstimatedSize=16000).
- Деинсталляция: удаляет ярлыки, `game\`, файлы, `$INSTDIR`, оба ключа реестра; вопрос
  «Удалить также сохранения и настройки игры?» (`/SD IDNO`) → `RMDir /r $LOCALAPPDATA\GrandTheftGlubokoye`.
- Лаунчер (строки PE): ищет Edge (`App Paths`, `Program Files*`), затем Chrome; запускает
  `--app=file:///…\game\GrandTheftGlubokoye.html --user-data-dir=%LOCALAPPDATA%\GrandTheftGlubokoye\Browser
  --no-first-run --autoplay-policy=no-user-gesture-required …`. Значит сохранения (localStorage) живут в
  профиле `%LOCALAPPDATA%\GrandTheftGlubokoye\Browser`, а игра открывается по `file://` — отсюда требование:
  офлайн-HTML не должен делать сетевых запросов, а аудио/картинки должны быть same-origin (blob:).

### Инструменты, которые уже были
- `package.json`: скрипты `build:single`, `verify:single`, `smoke`, `smoke:single` ссылались на
  несуществующие `tools/build-single.mjs` и `tools/smoke.mjs`; devDependencies `esbuild 0.24.2`, `three 0.170.0`.
- `.gitignore`: `node_modules/`.
- Проверка окружения: dev-версия по `http://localhost:8814/?test` доходит до `G.state === 'play'` за ~3 с,
  ошибок консоли 0 (CDN jsDelivr доступен через прокси).

## 2. План
1. `tools/build-single.mjs` — пересборка офлайн-HTML той же структуры; `three` и прочие модули из
   `importmap` `index.html` берутся из `node_modules` (адрес jsDelivr `npm/<пакет>@<версия>/<путь>` →
   `node_modules/<пакет>/<путь>`, с проверкой версии); шрифты из `tools/vendor/fonts/subset` с проверкой
   покрытия символов; блоки `emb-asset:<путь>` из `data/manifest.json`; `--verify` — Playwright по
   `file://` с блокировкой всей сети, до меню без ошибок, сравнение структуры с оригиналом.
2. `src/assets.js` + `data/manifest.json` — единый загрузчик файлов для обоих режимов, тест обоих режимов.
3. `tools/installer/gtg.nsi` + `tools/build-installer.sh` — воспроизведение установщика (NSIS 3.09).
4. `tools/smoke.mjs` — дымовой прогон; `tools/tests/run-all.mjs` — запуск всех тестов треков.
5. README: запуск, сборка, тесты, установщик.
