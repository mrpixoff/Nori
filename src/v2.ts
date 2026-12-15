import type { Editor } from "./editor";
import { t } from "./i18n";
import { showToast } from "./overlay";

export interface V2Options {
  editor: Editor;
  createNote: () => void;
  openNote: () => void | Promise<void>;
  saveAs: () => void | Promise<void>;
  getSaveLabel: () => string;
}

function svg(paths: string): string {
  return `<svg viewBox="0 0 16 16" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const ICONS = {
  newNote: svg(
    '<path d="M3.5 2.2h6l3 3v8.6h-9z"/><path d="M9.5 2.2v3h3"/><path d="M8 7.6v4M6 9.6h4"/>',
  ),
  open: svg(
    '<path d="M2 4.2A1.2 1.2 0 0 1 3.2 3h2.9l1.4 1.6h5.3A1.2 1.2 0 0 1 14 5.8v5.4a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.2z"/><path d="M2.4 7h11.2"/>',
  ),
  saveAs: svg(
    '<path d="M8 2.4v7.4M5.2 7.2 8 10l2.8-2.8"/><path d="M2.8 11.2v1.4a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-1.4"/>',
  ),
  search: svg('<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3 3"/>'),
  focus: svg(
    '<path d="M2.5 6V3.8a1.3 1.3 0 0 1 1.3-1.3H6M10 2.5h2.2a1.3 1.3 0 0 1 1.3 1.3V6M13.5 10v2.2a1.3 1.3 0 0 1-1.3 1.3H10M6 13.5H3.8a1.3 1.3 0 0 1-1.3-1.3V10"/><circle cx="8" cy="8" r="1.5"/>',
  ),
  image: svg(
    '<rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.6"/><circle cx="6" cy="6.4" r="1.1"/><path d="m2.8 11.2 3-2.8 2.4 2.1 2-1.8 3 2.7"/>',
  ),
  pin: svg(
    '<path d="M9.7 2.2 13.8 6.3l-1.3 1.3-1-.2-2.1 2.1.3 2-1.2 1.2-2.4-2.4-3.2 3.2"/><path d="M5.4 5.4 4 4.1l1.2-1.2 2 .3 2.1-2.1"/>',
  ),
  prev: svg('<path d="m9.8 4.2-3.6 3.8 3.6 3.8"/>'),
  next: svg('<path d="m6.2 4.2 3.6 3.8-3.6 3.8"/>'),
  close: svg('<path d="m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6"/>'),
};

const TOOLBAR_ACTIONS = [
  { action: "new", label: "toolbarNewNote", key: "newNote", shortcut: "⌘N", icon: "newNote" },
  { action: "open", label: "toolbarOpen", key: "open", shortcut: "⌘O", icon: "open" },
  { action: "save-as", label: "toolbarSaveAs", key: "saveAs", shortcut: "⇧⌘S", icon: "saveAs" },
  { action: "search", label: "toolbarSearch", key: "search", shortcut: "⌘F", icon: "search" },
  { action: "focus", label: "toolbarFocusMode", key: "focus", shortcut: "⌥⌘F", icon: "focus" },
  { action: "image", label: "toolbarInsertImage", key: "image", shortcut: "", icon: "image" },
] as const;

const PIN_KEY = "nori.toolbar.pinned";
const FOCUS_KEY = "nori.focusMode";

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Storage may be unavailable in private webviews; state still works live.
  }
}

export class V2Chrome {
  readonly toolbar: HTMLElement;
  readonly search: HTMLElement;
  readonly status: HTMLElement;

  private readonly options: V2Options;
  private readonly appCard: HTMLElement;
  private readonly searchInput: HTMLInputElement;
  private readonly searchCount: HTMLElement;
  private readonly statusWords: HTMLElement;
  private readonly statusChars: HTMLElement;
  private readonly statusSave: HTMLElement;
  private readonly pinButton: HTMLButtonElement;
  private readonly focusButton: HTMLButtonElement;

  private pinned = readFlag(PIN_KEY);
  private focusMode = readFlag(FOCUS_KEY);
  private searchOpen = false;
  private toolbarHideTimer: number | undefined;
  private toolbarTempTimer: number | undefined;
  private leaveTimer: number | undefined;

  constructor(options: V2Options) {
    this.options = options;
    this.appCard = document.querySelector<HTMLElement>("#app-card")!;

    this.toolbar = document.createElement("div");
    this.toolbar.className = "v2-toolbar";
    this.toolbar.setAttribute("role", "toolbar");
    this.toolbar.innerHTML = `
      <div class="v2-toolbar-actions">
        ${TOOLBAR_ACTIONS.map(
          (item) => `
            <button type="button" class="v2-tool-button" data-action="${item.action}" aria-label="${t(item.label)}" title="${t(item.label)} (${item.shortcut})">
              ${ICONS[item.icon]}
            </button>`,
        ).join("")}
        <span class="v2-toolbar-sep" aria-hidden="true"></span>
        <button type="button" class="v2-tool-button v2-pin" data-action="pin" aria-pressed="false" aria-label="${t("toolbarPin")}" title="${t("toolbarPin")}">
          ${ICONS.pin}
        </button>
      </div>
    `;
    this.appCard.append(this.toolbar);
    this.pinButton = this.toolbar.querySelector<HTMLButtonElement>(".v2-pin")!;
    this.focusButton = this.toolbar.querySelector<HTMLButtonElement>(
      '[data-action="focus"]',
    )!;

    this.search = document.createElement("div");
    this.search.className = "v2-search";
    this.search.setAttribute("role", "search");
    this.search.innerHTML = `
      <span class="v2-search-glyph" aria-hidden="true">${ICONS.search}</span>
      <input class="v2-search-input" type="text" autocomplete="off" spellcheck="false"
        aria-label="${t("toolbarSearch")}" placeholder="${t("searchPlaceholder")}" />
      <span class="v2-search-count" aria-live="polite"></span>
      <button type="button" class="v2-search-nav" data-search="prev" aria-label="Previous match">${ICONS.prev}</button>
      <button type="button" class="v2-search-nav" data-search="next" aria-label="Next match">${ICONS.next}</button>
      <button type="button" class="v2-search-nav v2-search-close" data-search="close" aria-label="${t("searchClose")}">${ICONS.close}</button>
    `;
    this.appCard.append(this.search);
    this.searchInput = this.search.querySelector<HTMLInputElement>(".v2-search-input")!;
    this.searchCount = this.search.querySelector<HTMLElement>(".v2-search-count")!;

    this.status = document.createElement("div");
    this.status.className = "v2-status";
    this.status.innerHTML = `
      <span class="v2-status-words"></span>
      <span class="v2-status-sep">·</span>
      <span class="v2-status-chars"></span>
      <span class="v2-status-sep">·</span>
      <span class="v2-status-save"></span>
    `;
    this.appCard.append(this.status);
    this.statusWords = this.status.querySelector<HTMLElement>(".v2-status-words")!;
    this.statusChars = this.status.querySelector<HTMLElement>(".v2-status-chars")!;
    this.statusSave = this.status.querySelector<HTMLElement>(".v2-status-save")!;

    this.bindToolbar();
    this.bindSearch();

    this.focusMode = readFlag(FOCUS_KEY);
    options.editor.setFocusMode(this.focusMode);
    this.syncPin();
    this.refreshLabels();
    this.refreshStatus();
  }

  refreshLabels(): void {
    for (const button of Array.from(
      this.toolbar.querySelectorAll<HTMLButtonElement>(".v2-tool-button"),
    )) {
      const action = button.dataset.action;
      if (action === "pin") {
        const label = this.pinned ? t("toolbarUnpin") : t("toolbarPin");
        button.setAttribute("aria-label", label);
        button.title = `${label} · ${t("toolbarHint")}`;
        continue;
      }
      const item = TOOLBAR_ACTIONS.find((entry) => entry.action === action);
      if (!item) continue;
      const label = t(item.label);
      button.setAttribute("aria-label", label);
      button.title = item.shortcut ? `${label} (${item.shortcut})` : label;
    }
    this.focusButton.setAttribute("aria-pressed", String(this.focusMode));
    this.focusButton.classList.toggle("active", this.focusMode);
    this.searchInput.placeholder = t("searchPlaceholder");
    this.searchInput.setAttribute("aria-label", t("toolbarSearch"));
    this.search
      .querySelector('[data-search="close"]')
      ?.setAttribute("aria-label", t("searchClose"));
    this.syncCount();
    this.refreshStatus();
  }

  refreshStatus(): void {
    const text = this.options.editor.value;
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    this.statusWords.textContent = t("statusWords", { n: words });
    this.statusChars.textContent = t("statusChars", { n: text.length });
    this.statusSave.textContent = this.options.getSaveLabel();
  }

  showToolbar(): void {
    if (this.searchOpen) return;
    if (!this.pinned) {
      this.toolbar.classList.add("visible");
      if (this.toolbarTempTimer) window.clearTimeout(this.toolbarTempTimer);
      this.toolbarTempTimer = window.setTimeout(() => {
        this.toolbarTempTimer = undefined;
        this.scheduleHide(120);
      }, 3200);
    }
  }

  toggleFocusMode(force?: boolean): void {
    this.focusMode = force ?? !this.focusMode;
    writeFlag(FOCUS_KEY, this.focusMode);
    this.options.editor.setFocusMode(this.focusMode);
    this.focusButton.classList.toggle("active", this.focusMode);
    this.focusButton.setAttribute("aria-pressed", String(this.focusMode));
  }

  openSearch(): void {
    if (this.searchOpen) {
      this.searchInput.focus();
      this.searchInput.select();
      return;
    }
    this.searchOpen = true;
    if (this.toolbarTempTimer) window.clearTimeout(this.toolbarTempTimer);
    this.toolbar.classList.remove("visible");
    const selected = this.options.editor.selectedText().trim();
    this.searchInput.value = selected && !selected.includes("\n") ? selected : "";
    this.search.classList.add("visible");
    this.runSearch();
    this.searchInput.focus();
    this.searchInput.select();
  }

  closeSearch(): void {
    if (!this.searchOpen) return;
    this.searchOpen = false;
    this.search.classList.remove("visible");
    this.options.editor.searchClear();
    if (this.pinned) this.toolbar.classList.add("visible");
    this.options.editor.focus();
  }

  isSearchOpen(): boolean {
    return this.searchOpen;
  }

  private bindToolbar(): void {
    this.toolbar.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
        ".v2-tool-button",
      );
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      switch (button.dataset.action) {
        case "new":
          this.options.createNote();
          break;
        case "open":
          void this.options.openNote();
          break;
        case "save-as":
          void this.options.saveAs();
          break;
        case "search":
          this.openSearch();
          break;
        case "focus":
          this.toggleFocusMode();
          break;
        case "image":
          showToast(t("insertImageStub"), "info", 2200);
          break;
        case "pin":
          this.togglePin();
          break;
      }
    });

    this.appCard.addEventListener("mousemove", (event) => {
      if (this.searchOpen) return;
      const rect = this.appCard.getBoundingClientRect();
      const nearTop = event.clientY - rect.top <= 90;
      if (nearTop) {
        if (this.toolbarHideTimer) {
          window.clearTimeout(this.toolbarHideTimer);
          this.toolbarHideTimer = undefined;
        }
        this.toolbar.classList.add("visible");
      } else if (
        !this.pinned &&
        !this.toolbar.contains(event.target as Node) &&
        !this.toolbarTempTimer
      ) {
        this.scheduleHide(700);
      }
    });

    this.toolbar.addEventListener("mouseenter", () => {
      if (this.toolbarHideTimer) {
        window.clearTimeout(this.toolbarHideTimer);
        this.toolbarHideTimer = undefined;
      }
      if (this.toolbarTempTimer) {
        window.clearTimeout(this.toolbarTempTimer);
        this.toolbarTempTimer = undefined;
      }
      if (this.leaveTimer) {
        window.clearTimeout(this.leaveTimer);
        this.leaveTimer = undefined;
      }
    });
    this.toolbar.addEventListener("mouseleave", () => {
      if (this.pinned) return;
      this.scheduleHide(650);
    });
  }

  private scheduleHide(delay: number): void {
    if (this.searchOpen) return;
    if (this.toolbarHideTimer) window.clearTimeout(this.toolbarHideTimer);
    this.toolbarHideTimer = window.setTimeout(() => {
      this.toolbarHideTimer = undefined;
      if (!this.pinned && !this.searchOpen) {
        this.toolbar.classList.remove("visible");
      }
    }, delay);
  }

  private togglePin(): void {
    this.pinned = !this.pinned;
    writeFlag(PIN_KEY, this.pinned);
    this.syncPin();
    if (this.pinned) {
      if (!this.searchOpen) this.toolbar.classList.add("visible");
    } else if (!this.searchOpen) {
      this.scheduleHide(900);
    }
  }

  private syncPin(): void {
    this.pinButton.setAttribute("aria-pressed", String(this.pinned));
    this.pinButton.classList.toggle("active", this.pinned);
    const label = this.pinned ? t("toolbarUnpin") : t("toolbarPin");
    this.pinButton.setAttribute("aria-label", label);
    this.pinButton.title = `${label} · ${t("toolbarHint")}`;
  }

  private bindSearch(): void {
    this.searchInput.addEventListener("input", () => this.runSearch());
    this.searchInput.addEventListener("keydown", (event) => {
      if (event.code === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        this.moveSearch(event.shiftKey ? -1 : 1);
      } else if (event.code === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.closeSearch();
      }
    });
    this.search.addEventListener("mousedown", (event) => {
      if (event.target === this.search) event.preventDefault();
    });
    this.search.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
        "[data-search]",
      );
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const mode = button.dataset.search;
      if (mode === "prev") this.moveSearch(-1);
      else if (mode === "next") this.moveSearch(1);
      else if (mode === "close") this.closeSearch();
    });
  }

  private runSearch(): void {
    const result = this.options.editor.search(this.searchInput.value);
    this.updateCount(result);
  }

  private moveSearch(delta: number): void {
    const result = this.options.editor.searchMove(delta);
    this.updateCount(result);
  }

  private updateCount(result: { count: number; active: number }): void {
    if (!this.searchInput.value) {
      this.searchCount.textContent = "";
      return;
    }
    if (result.count === 0) {
      this.searchCount.textContent = t("searchNoMatches");
      return;
    }
    this.searchCount.textContent = `${result.active + 1} / ${result.count}`;
  }

  private syncCount(): void {
    if (!this.searchOpen) return;
    const query = this.searchInput.value;
    if (!query) {
      this.searchCount.textContent = "";
      return;
    }
    const result = this.options.editor.search(query);
    this.updateCount(result);
  }
}
