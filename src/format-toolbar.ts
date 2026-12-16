import type { Editor } from "./editor";
import type { InlineFormatState } from "./inline-format";
import { t } from "./i18n";

interface ColorChoice {
  id: string;
  value: string;
  labelKey:
    | "formatColorAdaptive"
    | "formatColorBlue"
    | "formatColorEmerald"
    | "formatColorAmber"
    | "formatColorCoral"
    | "formatHighlightYellow"
    | "formatHighlightGreen"
    | "formatHighlightBlue"
    | "formatHighlightPink"
    | "formatHighlightOrange";
}

const TEXT_COLORS: ColorChoice[] = [
  { id: "adaptive", value: "var(--text)", labelKey: "formatColorAdaptive" },
  { id: "blue", value: "#3b82f6", labelKey: "formatColorBlue" },
  { id: "emerald", value: "#10b981", labelKey: "formatColorEmerald" },
  { id: "amber", value: "#f59e0b", labelKey: "formatColorAmber" },
  { id: "coral", value: "#f04438", labelKey: "formatColorCoral" },
];

const HIGHLIGHTS: ColorChoice[] = [
  { id: "yellow", value: "rgba(250, 204, 21, 0.5)", labelKey: "formatHighlightYellow" },
  { id: "green", value: "rgba(52, 211, 153, 0.45)", labelKey: "formatHighlightGreen" },
  { id: "blue", value: "rgba(96, 165, 250, 0.45)", labelKey: "formatHighlightBlue" },
  { id: "pink", value: "rgba(244, 114, 182, 0.45)", labelKey: "formatHighlightPink" },
  { id: "orange", value: "rgba(251, 146, 60, 0.48)", labelKey: "formatHighlightOrange" },
];

const MARKER_ICON = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.8 2.6 3.6 3.6-5.9 5.9H3.9v-3.6z"/><path d="M2.4 13.7h11.2"/></svg>`;
const CHEVRON_ICON = `<svg viewBox="0 0 10 10" width="8" height="8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2.2 3.7 2.8 2.8 2.8-2.8"/></svg>`;

export class FormatToolbar {
  private readonly editor: Editor;
  private readonly element: HTMLElement;
  private visible = false;
  private frame = 0;
  private openPalette: "text" | "highlight" | null = null;

  constructor(editor: Editor) {
    this.editor = editor;
    this.element = document.createElement("div");
    this.element.className = "format-toolbar";
    this.element.setAttribute("role", "toolbar");
    this.element.setAttribute("aria-label", t("formatBold"));

    const swatches = (choices: ColorChoice[], attr: string): string =>
      choices
        .map(
          (color) =>
            `<button type="button" class="format-swatch" ${attr}="${color.id}" style="--swatch:${color.value}" title="${t(color.labelKey)}" aria-label="${t(color.labelKey)}"><span></span></button>`,
        )
        .join("");

    this.element.innerHTML = `
      <div class="format-row">
        <button type="button" class="format-button" data-format="bold" title="${t("formatBold")} ⌘B" aria-label="${t("formatBold")}"><b>B</b></button>
        <button type="button" class="format-button italic" data-format="italic" title="${t("formatItalic")} ⌘I" aria-label="${t("formatItalic")}">I</button>
        <button type="button" class="format-button underline" data-format="underline" title="${t("formatUnderline")} ⌘U" aria-label="${t("formatUnderline")}">U</button>
        <button type="button" class="format-button strike" data-format="strike" title="${t("formatStrike")}" aria-label="${t("formatStrike")}">S</button>
        <button type="button" class="format-button code" data-format="code" title="${t("formatCode")}" aria-label="${t("formatCode")}">{ }</button>
        <span class="format-divider" aria-hidden="true"></span>
        <button type="button" class="format-button format-trigger" data-palette-toggle="text" title="${t("formatTextColor")}" aria-label="${t("formatTextColor")}" aria-expanded="false"><span class="format-trigger-letter">A</span>${CHEVRON_ICON}</button>
        <button type="button" class="format-button format-trigger" data-palette-toggle="highlight" title="${t("formatHighlight")}" aria-label="${t("formatHighlight")}" aria-expanded="false"><span class="format-trigger-marker">${MARKER_ICON}</span>${CHEVRON_ICON}</button>
      </div>
      <div class="format-palette" data-palette="text" role="group" aria-label="${t("formatTextColor")}">
        <span class="format-palette-title">${t("formatTextColor")}</span>
        <div class="format-swatches">${swatches(TEXT_COLORS, "data-text-color")}</div>
      </div>
      <div class="format-palette" data-palette="highlight" role="group" aria-label="${t("formatHighlight")}">
        <span class="format-palette-title">${t("formatHighlight")}</span>
        <div class="format-swatches">${swatches(HIGHLIGHTS, "data-highlight-color")}</div>
      </div>
    `;
    document.body.append(this.element);

    this.element.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    this.element.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
        "button",
      );
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();

      const toggle = button.dataset.paletteToggle;
      if (toggle === "text" || toggle === "highlight") {
        this.setPalette(this.openPalette === toggle ? null : toggle);
        return;
      }

      const format = button.dataset.format;
      if (
        format === "bold" ||
        format === "italic" ||
        format === "underline" ||
        format === "strike" ||
        format === "code"
      ) {
        this.editor.formatInline(format);
      } else if (button.dataset.textColor) {
        const color = TEXT_COLORS.find(
          (entry) => entry.id === button.dataset.textColor,
        );
        if (color) this.editor.formatColor(color.value, false);
        this.setPalette(null);
      } else if (button.dataset.highlightColor) {
        const color = HIGHLIGHTS.find(
          (entry) => entry.id === button.dataset.highlightColor,
        );
        if (color) this.editor.formatColor(color.value, true);
        this.setPalette(null);
      }
      this.schedule();
    });

    document.addEventListener("selectionchange", () => this.schedule());
    editor.textarea.addEventListener("scroll", () => this.hide(), { passive: true });
    window.addEventListener("resize", () => this.hide());
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && this.visible) {
          if (this.openPalette) this.setPalette(null);
          else this.hide();
        }
      },
      true,
    );
    document.addEventListener(
      "mousedown",
      (event) => {
        if (!this.openPalette) return;
        const target = event.target as Node;
        if (!this.element.contains(target)) this.setPalette(null);
      },
      true,
    );
  }

  private setPalette(palette: "text" | "highlight" | null): void {
    this.openPalette = palette;
    for (const panel of Array.from(
      this.element.querySelectorAll<HTMLElement>(".format-palette"),
    )) {
      panel.classList.toggle("open", panel.dataset.palette === palette);
    }
    for (const button of Array.from(
      this.element.querySelectorAll<HTMLButtonElement>("[data-palette-toggle]"),
    )) {
      const open = button.dataset.paletteToggle === palette;
      button.classList.toggle("open", open);
      button.setAttribute("aria-expanded", String(open));
    }
  }

  private schedule(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.update();
    });
  }

  private update(): void {
    const selection = window.getSelection();
    if (
      !selection ||
      selection.isCollapsed ||
      selection.rangeCount === 0 ||
      !this.editor.textarea.contains(selection.getRangeAt(0).startContainer) ||
      !this.editor.canFormatSelection()
    ) {
      this.hide();
      return;
    }
    const range = selection.getRangeAt(0);
    const rects = Array.from(range.getClientRects()).filter(
      (rect) => rect.width > 0 && rect.height > 0,
    );
    const rect = rects[0] ?? range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      this.hide();
      return;
    }
    const width = this.element.offsetWidth || 280;
    const half = width / 2;
    const center = Math.min(
      window.innerWidth - half - 10,
      Math.max(half + 10, rect.left + rect.width / 2),
    );
    const below = rect.top < 96;
    this.element.classList.toggle("below", below);
    this.element.style.left = `${center}px`;
    this.element.style.top = below ? `${rect.bottom + 10}px` : `${rect.top - 8}px`;
    this.element.classList.add("visible");
    this.visible = true;
    const state = this.editor.selectionFormatState();
    if (state) this.syncActive(state);
  }

  private syncActive(state: InlineFormatState): void {
    for (const button of Array.from(
      this.element.querySelectorAll<HTMLButtonElement>("[data-format]"),
    )) {
      const kind = button.dataset.format;
      if (
        kind !== "bold" &&
        kind !== "italic" &&
        kind !== "underline" &&
        kind !== "strike" &&
        kind !== "code"
      ) {
        continue;
      }
      const active = state[kind];
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const same = (a: string | null, b: string): boolean =>
      Boolean(
        a &&
          a.replace(/\s+/g, "").toLowerCase() ===
            b.replace(/\s+/g, "").toLowerCase(),
      );
    const textTrigger = this.element.querySelector<HTMLButtonElement>(
      '[data-palette-toggle="text"]',
    );
    if (textTrigger) {
      textTrigger.classList.toggle("active", state.color);
      textTrigger.setAttribute("aria-pressed", String(state.color));
    }
    const highlightTrigger = this.element.querySelector<HTMLButtonElement>(
      '[data-palette-toggle="highlight"]',
    );
    if (highlightTrigger) {
      highlightTrigger.classList.toggle("active", state.highlight);
      highlightTrigger.setAttribute("aria-pressed", String(state.highlight));
    }
    for (const swatch of Array.from(
      this.element.querySelectorAll<HTMLButtonElement>("[data-text-color]"),
    )) {
      const choice = TEXT_COLORS.find(
        (entry) => entry.id === swatch.dataset.textColor,
      );
      const active = Boolean(choice && same(state.colorValue, choice.value));
      swatch.classList.toggle("active", active);
      swatch.setAttribute("aria-pressed", String(active));
    }
    for (const swatch of Array.from(
      this.element.querySelectorAll<HTMLButtonElement>("[data-highlight-color]"),
    )) {
      const choice = HIGHLIGHTS.find(
        (entry) => entry.id === swatch.dataset.highlightColor,
      );
      const active = Boolean(
        choice && same(state.highlightValue, choice.value),
      );
      swatch.classList.toggle("active", active);
      swatch.setAttribute("aria-pressed", String(active));
    }
  }

  private hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.setPalette(null);
    this.element.classList.remove("visible");
  }
}
