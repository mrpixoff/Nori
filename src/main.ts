import "./styles.css";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  api,
  onFocusEditor,
  onGhostChanged,
  onNativeInsertPrepare,
  onNotesChanged,
  onNoteUpdatedFromDisk,
  onOpenSettings,
  onQuitRequested,
  onRecording,
  onToast,
  onTranscription,
  onTrayNewNote,
} from "./api";
import { Editor } from "./editor";
import type { CalcLine } from "./types";
import { V2Chrome } from "./v2";
import { FormatToolbar } from "./format-toolbar";
import { BoardView, createEmptyBoard, isBoardContent } from "./board";
import { NoteAliases } from "./note-aliases";
import { applyAppearance } from "./appearance";
import { openPalette } from "./palette";
import { openOnboarding } from "./onboarding";
import { openSettings } from "./settings";
import type { Bootstrap, NoteMeta, RecordingPayload, SaveResult } from "./types";
import { showConfirm, showImage, showToast } from "./overlay";
import { showContextMenu } from "./context-menu";
import {
  detectLanguage,
  noteCountLabel,
  setLanguage,
  t,
} from "./i18n";
import type { Lang } from "./i18n";

setLanguage(detectLanguage());

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Nori root missing");

app.innerHTML = `
  <div class="app-card" id="app-card">
    <header class="statusbar" data-tauri-drag-region>
      <div class="status-left" data-tauri-drag-region>
        <button class="brand-button" id="brand-button" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="${t("menuLabel")}" title="${t("menuLabel")}">N</button>
        <div class="tab-scroll" id="tab-scroll">
          <div class="tab-strip" id="tab-strip" role="tablist" aria-label="${t("openNotes")}"></div>
        </div>
        <span class="save-indicator" id="save-state"><span class="save-dot"></span>${t("saved")}</span>
        <span class="temp-chip hidden" id="temp-chip"></span>
      </div>
      <div class="status-right">
        <span class="ghost-badge hidden" id="ghost-badge" title="${t("ghostActive")}">GHOST</span>
        <span class="rec-badge hidden" id="rec-badge" title="${t("recordingTitle")}">
          <span class="rec-dot"></span><span id="rec-time">REC 00:00</span>
          <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        </span>
        <button class="note-count" id="note-count" type="button" title="${t("allNotes")}" aria-haspopup="dialog" aria-expanded="false">${noteCountLabel(1)}</button>
      </div>
    </header>
    <main class="editor-wrap" id="editor-root"></main>
    <footer class="footerbar">
      <span class="hints">
        <kbd>⌘K</kbd><span id="hint-commands">${t("commands")}</span>
        <span class="sep">·</span>
        <kbd id="hint-record">⌘⇧R</kbd><span id="hint-record-label">${t("record")}</span>
        <span class="sep">·</span>
        <kbd id="hint-ghost">⌘⇧G</kbd><span id="hint-ghost-label">${t("ghost")}</span>
        <span class="sep">·</span>
        <kbd>⌘,</kbd><span id="hint-settings">${t("settings")}</span>
      </span>
      <span class="footer-right" id="footer-right">
        <span id="footer-ln">Ln 1</span>
        <span class="footer-sep">·</span>
        <span id="footer-words">0 ${t("footerWords", { n: "" }).trim()}</span>
        <span class="footer-sep">·</span>
        <span id="footer-chars">0 ${t("footerChars", { n: "" }).trim()}</span>
      </span>
    </footer>
    <div class="all-notes hidden" id="all-notes" role="dialog" aria-label="${t("allNotes")}">
      <div class="all-notes-head">
        <span id="all-notes-title">${t("allNotes")}</span>
        <button class="all-notes-new" id="all-notes-new" type="button">+ ${t("newNote")}</button>
      </div>
      <div class="all-notes-list" id="all-notes-list"></div>
    </div>
    <div class="overlay-root" id="overlay-root"></div>
  </div>
`;

const tabStrip = document.querySelector<HTMLDivElement>("#tab-strip")!;
const saveState = document.querySelector<HTMLSpanElement>("#save-state")!;
const tempChip = document.querySelector<HTMLSpanElement>("#temp-chip")!;
const noteCount = document.querySelector<HTMLButtonElement>("#note-count")!;
const allNotes = document.querySelector<HTMLDivElement>("#all-notes")!;
const allNotesList = document.querySelector<HTMLDivElement>("#all-notes-list")!;
const allNotesNew = document.querySelector<HTMLButtonElement>("#all-notes-new")!;
const footerLn = document.querySelector<HTMLSpanElement>("#footer-ln")!;
const footerWords = document.querySelector<HTMLSpanElement>("#footer-words")!;
const footerChars = document.querySelector<HTMLSpanElement>("#footer-chars")!;
const ghostBadge = document.querySelector<HTMLSpanElement>("#ghost-badge")!;
const recBadge = document.querySelector<HTMLSpanElement>("#rec-badge")!;
const overlayRoot = document.querySelector<HTMLDivElement>("#overlay-root")!;
const editorRoot = document.querySelector<HTMLElement>("#editor-root")!;

let boot: Bootstrap | null = null;
let activeName = "";
let notes: NoteMeta[] = [];
let openTabs: string[] = [];
let tabSync: Promise<void> = Promise.resolve();
let tempRemaining: number | null = null;
let saveTimer: number | undefined;
let nativeInsertHandshake = false;
let lastSavedValue = "";
let editorRevision = 0;
let calcTimer: number | undefined;
let calcToken = 0;
let lastSaveTone: "saved" | "saving" | "error" | "idle" = "idle";
let notesRoot = "";
let renderedTabs = new Set<string>();
let imageSignature = "";
let chrome: V2Chrome | null = null;

interface SaveSnapshot {
  name: string;
  content: string;
  revision: number;
}

interface NoteSaveQueue {
  tail: Promise<void>;
  pending: number;
  lastQueued: string | null;
  saved: string | null;
}

const saveQueues = new Map<string, NoteSaveQueue>();
const noteAliases = new NoteAliases();

function resolveNoteName(name: string): string {
  return noteAliases.resolve(name);
}

function saveQueue(name: string): NoteSaveQueue {
  const key = resolveNoteName(name);
  let queue = saveQueues.get(key);
  if (!queue) {
    queue = { tail: Promise.resolve(), pending: 0, lastQueued: null, saved: null };
    saveQueues.set(key, queue);
  }
  return queue;
}

function recordSavedContent(name: string, content: string): void {
  const queue = saveQueue(name);
  queue.saved = content;
  if (queue.pending === 0) queue.lastQueued = content;
}

const editor = new Editor(editorRoot, {
  onInput: () => {
    // The hidden editor must never schedule saves or touch UI while a board
    // is active.
    if (activeBoard) return;
    editorRevision += 1;
    scheduleSave();
    scheduleCalc();
    updateFooter();
    updateFooterCounts();
    renderTabs();
    refreshImagePreviews();
    window.dispatchEvent(new CustomEvent("nori:input"));
  },
  onCursorLine: (line) => {
    updateFooterLine(line);
    refreshImagePreviews();
  },
  onCalcInsert: (line, result) => {
    const calc = editor.calcAtLine(line);
    if (!calc) return;
    editor.insertCalcResult(line, result);
  },
  onImageOpen: (src) => showImage(src),
  onImageDelete: (rel) => {
    void deleteImageReference(rel);
  },
});

new FormatToolbar(editor);

let activeBoard = false;

function followRenamedNote(oldName: string, nextName: string): void {
  if (oldName === nextName) return;
  noteAliases.follow(oldName, nextName);
  const oldQueue = saveQueues.get(oldName);
  if (oldQueue) {
    saveQueues.delete(oldName);
    const existing = saveQueues.get(nextName);
    if (!existing) {
      saveQueues.set(nextName, oldQueue);
    } else {
      existing.saved = oldQueue.saved ?? existing.saved;
      existing.lastQueued = existing.lastQueued ?? oldQueue.lastQueued;
    }
    // Keep the alias until every save that still carries the old snapshot
    // name has landed, then release it so a fresh note may reuse the name.
    const settled = oldQueue.tail;
    void settled.then(
      () => noteAliases.release(oldName, nextName),
      () => noteAliases.release(oldName, nextName),
    );
  } else {
    queueMicrotask(() => noteAliases.release(oldName, nextName));
  }
  if (activeName === oldName) activeName = nextName;
  const tabIndex = openTabs.indexOf(oldName);
  if (tabIndex !== -1) openTabs[tabIndex] = nextName;
  openTabs = Array.from(new Set(openTabs));
  notes = notes.map((note) =>
    note.name === oldName ? { ...note, name: nextName } : note,
  );
  persistTabs();
  renderTabs();
}

/** Forget an alias because a real note now exists under that name again. */
function forgetAlias(name: string): void {
  noteAliases.discard(name);
}

/** Cancel pending autosave timers and wait for any save already in flight. */
async function settleSavesFor(name: string): Promise<void> {
  const resolved = resolveNoteName(name);
  const activeResolved = resolveNoteName(activeName);
  const isActive = resolved === activeResolved;
  if (isActive) {
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    if (activeBoard) await board.settleForDelete();
  }
  // A finished save may schedule one more save for newer editor text; clear
  // that timer too and wait until the queue is genuinely empty.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const queue = saveQueues.get(resolved);
    if (queue) await queue.tail.catch(() => undefined);
    if (isActive && saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = undefined;
      continue;
    }
    if (!queue || queue.pending === 0) break;
  }
}


const board = new BoardView(editorRoot, {
  assetUrl: (relative) => assetUrl(relative),
  save: async (name, content) => {
    const result = await api.saveNote(name, content);
    if (result.name !== name) followRenamedNote(name, result.name);
    return result;
  },
  onSaveState: (state) => {
    if (state === "saving") setSaveState(t("saving"), "saving");
    else if (state === "saved") setSaveState(t("saved"), "saved");
    else setSaveState(t("saveFailed"), "error");
  },
  onChange: () => {
    renderTabs();
    window.dispatchEvent(new CustomEvent("nori:input"));
  },
  onSaved: (name) => {
    const note = notes.find((item) => item.name === name);
    if (note) note.modified_ms = Date.now();
    renderTabs();
  },
  showToast: (message, tone, duration) => showToast(message, tone, duration),
});

async function createBoardFromUi(): Promise<void> {
  try {
    await flushSave();
    const title = t("boardUntitled");
    const meta = await api.createNote(title);
    forgetAlias(meta.name);
    const switchResult = await api.switchNote(meta.name);
    const heading = (switchResult.note || meta.name).replace(/\.md$/i, "");
    const content = createEmptyBoard(heading);
    const saved = await api.saveNote(switchResult.note, content);
    notes = await api.listNotes();
    applyNote(saved.name, content, switchResult.temp_remaining_secs);
    renderNotesCount();
    board.focus();
  } catch (error) {
    showToast(String(error), "danger");
  }
}

chrome = new V2Chrome({
  editor,
  createNote: () => void createNoteFromUi(),
  createBoard: () => void createBoardFromUi(),
  openNote: () => openExternalFile(),
  saveAs: () => {
    if (!activeBoard) void saveNoteAs();
  },
  insertSketch: () => {
    if (activeBoard) return;
    chrome?.closeSearch();
    editor.focus();
    editor.insertSketch();
  },
  openSettings: () => openSettings(),
});

async function saveNoteAs(): Promise<void> {
  if (!activeName || activeBoard) return;
  try {
    await flushSave();
    const path = await api.exportNoteAs(activeName, editor.value);
    if (path) showToast(t("noteExported"), "success");
  } catch (error) {
    showToast(String(error), "danger", 3200);
  }
}

async function openExternalFile(): Promise<void> {
  try {
    await flushSave();
    const result = await api.openExternalNote();
    if (!result) return;
    notes = result.notes;
    applyNote(result.note, result.content, result.temp_remaining_secs);
    renderNotesCount();
    if (activeBoard) board.focus();
    else editor.focus();
    showToast(t("noteOpened"), "success");
  } catch (error) {
    showToast(String(error), "danger", 3200);
  }
}

function formatCount(count: number, _noun: string): string {
  return noteCountLabel(count);
}

function renderNotesCount(): void {
  noteCount.textContent = formatCount(notes.length, "note");
  if (!allNotes.classList.contains("hidden")) renderAllNotes();
}

function hideAllNotes(): void {
  allNotes.classList.add("hidden");
  noteCount.setAttribute("aria-expanded", "false");
}

function renderAllNotes(): void {
  allNotesList.replaceChildren();
  const all = [...notes].sort((a, b) => b.modified_ms - a.modified_ms);
  for (const note of all) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "all-notes-item";
    const isOpen = openTabs.includes(note.name);
    if (isOpen) item.classList.add("open");
    if (note.name === activeName) item.classList.add("active");

    const body = document.createElement("span");
    body.className = "all-notes-body";
    const title = document.createElement("span");
    title.className = "all-notes-title";
    title.textContent = note.title || note.name;
    body.append(title);
    if (note.description) {
      const description = document.createElement("span");
      description.className = "all-notes-description";
      description.textContent = note.description;
      body.append(description);
    }

    const meta = document.createElement("span");
    meta.className = "all-notes-meta";
    meta.textContent = isOpen ? t("open") : note.name;

    item.append(body, meta);
    item.title = note.name;
    item.addEventListener("click", () => {
      hideAllNotes();
      if (note.name === activeName) {
        if (activeBoard) board.focus();
        else editor.focus();
        return;
      }
      void selectTab(note.name).catch((error) => showToast(String(error), "danger"));
    });
    item.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      showNoteContextMenu(event.clientX, event.clientY, note.name);
    });
    allNotesList.append(item);
  }
  if (all.length === 0) {
    const empty = document.createElement("p");
    empty.className = "all-notes-empty";
    empty.textContent = t("noNotesYet");
    allNotesList.append(empty);
  }
}

function toggleAllNotes(): void {
  if (allNotes.classList.contains("hidden")) {
    renderAllNotes();
    allNotes.classList.remove("hidden");
    noteCount.setAttribute("aria-expanded", "true");
  } else {
    hideAllNotes();
  }
}

function persistTabs(): void {
  if (!activeName) return;
  const tabs = [...openTabs];
  const active = activeName;
  // Serialize writes so a slow earlier call cannot overwrite a newer tab list
  // in config.json.
  tabSync = tabSync.then(async () => {
    try {
      const config = await api.saveTabs(tabs, active);
      if (boot) boot.config = config;
    } catch (error) {
      console.error("[nori] cannot persist tabs", error);
    }
  });
}

function isDirty(): boolean {
  if (activeBoard) return board.isDirty();
  return editor.value !== lastSavedValue;
}

function scrollActiveTabIntoView(): void {
  const active = tabStrip.querySelector<HTMLElement>(".tab.active");
  active?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

interface TabDragState {
  tab: HTMLElement;
  name: string;
  index: number;
  startX: number;
  startY: number;
  pointerId: number;
  started: boolean;
  width: number;
  target: number;
  rects: Array<{ left: number; width: number }>;
}

let tabDrag: TabDragState | null = null;
let suppressTabClickUntil = 0;

function tabElements(): HTMLElement[] {
  return Array.from(tabStrip.querySelectorAll<HTMLElement>(".tab"));
}

function startTabDrag(event: PointerEvent, tab: HTMLElement, name: string): void {
  if (event.button !== 0) return;
  if ((event.target as HTMLElement).closest(".tab-close")) return;
  const index = openTabs.indexOf(name);
  if (index === -1) return;
  const rects = tabElements().map((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, width: rect.width };
  });
  tabDrag = {
    tab,
    name,
    index,
    startX: event.clientX,
    startY: event.clientY,
    pointerId: event.pointerId,
    started: false,
    width: rects[index]?.width ?? tab.offsetWidth,
    target: index,
    rects,
  };
  tab.setPointerCapture(event.pointerId);
  tab.addEventListener("pointermove", handleTabDrag);
  tab.addEventListener("pointerup", endTabDrag);
  tab.addEventListener("pointercancel", endTabDrag);
}

function handleTabDrag(event: PointerEvent): void {
  const drag = tabDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.started) {
    if (Math.hypot(dx, dy) < 5) return;
    drag.started = true;
    drag.tab.classList.add("dragging");
    tabStrip.classList.add("tab-dragging");
  }
  event.preventDefault();
  drag.tab.style.transform = `translateX(${dx}px)`;

  let target = drag.index;
  const tabs = tabElements();
  for (let index = 0; index < tabs.length; index += 1) {
    if (index === drag.index) continue;
    const rect = drag.rects[index];
    if (!rect) continue;
    const center = rect.left + rect.width / 2;
    if (index < drag.index && event.clientX < center) {
      target = Math.min(target, index);
    } else if (index > drag.index && event.clientX > center) {
      target = Math.max(target, index);
    }
  }
  drag.target = target;

  const shift = drag.width + 1;
  for (let index = 0; index < tabs.length; index += 1) {
    if (index === drag.index) continue;
    let offset = 0;
    if (drag.index < target && index > drag.index && index <= target) {
      offset = -shift;
    } else if (target < drag.index && index >= target && index < drag.index) {
      offset = shift;
    }
    tabs[index].style.transform = offset ? `translateX(${offset}px)` : "";
  }
}

function endTabDrag(event: PointerEvent): void {
  const drag = tabDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  tabDrag = null;
  drag.tab.removeEventListener("pointermove", handleTabDrag);
  drag.tab.removeEventListener("pointerup", endTabDrag);
  drag.tab.removeEventListener("pointercancel", endTabDrag);
  try {
    drag.tab.releasePointerCapture(event.pointerId);
  } catch {
    // The pointer may already be released after cancel.
  }
  drag.tab.classList.remove("dragging");
  tabStrip.classList.remove("tab-dragging");
  for (const element of tabElements()) {
    element.style.transform = "";
  }
  if (!drag.started) return;

  suppressTabClickUntil = Date.now() + 260;
  const from = openTabs.indexOf(drag.name);
  if (from === -1 || drag.target === from) return;
  const [moved] = openTabs.splice(from, 1);
  if (!moved) return;
  openTabs.splice(Math.min(drag.target, openTabs.length), 0, moved);
  persistTabs();
  renderTabs();
}

function buildTab(name: string): HTMLDivElement {
  const tab = document.createElement("div");
  tab.className = `tab${name === activeName ? " active" : ""}${
    name === activeName && isDirty() ? " dirty" : ""
  }`;
  tab.dataset.name = name;
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-selected", String(name === activeName));
  tab.title = `${name}\n${t("tabDoubleClickRename")}`;
  if (!renderedTabs.has(name)) tab.classList.add("tab-new");

  const title = document.createElement("span");
  title.className = "tab-title";
  title.textContent = name;

  const dirty = document.createElement("span");
  dirty.className = "tab-dirty";
  dirty.setAttribute("aria-hidden", "true");
  dirty.title = t("unsavedChanges");

  const close = document.createElement("button");
  close.type = "button";
  close.className = "tab-close";
  close.setAttribute("aria-label", t("closeTabAria", { name }));
  close.title = t("closeTab");
  close.textContent = "×";
  close.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void closeTab(name, true);
  });

  let clickTimer: number | undefined;
  tab.addEventListener("pointerdown", (event) => {
    startTabDrag(event, tab, name);
  });
  tab.addEventListener("click", (event) => {
    if (Date.now() < suppressTabClickUntil) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.detail > 1) return;
    if (clickTimer) window.clearTimeout(clickTimer);
    clickTimer = window.setTimeout(() => {
      clickTimer = undefined;
      void selectTab(name);
    }, 170);
  });
  tab.addEventListener("dblclick", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (clickTimer) {
      window.clearTimeout(clickTimer);
      clickTimer = undefined;
    }
    startTabRename(tab, name);
  });
  tab.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    showNoteContextMenu(event.clientX, event.clientY, name);
  });

  tab.append(title, dirty, close);
  return tab;
}

function renderTabs(): void {
  tabStrip.replaceChildren();
  for (const name of openTabs) {
    tabStrip.append(buildTab(name));
  }

  const add = document.createElement("button");
  add.type = "button";
  add.className = "tab-add";
  add.title = t("newNoteHotkey");
  add.setAttribute("aria-label", t("newNote"));
  add.textContent = "+";
  add.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void createNoteFromUi();
  });
  tabStrip.append(add);
  renderedTabs = new Set(openTabs);

  window.requestAnimationFrame(scrollActiveTabIntoView);
}

async function selectTab(name: string): Promise<void> {
  if (name === activeName) {
    if (activeBoard) board.focus();
    else editor.focus();
    return;
  }
  try {
    await loadNote(name);
  } catch (error) {
    showToast(String(error), "danger");
  }
}

async function closeTab(name: string, viaCloseButton = false): Promise<void> {
  const index = openTabs.indexOf(name);
  if (index === -1) return;

  if (viaCloseButton && boot?.config.close_button_mode === "delete") {
    await deleteNoteFlow(name, true);
    return;
  }

  if (name !== activeName) {
    openTabs.splice(index, 1);
    persistTabs();
    renderTabs();
    return;
  }

  try {
    await flushSave();
  } catch (error) {
    showToast(String(error), "danger");
    return;
  }

  openTabs.splice(index, 1);
  persistTabs();

  if (openTabs.length === 0) {
    renderTabs();
    await createNoteFromUi();
    return;
  }

  const next = openTabs[Math.min(index, openTabs.length - 1)];
  try {
    await loadNote(next);
  } catch (error) {
    showToast(String(error), "danger");
  }
}

function showNoteContextMenu(x: number, y: number, name: string): void {
  showContextMenu(x, y, [
    {
      label: t("renameNote"),
      action: () => renameNoteFromMenu(name),
    },
    {
      label: t("hideTab"),
      action: () => closeTab(name),
    },
    { label: "", separator: true, action: () => undefined },
    {
      label: t("deleteNote"),
      danger: true,
      action: () => deleteNoteFlow(name, true),
    },
  ]);
}

async function renameNoteFromMenu(name: string): Promise<void> {
  hideAllNotes();
  try {
    if (name !== activeName) await selectTab(name);
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const tab = Array.from(tabStrip.querySelectorAll<HTMLDivElement>(".tab")).find(
      (item) => item.dataset.name === name,
    );
    if (tab) startTabRename(tab, name);
  } catch (error) {
    showToast(String(error), "danger");
  }
}

async function deleteNoteFlow(name: string, confirm: boolean): Promise<void> {
  if (confirm) {
    const ok = await showConfirm(
      t("deleteNoteConfirm", { name }),
      t("deleteNote"),
    );
    if (!ok) return;
  }
  try {
    const resolved = resolveNoteName(name);
    const wasActive = resolved === resolveNoteName(activeName);
    await settleSavesFor(resolved);
    // BUG-4: cancel any debounce that could still fire after the note is
    // trashed and recreate it. settleSavesFor drains in-flight saves; clear
    // the pending timer and drop the queue explicitly as a hard stop.
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    // A deleted note must not keep a stale alias or save queue around, or a
    // later note with the same name could inherit its content.
    forgetAlias(resolved);
    saveQueues.delete(resolved);
    const result = await api.deleteNote(resolved, false);
    notes = result.notes;
    openTabs = openTabs.filter((tab) => tab !== resolved);
    if (wasActive) {
      if (!openTabs.includes(result.note)) openTabs.push(result.note);
      applyNote(result.note, result.content, result.temp_remaining_secs);
    }
    persistTabs();
    renderNotesCount();
    renderTabs();
    hideAllNotes();
    showToast(t("noteMovedToTrash"), "success");
  } catch (error) {
    showToast(String(error), "danger", 3200);
  }
}

function assetUrl(relative: string): string {
  if (!notesRoot) return "";
  return convertFileSrc(`${notesRoot}/${relative}`);
}

function refreshImagePreviews(): void {
  if (!notesRoot || !activeName) {
    editor.setImagePreviews([]);
    return;
  }
  const previews = [];
  const lines = editor.value.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const pattern = /!\[[^\]]*\]\((Assets\/[^)\s]+)\)/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(lines[index])) !== null) {
      previews.push({
        line: index,
        rel: match[1],
        src: assetUrl(match[1]),
      });
    }
  }
  const signature = `${activeName}|${previews.map((item) => `${item.line}:${item.rel}`).join("|")}`;
  if (signature === imageSignature) return;
  imageSignature = signature;
  editor.setImagePreviews(previews);
}

function insertImage(relative: string): void {
  editor.insertImageMarkdown(relative);
  refreshImagePreviews();
  showToast(t("imageInserted"), "success");
}

async function deleteImageReference(relative: string): Promise<void> {
  if (!editor.removeImageReference(relative)) return;
  refreshImagePreviews();
  showToast(t("imageDeleted"), "success");
}

async function importDroppedImages(paths: string[]): Promise<void> {
  for (const path of paths) {
    const extension = path.split(".").pop()?.toLowerCase() ?? "";
    if (!["png", "jpg", "jpeg", "webp", "gif"].includes(extension)) {
      showToast(t("imageUnsupported"), "danger");
      continue;
    }
    try {
      const relative = await api.importImage(path);
      insertImage(relative);
    } catch (error) {
      showToast(String(error), "danger", 3200);
    }
  }
}

function startTabRename(tab: HTMLDivElement, name: string): void {
  const base = name.replace(/\.md$/i, "");
  const title = tab.querySelector<HTMLSpanElement>(".tab-title");
  if (!title) return;

  const input = document.createElement("input");
  input.className = "tab-rename";
  input.type = "text";
  input.value = base;
  input.spellcheck = false;
  title.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = async (commit: boolean): Promise<void> => {
    if (finished) return;
    finished = true;
    const next = input.value.trim();
    if (!commit || !next || next === base) {
      renderTabs();
      return;
    }
    try {
      await flushSave();
      const result = await api.renameNote(name, next);
      const tabIndex = openTabs.indexOf(name);
      if (tabIndex !== -1) openTabs[tabIndex] = result.renamed;
      openTabs = Array.from(new Set(openTabs));
      notes = result.notes;
      forgetAlias(name);
      saveQueues.delete(name);
      persistTabs();
      applyNote(result.note, result.content, result.temp_remaining_secs);
      renderNotesCount();
      showToast(t("noteRenamed"), "success");
    } catch (error) {
      showToast(String(error), "danger");
      renderTabs();
    }
  };

  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      void finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      void finish(false);
    }
  });
  input.addEventListener("click", (event) => event.stopPropagation());
  input.addEventListener("dblclick", (event) => event.stopPropagation());
  input.addEventListener("blur", () => {
    void finish(true);
  });
}

async function createNoteFromUi(): Promise<void> {
  try {
    await window.__nori.createNote();
  } catch (error) {
    showToast(String(error), "danger");
  }
}

function renderTemp(): void {
  if (tempRemaining === null) {
    tempChip.classList.add("hidden");
    tempChip.textContent = "";
    return;
  }
  tempChip.classList.remove("hidden");
  const seconds = Math.max(0, tempRemaining);
  if (seconds >= 3600) {
    tempChip.textContent = t("tempHours", { n: Math.ceil(seconds / 3600) });
  } else if (seconds >= 60) {
    tempChip.textContent = t("tempMinutes", { n: Math.ceil(seconds / 60) });
  } else if (seconds > 0) {
    tempChip.textContent = t("tempSeconds", { n: seconds });
  } else {
    tempChip.textContent = t("tempExpired");
  }
}

function setSaveState(label: string, tone: "saved" | "saving" | "error" | "idle" = "idle"): void {
  lastSaveTone = tone;
  saveState.className = `save-indicator ${tone}`;
  saveState.innerHTML = `<span class="save-dot"></span>${label}`;
}

function setGhostBadge(active: boolean): void {
  ghostBadge.classList.toggle("hidden", !active);
  ghostBadge.setAttribute("aria-pressed", String(active));
}

function applyLanguage(language: Lang): void {
  setLanguage(language);
  document.documentElement.lang = language;
  tabStrip.setAttribute("aria-label", t("openNotes"));
  noteCount.title = t("allNotes");
  allNotes.setAttribute("aria-label", t("allNotes"));
  const allNotesTitle = document.querySelector<HTMLElement>("#all-notes-title");
  if (allNotesTitle) allNotesTitle.textContent = t("allNotes");
  allNotesNew.textContent = `+ ${t("newNote")}`;
  ghostBadge.title = t("ghostActive");
  recBadge.title = t("recordingTitle");
  const hintCommands = document.querySelector<HTMLElement>("#hint-commands");
  if (hintCommands) hintCommands.textContent = t("commands");
  const hintRecord = document.querySelector<HTMLElement>("#hint-record-label");
  if (hintRecord) hintRecord.textContent = t("record");
  const hintGhost = document.querySelector<HTMLElement>("#hint-ghost-label");
  if (hintGhost) hintGhost.textContent = t("ghost");
  const hintSettings = document.querySelector<HTMLElement>("#hint-settings");
  if (hintSettings) hintSettings.textContent = t("settings");
  editor.textarea.setAttribute("aria-label", t("noteEditor"));
  const saveLabels: Record<typeof lastSaveTone, string> = {
    saved: t("saved"),
    saving: t("saving"),
    error: t("saveFailed"),
    idle: saveState.textContent ?? "",
  };
  setSaveState(saveLabels[lastSaveTone], lastSaveTone);
  renderTemp();
  renderNotesCount();
  renderTabs();
  if (!allNotes.classList.contains("hidden")) renderAllNotes();
  updateFooter();
  updateFooterCounts();
  chrome?.refreshLabels();
}


function markSaved(savedMs: number): void {
  setSaveState(t("saved"), "saved");
  const note = notes.find((item) => item.name === activeName);
  if (note) {
    note.modified_ms = savedMs;
  }
  lastSavedValue = editor.value;
  renderTabs();
}

/** Mirror of Rust `macos_native::append_block`: join two blocks with a blank
 * line so a native insertion appended to live editor text keeps the same
 * formatting as an on-disk append. */
function appendBlock(existing: string, block: string): string {
  const base = existing.replace(/\s+$/, "");
  const tail = block.replace(/\s+$/, "");
  if (!base) return `${tail}\n`;
  return `${base}\n\n${tail}\n`;
}

function scheduleSave(): void {
  // BUG-1: during the native-insert handshake a save would race the Rust
  // append (the file on disk does not yet contain the block). Drop any
  // pending debounce and let the handshake finish; the buffer keeps the
  // keystrokes and the next input re-arms the save.
  if (nativeInsertHandshake) {
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    return;
  }
  if (activeBoard) return;
  setSaveState(t("saving"), "saving");
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = undefined;
    void saveNow().catch(() => undefined);
  }, 200);
}

async function performNoteSave(snapshot: SaveSnapshot): Promise<void> {
  const requestedName = resolveNoteName(snapshot.name);
  let result: SaveResult;
  try {
    result = await api.saveNote(requestedName, snapshot.content);
  } catch (error) {
    const stillCurrent =
      !activeBoard &&
      resolveNoteName(snapshot.name) === activeName &&
      snapshot.revision === editorRevision;
    if (stillCurrent) {
      setSaveState(t("saveFailed"), "error");
      renderTabs();
    }
    console.error("[nori] save failed", error);
    throw error;
  }
  let finalName = requestedName;
  if (result.name !== requestedName) {
    followRenamedNote(requestedName, result.name);
    finalName = resolveNoteName(requestedName);
  }
  const queue = saveQueue(finalName);
  queue.saved = snapshot.content;

  const isCurrent =
    !activeBoard &&
    resolveNoteName(snapshot.name) === activeName &&
    snapshot.revision === editorRevision &&
    editor.value === snapshot.content;
  if (isCurrent) {
    markSaved(result.saved_ms);
    tempRemaining = result.expires_ms
      ? Math.max(0, Math.floor((result.expires_ms - Date.now()) / 1000))
      : null;
    renderTemp();
  } else {
    const note = notes.find((item) => item.name === finalName);
    if (note) note.modified_ms = result.saved_ms;
    // If the active note still has newer text, make sure another save runs.
    if (
      !activeBoard &&
      finalName === activeName &&
      editor.value !== snapshot.content &&
      saveTimer === undefined
    ) {
      const latest = saveQueue(activeName);
      if (!(latest.pending > 0 && latest.lastQueued === editor.value)) {
        scheduleSave();
      }
    }
  }
}

function enqueueNoteSave(snapshot: SaveSnapshot): Promise<void> {
  const queue = saveQueue(snapshot.name);
  if (queue.pending > 0 && queue.lastQueued === snapshot.content) {
    return queue.tail;
  }
  if (queue.pending === 0 && queue.saved === snapshot.content) {
    return Promise.resolve();
  }
  queue.pending += 1;
  queue.lastQueued = snapshot.content;
  const previous = queue.tail;
  const task = previous
    .catch(() => undefined)
    .then(() => performNoteSave(snapshot));
  const tracked = task.finally(() => {
    queue.pending = Math.max(0, queue.pending - 1);
  });
  queue.tail = tracked;
  return tracked;
}

async function saveNow(): Promise<void> {
  if (activeBoard) return flushBoard();
  if (!activeName) return;
  const snapshot: SaveSnapshot = {
    name: resolveNoteName(activeName),
    content: editor.value,
    revision: editorRevision,
  };
  const queue = saveQueue(snapshot.name);
  if (queue.pending > 0 && queue.lastQueued === snapshot.content) {
    await queue.tail;
    return;
  }
  if (queue.pending === 0 && queue.saved === snapshot.content) {
    lastSavedValue = snapshot.content;
    setSaveState(t("saved"), "saved");
    return;
  }
  await enqueueNoteSave(snapshot);
}

async function flushBoard(): Promise<void> {
  return board.flush();
}

function scheduleCalc(): void {
  if (calcTimer) window.clearTimeout(calcTimer);
  calcTimer = window.setTimeout(() => {
    void refreshCalculations();
  }, 120);
}

async function refreshCalculations(): Promise<void> {
  if (!activeName) return;
  const token = ++calcToken;
  const lines = editor.value.split("\n");
  if (!lines.some((line) => /\d/.test(line))) {
    editor.setCalcLines([]);
    return;
  }
  try {
    const results: CalcLine[] = await api.calculate(lines);
    if (token !== calcToken) return;
    editor.setCalcLines(results);
  } catch (error) {
    console.error("[nori] calculator failed", error);
  }
}

async function flushSave(): Promise<void> {
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  if (activeBoard) return board.flush();
  return saveNow();
}

function openBoardSafely(name: string, content: string): boolean {
  try {
    board.open(name, content);
    return true;
  } catch (error) {
    board.close();
    activeBoard = false;
    editorRoot.classList.remove("board-active");
    chrome?.setBoardActive(false);
    showToast(String(error), "danger", 5200);
    return false;
  }
}

function applyNote(name: string, content: string, tempSecs: number | null): void {
  // A real file now exists under this name, so an older autosave alias for
  // the same name is stale and must never redirect future saves elsewhere.
  forgetAlias(name);
  activeName = name;
  if (!openTabs.includes(name)) {
    openTabs.push(name);
    persistTabs();
  }
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  editorRevision += 1;
  tempRemaining = tempSecs;
  renderTemp();
  if (isBoardContent(content) && openBoardSafely(name, content)) {
    activeBoard = true;
    editorRoot.classList.add("board-active");
    chrome?.setBoardActive(true);
    setSaveState(t("saved"), "saved");
    footerLn.textContent = "—";
    footerWords.textContent = `0 ${t("footerWords", { n: "" }).trim()}`;
    footerChars.textContent = `0 ${t("footerChars", { n: "" }).trim()}`;
    renderTabs();
    return;
  }
  if (activeBoard) {
    activeBoard = false;
    board.close();
    editorRoot.classList.remove("board-active");
    chrome?.setBoardActive(false);
  }
  editor.setValue(content);
  lastSavedValue = content;
  recordSavedContent(name, content);
  setSaveState(t("saved"), "saved");
  editor.setCalcLines([]);
  scheduleCalc();
  updateFooter();
  updateFooterCounts();
  footerLn.textContent = "Ln 1";
  renderTabs();
  refreshImagePreviews();
}

async function refreshActiveIfClean(name: string): Promise<void> {
  if (name !== activeName || isDirty()) return;
  const result = await api.switchNote(name);
  notes = result.notes;
  applyNote(result.note, result.content, result.temp_remaining_secs);
  renderNotesCount();
}

async function loadNote(name: string): Promise<void> {
  if (name === activeName) {
    if (activeBoard) board.focus();
    else editor.focus();
    return;
  }
  await flushSave();
  const result = await api.switchNote(name);
  notes = result.notes;
  applyNote(result.note, result.content, result.temp_remaining_secs);
  renderNotesCount();
  if (activeBoard) board.focus();
  else editor.focus();
}

function reconcileTabs(): void {
  const known = new Set(notes.map((note) => note.name));
  openTabs = openTabs.filter((name) => known.has(name));
  if (activeName && !openTabs.includes(activeName) && known.has(activeName)) {
    openTabs.push(activeName);
  }
  persistTabs();
  renderTabs();
}

function updateFooter(): void {
  const config = boot?.config;
  if (!config) return;
  const record = config.hotkeys.find((item) => item.action === "record");
  const ghost = config.hotkeys.find((item) => item.action === "ghost");
  const recordHint = document.querySelector<HTMLElement>("#hint-record");
  const ghostHint = document.querySelector<HTMLElement>("#hint-ghost");
  if (recordHint && record) recordHint.textContent = record.pretty;
  if (ghostHint && ghost) ghostHint.textContent = ghost.pretty;
}

function footerText(): string {
  return editor.value
    .split("\n")
    .filter((line) => !/^\s*<!--\s*nori-sketch:v1:/.test(line))
    .join("\n");
}

function updateFooterCounts(): void {
  const text = footerText();
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  footerWords.textContent = t("footerWords", { n: words });
  footerChars.textContent = t("footerChars", { n: text.length });
}

function updateFooterLine(line: number): void {
  footerLn.textContent = `Ln ${line + 1}`;
}

function updateCursorFooter(): void {
  const line = editor.currentLine();
  updateFooterLine(line.index);
}

async function initialize(): Promise<void> {
  try {
    boot = await api.bootstrap();
    notesRoot = boot.notes_root;
    notes = boot.notes;
    const known = new Set(notes.map((note) => note.name));
    // Tabs live in config.json. On upgrade the stored list is empty, so open
    // every note instead of hiding old files.
    openTabs = boot.config.open_tabs.filter((name) => known.has(name));
    if (openTabs.length === 0) openTabs = notes.map((note) => note.name);
    if (!openTabs.includes(boot.note)) openTabs.push(boot.note);
    persistTabs();
    applyNote(boot.note, boot.content, boot.temp_remaining_secs);
    applyAppearance(boot.config);
    renderNotesCount();
    updateFooter();
    setSaveState(t("saved"), "saved");
    void api
      .ghostStatus()
      .then((status) => setGhostBadge(status.active))
      .catch((error) => console.error("[nori] ghost status failed", error));
    applyLanguage(boot.config.language);
    if (activeBoard) board.focus();
    else editor.focus();
  } catch (error) {
    setSaveState(t("cannotOpenNote"), "error");
    console.error("[nori] bootstrap failed", error);
  }

  await onFocusEditor(() => {
    if (activeBoard) {
      board.focus();
      return;
    }
    editor.focus();
    updateCursorFooter();
  });
  await onGhostChanged((status) => {
    setGhostBadge(status.active);
  });
  await onNotesChanged(async () => {
    notes = await api.listNotes();
    renderNotesCount();
    reconcileTabs();
  });
  await onToast((message, tone) => {
    showToast(message, tone === "danger" ? "danger" : tone === "success" ? "success" : "info");
  });
  await onRecording((raw) => {
    const payload = raw as unknown as RecordingPayload;
    if (payload.state === "recording") {
      window.__nori.setRecBadge(payload.seconds ?? 0, payload.level ?? 0.2);
      return;
    }
    window.__nori.setRecBadge(null);
    if (payload.message && payload.state !== "idle") {
      showToast(payload.message, payload.state === "downloading" ? "info" : "info", 3200);
    }
  });
  await onTranscription(async (raw) => {
    const note = typeof raw.note === "string" ? raw.note : "";
    if (note && note === activeName) {
      await refreshActiveIfClean(note);
    }
  });

  // Smart Clip / OCR / transcription write the note in Rust before emitting.
  // Replace the whole buffer (and `lastSavedValue`) so the autosave debounce
  // cannot overwrite the fresh file with stale editor text. When the user
  // typed newer text after `flush_frontend`, the on-disk snapshot is stale —
  // append the inserted block to the live buffer instead of clobbering it
  // (BUG-1).
  await onNoteUpdatedFromDisk(async (note, content, block) => {
    if (note !== activeName) return;
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    editorRevision += 1;
    if (isBoardContent(content) && openBoardSafely(note, content)) {
      activeBoard = true;
      editorRoot.classList.add("board-active");
      chrome?.setBoardActive(true);
      recordSavedContent(note, content);
      footerLn.textContent = "—";
    } else {
      if (activeBoard) {
        activeBoard = false;
        board.close();
        editorRoot.classList.remove("board-active");
        chrome?.setBoardActive(false);
      }
      let merged = content;
      if (!activeBoard && editor.value !== content) {
        merged = block ? appendBlock(editor.value, block) : editor.value;
      }
      editor.setValue(merged);
      lastSavedValue = merged;
      recordSavedContent(note, merged);
      setSaveState(t("saved"), "saved");
      editor.setCalcLines([]);
      scheduleCalc();
      updateFooter();
      updateFooterCounts();
    }
    try {
      notes = await api.listNotes();
      renderNotesCount();
    } catch (error) {
      console.error("[nori] cannot refresh notes after disk update", error);
    }
    renderTabs();
    refreshImagePreviews();
  });

  await onNativeInsertPrepare((id) => {
    // Hold the autosave cycle while Rust appends to disk: cancel any pending
    // debounce and suppress new ones until the handshake resolves (BUG-1).
    nativeInsertHandshake = true;
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    void flushSave()
      .then(
        () => api.nativeInsertReady(id, null),
        (error) => api.nativeInsertReady(id, String(error)),
      )
      .catch((error) => {
        console.error("[nori] native insert handshake failed", error);
      })
      .finally(() => {
        nativeInsertHandshake = false;
      });
  });

  await onQuitRequested(() => {
    void (async () => {
      try {
        await flushSave();
      } catch (error) {
        showToast(String(error), "danger", 4200);
        return;
      }
      try {
        await api.quit();
      } catch (error) {
        showToast(String(error), "danger", 4200);
      }
    })();
  });

  await onTrayNewNote(() => {
    void window.__nori.createNote();
  });

  await onOpenSettings(() => {
    openSettings();
  });

  // Native drag & drop from Finder and image paste from NSPasteboard.
  await getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type === "drop") {
      if (activeBoard) void board.importDroppedFiles(event.payload.paths);
      else void importDroppedImages(event.payload.paths);
    }
  });

  editor.textarea.addEventListener("paste", (event) => {
    const data = event.clipboardData;
    if (!data) return;
    const hasImage =
      Array.from(data.items).some(
        (item) => item.kind === "file" && item.type.startsWith("image/"),
      ) || Array.from(data.types).includes("Files");
    if (!hasImage) return;
    event.preventDefault();
    void (async () => {
      try {
        const relative = await api.saveClipboardImage();
        if (relative) insertImage(relative);
        else showToast(t("imageUnsupported"), "danger");
      } catch (error) {
        showToast(String(error), "danger", 3200);
      }
    })();
  });

  for (const type of ["dragover", "drop"] as const) {
    window.addEventListener(type, (event) => event.preventDefault());
  }

  if (boot && !boot.config.onboarding_completed) {
    openOnboarding();
  }

  window.setInterval(() => {
    if (tempRemaining !== null && tempRemaining > 0) {
      tempRemaining = Math.max(0, tempRemaining - 30);
      renderTemp();
    }
  }, 30_000);

  window.addEventListener("focus", () => {
    if (activeBoard) return;
    const tag = document.activeElement?.tagName;
    if (!tag || tag === "BODY" || tag === "TEXTAREA") {
      editor.focus();
    }
  });

  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", () => {
      if (boot) applyAppearance(boot.config);
    });

  document.addEventListener("keydown", (event) => {
    const meta = event.metaKey || event.ctrlKey;
    if (activeBoard) {
      // Editor shortcuts target the hidden textarea; block them while the
      // infinite board owns the editor area.
      const editorShortcut =
        (meta && event.code === "KeyF" && !event.shiftKey && !event.altKey) ||
        (meta && event.shiftKey && event.code === "KeyS") ||
        (meta && event.altKey && event.code === "KeyD") ||
        (meta && event.code === "KeyS" && !event.shiftKey);
      if (editorShortcut) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (event.code === "Escape") {
      if (chrome?.isSearchOpen()) {
        chrome.closeSearch();
        event.preventDefault();
        return;
      }
      if (!allNotes.classList.contains("hidden")) {
        hideAllNotes();
        event.preventDefault();
        return;
      }
      const overlay = overlayRoot.querySelector(".overlay:not(.hidden)");
      if (overlay) {
        overlay.dispatchEvent(new CustomEvent("nori:close"));
      } else {
        void flushSave().finally(() => api.hide());
      }
      event.preventDefault();
      return;
    }
    if (meta && event.code === "KeyF" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      chrome?.openSearch();
      return;
    }
    if (meta && event.code === "KeyO" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      void openExternalFile();
      return;
    }
    if (meta && event.shiftKey && event.code === "KeyS") {
      event.preventDefault();
      void saveNoteAs();
      return;
    }
    if (meta && event.altKey && event.code === "KeyD") {
      event.preventDefault();
      chrome?.closeSearch();
      editor.focus();
      editor.insertSketch();
      return;
    }
    if (meta && event.code === "KeyK") {
      event.preventDefault();
      openPalette();
      return;
    }
    if (meta && event.code === "Comma") {
      event.preventDefault();
      openSettings();
      return;
    }
    if (meta && event.code === "KeyS" && !event.shiftKey) {
      event.preventDefault();
      void flushSave();
      return;
    }
    if (meta && event.shiftKey && event.code === "KeyB") {
      event.preventDefault();
      void createBoardFromUi();
      return;
    }
    if (meta && event.code === "KeyN" && !event.shiftKey) {
      event.preventDefault();
      void createNoteFromUi();
      return;
    }
    if (meta && event.code === "KeyW" && !event.shiftKey) {
      event.preventDefault();
      if (activeName) void closeTab(activeName);
    }
  });
}

// Expose a tiny internal surface for stage 2 overlays without a framework.
declare global {
  interface Window {
    __nori: {
      getBoot: () => Bootstrap;
      getNotes: () => NoteMeta[];
      getActive: () => string;
      loadNote: (name: string) => Promise<void>;
      createNote: (title?: string) => Promise<void>;
      createBoard: () => Promise<void>;
      flushSave: () => Promise<void>;
      refreshNotes: () => Promise<NoteMeta[]>;
      reloadActive: () => Promise<void>;
      setTempState: (secs: number | null) => void;
      setGhostBadge: (active: boolean) => void;
      setRecBadge: (seconds: number | null, level?: number) => void;
      setConfig: (config: Bootstrap["config"]) => void;
      applyLanguage: (language: Lang) => void;
      editor: Editor;
      overlayRoot: HTMLElement;
    };
  }
}

window.__nori = {
  getBoot: () => boot as Bootstrap,
  getNotes: () => notes,
  getActive: () => activeName,
  loadNote,
  createNote: async (title = "Untitled") => {
    await flushSave();
    const meta = await api.createNote(title);
    forgetAlias(meta.name);
    const result = await api.switchNote(meta.name);
    notes = result.notes;
    applyNote(result.note, result.content, result.temp_remaining_secs);
    renderNotesCount();
    if (activeBoard) board.focus();
    else editor.focus();
  },
  createBoard: createBoardFromUi,
  flushSave,
  refreshNotes: async () => {
    notes = await api.listNotes();
    renderNotesCount();
    reconcileTabs();
    return notes;
  },
  reloadActive: async () => {
    await refreshActiveIfClean(activeName);
  },
  setTempState: (secs) => {
    tempRemaining = secs;
    renderTemp();
  },
  setGhostBadge: (active) => {
    setGhostBadge(active);
  },
  setRecBadge: (seconds, level = 0) => {
    recBadge.classList.toggle("hidden", seconds === null);
    if (seconds !== null) {
      const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
      const ss = String(seconds % 60).padStart(2, "0");
      const time = recBadge.querySelector<HTMLElement>("#rec-time");
      if (time) time.textContent = `REC ${mm}:${ss}`;
      recBadge.style.setProperty("--level", String(Math.min(1, Math.max(0.15, level))));
    }
  },
  setConfig: (config) => {
    if (boot) boot.config = config;
    applyAppearance(config);
    updateFooter();
    updateFooterCounts();
  },
  applyLanguage: (language) => {
    if (boot) boot.config.language = language;
    applyLanguage(language);
  },
  editor,
  overlayRoot,
};

noteCount.addEventListener("click", (event) => {
  event.stopPropagation();
  toggleAllNotes();
});

allNotesNew.addEventListener("click", () => {
  hideAllNotes();
  void createNoteFromUi();
});

document.addEventListener("click", (event) => {
  const target = event.target as Node | null;
  if (allNotes.classList.contains("hidden") || !target) return;
  if (allNotes.contains(target) || noteCount.contains(target)) return;
  hideAllNotes();
});

void initialize();
