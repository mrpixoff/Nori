import type { Editor } from "./editor";
import { t } from "./i18n";
import type { MessageKey } from "./i18n";

export interface V2Options {
  editor: Editor;
  createNote: () => void;
  createBoard: () => void;
  openNote: () => void | Promise<void>;
  saveAs: () => void | Promise<void>;
  insertSketch: () => void;
  openSettings: () => void;
}

function icon(paths: string): string {
  return `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const ICONS = {
  newSheet: icon(
    '<path d="M3.4 1.9h5.8l3.4 3.4v8.2a.6.6 0 0 1-.6.6H3.4a.6.6 0 0 1-.6-.6V2.5a.6.6 0 0 1 .6-.6Z"/><path d="M9.2 1.9v3.4h3.4"/><path d="M8 7.6v4.2M5.9 9.7h4.2"/>',
  ),
  board: icon(
    '<rect x="1.8" y="2.2" width="12.4" height="11.6" rx="1.6"/><circle cx="5" cy="6" r=".9" fill="currentColor" stroke="none"/><circle cx="8" cy="6" r=".9" fill="currentColor" stroke="none"/><circle cx="11" cy="6" r=".9" fill="currentColor" stroke="none"/><circle cx="5" cy="9.4" r=".9" fill="currentColor" stroke="none"/><circle cx="8" cy="9.4" r=".9" fill="currentColor" stroke="none"/><circle cx="11" cy="9.4" r=".9" fill="currentColor" stroke="none"/>',
  ),
  open: icon(
    '<path d="M1.9 4.5c0-.7.5-1.2 1.2-1.2h2.7l1.4 1.6h5.9c.7 0 1.2.5 1.2 1.2v5.4c0 .7-.5 1.2-1.2 1.2H3.1c-.7 0-1.2-.5-1.2-1.2Z"/><path d="M2.2 7.2h11.8"/>',
  ),
  saveAs: icon(
    '<path d="M8 2.3v7.2"/><path d="m5 6.8 3 2.9 3-2.9"/><path d="M2.8 10.8v1.8c0 .6.5 1.1 1.1 1.1h8.2c.6 0 1.1-.5 1.1-1.1v-1.8"/>',
  ),
  pen: icon(
    '<path d="m10.6 2.3 3.1 3.1-8.1 8.1-3.7.7.7-3.7Z"/><path d="m9 4 3 3"/><path d="m4.4 12.8 2.8-2.8"/>',
  ),
  search: icon(
    '<circle cx="6.9" cy="6.9" r="4.3"/><path d="m10.1 10.1 3.2 3.2"/>',
  ),
  settings: icon(
    '<circle cx="8" cy="8" r="2.3"/><path d="M8 1.7v1.8M8 12.5v1.8M1.7 8h1.8M12.5 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M12.5 3.5l-1.3 1.3M4.8 11.2l-1.3 1.3"/>',
  ),
  prev: icon('<path d="m9.9 3.9-4 4.1 4 4.1"/>'),
  next: icon('<path d="m6.1 3.9 4 4.1-4 4.1"/>'),
  close: icon('<path d="m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6"/>'),
};

interface MenuItem {
  action: string;
  labelKey: MessageKey;
  shortcut: string;
  icon: keyof typeof ICONS;
  separatorBefore?: boolean;
}

const MENU_ITEMS: MenuItem[] = [
  { action: "new", labelKey: "menuNew", shortcut: "⌘N", icon: "newSheet" },
  { action: "board", labelKey: "menuBoard", shortcut: "⇧⌘B", icon: "board" },
  { action: "open", labelKey: "menuOpen", shortcut: "⌘O", icon: "open" },
  { action: "save-as", labelKey: "menuSaveAs", shortcut: "⇧⌘S", icon: "saveAs" },
  {
    action: "sketch",
    labelKey: "menuSketch",
    shortcut: "⌥⌘D",
    icon: "pen",
    separatorBefore: true,
  },
  { action: "search", labelKey: "menuSearch", shortcut: "⌘F", icon: "search" },
  {
    action: "settings",
    labelKey: "menuSettings",
    shortcut: "⌘,",
    icon: "settings",
    separatorBefore: true,
  },
];

export class V2Chrome {
  readonly menu: HTMLElement;
  readonly search: HTMLElement;

  private readonly options: V2Options;
  private readonly appCard: HTMLElement;
  private readonly brandButton: HTMLButtonElement;
  private readonly searchInput: HTMLInputElement;
  private readonly searchCount: HTMLElement;
  private menuOpen = false;
  private searchOpen = false;

  constructor(options: V2Options) {
    this.options = options;
    this.appCard = document.querySelector<HTMLElement>("#app-card")!;
    this.brandButton = document.querySelector<HTMLButtonElement>("#brand-button")!;

    this.menu = document.createElement("div");
    this.menu.className = "nori-menu";
    this.menu.setAttribute("role", "menu");
    this.menu.setAttribute("aria-label", t("menuLabel"));
    this.menu.innerHTML = MENU_ITEMS.map(
      (item) => `
        ${item.separatorBefore ? '<div class="nori-menu-sep" role="separator"></div>' : ""}
        <button type="button" class="nori-menu-item" role="menuitem" data-action="${item.action}">
          <span class="nori-menu-icon">${ICONS[item.icon]}</span>
          <span class="nori-menu-label" data-label-key="${item.labelKey}">${t(item.labelKey)}</span>
          <kbd class="nori-menu-shortcut">${item.shortcut}</kbd>
        </button>`,
    ).join("");
    this.appCard.append(this.menu);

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

    this.bindMenu();
    this.bindSearch();
    this.refreshLabels();
  }

  refreshLabels(): void {
    this.menu.setAttribute("aria-label", t("menuLabel"));
    this.brandButton.setAttribute("aria-label", t("menuLabel"));
    this.brandButton.title = t("menuLabel");
    for (const label of Array.from(
      this.menu.querySelectorAll<HTMLElement>("[data-label-key]"),
    )) {
      const key = label.dataset.labelKey;
      if (key) label.textContent = t(key as MessageKey);
    }
    this.searchInput.placeholder = t("searchPlaceholder");
    this.searchInput.setAttribute("aria-label", t("toolbarSearch"));
    this.search
      .querySelector('[data-search="close"]')
      ?.setAttribute("aria-label", t("searchClose"));
    this.syncCount();
  }

  toggleMenu(force?: boolean): void {
    this.setMenuOpen(force ?? !this.menuOpen);
  }

  setBoardActive(active: boolean): void {
    for (const item of Array.from(
      this.menu.querySelectorAll<HTMLButtonElement>(".nori-menu-item"),
    )) {
      const action = item.dataset.action;
      if (action !== "sketch" && action !== "search") continue;
      item.disabled = active;
      item.classList.toggle("disabled", active);
      item.setAttribute("aria-disabled", String(active));
    }
  }

  closeMenu(): void {
    if (this.menuOpen) this.setMenuOpen(false);
  }

  openSearch(): void {
    this.closeMenu();
    if (this.searchOpen) {
      this.searchInput.focus();
      this.searchInput.select();
      return;
    }
    this.searchOpen = true;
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
    this.options.editor.focus();
  }

  isSearchOpen(): boolean {
    return this.searchOpen;
  }

  private setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    this.menu.classList.toggle("open", open);
    this.brandButton.setAttribute("aria-expanded", String(open));
    this.brandButton.classList.toggle("active", open);
  }

  private bindMenu(): void {
    this.brandButton.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    this.brandButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.toggleMenu();
    });

    this.menu.addEventListener("mousedown", (event) => {
      event.stopPropagation();
    });
    this.menu.addEventListener("click", (event) => {
      const item = (event.target as HTMLElement).closest<HTMLButtonElement>(
        ".nori-menu-item",
      );
      if (!item || item.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      const action = item.dataset.action;
      this.closeMenu();
      switch (action) {
        case "new":
          this.options.createNote();
          break;
        case "board":
          this.options.createBoard();
          break;
        case "open":
          void this.options.openNote();
          break;
        case "save-as":
          void this.options.saveAs();
          break;
        case "sketch":
          this.options.insertSketch();
          break;
        case "search":
          this.openSearch();
          break;
        case "settings":
          this.options.openSettings();
          break;
      }
    });

    document.addEventListener(
      "mousedown",
      (event) => {
        if (!this.menuOpen) return;
        const target = event.target as Node;
        if (this.menu.contains(target) || this.brandButton.contains(target)) return;
        this.closeMenu();
      },
      true,
    );

    document.addEventListener(
      "keydown",
      (event) => {
        if (!this.menuOpen) return;
        if (event.code === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          this.closeMenu();
          this.brandButton.focus();
        }
      },
      true,
    );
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
