import { api } from "./api";
import { applyAppearance } from "./appearance";
import { getLanguage, t } from "./i18n";
import type { MessageKey } from "./i18n";
import type { Lang } from "./i18n";
import { openOnboarding } from "./onboarding";
import { createOverlay, showToast } from "./overlay";
import type {
  Accent,
  ActionKey,
  Appearance,
  CloseButtonMode,
  DarkShade,
  FontFamily,
  HotkeyView,
  LightShade,
  ThemePref,
} from "./types";

type AutoDeleteDays = 0 | 7 | 14 | 30;
type TabId = "appearance" | "hotkeys" | "speech";

interface DraftHotkey {
  action: ActionKey;
  label: string;
  accelerator: string;
  pretty: string;
}

const DEFAULTS: Record<ActionKey, { accelerator: string; pretty: string }> = {
  toggle: { accelerator: "Alt+Space", pretty: "⌥Space" },
  record: { accelerator: "CommandOrControl+Shift+KeyR", pretty: "⇧⌘R" },
  ghost: { accelerator: "CommandOrControl+Shift+KeyG", pretty: "⇧⌘G" },
  clip: { accelerator: "CommandOrControl+Shift+KeyC", pretty: "⇧⌘C" },
  ocr: { accelerator: "CommandOrControl+Shift+KeyS", pretty: "⇧⌘S" },
};

const DEFAULT_APPEARANCE: Appearance = {
  theme: "system",
  accent: "blue",
  font_family: "system",
  editor_font_size: 16,
  dark_shade: "graphite",
  light_shade: "paper",
};

const ACCENTS: Array<{ id: Accent; labelKey: MessageKey }> = [
  { id: "blue", labelKey: "accentBlue" },
  { id: "indigo", labelKey: "accentIndigo" },
  { id: "emerald", labelKey: "accentEmerald" },
  { id: "amber", labelKey: "accentAmber" },
  { id: "coral", labelKey: "accentCoral" },
];

const FONTS: Array<{ id: FontFamily; labelKey: MessageKey }> = [
  { id: "system", labelKey: "fontSystem" },
  { id: "serif", labelKey: "fontSerif" },
  { id: "mono", labelKey: "fontMono" },
];

const THEMES: Array<{ id: ThemePref; labelKey: MessageKey }> = [
  { id: "system", labelKey: "themeSystem" },
  { id: "light", labelKey: "themeLight" },
  { id: "dark", labelKey: "themeDark" },
];

const DARK_SHADES: Array<{ id: DarkShade; labelKey: MessageKey; color: string }> = [
  { id: "graphite", labelKey: "darkShadeGraphite", color: "#141518" },
  { id: "midnight", labelKey: "darkShadeMidnight", color: "#11151E" },
  { id: "warm_charcoal", labelKey: "darkShadeWarm", color: "#181615" },
  { id: "black", labelKey: "darkShadeBlack", color: "#0A0A0C" },
];

const LIGHT_SHADES: Array<{ id: LightShade; labelKey: MessageKey; color: string }> = [
  { id: "paper", labelKey: "lightShadePaper", color: "#FCFBF9" },
  { id: "white", labelKey: "lightShadeWhite", color: "#FFFFFF" },
  { id: "sage", labelKey: "lightShadeSage", color: "#F4F7F4" },
  { id: "mist", labelKey: "lightShadeMist", color: "#F4F6F9" },
];

let overlayEl: HTMLElement | null = null;

function isModifierCode(code: string): boolean {
  return [
    "MetaLeft",
    "MetaRight",
    "ControlLeft",
    "ControlRight",
    "AltLeft",
    "AltRight",
    "ShiftLeft",
    "ShiftRight",
    "CapsLock",
  ].includes(code);
}

function isFunctionKey(code: string): boolean {
  const match = /^F(\d{1,2})$/.exec(code);
  if (!match) return false;
  const n = Number(match[1]);
  return n >= 1 && n <= 20;
}

function actionLabel(action: ActionKey): string {
  switch (action) {
    case "toggle":
      return t("hotkeyToggleLabel");
    case "record":
      return t("hotkeyRecordLabel");
    case "ghost":
      return t("hotkeyGhostLabel");
    case "clip":
      return t("hotkeyClipLabel");
    case "ocr":
      return t("hotkeyOcrLabel");
  }
}

function actionDescription(action: ActionKey): string {
  switch (action) {
    case "toggle":
      return t("hotkeyToggle");
    case "record":
      return t("hotkeyRecord");
    case "ghost":
      return t("hotkeyGhost");
    case "clip":
      return t("hotkeyClip");
    case "ocr":
      return t("hotkeyOcr");
  }
}

export function openSettings(): void {
  if (overlayEl) {
    overlayEl.dispatchEvent(new CustomEvent("nori:close"));
    overlayEl = null;
    return;
  }

  const boot = window.__nori.getBoot();
  const initialAppearance: Appearance = {
    theme: boot.config.theme ?? "system",
    accent: boot.config.accent ?? "blue",
    font_family: boot.config.font_family ?? "system",
    editor_font_size: boot.config.editor_font_size ?? 16,
    dark_shade: boot.config.dark_shade ?? "graphite",
    light_shade: boot.config.light_shade ?? "paper",
  };
  let appearance: Appearance = { ...initialAppearance };
  let saved = false;
  const draft: DraftHotkey[] = boot.config.hotkeys.map((item: HotkeyView) => ({
    action: item.action,
    label: item.label,
    accelerator: item.accelerator,
    pretty: item.pretty,
  }));
  let opacity = Math.round(boot.config.ghost_opacity * 100);
  let trayMode = boot.config.tray_mode;
  let whisperModel: "small" | "large" =
    boot.config.whisper_model.includes("large-v3-turbo") ? "large" : "small";
  let language: Lang = boot.config.language ?? getLanguage();
  let closeMode: CloseButtonMode = boot.config.close_button_mode ?? "hide";
  let autoDeleteDays: AutoDeleteDays =
    boot.config.auto_delete_days === 7 ||
    boot.config.auto_delete_days === 14 ||
    boot.config.auto_delete_days === 30
      ? boot.config.auto_delete_days
      : 0;
  let recording: ActionKey | null = null;
  let activeTab: TabId = "appearance";

  const overlay = createOverlay(
    "settings-overlay",
    () => {
      overlayEl = null;
      if (!saved) applyAppearance(initialAppearance);
      window.__nori.editor.focus();
    },
    true,
  );
  overlayEl = overlay;
  const panel = document.createElement("div");
  overlay.append(panel);

  const render = (): void => {
    panel.className = "settings-panel";
    panel.innerHTML = `
    <div class="overlay-head">
      <div>
        <h2>${t("settingsHeading")}</h2>
        <p>${t("settingsLede")}</p>
      </div>
      <button class="icon-button" data-close aria-label="${t("close")}">✕</button>
    </div>

    <div class="settings-tabs" role="tablist" aria-label="${t("settingsHeading")}">
      <span class="settings-tab-indicator" id="settings-tab-indicator" aria-hidden="true"></span>
      <button type="button" class="settings-tab" role="tab" data-tab="appearance" aria-selected="false">${t("settingsTabAppearance")}</button>
      <button type="button" class="settings-tab" role="tab" data-tab="hotkeys" aria-selected="false">${t("settingsTabHotkeys")}</button>
      <button type="button" class="settings-tab" role="tab" data-tab="speech" aria-selected="false">${t("settingsTabSpeech")}</button>
    </div>

    <div class="settings-body">
      <div class="settings-pane" data-pane="appearance" role="tabpanel">
        <section class="settings-section">
          <div class="section-label">${t("themeLabel")} <span>${t("themeHint")}</span></div>
          <div class="segmented segmented-wide" id="theme" role="group" aria-label="${t("themeLabel")}">
            ${THEMES.map(
              (item) =>
                `<button type="button" data-theme="${item.id}">${t(item.labelKey)}</button>`,
            ).join("")}
          </div>
          <div class="tray-row appearance-row">
            <div class="hotkey-label">
              <span class="hotkey-action">${t("accentLabel")}</span>
              <span class="hotkey-description">${t("accentHint")}</span>
            </div>
            <div class="accent-picker" id="accent" role="group" aria-label="${t("accentLabel")}">
              ${ACCENTS.map(
                (item) =>
                  `<button type="button" class="accent-swatch accent-${item.id}" data-accent="${item.id}" aria-label="${t(item.labelKey)}" title="${t(item.labelKey)}"><span></span></button>`,
              ).join("")}
            </div>
          </div>
          <div class="tray-row appearance-row paper-shade-row">
            <div class="hotkey-label">
              <span class="hotkey-action">${t("paperShadeLabel")}</span>
              <span class="hotkey-description">${t("paperShadeHint")}</span>
            </div>
            <div class="segmented segmented-wide paper-shades" id="paper-shades" role="group" aria-label="${t("paperShadeLabel")}"></div>
          </div>
        </section>

        <section class="settings-section">
          <div class="section-label">${t("editorFontLabel")} <span>${t("editorFontHint")}</span></div>
          <div class="segmented segmented-wide" id="font-family" role="group" aria-label="${t("editorFontLabel")}">
            ${FONTS.map(
              (item) =>
                `<button type="button" data-font-family="${item.id}">${t(item.labelKey)}</button>`,
            ).join("")}
          </div>
          <div class="opacity-row font-size-row">
            <input id="font-size" type="range" min="14" max="18" step="1" value="${appearance.editor_font_size}" aria-label="${t("fontSizeLabel")}" />
            <span class="opacity-value" id="font-size-value">${appearance.editor_font_size}px</span>
          </div>
          <p class="settings-hint">${t("fontSizeHint")}</p>
        </section>

        <section class="settings-section">
          <div class="tray-row">
            <div class="hotkey-label">
              <span class="hotkey-action">${t("language")}</span>
              <span class="hotkey-description">${t("languageHint")}</span>
            </div>
            <div class="segmented" id="language" role="group" aria-label="${t("language")}">
              <button type="button" data-language="en">EN</button>
              <button type="button" data-language="ru">RU</button>
            </div>
          </div>
        </section>
      </div>

      <div class="settings-pane hidden" data-pane="hotkeys" role="tabpanel">
        <section class="settings-section">
          <div class="section-label">${t("globalHotkeys")} <span>${t("pressCombination")}</span></div>
          <div class="hotkey-list" id="hotkey-list"></div>
          <p class="settings-error" id="settings-error" role="alert"></p>
        </section>
      </div>

      <div class="settings-pane hidden" data-pane="speech" role="tabpanel">
        <section class="settings-section">
          <div class="section-label">${t("ghostOverlaySection")} <span>${t("clickThrough")}</span></div>
          <div class="opacity-row">
            <input id="opacity" type="range" min="15" max="95" step="1" value="${opacity}" />
            <span class="opacity-value" id="opacity-value">${opacity}%</span>
          </div>
          <p class="settings-hint">${t("ghostHint")}</p>
        </section>

        <section class="settings-section">
          <div class="section-label">${t("menuBar")} <span>${t("optionalTray")}</span></div>
          <div class="tray-row">
            <div class="hotkey-label">
              <span class="hotkey-action">${t("showIcon")}</span>
              <span class="hotkey-description">${t("clickMask")}</span>
            </div>
            <div class="segmented" id="tray-mode" role="group" aria-label="${t("menuBarVisibility")}">
              <button type="button" data-mode="always">${t("always")}</button>
              <button type="button" data-mode="recording">${t("whileRecording")}</button>
              <button type="button" data-mode="hidden">${t("hidden")}</button>
            </div>
          </div>
        </section>

        <section class="settings-section">
          <div class="section-label">${t("transcription")} <span>${t("localWhisper")}</span></div>
          <div class="tray-row">
            <div class="hotkey-label">
              <span class="hotkey-action">${t("speechModel")}</span>
              <span class="hotkey-description">${t("whisperHint")}</span>
            </div>
            <div class="segmented" id="whisper-model" role="group" aria-label="${t("speechModel")}">
              <button type="button" data-model="small">${t("whisperSmall")}</button>
              <button type="button" data-model="large">${t("whisperLarge")}</button>
            </div>
          </div>
        </section>

        <section class="settings-section">
          <div class="section-label">${t("tabsSection")} <span>${t("tabsSectionHint")}</span></div>
          <div class="tray-row">
            <div class="hotkey-label">
              <span class="hotkey-action">${t("closeButtonMode")}</span>
              <span class="hotkey-description">${t("closeButtonHint")}</span>
            </div>
            <div class="segmented" id="close-mode" role="group" aria-label="${t("closeButtonMode")}">
              <button type="button" data-close-mode="hide">${t("closeButtonHide")}</button>
              <button type="button" data-close-mode="delete">${t("closeButtonDelete")}</button>
            </div>
          </div>
          <div class="tray-row">
            <div class="hotkey-label">
              <span class="hotkey-action">${t("autoDeleteSection")}</span>
              <span class="hotkey-description">${t("autoDeleteHint")}</span>
            </div>
            <div class="segmented" id="auto-delete" role="group" aria-label="${t("autoDeleteSection")}">
              <button type="button" data-days="0">${t("autoDeleteOff")}</button>
              <button type="button" data-days="7">7</button>
              <button type="button" data-days="14">14</button>
              <button type="button" data-days="30">30</button>
            </div>
          </div>
        </section>

        <section class="settings-section compact">
          <div class="section-label">${t("permissions")} <span>${t("permissionKinds")}</span></div>
          <div class="notes-path">
            <span>${t("recheckAccess")}</span>
            <button class="button subtle small" id="check-permissions">${t("checkPermissions")}</button>
          </div>
        </section>

        <section class="settings-section compact">
          <div class="section-label">${t("notesSection")}</div>
          <div class="notes-path">
            <span>~/Documents/Nori</span>
            <button class="button subtle small" id="reveal-folder">${t("reveal")}</button>
          </div>
        </section>
      </div>
    </div>

    <footer class="settings-footer">
      <button class="button ghost" id="reset-defaults">${t("resetDefaults")}</button>
      <div class="spacer"></div>
      <button class="button subtle" data-close>${t("cancel")}</button>
      <button class="button primary" id="save-settings">${t("saveChanges")}</button>
    </footer>
  `;

    const hotkeyList = panel.querySelector<HTMLElement>("#hotkey-list")!;
    const errorEl = panel.querySelector<HTMLElement>("#settings-error")!;
    const opacityInput = panel.querySelector<HTMLInputElement>("#opacity")!;
    const opacityValue = panel.querySelector<HTMLElement>("#opacity-value")!;
    const fontSizeInput = panel.querySelector<HTMLInputElement>("#font-size")!;
    const fontSizeValue = panel.querySelector<HTMLElement>("#font-size-value")!;
    const trayModeEl = panel.querySelector<HTMLElement>("#tray-mode")!;
    const whisperModelEl = panel.querySelector<HTMLElement>("#whisper-model")!;
    const languageEl = panel.querySelector<HTMLElement>("#language")!;
    const closeModeEl = panel.querySelector<HTMLElement>("#close-mode")!;
    const autoDeleteEl = panel.querySelector<HTMLElement>("#auto-delete")!;
    const themeEl = panel.querySelector<HTMLElement>("#theme")!;
    const accentEl = panel.querySelector<HTMLElement>("#accent")!;
    const paperShadesEl = panel.querySelector<HTMLElement>("#paper-shades")!;
    const fontFamilyEl = panel.querySelector<HTMLElement>("#font-family")!;
    const saveButton = panel.querySelector<HTMLButtonElement>("#save-settings")!;
    const tabIndicator = panel.querySelector<HTMLElement>("#settings-tab-indicator")!;

    const showError = (message: string): void => {
      errorEl.textContent = message;
    };

    const positionTabIndicator = (tab: TabId): void => {
      const button = panel.querySelector<HTMLButtonElement>(
        `.settings-tab[data-tab="${tab}"]`,
      );
      if (!button) return;
      tabIndicator.style.width = `${button.offsetWidth}px`;
      tabIndicator.style.transform = `translateX(${button.offsetLeft}px)`;
    };

    const activateTab = (tab: TabId, animate: boolean): void => {
      activeTab = tab;
      for (const button of Array.from(
        panel.querySelectorAll<HTMLButtonElement>(".settings-tab"),
      )) {
        const selected = button.dataset.tab === tab;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-selected", String(selected));
      }
      for (const pane of Array.from(
        panel.querySelectorAll<HTMLElement>(".settings-pane"),
      )) {
        pane.classList.toggle("hidden", pane.dataset.pane !== tab);
      }
      if (animate) {
        positionTabIndicator(tab);
        schedulePillSync();
        return;
      }
      // Initial paint / re-render: place the indicator synchronously while
      // transitions are disabled, then enable the spring only after the first
      // paint so it never animates in from the left edge.
      tabIndicator.classList.remove("ready");
      positionTabIndicator(tab);
      void tabIndicator.offsetWidth;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (panel.isConnected) tabIndicator.classList.add("ready");
        });
      });
      schedulePillSync();
    };

    for (const button of Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".settings-tab"),
    )) {
      button.addEventListener("click", () => {
        const tab = button.dataset.tab;
        if (tab === "appearance" || tab === "hotkeys" || tab === "speech") {
          activateTab(tab, true);
        }
      });
    }

    const resolvedTheme = (): "dark" | "light" => {
      if (appearance.theme === "light" || appearance.theme === "dark") {
        return appearance.theme;
      }
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    };

    const renderPaperShades = (): void => {
      const dark = resolvedTheme() === "dark";
      const items = dark ? DARK_SHADES : LIGHT_SHADES;
      const selected = dark ? appearance.dark_shade : appearance.light_shade;
      const existing = Array.from(
        paperShadesEl.querySelectorAll<HTMLButtonElement>("[data-paper-shade]"),
      );
      const sameItems =
        existing.length === items.length &&
        existing.every((button, index) => button.dataset.paperShade === items[index].id);
      if (!sameItems) {
        paperShadesEl.innerHTML = items
          .map(
            (item) => `
            <button type="button" class="paper-shade-option${item.id === selected ? " active" : ""}" data-paper-shade="${item.id}" title="${t(item.labelKey)}" aria-label="${t(item.labelKey)}" aria-pressed="${item.id === selected}">
              ${t(item.labelKey)}
            </button>`,
          )
          .join("");
        return;
      }
      for (const button of existing) {
        const active = button.dataset.paperShade === selected;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      }
    };

    paperShadesEl.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
        "[data-paper-shade]",
      );
      if (!button?.dataset.paperShade) return;
      const id = button.dataset.paperShade;
      if (resolvedTheme() === "dark") {
        appearance.dark_shade = (DARK_SHADES.some((item) => item.id === id)
          ? id
          : "graphite") as DarkShade;
      } else {
        appearance.light_shade = (LIGHT_SHADES.some((item) => item.id === id)
          ? id
          : "paper") as LightShade;
      }
      previewAppearance();
    });

    const renderAppearance = (): void => {
      for (const button of Array.from(
        themeEl.querySelectorAll<HTMLButtonElement>("button"),
      )) {
        const active = button.dataset.theme === appearance.theme;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      }
      for (const button of Array.from(
        accentEl.querySelectorAll<HTMLButtonElement>("button"),
      )) {
        const active = button.dataset.accent === appearance.accent;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      }
      renderPaperShades();
      for (const button of Array.from(
        fontFamilyEl.querySelectorAll<HTMLButtonElement>("button"),
      )) {
        const active = button.dataset.fontFamily === appearance.font_family;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      }
      fontSizeInput.value = String(appearance.editor_font_size);
      fontSizeValue.textContent = `${appearance.editor_font_size}px`;
      fontSizeInput.style.setProperty(
        "--fill",
        `${((appearance.editor_font_size - 14) / 4) * 100}%`,
      );
    };

    const pillReady = new WeakSet<HTMLElement>();
    const syncSegmentedPills = (): void => {
      for (const seg of Array.from(
        panel.querySelectorAll<HTMLElement>(".segmented"),
      )) {
        let pill = seg.querySelector<HTMLElement>(".segmented-pill");
        if (!pill) {
          pill = document.createElement("span");
          pill.className = "segmented-pill";
          pill.setAttribute("aria-hidden", "true");
          seg.prepend(pill);
          seg.classList.add("has-pill");
        }
        const active = seg.querySelector<HTMLButtonElement>("button.active");
        if (!active) {
          pill.style.opacity = "0";
          continue;
        }
        pill.style.opacity = "1";
        pill.style.width = `${active.offsetWidth}px`;
        pill.style.height = `${active.offsetHeight}px`;
        pill.style.transform = `translateX(${active.offsetLeft}px)`;
        pill.style.top = `${active.offsetTop}px`;
        if (!pillReady.has(seg)) {
          pillReady.add(seg);
          requestAnimationFrame(() => {
            if (seg.isConnected) seg.classList.add("pill-ready");
          });
        }
      }
    };

    const schedulePillSync = (): void => {
      requestAnimationFrame(syncSegmentedPills);
    };

    panel.addEventListener("click", () => schedulePillSync(), true);
    window.addEventListener("resize", schedulePillSync);
    const pillResizeObserver = new ResizeObserver(() => schedulePillSync());
    pillResizeObserver.observe(panel);

    const previewAppearance = (): void => {
      renderAppearance();
      applyAppearance(appearance);
      schedulePillSync();
    };

    for (const button of Array.from(
      themeEl.querySelectorAll<HTMLButtonElement>("button"),
    )) {
      button.addEventListener("click", () => {
        const theme = button.dataset.theme;
        appearance.theme =
          theme === "light" || theme === "dark" ? theme : "system";
        previewAppearance();
      });
    }

    for (const button of Array.from(
      accentEl.querySelectorAll<HTMLButtonElement>("button"),
    )) {
      button.addEventListener("click", () => {
        const accent = button.dataset.accent;
        if (
          accent === "blue" ||
          accent === "indigo" ||
          accent === "emerald" ||
          accent === "amber" ||
          accent === "coral"
        ) {
          appearance.accent = accent;
          previewAppearance();
        }
      });
    }

    for (const button of Array.from(
      fontFamilyEl.querySelectorAll<HTMLButtonElement>("button"),
    )) {
      button.addEventListener("click", () => {
        const family = button.dataset.fontFamily;
        appearance.font_family =
          family === "serif" || family === "mono" ? family : "system";
        previewAppearance();
      });
    }

    fontSizeInput.addEventListener("input", () => {
      appearance.editor_font_size = Math.min(
        18,
        Math.max(14, Math.round(Number(fontSizeInput.value) || 16)),
      );
      previewAppearance();
    });
    renderAppearance();
    applyAppearance(appearance);
    schedulePillSync();

    const renderTrayMode = (): void => {
      for (const button of Array.from(
        trayModeEl.querySelectorAll<HTMLButtonElement>("button"),
      )) {
        button.classList.toggle("active", button.dataset.mode === trayMode);
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.mode === trayMode),
        );
      }
    };

    for (const button of Array.from(
      trayModeEl.querySelectorAll<HTMLButtonElement>("button"),
    )) {
      button.addEventListener("click", () => {
        trayMode =
          button.dataset.mode === "recording"
            ? "recording"
            : button.dataset.mode === "hidden"
              ? "hidden"
              : "always";
        renderTrayMode();
      });
    }
    renderTrayMode();

    const renderWhisperModel = (): void => {
      for (const button of Array.from(
        whisperModelEl.querySelectorAll<HTMLButtonElement>("button"),
      )) {
        button.classList.toggle("active", button.dataset.model === whisperModel);
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.model === whisperModel),
        );
      }
    };

    for (const button of Array.from(
      whisperModelEl.querySelectorAll<HTMLButtonElement>("button"),
    )) {
      button.addEventListener("click", () => {
        whisperModel = button.dataset.model === "large" ? "large" : "small";
        renderWhisperModel();
      });
    }
    renderWhisperModel();

    const renderLanguage = (): void => {
      for (const button of Array.from(
        languageEl.querySelectorAll<HTMLButtonElement>("button"),
      )) {
        button.classList.toggle("active", button.dataset.language === language);
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.language === language),
        );
      }
    };

    for (const button of Array.from(
      languageEl.querySelectorAll<HTMLButtonElement>("button"),
    )) {
      button.addEventListener("click", async () => {
        const next: Lang = button.dataset.language === "ru" ? "ru" : "en";
        if (next === language) return;
        language = next;
        // Apply immediately across the shell, overlays and native tray, then
        // persist so the choice survives relaunch.
        window.__nori.applyLanguage(next);
        render();
        applyAppearance(appearance);
        try {
          const config = await api.updateSettings({ language: next });
          window.__nori.setConfig(config);
          applyAppearance(appearance);
        } catch (error) {
          showToast(String(error), "danger");
        }
      });
    }
    renderLanguage();

    const renderCloseMode = (): void => {
      for (const button of Array.from(
        closeModeEl.querySelectorAll<HTMLButtonElement>("button"),
      )) {
        button.classList.toggle(
          "active",
          button.dataset.closeMode === closeMode,
        );
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.closeMode === closeMode),
        );
      }
    };

    for (const button of Array.from(
      closeModeEl.querySelectorAll<HTMLButtonElement>("button"),
    )) {
      button.addEventListener("click", () => {
        closeMode = button.dataset.closeMode === "delete" ? "delete" : "hide";
        renderCloseMode();
      });
    }
    renderCloseMode();

    const renderAutoDelete = (): void => {
      for (const button of Array.from(
        autoDeleteEl.querySelectorAll<HTMLButtonElement>("button"),
      )) {
        const active = Number(button.dataset.days) === autoDeleteDays;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      }
    };

    for (const button of Array.from(
      autoDeleteEl.querySelectorAll<HTMLButtonElement>("button"),
    )) {
      button.addEventListener("click", () => {
        const days = Number(button.dataset.days);
        autoDeleteDays =
          days === 7 || days === 14 || days === 30 ? days : 0;
        renderAutoDelete();
      });
    }
    renderAutoDelete();

    const renderHotkeys = (): void => {
      hotkeyList.replaceChildren();
      for (const item of draft) {
        const row = document.createElement("div");
        row.className = "hotkey-row";
        const label = document.createElement("div");
        label.className = "hotkey-label";
        label.innerHTML = `<span class="hotkey-action"></span><span class="hotkey-description"></span>`;
        label.querySelector<HTMLElement>(".hotkey-action")!.textContent =
          actionLabel(item.action);
        label.querySelector<HTMLElement>(".hotkey-description")!.textContent =
          actionDescription(item.action);
        const recorder = document.createElement("button");
        recorder.type = "button";
        recorder.className = "hotkey-recorder";
        recorder.dataset.action = item.action;
        if (recording === item.action) {
          recorder.classList.add("recording");
          recorder.textContent = t("pressShortcut");
        } else {
          recorder.textContent = item.pretty;
        }
        recorder.addEventListener("click", () => {
          recording = item.action;
          errorEl.textContent = "";
          renderHotkeys();
        });
        row.append(label, recorder);
        hotkeyList.append(row);
      }
    };

    const cancelRecording = (): void => {
      recording = null;
      renderHotkeys();
    };

    const captureHotkey = async (event: KeyboardEvent): Promise<void> => {
      if (!recording) return;
      event.preventDefault();
      event.stopPropagation();
      const code = event.code || "";
      if (!code || isModifierCode(code)) return;
      if (code === "Escape") {
        cancelRecording();
        return;
      }
      if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isFunctionKey(code)
      ) {
        showError(t("holdModifier"));
        return;
      }
      const parts: string[] = [];
      if (event.metaKey) parts.push("CommandOrControl");
      if (event.ctrlKey) parts.push("Control");
      if (event.altKey) parts.push("Alt");
      if (event.shiftKey) parts.push("Shift");
      parts.push(code);
      const candidate = parts.join("+");
      const target = draft.find((item) => item.action === recording);
      try {
        const result = await api.validateAccelerator(candidate);
        if (!target) return;
        target.accelerator = result.accelerator;
        target.pretty = result.pretty;
        recording = null;
        showError("");
        renderHotkeys();
      } catch (error) {
        showError(String(error));
      }
    };

    panel.onkeydown = (event) => {
      if (recording) void captureHotkey(event);
    };

    opacityInput.addEventListener("input", () => {
      opacity = Number(opacityInput.value);
      opacityValue.textContent = `${opacity}%`;
      opacityInput.style.setProperty("--fill", `${((opacity - 15) / 80) * 100}%`);
    });
    opacityInput.style.setProperty("--fill", `${((opacity - 15) / 80) * 100}%`);

    panel.querySelectorAll("[data-close]").forEach((button) => {
      button.addEventListener("click", () =>
        overlay.dispatchEvent(new CustomEvent("nori:close")),
      );
    });

    panel.querySelector("#reset-defaults")?.addEventListener("click", () => {
      for (const item of draft) {
        const fallback = DEFAULTS[item.action];
        item.accelerator = fallback.accelerator;
        item.pretty = fallback.pretty;
      }
      opacity = 45;
      opacityInput.value = "45";
      opacityValue.textContent = "45%";
      opacityInput.style.setProperty("--fill", "37.5%");
      trayMode = "always";
      renderTrayMode();
      whisperModel = "large";
      renderWhisperModel();
      closeMode = "hide";
      renderCloseMode();
      autoDeleteDays = 0;
      renderAutoDelete();
      appearance = { ...DEFAULT_APPEARANCE };
      previewAppearance();
      showError("");
      renderHotkeys();
    });

    panel.querySelector("#check-permissions")?.addEventListener("click", () => {
      overlay.dispatchEvent(new CustomEvent("nori:close"));
      openOnboarding();
    });

    panel.querySelector("#reveal-folder")?.addEventListener("click", async () => {
      try {
        await api.openNotesFolder();
      } catch (error) {
        showToast(String(error), "danger");
      }
    });

    saveButton.addEventListener("click", async () => {
      if (recording) {
        showError(t("finishShortcut"));
        return;
      }
      saveButton.disabled = true;
      saveButton.textContent = t("savingButton");
      const hotkeys = Object.fromEntries(
        draft.map((item) => [item.action, item.accelerator]),
      );
      try {
        const modelFile =
          whisperModel === "small"
            ? "ggml-small.bin"
            : "ggml-large-v3-turbo-q5_0.bin";
        const config = await api.updateSettings({
          hotkeys,
          ghost_opacity: opacity / 100,
          tray_mode: trayMode,
          whisper_model: modelFile,
          language,
          close_button_mode: closeMode,
          auto_delete_days: autoDeleteDays,
          theme: appearance.theme,
          accent: appearance.accent,
          font_family: appearance.font_family,
          editor_font_size: appearance.editor_font_size,
          dark_shade: appearance.dark_shade,
          light_shade: appearance.light_shade,
        });
        saved = true;
        window.__nori.setConfig(config);
        window.__nori.applyLanguage(config.language);
        showToast(t("settingsSaved"), "success");
        overlayEl = null;
        overlay.dispatchEvent(new CustomEvent("nori:close"));
      } catch (error) {
        showError(String(error));
        saveButton.disabled = false;
        saveButton.textContent = t("saveChanges");
      }
    });

    renderHotkeys();
    renderLanguage();
    activateTab(activeTab, false);
  };

  render();
  panel
    .querySelector<HTMLButtonElement>(`.settings-tab[data-tab="${activeTab}"]`)
    ?.focus({ preventScroll: true });
}
