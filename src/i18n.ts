// Tiny dependency-free i18n layer. Language is persisted in config.json and
// applied instantly without reloading the window.

export type Lang = "en" | "ru";

const en = {
  // Shared
  cancel: "Cancel",
  confirm: "Confirm",
  close: "Close",
  done: "Done",
  copyText: "Copy text",
  selectTextFirst: "Select text or write a note first",
  copiedToClipboard: "Copied to clipboard",
  clipboardUnavailable: "Clipboard unavailable",

  // Status bar / shell
  openNotes: "Open notes",
  saved: "Saved",
  saving: "Saving…",
  saveFailed: "Save failed",
  tempHours: "Temp {n}h",
  tempMinutes: "Temp {n}m",
  tempSeconds: "Temp {n}s",
  tempExpired: "Temp expired",
  allNotes: "All notes",
  newNote: "New note",
  newNoteHotkey: "New note (⌘N)",
  noNotesYet: "No notes yet.",
  open: "Open",
  commands: "commands",
  record: "record",
  ghost: "ghost",
  settings: "settings",
  markdown: "Markdown",
  noteEditor: "Nori note",
  ghostActive: "Ghost overlay active",
  recordingTitle: "Recording",
  noteRenamed: "Note renamed",
  cannotOpenNote: "Cannot open note",
  tabDoubleClickRename: "Double-click to rename",
  unsavedChanges: "Unsaved changes",
  closeTab: "Close tab",
  closeTabAria: "Close {name}",
  renameNote: "Rename",
  hideTab: "Hide tab",
  deleteNote: "Delete note",
  deleteNoteConfirm: "Move “{name}” to the Trash?",
  deleteNoteConfirmPermanent: "Delete “{name}” permanently?",
  noteDeleted: "Note deleted",
  noteMovedToTrash: "Note moved to Trash",
  imageInserted: "Image added",
  imageDeleted: "Image removed",
  imagePreview: "Image preview",
  deleteImage: "Delete image",
  editImageMarkup: "Edit Markdown",
  imageUnsupported: "Drop a PNG, JPG, WebP or GIF image",

  // v2 chrome
  toolbarNewNote: "New note",
  toolbarOpen: "Open note…",
  toolbarSaveAs: "Save as…",
  toolbarSearch: "Search in note",
  toolbarFocusMode: "Focus mode",
  toolbarInsertImage: "Insert image",
  toolbarPin: "Pin toolbar",
  toolbarUnpin: "Unpin toolbar",
  toolbarHint: "Show toolbar (⌥T)",
  searchPlaceholder: "Find in note…",
  searchNoMatches: "No matches",
  searchClose: "Close search",
  insertImageStub: "Image insertion arrives in Stage 2",
  noteExported: "Note exported",
  noteOpened: "Note opened",
  statusWords: "{n} words",
  statusChars: "{n} chars",

  // Palette
  paletteSearch: "Search notes or run a command…",
  paletteCommands: "Commands",
  paletteNotes: "Notes",
  paletteNavigate: "navigate",
  paletteOpen: "open",
  paletteClose: "close",
  paletteEmpty: "Nothing found. Keep typing to search note contents.",
  paletteCurrent: "current",
  newNoteTitle: "New note",
  newNoteSubtitle: "Create a blank markdown note in ~/Documents/Nori",
  makeTempTitle: "Make this note temporary",
  keepTempTitle: "Keep this note permanently",
  tempSubtitle: "Temp notes self-destruct 24 hours after creation",
  qrTitle: "Generate QR code",
  qrSubtitle: "Encode the selection, or the whole note",
  recordTitle: "Start / stop call recording",
  recordSubtitle: "System audio + microphone → offline Whisper transcript",
  ghostTitle: "Toggle ghost overlay",
  ghostSubtitle: "Fade the window and click through to the app behind it",
  clipTitle: "Smart Clip selection",
  clipSubtitle: "Quote the selection from the frontmost app with source and time",
  ocrTitle: "OCR a screen region",
  ocrSubtitle: "Select an area, recognize its text with macOS Vision",
  settingsTitle: "Settings & hotkeys",
  settingsSubtitle: "Rebind global shortcuts, tune ghost opacity",
  folderTitle: "Reveal notes folder",
  folderSubtitle: "~/Documents/Nori",
  tempCreated: "Temporary note · deletes in 24h",
  tempKept: "Note is now permanent",
  recordingStarted: "Recording started",
  recordingStopped: "Recording stopped · transcribing",
  ghostOn: "Ghost mode on",
  ghostOff: "Ghost mode off",

  // Settings window
  settingsHeading: "Settings",
  settingsLede: "Nori listens globally, even when hidden.",
  globalHotkeys: "Global hotkeys",
  pressCombination: "press a combination",
  ghostOverlaySection: "Ghost overlay",
  clickThrough: "click-through cheat sheet",
  ghostHint:
    "At 45% Nori floats above full-screen apps and lets every click pass through.",
  menuBar: "Menu bar",
  optionalTray: "optional tray icon",
  showIcon: "Show icon in Menu Bar",
  clickMask: "Click the mask to show or hide Nori.",
  menuBarVisibility: "Menu bar icon visibility",
  always: "Always",
  whileRecording: "While recording",
  hidden: "Hidden",
  transcription: "Transcription",
  localWhisper: "local Whisper model",
  speechModel: "Speech model",
  whisperHint:
    "Large v3 Turbo Q5 is much more accurate for Russian dialogue. The model is downloaded on first use and unloaded after each job.",
  whisperSmall: "Small (466 MB)",
  whisperLarge: "Large v3 Turbo Q5 (574 MB)",
  permissions: "Permissions",
  permissionKinds: "microphone · accessibility · screen",
  recheckAccess: "Re-check Nori's macOS access",
  checkPermissions: "Check Permissions",
  notesSection: "Notes",
  reveal: "Reveal",
  language: "Language / Язык",
  languageHint: "Interface and menu bar update instantly.",
  resetDefaults: "Reset defaults",
  saveChanges: "Save changes",
  savingButton: "Saving…",
  pressShortcut: "Press shortcut…",
  hotkeyToggleLabel: "Show / hide Nori",
  hotkeyRecordLabel: "Start / stop call recording",
  hotkeyGhostLabel: "Toggle ghost overlay",
  hotkeyClipLabel: "Smart Clip: capture context",
  hotkeyOcrLabel: "OCR: grab text from screen",
  hotkeyToggle: "summon or dismiss the window",
  hotkeyRecord: "system audio + microphone",
  hotkeyGhost: "translucent click-through mode",
  hotkeyClip: "quote the frontmost app into this note",
  hotkeyOcr: "Vision OCR from a screen region",
  finishShortcut: "Finish recording a shortcut or press Esc to cancel.",
  settingsSaved: "Settings saved · hotkeys live",
  holdModifier: "Hold ⌘, ⌃, ⌥ or ⇧ — or use F1–F20.",
  tabsSection: "Tabs & notes",
  tabsSectionHint: "what closing a tab should do",
  closeButtonMode: "Tab × button",
  closeButtonHide: "Hide tab",
  closeButtonDelete: "Delete file",
  closeButtonHint:
    "Hide keeps the markdown file on disk. Delete asks for confirmation and moves it to the Trash.",
  autoDeleteSection: "Clean up old notes",
  autoDeleteHint:
    "On launch, notes whose file was not modified within this window are removed. The active note is always kept.",
  autoDeleteOff: "Off",
  autoDeleteDays: "{n} days",
  autoDeleteWeeks: "{n} weeks",

  // Onboarding
  onboardingEyebrow: "Welcome to Nori",
  onboardingTitle: "A few permissions and you're all set",
  onboardingSub:
    "Nori runs locally and asks only for what it needs for notes, clips and meeting transcripts.",
  micTitle: "Microphone",
  micDescription: "To record your voice in calls and meetings.",
  accessibilityTitle: "Accessibility",
  accessibilityDescription:
    "For global hotkeys and capturing Smart Clip quotes.",
  screenTitle: "Screen & system audio",
  screenDescription:
    "For reading text from the screen (OCR) and recording the other side of a call.",
  allow: "Allow",
  requesting: "Requesting…",
  granted: "✓ Granted",
  pending: "Pending",
  instantAllow: "Granted",
  startNori: "Start using Nori",
  skipForNow: "Skip and set up later",
  onboardingDone: "Nori is ready",

  // QR / confirm
  qrScanTitle: "Scan on your phone",
  qrCharsOffline: "{n} characters · offline QR",
  qrHint:
    "Showing the first 500 characters — select the text you want to encode for a cleaner QR",
  qrLabel: "QR code",
} as const;

export type MessageKey = keyof typeof en;

const ru: Record<MessageKey, string> = {
  cancel: "Отмена",
  confirm: "Подтвердить",
  close: "Закрыть",
  done: "Готово",
  copyText: "Копировать текст",
  selectTextFirst: "Выделите текст или напишите заметку",
  copiedToClipboard: "Скопировано в буфер обмена",
  clipboardUnavailable: "Буфер обмена недоступен",

  openNotes: "Открытые заметки",
  saved: "Сохранено",
  saving: "Сохранение…",
  saveFailed: "Ошибка сохранения",
  tempHours: "Врем. {n} ч",
  tempMinutes: "Врем. {n} мин",
  tempSeconds: "Врем. {n} с",
  tempExpired: "Время истекло",
  allNotes: "Все заметки",
  newNote: "Новая заметка",
  newNoteHotkey: "Новая заметка (⌘N)",
  noNotesYet: "Заметок пока нет.",
  open: "Открыта",
  commands: "команды",
  record: "запись",
  ghost: "призрак",
  settings: "настройки",
  markdown: "Markdown",
  noteEditor: "Заметка Nori",
  ghostActive: "Режим призрака включён",
  recordingTitle: "Запись",
  noteRenamed: "Заметка переименована",
  cannotOpenNote: "Не удалось открыть заметку",
  tabDoubleClickRename: "Двойной клик для переименования",
  unsavedChanges: "Несохранённые изменения",
  closeTab: "Закрыть вкладку",
  closeTabAria: "Закрыть {name}",
  renameNote: "Переименовать",
  hideTab: "Скрыть вкладку",
  deleteNote: "Удалить заметку",
  deleteNoteConfirm: "Переместить «{name}» в Корзину?",
  deleteNoteConfirmPermanent: "Удалить «{name}» с диска?",
  noteDeleted: "Заметка удалена",
  noteMovedToTrash: "Заметка перемещена в Корзину",
  imageInserted: "Картинка добавлена",
  imageDeleted: "Картинка удалена",
  imagePreview: "Просмотр картинки",
  deleteImage: "Удалить картинку",
  editImageMarkup: "Редактировать разметку",
  imageUnsupported: "Перетащите PNG, JPG, WebP или GIF",

  toolbarNewNote: "Новая заметка",
  toolbarOpen: "Открыть заметку…",
  toolbarSaveAs: "Сохранить как…",
  toolbarSearch: "Поиск по заметке",
  toolbarFocusMode: "Режим фокуса",
  toolbarInsertImage: "Вставить рисунок",
  toolbarPin: "Закрепить панель",
  toolbarUnpin: "Открепить панель",
  toolbarHint: "Показать панель (⌥T)",
  searchPlaceholder: "Найти в заметке…",
  searchNoMatches: "Совпадений нет",
  searchClose: "Закрыть поиск",
  insertImageStub: "Вставка рисунка появится на Этапе 2",
  noteExported: "Заметка экспортирована",
  noteOpened: "Заметка открыта",
  statusWords: "{n} слов",
  statusChars: "{n} симв.",

  paletteSearch: "Поиск заметок или команда…",
  paletteCommands: "Команды",
  paletteNotes: "Заметки",
  paletteNavigate: "навигация",
  paletteOpen: "открыть",
  paletteClose: "закрыть",
  paletteEmpty: "Ничего не найдено. Продолжайте печатать для поиска по тексту.",
  paletteCurrent: "текущая",
  newNoteTitle: "Новая заметка",
  newNoteSubtitle: "Создать пустую markdown-заметку в ~/Documents/Nori",
  makeTempTitle: "Сделать заметку временной",
  keepTempTitle: "Сделать заметку постоянной",
  tempSubtitle: "Временные заметки удаляются через 24 часа",
  qrTitle: "Создать QR-код",
  qrSubtitle: "Закодировать выделение или всю заметку",
  recordTitle: "Начать / остановить запись звонка",
  recordSubtitle: "Системный звук + микрофон → офлайн-расшифровка Whisper",
  ghostTitle: "Переключить режим призрака",
  ghostSubtitle: "Сделать окно прозрачным и пропускать клики к приложению позади",
  clipTitle: "Smart Clip: захватить цитату",
  clipSubtitle: "Цитата из активного приложения с источником и временем",
  ocrTitle: "OCR: текст с экрана",
  ocrSubtitle: "Выделить область и распознать текст через macOS Vision",
  settingsTitle: "Настройки и горячие клавиши",
  settingsSubtitle: "Переназначить шорткаты и настроить прозрачность",
  folderTitle: "Открыть папку заметок",
  folderSubtitle: "~/Documents/Nori",
  tempCreated: "Временная заметка · удалится через 24 ч",
  tempKept: "Заметка теперь постоянная",
  recordingStarted: "Запись началась",
  recordingStopped: "Запись остановлена · расшифровка",
  ghostOn: "Режим призрака включён",
  ghostOff: "Режим призрака выключен",

  settingsHeading: "Настройки",
  settingsLede: "Nori слушает глобальные клавиши, даже когда скрыта.",
  globalHotkeys: "Глобальные горячие клавиши",
  pressCombination: "нажмите комбинацию",
  ghostOverlaySection: "Режим призрака",
  clickThrough: "прозрачная шпаргалка",
  ghostHint:
    "На 45% Nori плавает поверх полноэкранных приложений и пропускает все клики.",
  menuBar: "Меню-бар",
  optionalTray: "необязательная иконка",
  showIcon: "Показывать иконку в меню-баре",
  clickMask: "Нажмите на маску, чтобы показать или скрыть Nori.",
  menuBarVisibility: "Видимость иконки в меню-баре",
  always: "Всегда",
  whileRecording: "Во время записи",
  hidden: "Скрыта",
  transcription: "Транскрибация",
  localWhisper: "локальная модель Whisper",
  speechModel: "Модель речи",
  whisperHint:
    "Large v3 Turbo Q5 заметно точнее для русской речи. Модель скачивается при первом использовании и выгружается после каждой задачи.",
  whisperSmall: "Small (466 МБ)",
  whisperLarge: "Large v3 Turbo Q5 (574 МБ)",
  permissions: "Разрешения",
  permissionKinds: "микрофон · универсальный доступ · экран",
  recheckAccess: "Проверить доступ Nori к macOS",
  checkPermissions: "Проверить разрешения",
  notesSection: "Заметки",
  reveal: "Показать",
  language: "Язык / Language",
  languageHint: "Интерфейс и меню-бар обновляются мгновенно.",
  resetDefaults: "Сбросить по умолчанию",
  saveChanges: "Сохранить изменения",
  savingButton: "Сохранение…",
  pressShortcut: "Нажмите шорткат…",
  hotkeyToggleLabel: "Показать / скрыть Nori",
  hotkeyRecordLabel: "Начать / остановить запись звонка",
  hotkeyGhostLabel: "Переключить режим призрака",
  hotkeyClipLabel: "Smart Clip: захватить контекст",
  hotkeyOcrLabel: "OCR: текст с экрана",
  hotkeyToggle: "показать или скрыть окно",
  hotkeyRecord: "системный звук + микрофон",
  hotkeyGhost: "полупрозрачный режим без кликов",
  hotkeyClip: "цитата из активного приложения в заметку",
  hotkeyOcr: "распознавание текста через Vision",
  finishShortcut: "Завершите запись шортката или нажмите Esc.",
  settingsSaved: "Настройки сохранены · шорткаты активны",
  holdModifier: "Удерживайте ⌘, ⌃, ⌥ или ⇧ — либо используйте F1–F20.",
  tabsSection: "Вкладки и заметки",
  tabsSectionHint: "что делает закрытие вкладки",
  closeButtonMode: "Кнопка × на вкладке",
  closeButtonHide: "Скрыть вкладку",
  closeButtonDelete: "Удалить файл",
  closeButtonHint:
    "«Скрыть» оставляет markdown-файл на диске. «Удалить» просит подтверждение и перемещает файл в Корзину.",
  autoDeleteSection: "Очистка старых заметок",
  autoDeleteHint:
    "При запуске удаляются заметки, не изменявшиеся дольше выбранного срока. Активная заметка сохраняется всегда.",
  autoDeleteOff: "Выкл",
  autoDeleteDays: "{n} дней",
  autoDeleteWeeks: "{n} недели",

  onboardingEyebrow: "Добро пожаловать в Nori",
  onboardingTitle: "Немного доступа — и всё готово",
  onboardingSub:
    "Nori работает локально и просит только то, что нужно для заметок, цитат и расшифровки созвонов.",
  micTitle: "Микрофон",
  micDescription: "Чтобы записывать твой голос на созвонах и встречах.",
  accessibilityTitle: "Универсальный доступ",
  accessibilityDescription:
    "Для глобальных горячих клавиш и захвата цитат Smart Clip.",
  screenTitle: "Запись экрана и системного аудио",
  screenDescription:
    "Для распознавания текста с экрана (OCR) и записи голоса собеседников.",
  allow: "Разрешить",
  requesting: "Запрашиваем…",
  granted: "✓ Разрешено",
  pending: "Ожидает",
  instantAllow: "Разрешено",
  startNori: "Начать работу с Nori",
  skipForNow: "Пропустить и настроить позже",
  onboardingDone: "Nori готов к работе",

  qrScanTitle: "Наведите камеру телефона",
  qrCharsOffline: "{n} символов · офлайн QR",
  qrHint:
    "Показаны первые 500 символов — выделите нужный фрагмент текста для QR",
  qrLabel: "QR-код",
};

const dictionaries: Record<Lang, Record<MessageKey, string>> = { en, ru };

let currentLanguage: Lang = "en";

export function detectLanguage(): Lang {
  const locale = (navigator.language || "en").toLowerCase();
  return locale.startsWith("ru") ? "ru" : "en";
}

export function setLanguage(language: Lang): void {
  currentLanguage = language === "ru" ? "ru" : "en";
}

export function getLanguage(): Lang {
  return currentLanguage;
}

export function t(
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  let message = dictionaries[currentLanguage][key] ?? en[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      message = message.replaceAll(`{${name}}`, String(value));
    }
  }
  return message;
}

export function noteCountLabel(count: number): string {
  if (currentLanguage === "ru") {
    const mod10 = count % 10;
    const mod100 = count % 100;
    let noun = "заметок";
    if (mod10 === 1 && mod100 !== 11) noun = "заметка";
    else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      noun = "заметки";
    }
    return `${count} ${noun}`;
  }
  return `${count} note${count === 1 ? "" : "s"}`;
}
