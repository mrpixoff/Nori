import { api } from "./api";
import { t } from "./i18n";
import type { MessageKey } from "./i18n";
import type { SaveResult } from "./types";

export const BOARD_MARKER = "<!-- nori-board:v1 -->";

export function isBoardContent(content: string): boolean {
  return content
    .split("\n")
    .slice(0, 4)
    .some((line) => line.trim() === BOARD_MARKER);
}

export function createEmptyBoard(title: string): string {
  const doc: BoardDoc = {
    version: 1,
    nodes: [],
    camera: { x: -520, y: -360, scale: 1 },
    grid: true,
  };
  return `# ${title}\n${BOARD_MARKER}\n${JSON.stringify(doc)}\n`;
}

type Tool =
  | "select"
  | "pen"
  | "marker"
  | "rect"
  | "ellipse"
  | "arrow"
  | "text"
  | "eraser";

interface Camera {
  x: number;
  y: number;
  scale: number;
}

interface StrokeNode {
  id: string;
  type: "stroke";
  tool: "pen" | "marker";
  color: string;
  width: number;
  points: number[];
}

interface ShapeNode {
  id: string;
  type: "shape";
  shape: "rect" | "ellipse" | "arrow";
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  width: number;
}

interface TextNode {
  id: string;
  type: "text";
  x: number;
  y: number;
  w: number;
  text: string;
  size: number;
}

interface ImageNode {
  id: string;
  type: "image";
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
}

type BoardNode = StrokeNode | ShapeNode | TextNode | ImageNode;

interface BoardDoc {
  version: number;
  nodes: BoardNode[];
  camera?: Camera;
  grid?: boolean;
}

interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Interaction =
  | {
      kind: "pan";
      startX: number;
      startY: number;
      camX: number;
      camY: number;
    }
  | { kind: "stroke"; node: StrokeNode }
  | {
      kind: "shape";
      node: ShapeNode;
      startX: number;
      startY: number;
    }
  | {
      kind: "move";
      id: string;
      startX: number;
      startY: number;
      orig: BoardNode;
    }
  | {
      kind: "resize";
      id: string;
      anchorX: number;
      anchorY: number;
      orig: BoardNode;
    }
  | { kind: "erase" };

export interface BoardOptions {
  assetUrl: (relative: string) => string;
  save: (name: string, content: string) => Promise<SaveResult>;
  onSaveState: (state: "saving" | "saved" | "error") => void;
  onChange: () => void;
  onSaved: (name: string) => void;
  showToast: (message: string, tone?: "info" | "success" | "danger", duration?: number) => void;
}

const BOARD_COLORS: Array<{ id: string; value: string; label: string }> = [
  { id: "adaptive", value: "adaptive", label: "Adaptive" },
  { id: "blue", value: "#3b82f6", label: "Blue" },
  { id: "emerald", value: "#10b981", label: "Emerald" },
  { id: "amber", value: "#f59e0b", label: "Amber" },
  { id: "coral", value: "#f04438", label: "Coral" },
  { id: "violet", value: "#8b5cf6", label: "Violet" },
];

const ICONS: Record<string, string> = {
  select:
    '<path d="M4 2.4 12.2 8l-3.6.7-1.5 3.6Z"/>',
  pen: '<path d="m10.6 2.3 3.1 3.1-8.1 8.1-3.7.7.7-3.7Z"/><path d="m9 4 3 3"/>',
  marker:
    '<path d="m9.8 2.6 3.6 3.6-5.9 5.9H3.9v-3.6z"/><path d="M2.4 13.7h11.2"/>',
  rect: '<rect x="2.6" y="3.4" width="10.8" height="9.2" rx="1.4"/>',
  ellipse: '<circle cx="8" cy="8" r="5.4"/>',
  arrow: '<path d="M3 12.6 12.6 3.4"/><path d="M7.4 3.4h5.2v5.2"/>',
  text: '<path d="M3.2 3.6h9.6M8 3.6v9M5.8 12.6h4.4"/>',
  insert:
    '<rect x="2.2" y="3" width="11.6" height="10" rx="1.6"/><circle cx="5.6" cy="6.2" r="1.1"/><path d="m3.2 11.2 3-2.7 2.2 2 1.7-1.4 2.8 2.4"/>',
  eraser:
    '<path d="m9.4 2.8 3.8 3.8-5.6 5.6-3.8-3.8Z"/><path d="M4.4 9.4 8 13h4.6"/>',
  undo: '<path d="M5.6 3.4 2.8 6.2l2.8 2.8"/><path d="M2.8 6.2h6a4 4 0 0 1 0 8H6.4"/>',
  redo: '<path d="m10.4 3.4 2.8 2.8-2.8 2.8"/><path d="M13.2 6.2h-6a4 4 0 0 0 0 8h2.4"/>',
  export:
    '<path d="M8 2.4v7.4"/><path d="m5.2 6.8 2.8 3 2.8-3"/><path d="M2.8 11.2v1.4c0 .6.5 1 1 1h8.4c.5 0 1-.4 1-1v-1.4"/>',
  fit: '<path d="M2.4 6V2.8c0-.2.2-.4.4-.4H6M10 2.4h3.2c.2 0 .4.2.4.4V6M13.6 10v3.2c0 .2-.2.4-.4.4H10M6 13.6H2.8c-.2 0-.4-.2-.4-.4V10"/>',
  grid: '<circle cx="4" cy="4" r=".8" fill="currentColor" stroke="none"/><circle cx="8" cy="4" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="4" r=".8" fill="currentColor" stroke="none"/><circle cx="4" cy="8" r=".8" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="8" r=".8" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r=".8" fill="currentColor" stroke="none"/><circle cx="8" cy="12" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r=".8" fill="currentColor" stroke="none"/>',
};

function svg(key: string): string {
  return `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[key] ?? ""}</svg>`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function uid(): string {
  return `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function nodeBounds(node: BoardNode, textHeight: (node: TextNode) => number): Bounds {
  if (node.type === "stroke") {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < node.points.length; i += 2) {
      const x = node.points[i];
      const y = node.points[i + 1];
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
    const pad = node.width / 2;
    return {
      x: minX - pad,
      y: minY - pad,
      w: maxX - minX + pad * 2,
      h: maxY - minY + pad * 2,
    };
  }
  if (node.type === "shape") {
    const x = Math.min(node.x, node.x + node.w);
    const y = Math.min(node.y, node.y + node.h);
    const pad = node.width / 2;
    return {
      x: x - pad,
      y: y - pad,
      w: Math.abs(node.w) + pad * 2,
      h: Math.abs(node.h) + pad * 2,
    };
  }
  if (node.type === "text") {
    return { x: node.x, y: node.y, w: node.w, h: textHeight(node) };
  }
  return { x: node.x, y: node.y, w: node.w, h: node.h };
}

export class BoardView {
  readonly root: HTMLElement;

  private readonly options: BoardOptions;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly zoomValue: HTMLButtonElement;
  private readonly toolbar: HTMLElement;
  private readonly fileInput: HTMLInputElement;

  private active = false;
  private name = "";
  private title = "";
  private nodes: BoardNode[] = [];
  private camera: Camera = { x: -520, y: -360, scale: 1 };
  private grid = true;
  private selectedId: string | null = null;
  private tool: Tool = "select";
  private color = "adaptive";
  private strokeWidth = 3;
  private spaceDown = false;
  private interaction: Interaction | null = null;

  private width = 0;
  private height = 0;
  private dpr = window.devicePixelRatio || 1;

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private images = new Map<string, HTMLImageElement>();

  private textInput: HTMLTextAreaElement | null = null;
  private textPoint: { x: number; y: number } | null = null;

  private saveTimer: number | undefined;
  private savingPromise: Promise<void> | null = null;
  private queuedSave = false;
  private dirty = false;
  private dirtyNotified = false;
  private lastSaved = "";
  private openEpoch = 0;

  private cameraFrame = 0;
  private resizeObserver: ResizeObserver;
  private themeObserver: MutationObserver;

  constructor(container: HTMLElement, options: BoardOptions) {
    this.options = options;
    this.root = document.createElement("div");
    this.root.className = "board-view";
    this.root.tabIndex = 0;
    this.root.innerHTML = `
      <canvas class="board-canvas"></canvas>
      <div class="board-zoom" role="group" aria-label="${t("boardFit")}">
        <button type="button" class="board-zoom-btn" data-zoom="out" aria-label="Zoom out">−</button>
        <button type="button" class="board-zoom-value" data-zoom="reset" title="${t("boardZoomReset")}">100%</button>
        <button type="button" class="board-zoom-btn" data-zoom="in" aria-label="Zoom in">+</button>
        <span class="board-tool-sep" aria-hidden="true"></span>
        <button type="button" class="board-fit-btn" data-zoom="fit" title="${t("boardFit")}">${svg("fit")}<span>${t("boardFit")}</span></button>
      </div>
      <div class="board-toolbar" role="toolbar" aria-label="${t("boardSelect")}">
        <div class="board-tool-group">
          ${(
            [
              ["select", "boardSelect"],
              ["pen", "boardPen"],
              ["marker", "boardMarker"],
              ["rect", "boardRect"],
              ["ellipse", "boardEllipse"],
              ["arrow", "boardArrow"],
              ["text", "boardText"],
              ["eraser", "boardEraser"],
            ] as Array<[Tool, string]>
          )
            .map(
              ([tool, key]) =>
                `<button type="button" class="board-tool${tool === "select" ? " active" : ""}" data-tool="${tool}" title="${t(key as MessageKey)}" aria-label="${t(key as MessageKey)}">${svg(tool)}</button>`,
            )
            .join("")}
        </div>
        <span class="board-tool-sep" aria-hidden="true"></span>
        <div class="board-tool-group board-colors" role="group" aria-label="${t("boardColor")}">
          ${BOARD_COLORS.map(
            (color) =>
              `<button type="button" class="board-color${color.id === "adaptive" ? " adaptive active" : ""}" data-board-color="${color.id}" style="--swatch:${color.value === "adaptive" ? "var(--text)" : color.value}" title="${color.label}" aria-label="${color.label}"></button>`,
          ).join("")}
        </div>
        <label class="board-width" title="${t("boardStrokeWidth")}">
          <input type="range" min="1" max="14" step="1" value="3" aria-label="${t("boardStrokeWidth")}" />
          <span class="board-width-value">3</span>
        </label>
        <span class="board-tool-sep" aria-hidden="true"></span>
        <div class="board-tool-group">
          <button type="button" class="board-tool" data-action="undo" title="${t("boardUndo")} ⌘Z" aria-label="${t("boardUndo")}">${svg("undo")}</button>
          <button type="button" class="board-tool" data-action="redo" title="${t("boardRedo")} ⇧⌘Z" aria-label="${t("boardRedo")}">${svg("redo")}</button>
          <label class="board-tool board-tool-wide board-insert-tool" title="${t("boardInsert")}" aria-label="${t("boardInsert")}">
            ${svg("insert")}<span>${t("boardInsert")}</span>
            <input type="file" class="board-file-input" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" multiple aria-label="${t("boardInsert")}" />
          </label>
          <button type="button" class="board-tool board-tool-wide" data-action="export" title="${t("boardExport")}" aria-label="${t("boardExport")}">${svg("export")}<span>${t("boardExport")}</span></button>
        </div>
      </div>
    `;
    container.append(this.root);

    this.canvas = this.root.querySelector<HTMLCanvasElement>(".board-canvas")!;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable");
    this.ctx = ctx;
    this.zoomValue = this.root.querySelector<HTMLButtonElement>(".board-zoom-value")!;
    this.toolbar = this.root.querySelector<HTMLElement>(".board-toolbar")!;
    this.fileInput = this.root.querySelector<HTMLInputElement>(".board-file-input")!;

    this.fileInput.addEventListener("change", () => {
      const files = Array.from(this.fileInput.files ?? []);
      if (files.length > 0) void this.addBrowserFiles(files);
    });
    this.toolbar.addEventListener("pointerdown", (event) => {
      if ((event.target as HTMLElement).closest(".board-file-input")) {
        event.stopPropagation();
        return;
      }
      event.stopPropagation();
    });

    this.bindCanvas();
    this.bindToolbar();
    this.bindKeyboard();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.root);
    this.themeObserver = new MutationObserver(() => this.render());
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-shade"],
    });
  }

  // ── Public API ─────────────────────────────────────────────────────────

  open(name: string, content: string): void {
    const lines = content.split("\n");
    const heading = lines.find((line) => line.startsWith("# "));
    const title = heading ? heading.slice(2).trim() : name.replace(/\.md$/i, "");
    const markerIndex = lines.findIndex((line) => line.trim() === BOARD_MARKER);
    if (markerIndex === -1) {
      throw new Error(t("boardLoadFailed"));
    }
    const payload = lines.slice(markerIndex + 1).join("\n").trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      throw new Error(t("boardLoadFailed"));
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(t("boardLoadFailed"));
    }
    const doc = parsed as Partial<BoardDoc>;
    if (!Array.isArray(doc.nodes)) {
      throw new Error(t("boardLoadFailed"));
    }
    const validNode = (node: unknown): node is BoardNode => {
      if (!node || typeof node !== "object") return false;
      const value = node as { id?: unknown; type?: unknown };
      return (
        typeof value.id === "string" &&
        (value.type === "stroke" ||
          value.type === "shape" ||
          value.type === "text" ||
          value.type === "image")
      );
    };
    if (!doc.nodes.every(validNode)) {
      throw new Error(t("boardLoadFailed"));
    }
    const camera =
      doc.camera &&
      Number.isFinite(doc.camera.x) &&
      Number.isFinite(doc.camera.y) &&
      Number.isFinite(doc.camera.scale)
        ? {
            x: doc.camera.x,
            y: doc.camera.y,
            scale: clamp(doc.camera.scale, 0.25, 3),
          }
        : { x: -520, y: -360, scale: 1 };
    const grid = typeof doc.grid === "boolean" ? doc.grid : true;

    this.openEpoch += 1;
    this.active = true;
    this.name = name;
    this.cancelCameraAnimation();
    this.nodes = doc.nodes;
    this.camera = camera;
    this.grid = grid;
    this.selectedId = null;
    this.interaction = null;
    this.closeTextInput(false);
    this.clearSaveTimer();
    this.undoStack = [];
    this.redoStack = [];
    this.lastSaved = content;
    this.dirty = false;
    this.dirtyNotified = false;
    this.savingPromise = null;
    this.queuedSave = false;
    this.title = title;
    this.syncGridToggle();
    this.setActiveTool("select");
    this.root.classList.add("visible");
    this.resize();
    // Preload referenced images.
    for (const node of this.nodes) {
      if (node.type === "image") this.ensureImage(node.src);
    }
    this.render();
    window.requestAnimationFrame(() => {
      this.resize();
      this.render();
    });
  }

  close(): void {
    this.active = false;
    this.cancelCameraAnimation();
    this.closeTextInput(false);
    this.interaction = null;
    this.spaceDown = false;
    this.root.classList.remove("visible");
  }

  focus(): void {
    this.root.focus({ preventScroll: true });
  }

  isDirty(): boolean {
    return this.dirty;
  }

  get activeBoard(): boolean {
    return this.active;
  }

  async flush(): Promise<void> {
    this.clearSaveTimer();
    while (true) {
      if (this.savingPromise) {
        await this.savingPromise;
        this.clearSaveTimer();
        continue;
      }
      this.clearSaveTimer();
      if (this.dirty) {
        await this.saveNow();
        this.clearSaveTimer();
        continue;
      }
      return;
    }
  }

  /**
   * Cancel a pending board autosave and wait for an in-flight write. Used
   * right before moving the board file to Trash so the deleted note cannot be
   * recreated by a timer that fired during confirmation.
   */
  async settleForDelete(): Promise<void> {
    this.clearSaveTimer();
    this.queuedSave = false;
    while (this.savingPromise) {
      const pending = this.savingPromise;
      await pending.catch(() => undefined);
      this.clearSaveTimer();
      this.queuedSave = false;
    }
    this.dirty = false;
  }

  async importDroppedFiles(paths: string[]): Promise<void> {
    if (!this.active) return;
    await this.addPaths(paths);
  }

  // ── Saving ─────────────────────────────────────────────────────────────

  private serialize(): string {
    const doc: BoardDoc = {
      version: 1,
      nodes: this.nodes,
      camera: this.camera,
      grid: this.grid,
    };
    return `# ${this.title}\n${BOARD_MARKER}\n${JSON.stringify(doc)}\n`;
  }

  private markDirty(): void {
    this.dirty = true;
    if (!this.dirtyNotified) {
      this.dirtyNotified = true;
      this.options.onChange();
    }
    this.scheduleSave();
  }

  private scheduleSave(): void {
    this.clearSaveTimer();
    this.options.onSaveState("saving");
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = undefined;
      void this.saveNow().catch(() => undefined);
    }, 450);
  }

  private clearSaveTimer(): void {
    if (this.saveTimer !== undefined) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
  }

  private saveNow(): Promise<void> {
    if (!this.active || !this.name) return Promise.resolve();
    if (this.savingPromise) {
      this.queuedSave = true;
      const current = this.savingPromise;
      return current.catch(() => undefined).then(() => {
        if (this.queuedSave && this.active && this.dirty) {
          this.queuedSave = false;
          return this.saveNow();
        }
        return Promise.resolve();
      });
    }
    const content = this.serialize();
    if (content === this.lastSaved) {
      this.dirty = false;
      this.options.onSaveState("saved");
      return Promise.resolve();
    }
    const epoch = this.openEpoch;
    const snapshotName = this.name;
    const saving = (async () => {
      try {
        const result = await this.options.save(snapshotName, content);
        if (epoch !== this.openEpoch || !this.active) return;
        if (result.name !== this.name && this.name === snapshotName) {
          this.name = result.name;
        }
        this.lastSaved = content;
        this.dirty = this.serialize() !== content;
        if (!this.dirty) this.dirtyNotified = false;
        this.options.onSaveState("saved");
        this.options.onSaved(this.name);
      } catch (error) {
        if (epoch === this.openEpoch && this.active) {
          this.options.onSaveState("error");
          this.options.showToast(String(error), "danger");
        }
        throw error;
      } finally {
        this.savingPromise = null;
        if (this.queuedSave) {
          this.queuedSave = false;
          if (this.active && this.dirty) this.scheduleSave();
        }
      }
    })();
    this.savingPromise = saving;
    return saving;
  }

  // ── History ────────────────────────────────────────────────────────────

  private pushHistory(): void {
    this.undoStack.push(JSON.stringify(this.nodes));
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = [];
  }

  private undo(): void {
    const entry = this.undoStack.pop();
    if (!entry) return;
    this.redoStack.push(JSON.stringify(this.nodes));
    this.nodes = JSON.parse(entry) as BoardNode[];
    this.selectedId = null;
    this.markDirty();
    this.render();
  }

  private redo(): void {
    const entry = this.redoStack.pop();
    if (!entry) return;
    this.undoStack.push(JSON.stringify(this.nodes));
    this.nodes = JSON.parse(entry) as BoardNode[];
    this.selectedId = null;
    this.markDirty();
    this.render();
  }

  // ── Canvas / coordinates ───────────────────────────────────────────────

  private resize(): void {
    if (!this.active) return;
    const rect = this.root.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width));
    this.height = Math.max(1, Math.round(rect.height));
    this.dpr = window.devicePixelRatio || 1;
    const backingW = Math.round(this.width * this.dpr);
    const backingH = Math.round(this.height * this.dpr);
    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }
    this.render();
  }

  private screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: this.camera.x + sx / this.camera.scale,
      y: this.camera.y + sy / this.camera.scale,
    };
  }

  private resolveColor(color: string): string {
    if (color !== "adaptive") return color;
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue("--text")
      .trim();
    return value || (document.documentElement.dataset.theme === "light" ? "#18181b" : "#e6e8ee");
  }

  private cssVar(name: string, fallback: string): string {
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
    return value || fallback;
  }

  private setCanvasCursor(): void {
    let cursor = "crosshair";
    if (this.interaction?.kind === "pan") cursor = "grabbing";
    else if (this.spaceDown) cursor = "grab";
    else if (this.tool === "select") cursor = "default";
    else if (this.tool === "text") cursor = "text";
    this.canvas.style.cursor = cursor;
  }

  // ── Drawing ────────────────────────────────────────────────────────────

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  private layoutText(
    ctx: CanvasRenderingContext2D,
    node: TextNode,
    scale: number,
  ): { lines: string[]; height: number; fontSize: number; pad: number; lineHeight: number } {
    const fontSize = Math.max(4, node.size * scale);
    const pad = 12 * scale;
    const lineHeight = fontSize * 1.4;
    ctx.save();
    ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
    const maxWidth = Math.max(fontSize * 2, node.w * scale - pad * 2);
    const lines: string[] = [];
    for (const paragraph of node.text.split("\n")) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        lines.push("");
        continue;
      }
      let current = words[0];
      for (let i = 1; i < words.length; i += 1) {
        const candidate = `${current} ${words[i]}`;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
        } else {
          lines.push(current);
          current = words[i];
        }
      }
      lines.push(current);
    }
    ctx.restore();
    const height = Math.max(lineHeight + pad * 2, lines.length * lineHeight + pad * 2);
    return { lines, height, fontSize, pad, lineHeight };
  }

  private textHeight(node: TextNode): number {
    return this.layoutText(this.ctx, node, 1).height;
  }

  private ensureImage(src: string): HTMLImageElement {
    let img = this.images.get(src);
    if (img) return img;
    img = new Image();
    img.decoding = "async";
    img.addEventListener("load", () => {
      if (this.active) this.render();
    });
    img.src = this.options.assetUrl(src);
    this.images.set(src, img);
    return img;
  }

  private loadImage(src: string): Promise<HTMLImageElement | null> {
    const img = this.ensureImage(src);
    if (img.complete && img.naturalWidth > 0) return Promise.resolve(img);
    return new Promise((resolve) => {
      const onLoad = (): void => {
        img.removeEventListener("error", onError);
        resolve(img);
      };
      const onError = (): void => {
        img.removeEventListener("load", onLoad);
        resolve(null);
      };
      img.addEventListener("load", onLoad, { once: true });
      img.addEventListener("error", onError, { once: true });
    });
  }

  private drawGrid(ctx: CanvasRenderingContext2D, cam: Camera, width: number, height: number): void {
    let worldStep = 28;
    while (worldStep * cam.scale < 18) worldStep *= 2;
    while (worldStep * cam.scale > 48) worldStep /= 2;
    const step = worldStep * cam.scale;
    const startX = Math.ceil(cam.x / worldStep) * worldStep;
    const startY = Math.ceil(cam.y / worldStep) * worldStep;
    const offsetX = (startX - cam.x) * cam.scale;
    const offsetY = (startY - cam.y) * cam.scale;
    const color = this.cssVar("--text-faint", "#565d70");
    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = document.documentElement.dataset.theme === "light" ? 0.35 : 0.4;
    for (let sy = offsetY; sy < height; sy += step) {
      for (let sx = offsetX; sx < width; sx += step) {
        ctx.beginPath();
        ctx.arc(sx, sy, 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawNode(
    ctx: CanvasRenderingContext2D,
    cam: Camera,
    node: BoardNode,
  ): void {
    const scale = cam.scale;
    const tx = (x: number): number => (x - cam.x) * scale;
    const ty = (y: number): number => (y - cam.y) * scale;

    if (node.type === "stroke") {
      if (node.points.length < 2) return;
      ctx.save();
      const color = this.resolveColor(node.color);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.6, node.width * scale);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.globalAlpha = node.tool === "marker" ? 0.34 : 1;
      ctx.beginPath();
      const px = tx(node.points[0]);
      const py = ty(node.points[1]);
      ctx.moveTo(px, py);
      if (node.points.length === 2) {
        ctx.lineTo(px + 0.01, py + 0.01);
      } else {
        let prevX = px;
        let prevY = py;
        for (let i = 2; i + 1 < node.points.length; i += 2) {
          const x = tx(node.points[i]);
          const y = ty(node.points[i + 1]);
          const midX = (prevX + x) / 2;
          const midY = (prevY + y) / 2;
          ctx.quadraticCurveTo(prevX, prevY, midX, midY);
          prevX = x;
          prevY = y;
        }
        ctx.lineTo(prevX, prevY);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (node.type === "shape") {
      const x = Math.min(node.x, node.x + node.w);
      const y = Math.min(node.y, node.y + node.h);
      const w = Math.abs(node.w);
      const h = Math.abs(node.h);
      ctx.save();
      ctx.strokeStyle = this.resolveColor(node.color);
      ctx.lineWidth = Math.max(0.7, node.width * scale);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (node.shape === "rect") {
        this.roundRect(ctx, tx(x), ty(y), w * scale, h * scale, 6 * scale);
        ctx.stroke();
      } else if (node.shape === "ellipse") {
        ctx.beginPath();
        ctx.ellipse(
          tx(x + w / 2),
          ty(y + h / 2),
          Math.max(0.5, (w / 2) * scale),
          Math.max(0.5, (h / 2) * scale),
          0,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      } else {
        const x1 = tx(node.x);
        const y1 = ty(node.y);
        const x2 = tx(node.x + node.w);
        const y2 = ty(node.y + node.h);
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const head = Math.max(8, node.width * 3.4 * scale);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7));
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7));
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (node.type === "text") {
      const layout = this.layoutText(ctx, node, scale);
      const x = tx(node.x);
      const y = ty(node.y);
      const w = node.w * scale;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.22)";
      ctx.shadowBlur = 14 * scale;
      ctx.shadowOffsetY = 4 * scale;
      ctx.fillStyle = "#fff3c4";
      this.roundRect(ctx, x, y, w, layout.height, 10 * scale);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = "rgba(120, 92, 18, 0.28)";
      ctx.lineWidth = Math.max(1, 1.2 * scale);
      this.roundRect(ctx, x, y, w, layout.height, 10 * scale);
      ctx.stroke();
      ctx.fillStyle = "#24221c";
      ctx.font = `500 ${layout.fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
      ctx.textBaseline = "top";
      layout.lines.forEach((line, index) => {
        ctx.fillText(line, x + layout.pad, y + layout.pad + index * layout.lineHeight);
      });
      ctx.restore();
      return;
    }

    // Image / rendered PDF page.
    const img = this.images.get(node.src);
    const x = tx(node.x);
    const y = ty(node.y);
    const w = node.w * scale;
    const h = node.h * scale;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.24)";
    ctx.shadowBlur = 16 * scale;
    ctx.shadowOffsetY = 5 * scale;
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, x, y, w, h);
    } else {
      ctx.fillStyle =
        document.documentElement.dataset.theme === "light"
          ? "rgba(0,0,0,0.05)"
          : "rgba(255,255,255,0.06)";
      this.roundRect(ctx, x, y, w, h, 8 * scale);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = this.cssVar("--border", "#2a2e36");
      ctx.lineWidth = 1;
      this.roundRect(ctx, x, y, w, h, 8 * scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSelection(ctx: CanvasRenderingContext2D): void {
    if (!this.selectedId) return;
    const node = this.nodes.find((item) => item.id === this.selectedId);
    if (!node) {
      this.selectedId = null;
      return;
    }
    const bounds = nodeBounds(node, (n) => this.textHeight(n));
    const scale = this.camera.scale;
    const x = (bounds.x - this.camera.x) * scale;
    const y = (bounds.y - this.camera.y) * scale;
    const w = bounds.w * scale;
    const h = bounds.h * scale;
    const accent = this.cssVar("--accent", "#5e6ad2");
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
    ctx.setLineDash([]);
    if (node.type !== "stroke") {
      const handles = [
        [x - 3, y - 3],
        [x + w + 3, y - 3],
        [x + w + 3, y + h + 3],
        [x - 3, y + h + 3],
      ];
      const size = 9;
      const border = document.documentElement.dataset.theme === "light" ? "#ffffff" : "#141518";
      for (const [hx, hy] of handles) {
        ctx.fillStyle = border;
        ctx.fillRect(hx - size / 2, hy - size / 2, size, size);
        ctx.fillStyle = accent;
        ctx.fillRect(hx - size / 2 + 1.5, hy - size / 2 + 1.5, size - 3, size - 3);
      }
    }
    ctx.restore();
  }

  private drawScene(
    ctx: CanvasRenderingContext2D,
    cam: Camera,
    width: number,
    height: number,
    drawGrid: boolean,
    background?: string,
  ): void {
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);
    }
    const previousCam = this.camera;
    this.camera = cam;
    if (drawGrid && this.grid) this.drawGrid(ctx, cam, width, height);
    ctx.save();
    // Reuse drawNode which reads this.camera for color resolution only indirectly;
    // it takes cam explicitly, but resolveColor uses theme CSS vars.
    for (const node of this.nodes) {
      this.drawNode(ctx, cam, node);
    }
    ctx.restore();
    if (background === undefined) this.drawSelection(ctx);
    this.camera = previousCam;
    ctx.restore();
  }

  private render(): void {
    if (!this.active || this.width <= 0 || this.height <= 0) return;
    this.drawScene(this.ctx, this.camera, this.width, this.height, true);
    const pct = Math.round(this.camera.scale * 100);
    if (this.zoomValue.textContent !== `${pct}%`) {
      this.zoomValue.textContent = `${pct}%`;
    }
  }

  // ── Selection / hit testing ────────────────────────────────────────────

  private hitNode(wx: number, wy: number): BoardNode | null {
    for (let i = this.nodes.length - 1; i >= 0; i -= 1) {
      const node = this.nodes[i];
      if (node.type === "stroke") {
        const threshold = Math.max(6 / this.camera.scale, node.width / 2 + 3);
        for (let p = 0; p + 3 < node.points.length; p += 2) {
          if (
            pointSegmentDistance(
              wx,
              wy,
              node.points[p],
              node.points[p + 1],
              node.points[p + 2],
              node.points[p + 3],
            ) <= threshold
          ) {
            return node;
          }
        }
        if (node.points.length === 2) {
          const dx = wx - node.points[0];
          const dy = wy - node.points[1];
          if (Math.hypot(dx, dy) <= threshold) return node;
        }
        continue;
      }
      if (node.type === "shape" && node.shape === "arrow") {
        const threshold = Math.max(7 / this.camera.scale, node.width / 2 + 3);
        const dist = pointSegmentDistance(
          wx,
          wy,
          node.x,
          node.y,
          node.x + node.w,
          node.y + node.h,
        );
        if (dist <= threshold) return node;
        continue;
      }
      const b = nodeBounds(node, (n) => this.textHeight(n));
      const pad = 5 / this.camera.scale;
      if (
        wx >= b.x - pad &&
        wx <= b.x + b.w + pad &&
        wy >= b.y - pad &&
        wy <= b.y + b.h + pad
      ) {
        return node;
      }
    }
    return null;
  }

  private handleAt(sx: number, sy: number): boolean {
    if (!this.selectedId) return false;
    const node = this.nodes.find((item) => item.id === this.selectedId);
    if (!node || node.type === "stroke") return false;
    const b = nodeBounds(node, (n) => this.textHeight(n));
    const scale = this.camera.scale;
    const corners = [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x + b.w, b.y + b.h],
      [b.x, b.y + b.h],
    ];
    for (const [cx, cy] of corners) {
      const hx = (cx - this.camera.x) * scale;
      const hy = (cy - this.camera.y) * scale;
      if (Math.abs(sx - hx) <= 10 && Math.abs(sy - hy) <= 10) return true;
    }
    return false;
  }

  // ── Pointer interaction ────────────────────────────────────────────────

  private bindCanvas(): void {
    this.canvas.addEventListener("pointerdown", (event) => this.onPointerDown(event));
    this.canvas.addEventListener("pointermove", (event) => this.onPointerMove(event));
    this.canvas.addEventListener("pointerup", (event) => this.onPointerUp(event));
    this.canvas.addEventListener("pointercancel", (event) => this.onPointerUp(event));
    this.canvas.addEventListener(
      "wheel",
      (event) => {
        if (!this.active) return;
        event.preventDefault();
        if (event.ctrlKey) {
          const factor = Math.exp(-event.deltaY * 0.0028);
          this.zoomAt(factor, event.offsetX, event.offsetY);
        } else {
          this.cancelCameraAnimation();
          this.camera.x += event.deltaX / this.camera.scale;
          this.camera.y += event.deltaY / this.camera.scale;
          this.markDirty();
          this.render();
        }
      },
      { passive: false },
    );
    this.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.active) return;
    this.root.focus({ preventScroll: true });
    if (this.textInput) this.closeTextInput(true);
    const rect = this.canvas.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const world = this.screenToWorld(sx, sy);
    this.cancelCameraAnimation();

    if (event.button === 1 || (event.button === 0 && this.spaceDown)) {
      event.preventDefault();
      this.interaction = {
        kind: "pan",
        startX: event.clientX,
        startY: event.clientY,
        camX: this.camera.x,
        camY: this.camera.y,
      };
      this.canvas.setPointerCapture(event.pointerId);
      this.setCanvasCursor();
      return;
    }
    if (event.button !== 0) return;
    event.preventDefault();

    if (this.tool === "text") {
      this.openTextInput(world.x, world.y);
      return;
    }

    if (this.tool === "select") {
      if (this.handleAt(sx, sy) && this.selectedId) {
        const node = this.nodes.find((item) => item.id === this.selectedId);
        if (node && node.type !== "stroke") {
          const b = nodeBounds(node, (n) => this.textHeight(n));
          const corners = [
            [b.x + b.w, b.y + b.h], // tl handle -> anchor br
            [b.x, b.y + b.h], // tr -> bl
            [b.x, b.y], // br -> tl
            [b.x + b.w, b.y], // bl -> tr
          ];
          const dists = [
            [b.x, b.y],
            [b.x + b.w, b.y],
            [b.x + b.w, b.y + b.h],
            [b.x, b.y + b.h],
          ].map(([cx, cy], index) => ({
            index,
            d: Math.hypot(
              sx - (cx - this.camera.x) * this.camera.scale,
              sy - (cy - this.camera.y) * this.camera.scale,
            ),
          }));
          dists.sort((a, b2) => a.d - b2.d);
          const handle = dists[0].index;
          const anchor = corners[handle];
          this.pushHistory();
          this.interaction = {
            kind: "resize",
            id: node.id,
            anchorX: anchor[0],
            anchorY: anchor[1],
            orig: JSON.parse(JSON.stringify(node)) as BoardNode,
          };
          this.canvas.setPointerCapture(event.pointerId);
          this.render();
          return;
        }
      }
      const hit = this.hitNode(world.x, world.y);
      if (hit) {
        this.selectedId = hit.id;
        this.pushHistory();
        this.interaction = {
          kind: "move",
          id: hit.id,
          startX: world.x,
          startY: world.y,
          orig: JSON.parse(JSON.stringify(hit)) as BoardNode,
        };
        this.canvas.setPointerCapture(event.pointerId);
      } else {
        this.selectedId = null;
      }
      this.render();
      return;
    }

    if (this.tool === "eraser") {
      this.pushHistory();
      this.interaction = { kind: "erase" };
      this.canvas.setPointerCapture(event.pointerId);
      this.eraseAt(world.x, world.y);
      return;
    }

    if (this.tool === "pen" || this.tool === "marker") {
      this.pushHistory();
      const node: StrokeNode = {
        id: uid(),
        type: "stroke",
        tool: this.tool,
        color: this.color,
        width: this.strokeWidth * (this.tool === "marker" ? 2.6 : 1),
        points: [world.x, world.y],
      };
      this.nodes.push(node);
      this.selectedId = null;
      this.interaction = { kind: "stroke", node };
      this.canvas.setPointerCapture(event.pointerId);
      this.markDirty();
      this.render();
      return;
    }

    if (
      this.tool === "rect" ||
      this.tool === "ellipse" ||
      this.tool === "arrow"
    ) {
      this.pushHistory();
      const node: ShapeNode = {
        id: uid(),
        type: "shape",
        shape: this.tool,
        x: world.x,
        y: world.y,
        w: 0,
        h: 0,
        color: this.color,
        width: this.strokeWidth,
      };
      this.nodes.push(node);
      this.selectedId = null;
      this.interaction = {
        kind: "shape",
        node,
        startX: world.x,
        startY: world.y,
      };
      this.canvas.setPointerCapture(event.pointerId);
      this.markDirty();
      this.render();
    }
  }

  private onPointerMove(event: PointerEvent): void {
    const interaction = this.interaction;
    if (!interaction) return;
    if (interaction.kind === "pan") {
      const dx = (event.clientX - interaction.startX) / this.camera.scale;
      const dy = (event.clientY - interaction.startY) / this.camera.scale;
      this.camera.x = interaction.camX - dx;
      this.camera.y = interaction.camY - dy;
      this.markDirty();
      this.render();
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const world = this.screenToWorld(sx, sy);

    if (interaction.kind === "stroke") {
      const points = interaction.node.points;
      const lastX = points[points.length - 2];
      const lastY = points[points.length - 1];
      if (Math.hypot(world.x - lastX, world.y - lastY) > 1.2 / this.camera.scale) {
        points.push(world.x, world.y);
        this.markDirty();
        this.render();
      }
    } else if (interaction.kind === "shape") {
      const node = interaction.node;
      node.w = world.x - interaction.startX;
      node.h = world.y - interaction.startY;
      this.markDirty();
      this.render();
    } else if (interaction.kind === "move") {
      const node = this.nodes.find((item) => item.id === interaction.id);
      if (!node) return;
      const dx = world.x - interaction.startX;
      const dy = world.y - interaction.startY;
      const orig = interaction.orig;
      if (node.type === "stroke" && orig.type === "stroke") {
        node.points = orig.points.map((value, index) =>
          index % 2 === 0 ? value + dx : value + dy,
        );
      } else if (node.type !== "stroke" && orig.type !== "stroke") {
        node.x = orig.x + dx;
        node.y = orig.y + dy;
      }
      this.markDirty();
      this.render();
    } else if (interaction.kind === "resize") {
      const node = this.nodes.find((item) => item.id === interaction.id);
      if (!node || node.type === "stroke") return;
      const orig = interaction.orig;
      if (orig.type === "stroke") return;
      const ob = nodeBounds(orig, (n) => this.textHeight(n));
      const ax = interaction.anchorX;
      const ay = interaction.anchorY;
      if (node.type === "image" && orig.type === "image") {
        let w = Math.max(24, Math.abs(world.x - ax));
        let h = Math.max(24, Math.abs(world.y - ay));
        const scale = Math.max(w / orig.w, h / orig.h);
        w = Math.max(24, orig.w * scale);
        h = Math.max(24, orig.h * scale);
        node.w = w;
        node.h = h;
        node.x = world.x < ax ? ax - w : ax;
        node.y = world.y < ay ? ay - h : ay;
      } else if (node.type === "text") {
        const w = Math.max(80, Math.abs(world.x - ax));
        node.w = w;
        node.x = world.x < ax ? ax - w : ax;
      } else if (node.type === "shape") {
        const x = Math.min(world.x, ax);
        const y = Math.min(world.y, ay);
        const w = Math.max(4, Math.abs(world.x - ax));
        const h = Math.max(4, Math.abs(world.y - ay));
        node.x = x;
        node.y = y;
        node.w = w;
        node.h = h;
      }
      void ob;
      this.markDirty();
      this.render();
    } else if (interaction.kind === "erase") {
      this.eraseAt(world.x, world.y);
    }
  }

  private onPointerUp(event: PointerEvent): void {
    const interaction = this.interaction;
    if (!interaction) return;
    try {
      this.canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
    if (interaction.kind === "shape") {
      const node = interaction.node;
      if (Math.abs(node.w) < 4 && Math.abs(node.h) < 4) {
        this.nodes = this.nodes.filter((item) => item.id !== node.id);
      } else if (node.shape !== "arrow") {
        if (node.w < 0) {
          node.x += node.w;
          node.w = -node.w;
        }
        if (node.h < 0) {
          node.y += node.h;
          node.h = -node.h;
        }
      }
      this.markDirty();
    } else if (interaction.kind === "erase") {
      this.markDirty();
    }
    this.interaction = null;
    this.setCanvasCursor();
    this.render();
  }

  private eraseAt(wx: number, wy: number): void {
    const hit = this.hitNode(wx, wy);
    if (!hit) return;
    const before = this.nodes.length;
    this.nodes = this.nodes.filter((node) => node.id !== hit.id);
    if (this.nodes.length !== before) {
      if (this.selectedId === hit.id) this.selectedId = null;
      this.markDirty();
      this.render();
    }
  }

  // ── Text notes ─────────────────────────────────────────────────────────

  private openTextInput(wx: number, wy: number): void {
    this.closeTextInput(true);
    const scale = this.camera.scale;
    const textarea = document.createElement("textarea");
    textarea.className = "board-text-input";
    textarea.placeholder = t("boardTextPlaceholder");
    textarea.style.left = `${(wx - this.camera.x) * scale}px`;
    textarea.style.top = `${(wy - this.camera.y) * scale}px`;
    textarea.style.width = `${Math.max(140, 220 * scale)}px`;
    textarea.style.fontSize = `${Math.max(11, 16 * scale)}px`;
    textarea.rows = 2;
    this.root.append(textarea);
    this.textInput = textarea;
    this.textPoint = { x: wx, y: wy };
    textarea.focus();
    textarea.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        this.closeTextInput(false);
      } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        this.closeTextInput(true);
      }
    });
    textarea.addEventListener("blur", () => this.closeTextInput(true));
    const autoGrow = (): void => {
      textarea.style.height = "auto";
      textarea.style.height = `${Math.min(260, textarea.scrollHeight)}px`;
    };
    textarea.addEventListener("input", autoGrow);
    autoGrow();
  }

  private closeTextInput(commit: boolean): void {
    const textarea = this.textInput;
    const point = this.textPoint;
    this.textInput = null;
    this.textPoint = null;
    if (!textarea) return;
    const value = textarea.value.trim();
    textarea.remove();
    if (!commit || !value) return;
    const node: TextNode = {
      id: uid(),
      type: "text",
      x: point?.x ?? 0,
      y: point?.y ?? 0,
      w: 220,
      text: value,
      size: 16,
    };
    this.pushHistory();
    this.nodes.push(node);
    this.selectedId = node.id;
    this.markDirty();
    this.render();
  }

  // ── Assets / clipboard / PDF ───────────────────────────────────────────

  private async addPaths(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const rels: string[] = [];
    let failed = false;
    for (const path of paths) {
      const extension = path.split(".").pop()?.toLowerCase() ?? "";
      try {
        if (extension === "pdf") {
          const pages = await api.importBoardPdf(path);
          rels.push(...pages);
        } else if (["png", "jpg", "jpeg", "webp", "gif"].includes(extension)) {
          rels.push(await api.importBoardImage(path));
        } else {
          failed = true;
          this.options.showToast(t("boardImageUnsupported"), "danger");
        }
      } catch (error) {
        failed = true;
        this.options.showToast(String(error), "danger", 3200);
      }
    }
    if (rels.length > 0) {
      for (let index = 0; index < rels.length; index += 1) {
        await this.placeImage(rels[index], index, rels.length);
      }
      this.options.showToast(t("boardImageInserted"), "success");
    } else if (!failed) {
      this.options.showToast(t("boardImageUnsupported"), "danger");
    }
  }

  private async addBrowserFiles(files: File[]): Promise<void> {
    const rels: string[] = [];
    let failed = false;
    try {
      for (const file of files) {
        try {
          const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
          const name = file.name.toLowerCase();
          const type = file.type.toLowerCase();
          if (type === "application/pdf" || name.endsWith(".pdf")) {
            const pages = await api.importBoardPdfBytes(bytes);
            rels.push(...pages);
          } else if (
            type.startsWith("image/") ||
            /\.(png|jpe?g|webp|gif)$/.test(name)
          ) {
            rels.push(await api.importBoardImageBytes(bytes));
          } else {
            failed = true;
            this.options.showToast(t("boardImageUnsupported"), "danger");
          }
        } catch (error) {
          failed = true;
          this.options.showToast(String(error), "danger", 3200);
        }
      }
      if (rels.length > 0) {
        for (let index = 0; index < rels.length; index += 1) {
          await this.placeImage(rels[index], index, rels.length);
        }
        this.options.showToast(t("boardImageInserted"), "success");
      } else if (!failed) {
        this.options.showToast(t("boardImageUnsupported"), "danger");
      }
    } finally {
      this.fileInput.value = "";
    }
  }

  private async placeImage(src: string, index: number, total: number): Promise<void> {
    const img = await this.loadImage(src);
    const naturalW = img?.naturalWidth || 900;
    const naturalH = img?.naturalHeight || 1200;
    const maxW = 420;
    const maxH = 540;
    const fit = Math.min(maxW / naturalW, maxH / naturalH, 1);
    const w = Math.max(90, naturalW * fit);
    const h = Math.max(90, naturalH * fit);
    const cols = total > 1 ? Math.min(total, 3) : 1;
    const rows = Math.ceil(total / cols);
    const col = index % cols;
    const row = Math.floor(index / cols);
    const gap = 28;
    const gridW = cols * w + (cols - 1) * gap;
    const gridH = rows * h + (rows - 1) * gap;
    const cx = this.camera.x + this.width / (2 * this.camera.scale);
    const cy = this.camera.y + this.height / (2 * this.camera.scale);
    const x = cx - gridW / 2 + col * (w + gap);
    const y = cy - gridH / 2 + row * (h + gap);
    const node: ImageNode = {
      id: uid(),
      type: "image",
      x,
      y,
      w,
      h,
      src,
    };
    this.pushHistory();
    this.nodes.push(node);
    this.selectedId = node.id;
    this.markDirty();
    this.render();
  }

  private async pasteImage(): Promise<void> {
    try {
      const rel = await api.saveBoardClipboardImage();
      if (!rel) {
        this.options.showToast(t("boardImageUnsupported"), "danger");
        return;
      }
      await this.placeImage(rel, 0, 1);
      this.options.showToast(t("boardImageInserted"), "success");
    } catch (error) {
      this.options.showToast(String(error), "danger", 3200);
    }
  }

  // ── Zoom / camera ──────────────────────────────────────────────────────

  private zoomAt(factor: number, sx: number, sy: number): void {
    const old = this.camera.scale;
    const next = clamp(old * factor, 0.25, 3);
    if (Math.abs(next - old) < 0.0001) return;
    this.camera.x += sx / old - sx / next;
    this.camera.y += sy / old - sy / next;
    this.camera.scale = next;
    this.markDirty();
    this.render();
  }

  private zoomCenter(factor: number): void {
    this.zoomAt(factor, this.width / 2, this.height / 2);
  }

  private resetZoom(): void {
    this.animateCamera({ ...this.camera, scale: 1 });
  }

  private contentBounds(): Bounds | null {
    if (this.nodes.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of this.nodes) {
      const b = nodeBounds(node, (n) => this.textHeight(n));
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    if (!Number.isFinite(minX)) return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  private fitAll(): void {
    const bounds = this.contentBounds();
    if (!bounds) {
      this.animateCamera({ ...this.camera, scale: 1 });
      return;
    }
    const pad = 70;
    const availW = Math.max(80, this.width - pad * 2);
    const availH = Math.max(80, this.height - pad * 2);
    const scale = clamp(
      Math.min(availW / Math.max(1, bounds.w), availH / Math.max(1, bounds.h)),
      0.25,
      2.2,
    );
    const cx = bounds.x + bounds.w / 2;
    const cy = bounds.y + bounds.h / 2;
    this.animateCamera({
      x: cx - this.width / (2 * scale),
      y: cy - this.height / (2 * scale),
      scale,
    });
  }

  private cancelCameraAnimation(): void {
    if (this.cameraFrame) {
      cancelAnimationFrame(this.cameraFrame);
      this.cameraFrame = 0;
    }
  }

  private animateCamera(target: Camera): void {
    this.cancelCameraAnimation();
    const start = { ...this.camera };
    const started = performance.now();
    const duration = 280;
    const step = (now: number): void => {
      const t = clamp((now - started) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      this.camera = {
        x: start.x + (target.x - start.x) * eased,
        y: start.y + (target.y - start.y) * eased,
        scale: start.scale + (target.scale - start.scale) * eased,
      };
      this.render();
      if (t < 1) {
        this.cameraFrame = requestAnimationFrame(step);
      } else {
        this.cameraFrame = 0;
        this.camera = target;
        this.markDirty();
        this.render();
      }
    };
    this.cameraFrame = requestAnimationFrame(step);
  }

  // ── Toolbar ────────────────────────────────────────────────────────────

  private bindToolbar(): void {
    this.toolbar.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      // The real file input sits on top of the "Photo / PDF" control. Never
      // preventDefault (or swallow) its click, or the native picker is cancelled.
      if (target.closest(".board-file-input")) {
        event.stopPropagation();
        return;
      }
      event.stopPropagation();
      const toolButton = target.closest<HTMLButtonElement>("[data-tool]");
      if (toolButton?.dataset.tool) {
        event.preventDefault();
        this.setActiveTool(toolButton.dataset.tool as Tool);
        this.root.focus({ preventScroll: true });
        return;
      }
      const colorButton = target.closest<HTMLButtonElement>("[data-board-color]");
      if (colorButton?.dataset.boardColor) {
        event.preventDefault();
        this.color = colorButton.dataset.boardColor;
        for (const button of Array.from(
          this.toolbar.querySelectorAll<HTMLElement>("[data-board-color]"),
        )) {
          button.classList.toggle("active", button === colorButton);
        }
        this.root.focus({ preventScroll: true });
        return;
      }
      const actionButton = target.closest<HTMLButtonElement>("[data-action]");
      if (!actionButton?.dataset.action) return;
      event.preventDefault();
      const action = actionButton.dataset.action;
      if (action === "undo") this.undo();
      else if (action === "redo") this.redo();
      else if (action === "export") void this.exportPng();
      else if (action === "grid") {
        this.grid = !this.grid;
        this.syncGridToggle();
        this.markDirty();
        this.render();
      }
      this.root.focus({ preventScroll: true });
    });

    const widthInput = this.toolbar.querySelector<HTMLInputElement>(
      ".board-width input",
    )!;
    const widthValue = this.toolbar.querySelector<HTMLElement>(
      ".board-width-value",
    )!;
    widthInput.addEventListener("input", () => {
      this.strokeWidth = Number(widthInput.value) || 3;
      widthValue.textContent = String(this.strokeWidth);
    });

    const zoom = this.root.querySelector<HTMLElement>(".board-zoom")!;
    zoom.addEventListener("pointerdown", (event) => event.stopPropagation());
    zoom.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
        "[data-zoom]",
      );
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const mode = button.dataset.zoom;
      if (mode === "in") this.zoomCenter(1.2);
      else if (mode === "out") this.zoomCenter(1 / 1.2);
      else if (mode === "reset") this.resetZoom();
      else if (mode === "fit") this.fitAll();
      this.root.focus({ preventScroll: true });
    });
  }

  private setActiveTool(tool: Tool): void {
    this.tool = tool;
    this.root.dataset.tool = tool;
    for (const button of Array.from(
      this.toolbar.querySelectorAll<HTMLElement>("[data-tool]"),
    )) {
      button.classList.toggle("active", button.dataset.tool === tool);
    }
    this.setCanvasCursor();
  }

  private syncGridToggle(): void {
    const toggle = this.toolbar.querySelector<HTMLButtonElement>(
      '[data-action="grid"]',
    );
    if (!toggle) return;
    toggle.classList.toggle("on", this.grid);
    toggle.setAttribute("aria-checked", String(this.grid));
  }

  private async exportPng(): Promise<void> {
    const bounds = this.contentBounds();
    if (!bounds) {
      this.options.showToast(t("boardImageUnsupported"), "danger");
      return;
    }
    const pad = 48;
    const cssW = Math.max(64, Math.ceil(bounds.w + pad * 2));
    const cssH = Math.max(64, Math.ceil(bounds.h + pad * 2));
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(cssW * scale);
    canvas.height = Math.round(cssH * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const bg =
      document.documentElement.dataset.theme === "light"
        ? this.cssVar("--bg", "#fcfbf9")
        : this.cssVar("--bg", "#141518");
    const originalDpr = this.dpr;
    this.dpr = scale;
    this.drawScene(
      ctx,
      { x: bounds.x - pad, y: bounds.y - pad, scale: 1 },
      cssW,
      cssH,
      false,
      bg,
    );
    this.dpr = originalDpr;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((result) => resolve(result), "image/png"),
    );
    if (!blob) return;
    try {
      const buffer = await blob.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buffer));
      const fileName = `${this.title || "board"}`;
      const path = await api.exportBoardPng(fileName, bytes);
      if (path) this.options.showToast(t("boardExportDone"), "success");
    } catch (error) {
      this.options.showToast(String(error), "danger", 3200);
    }
  }

  // ── Keyboard / paste ───────────────────────────────────────────────────

  private bindKeyboard(): void {
    this.root.addEventListener("keydown", (event) => {
      if (!this.active) return;
      const target = event.target as HTMLElement;
      if (target === this.textInput) return;
      const mod = event.metaKey || event.ctrlKey;

      if (event.code === "Space" && !mod && !event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        this.spaceDown = true;
        this.setCanvasCursor();
        return;
      }
      if (mod && event.code === "KeyZ") {
        event.preventDefault();
        event.stopPropagation();
        if (event.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if (mod && event.code === "Digit0") {
        event.preventDefault();
        event.stopPropagation();
        this.fitAll();
        return;
      }
      if (mod && (event.code === "Equal" || event.code === "NumpadAdd" || event.key === "+")) {
        event.preventDefault();
        event.stopPropagation();
        this.zoomCenter(1.2);
        return;
      }
      if (mod && (event.code === "Minus" || event.code === "NumpadSubtract" || event.key === "-")) {
        event.preventDefault();
        event.stopPropagation();
        this.zoomCenter(1 / 1.2);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (this.selectedId) {
          event.preventDefault();
          event.stopPropagation();
          this.pushHistory();
          this.nodes = this.nodes.filter((node) => node.id !== this.selectedId);
          this.selectedId = null;
          this.markDirty();
          this.render();
        }
        return;
      }
      if (event.key === "Escape") {
        if (this.selectedId) {
          this.selectedId = null;
          this.render();
          event.preventDefault();
          event.stopPropagation();
        }
      }
    });

    this.root.addEventListener("keyup", (event) => {
      if (event.code === "Space") {
        this.spaceDown = false;
        this.setCanvasCursor();
      }
    });

    this.root.addEventListener("paste", (event) => {
      if (!this.active) return;
      if (event.target === this.textInput) return;
      event.preventDefault();
      event.stopPropagation();
      void this.pasteImage();
    });
  }
}

function pointSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lengthSq;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
