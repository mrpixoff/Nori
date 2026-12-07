import { api } from "./api";
import { t } from "./i18n";
import { createOverlay, showQr, showToast } from "./overlay";
import { openSettings } from "./settings";
import type { NoteMeta } from "./types";

type ItemKind = "action" | "note";

interface PaletteItem {
  id: string;
  kind: ItemKind;
  icon: string;
  title: string;
  subtitle: string;
  description?: string;
  badge?: string;
  active?: boolean;
  keywords?: string[];
  run: () => void | Promise<void>;
}

let currentOverlay: HTMLElement | null = null;

function icon(paths: string): string {
  return `<svg viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const ICONS = {
  search: icon('<circle cx="6" cy="6" r="4.2"/><path d="M9.2 9.2 12.5 12.5"/>'),
  newNote: icon(
    '<path d="M3 1.5h5l3 3v8H3z"/><path d="M8 1.5V5h3"/><path d="M6 7.5v3.5M4.25 9.25h3.5"/>',
  ),
  clock: icon('<circle cx="7" cy="7" r="5.2"/><path d="M7 4v3.4l2.2 1.3"/>'),
  qr: icon(
    '<rect x="1.8" y="1.8" width="4" height="4" rx="0.6"/><rect x="8.2" y="1.8" width="4" height="4" rx="0.6"/><rect x="1.8" y="8.2" width="4" height="4" rx="0.6"/><path d="M8.5 8.5h1.6v1.6H8.5zM11.2 8.5h1M11.2 11.2h1M8.5 11.2h1"/>',
  ),
  record: icon(
    '<circle cx="7" cy="7" r="5.2"/><circle cx="7" cy="7" r="2.1" fill="currentColor" stroke="none"/>',
  ),
  ghost: icon(
    '<path d="M2.4 12V6.2a4.6 4.6 0 0 1 9.2 0V12l-1.8-1.3L8 12l-1.6-1.3L4.6 12z"/><path d="M5.4 6.2h.01M8.6 6.2h.01"/>',
  ),
  quote: icon(
    '<path d="M2.2 3.6h3.2v3.2H3.6c0 1.4.6 2.3 1.8 2.8M8.6 3.6h3.2v3.2H10c0 1.4.6 2.3 1.8 2.8"/>',
  ),
  scan: icon(
    '<path d="M1.8 4.5V2.4a.6.6 0 0 1 .6-.6h2.1M9.5 1.8h2.1a.6.6 0 0 1 .6.6v2.1M12.2 9.5v2.1a.6.6 0 0 1-.6.6H9.5M4.5 12.2H2.4a.6.6 0 0 1-.6-.6V9.5"/><path d="M7 4.4v5.2M4.4 7h5.2"/>',
  ),
  settings: icon(
    '<path d="M2.2 4h9.6M2.2 10h9.6"/><circle cx="5" cy="4" r="1.4"/><circle cx="9" cy="10" r="1.4"/>',
  ),
  folder: icon(
    '<path d="M1.8 3.2h3.4l1.2 1.3h5.8v6.6a.7.7 0 0 1-.7.7H2.5a.7.7 0 0 1-.7-.7z"/>',
  ),
  file: icon(
    '<path d="M3 1.5h5l3 3v8H3z"/><path d="M8 1.5V5h3"/><path d="M4.8 7.4h4.4M4.8 9.4h4.4"/>',
  ),
};

function relativeTime(ms: number): string {
  if (!ms) return "";
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return "now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

function selectedPayload(): string {
  const selected = window.__nori.editor.selectedText();
  return selected || window.__nori.editor.value;
}

async function refreshEditorIfClean(): Promise<void> {
  await window.__nori.reloadActive();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
}

function close(): void {
  if (currentOverlay) {
    currentOverlay.dispatchEvent(new CustomEvent("nori:close"));
    currentOverlay = null;
  }
}

export function openPalette(): void {
  if (currentOverlay) {
    close();
    return;
  }
  const overlay = createOverlay("palette-overlay", () => {
    currentOverlay = null;
    editorEl?.focus();
  });
  currentOverlay = overlay;

  const panel = document.createElement("div");
  panel.className = "palette";
  panel.innerHTML = `
    <div class="palette-search">
      <span class="search-glyph" aria-hidden="true">${ICONS.search}</span>
      <input id="palette-input" type="text" placeholder="${t("paletteSearch")}"
        autocomplete="off" spellcheck="false" aria-label="${t("paletteSearch")}" />
      <span class="esc-key">esc</span>
    </div>
    <div class="palette-list" id="palette-list" role="listbox"></div>
    <div class="palette-foot">
      <span><kbd>↑</kbd><kbd>↓</kbd> ${t("paletteNavigate")}</span>
      <span><kbd>↵</kbd> ${t("paletteOpen")}</span>
      <span><kbd>⌘K</kbd> ${t("paletteClose")}</span>
    </div>
  `;
  overlay.append(panel);

  const input = panel.querySelector<HTMLInputElement>("#palette-input")!;
  const list = panel.querySelector<HTMLElement>("#palette-list")!;
  const editorEl = window.__nori.editor.textarea;

  let selected = 0;
  let items: PaletteItem[] = [];
  let noteResults: NoteMeta[] = window.__nori.getNotes();
  let queryToken = 0;
  let searchTimer: number | undefined;

  const actions = (): PaletteItem[] => {
    const active = window.__nori.getActive();
    const activeNote = window.__nori.getNotes().find((note) => note.name === active);
    const isTemp = Boolean(activeNote?.temp);
    const all: PaletteItem[] = [
      {
        id: "new-note",
        kind: "action",
        icon: ICONS.newNote,
        title: t("newNoteTitle"),
        subtitle: t("newNoteSubtitle"),
        keywords: ["new", "create", "note", "markdown", "новая", "заметка"],
        run: () => window.__nori.createNote("Untitled"),
      },
      {
        id: "toggle-temp",
        kind: "action",
        icon: ICONS.clock,
        title: isTemp ? t("keepTempTitle") : t("makeTempTitle"),
        subtitle: t("tempSubtitle"),
        keywords: ["temp", "ephemeral", "24", "delete", "expire", "временная"],
        run: async () => {
          const result = await api.setTemp(active, !isTemp);
          await window.__nori.refreshNotes();
          window.__nori.setTempState(
            result.expires_ms
              ? Math.max(0, Math.floor((result.expires_ms - Date.now()) / 1000))
              : null,
          );
          showToast(
            result.temp ? t("tempCreated") : t("tempKept"),
            "success",
          );
        },
      },
      {
        id: "qr",
        kind: "action",
        icon: ICONS.qr,
        title: t("qrTitle"),
        subtitle: t("qrSubtitle"),
        keywords: ["qr", "phone", "share", "scan", "code", "код"],
        run: () => showQr(selectedPayload()),
      },
      {
        id: "record",
        kind: "action",
        icon: ICONS.record,
        title: t("recordTitle"),
        subtitle: t("recordSubtitle"),
        keywords: ["record", "call", "meeting", "audio", "transcribe", "whisper", "запись"],
        run: async () => {
          try {
            const state = await api.toggleRecording();
            showToast(
              state.recording ? t("recordingStarted") : t("recordingStopped"),
              state.recording ? "success" : "info",
            );
          } catch (error) {
            showToast(String(error), "danger", 3600);
          }
        },
      },
      {
        id: "ghost",
        kind: "action",
        icon: ICONS.ghost,
        title: t("ghostTitle"),
        subtitle: t("ghostSubtitle"),
        keywords: ["ghost", "teleprompter", "overlay", "transparent", "click", "призрак"],
        run: async () => {
          try {
            // The backend emits `nori://ghost-changed`; main.ts owns the badge
            // state, so palette and hotkey toggles can never drift apart.
            const state = await api.toggleGhost();
            showToast(state.active ? t("ghostOn") : t("ghostOff"), "success");
          } catch (error) {
            showToast(String(error), "danger");
          }
        },
      },
      {
        id: "smart-clip",
        kind: "action",
        icon: ICONS.quote,
        title: t("clipTitle"),
        subtitle: t("clipSubtitle"),
        keywords: ["clip", "quote", "capture", "context", "browser", "цитата"],
        run: async () => {
          try {
            await window.__nori.flushSave();
            // Hide Nori and let macOS return focus to the previous app before
            // the backend sends Cmd+C, otherwise the copy lands in Nori.
            await api.hide();
            await delay(150);
            try {
              await api.smartClip();
            } finally {
              await api.show();
            }
            await refreshEditorIfClean();
          } catch (error) {
            showToast(String(error), "danger", 3600);
          }
        },
      },
      {
        id: "ocr",
        kind: "action",
        icon: ICONS.scan,
        title: t("ocrTitle"),
        subtitle: t("ocrSubtitle"),
        keywords: ["ocr", "screen", "vision", "text", "capture", "экран", "текст"],
        run: async () => {
          try {
            await window.__nori.flushSave();
            // Paint the closed palette before screencapture starts its picker.
            await nextFrame();
            await api.ocr();
            await refreshEditorIfClean();
          } catch (error) {
            showToast(String(error), "danger", 3600);
          }
        },
      },
      {
        id: "settings",
        kind: "action",
        icon: ICONS.settings,
        title: t("settingsTitle"),
        subtitle: t("settingsSubtitle"),
        keywords: ["settings", "hotkeys", "shortcuts", "keys", "opacity", "настройки"],
        run: () => openSettings(),
      },
      {
        id: "folder",
        kind: "action",
        icon: ICONS.folder,
        title: t("folderTitle"),
        subtitle: t("folderSubtitle"),
        keywords: ["folder", "finder", "reveal", "files", "папка"],
        run: async () => {
          await api.openNotesFolder();
        },
      },
    ];
    return all;
  };

  const build = (): PaletteItem[] => {
    const q = input.value.trim().toLowerCase();
    const actionItems = actions().filter((item) => {
      if (!q) return true;
      const haystack = `${item.title} ${item.subtitle} ${(item.keywords ?? []).join(" ")}`.toLowerCase();
      return haystack.includes(q);
    });
    const noteItems: PaletteItem[] = noteResults.slice(0, 40).map((note) => ({
      id: `note:${note.name}`,
      kind: "note",
      icon: note.temp ? ICONS.clock : ICONS.file,
      title: note.title || note.name,
      description: note.description || undefined,
      subtitle: `${note.name} · ${relativeTime(note.modified_ms)}${note.preview ? ` · ${note.preview}` : ""}`,
      badge: note.temp ? "TEMP" : undefined,
      active: note.name === window.__nori.getActive(),
      run: () => window.__nori.loadNote(note.name),
    }));
    return [...actionItems, ...noteItems];
  };

  const clampSelection = (): void => {
    if (items.length === 0) {
      selected = 0;
    } else if (selected >= items.length) {
      selected = items.length - 1;
    } else if (selected < 0) {
      selected = 0;
    }
  };

  const render = (): void => {
    clampSelection();
    list.replaceChildren();
    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "palette-empty";
      empty.textContent = t("paletteEmpty");
      list.append(empty);
      return;
    }
    let lastKind: ItemKind | null = null;
    items.forEach((item, index) => {
      if (item.kind !== lastKind) {
        const group = document.createElement("div");
        group.className = "palette-group";
        group.textContent =
          item.kind === "action" ? t("paletteCommands") : t("paletteNotes");
        list.append(group);
        lastKind = item.kind;
      }
      const row = document.createElement("button");
      row.type = "button";
      row.className = `palette-item${index === selected ? " selected" : ""}`;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(index === selected));
      row.dataset.index = String(index);
      row.innerHTML = `
        <span class="palette-icon" aria-hidden="true">${item.icon}</span>
        <span class="palette-text">
          <span class="palette-title"></span>
          <span class="palette-desc"></span>
          <span class="palette-subtitle"></span>
        </span>
        ${item.active ? `<span class="palette-current">${t("paletteCurrent")}</span>` : ""}
        ${item.badge ? `<span class="palette-badge">${item.badge}</span>` : ""}
        <span class="palette-enter">↵</span>
      `;
      row.querySelector<HTMLElement>(".palette-title")!.textContent = item.title;
      const descEl = row.querySelector<HTMLElement>(".palette-desc")!;
      descEl.textContent = item.description ?? "";
      descEl.classList.toggle("hidden", !item.description);
      row.querySelector<HTMLElement>(".palette-subtitle")!.textContent = item.subtitle;
      row.addEventListener("mouseenter", () => {
        selected = index;
        updateSelection();
      });
      row.addEventListener("mousedown", (event) => {
        event.preventDefault();
        selected = index;
        void runItem();
      });
      list.append(row);
    });
    updateSelection(false);
  };

  const updateSelection = (scroll = true): void => {
    for (const row of Array.from(list.querySelectorAll<HTMLElement>(".palette-item"))) {
      const index = Number(row.dataset.index);
      const isSelected = index === selected;
      row.classList.toggle("selected", isSelected);
      row.setAttribute("aria-selected", String(isSelected));
      if (isSelected && scroll) row.scrollIntoView({ block: "nearest" });
    }
  };

  const refresh = (): void => {
    items = build();
    render();
  };

  const runItem = async (): Promise<void> => {
    const item = items[selected];
    if (!item) return;
    // Close synchronously before any command starts; mousedown and Enter both
    // go through this single path.
    close();
    try {
      await item.run();
    } catch (error) {
      showToast(String(error), "danger");
    }
  };

  const searchNotes = (query: string): void => {
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(async () => {
      const token = ++queryToken;
      try {
        const notes = await api.listNotes(query);
        if (token !== queryToken) return;
        noteResults = notes;
        refresh();
      } catch (error) {
        showToast(String(error), "danger");
      }
    }, 100);
  };

  input.addEventListener("input", () => {
    selected = 0;
    refresh();
    if (input.value.trim()) searchNotes(input.value);
    else {
      queryToken += 1;
      noteResults = window.__nori.getNotes();
      refresh();
    }
  });

  input.addEventListener("keydown", (event) => {
    if (event.code === "ArrowDown") {
      event.preventDefault();
      selected += 1;
      clampSelection();
      updateSelection();
    } else if (event.code === "ArrowUp") {
      event.preventDefault();
      selected -= 1;
      clampSelection();
      updateSelection();
    } else if (event.code === "Enter") {
      event.preventDefault();
      void runItem();
    } else if (event.code === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.code === "Tab") {
      event.preventDefault();
      selected += event.shiftKey ? -1 : 1;
      clampSelection();
      updateSelection();
    }
  });

  refresh();
  input.focus();
}
