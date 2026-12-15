import mascotSvg from "./assets/nori-mascot.svg?raw";
import { api } from "./api";
import { t } from "./i18n";
import { createOverlay, showToast } from "./overlay";
import type { PermissionKind, PermissionStatus } from "./types";

const MIC_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M8.5 21h7"/></svg>`;

interface Card {
  kind: PermissionKind;
  glyph: string;
  title: string;
  description: string;
}

function cards(): Card[] {
  return [
    {
      kind: "microphone",
      glyph: MIC_ICON,
      title: t("micTitle"),
      description: t("micDescription"),
    },
    {
      kind: "accessibility",
      glyph: "⌘",
      title: t("accessibilityTitle"),
      description: t("accessibilityDescription"),
    },
    {
      kind: "screen_capture",
      glyph: "◱",
      title: t("screenTitle"),
      description: t("screenDescription"),
    },
  ];
}

let onboardingEl: HTMLElement | null = null;

function permissionValue(status: PermissionStatus, kind: PermissionKind): boolean {
  return status[kind];
}

export function openOnboarding(): void {
  if (onboardingEl) return;

  let timer: number | undefined;
  let closed = false;
  let finishing = false;

  const overlay = createOverlay(
    "onboarding-overlay",
    () => {
      closed = true;
      if (timer) window.clearInterval(timer);
      onboardingEl = null;
      window.__nori.editor.focus();
    },
    true,
  );
  onboardingEl = overlay;

  const panel = document.createElement("div");
  panel.className = "onboarding-panel";
  panel.innerHTML = `
    <div class="onboarding-glow" aria-hidden="true"></div>
    <div class="onboarding-mascot" aria-hidden="true">${mascotSvg}</div>
    <div class="onboarding-head">
      <p class="onboarding-eyebrow">${t("onboardingEyebrow")}</p>
      <h2>${t("onboardingTitle")}</h2>
      <p class="onboarding-sub">${t("onboardingSub")}</p>
    </div>
    <div class="permission-list" id="permission-list"></div>
    <div class="onboarding-actions">
      <button class="button primary onboarding-start" id="onboarding-start" type="button">${t("startNori")}</button>
      <button class="onboarding-skip" id="onboarding-skip" type="button">${t("skipForNow")}</button>
    </div>
  `;
  overlay.append(panel);

  const list = panel.querySelector<HTMLDivElement>("#permission-list")!;
  const startButton = panel.querySelector<HTMLButtonElement>("#onboarding-start")!;
  const skipButton = panel.querySelector<HTMLButtonElement>("#onboarding-skip")!;
  const statusEls = new Map<PermissionKind, HTMLElement>();
  const allowEls = new Map<PermissionKind, HTMLButtonElement>();

  const cardList = cards();
  for (const card of cardList) {
    const row = document.createElement("div");
    row.className = "permission-card";
    row.dataset.kind = card.kind;
    row.innerHTML = `
      <div class="permission-glyph" aria-hidden="true">${card.glyph}</div>
      <div class="permission-body">
        <div class="permission-title-row">
          <span class="permission-title"></span>
          <span class="permission-status pending"></span>
        </div>
        <p class="permission-description"></p>
      </div>
      <button class="button permission-allow" type="button">${t("allow")}</button>
    `;
    row.querySelector<HTMLElement>(".permission-title")!.textContent = card.title;
    row.querySelector<HTMLElement>(".permission-description")!.textContent =
      card.description;
    const statusEl = row.querySelector<HTMLElement>(".permission-status")!;
    const allowEl = row.querySelector<HTMLButtonElement>(".permission-allow")!;
    statusEls.set(card.kind, statusEl);
    allowEls.set(card.kind, allowEl);
    allowEl.addEventListener("click", async () => {
      allowEl.disabled = true;
      allowEl.textContent = t("requesting");
      try {
        const status = await api.requestPermission(card.kind);
        applyStatus(status);
      } catch (error) {
        showToast(String(error), "danger", 3200);
      } finally {
        allowEl.disabled = false;
        if (statusEl.classList.contains("granted")) {
          allowEl.textContent = t("instantAllow");
          allowEl.disabled = true;
        } else {
          allowEl.textContent = t("allow");
        }
      }
      void refresh();
    });
    list.append(row);
  }

  function applyStatus(status: PermissionStatus): void {
    for (const card of cardList) {
      const granted = permissionValue(status, card.kind);
      const statusEl = statusEls.get(card.kind);
      const allowEl = allowEls.get(card.kind);
      if (statusEl) {
        statusEl.textContent = granted ? t("granted") : t("pending");
        statusEl.classList.toggle("granted", granted);
        statusEl.classList.toggle("pending", !granted);
      }
      if (allowEl) {
        allowEl.disabled = granted;
        allowEl.textContent = granted ? t("instantAllow") : t("allow");
      }
    }
    startButton.classList.toggle("ready", status.microphone && status.accessibility);
  }

  async function refresh(): Promise<void> {
    if (closed) return;
    try {
      const status = await api.permissionStatus();
      if (!closed) applyStatus(status);
    } catch (error) {
      console.error("[nori] permission status failed", error);
    }
  }

  async function finish(): Promise<void> {
    if (finishing) return;
    finishing = true;
    if (timer) window.clearInterval(timer);
    startButton.disabled = true;
    skipButton.disabled = true;
    try {
      const config = await api.completeOnboarding();
      window.__nori.setConfig(config);
      showToast(t("onboardingDone"), "success", 2400);
    } catch (error) {
      showToast(String(error), "danger", 3200);
    }
    overlay.dispatchEvent(new CustomEvent("nori:close"));
  }

  startButton.addEventListener("click", () => void finish());
  skipButton.addEventListener("click", () => void finish());

  void refresh();
  timer = window.setInterval(() => void refresh(), 1500);
}
