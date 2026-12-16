/**
 * Inline Markdown ↔ WYSIWYG helpers for the editor.
 *
 * The note format stays plain Markdown (`**bold**`, `<span style="color:...">`,
 * `<mark style="background-color:...">`, …) while the editor renders a clean
 * rich representation and serializes it back when the user edits or formats.
 */

export type InlineKind =
  | "text"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "code"
  | "color"
  | "highlight";

export interface InlineNode {
  kind: InlineKind;
  text?: string;
  value?: string;
  start: number;
  end: number;
  children?: InlineNode[];
}

export interface ParsedInline {
  nodes: InlineNode[];
  /** boundaries[v] = Markdown offset of the v-th visible character. */
  boundaries: number[];
  visibleLength: number;
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9\u00C0-\u024F]/.test(ch));
}

function parseRange(md: string, from: number, to: number): InlineNode[] {
  const out: InlineNode[] = [];
  let textStart = from;
  let i = from;

  const flush = (end: number): void => {
    if (end > textStart) {
      out.push({
        kind: "text",
        text: md.slice(textStart, end),
        start: textStart,
        end,
      });
    }
  };

  const pushStyled = (
    kind: InlineKind,
    openStart: number,
    contentStart: number,
    contentEnd: number,
    closeEnd: number,
    value?: string,
  ): void => {
    flush(openStart);
    out.push({
      kind,
      value,
      start: openStart,
      end: closeEnd,
      children: parseRange(md, contentStart, contentEnd),
    });
    i = closeEnd;
    textStart = closeEnd;
  };

  while (i < to) {
    const rest = md.slice(i, to);

    // ── HTML-ish wrappers ────────────────────────────────────────────
    if (rest.startsWith("<u>")) {
      const close = md.indexOf("</u>", i + 3);
      if (close !== -1 && close < to) {
        pushStyled("underline", i, i + 3, close, close + 4);
        continue;
      }
    }
    if (rest.startsWith("<s>")) {
      const close = md.indexOf("</s>", i + 3);
      if (close !== -1 && close < to) {
        pushStyled("strike", i, i + 3, close, close + 4);
        continue;
      }
    }
    const spanOpen = rest.match(/^<span\s+style="color:([^"]+)"\s*>/);
    if (spanOpen) {
      const openLen = spanOpen[0].length;
      const close = md.indexOf("</span>", i + openLen);
      if (close !== -1 && close < to) {
        pushStyled(
          "color",
          i,
          i + openLen,
          close,
          close + 7,
          spanOpen[1].trim().replace(/;\s*$/, ""),
        );
        continue;
      }
    }
    const markOpen = rest.match(/^<mark\s+style="background-color:([^"]+)"\s*>/);
    if (markOpen) {
      const openLen = markOpen[0].length;
      const close = md.indexOf("</mark>", i + openLen);
      if (close !== -1 && close < to) {
        pushStyled(
          "highlight",
          i,
          i + openLen,
          close,
          close + 7,
          markOpen[1].trim().replace(/;\s*$/, ""),
        );
        continue;
      }
    }
    if (rest.startsWith("<mark>")) {
      const close = md.indexOf("</mark>", i + 6);
      if (close !== -1 && close < to) {
        pushStyled(
          "highlight",
          i,
          i + 6,
          close,
          close + 7,
          "rgba(250, 204, 21, 0.45)",
        );
        continue;
      }
    }

    // ── Code spans ───────────────────────────────────────────────────
    if (md[i] === "`") {
      const close = md.indexOf("`", i + 1);
      if (close !== -1 && close > i + 1 && close < to) {
        flush(i);
        out.push({
          kind: "code",
          text: md.slice(i + 1, close),
          start: i,
          end: close + 1,
        });
        i = close + 1;
        textStart = i;
        continue;
      }
    }

    // ── Double delimiters ────────────────────────────────────────────
    if ((md.startsWith("**", i) || md.startsWith("__", i)) && i + 2 < to) {
      const marker = md.slice(i, i + 2);
      const close = md.indexOf(marker, i + 2);
      if (close !== -1 && close > i + 2 && close + 2 <= to) {
        pushStyled("bold", i, i + 2, close, close + 2);
        continue;
      }
    }
    if (md.startsWith("~~", i) && i + 2 < to) {
      const close = md.indexOf("~~", i + 2);
      if (close !== -1 && close > i + 2 && close + 2 <= to) {
        pushStyled("strike", i, i + 2, close, close + 2);
        continue;
      }
    }

    // ── Single italics ───────────────────────────────────────────────
    const ch = md[i];
    if (
      (ch === "*" || ch === "_") &&
      md[i + 1] &&
      !/\s/.test(md[i + 1]) &&
      !(i === from && ch === "*" && md[i + 1] === " ")
    ) {
      if (ch === "_" && isWordChar(md[i - 1])) {
        i += 1;
        continue;
      }
      const close = md.indexOf(ch, i + 1);
      if (
        close !== -1 &&
        close > i + 1 &&
        close < to &&
        !/\s/.test(md[close - 1] ?? "") &&
        md[close + 1] !== ch &&
        (ch !== "_" || !isWordChar(md[close + 1]))
      ) {
        pushStyled("italic", i, i + 1, close, close + 1);
        continue;
      }
    }

    i += 1;
  }
  flush(to);
  return out;
}

export function parseInline(md: string): ParsedInline {
  const nodes = parseRange(md, 0, md.length);
  const boundaries: number[] = [];
  let visible = 0;

  const walk = (list: InlineNode[]): void => {
    for (const node of list) {
      if (node.kind === "text") {
        const text = node.text ?? "";
        for (let k = 0; k < text.length; k += 1) {
          boundaries[visible] = node.start + k;
          visible += 1;
        }
        boundaries[visible] = node.end;
      } else if (node.kind === "code") {
        const text = node.text ?? "";
        for (let k = 0; k < text.length; k += 1) {
          boundaries[visible] = node.start + 1 + k;
          visible += 1;
        }
        boundaries[visible] = node.end;
      } else {
        walk(node.children ?? []);
        boundaries[visible] = node.end;
      }
    }
  };
  walk(nodes);
  if (boundaries.length === 0) boundaries[0] = 0;
  return { nodes, boundaries, visibleLength: visible };
}

export function mapVisibleToMarkdown(
  parsed: ParsedInline,
  visibleOffset: number,
): number {
  const index = Math.min(
    Math.max(0, visibleOffset),
    parsed.boundaries.length - 1,
  );
  const value = parsed.boundaries[index];
  return value ?? 0;
}

export function mapMarkdownToVisible(
  parsed: ParsedInline,
  markdownOffset: number,
): number {
  const boundaries = parsed.boundaries;
  for (let v = 0; v < boundaries.length; v += 1) {
    if (boundaries[v] >= markdownOffset) return v;
  }
  return Math.max(0, boundaries.length - 1);
}

function buildNodes(nodes: InlineNode[], parent: Node): void {
  for (const node of nodes) {
    if (node.kind === "text") {
      parent.appendChild(document.createTextNode(node.text ?? ""));
      continue;
    }
    if (node.kind === "code") {
      const code = document.createElement("code");
      code.className = "md-code";
      code.textContent = node.text ?? "";
      parent.appendChild(code);
      continue;
    }
    if (node.kind === "color") {
      const span = document.createElement("span");
      const color = node.value ?? "inherit";
      span.dataset.color = color;
      span.style.color = color;
      buildNodes(node.children ?? [], span);
      parent.appendChild(span);
      continue;
    }
    if (node.kind === "highlight") {
      const mark = document.createElement("mark");
      const bg = node.value ?? "rgba(250, 204, 21, 0.45)";
      mark.dataset.bg = bg;
      mark.style.backgroundColor = bg;
      buildNodes(node.children ?? [], mark);
      parent.appendChild(mark);
      continue;
    }
    const tag =
      node.kind === "bold"
        ? "strong"
        : node.kind === "italic"
          ? "em"
          : node.kind === "underline"
            ? "u"
            : "s";
    const element = document.createElement(tag);
    buildNodes(node.children ?? [], element);
    parent.appendChild(element);
  }
}

export function renderInline(markdown: string): DocumentFragment {
  const parsed = parseInline(markdown);
  const fragment = document.createDocumentFragment();
  buildNodes(parsed.nodes, fragment);
  return fragment;
}

export interface InlineStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color?: string;
  highlight?: string;
}

interface InlineRun {
  kind: "text" | "code";
  text: string;
  style: InlineStyle;
}

export interface InlineFormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  color: boolean;
  colorValue: string | null;
  highlight: boolean;
  highlightValue: string | null;
}

function emptyStyle(): InlineStyle {
  return { bold: false, italic: false, underline: false, strike: false };
}

function cloneStyle(style: InlineStyle): InlineStyle {
  return {
    bold: style.bold,
    italic: style.italic,
    underline: style.underline,
    strike: style.strike,
    color: style.color,
    highlight: style.highlight,
  };
}

function hasAnyStyle(style: InlineStyle): boolean {
  return Boolean(
    style.bold ||
      style.italic ||
      style.underline ||
      style.strike ||
      style.color ||
      style.highlight,
  );
}

function styleKey(style: InlineStyle): string {
  return [
    style.bold ? "b" : "",
    style.italic ? "i" : "",
    style.underline ? "u" : "",
    style.strike ? "s" : "",
    style.color ? `c:${style.color}` : "",
    style.highlight ? `h:${style.highlight}` : "",
  ].join("|");
}

interface StyleAtom {
  key: string;
  open: string;
  close: string;
}

function styleAtoms(style: InlineStyle): StyleAtom[] {
  const atoms: StyleAtom[] = [];
  if (style.bold) atoms.push({ key: "bold", open: "__", close: "__" });
  if (style.italic) atoms.push({ key: "italic", open: "*", close: "*" });
  if (style.underline) atoms.push({ key: "underline", open: "<u>", close: "</u>" });
  if (style.strike) atoms.push({ key: "strike", open: "~~", close: "~~" });
  if (style.color) {
    atoms.push({
      key: `color:${style.color}`,
      open: `<span style="color:${style.color}">`,
      close: "</span>",
    });
  }
  if (style.highlight) {
    atoms.push({
      key: `highlight:${style.highlight}`,
      open: `<mark style="background-color:${style.highlight}">`,
      close: "</mark>",
    });
  }
  return atoms;
}

function pushRun(
  runs: InlineRun[],
  kind: InlineRun["kind"],
  text: string,
  style: InlineStyle,
): void {
  if (!text) return;
  const last = runs[runs.length - 1];
  if (
    last &&
    last.kind === kind &&
    styleKey(last.style) === styleKey(style)
  ) {
    last.text += text;
    return;
  }
  runs.push({ kind, text, style: cloneStyle(style) });
}

function parsedToRuns(parsed: ParsedInline): InlineRun[] {
  const runs: InlineRun[] = [];
  const walk = (nodes: InlineNode[], style: InlineStyle): void => {
    for (const node of nodes) {
      if (node.kind === "text") {
        pushRun(runs, "text", node.text ?? "", style);
        continue;
      }
      if (node.kind === "code") {
        pushRun(runs, "code", node.text ?? "", style);
        continue;
      }
      const next = cloneStyle(style);
      if (node.kind === "bold") next.bold = true;
      else if (node.kind === "italic") next.italic = true;
      else if (node.kind === "underline") next.underline = true;
      else if (node.kind === "strike") next.strike = true;
      else if (node.kind === "color" && node.value) next.color = node.value;
      else if (node.kind === "highlight") {
        next.highlight = node.value ?? "rgba(250, 204, 21, 0.45)";
      }
      walk(node.children ?? [], next);
    }
  };
  walk(parsed.nodes, emptyStyle());
  return runs;
}

function collectDomRuns(
  node: Node,
  inherited: InlineStyle,
  runs: InlineRun[],
): void {
  if (node.nodeType === Node.TEXT_NODE) {
    pushRun(runs, "text", node.textContent ?? "", inherited);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    node.childNodes.forEach((child) => collectDomRuns(child, inherited, runs));
    return;
  }
  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  if (tag === "br") return;
  const next = cloneStyle(inherited);
  switch (tag) {
    case "strong":
    case "b":
      next.bold = true;
      break;
    case "em":
    case "i":
      next.italic = true;
      break;
    case "u":
      next.underline = true;
      break;
    case "s":
    case "strike":
    case "del":
      next.strike = true;
      break;
    case "mark":
      next.highlight =
        element.dataset.bg ||
        element.style.backgroundColor ||
        "rgba(250, 204, 21, 0.45)";
      break;
    case "font": {
      const color = element.getAttribute("color") || element.style.color;
      if (color) next.color = color;
      break;
    }
    case "span": {
      const weight = element.style.fontWeight;
      if (weight === "bold" || weight === "bolder" || Number(weight) >= 600) {
        next.bold = true;
      }
      if (element.style.fontStyle === "italic" || element.style.fontStyle === "oblique") {
        next.italic = true;
      }
      const decoration =
        element.style.textDecorationLine || element.style.textDecoration || "";
      if (decoration.includes("underline")) next.underline = true;
      if (decoration.includes("line-through")) next.strike = true;
      const color = element.dataset.color || element.style.color;
      if (color) next.color = color;
      const bg = element.dataset.bg || element.style.backgroundColor;
      if (bg) next.highlight = bg;
      break;
    }
  }
  if (tag === "code") {
    pushRun(runs, "code", element.textContent ?? "", next);
    return;
  }
  element.childNodes.forEach((child) => collectDomRuns(child, next, runs));
}

function serializeRuns(input: InlineRun[]): string {
  // Pull edge whitespace out of formatted runs before adding delimiters. This
  // keeps `*как *`-style invalid emphasis out of the Markdown model.
  const runs: InlineRun[] = [];
  for (const run of input) {
    if (!run.text) continue;
    if (run.kind !== "text" || !hasAnyStyle(run.style)) {
      pushRun(runs, run.kind, run.text, run.style);
      continue;
    }
    const leading = run.text.match(/^\s*/)?.[0] ?? "";
    const trailing = run.text.match(/\s*$/)?.[0] ?? "";
    if (leading.length + trailing.length >= run.text.length) {
      pushRun(runs, "text", run.text, emptyStyle());
      continue;
    }
    const core = run.text.slice(
      leading.length,
      run.text.length - trailing.length,
    );
    if (leading) pushRun(runs, "text", leading, emptyStyle());
    pushRun(runs, run.kind, core, run.style);
    if (trailing) pushRun(runs, "text", trailing, emptyStyle());
  }

  let out = "";
  const stack: StyleAtom[] = [];
  for (const run of runs) {
    const desired = styleAtoms(run.style);
    let common = 0;
    while (
      common < stack.length &&
      common < desired.length &&
      stack[common].key === desired[common].key
    ) {
      common += 1;
    }
    while (stack.length > common) {
      out += stack.pop()!.close;
    }
    for (let index = common; index < desired.length; index += 1) {
      out += desired[index].open;
      stack.push(desired[index]);
    }
    out += run.kind === "code" ? `\`${run.text}\`` : run.text;
  }
  while (stack.length > 0) {
    out += stack.pop()!.close;
  }
  return out;
}

/** Serialize a DOM subtree (line, fragment or selection clone) to Markdown. */
export function serializeInline(node: Node): string {
  const runs: InlineRun[] = [];
  collectDomRuns(node, emptyStyle(), runs);
  return serializeRuns(runs);
}

function emptyFormatState(): InlineFormatState {
  return {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    code: false,
    color: false,
    colorValue: null,
    highlight: false,
    highlightValue: null,
  };
}

export function mergeFormatStates(
  a: InlineFormatState,
  b: InlineFormatState,
): InlineFormatState {
  const color = a.color && b.color;
  const highlight = a.highlight && b.highlight;
  return {
    bold: a.bold && b.bold,
    italic: a.italic && b.italic,
    underline: a.underline && b.underline,
    strike: a.strike && b.strike,
    code: a.code && b.code,
    color,
    colorValue:
      color && a.colorValue !== null && a.colorValue === b.colorValue
        ? a.colorValue
        : null,
    highlight,
    highlightValue:
      highlight &&
      a.highlightValue !== null &&
      a.highlightValue === b.highlightValue
        ? a.highlightValue
        : null,
  };
}

/** Intersected formatting state of a visible range inside one Markdown line. */
export function getLineFormatState(
  markdown: string,
  startVis: number,
  endVis: number,
): InlineFormatState {
  const from = Math.max(0, Math.min(startVis, endVis));
  const to = Math.max(startVis, endVis);
  if (to <= from) return emptyFormatState();
  const runs = parsedToRuns(parseInline(markdown));
  const segments: Array<{
    kind: InlineRun["kind"];
    text: string;
    style: InlineStyle;
  }> = [];
  let position = 0;
  for (const run of runs) {
    const length = run.text.length;
    const segStart = Math.max(from, position);
    const segEnd = Math.min(to, position + length);
    if (segEnd > segStart) {
      segments.push({
        kind: run.kind,
        text: run.text.slice(segStart - position, segEnd - position),
        style: run.style,
      });
    }
    position += length;
    if (position >= to) break;
  }
  const meaningful = segments.filter((seg) => seg.text.trim().length > 0);
  const picked = meaningful.length > 0 ? meaningful : segments;
  let state: InlineFormatState | null = null;
  for (const segment of picked) {
    const style = segment.style;
    const current: InlineFormatState = {
      bold: Boolean(style.bold),
      italic: Boolean(style.italic),
      underline: Boolean(style.underline),
      strike: Boolean(style.strike),
      code: segment.kind === "code",
      color: Boolean(style.color),
      colorValue: style.color ?? null,
      highlight: Boolean(style.highlight),
      highlightValue: style.highlight ?? null,
    };
    state = state ? mergeFormatStates(state, current) : current;
  }
  return state ?? emptyFormatState();
}

/** Toggle/removing or adding formatting on a visible range of one line. */
export function setLineInlineFormat(
  markdown: string,
  startVis: number,
  endVis: number,
  kind: InlineKind,
  value: string | undefined,
  remove: boolean,
): string {
  const from = Math.max(0, Math.min(startVis, endVis));
  const to = Math.max(startVis, endVis);
  if (to <= from) return markdown;
  const runs = parsedToRuns(parseInline(markdown));
  const out: InlineRun[] = [];
  let position = 0;
  for (const run of runs) {
    const length = run.text.length;
    const runStart = position;
    const runEnd = position + length;
    position = runEnd;
    if (runEnd <= from || runStart >= to) {
      pushRun(out, run.kind, run.text, run.style);
      continue;
    }
    const cutA = Math.min(Math.max(from - runStart, 0), length);
    const cutB = Math.min(Math.max(to - runStart, 0), length);
    if (cutA > 0) {
      pushRun(out, run.kind, run.text.slice(0, cutA), cloneStyle(run.style));
    }
    if (cutB > cutA) {
      const text = run.text.slice(cutA, cutB);
      const style = cloneStyle(run.style);
      let nextKind = run.kind;
      if (kind === "code") {
        nextKind = remove ? "text" : "code";
      } else if (kind === "bold") {
        style.bold = !remove;
      } else if (kind === "italic") {
        style.italic = !remove;
      } else if (kind === "underline") {
        style.underline = !remove;
      } else if (kind === "strike") {
        style.strike = !remove;
      } else if (kind === "color") {
        if (remove) {
          if (!value || style.color === value) delete style.color;
        } else if (value) {
          style.color = value;
        }
      } else if (kind === "highlight") {
        if (remove) {
          if (!value || style.highlight === value) delete style.highlight;
        } else if (value) {
          style.highlight = value;
        }
      }
      pushRun(out, nextKind, text, style);
    }
    if (cutB < length) {
      pushRun(out, run.kind, run.text.slice(cutB), cloneStyle(run.style));
    }
  }
  return serializeRuns(out);
}
