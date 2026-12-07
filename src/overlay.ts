import { api } from "./api";
import { t } from "./i18n";

let toastTimer: number | undefined;
let toastEl: HTMLElement | null = null;

function toastStack(): HTMLElement {
  let stack = document.querySelector<HTMLElement>(".toast-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "toast-stack";
    window.__nori.overlayRoot.append(stack);
  }
  return stack;
}

export function showToast(
  message: string,
  tone: "info" | "success" | "danger" = "info",
  duration = 1900,
): void {
  const stack = toastStack();
  if (toastEl) toastEl.remove();
  toastEl = document.createElement("div");
  toastEl.className = `toast ${tone}`;
  const dot = document.createElement("span");
  dot.className = "toast-dot";
  const text = document.createElement("span");
  text.textContent = message;
  toastEl.append(dot, text);
  stack.append(toastEl);
  requestAnimationFrame(() => toastEl?.classList.add("show"));
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl?.classList.remove("show");
    const current = toastEl;
    window.setTimeout(() => current?.remove(), 160);
    toastEl = null;
  }, duration);
}

export function createOverlay(
  className: string,
  onClose: () => void,
  centered = false,
): HTMLElement {
  const overlay = document.createElement("div");
  overlay.className = `overlay ${centered ? "centered" : ""} ${className}`;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  const close = () => {
    if (!overlay.isConnected) return;
    onClose();
    overlay.remove();
  };
  overlay.addEventListener("mousedown", (event) => {
    if (event.target === overlay) close();
  });
  overlay.addEventListener("nori:close", close);
  window.__nori.overlayRoot.append(overlay);
  return overlay;
}

export async function showQr(text: string): Promise<void> {
  const payload = text.trim();
  if (!payload) {
    showToast(t("selectTextFirst"), "danger");
    return;
  }
  let svg: string;
  let truncated: boolean;
  try {
    const result = await api.qr(payload);
    svg = result.svg;
    truncated = result.truncated;
  } catch (error) {
    showToast(String(error), "danger");
    return;
  }

  const overlay = createOverlay("qr-overlay", () => undefined, true);
  const panel = document.createElement("div");
  panel.className = "qr-panel";
  panel.innerHTML = `
    <div class="overlay-head">
      <div>
        <h2>${t("qrScanTitle")}</h2>
        <p>${t("qrCharsOffline", { n: payload.length })}</p>
      </div>
      <button class="icon-button" data-qr-close aria-label="${t("close")}">✕</button>
    </div>
    <div class="qr-frame" aria-label="${t("qrLabel")}">${svg}</div>
    ${
      truncated
        ? `<p class="qr-hint">${t("qrHint")}</p>`
        : ""
    }
    <div class="qr-payload"></div>
    <div class="qr-actions">
      <button class="button subtle" data-qr-copy>${t("copyText")}</button>
      <button class="button primary" data-qr-close>${t("done")}</button>
    </div>
  `;
  const payloadEl = panel.querySelector<HTMLElement>(".qr-payload")!;
  const shown = truncated ? payload.slice(0, 180) : payload;
  payloadEl.textContent = shown.length > 180 ? `${shown.slice(0, 180)}…` : shown;
  for (const button of Array.from(panel.querySelectorAll("[data-qr-close]"))) {
    button.addEventListener("click", () => overlay.dispatchEvent(new CustomEvent("nori:close")));
  }
  panel.querySelector("[data-qr-copy]")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(payload);
      showToast(t("copiedToClipboard"), "success");
    } catch {
      showToast(t("clipboardUnavailable"), "danger");
    }
  });
  overlay.append(panel);
}

export function showImage(src: string, alt = t("imagePreview")): void {
  const overlay = createOverlay("image-overlay", () => undefined, true);
  const panel = document.createElement("div");
  panel.className = "image-lightbox";
  panel.innerHTML = `
    <div class="image-lightbox-head">
      <span class="image-lightbox-title"></span>
      <button class="icon-button" data-image-close aria-label="${t("close")}">✕</button>
    </div>
    <div class="image-lightbox-frame"><img alt="" /></div>
  `;
  panel.querySelector<HTMLElement>(".image-lightbox-title")!.textContent = alt;
  panel.querySelector<HTMLImageElement>("img")!.src = src;
  for (const button of Array.from(panel.querySelectorAll("[data-image-close]"))) {
    button.addEventListener("click", () =>
      overlay.dispatchEvent(new CustomEvent("nori:close")),
    );
  }
  overlay.append(panel);
}

export function showConfirm(message: string, confirmLabel = t("confirm")): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = createOverlay("confirm-overlay", () => {
      resolve(false);
    }, true);
    const panel = document.createElement("div");
    panel.className = "confirm-panel";
    panel.innerHTML = `
      <p class="confirm-message"></p>
      <div class="qr-actions">
        <button class="button subtle" data-cancel>${t("cancel")}</button>
        <button class="button danger" data-ok>${confirmLabel}</button>
      </div>
    `;
    panel.querySelector<HTMLElement>(".confirm-message")!.textContent = message;
    panel.querySelector("[data-cancel]")?.addEventListener("click", () => {
      overlay.dispatchEvent(new CustomEvent("nori:close"));
    });
    panel.querySelector("[data-ok]")?.addEventListener("click", () => {
      resolve(true);
      overlay.dispatchEvent(new CustomEvent("nori:close"));
    });
    overlay.addEventListener("nori:close", () => resolve(false));
    overlay.append(panel);
  });
}
