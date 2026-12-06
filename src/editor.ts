import type { CalcLine } from "./types";

export interface EditorOptions {
  onInput: (value: string) => void;
  onCursorLine: (line: number, text: string) => void;
  onCalcInsert: (line: number, result: string) => void;
}

/**
 * Textarea editor with a mirrored measurement layer so per-line calculator
 * results stay aligned even when earlier lines wrap.
 */
export class Editor {
  readonly textarea: HTMLTextAreaElement;
  private readonly gutter: HTMLElement;
  private readonly mirror: HTMLElement;
  private readonly stage: HTMLElement;
  private calcLines: CalcLine[] = [];
  private options: EditorOptions;
  private resizeObserver: ResizeObserver;

  constructor(root: HTMLElement, options: EditorOptions) {
    this.options = options;
    this.stage = document.createElement("div");
    this.stage.className = "editor-stage";

    this.mirror = document.createElement("div");
    this.mirror.className = "editor-mirror";
    this.mirror.setAttribute("aria-hidden", "true");

    this.textarea = document.createElement("textarea");
    this.textarea.className = "editor";
    this.textarea.spellcheck = true;
    this.textarea.autocapitalize = "sentences";
    this.textarea.setAttribute("autocomplete", "off");
    this.textarea.setAttribute("aria-label", "Nori note");

    this.gutter = document.createElement("div");
    this.gutter.className = "calc-gutter";
    this.gutter.setAttribute("aria-live", "polite");

    this.stage.append(this.mirror, this.textarea, this.gutter);
    root.append(this.stage);

    this.textarea.addEventListener("input", () => {
      this.options.onInput(this.textarea.value);
      this.updateCursorLine();
    });
    this.textarea.addEventListener("click", () => this.updateCursorLine());
    this.textarea.addEventListener("keyup", () => this.updateCursorLine());
    this.textarea.addEventListener("scroll", () => this.syncScroll());
    this.textarea.addEventListener("keydown", (event) => this.handleKeydown(event));
    this.resizeObserver = new ResizeObserver(() => {
      this.syncScroll();
      this.layoutCalc();
    });
    this.resizeObserver.observe(this.stage);
  }

  get value(): string {
    return this.textarea.value;
  }

  setValue(value: string): void {
    this.textarea.value = value;
    this.syncScroll();
    this.layoutCalc();
  }

  focus(): void {
    this.textarea.focus({ preventScroll: true });
  }

  selectAll(): void {
    this.textarea.select();
  }

  selectedText(): string {
    const { selectionStart, selectionEnd, value } = this.textarea;
    if (selectionStart === selectionEnd) return "";
    return value.slice(selectionStart, selectionEnd);
  }

  currentLine(): { index: number; text: string } {
    const { selectionStart, value } = this.textarea;
    const before = value.slice(0, selectionStart);
    const index = (before.match(/\n/g) ?? []).length;
    const start = before.lastIndexOf("\n") + 1;
    const end = value.indexOf("\n", selectionStart);
    return { index, text: value.slice(start, end === -1 ? value.length : end) };
  }

  setCalcLines(lines: CalcLine[]): void {
    this.calcLines = lines;
    this.layoutCalc();
  }

  calcAtLine(line: number): CalcLine | undefined {
    return this.calcLines.find((entry) => entry.line === line);
  }

  insertCalcResult(line: number, result: string): void {
    const value = this.textarea.value;
    let start = 0;
    for (let current = 0; current < line; current += 1) {
      const next = value.indexOf("\n", start);
      if (next === -1) break;
      start = next + 1;
    }
    const newline = value.indexOf("\n", start);
    const end = newline === -1 ? value.length : newline;
    this.textarea.setSelectionRange(end, end);
    this.insertAtCursor(result);
  }

  insertAtCursor(text: string): void {
    const { selectionStart, selectionEnd, value } = this.textarea;
    const lineInfo = this.currentLine();
    const insertion =
      selectionStart === selectionEnd && selectionStart === this.lineEnd(lineInfo.index)
        ? ` = ${text}`
        : text;
    this.textarea.value = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
    const cursor = selectionStart + insertion.length;
    this.textarea.setSelectionRange(cursor, cursor);
    this.textarea.dispatchEvent(new Event("input", { bubbles: true }));
    this.focus();
  }

  private lineEnd(line: number): number {
    const value = this.textarea.value;
    let index = 0;
    for (let current = 0; current <= line; current += 1) {
      const next = value.indexOf("\n", index);
      if (next === -1) return value.length;
      index = next + 1;
    }
    return index - 1;
  }

  private handleKeydown(event: KeyboardEvent): void {
    if (event.code === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const { index } = this.currentLine();
      const calc = this.calcAtLine(index);
      event.preventDefault();
      if (calc) {
        this.options.onCalcInsert(index, calc.result);
      } else {
        this.insertPlain("  ");
      }
    }
  }

  private insertPlain(text: string): void {
    const { selectionStart, selectionEnd, value } = this.textarea;
    this.textarea.value = value.slice(0, selectionStart) + text + value.slice(selectionEnd);
    const cursor = selectionStart + text.length;
    this.textarea.setSelectionRange(cursor, cursor);
    this.textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }

  private updateCursorLine(): void {
    const line = this.currentLine();
    this.options.onCursorLine(line.index, line.text);
  }

  private syncScroll(): void {
    this.gutter.style.transform = `translateY(${-this.textarea.scrollTop}px)`;
  }

  private layoutCalc(): void {
    this.gutter.replaceChildren();
    if (this.calcLines.length === 0) return;

    const style = getComputedStyle(this.textarea);
    const padTop = parseFloat(style.paddingTop);
    const padLeft = parseFloat(style.paddingLeft);
    const padRight = parseFloat(style.paddingRight);
    const width = Math.max(40, this.textarea.clientWidth - padLeft - padRight);
    this.mirror.style.width = `${width}px`;
    this.mirror.style.font = style.font;
    this.mirror.style.letterSpacing = style.letterSpacing;
    this.mirror.style.lineHeight = style.lineHeight;

    const lines = this.textarea.value.split("\n");
    this.mirror.replaceChildren(
      ...lines.map((line) => {
        const div = document.createElement("div");
        div.textContent = line.length > 0 ? line : "\u200b";
        return div;
      }),
    );

    const tops: number[] = [];
    let top = padTop;
    for (const child of Array.from(this.mirror.children)) {
      tops.push(top);
      top += (child as HTMLElement).offsetHeight;
    }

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
}
