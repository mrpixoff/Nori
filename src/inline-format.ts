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

/** Serialize a DOM subtree (line, fragment or selection clone) to Markdown. */
export function serializeInline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    // DocumentFragment / other containers: just walk children.
    let out = "";
    node.childNodes.forEach((child) => {
      out += serializeInline(child);
    });
    return out;
  }
  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  if (tag === "br") return "";
  let children = "";
  element.childNodes.forEach((child) => {
    children += serializeInline(child);
  });
  switch (tag) {
    case "strong":
    case "b":
      return children ? `**${children}**` : "";
    case "em":
    case "i":
      return children ? `*${children}*` : "";
    case "u":
      return `<u>${children}</u>`;
    case "s":
    case "strike":
    case "del":
      return `~~${children}~~`;
    case "code":
      return `\`${element.textContent ?? ""}\``;
    case "mark": {
      const bg =
        element.dataset.bg ||
        element.style.backgroundColor ||
        "rgba(250, 204, 21, 0.45)";
      return `<mark style="background-color:${bg}">${children}</mark>`;
    }
    case "font": {
      const color = element.getAttribute("color") ?? element.style.color;
      if (color) return `<span style="color:${color}">${children}</span>`;
      return children;
    }
    case "span": {
      let out = children;
      const style = element.style;
      const weight = style.fontWeight;
      if (weight === "bold" || weight === "bolder" || Number(weight) >= 600) {
        out = out ? `**${out}**` : "";
      }
      if (style.fontStyle === "italic" || style.fontStyle === "oblique") {
        out = out ? `*${out}*` : "";
      }
      const decoration = style.textDecorationLine || style.textDecoration || "";
      if (decoration.includes("underline")) out = `<u>${out}</u>`;
      if (decoration.includes("line-through")) out = `~~${out}~~`;
      if (out !== children) return out;
      if (element.dataset.bg) {
        return `<mark style="background-color:${element.dataset.bg}">${children}</mark>`;
      }
      const bg = style.backgroundColor;
      if (bg) {
        return `<mark style="background-color:${bg}">${children}</mark>`;
      }
      const color = element.dataset.color || style.color;
      if (color) {
        return `<span style="color:${color}">${children}</span>`;
      }
      return children;
    }
    default:
      return children;
  }
}
