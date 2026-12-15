import type { Editor } from "./editor";
import { t } from "./i18n";

interface TextColor {
  id: string;
  value: string;
}

interface HighlightColor {
  id: string;
  value: string;
}

const TEXT_COLORS: TextColor[] = [
  { id: "red", value: "#e5484d" },
  { id: "amber", value: "#d97706" },
  { id: "green", value: "#2e9e63" },
  { id: "blue", value: "#3b82f6" },
  { id: "violet", value: "#8b5cf6" },
];

const HIGHLIGHTS: HighlightColor[] = [
  { id: "red", value: "rgba(229, 72, 77, 0.28)" },
  { id: "amber", value: "rgba(217, 119, 6, 0.3)" },
  { id: "green", value: "rgba(46, 158, 99, 0.28)" },
  { id: "blue", value: "rgba(59, 130, 246, 0.26)" },
  { id: "violet", value: "rgba(139, 92, 246, 0.26)" },
];

const MARKER_ICON = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.8 2.6 3.6 3.6-5.9 5.9H3.9v-3.6z"/><path d="M2.4 13.7h11.2"/></svg>`;

export class FormatToolbar {
  private readonly editor: Editor;
  private readonly element: HTMLElement;
  private visible = false;
  private frame = 0;

  constructor(editor: Editor) {
    this.editor = editor;
    this.element = document.createElement("div");
    this.element.className = "format-toolbar";
    this.element.setAttribute("role", "toolbar");
    this.element.setAttribute("aria-label", t("formatBold"));
    this.element.innerHTML = `
      <button type="button" class="format-button" data-format="bold" title="${t("formatBold")} ⌘B" aria-label="${t("formatBold")}"><b>B</b></button>
      <button type="button" class="format-button italic" data-format="italic" title="${t("formatItalic")} ⌘I" aria-label="${t("formatItalic")}">I</button>
      <button type="button" class="format-button underline" data-format="underline" title="${t("formatUnderline")} ⌘U" aria-label="${t("formatUnderline")}">U</button>
      <button type="button" class="format-button strike" data-format="strike" title="${t("formatStrike")}" aria-label="${t("formatStrike")}">S</button>
      <button type="button" class="format-button code" data-format="code" title="${t("formatCode")}" aria-label="${t("formatCode")}">{ }</button>
      <span class="format-divider" aria-hidden="true"></span>
      <div class="format-color-group" role="group" aria-label="${t("formatTextColor")}">
        <span class="format-group-label" aria-hidden="true">A</span>
        ${TEXT_COLORS.map(
          (color) =>
            `<button type="button" class="format-color" data-text-color="${color.id}" style="--swatch:${color.value}" title="${t("formatTextColor")}" aria-label="${t("formatTextColor")}"></button>`,
        ).join("")}
      </div>
      <span class="format-divider" aria-hidden="true"></span>
      <div class="format-color-group" role="group" aria-label="${t("formatHighlight")}">
        <span class="format-group-label" aria-hidden="true">${MARKER_ICON}</span>
        ${HIGHLIGHTS.map(
          (color) =>
            `<button type="button" class="format-color highlight" data-highlight-color="${color.id}" style="--swatch:${color.value}" title="${t("formatHighlight")}" aria-label="${t("formatHighlight")}"></button>`,
        ).join("")}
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
      } else if (button.dataset.highlightColor) {
        const color = HIGHLIGHTS.find(
          (entry) => entry.id === button.dataset.highlightColor,
        );
        if (color) this.editor.formatColor(color.value, true);
      }
      this.schedule();
    });

    document.addEventListener("selectionchange", () => this.schedule());
    editor.textarea.addEventListener("scroll", () => this.hide(), { passive: true });
    window.addEventListener("resize", () => this.hide());
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && this.visible) this.hide();
      },
      true,
    );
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
      !this.editor.textarea.contains(selection.getRangeAt(0).startContainer)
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
    const width = this.element.offsetWidth || 360;
    const half = width / 2;
    const center = Math.min(
      window.innerWidth - half - 10,
      Math.max(half + 10, rect.left + rect.width / 2),
    );
    const below = rect.top < 64;
    this.element.classList.toggle("below", below);
    this.element.style.left = `${center}px`;
    this.element.style.top = below ? `${rect.bottom + 10}px` : `${rect.top - 8}px`;
    this.element.classList.add("visible");
    this.visible = true;
  }

  private hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.element.classList.remove("visible");
  }
}
