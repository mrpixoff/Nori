# Nori — Progress

Ultra-light macOS hotkey notebook. Obsidian Matte UI, Tauri v2 + vanilla TypeScript,
native macOS integrations. No Dock icon; an optional monochrome menu-bar icon.

## Stages

- [x] **Stage 1 — Skeleton, headless window, Obsidian Matte editor, autosave**
- [x] **Stage 2 — Hotkey manager, settings, command palette, temp notes, QR**
- [x] **Stage 3 — Live calculator / unit converter gutter (fend-core)**
- [x] **Stage 4 — Ghost overlay, Smart Clip, Instant OCR (Vision)**
- [x] **Stage 5 — Call recording, 16 kHz mixing, local Whisper transcription**
- [x] **Stage 6 — Polish, integration tests, release build, README**

## Target structure

```
Nori/
├── PROGRESS.md
├── README.md
├── package.json / tsconfig.json / vite.config.ts / index.html
├── src/                      # vanilla TS frontend
│   ├── main.ts               # app shell, status bar, autosave
│   ├── editor.ts             # editor + calculator gutter
│   ├── palette.ts            # Cmd+K palette
│   ├── settings.ts           # Cmd+, hotkey recorder / opacity
│   ├── overlay.ts            # QR + toast overlays
│   ├── api.ts                # typed invoke wrappers
│   ├── types.ts
│   └── styles.css            # Obsidian Matte design system
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json
    └── src/
        ├── main.rs / lib.rs
        ├── config.rs         # ~/.config/nori/config.json
        ├── notes.rs          # ~/Documents/Nori + metadata
        ├── hotkeys.rs        # global-hotkey registration/reload
        ├── calculator.rs     # fend-core line parser
        ├── macos_native.rs   # window modes, clip, Vision OCR
        ├── audio.rs          # SCK + cpal capture, resample, mix, WAV
        └── transcribe.rs     # whisper-rs, model download, transcript
```

## Current versions

- Rust 1.100.0, Cargo 1.100.0
- Node 26.13.0, npm 11.20.0
- Tauri 2.13, @tauri-apps/cli 2.13
- TypeScript 5.9, Vite 7

## Stage notes

### Stage 1 — complete
- Files: `src-tauri/src/lib.rs`, `config.rs`, `notes.rs`, `hotkeys.rs` (basic),
  `src/main.ts`, `src/editor.ts`, `src/api.ts`, `src/types.ts`, `src/styles.css`,
  `tauri.conf.json`, `capabilities/default.json`, icons.
- Behavior: accessory activation policy (no Dock/menu-bar), global `Alt+Space`
  toggles a centered always-on-top window, Esc hides, editor autosaves `.md`
  files to `~/Documents/Nori` after 200 ms.
- Tests: notes create/read/save/list, unique filenames, path safety; config defaults.
- Build verified with `cargo test` and `npm run build`.

### Stage 2 — complete
- Files: `config.rs` (actions, accelerators), `hotkeys.rs` (dynamic registration),
  `notes.rs` (sidecar metadata, 24 h expiry sweep), `commands` in `lib.rs`,
  `src/palette.ts`, `src/settings.ts`, `src/overlay.ts`.
- Tests: accelerator canonicalization/validation, config round-trip, temp-note
  expiry, note content search, QR payload.
- All local and global shortcuts use physical key codes (`event.code`,
  `Code::KeyK`, `Code::Comma`, `Code::KeyR`, …), so Russian and any other layout
  behave identically. Settings records physical codes too.

### Stage 3 — complete
- Files: `calculator.rs`, `src/editor.ts` gutter rendering, click/Tab insertion.
- Behavior: arithmetic, prose with numbers, percentages, unit conversions,
  comma/space thousands and offline currency rates. Dates, phones, times and
  URLs are ignored. Large numbers are grouped (`33 000`).
- Tests: parser, formatting, invalid input, rendered-equation guard.

### Stage 4 — complete
- Files: `macos_native.rs` (ghost mode, Smart Clip, Vision OCR, AppleScript),
  `objc2`/`objc2-app-kit`/`objc2-vision` bindings.
- Behavior: `⌘⇧G` fades and click-throughs the window; `⌘⇧C` quotes the
  selection with frontmost app, browser URL and time; `⌘⇧S` captures a region,
  runs Vision OCR and appends a timestamped block to the active note.
- Tests: quote formatting, template fallback, truncation, block appends,
  OCR block formatting, AppleScript escaping.

### Stage 5 — complete
- Files: `audio.rs` (ScreenCaptureKit + cpal, resampler, mixer, WAV),
  `transcribe.rs` (model download, whisper-rs, transcript formatting).
- Behavior: `⌘⇧R` toggles recording. System audio and microphone are captured,
  mixed to 16 kHz mono with soft limiting, written to
  `~/Documents/Nori/Recordings/`, and transcribed locally. The transcript is
  appended with `[MM:SS → MM:SS]` timestamps. The Whisper model is downloaded
  once to `~/.cache/nori/models/`, loaded per job and dropped afterwards.
- Tests: downmix, resampling length, soft clipping, WAV header/round-trip,
  timestamp and transcript formatting. Manually verified with Russian speech.

### Stage 6 — complete
- Renamed the product, crate, bundle id, UI strings, event names and data paths
  from Kiro to Nori. Existing `~/Documents/Kiro`, `~/.config/kiro` and
  `~/.cache/kiro` data is migrated automatically when the Nori path is absent.
- New icon generated from `app-icon.svg` (1024×1024) with `tauri icon`.
- Added `README.md` with features, permissions, hotkeys, build and data layout.
- Verified: `npm run build`, `cargo test` (54 passing), release build and DMG:
  `Nori.app` (8.15 MiB), `Nori_0.1.0_aarch64.dmg` (3.56 MiB).

### Stage 7 — live-test UX polish
- **Note tabs** — open `.md` notes appear as browser-style tabs in the top bar
  with horizontal scrolling. The active tab uses the editor background
  `#111215` with thin `#5E6AD2` accent lines; each tab shows an unsaved dot,
  closes with `×` on hover, renames on double-click, and a `+` after the last
  tab creates a note. Open tabs persist in `localStorage`, and `⌘W` closes the
  active tab. Backend commands `rename_note` / `delete_note` keep sidecar
  metadata and the active note in sync.
- **Menu-bar icon** — optional monochrome Nori ghost tray icon built from a
  44×44 opaque white RGBA mask used with `icon_templated(true)`, so macOS
  recolors it for light/dark menu bars. Left click toggles the window. Settings
  offers *Always / While recording / Hidden*, persisted as `tray_mode`;
  recording start/stop updates visibility immediately.
- **Call audio quality** — ScreenCaptureKit now captures native 48 kHz stereo;
  stereo is averaged to mono and passed through a precomputed band-limited
  windowed-sinc resampler to exactly 16 kHz f32 before Whisper. The default
  model is `ggml-small.bin` (much better Russian/dialogue accuracy), selectable
  as Base/Small in Settings and unloaded from RAM after each job. Config v1
  migrates its implicit base model to small.
- **Smart Clip hardening** — saves and restores the exact clipboard, clears it
  to detect a failed copy, verifies Accessibility with
  `AXIsProcessTrustedWithOptions`, sends physical `⌘C` (`key code 8`), waits
  120 ms, then reads text + frontmost app + browser URL. Without permission it
  shows a dialog with an **Open Settings** button.
- **Instant OCR flow** — hides Nori first, waits 180 ms, runs `screencapture -i`,
  recognizes text with Vision, appends a timestamped block, then always shows
  and focuses Nori again (even when the capture was cancelled).
- **Stable signing** — fixed bundle identifier `com.mrpixoff.nori` and
  `bundle.macOS.signingIdentity: "-"`; installs re-apply one ad-hoc signature
  with `codesign --force --deep --sign - /Applications/Nori.app`.
- Verified: `npm run build`, `cargo test` (59 passing), warning-free
  `cargo check`, release `Nori.app` rebuilt and installed.

### Stage 8 — v0.2.0: naming, subtitles, images, tab actions
- **Auto-rename from the first heading** — autosave reads a first-line
  `# Heading`, sanitizes `/ : \ * ? " < > |`, preserves `#`, allocates `-2`,
  `-3` on collisions, and never renames on an empty heading or a `##` line.
  The active note, persisted tabs and dropdown follow the new file name.
- **Descriptions** — the first `## Subtitle` is exposed as `NoteMeta.description`
  and rendered in gray under the note name in the `N notes` dropdown and the
  `⌘K` palette.
- **Images** — `⌘V` reads `NSPasteboard` PNG/TIFF (TIFF converted with `sips`);
  Finder drops accept PNG/JPG/JPEG/WebP/GIF. Files land in
  `~/Documents/Nori/Assets/<timestamp>.png`, a `![screenshot](Assets/…)` line is
  inserted at the cursor, and a compact inline preview supports click-to-enlarge
  and remove. Tauri's asset protocol is scoped to `$HOME/Documents/Nori/**`.
- **Tab & note context menus** — right-click a tab or dropdown item for
  Rename, Hide tab and Delete note (EN/RU). Delete confirms and moves the file
  to the macOS Trash via `NSFileManager.trashItemAtURL`.
- **Settings** — new config v6 fields `close_button_mode` (`hide` default /
  `delete`) and `auto_delete_days` (Off / 7 / 14 / 30). Old notes are purged on
  launch, always preserving the active note and temporary-note lifecycle.
- **Motion** — 120–150 ms ease-out transitions for new tabs, context menus and
  image previews; the Obsidian Matte palette is unchanged.
- Verified: `npm run build`, `cargo test` (82 passing), live paste/preview,
  auto-rename, context menu, Trash delete, settings persistence and signed
  `Nori.app` build.

### Stage 9 — Nori v2 UI, Stage 1: writing chrome
- **Centered writing sheet** — the editor content is `max-width: 680px`, centered
  with comfortable padding, `line-height: 1.68`, and an `-apple-system / SF Pro
  Text` stack. Light (`#FAF9F6` warm paper) and dark (`#131417` graphite) themes
  follow `prefers-color-scheme`.
- **Floating glass toolbar** — appears softly when the pointer reaches the top
  of the window or on `⌥T`, with a pin button for keeping it open. Buttons:
  New note (`⌘N`), Open note (`⌘O`, native macOS open panel), Save as (`⇧⌘S`,
  native save panel), Search (`⌘F`), Focus mode (`⌥⌘F`), and an Insert image
  stub reserved for Stage 2.
- **Search capsule** — `⌘F` slides down a glass search field with live
  highlight marks, a `1 / 5` counter, and `Enter` / `Shift+Enter` navigation.
- **Focus mode** — dims all lines except the caret line (`opacity: 0.28`,
  260 ms) and keeps the active line near the vertical center while typing.
- **Status readout** — bottom-right `SF Mono` line at 45% opacity with
  `words · chars · save state`, updated as you type.
- Preserves the existing audio recording/transcription, Ghost Overlay, Smart
  Clip, Instant OCR, autosave, calculator, tabs and image cards.
- Verified: `npm run build`, `cargo check` (warning-free), `cargo test`
  (82 passing), live toolbar/search/layout check in the built `Nori.app`.

### Stage 10 — Nori v2 UI, Stage 2: inline sketch canvas and v2 app build
- **Insert sketch** — the toolbar button and `⌥⌘D` insert a glass sketch card
  (~260px tall, `1000 / 420` aspect) at the caret and open it for drawing.
  Cards follow the light/dark theme tokens.
- **Drawing** — Pointer Events with coalesced moves and pen/trackpad pressure;
  quadratic Bézier mid-point smoothing on `<canvas>`, with a compact palette
  for four colors (adaptive ink, blue, red marker, green), three widths
  (`2`, `4` and semi-transparent `8` highlighter), eraser, undo (`⌘Z` in the
  canvas), clear and Done.
- **View mode** — sketches collapse to a compact SVG card
  (`vector-effect: non-scaling-stroke`); double-click or the edit button
  reopens the canvas, and `×` deletes the block.
- **Persistence** — each sketch is stored inline and self-contained in the
  `.md` note as `<!-- nori-sketch:v1:<base64(JSON)> -->`, so autosave, restart,
  Open and Save As (`⇧⌘S`) preserve drawings without sidecar files. Sketch
  blocks are skipped by search and note previews.
- Verified: `npm run build`, `cargo check` (warning-free), `cargo test`
  (83 passing, including sketch-block round-trip), `npx tauri build`
  (`Nori.app` 0.2.0 + DMG), installed to `/Applications/Nori.app` and
  ad-hoc signed (`codesign --force --deep --sign -`).

## Next step

Project complete. Rebuild with `npm run tauri build` after granting macOS
Screen Recording / Microphone / Accessibility permissions. The first recording
downloads the ~466 MB Whisper small model once (or choose Base in Settings).
