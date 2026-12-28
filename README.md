<div align="center">

<a href="#english"><b>English</b></a> · <a href="#russian"><b>Русский</b></a>

</div>

---

<a id="english"></a>

## English

<p align="center">
  <img src="docs/banners/nori-hero.svg" alt="Nori 0.2.3 — a quiet, keyboard-first notebook for macOS" width="100%" />
</p>

<p align="center">
  <code>v0.2.3</code> · macOS 13+ (Apple Silicon) · MIT · <a href="https://github.com/mrpixoff/Nori/releases">Releases</a>
</p>

Most note apps are places you have to remember to visit. Nori is the other kind: press `⌥Space` and a small editor appears over whatever you were doing. Type a thought, paste a quote, sketch a diagram, record the rest of a call. Press `Esc` and it disappears. No Dock icon, no account, no sync spinner.

It is a Tauri 2 app with a small vanilla TypeScript frontend and native Rust modules: `fend-core` for math, `whisper-rs` for speech, Apple Vision for OCR, ScreenCaptureKit and `cpal` for audio.

### What's New in v0.2.3

- **Concurrent typing and Smart Clip safety.** Saving a note while Smart Clip appends a quote no longer overwrites either change; the clipboard is restored without losing plain text.
- **Protected settings and notes.** Config and tab updates are serialized so they cannot overwrite each other, and deleted notes stay deleted even if a delayed autosave arrives.
- **Instant `⌘K` search.** Note metadata is cached in `notes-meta.json`, so titles and previews load without rescanning every file.
- **Smart Clip keeps images and files.** `⇧⌘C` restores the clipboard with images, files, RTF and URLs intact, not just text.

### What's New in v0.2.0

Compared with v0.1.0, this release is a full visual and functional refresh:

- **New interface and `N` menu.** A native macOS redesign with a single `N` menu for every action, a compact toolbar and refreshed typography.
- **Light warm-paper and dark graphite themes.** Paper, White, Sage and Mist in light mode; Graphite, Navy, Charcoal and Black in dark mode, plus five accent colors and three editor fonts.
- **WYSIWYG formatting.** Bold, italic, underline, strikethrough, inline code, text color and highlighter, while notes stay readable Markdown files.
- **Embedded sketches (`⌥⌘D`).** Draw on a dotted canvas with colors, stroke widths, an eraser and undo; sketches live inside the note and can be edited later.
- **Infinite board (`⇧⌘B`).** Pen and marker, shapes, sticky notes, and photo/PDF import with every PDF page rasterized onto the board.
- **Tab drag & drop.** Reorder tabs by dragging, with rename, hide and delete in the context menu.
- **Three-tab settings.** Appearance, Hotkeys, and Speech & notes, with an instant EN | RU language switch.
- **New native app icon.** A crisp new `N` icon built for macOS.

### A real editor, not a plain Markdown box

Notes are still `.md` files in `~/Documents/Nori`, so nothing is trapped in a database. On top of that, v0.2.0 gives the editor a proper WYSIWYG layer:

- Select a word and format it with `⌘B`, `⌘I`, `⌘U`, or the floating toolbar: bold, italic, underline, strikethrough, inline code, text color and highlighter.
- Formatting buttons light up to show what is active. Press the same shortcut again to turn it off.
- Markdown stays readable on disk. Underline and custom colors use lightweight inline markup, so opening the file in another editor never turns into a wall of noise.
- Sketches live inside the note. Press `⌥⌘D` (or **Draw sketch** in the `N` menu) to draw on a dotted canvas with four colors, three stroke widths, an eraser and undo. Drawings are stored as compact inline blocks and can be reopened and edited later.
- Live math still works as you type. A line like `1240 * 0.18 + 260` gets its answer in the mint gutter on the right. Click the answer or press `Tab` to insert it.
- Images paste with `⌘V` and land in `~/Documents/Nori/Assets/` with a compact preview.

### An infinite board for the messy part of a project

Not every thought wants to be a list. Press `⇧⌘B` or pick **New board** from the `N` menu and you get an endless dotted canvas:

- Pen and marker, rectangle, ellipse, arrow, sticky text notes, eraser, select and drag to move or resize.
- Colors and stroke width are one click away; `⌘Z` undoes, `⇧⌘Z` redoes.
- **Photo / PDF** imports images and rasterizes every page of a PDF into the board. You can also drag files from Finder or paste an image.
- Pan with two fingers or hold `Space`, zoom with `⌘+` / `⌘-`, and press `⌘0` to fit everything on screen.
- Boards are saved as Markdown files too, with their objects and `.board-assets/` sitting next to the note. Export the whole board as PNG whenever you need to share it.

### The things you would otherwise lose

- **Call recording + Whisper transcripts.** `⇧⌘R` mixes system audio and your microphone, saves a 16 kHz mono WAV, and transcribes locally with Whisper. Audio never leaves the Mac. The model downloads once on first use, then works offline and is unloaded from RAM after each job.
  - **Large v3 Turbo Q5** (574 MB) is the default for Russian and mixed-language calls.
  - **Small** (466 MB) is faster and lighter.
- **Ghost Overlay.** `⇧⌘G` fades Nori and lets clicks pass through it, so it can sit above a full-screen call as a teleprompter or cheat sheet. Adjust opacity in Settings.
- **Smart Clip.** `⇧⌘C` grabs the current selection from the app behind Nori (plus the browser URL and time) and appends it to the active note — collect quotes and links from a browser or PDF in one click without switching to Nori or wiping images and files already in the clipboard. Your clipboard is restored afterwards.
- **Instant OCR.** `⌥⇧S` hides Nori, lets you select a screen region, runs Apple Vision on it and appends the recognized text with a timestamp.
- **Command palette.** `⌘K` searches note titles and full contents and runs every action. It closes before the command starts, so Smart Clip and OCR target the app behind Nori, not Nori itself. `⌘F` searches inside the current note without leaving it.

### Three tabs, plain controls

The settings window now has three tabs: **Appearance**, **Hotkeys**, **Speech & notes**.

- **Light, dark or system** theme, with four shades for each. Light gets Paper, White, Sage and Mist; dark gets Graphite, Navy, Charcoal and Black. The paper shade switcher spans the full width and previews the change immediately.
- Five accent colors, three editor fonts (System, Serif, Mono) and an editor size from 14 to 18 px.
- **EN | RU** switch updates the whole app on the spot, including the Nori menu in the menu bar.
- Rebound any global hotkey in the Hotkeys tab. Shortcuts use physical key codes, so they behave the same on English, Russian or any other layout.
- Choose whether the tab `×` hides a note or moves it to the Trash, set automatic cleanup for notes untouched for 7, 14 or 30 days, pick the Whisper model and tune the menu-bar icon.

### Screenshots

All four are live captures of Nori 0.2.0 on macOS, taken with `screencapture -l <CGWindowID>`.

<p align="center">
  <img src="docs/screenshots/v0.2.0-editor-dark.png" width="420" alt="Nori dark editor with WYSIWYG formatting, live math and the N menu open" />
  <img src="docs/screenshots/v0.2.0-editor-light.png" width="420" alt="Nori light editor with warm paper shade and an embedded sketch block" />
</p>
<p align="center">
  <img src="docs/screenshots/v0.2.0-board.png" width="420" alt="Nori infinite board with sticky notes, drawn diagram, photo and PDF page" />
  <img src="docs/screenshots/v0.2.0-settings.png" width="420" alt="Nori settings with Appearance, Hotkeys and Speech tabs and the paper shade selector" />
</p>

### Install

**Requirements:** macOS 13 or newer, Apple Silicon (arm64).

1. Download `Nori-macOS-AppleSilicon.dmg` from [Releases](https://github.com/mrpixoff/Nori/releases).
2. Open the DMG and drag **Nori** into **Applications**.
3. The build is signed ad-hoc, not notarized by Apple, so clear the quarantine flag once:

```bash
xattr -cr "/Applications/Nori.app"
open -a Nori
```

Nori starts hidden. Press `⌥Space` to bring it up.

If macOS still complains, open **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**.

### Hotkeys

| Action | Shortcut | Notes |
| --- | --- | --- |
| Show / hide Nori | `⌥Space` | Works globally, even when Nori is hidden |
| Command palette | `⌘K` | Search notes and run actions |
| Search in current note | `⌘F` | Alongside the palette, also in the `N` menu |
| New note | `⌘N` | Opens a new tab |
| New board | `⇧⌘B` | Infinite board for diagrams, photos and PDFs |
| Insert sketch | `⌥⌘D` | Embeds a drawable sketch block in the note |
| Open file | `⌘O` | Import a Markdown file as a note |
| Save as | `⇧⌘S` | Export the active note to a chosen path |
| Close tab | `⌘W` | Hides the tab by default; the file stays on disk |
| Save now | `⌘S` | Autosave already runs 200 ms after you stop typing |
| Bold / Italic / Underline | `⌘B` / `⌘I` / `⌘U` | Applies to the current selection |
| Start / stop recording | `⇧⌘R` | System audio + microphone |
| Smart Clip | `⇧⌘C` | Quotes the frontmost app into the active note |
| OCR a screen region | `⌥⇧S` | Apple Vision, appended with a timestamp |
| Ghost overlay | `⇧⌘G` | Fade the window and pass clicks through |
| Settings | `⌘,` | Appearance, hotkeys, speech and notes |
| Board fit / zoom | `⌘0` / `⌘+` / `⌘-` | While a board is open |
| Close overlay / hide | `Esc` | Closes the palette, search or settings first |

### Recovering a closed note

By default, `×` and `⌘W` only hide a tab. The Markdown file stays in `~/Documents/Nori`. To bring it back:

- click the **`N notes`** counter in the top-right corner and pick it from the list, or
- press `⌘K` and type part of the title or any text from the note.

If you prefer closing to delete, set **Settings → Speech & notes → Tab × button** to **Delete file**. Both `×` and the context-menu action ask for confirmation and move the file to the Trash. Right-click a tab or note to rename, hide or delete it.

### Privacy and data

| What | Where |
| --- | --- |
| Notes and boards | `~/Documents/Nori/` |
| Pasted note images | `~/Documents/Nori/Assets/` |
| Board images, PDF pages | `~/Documents/Nori/.board-assets/` |
| Recordings | `~/Documents/Nori/Recordings/` |
| Config | `~/.config/nori/config.json` |
| Whisper models | `~/.cache/nori/models/` |

No accounts, no telemetry. Network access is only the one-time Whisper model download and optional currency rates for math. The newest 40 WAV recordings are kept automatically.

### Build from source

Requirements: macOS 13+, Node.js 20+, Rust, Xcode or Command Line Tools, and `cmake` (for `whisper-rs`).

```bash
npm install
npm run build              # type-check + production frontend
cd src-tauri && cargo test # Rust unit tests (97 passing)
cd .. && npx tauri build   # Nori.app + DMG
```

The DMG appears in `src-tauri/target/release/bundle/dmg/`.

### Limits, plainly

- **Apple Silicon only.** The release DMG is built for `arm64`; there is no Intel or universal build.
- **Ad-hoc signed.** It is not notarized, so the first launch needs `xattr -cr /Applications/Nori.app` or **Open Anyway**.
- **No cloud sync.** Notes are local Markdown files; sync them yourself with iCloud Drive, Git or whatever you already trust.
- **Whisper needs one download.** After that, transcription is fully offline, but the first recording with a given model needs a network connection.

### Tech stack

`Tauri 2` · `Rust` · `TypeScript` · `fend-core` · `whisper-rs` · `ScreenCaptureKit` · `cpal` · `objc2` · `Apple Vision`

### License

MIT — see [LICENSE](LICENSE).

---

<a id="russian"></a>

## Русский

<p align="center">
  <img src="docs/banners/nori-hero.svg" alt="Nori 0.2.3 — тихий блокнот для macOS, который живёт на горячей клавише" width="100%" />
</p>

<p align="center">
  <code>v0.2.3</code> · macOS 13+ (Apple Silicon) · MIT · <a href="https://github.com/mrpixoff/Nori/releases">Релизы</a>
</p>

Обычно заметки — это отдельное приложение, куда нужно не забыть зайти. Nori устроен наоборот: нажимаете `⌥Space`, и поверх текущего окна появляется небольшой редактор. Записали мысль, вставили цитату, набросали схему, записали остаток созвона — нажали `Esc`, и он исчез. Без иконки в Dock, без аккаунта и без облака.

Внутри Tauri 2, небольшой фронтенд на чистом TypeScript и нативные модули на Rust: `fend-core` для вычислений, `whisper-rs` для речи, Apple Vision для OCR, ScreenCaptureKit и `cpal` для звука.

### Что нового в v0.2.3

- **Одновременный набор и Smart Clip.** Сохранение заметки во время вставки цитаты через Smart Clip больше не затирает ни то, ни другое, а буфер обмена восстанавливается без потери обычного текста.
- **Защита настроек и заметок.** Обновления конфига и вкладок выполняются последовательно и не перезаписывают друг друга, а удалённая заметка не воскресает из-за запоздалого автосохранения.
- **Мгновенный поиск `⌘K`.** Метаданные заметок кэшируются в `notes-meta.json`, поэтому заголовки и превью не требуют пересканирования всех файлов.
- **Smart Clip сохраняет картинки и файлы.** `⇧⌘C` возвращает в буфер обмена изображения, файлы, RTF и ссылки, а не только текст.

### Что нового в v0.2.0

По сравнению с v0.1.0 это большое обновление интерфейса и возможностей:

- **Новый интерфейс и меню `N`.** Нативный редизайн под macOS: единое меню `N` для всех действий, компактная панель инструментов и обновлённая типографика. Вкладки теперь можно перетаскивать мышью.
- **Светлая «тёплая бумага» и тёмный графит.** «Бумага», «Белый», «Шалфей» и «Туман» в светлой теме; «Графит», «Синий», «Уголь» и «Чёрный» в тёмной, плюс пять акцентных цветов и три шрифта редактора.
- **WYSIWYG-форматирование.** Жирный, курсив, подчёркивание, зачёркивание, моноширинный код, цвет текста и маркер — при этом заметки остаются читаемыми Markdown-файлами.
- **Встроенные скетчи (`⌥⌘D`).** Точечный холст с цветами, толщиной линии, ластиком и отменой; рисунок хранится внутри заметки и открывается для правки.
- **Бесконечная доска (`⇧⌘B`).** Перо и маркер, фигуры, стикеры, импорт фото и PDF с раскладкой всех страниц PDF по доске.
- **Перетаскивание вкладок.** Вкладки меняются местами перетаскиванием, а переименование, скрытие и удаление доступны в контекстном меню.
- **Настройки на трёх вкладках.** «Внешний вид», «Горячие клавиши» и «Речь и заметки» с мгновенным переключением EN | RU.
- **Новая нативная иконка приложения.** Чёткая новая иконка `N`, созданная для macOS.

Подробности по каждой возможности — ниже.

**Редактор с WYSIWYG-форматированием.** Заметки по-прежнему остаются обычными `.md`-файлами в `~/Documents/Nori`, но работать с ними стало приятнее:

- Выделите слово и нажмите `⌘B`, `⌘I`, `⌘U` или кнопку на плавающей панели: жирный, курсив, подчёркивание, зачёркивание, моноширинный код, цвет текста и маркер.
- Активные кнопки подсвечиваются. Повторное нажатие снимает формат.
- Markdown на диске остаётся читаемым: подчёркивание и цвет добавляются лёгкой разметкой и не превращают файл в кашу.
- **Скетчи прямо в заметке.** Нажмите `⌥⌘D` или выберите **Рисовать скетч** в меню `N`: точечный холст, четыре цвета, три толщины, ластик и отмена. Рисунок хранится компактным встроенным блоком и открывается для правки.
- Живая математика никуда не делась: строка вроде `1240 * 0.18 + 260` получает ответ на мятном поле справа. Клик по ответу или `Tab` вставляет его в текст.
- Картинки вставляются по `⌘V` в `~/Documents/Nori/Assets/` и показываются компактным превью.

**Бесконечная доска.** Не всё удобно записывать списком. Нажмите `⇧⌘B` или выберите **Новая доска** в меню `N`:

- Перо и маркер, прямоугольник, овал, стрелка, стикеры с текстом, ластик, выделение и перетаскивание объектов.
- Цвет и толщина линии в один клик; `⌘Z` отменяет, `⇧⌘Z` возвращает.
- Кнопка **Фото / PDF** вставляет картинки и раскладывает PDF по страницам. Файлы из Finder можно просто перетащить на доску, а картинку — вставить из буфера.
- Панорама двумя пальцами или с зажатым `Space`, масштаб `⌘+` / `⌘-`, вписать всё — `⌘0`.
- Доска тоже сохраняется Markdown-файлом, а её объекты и `.board-assets/` лежат рядом. Экспорт в PNG — по кнопке.

**Запись созвонов и офлайн-расшифровка.** `⇧⌘R` смешивает системный звук и микрофон, сохраняет WAV 16 кГц моно и расшифровывает его локально через Whisper. Аудио не покидает Mac. Модель скачивается один раз при первой записи, дальше всё работает офлайн, а после расшифровки выгружается из памяти.

- **Large v3 Turbo Q5** (574 МБ) — модель по умолчанию для русской и смешанной речи.
- **Small** (466 МБ) — быстрее и легче.

**Остальные инструменты на месте.**

- **Ghost Overlay.** `⇧⌘G` делает окно полупрозрачным и пропускает клики, поэтому Nori можно держать поверх полноэкранного созвона как суфлёр или шпаргалку.
- **Smart Clip.** `⇧⌘C` забирает выделение из приложения позади Nori вместе с URL браузера и временем и аккуратно дописывает в текущую заметку — так можно собирать цитаты и ссылки из браузера или PDF в один клик, не переключаясь в блокнот и не затирая картинки и файлы, которые уже лежат в буфере обмена. Буфер обмена возвращается на место.
- **Instant OCR.** `⌥⇧S` прячет Nori, даёт выделить область экрана, распознаёт текст через Apple Vision и добавляет его с отметкой времени.
- **Палитра команд.** `⌘K` ищет по названиям и содержимому заметок и запускает любые действия. Палитра закрывается до старта команды, поэтому Smart Clip и OCR работают с приложением позади Nori. `⌘F` ищет по тексту текущей заметки.

### Настройки

Теперь в настройках три вкладки: **Внешний вид**, **Горячие клавиши**, **Речь и заметки**.

- **Светлая, тёмная или системная тема** и по четыре оттенка листа для каждой. В светлой теме доступны «Бумага», «Белый», «Шалфей» и «Туман», в тёмной — «Графит», «Синий», «Уголь» и «Чёрный». Переключатель оттенка занимает всю ширину и сразу показывает результат.
- Пять акцентных цветов, три шрифта редактора (системный, с засечками, моноширинный) и размер текста от 14 до 18 px.
- Переключатель **EN | RU** меняет язык всего интерфейса на лету, включая меню в верхней строке macOS.
- Вкладка «Горячие клавиши» позволяет переназначить любую глобальную комбинацию. Шорткаты используют физические коды клавиш и одинаково работают на русской, английской и любой другой раскладке.
- Там же выбирается поведение `×` на вкладке (скрыть или удалить в Корзину), автоочистка заметок через 7, 14 или 30 дней, модель Whisper и видимость иконки в строке меню.

### Скриншоты

Все четыре сняты с живого приложения Nori 0.2.0 на macOS через `screencapture -l <CGWindowID>`.

<p align="center">
  <img src="docs/screenshots/v0.2.0-editor-dark.png" width="420" alt="Тёмный редактор Nori с WYSIWYG-форматированием, живой математикой и открытым меню N" />
  <img src="docs/screenshots/v0.2.0-editor-light.png" width="420" alt="Светлый редактор Nori с тёплой бумажной подложкой и встроенным скетч-блоком" />
</p>
<p align="center">
  <img src="docs/screenshots/v0.2.0-board.png" width="420" alt="Бесконечная доска Nori со стикерами, схемой, фотографией и страницей PDF" />
  <img src="docs/screenshots/v0.2.0-settings.png" width="420" alt="Настройки Nori с тремя вкладками и выбором оттенка листа" />
</p>

### Установка

**Требования:** macOS 13 или новее, Apple Silicon (arm64).

1. Скачайте `Nori-macOS-AppleSilicon.dmg` из раздела [Релизы](https://github.com/mrpixoff/Nori/releases).
2. Откройте DMG и перетащите **Nori** в **Applications**.
3. Сборка подписана локально (ad-hoc) и не нотаризована Apple, поэтому один раз снимите quarantine-флаг:

```bash
xattr -cr "/Applications/Nori.app"
open -a Nori
```

Nori запускается скрытым. Нажмите `⌥Space`, чтобы показать окно.

Если macOS всё равно блокирует приложение, откройте **Системные настройки → Конфиденциальность и безопасность**, прокрутите вниз и выберите **Всё равно открыть**.

### Горячие клавиши

| Действие | Клавиши | Примечание |
| --- | --- | --- |
| Показать / скрыть Nori | `⌥Space` | Глобально, даже когда окно скрыто |
| Палитра команд | `⌘K` | Поиск заметок и запуск действий |
| Поиск в текущей заметке | `⌘F` | Работает и из меню `N` |
| Новая заметка | `⌘N` | Открывается новой вкладкой |
| Новая доска | `⇧⌘B` | Бесконечная доска для схем, фото и PDF |
| Вставить скетч | `⌥⌘D` | Встраивает рисуемый скетч-блок в заметку |
| Открыть файл | `⌘O` | Импорт Markdown-файла как заметки |
| Сохранить как | `⇧⌘S` | Экспорт активной заметки по выбранному пути |
| Закрыть вкладку | `⌘W` | По умолчанию скрывает вкладку, файл остаётся на диске |
| Сохранить сейчас | `⌘S` | Автосохранение уже работает через 200 мс |
| Жирный / курсив / подчёркнутый | `⌘B` / `⌘I` / `⌘U` | Применяется к выделенному тексту |
| Начать / остановить запись | `⇧⌘R` | Системный звук + микрофон |
| Smart Clip | `⇧⌘C` | Цитата из активного приложения в заметку |
| OCR области экрана | `⌥⇧S` | Apple Vision, с отметкой времени |
| Режим призрака | `⇧⌘G` | Прозрачность и сквозные клики |
| Настройки | `⌘,` | Внешний вид, клавиши, речь и заметки |
| Вписать доску / масштаб | `⌘0` / `⌘+` / `⌘-` | Когда открыта доска |
| Закрыть панель / скрыть окно | `Esc` | Сначала закрывает палитру, поиск или настройки |

### Как вернуть закрытую заметку

По умолчанию `×` и `⌘W` только скрывают вкладку. Markdown-файл остаётся в `~/Documents/Nori`. Чтобы вернуть заметку:

- нажмите счётчик **`N заметок`** в правом верхнем углу и выберите её из списка, или
- нажмите `⌘K` и начните вводить название или любой текст из заметки.

Если хочется закрывать с удалением, выберите **Настройки → Речь и заметки → Кнопка × на вкладке → Удалить файл**. И `×`, и удаление из контекстного меню спросят подтверждение и отправят файл в Корзину. Правый клик по вкладке или заметке открывает переименование, скрытие и удаление.

### Приватность и данные

| Что | Где |
| --- | --- |
| Заметки и доски | `~/Documents/Nori/` |
| Картинки из заметок | `~/Documents/Nori/Assets/` |
| Картинки и страницы PDF на досках | `~/Documents/Nori/.board-assets/` |
| Записи | `~/Documents/Nori/Recordings/` |
| Конфиг | `~/.config/nori/config.json` |
| Модели Whisper | `~/.cache/nori/models/` |

Никаких аккаунтов и телеметрии. Сеть нужна только для однократной загрузки модели Whisper и, при желании, курсов валют для вычислений. Хранятся 40 последних WAV-записей.

### Сборка из исходников

Требования: macOS 13+, Node.js 20+, Rust, Xcode или Command Line Tools и `cmake` (для `whisper-rs`).

```bash
npm install
npm run build              # проверка типов + production-сборка фронтенда
cd src-tauri && cargo test # юнит-тесты Rust (97 проходят)
cd .. && npx tauri build   # Nori.app + DMG
```

DMG появится в `src-tauri/target/release/bundle/dmg/`.

### Ограничения

- **Только Apple Silicon.** DMG собран под `arm64`; сборок для Intel или universal нет.
- **Подпись ad-hoc.** Приложение не нотаризовано, поэтому при первом запуске нужен `xattr -cr /Applications/Nori.app` или **Всё равно открыть**.
- **Нет облачной синхронизации.** Заметки — локальные Markdown-файлы; синхронизируйте их сами через iCloud Drive, Git или что-то ещё.
- **Whisper нужно скачать один раз.** Дальше расшифровка полностью офлайн, но для первой записи с выбранной моделью нужна сеть.

### Стек

`Tauri 2` · `Rust` · `TypeScript` · `fend-core` · `whisper-rs` · `ScreenCaptureKit` · `cpal` · `objc2` · `Apple Vision`

### Лицензия

MIT — см. [LICENSE](LICENSE).

---

<div align="center">

Сделано для macOS · [github.com/mrpixoff/Nori](https://github.com/mrpixoff/Nori)

</div>
