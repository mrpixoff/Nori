import { t } from "./i18n";

export interface SketchStroke {
  /** Color token: mono | accent | red | green */
  c: string;
  /** Base width in CSS pixels: 2, 4 or 8 */
  w: number;
  /** Stroke opacity; 8px highlighter uses 0.35 */
  o: number;
  /** Flat [x, y, pressure] triplets in the 1000×420 virtual canvas */
  p: number[];
}

export interface SketchData {
  v: 1;
  s: SketchStroke[];
}

export interface SketchEditorOptions {
  onChange: (data: SketchData) => void;
  onDone: (data: SketchData) => void;
  onDelete: () => void;
}

export const SKETCH_W = 1000;
export const SKETCH_H = 420;
const SKETCH_LINE =
  /^\s*<!--\s*nori-sketch:v1:([A-Za-z0-9+/=]+)\s*-->\s*$/;
const SKETCH_VAR = "<!-- nori-sketch:v1:";
const COLORS = [
  { id: "mono", varName: "--sketch-mono", fallback: "#f2f3f8", label: "sketchColorMono" },
  { id: "accent", varName: "--sketch-accent", fallback: "#5e6ad2", label: "sketchColorAccent" },
  { id: "red", varName: "--sketch-red", fallback: "#f04438", label: "sketchColorRed" },
  { id: "green", varName: "--sketch-green", fallback: "#3ecf8e", label: "sketchColorGreen" },
] as const;
const WIDTHS = [
  { w: 2, o: 1 },
  { w: 4, o: 1 },
  { w: 8, o: 0.35 },
] as const;

export function emptySketch(): SketchData {
  return { v: 1, s: [] };
}

export function isSketchLine(line: string): boolean {
  return SKETCH_LINE.test(line);
}

export function encodeSketch(data: SketchData): string {
  return `${SKETCH_VAR}${btoa(JSON.stringify(data))} -->`;
}

function normalizeStroke(raw: unknown): SketchStroke | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  const c = typeof entry.c === "string" ? entry.c : "mono";
  const w = Number(entry.w);
  const o = Number(entry.o);
  const points = Array.isArray(entry.p) ? entry.p : null;
  if (!Number.isFinite(w) || !Number.isFinite(o) || !points) return null;
  if (points.length % 3 !== 0) return null;
  const flat: number[] = [];
  for (const value of points) {
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    flat.push(number);
  }
  return {
    c: COLORS.some((item) => item.id === c) ? c : "mono",
    w: [2, 4, 8].includes(Math.round(w)) ? Math.round(w) : 4,
    o: o > 0 && o <= 1 ? o : 1,
    p: flat,
  };
}

export function decodeSketch(line: string): SketchData | null {
  const match = line.match(SKETCH_LINE);
  if (!match) return null;
  try {
    const raw = JSON.parse(atob(match[1])) as Record<string, unknown>;
    if (!raw || raw.v !== 1 || !Array.isArray(raw.s)) return null;
    const strokes: SketchStroke[] = [];
    for (const entry of raw.s) {
      const stroke = normalizeStroke(entry);
      if (!stroke) return null;
      strokes.push(stroke);
    }
    return { v: 1, s: strokes };
  } catch {
    return null;
  }
}

function cloneSketch(data: SketchData): SketchData {
  return {
    v: 1,
    s: data.s.map((stroke) => ({
      c: stroke.c,
      w: stroke.w,
      o: stroke.o,
      p: [...stroke.p],
    })),
  };
}

function colorValue(token: string): string {
  const color = COLORS.find((item) => item.id === token) ?? COLORS[0];
  const computed = getComputedStyle(document.documentElement)
    .getPropertyValue(color.varName)
    .trim();
  return computed || color.fallback;
}

function mid(x1: number, y1: number, x2: number, y2: number): [number, number] {
  return [(x1 + x2) / 2, (y1 + y2) / 2];
}

function svgPath(stroke: SketchStroke): string {
  const points = stroke.p;
  const count = points.length / 3;
  if (count === 0) return "";
  const px = (index: number) => points[index * 3];
  const py = (index: number) => points[index * 3 + 1];
  if (count === 1) {
    return `M${px(0)} ${py(0)} L${px(0) + 0.01} ${py(0)}`;
  }
  let d = `M${px(0)} ${py(0)}`;
  if (count === 2) return `${d} L${px(1)} ${py(1)}`;
  for (let i = 1; i < count - 1; i += 1) {
    const [mx, my] = mid(px(i), py(i), px(i + 1), py(i + 1));
    d += ` Q${px(i)} ${py(i)} ${mx} ${my}`;
  }
  d += ` L${px(count - 1)} ${py(count - 1)}`;
  return d;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function renderSketchSvg(data: SketchData): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${SKETCH_W} ${SKETCH_H}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "sketch-svg");
  svg.setAttribute("aria-hidden", "true");
  for (const stroke of data.s) {
    if (stroke.p.length === 0) continue;
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", svgPath(stroke));
    path.setAttribute("class", `sketch-stroke sketch-color-${stroke.c}`);
    path.setAttribute("stroke-width", String(stroke.w));
    path.setAttribute("opacity", String(stroke.o));
    path.setAttribute("vector-effect", "non-scaling-stroke");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("fill", "none");
    svg.append(path);
  }
  return svg;
}

function viewIcon(paths: string): string {
  return `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const EDIT_ICON = viewIcon(
  '<path d="M10.8 2.8 13.2 5.2 5.7 12.7 2.6 13.4l.7-3.1z"/><path d="M9.5 4.1 11.9 6.5"/>',
);
const ERASER_ICON = viewIcon(
  '<path d="m2.6 9.4 5-5a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2l-4.3 4.3H4.6L2.6 11.5a1.5 1.5 0 0 1 0-2.1z"/><path d="m6.2 6 4 4"/>',
);
const UNDO_ICON = viewIcon('<path d="M4.2 6.2H9a3 3 0 0 1 0 6H6.2"/><path d="m6.4 3.8-2.4 2.4 2.4 2.4"/>');
const CLEAR_ICON = viewIcon(
  '<path d="M3 4.4h10M6.2 4.4V2.8h3.6v1.6M4.4 4.4l.6 8.2a1 1 0 0 0 1 .9h4a1 1 0 0 0 1-.9l.6-8.2"/><path d="M6.8 7v3.8M9.2 7v3.8"/>',
);

export function renderSketchView(
  data: SketchData,
  onEdit: () => void,
  onDelete: () => void,
): HTMLElement {
  const card = document.createElement("figure");
  card.className = "sketch-card view";
  card.contentEditable = "false";
  card.title = t("sketchEditHint");

  const preview = document.createElement("div");
  preview.className = "sketch-preview";
  preview.append(renderSketchSvg(data));
  if (data.s.length === 0) {
    const empty = document.createElement("span");
    empty.className = "sketch-empty-hint";
    empty.textContent = t("sketchEmpty");
    preview.append(empty);
  }
  preview.addEventListener("dblclick", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onEdit();
  });

  const actions = document.createElement("div");
  actions.className = "sketch-card-actions";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "editor-image-action";
  edit.innerHTML = EDIT_ICON;
  edit.setAttribute("aria-label", t("sketchEdit"));
  edit.title = t("sketchEdit");
  edit.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  edit.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onEdit();
  });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "editor-image-action danger";
  remove.textContent = "×";
  remove.setAttribute("aria-label", t("sketchDelete"));
  remove.title = t("sketchDelete");
  remove.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  remove.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onDelete();
  });

  actions.append(edit, remove);
  card.append(preview, actions);
  return card;
}

export function createSketchEditor(
  initial: SketchData,
  options: SketchEditorOptions,
): HTMLElement {
  const data = cloneSketch(initial);
  const history: string[] = [];
  let selectedColor = "mono";
  let selectedWidth = 2;
  let eraser = false;
  let drawing: SketchStroke | null = null;
  let erasing = false;
  let erasedAny = false;
  let pointerId: number | null = null;
  let redrawQueued = false;
  let cssWidth = 1;
  let cssHeight = 1;
  let dpr = 1;

  const card = document.createElement("figure");
  card.className = "sketch-card editing";
  card.contentEditable = "false";
  card.innerHTML = `
    <div class="sketch-canvas-wrap">
      <canvas class="sketch-canvas" tabindex="0" aria-label="${t("sketchCanvas")}"></canvas>
      <div class="sketch-empty-hint">${t("sketchHint")}</div>
      <div class="sketch-card-actions">
        <button type="button" class="editor-image-action danger" data-sketch-delete aria-label="${t("sketchDelete")}" title="${t("sketchDelete")}">×</button>
      </div>
    </div>
    <div class="sketch-palette">
      <div class="sketch-colors" role="group" aria-label="${t("sketchColors")}">
        ${COLORS.map(
          (color) => `
          <button type="button" class="sketch-color${color.id === selectedColor ? " selected" : ""}" data-color="${color.id}" aria-label="${t(color.label)}" aria-pressed="${color.id === selectedColor}" title="${t(color.label)}" style="--swatch: var(${color.varName})"></button>`,
        ).join("")}
      </div>
      <span class="sketch-sep" aria-hidden="true"></span>
      <div class="sketch-widths" role="group" aria-label="${t("sketchWidths")}">
        ${WIDTHS.map(
          (item) => `
          <button type="button" class="sketch-width${item.w === selectedWidth ? " selected" : ""}" data-width="${item.w}" aria-label="${item.w} px" aria-pressed="${item.w === selectedWidth}" title="${item.w} px">
            <span style="width:${item.w}px;height:${item.w}px"></span>
          </button>`,
        ).join("")}
      </div>
      <span class="sketch-sep" aria-hidden="true"></span>
      <button type="button" class="sketch-tool" data-tool="eraser" aria-label="${t("sketchEraser")}" aria-pressed="false" title="${t("sketchEraser")}">${ERASER_ICON}</button>
      <button type="button" class="sketch-tool" data-action="undo" aria-label="${t("sketchUndo")}" title="${t("sketchUndo")}">${UNDO_ICON}</button>
      <button type="button" class="sketch-tool" data-action="clear" aria-label="${t("sketchClear")}" title="${t("sketchClear")}">${CLEAR_ICON}</button>
      <span class="sketch-spacer"></span>
      <button type="button" class="sketch-done" data-action="done">${t("sketchDone")}</button>
    </div>
  `;

  const wrap = card.querySelector<HTMLElement>(".sketch-canvas-wrap")!;
  const canvas = card.querySelector<HTMLCanvasElement>(".sketch-canvas")!;
  const emptyHint = card.querySelector<HTMLElement>(".sketch-empty-hint")!;
  const ctx = canvas.getContext("2d")!;
  const deleteButton = card.querySelector<HTMLButtonElement>("[data-sketch-delete]")!;
  const eraserButton = card.querySelector<HTMLButtonElement>('[data-tool="eraser"]')!;
  const colorButtons = Array.from(
    card.querySelectorAll<HTMLButtonElement>(".sketch-color"),
  );
  const widthButtons = Array.from(
    card.querySelectorAll<HTMLButtonElement>(".sketch-width"),
  );

  const snapshot = (): string => JSON.stringify(data);
  const pushHistory = (): void => {
    history.push(snapshot());
    if (history.length > 80) history.shift();
  };
  const refreshEmpty = (): void => {
    emptyHint.classList.toggle("hidden", data.s.length > 0 || Boolean(drawing));
  };

  const pressureFactor = (pressure: number): number => {
    const value = pressure > 0 ? pressure / 100 : 0.5;
    return 0.55 + value * 0.85;
  };

  const redraw = (): void => {
    redrawQueued = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    const sx = cssWidth / SKETCH_W;
    const sy = cssHeight / SKETCH_H;
    const drawStroke = (stroke: SketchStroke): void => {
      const count = stroke.p.length / 3;
      if (count === 0) return;
      const px = (index: number) => stroke.p[index * 3] * sx;
      const py = (index: number) => stroke.p[index * 3 + 1] * sy;
      const pp = (index: number) => stroke.p[index * 3 + 2];
      const base = stroke.w * (stroke.w === 8 ? 1 : 1);
      ctx.save();
      ctx.globalAlpha = stroke.o;
      ctx.strokeStyle = colorValue(stroke.c);
      ctx.fillStyle = colorValue(stroke.c);
      ctx.lineCap = stroke.w === 8 ? "round" : "round";
      ctx.lineJoin = "round";
      if (count === 1) {
        const radius = (base * pressureFactor(pp(0))) / 2;
        ctx.beginPath();
        ctx.arc(px(0), py(0), Math.max(0.6, radius), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }
      if (count === 2) {
        ctx.beginPath();
        ctx.lineWidth = base * pressureFactor((pp(0) + pp(1)) / 2);
        ctx.moveTo(px(0), py(0));
        ctx.lineTo(px(1), py(1));
        ctx.stroke();
        ctx.restore();
        return;
      }
      let prevX = px(0);
      let prevY = py(0);
      for (let i = 1; i < count - 1; i += 1) {
        const [mx, my] = mid(px(i), py(i), px(i + 1), py(i + 1));
        ctx.beginPath();
        ctx.moveTo(prevX, prevY);
        ctx.lineWidth = base * pressureFactor(pp(i));
        ctx.quadraticCurveTo(px(i), py(i), mx, my);
        ctx.stroke();
        prevX = mx;
        prevY = my;
      }
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.lineWidth = base * pressureFactor(pp(count - 1));
      ctx.lineTo(px(count - 1), py(count - 1));
      ctx.stroke();
      ctx.restore();
    };
    for (const stroke of data.s) drawStroke(stroke);
    if (drawing) drawStroke(drawing);
    refreshEmpty();
  };

  const scheduleRedraw = (): void => {
    if (redrawQueued) return;
    redrawQueued = true;
    requestAnimationFrame(redraw);
  };

  const resize = (): void => {
    const rect = canvas.getBoundingClientRect();
    cssWidth = Math.max(1, rect.width);
    cssHeight = Math.max(1, rect.height);
    dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    redraw();
  };

  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas);

  const pointFromEvent = (event: PointerEvent): [number, number, number] => {
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(SKETCH_W, Math.round(((event.clientX - rect.left) / Math.max(1, rect.width)) * SKETCH_W)),
    );
    const y = Math.max(
      0,
      Math.min(SKETCH_H, Math.round(((event.clientY - rect.top) / Math.max(1, rect.height)) * SKETCH_H)),
    );
    const rawPressure = event.pressure > 0 ? event.pressure : 0.5;
    const pressure = Math.max(1, Math.min(100, Math.round(rawPressure * 100)));
    return [x, y, pressure];
  };

  const appendPoint = (stroke: SketchStroke, point: [number, number, number]): void => {
    const count = stroke.p.length / 3;
    if (count > 0) {
      const lastX = stroke.p[(count - 1) * 3];
      const lastY = stroke.p[(count - 1) * 3 + 1];
      const distance = Math.hypot(point[0] - lastX, point[1] - lastY);
      if (distance < 4) return;
    }
    stroke.p.push(point[0], point[1], point[2]);
  };

  const eraseAt = (x: number, y: number): boolean => {
    const threshold = 22;
    const distanceToSegment = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
    ): number => {
      const dx = bx - ax;
      const dy = by - ay;
      const lengthSq = dx * dx + dy * dy;
      let t = lengthSq === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / lengthSq;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
    };
    let changed = false;
    for (let index = data.s.length - 1; index >= 0; index -= 1) {
      const stroke = data.s[index];
      const count = stroke.p.length / 3;
      let hit = false;
      for (let i = 0; i < count; i += 1) {
        const ax = stroke.p[i * 3];
        const ay = stroke.p[i * 3 + 1];
        const bx = i + 1 < count ? stroke.p[(i + 1) * 3] : ax;
        const by = i + 1 < count ? stroke.p[(i + 1) * 3 + 1] : ay;
        if (distanceToSegment(ax, ay, bx, by) <= threshold + stroke.w / 2) {
          hit = true;
          break;
        }
      }
      if (hit) {
        data.s.splice(index, 1);
        changed = true;
      }
    }
    return changed;
  };

  const finishGesture = (event: PointerEvent): void => {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    if (pointerId !== null) {
      try {
        canvas.releasePointerCapture(pointerId);
      } catch {
        // Capture may already be released by the browser.
      }
    }
    pointerId = null;
    if (drawing) {
      if (drawing.p.length > 0) {
        data.s.push(drawing);
        onChange();
      } else {
        history.pop();
      }
      drawing = null;
    } else if (erasing) {
      if (erasedAny) onChange();
      else history.pop();
    }
    erasing = false;
    erasedAny = false;
    scheduleRedraw();
  };

  const onChange = (): void => {
    options.onChange(cloneSketch(data));
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    card.classList.add("drawing");
    pointerId = event.pointerId;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional for the drawing to work.
    }
    const point = pointFromEvent(event);
    if (eraser) {
      erasing = true;
      erasedAny = false;
      pushHistory();
      erasedAny = eraseAt(point[0], point[1]) || erasedAny;
      scheduleRedraw();
      return;
    }
    pushHistory();
    const width = WIDTHS.find((item) => item.w === selectedWidth) ?? WIDTHS[0];
    drawing = {
      c: selectedColor,
      w: width.w,
      o: width.o,
      p: [],
    };
    appendPoint(drawing, point);
    scheduleRedraw();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (pointerId !== event.pointerId) return;
    event.preventDefault();
    const coalesced =
      typeof event.getCoalescedEvents === "function"
        ? event.getCoalescedEvents()
        : [];
    const events = coalesced.length > 0 && drawing ? coalesced : [event];
    for (const entry of events) {
      const point = pointFromEvent(entry as PointerEvent);
      if (drawing) appendPoint(drawing, point);
      else if (erasing) {
        erasedAny = eraseAt(point[0], point[1]) || erasedAny;
      }
    }
    scheduleRedraw();
  });

  canvas.addEventListener("pointerup", finishGesture);
  canvas.addEventListener("pointercancel", finishGesture);
  canvas.addEventListener("lostpointercapture", (event) => {
    if (pointerId === event.pointerId) finishGesture(event);
  });
  canvas.addEventListener("pointerleave", () => {
    // Captured pointers keep delivering moves; this only clears hover state.
    card.classList.remove("hovering");
  });
  canvas.addEventListener("pointerenter", () => card.classList.add("hovering"));

  card.addEventListener("pointerdown", (event) => {
    if (event.target === canvas) return;
    // Keep clicks on palette buttons from moving the editor caret.
    if ((event.target as HTMLElement).closest("button")) event.preventDefault();
  });

  card.addEventListener("keydown", (event) => {
    event.stopPropagation();
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      undo();
    }
  });

  const undo = (): void => {
    const previous = history.pop();
    if (!previous) return;
    const restored = JSON.parse(previous) as SketchData;
    data.s = restored.s;
    drawing = null;
    erasing = false;
    onChange();
    scheduleRedraw();
  };

  const clear = (): void => {
    if (data.s.length === 0) return;
    pushHistory();
    data.s = [];
    onChange();
    scheduleRedraw();
  };

  colorButtons.forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      selectedColor = button.dataset.color ?? "mono";
      eraser = false;
      eraserButton.classList.remove("active");
      eraserButton.setAttribute("aria-pressed", "false");
      card.classList.remove("erasing");
      for (const item of colorButtons) {
        const selected = item.dataset.color === selectedColor;
        item.classList.toggle("selected", selected);
        item.setAttribute("aria-pressed", String(selected));
      }
    });
  });

  widthButtons.forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      selectedWidth = Number(button.dataset.width) || 2;
      for (const item of widthButtons) {
        const selected = Number(item.dataset.width) === selectedWidth;
        item.classList.toggle("selected", selected);
        item.setAttribute("aria-pressed", String(selected));
      }
    });
  });

  eraserButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    eraser = !eraser;
    card.classList.toggle("erasing", eraser);
    eraserButton.classList.toggle("active", eraser);
    eraserButton.setAttribute("aria-pressed", String(eraser));
  });

  card.querySelector('[data-action="undo"]')?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    undo();
  });
  card.querySelector('[data-action="clear"]')?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    clear();
  });
  card.querySelector('[data-action="done"]')?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    options.onDone(cloneSketch(data));
  });
  deleteButton.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  deleteButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    options.onDelete();
  });

  wrap.addEventListener("mousedown", (event) => {
    if (event.target === wrap) {
      event.preventDefault();
      canvas.focus({ preventScroll: true });
    }
  });

  requestAnimationFrame(() => {
    resize();
    canvas.focus({ preventScroll: true });
  });

  return card;
}
