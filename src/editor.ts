import { t } from "./i18n";
import {
  mapMarkdownToVisible,
  mapVisibleToMarkdown,
  parseInline,
  renderInline,
  serializeInline,
} from "./inline-format";
import type { CalcLine } from "./types";
import {
  createSketchEditor,
  decodeSketch,
  emptySketch,
  encodeSketch,
  isSketchLine,
  renderSketchView,
  type SketchData,
} from "./sketch";

export interface ImagePreview {
  line: number;
  rel: string;
  src: string;
}

export interface EditorOptions {
  onInput: (value: string) => void;
  onCursorLine: (line: number, text: string) => void;
  onCalcInsert: (line: number, result: string) => void;
  onImageOpen: (src: string, rel: string) => void;
  onImageDelete: (rel: string) => void;
}

interface CaretPos {
  line: number;
  offset: number;
}

interface UndoEntry {
  model: string;
  caret: number;
}

const IMAGE_LINE = /^\s*!\[[^\]]*\]\((Assets\/[^)\s]+)\)\s*$/;
const MAX_UNDO = 120;

function isHeadingMarkdown(text: string): boolean {
  return /^\s*#(?!#)/.test(text);
}

/**
 * Line-based contenteditable editor.
 *
 * Every model line is one block. A line that is only an image reference is
 * rendered as a compact card while the caret is elsewhere, and as raw
 * Markdown as soon as the caret enters that line.
 */
export class Editor {
  readonly textarea: HTMLDivElement;
  private readonly gutter: HTMLElement;
  private readonly stage: HTMLElement;
  private calcLines: CalcLine[] = [];
  private imageMap = new Map<string, string>();
  private animatedImages = new Set<string>();
  private revealedLine: number | null = null;
  private editingSketchLine: number | null = null;
  private model = "";
  private undoStack: UndoEntry[] = [];
  private redoStack: UndoEntry[] = [];
  private rendering = false;
  private composing = false;
  private focusMode = false;
  private searchQuery = "";
  private searchActive = 0;
  private searchMatches: Array<{ line: number; start: number; end: number }> = [];
  private searchReturnOffset: number | null = null;
  private lastCaret: CaretPos = { line: 0, offset: 0 };
  private options: EditorOptions;
  private resizeObserver: ResizeObserver;

  constructor(root: HTMLElement, options: EditorOptions) {
    this.options = options;
    this.stage = document.createElement("div");
    this.stage.className = "editor-stage";

    this.textarea = document.createElement("div");
    this.textarea.className = "editor";
    this.textarea.contentEditable = "true";
    this.textarea.spellcheck = true;
    this.textarea.setAttribute("role", "textbox");
    this.textarea.setAttribute("aria-multiline", "true");
    this.textarea.setAttribute("autocapitalize", "sentences");
    this.textarea.setAttribute("autocomplete", "off");
    this.textarea.setAttribute("aria-label", "Nori note");

    this.gutter = document.createElement("div");
    this.gutter.className = "calc-gutter";
    this.gutter.setAttribute("aria-live", "polite");

    this.stage.append(this.textarea, this.gutter);
    root.append(this.stage);

    this.textarea.addEventListener("input", () => this.handleInput());
    this.textarea.addEventListener("scroll", () => this.syncScroll());
    this.textarea.addEventListener("keydown", (event) => this.handleKeydown(event));
    this.textarea.addEventListener("keyup", () => this.syncActiveLine(true));
    this.textarea.addEventListener("paste", (event) => this.handlePaste(event));
    this.textarea.addEventListener("blur", () => this.collapseImage());
    this.textarea.addEventListener("compositionstart", () => {
      this.composing = true;
    });
    this.textarea.addEventListener("compositionend", () => {
      this.composing = false;
      this.handleInput();
    });
    document.addEventListener("selectionchange", () => {
      if (this.rendering) return;
      if (!this.hasFocus()) return;
      this.syncActiveLine(true);
    });

    this.resizeObserver = new ResizeObserver(() => {
      this.syncScroll();
      this.layoutCalc();
    });
    this.resizeObserver.observe(this.stage);

    this.render(null, null);
  }

  get value(): string {
    return this.model;
  }

  setValue(value: string): void {
    this.model = value;
    this.revealedLine = null;
    this.editingSketchLine = null;
    this.undoStack = [];
    this.redoStack = [];
    this.render(null, null);
  }

  focus(): void {
    this.textarea.focus({ preventScroll: true });
  }

  selectAll(): void {
    this.focus();
    const selection = window.getSelection();
    if (selection) selection.selectAllChildren(this.textarea);
  }

  selectedText(): string {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return "";
    const range = selection.getRangeAt(0);
    if (!this.textarea.contains(range.commonAncestorContainer)) return "";
    return range.toString();
  }

  /** Absolute [start, end) offsets of the current non-collapsed selection. */
  selectionOffsets(): { start: number; end: number } | null {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    if (!this.textarea.contains(range.startContainer)) return null;
    if (!this.textarea.contains(range.endContainer)) return null;
    const start = this.infoFromPoint(range.startContainer, range.startOffset);
    const end = this.infoFromPoint(range.endContainer, range.endOffset);
    if (!start || !end) return null;
    const a = this.caretToOffset(start);
    const b = this.caretToOffset(end);
    return a <= b ? { start: a, end: b } : { start: b, end: a };
  }

  /** Whether the current selection can receive inline formatting. */
  canFormatSelection(): boolean {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return false;
    }
    const range = selection.getRangeAt(0);
    if (
      !this.textarea.contains(range.startContainer) ||
      !this.textarea.contains(range.endContainer)
    ) {
      return false;
    }
    const startEl = this.lineElementFor(range.startContainer);
    const endEl = this.lineElementFor(range.endContainer);
    if (!startEl || !endEl) return false;
    const children = Array.from(this.textarea.children);
    const startLine = children.indexOf(startEl);
    const endLine = children.indexOf(endEl);
    if (startLine < 0 || endLine < 0) return false;
    const lines = this.model.split("\n");
    const from = Math.min(startLine, endLine);
    const to = Math.max(startLine, endLine);
    for (let index = from; index <= to; index += 1) {
      // The first line is the note title. Keep it plain so the file and tab
      // keep following `# Title`, `#тест` and `# тест` immediately.
      if (index === 0 && isHeadingMarkdown(lines[0] ?? "")) return false;
      const element = children[index] as HTMLElement | undefined;
      if (
        element?.classList.contains("editor-line-image") ||
        element?.classList.contains("editor-line-sketch")
      ) {
        return false;
      }
    }
    return true;
  }

  /** Toggle inline formatting around the current selection (WYSIWYG). */
  formatInline(kind: "bold" | "italic" | "underline" | "strike" | "code"): void {
    this.applyInlineFormat(kind);
  }

  /** Wrap the selection in a persistent text color span or highlighter mark. */
  formatColor(color: string, highlight: boolean): void {
    this.applyInlineFormat(highlight ? "highlight" : "color", color, highlight);
  }

  private applyInlineFormat(
    kind: "bold" | "italic" | "underline" | "strike" | "code" | "color" | "highlight",
    color?: string,
    highlight = false,
  ): void {
    if (!this.canFormatSelection()) return;
    const geometry = this.selectionGeometry();
    if (!geometry) return;

    const startLine = geometry.startLine;
    const endLine = geometry.endLine;
    const startVis = geometry.startVis;
    const endVis = geometry.endVis;

    const targets = this.buildFormatTargets(geometry);
    if (targets.length === 0) return;

    const beforeModel = this.model;
    const caretBefore = this.caretToOffset(
      this.getSelectionInfo() ?? this.lastCaret,
    );

    const matchesKind = (element: HTMLElement): boolean => {
      const tag = element.tagName.toLowerCase();
      switch (kind) {
        case "bold":
          return (
            tag === "strong" ||
            tag === "b" ||
            /^(bold|bolder|[6-9]00)$/.test(element.style.fontWeight)
          );
        case "italic":
          return (
            tag === "em" ||
            tag === "i" ||
            element.style.fontStyle === "italic" ||
            element.style.fontStyle === "oblique"
          );
        case "underline":
          return (
            tag === "u" ||
            (element.style.textDecorationLine || element.style.textDecoration).includes(
              "underline",
            )
          );
        case "strike":
          return (
            tag === "s" ||
            tag === "strike" ||
            tag === "del" ||
            (element.style.textDecorationLine || element.style.textDecoration).includes(
              "line-through",
            )
          );
        case "code":
          return tag === "code";
        case "color":
          return (
            tag === "span" &&
            Boolean(element.dataset.color || element.style.color)
          );
        case "highlight":
          return (
            tag === "mark" ||
            (tag === "span" &&
              Boolean(element.dataset.bg || element.style.backgroundColor))
          );
      }
    };

    const matchesSameValue = (element: HTMLElement): boolean => {
      if (!matchesKind(element)) return false;
      if (kind === "color" && color) {
        return (
          element.dataset.color === color ||
          element.style.color === color
        );
      }
      if (kind === "highlight" && color) {
        return (
          element.dataset.bg === color ||
          element.style.backgroundColor === color
        );
      }
      return true;
    };

    // Clicking the active format on a selection that sits entirely inside one
    // matching wrapper removes it; otherwise the whole selection is wrapped
    // (any older wrappers of the same kind are unwrapped first).
    const toggleOff =
      targets.length === 1 &&
      this.rangeInsideMatching(
        targets[0].range,
        targets[0].lineEl,
        matchesSameValue,
      );

    for (const target of targets) {
      if (toggleOff) {
        this.removeFormatFromRange(
          target.range,
          target.lineEl,
          matchesKind,
          matchesSameValue,
        );
        continue;
      }
      const fragment = target.range.extractContents();
      this.unwrapMatching(fragment, matchesKind);
      const wrapper = this.createFormatWrapper(kind, color, highlight);
      wrapper.appendChild(fragment);
      target.range.insertNode(wrapper);
    }

    const next = this.serialize();
    if (next !== beforeModel) {
      this.pushUndo(beforeModel, caretBefore);
      this.model = next;
    }
    this.editingSketchLine = null;
    this.render(null, null);
    this.restoreVisibleSelection(startLine, startVis, endLine, endVis);
    this.updateFocusClass();
    this.options.onInput(this.model);
    this.updateCursorLine();
  }

  private createFormatWrapper(
    kind: "bold" | "italic" | "underline" | "strike" | "code" | "color" | "highlight",
    color?: string,
    highlight = false,
  ): HTMLElement {
    const tag =
      kind === "bold"
        ? "strong"
        : kind === "italic"
          ? "em"
          : kind === "underline"
            ? "u"
            : kind === "strike"
              ? "s"
              : kind === "code"
                ? "code"
                : kind === "highlight"
                  ? "mark"
                  : "span";
    const element = document.createElement(tag);
    if (kind === "code") {
      element.className = "md-code";
    } else if (kind === "color" && color) {
      if (highlight) {
        element.dataset.bg = color;
        element.style.backgroundColor = color;
      } else {
        element.dataset.color = color;
        element.style.color = color;
      }
    } else if (kind === "highlight" && color) {
      element.dataset.bg = color;
      element.style.backgroundColor = color;
    }
    return element;
  }

  private removeFormatFromRange(
    range: Range,
    lineEl: HTMLElement,
    matchesKind: (element: HTMLElement) => boolean,
    matchesValue: (element: HTMLElement) => boolean,
  ): void {
    let node: Node | null = range.commonAncestorContainer;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    let ancestor: HTMLElement | null = null;
    let element = node as HTMLElement | null;
    while (element && element !== lineEl) {
      if (matchesValue(element)) {
        ancestor = element;
        break;
      }
      element = element.parentElement;
    }
    if (!ancestor || !ancestor.parentNode) {
      const fragment = range.extractContents();
      this.unwrapMatching(fragment, matchesKind);
      range.insertNode(fragment);
      return;
    }
    const parent = ancestor.parentNode;
    const before = document.createRange();
    before.selectNodeContents(ancestor);
    before.setEnd(range.startContainer, range.startOffset);
    const after = document.createRange();
    after.selectNodeContents(ancestor);
    after.setStart(range.endContainer, range.endOffset);
    const hasBefore = before.toString().length > 0;
    const hasAfter = after.toString().length > 0;
    const beforeFrag = before.cloneContents();
    const afterFrag = after.cloneContents();
    const selectedFrag = range.extractContents();
    this.unwrapMatching(selectedFrag, matchesKind);
    const replacement = document.createDocumentFragment();
    const cloneWrapper = (fragment: DocumentFragment): HTMLElement => {
      const clone = ancestor!.cloneNode(false) as HTMLElement;
      clone.appendChild(fragment);
      return clone;
    };
    if (hasBefore) replacement.appendChild(cloneWrapper(beforeFrag));
    replacement.appendChild(selectedFrag);
    if (hasAfter) replacement.appendChild(cloneWrapper(afterFrag));
    parent.replaceChild(replacement, ancestor);
  }

  private unwrapMatching(
    parent: Node,
    matcher: (element: HTMLElement) => boolean,
  ): void {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = child as HTMLElement;
      if (matcher(element)) {
        this.unwrapMatching(element, matcher);
        while (element.firstChild) {
          parent.insertBefore(element.firstChild, element);
        }
        parent.removeChild(element);
      } else {
        this.unwrapMatching(element, matcher);
      }
    }
  }

  private rangeInsideMatching(
    range: Range,
    lineEl: HTMLElement,
    matcher: (element: HTMLElement) => boolean,
  ): boolean {
    let node: Node | null = range.commonAncestorContainer;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    let element = node as HTMLElement | null;
    while (element && element !== lineEl) {
      if (matcher(element)) return true;
      element = element.parentElement;
    }
    return false;
  }

  private selectionGeometry(): {
    range: Range;
    startEl: HTMLElement;
    endEl: HTMLElement;
    startLine: number;
    endLine: number;
    startVis: number;
    endVis: number;
  } | null {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return null;
    }
    const range = selection.getRangeAt(0);
    if (
      !this.textarea.contains(range.startContainer) ||
      !this.textarea.contains(range.endContainer)
    ) {
      return null;
    }
    const startEl = this.lineElementFor(range.startContainer);
    const endEl = this.lineElementFor(range.endContainer);
    if (!startEl || !endEl) return null;
    const children = Array.from(this.textarea.children);
    const startLine = children.indexOf(startEl);
    const endLine = children.indexOf(endEl);
    if (startLine < 0 || endLine < 0) return null;
    const startVis = this.visibleOffsetInLine(
      startEl,
      range.startContainer,
      range.startOffset,
    );
    const endVis = this.visibleOffsetInLine(
      endEl,
      range.endContainer,
      range.endOffset,
    );
    return { range, startEl, endEl, startLine, endLine, startVis, endVis };
  }

  private visibleOffsetInLine(
    lineEl: HTMLElement,
    node: Node,
    offset: number,
  ): number {
    const pre = document.createRange();
    pre.selectNodeContents(lineEl);
    try {
      pre.setEnd(node, offset);
    } catch {
      return 0;
    }
    return pre.toString().length;
  }

  private buildFormatTargets(geometry: {
    range: Range;
    startEl: HTMLElement;
    endEl: HTMLElement;
    startLine: number;
    endLine: number;
    startVis: number;
    endVis: number;
  }): Array<{ range: Range; lineEl: HTMLElement; lineIndex: number }> {
    const targets: Array<{ range: Range; lineEl: HTMLElement; lineIndex: number }> =
      [];
    const { range, startEl, endEl, startLine, endLine, startVis, endVis } =
      geometry;
    if (startLine === endLine) {
      if (endVis > startVis) {
        const target = document.createRange();
        target.setStart(range.startContainer, range.startOffset);
        target.setEnd(range.endContainer, range.endOffset);
        targets.push({ range: target, lineEl: startEl, lineIndex: startLine });
      }
      return targets;
    }
    const startLength = startEl.textContent?.length ?? 0;
    if (startVis < startLength) {
      const target = document.createRange();
      target.setStart(range.startContainer, range.startOffset);
      target.setEnd(startEl, startEl.childNodes.length);
      targets.push({ range: target, lineEl: startEl, lineIndex: startLine });
    }
    for (let index = startLine + 1; index < endLine; index += 1) {
      const lineEl = this.textarea.children[index] as HTMLElement | undefined;
      if (!lineEl || (lineEl.textContent?.length ?? 0) === 0) continue;
      const target = document.createRange();
      target.selectNodeContents(lineEl);
      targets.push({ range: target, lineEl, lineIndex: index });
    }
    if (endVis > 0) {
      const target = document.createRange();
      target.setStart(endEl, 0);
      target.setEnd(range.endContainer, range.endOffset);
      targets.push({ range: target, lineEl: endEl, lineIndex: endLine });
    }
    return targets;
  }

  private restoreVisibleSelection(
    startLine: number,
    startVis: number,
    endLine: number,
    endVis: number,
  ): void {
    const startEl = this.textarea.children[startLine] as HTMLElement | undefined;
    const endEl = this.textarea.children[endLine] as HTMLElement | undefined;
    if (!startEl || !endEl) return;
    const locate = (
      lineEl: HTMLElement,
      offset: number,
    ): { node: Node; offset: number } => {
      const target = Math.min(
        Math.max(0, offset),
        lineEl.textContent?.length ?? 0,
      );
      const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
      let remaining = target;
      let node = walker.nextNode();
      while (node) {
        const length = node.textContent?.length ?? 0;
        if (remaining <= length) return { node, offset: remaining };
        remaining -= length;
        node = walker.nextNode();
      }
      return { node: lineEl, offset: lineEl.childNodes.length };
    };
    const start = locate(startEl, startVis);
    const end = locate(endEl, endVis);
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    selection.removeAllRanges();
    selection.addRange(range);
    const info = this.getSelectionInfo();
    if (info) this.lastCaret = info;
  }

  // ── Editing ────────────────────────────────────────────────────────────

  currentLine(): { index: number; text: string } {
    const info = this.getSelectionInfo() ?? this.lastCaret;
    const lines = this.model.split("\n");
    const index = Math.min(Math.max(0, info.line), Math.max(0, lines.length - 1));
    return { index, text: lines[index] ?? "" };
  }

  setCalcLines(lines: CalcLine[]): void {
    this.calcLines = lines;
    this.layoutCalc();
  }

  setImagePreviews(previews: ImagePreview[]): void {
    this.imageMap = new Map(previews.map((preview) => [preview.rel, preview.src]));
    // Refresh card markup only when the editor is not mid-typing on the same
    // image line. Re-rendering is cheap and keeps cards in sync with deletion.
    const info = this.getSelectionInfo();
    this.render(info ? { abs: this.caretToOffset(info) } : null, this.revealedLine);
  }

  setFocusMode(enabled: boolean): void {
    this.focusMode = enabled;
    this.textarea.classList.toggle("focus-mode", enabled);
    this.updateFocusClass();
    if (enabled) this.centerActiveLine(true);
  }

  isFocusMode(): boolean {
    return this.focusMode;
  }

  /** Highlight every case-insensitive match of `query` in the note. */
  search(query: string): { count: number; active: number } {
    if (query && !this.searchQuery) {
      this.searchReturnOffset = this.caretToOffset(
        this.getSelectionInfo() ?? this.lastCaret,
      );
    }
    this.searchQuery = query;
    this.searchActive = 0;
    if (!query) {
      this.searchMatches = [];
      this.searchReturnOffset = null;
    }
    this.render(null, this.revealedLine);
    return { count: this.searchMatches.length, active: this.searchActive };
  }

  searchMove(delta: number): { count: number; active: number } {
    const count = this.searchMatches.length;
    if (count === 0) return { count: 0, active: 0 };
    this.searchActive = (this.searchActive + delta + count) % count;
    this.render(null, this.revealedLine);
    const active = this.textarea.querySelector<HTMLElement>(".search-hit.active");
    active?.scrollIntoView({ block: "center", behavior: "smooth" });
    return { count, active: this.searchActive };
  }

  searchClear(): void {
    this.searchQuery = "";
    this.searchMatches = [];
    this.searchActive = 0;
    const offset =
      this.searchReturnOffset ?? this.caretToOffset(this.getSelectionInfo() ?? this.lastCaret);
    this.searchReturnOffset = null;
    this.render({ abs: offset }, null);
  }

  calcAtLine(line: number): CalcLine | undefined {
    return this.calcLines.find((entry) => entry.line === line);
  }

  insertCalcResult(line: number, result: string): void {
    const lines = this.model.split("\n");
    if (line < 0 || line >= lines.length) return;
    const offset = this.lineStartFrom(lines, line) + (lines[line]?.length ?? 0);
    this.insertTextAt(offset, ` = ${result}`);
  }

  insertAtCursor(text: string): void {
    const info = this.getSelectionInfo() ?? this.lastCaret;
    const lines = this.model.split("\n");
    const atLineEnd = info.offset >= (lines[info.line]?.length ?? 0);
    const offset = this.caretToOffset(info);
    this.insertTextAt(offset, atLineEnd ? ` = ${text}` : text);
  }

  insertImageMarkdown(rel: string): void {
    const info = this.getSelectionInfo() ?? this.lastCaret;
    const offset = this.caretToOffset(info);
    const markdown = `![screenshot](${rel})`;
    const before = this.model.slice(0, offset);
    const after = this.model.slice(offset);
    const prefix = before.length > 0 && !before.endsWith("\n") ? "\n" : "";
    const suffix = after.startsWith("\n") ? "" : "\n";
    const insertion = `${prefix}${markdown}${suffix}`;
    const next = `${before}${insertion}${after}`;
    const caret = offset + prefix.length + markdown.length;
    this.applyModel(next, caret);
    this.ensureCaretVisible();
  }

  insertSketch(): void {
    if (this.editingSketchLine !== null) {
      const card = this.textarea.querySelector<HTMLElement>(".sketch-card.editing");
      card?.scrollIntoView({ block: "center", behavior: "smooth" });
      card?.querySelector<HTMLCanvasElement>(".sketch-canvas")?.focus({ preventScroll: true });
      return;
    }
    const info = this.getSelectionInfo() ?? this.lastCaret;
    const lines = this.model.split("\n");
    const safeLine = Math.min(Math.max(0, info.line), Math.max(0, lines.length - 1));
    const marker = encodeSketch(emptySketch());
    let target: number;
    if ((lines[safeLine] ?? "").trim() === "") {
      lines[safeLine] = marker;
      target = safeLine;
    } else {
      lines.splice(safeLine + 1, 0, marker);
      target = safeLine + 1;
    }
    const next = lines.join("\n");
    this.pushUndo(this.model, this.caretToOffset(info));
    this.model = next;
    this.editingSketchLine = target;
    this.revealedLine = null;
    this.render(null, null);
    this.options.onInput(this.model);
    this.updateCursorLine();
    requestAnimationFrame(() => {
      const card = this.textarea.children[target]?.querySelector<HTMLElement>(".sketch-card");
      card?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }

  removeImageReference(rel: string): boolean {
    const token = `](${rel})`;
    const lines = this.model.split("\n");
    const index = lines.findIndex((line) => line.includes(token));
    if (index === -1) return false;
    const line = lines[index];
    let next: string;
    if (IMAGE_LINE.test(line)) {
      lines.splice(index, 1);
      next = lines.join("\n");
    } else {
      const marker = line.indexOf(token);
      const start = line.lastIndexOf("![", marker);
      if (start === -1) return false;
      const end = marker + token.length;
      lines[index] = line.slice(0, start) + line.slice(end);
      next = lines.join("\n");
    }
    if (this.revealedLine === index) this.revealedLine = null;
    else if (this.revealedLine !== null && this.revealedLine > index) this.revealedLine -= 1;
    const caret = this.lineStartFrom(lines, Math.min(index, lines.length - 1));
    this.applyModel(next, caret);
    return true;
  }

  // ── Editing ────────────────────────────────────────────────────────────

  private handleInput(): void {
    if (this.composing) {
      this.options.onInput(this.serialize());
      return;
    }
    const next = this.serialize();
    if (next === this.model) {
      this.syncActiveLine(false);
      return;
    }
    this.pushUndo(this.model, this.caretToOffset(this.getSelectionInfo()));
    const previousLines = this.model.split("\n").length;
    this.model = next;
    const info = this.getSelectionInfo();
    if (info) this.lastCaret = info;
    const lines = this.model.split("\n");
    if (info) {
      const line = lines[info.line] ?? "";
      this.revealedLine = IMAGE_LINE.test(line) ? info.line : null;
    }
    // Enter and image references are handled explicitly; a line-count change
    // here means a native merge (Backspace/Delete) — normalise the blocks.
    if (lines.length !== previousLines && info) {
      this.render({ abs: this.caretToOffset(info) }, this.revealedLine);
    } else {
      this.layoutCalc();
    }
    this.updateFocusClass();
    this.centerActiveLine(true);
    this.options.onInput(this.model);
    this.updateCursorLine();
  }

  private handleKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && !event.shiftKey && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === "b" || key === "i" || key === "u") {
        event.preventDefault();
        this.formatInline(key === "b" ? "bold" : key === "i" ? "italic" : "underline");
        return;
      }
    }
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      this.splitLine();
      return;
    }
    if (event.code === "Tab" && !mod && !event.altKey) {
      const { index } = this.currentLine();
      const calc = this.calcAtLine(index);
      event.preventDefault();
      if (calc) this.options.onCalcInsert(index, calc.result);
      else this.insertTextAt(this.caretToOffset(this.getSelectionInfo() ?? this.lastCaret), "  ");
    }
  }

  private handlePaste(event: ClipboardEvent): void {
    const data = event.clipboardData;
    if (!data) return;
    const hasImage = Array.from(data.items).some(
      (item) => item.kind === "file" && item.type.startsWith("image/"),
    );
    if (hasImage) return; // main.ts saves the clipboard image instead
    const text = data.getData("text/plain");
    if (!text) return;
    event.preventDefault();
    const info = this.getSelectionInfo();
    const start = info ? this.caretToOffset(info) : this.caretToOffset(this.lastCaret);
    const selection = window.getSelection();
    let end = start;
    if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      const endInfo = this.infoFromPoint(range.endContainer, range.endOffset);
      if (endInfo) end = this.caretToOffset(endInfo);
    }
    const next = this.model.slice(0, start) + text + this.model.slice(end);
    this.applyModel(next, start + text.length);
  }

  private splitLine(): void {
    const info = this.getSelectionInfo() ?? this.lastCaret;
    const lines = this.model.split("\n");
    const lineElement = this.textarea.children[info.line] as HTMLElement | undefined;
    const selection = window.getSelection();
    let left: string;
    let right: string;
    if (
      lineElement &&
      selection &&
      selection.rangeCount > 0 &&
      this.textarea.contains(selection.getRangeAt(0).startContainer) &&
      !lineElement.classList.contains("editor-line-image") &&
      !lineElement.classList.contains("editor-line-sketch")
    ) {
      const range = selection.getRangeAt(0);
      const leftRange = document.createRange();
      leftRange.selectNodeContents(lineElement);
      leftRange.setEnd(range.startContainer, range.startOffset);
      left = serializeInline(leftRange.cloneContents());
      const rightRange = document.createRange();
      rightRange.selectNodeContents(lineElement);
      rightRange.setStart(range.endContainer, range.endOffset);
      right = serializeInline(rightRange.cloneContents());
    } else {
      const line = lines[info.line] ?? "";
      left = line.slice(0, info.offset);
      right = line.slice(info.offset);
    }
    lines.splice(info.line, 1, left, right);
    const caret = this.lineStartFrom(lines, info.line + 1);
    this.revealedLine = null;
    this.applyModel(lines.join("\n"), caret);
    this.ensureCaretVisible();
  }

  private insertTextAt(offset: number, text: string): void {
    const next = this.model.slice(0, offset) + text + this.model.slice(offset);
    this.applyModel(next, offset + text.length);
    this.ensureCaretVisible();
  }

  /** Replace the model, re-render and put the caret at an absolute offset. */
  private applyModel(next: string, caret: number): void {
    if (next === this.model) return;
    this.pushUndo(this.model, this.caretToOffset(this.getSelectionInfo()));
    this.model = next;
    this.editingSketchLine = null;
    const info = this.infoFromOffset(caret);
    const line = this.model.split("\n")[info.line] ?? "";
    this.revealedLine = IMAGE_LINE.test(line) ? info.line : null;
    this.render({ abs: caret }, this.revealedLine);
    this.options.onInput(this.model);
    this.updateCursorLine();
  }

  private undo(): void {
    const entry = this.undoStack.pop();
    if (!entry) return;
    this.redoStack.push({ model: this.model, caret: this.caretToOffset(this.getSelectionInfo()) });
    this.model = entry.model;
    this.revealedLine = null;
    this.editingSketchLine = null;
    this.render({ abs: entry.caret }, null);
    this.options.onInput(this.model);
    this.updateCursorLine();
  }

  private redo(): void {
    const entry = this.redoStack.pop();
    if (!entry) return;
    this.undoStack.push({ model: this.model, caret: this.caretToOffset(this.getSelectionInfo()) });
    this.model = entry.model;
    this.revealedLine = null;
    this.editingSketchLine = null;
    this.render({ abs: entry.caret }, null);
    this.options.onInput(this.model);
    this.updateCursorLine();
  }

  private pushUndo(model: string, caret: number): void {
    this.undoStack.push({ model, caret });
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  // ── Rendering ──────────────────────────────────────────────────────────

  private render(preserve: { abs: number } | null, reveal: number | null): void {
    this.rendering = true;
    const scrollTop = this.textarea.scrollTop;
    this.revealedLine = reveal;
    const lines = this.model.split("\n");
    this.collectSearchMatches(lines);
    const fragment = document.createDocumentFragment();

    lines.forEach((text, index) => {
      const line = document.createElement("div");
      line.className = "editor-line";
      const match = text.match(IMAGE_LINE);
      const src = match ? this.imageMap.get(match[1]) : undefined;
      const sketch = isSketchLine(text) ? decodeSketch(text) : null;
      if (match && src && index !== reveal) {
        line.classList.add("editor-line-image");
        line.dataset.markdown = text;
        line.dataset.line = String(index);
        line.append(this.buildImageCard(index, text, match[1], src));
        line.append(document.createTextNode("\u200b"));
      } else if (sketch) {
        line.classList.add("editor-line-sketch");
        line.dataset.markdown = text;
        line.dataset.line = String(index);
        if (index === this.editingSketchLine) {
          line.classList.add("is-editing");
          line.append(
            createSketchEditor(sketch, {
              onChange: (data) => this.updateSketchLine(index, data),
              onDone: (data) => this.finishSketch(index, data),
              onDelete: () => this.deleteSketchLine(index),
            }),
          );
        } else {
          line.append(
            renderSketchView(
              sketch,
              () => this.editSketchLine(index),
              () => this.deleteSketchLine(index),
            ),
          );
          line.append(document.createTextNode("\u200b"));
        }
      } else if (this.searchQuery) {
        this.appendHighlighted(line, text, index);
        if (text.length === 0) line.append(document.createElement("br"));
      } else if (text.length === 0) {
        line.append(document.createElement("br"));
      } else {
        line.append(renderInline(text));
      }
      fragment.append(line);
    });

    this.textarea.replaceChildren(fragment);
    this.textarea.scrollTop = scrollTop;
    this.layoutCalc();
    if (preserve) this.setCaretByOffset(preserve.abs);
    this.updateFocusClass();
    this.rendering = false;
  }

  private collectSearchMatches(lines: string[]): void {
    this.searchMatches = [];
    const query = this.searchQuery.toLowerCase();
    if (!query) return;
    lines.forEach((text, line) => {
      if (isSketchLine(text)) return;
      const match = text.match(IMAGE_LINE);
      const collapsed = Boolean(match && this.imageMap.has(match[1]) && line !== this.revealedLine);
      if (collapsed) return;
      const haystack = text.toLowerCase();
      let from = 0;
      while (from <= haystack.length - query.length) {
        const at = haystack.indexOf(query, from);
        if (at === -1) break;
        this.searchMatches.push({ line, start: at, end: at + query.length });
        from = at + query.length;
      }
    });
    if (this.searchActive >= this.searchMatches.length) this.searchActive = 0;
  }

  private appendHighlighted(line: HTMLElement, text: string, index: number): void {
    const matches = this.searchMatches.filter((entry) => entry.line === index);
    if (matches.length === 0) {
      line.appendChild(document.createTextNode(text));
      return;
    }
    let cursor = 0;
    for (const entry of matches) {
      const globalIndex = this.searchMatches.indexOf(entry);
      if (entry.start > cursor) {
        line.appendChild(document.createTextNode(text.slice(cursor, entry.start)));
      }
      const mark = document.createElement("mark");
      mark.className = `search-hit${globalIndex === this.searchActive ? " active" : ""}`;
      mark.textContent = text.slice(entry.start, entry.end);
      line.appendChild(mark);
      cursor = entry.end;
    }
    if (cursor < text.length) line.appendChild(document.createTextNode(text.slice(cursor)));
  }

  private updateFocusClass(): void {
    if (!this.focusMode) return;
    const info = this.getSelectionInfo() ?? this.lastCaret;
    const lines = this.textarea.children;
    const limit = Math.max(0, lines.length - 1);
    const activeIndex = Math.min(Math.max(0, info.line), limit);
    Array.from(lines).forEach((element, index) => {
      element.classList.toggle("is-active", index === activeIndex);
    });
  }

  private centerActiveLine(smooth = true): void {
    if (!this.focusMode) return;
    const info = this.getSelectionInfo() ?? this.lastCaret;
    const line = this.textarea.children[
      Math.min(Math.max(0, info.line), Math.max(0, this.textarea.children.length - 1))
    ] as HTMLElement | undefined;
    if (!line) return;
    const host = this.textarea.getBoundingClientRect();
    if (host.height <= 0) return;
    const rect = line.getBoundingClientRect();
    const delta = rect.top + rect.height / 2 - (host.top + host.height * 0.46);
    if (Math.abs(delta) < 36) return;
    this.textarea.scrollTo({
      top: this.textarea.scrollTop + delta,
      behavior: smooth ? "smooth" : "auto",
    });
  }

  private buildImageCard(line: number, markdown: string, rel: string, src: string): HTMLElement {
    const card = document.createElement("figure");
    card.className = "editor-image-card";
    card.contentEditable = "false";
    card.dataset.rel = rel;
    card.title = markdown;

    const image = document.createElement("img");
    image.src = src;
    image.alt = "";
    image.loading = "lazy";
    image.draggable = false;
    image.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    image.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.options.onImageOpen(src, rel);
    });

    const actions = document.createElement("div");
    actions.className = "editor-image-actions";

    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "editor-image-action";
    edit.setAttribute("aria-label", t("editImageMarkup"));
    edit.title = t("editImageMarkup");
    edit.textContent = "✎";
    edit.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    edit.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.revealImageLine(line);
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "editor-image-action danger";
    remove.setAttribute("aria-label", t("deleteImage"));
    remove.title = t("deleteImage");
    remove.textContent = "×";
    remove.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    remove.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.options.onImageDelete(rel);
    });

    actions.append(edit, remove);
    card.append(image, actions);

    if (!this.animatedImages.has(rel)) {
      this.animatedImages.add(rel);
      card.classList.add("image-new");
    }
    return card;
  }

  private updateSketchLine(index: number, data: SketchData): void {
    const lines = this.model.split("\n");
    if (index < 0 || index >= lines.length || !isSketchLine(lines[index])) return;
    lines[index] = encodeSketch(data);
    this.model = lines.join("\n");
    const current = this.textarea.children[index] as HTMLElement | undefined;
    if (current) current.dataset.markdown = this.model.split("\n")[index];
    this.options.onInput(this.model);
  }

  private editSketchLine(index: number): void {
    this.editingSketchLine = index;
    this.revealedLine = null;
    this.render(null, null);
    this.centerLineElement(index);
  }

  private finishSketch(index: number, data: SketchData): void {
    const lines = this.model.split("\n");
    if (index >= 0 && index < lines.length && isSketchLine(lines[index])) {
      lines[index] = encodeSketch(data);
      this.model = lines.join("\n");
    }
    this.editingSketchLine = null;
    const nextLines = this.model.split("\n");
    const caret =
      index + 1 < nextLines.length
        ? this.lineStartFrom(nextLines, index + 1)
        : this.model.length;
    this.render({ abs: caret }, null);
    this.options.onInput(this.model);
    this.focus();
    this.updateCursorLine();
  }

  private deleteSketchLine(index: number): void {
    const lines = this.model.split("\n");
    if (index < 0 || index >= lines.length) return;
    this.pushUndo(this.model, this.caretToOffset(this.getSelectionInfo()));
    lines.splice(index, 1);
    if (lines.length === 0) lines.push("");
    this.model = lines.join("\n");
    this.editingSketchLine = null;
    const caret = this.lineStartFrom(lines, Math.min(index, lines.length - 1));
    this.render({ abs: caret }, null);
    this.options.onInput(this.model);
    this.updateCursorLine();
  }

  private centerLineElement(index: number): void {
    requestAnimationFrame(() => {
      const line = this.textarea.children[index] as HTMLElement | undefined;
      line?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }

  private revealImageLine(line: number): void {
    const lines = this.model.split("\n");
    this.revealedLine = line;
    const caret = this.lineStartFrom(lines, line) + (lines[line]?.length ?? 0);
    this.render({ abs: caret }, line);
    this.focus();
    this.ensureCaretVisible();
    this.updateCursorLine();
  }

  private collapseImage(): void {
    if (this.revealedLine === null) return;
    this.revealedLine = null;
    this.render(null, null);
  }

  private layoutCalc(): void {
    this.gutter.replaceChildren();
    if (this.calcLines.length === 0) return;
    const children = Array.from(this.textarea.children) as HTMLElement[];
    const tops = children.map((child) => child.offsetTop);

    for (const entry of this.calcLines) {
      if (entry.line < 0 || entry.line >= tops.length) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "calc-line";
      button.style.top = `${tops[entry.line]}px`;
      button.title = `${entry.expression} — click to insert`;
      const equals = document.createElement("span");
      equals.className = "calc-equals";
      equals.textContent = "=";
      const value = document.createElement("span");
      value.className = "calc-value";
      value.textContent = entry.result;
      button.append(equals, value);
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        this.options.onCalcInsert(entry.line, entry.result);
      });
      this.gutter.append(button);
    }
  }

  private syncScroll(): void {
    this.gutter.style.transform = `translateY(${-this.textarea.scrollTop}px)`;
  }

  // ── Selection helpers ──────────────────────────────────────────────────

  private hasFocus(): boolean {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return false;
    return this.textarea.contains(selection.getRangeAt(0).startContainer);
  }

  private getSelectionInfo(): CaretPos | null {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    if (!this.textarea.contains(range.startContainer)) return null;
    return this.infoFromPoint(range.startContainer, range.startOffset);
  }

  private infoFromPoint(node: Node, offset: number): CaretPos | null {
    const lineEl = this.lineElementFor(node);
    if (!lineEl) return null;
    const line = Array.from(this.textarea.children).indexOf(lineEl);
    if (line < 0) return null;
    const pre = document.createRange();
    pre.selectNodeContents(lineEl);
    pre.setEnd(node, offset);
    const visibleOffset = pre.toString().length;
    if (
      lineEl.classList.contains("editor-line-image") ||
      lineEl.classList.contains("editor-line-sketch")
    ) {
      return { line, offset: visibleOffset };
    }
    const lineText = this.model.split("\n")[line] ?? "";
    const parsed = parseInline(lineText);
    return { line, offset: mapVisibleToMarkdown(parsed, visibleOffset) };
  }

  private infoFromOffset(offset: number): CaretPos {
    const lines = this.model.split("\n");
    let remaining = Math.max(0, offset);
    for (let index = 0; index < lines.length; index += 1) {
      const length = lines[index].length;
      if (remaining <= length) return { line: index, offset: remaining };
      remaining -= length + 1;
    }
    return { line: Math.max(0, lines.length - 1), offset: lines.at(-1)?.length ?? 0 };
  }

  private caretToOffset(info: CaretPos | null): number {
    if (!info) return 0;
    const lines = this.model.split("\n");
    let total = 0;
    for (let index = 0; index < info.line && index < lines.length; index += 1) {
      total += lines[index].length + 1;
    }
    return total + Math.min(info.offset, lines[info.line]?.length ?? 0);
  }

  private lineStartFrom(lines: string[], line: number): number {
    let total = 0;
    for (let index = 0; index < line && index < lines.length; index += 1) {
      total += lines[index].length + 1;
    }
    return total;
  }

  private lineElementFor(node: Node): HTMLElement | null {
    let element: HTMLElement | null =
      node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement);
    while (element && element.parentElement !== this.textarea) {
      element = element.parentElement;
    }
    return element && element.parentElement === this.textarea ? element : null;
  }

  private setCaretByOffset(offset: number): void {
    const info = this.infoFromOffset(offset);
    const line = this.textarea.children[info.line] as HTMLElement | undefined;
    if (!line) return;
    if (line.classList.contains("editor-line-image") || line.classList.contains("editor-line-sketch")) {
      // Cards are not editable; leave the caret on the line boundary.
      this.placeCaret(line, 0);
      return;
    }
    const lineText = this.model.split("\n")[info.line] ?? "";
    const visibleOffset = mapMarkdownToVisible(parseInline(lineText), info.offset);
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let remaining = visibleOffset;
    let node = walker.nextNode();
    while (node) {
      const length = node.textContent?.length ?? 0;
      if (remaining <= length) {
        this.placeCaret(node, remaining);
        return;
      }
      remaining -= length;
      node = walker.nextNode();
    }
    this.placeCaret(line, line.childNodes.length);
  }

  private placeCaret(node: Node, offset: number): void {
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    const target = node.nodeType === Node.TEXT_NODE ? node : node;
    const max = target.nodeType === Node.TEXT_NODE ? node.textContent?.length ?? 0 : node.childNodes.length;
    range.setStart(target, Math.min(Math.max(0, offset), max));
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    const info = this.infoFromPoint(range.startContainer, range.startOffset);
    if (info) this.lastCaret = info;
  }

  private syncActiveLine(allowReveal: boolean): void {
    const info = this.getSelectionInfo();
    if (!info) return;
    const previousLine = this.lastCaret.line;
    this.lastCaret = info;
    const lines = this.model.split("\n");
    const text = lines[info.line] ?? "";
    const match = text.match(IMAGE_LINE);
    const isImage = Boolean(match && this.imageMap.has(match[1]));

    if (allowReveal && isImage && this.revealedLine !== info.line) {
      // The caret reached a collapsed image line (click in its empty area or
      // keyboard navigation): reveal the Markdown for editing.
      this.revealImageLine(info.line);
      return;
    }
    if (this.revealedLine !== null && this.revealedLine !== info.line) {
      const caret = this.caretToOffset(info);
      this.revealedLine = null;
      this.render({ abs: caret }, null);
      this.updateCursorLine();
      return;
    }
    this.updateFocusClass();
    if (info.line !== previousLine) this.centerActiveLine(true);
    this.updateCursorLine();
  }

  private updateCursorLine(): void {
    const info = this.getSelectionInfo() ?? this.lastCaret;
    const lines = this.model.split("\n");
    const index = Math.min(Math.max(0, info.line), Math.max(0, lines.length - 1));
    this.updateFocusClass();
    this.options.onCursorLine(index, lines[index] ?? "");
  }

  private ensureCaretVisible(): void {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    const host = this.textarea.getBoundingClientRect();
    if (rect.bottom > host.bottom - 12) {
      this.textarea.scrollTop += rect.bottom - host.bottom + 28;
    } else if (rect.top < host.top + 12) {
      this.textarea.scrollTop -= host.top - rect.top + 28;
    }
  }

  private serialize(): string {
    const parts: string[] = [];
    for (const child of Array.from(this.textarea.children)) {
      const element = child as HTMLElement;
      if (
        element.classList.contains("editor-line-image") ||
        element.classList.contains("editor-line-sketch")
      ) {
        parts.push(element.dataset.markdown ?? "");
      } else {
        parts.push(serializeInline(element));
      }
    }
    return parts.join("\n");
  }
}
