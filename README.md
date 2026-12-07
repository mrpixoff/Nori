<div align="center">

<a href="#english"><b>English</b></a> · <a href="#russian"><b>Русский</b></a>

</div>

---

<a id="english"></a>

## English

<p align="center">
  <img src="banner.png" alt="Nori — a tiny keyboard-first macOS notebook with live math, offline transcripts, OCR and Smart Clip" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/mrpixoff/Nori/releases"><img src="https://img.shields.io/badge/version-0.2.0-5E6AD2?style=flat-square&labelColor=111215" alt="Version 0.2.0" /></a>
  <img src="https://img.shields.io/badge/macOS-13%2B%20Apple%20Silicon-5E6AD2?style=flat-square&labelColor=111215&logo=apple&logoColor=white" alt="macOS 13+ Apple Silicon" />
  <img src="https://img.shields.io/badge/Tauri-2-5E6AD2?style=flat-square&labelColor=111215" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/Rust-native-5E6AD2?style=flat-square&labelColor=111215" alt="Rust native" />
  <img src="https://img.shields.io/badge/offline-first-5E6AD2?style=flat-square&labelColor=111215" alt="Offline first" />
  <img src="https://img.shields.io/badge/DMG-~4%20MB-5E6AD2?style=flat-square&labelColor=111215" alt="About 4 MB DMG" />
  <img src="https://img.shields.io/badge/RAM-~100%20MB-5E6AD2?style=flat-square&labelColor=111215" alt="About 100 MB RAM" />
</p>

**Nori** is a tiny, keyboard-first notebook for macOS. Press `⌥Space` and a focused editor appears above everything — no Dock icon, no account, no cloud. Math is evaluated as you type, calls are transcribed offline, and quotes or screen text from any app land in the right note.

It is built with Tauri 2, a small vanilla TypeScript frontend and native Rust modules: `fend-core` for math, `whisper-rs` for speech, Apple Vision for OCR, ScreenCaptureKit and `cpal` for audio.

### Why Nori feels different

- **Live math, inline.** Every line is evaluated by `fend-core` and the result appears in the mint gutter. Arithmetic, prose with numbers, percentages, units and offline currency conversion all work. Click a result or press `Tab` to insert it.
- **Offline call transcripts.** System audio and your microphone are mixed, resampled to 16 kHz mono, saved as WAV and transcribed locally with Whisper. No audio ever leaves the Mac.
- **Smart Clip.** Quote the current selection from the frontmost app, including the browser URL and time, and append it quietly to the active note. Your clipboard is restored afterwards.
- **Vision OCR.** Select any screen region; macOS Vision recognizes the text and appends it with a timestamp.
- **One command palette.** `⌘K` searches note titles and contents, runs every action and closes before the command starts — so Smart Clip and OCR target the app behind Nori, not Nori itself.
- **Ghost overlay.** Fade the window to a click-through layer above full-screen apps. Perfect as a teleprompter or a cheat sheet during a call.
- **Notes that behave like tabs.** Markdown files in `~/Documents/Nori`, autosaved 200 ms after you stop typing. Start a note with `# Heading` and the file and tab rename themselves; add `## Subtitle` and it appears under the note name in the `N notes` menu and `⌘K` palette. Right-click any tab or note for rename, hide and delete. Temporary notes self-destruct after 24 hours.
- **Screenshots without friction.** Paste an image with `⌘V` or drop a PNG, JPG, WebP or GIF from Finder. Nori converts it to PNG, stores it in `~/Documents/Nori/Assets/`, inserts `![screenshot](Assets/…)` at the cursor and shows a compact inline preview — click to enlarge, hover to remove.
- **Tabs that match your habits.** Choose whether the tab `×` hides the file or moves it to the Trash after confirmation, and optionally clean up notes untouched for 7, 14 or 30 days on launch.
- **Bilingual by design.** Switch **EN | RU** in Settings and the whole app updates instantly: editor labels, palette, onboarding, toasts and the native menu-bar menu.
- **Native and small.** A ~4 MB DMG (~8 MB installed) that idles around 100 MB of RAM — no Electron, no background daemons, versus the 400–600 MB typical of Electron note apps.

### Screenshots

<p align="center">
  <img src="screenshot-en.png" alt="Nori screenshots: editor, command palette, settings and onboarding" width="100%" />
</p>

All screenshots are captured live from the real app with `screencapture -l <CGWindowID>`.

### Install

Requirements: **macOS 13 or newer on Apple Silicon**.

1. Download `Nori_0.2.0_aarch64.dmg` from [**Releases**](https://github.com/mrpixoff/Nori/releases).
2. Open the DMG and drag **Nori** into **Applications**.
3. The build is signed locally, not notarized by Apple, so clear the quarantine flag once:

```bash
xattr -cr "/Applications/Nori.app"
open -a Nori
```

Nori starts hidden. Press `⌥Space` to summon it.

> If macOS still blocks the app, open **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**.

### Hotkeys

| Action | Shortcut | Notes |
| --- | --- | --- |
| Show / hide Nori | `⌥Space` | Works globally, even when Nori is hidden |
| Command palette | `⌘K` | Search notes and run actions |
| Settings | `⌘,` | Hotkeys, language, ghost opacity, Whisper model |
| New note | `⌘N` | Opens a new tab |
| Close tab | `⌘W` | Hides the tab by default; the file stays in `~/Documents/Nori` |
| Save now | `⌘S` | Autosave already runs after 200 ms |
| Start / stop recording | `⌘⇧R` | System audio + microphone |
| Smart Clip | `⌘⇧C` | Quotes the frontmost app into the active note |
| OCR a screen region | `⌘⇧S` | macOS Vision, appended with a timestamp |
| Ghost overlay | `⌘⇧G` | Fade and click through |
| Close overlay / hide | `Esc` | Closes the palette or settings first |

Global shortcuts use **physical key codes**, so they behave identically with English, Russian or any other macOS input source. Every global shortcut can be rebound in **Settings**.

### Recovering a closed note

By default the tab `×` and `⌘W` only hide a tab — the Markdown file stays on disk. To bring a note back:

- click the **`N notes`** counter in the top-right corner and pick it from the list, or
- press **`⌘K`** and start typing the note name or any text inside it.

The palette searches titles and full contents, so even a forgotten note is one query away.

If you prefer destructive closing, set **Settings → Tabs & notes → Tab × button** to **Delete file**. Both `×` and the context-menu **Delete note** ask for confirmation and move the file to the macOS Trash. You can also right-click any tab or note to rename, hide or delete it.

### Whisper: lazy download, automatic unload

- The selected model is downloaded **only on the first recording**, with progress in a toast.
- Models live in `~/.cache/nori/models/`:
  - **Large v3 Turbo Q5** — 574 MB, recommended for Russian and mixed-language calls.
  - **Small** — 466 MB, faster and lighter.
- Each transcription loads the model, runs the job and **drops it from RAM** when finished. Nori does not keep Whisper resident between calls.
- After the first download, transcription is fully offline.

### Privacy and data

| What | Where |
| --- | --- |
| Notes | `~/Documents/Nori/` |
| Pasted images | `~/Documents/Nori/Assets/` |
| Recordings | `~/Documents/Nori/Recordings/` |
| Config | `~/.config/nori/config.json` |
| Whisper models | `~/.cache/nori/models/` |

No accounts, no telemetry, no network requests except the one-time model download and optional currency rates for math. Recordings are pruned automatically; the newest 40 WAV files are kept.

### Build from source

Requirements: macOS 13+, Node.js 20+, Rust, Xcode or Command Line Tools, and `cmake` (needed by `whisper-rs`).

```bash
npm install
npm run build              # type-check + production frontend
cd src-tauri && cargo test # Rust unit tests (82 passing)
cd .. && npx tauri build   # Nori.app + DMG
```

The DMG appears in `src-tauri/target/release/bundle/dmg/`.

### Tech stack

`Tauri 2` · `Rust` · `TypeScript` · `fend-core` · `whisper-rs` · `ScreenCaptureKit` · `cpal` · `objc2` · `Apple Vision`

### License

MIT — see [LICENSE](LICENSE).

---

<a id="russian"></a>

## Русский

<p align="center">
  <img src="banner-ru.png" alt="Nori — крошечный блокнот для macOS с живой математикой, офлайн-расшифровкой, OCR и Smart Clip" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/mrpixoff/Nori/releases"><img src="https://img.shields.io/badge/version-0.2.0-5E6AD2?style=flat-square&labelColor=111215" alt="Версия 0.2.0" /></a>
  <img src="https://img.shields.io/badge/macOS-13%2B%20Apple%20Silicon-5E6AD2?style=flat-square&labelColor=111215&logo=apple&logoColor=white" alt="macOS 13+ Apple Silicon" />
  <img src="https://img.shields.io/badge/Tauri-2-5E6AD2?style=flat-square&labelColor=111215" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/Rust-native-5E6AD2?style=flat-square&labelColor=111215" alt="Rust native" />
  <img src="https://img.shields.io/badge/Nori-%D0%A0%D0%B0%D0%B1%D0%BE%D1%82%D0%B0%D0%B5%D1%82%20%D0%BE%D1%84%D0%BB%D0%B0%D0%B9%D0%BD-5E6AD2?style=flat-square&labelColor=111215" alt="Работает офлайн" />
  <img src="https://img.shields.io/badge/DMG-~4%20MB-5E6AD2?style=flat-square&labelColor=111215" alt="Около 4 МБ в DMG" />
  <img src="https://img.shields.io/badge/RAM-~100%20MB-5E6AD2?style=flat-square&labelColor=111215" alt="Около 100 МБ RAM" />
</p>

**Nori** — крошечный блокнот для macOS, который живёт на одной горячей клавише. Нажмите `⌥Space` — и поверх всех окон появится сфокусированный редактор. Без иконки в Dock, без аккаунта и облака. Математика считается прямо во время набора, созвоны расшифровываются офлайн, а цитаты и текст с экрана из любого приложения попадают в нужную заметку.

Внутри — Tauri 2, небольшой фронтенд на чистом TypeScript и нативные модули на Rust: `fend-core` для вычислений, `whisper-rs` для речи, Apple Vision для OCR, ScreenCaptureKit и `cpal` для звука.

### Почему Nori?

- **Живая математика прямо в тексте.** Каждая строка вычисляется через `fend-core`, результат появляется на мятном поле справа. Арифметика, числа в тексте, проценты, единицы измерения и офлайн-конвертация валют. Нажмите на результат или `Tab`, чтобы вставить его в заметку.
- **Офлайн-расшифровка созвонов.** Системный звук и микрофон смешиваются, приводятся к 16 кГц моно, сохраняются в WAV и расшифровываются локально через Whisper. Аудио не покидает Mac.
- **Smart Clip.** Цитата из активного приложения вместе с URL браузера и временем аккуратно добавляется в текущую заметку. Буфер обмена восстанавливается.
- **Vision OCR.** Выделите область экрана — macOS Vision распознает текст и добавит его с отметкой времени.
- **Единая палитра команд.** `⌘K` ищет по названиям и содержимому заметок, запускает любые действия и закрывается до старта команды — поэтому Smart Clip и OCR работают с приложением позади Nori, а не с самим Nori.
- **Режим призрака.** Окно становится полупрозрачным и пропускает клики, оставаясь поверх полноэкранных приложений. Удобно как телесуфлёр или шпаргалка на созвоне.
- **Заметки как вкладки.** Markdown-файлы в `~/Documents/Nori`, автосохранение через 200 мс после остановки ввода. Начните заметку с `# Заголовок` — файл и вкладка переименуются сами; добавьте `## Подзаголовок`, и он появится под названием заметки в меню `N заметок` и палитре `⌘K`. Правый клик по вкладке или заметке открывает переименование, скрытие и удаление. Временные заметки удаляются через 24 часа.
- **Скриншоты без лишних движений.** Вставьте картинку через `⌘V` или перетащите PNG, JPG, WebP либо GIF из Finder. Nori конвертирует её в PNG, сохранит в `~/Documents/Nori/Assets/`, вставит `![screenshot](Assets/…)` в позицию курсора и покажет компактный предпросмотр — клик для увеличения, наведение для удаления.
- **Вкладки под ваш привычный сценарий.** Выберите, что делает `×` на вкладке: скрывает файл или перемещает его в Корзину после подтверждения. А ещё можно автоматически убирать заметки, не изменявшиеся 7, 14 или 30 дней.
- **Двуязычность из коробки.** Переключатель **EN | RU** в настройках мгновенно меняет весь интерфейс: подписи, палитру, приветствие, уведомления и нативное меню в верхнем баре (Menu Bar).
- **Нативно и компактно.** Один подписанный `.app` примерно на 8 МБ (~4 МБ в DMG) и около 100 МБ RAM в фоне. Без Electron и фоновых демонов — в отличие от заметок на Electron, которые обычно занимают 400–600 МБ.

### Скриншоты

<p align="center">
  <img src="screenshot-ru.png" alt="Скриншоты Nori: редактор, палитра команд, настройки и первый запуск" width="100%" />
</p>

Все скриншоты сняты с реального приложения через `screencapture -l <CGWindowID>`.

### Установка

Требования: **macOS 13 или новее, Apple Silicon**.

1. Скачайте `Nori_0.2.0_aarch64.dmg` из раздела [**Releases**](https://github.com/mrpixoff/Nori/releases).
2. Откройте DMG и перетащите **Nori** в **Applications**.
3. Сборка подписана локально и не нотаризована Apple, поэтому один раз снимите quarantine-флаг:

```bash
xattr -cr "/Applications/Nori.app"
open -a Nori
```

Nori запускается скрытой. Нажмите `⌥Space`, чтобы показать окно.

> Если macOS всё равно блокирует приложение, откройте **Системные настройки → Конфиденциальность и безопасность**, прокрутите вниз и выберите **Всё равно открыть**.

### Горячие клавиши

| Действие | Клавиши | Примечание |
| --- | --- | --- |
| Показать / скрыть Nori | `⌥Space` | Глобально, даже когда окно скрыто |
| Палитра команд | `⌘K` | Поиск заметок и запуск действий |
| Настройки | `⌘,` | Клавиши, язык, прозрачность, модель Whisper |
| Новая заметка | `⌘N` | Открывается новой вкладкой |
| Закрыть вкладку | `⌘W` | По умолчанию скрывает вкладку, файл остаётся в `~/Documents/Nori` |
| Сохранить сейчас | `⌘S` | Автосохранение уже работает через 200 мс |
| Начать / остановить запись | `⌘⇧R` | Системный звук + микрофон |
| Smart Clip | `⌘⇧C` | Цитата из активного приложения в заметку |
| OCR области экрана | `⌘⇧S` | macOS Vision, с отметкой времени |
| Режим призрака | `⌘⇧G` | Прозрачность и сквозные клики |
| Закрыть панель / скрыть окно | `Esc` | Сначала закрывает палитру или настройки |

Глобальные шорткаты используют **физические коды клавиш**, поэтому одинаково работают с русской, английской и любой другой раскладкой. Любую глобальную комбинацию можно переназначить в **Настройках**.

### Как вернуть закрытую заметку

По умолчанию `×` на вкладке и `⌘W` только скрывают вкладку — markdown-файл остаётся на диске. Чтобы вернуть заметку:

- нажмите счётчик **`N заметок`** в правом верхнем углу и выберите её из списка, или
- нажмите **`⌘K`** и начните вводить название или любой текст из заметки.

Палитра ищет и по заголовкам, и по полному содержимому, поэтому даже забытая заметка находится за один запрос.

Если нужно закрывать с удалением, выберите **Настройки → Вкладки и заметки → Кнопка × на вкладке → Удалить файл**. И `×`, и пункт **Удалить заметку** в контекстном меню спросят подтверждение и переместят файл в Корзину macOS. Правый клик по любой вкладке или заметке также открывает переименование и скрытие.

### Whisper: ленивая загрузка и выгрузка из RAM

- Выбранная модель скачивается **только при первой записи**, прогресс показывается в тосте.
- Модели лежат в `~/.cache/nori/models/`:
  - **Large v3 Turbo Q5** — 574 МБ, рекомендуется для русской и смешанной речи.
  - **Small** — 466 МБ, быстрее и легче.
- Каждая расшифровка загружает модель, выполняет задачу и **выгружает её из RAM** по завершении. Nori не держит Whisper в памяти между созвонами.
- После первой загрузки расшифровка работает полностью офлайн.

### Приватность и данные

| Что | Где |
| --- | --- |
| Заметки | `~/Documents/Nori/` |
| Вставленные картинки | `~/Documents/Nori/Assets/` |
| Записи | `~/Documents/Nori/Recordings/` |
| Конфиг | `~/.config/nori/config.json` |
| Модели Whisper | `~/.cache/nori/models/` |

Никаких аккаунтов, телеметрии и лишних сетевых запросов: только однократная загрузка модели и, при желании, курсы валют для вычислений. Записи очищаются автоматически — хранятся 40 последних WAV-файлов.

### Сборка из исходников

Требования: macOS 13+, Node.js 20+, Rust, Xcode или Command Line Tools и `cmake` (нужен для `whisper-rs`).

```bash
npm install
npm run build              # проверка типов + production-сборка фронтенда
cd src-tauri && cargo test # юнит-тесты Rust (82 проходят)
cd .. && npx tauri build   # Nori.app + DMG
```

DMG появится в `src-tauri/target/release/bundle/dmg/`.

### Стек

`Tauri 2` · `Rust` · `TypeScript` · `fend-core` · `whisper-rs` · `ScreenCaptureKit` · `cpal` · `objc2` · `Apple Vision`

### Лицензия

MIT — см. [LICENSE](LICENSE).

---

<div align="center">

Made for macOS · [github.com/mrpixoff/Nori](https://github.com/mrpixoff/Nori)

</div>
