import { api } from "./api";
import { getLanguage, t } from "./i18n";
import type { Lang } from "./i18n";
import { openOnboarding } from "./onboarding";
import { createOverlay, showToast } from "./overlay";
import type { ActionKey, CloseButtonMode, HotkeyView } from "./types";
type AutoDeleteDays = 0 | 7 | 14 | 30;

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

let overlayEl: HTMLElement | null = null;

function isModifierCode(code: string): boolean {
  return ["MetaLeft", "MetaRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "CapsLock"].includes(code);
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

  const overlay = createOverlay(
    "settings-overlay",
    () => {
      overlayEl = null;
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

    <section class="settings-section">
      <div class="section-label">${t("globalHotkeys")} <span>${t("pressCombination")}</span></div>
      <div class="hotkey-list" id="hotkey-list"></div>
      <p class="settings-error" id="settings-error" role="alert"></p>
    </section>

    <section class="settings-section">
      <div class="section-label">${t("language")} <span>${t("languageHint")}</span></div>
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
    const trayModeEl = panel.querySelector<HTMLElement>("#tray-mode")!;
    const whisperModelEl = panel.querySelector<HTMLElement>("#whisper-model")!;
    const languageEl = panel.querySelector<HTMLElement>("#language")!;
    const closeModeEl = panel.querySelector<HTMLElement>("#close-mode")!;
    const autoDeleteEl = panel.querySelector<HTMLElement>("#auto-delete")!;
    const saveButton = panel.querySelector<HTMLButtonElement>("#save-settings")!;

    const showError = (message: string): void => {
      errorEl.textContent = message;
    };

    const renderTrayMode = (): void => {
      for (const button of Array.from(trayModeEl.querySelectorAll<HTMLButtonElement>("button"))) {
        button.classList.toggle("active", button.dataset.mode === trayMode);
        button.setAttribute("aria-pressed", String(button.dataset.mode === trayMode));
      }
    };

    for (const button of Array.from(trayModeEl.querySelectorAll<HTMLButtonElement>("button"))) {
      button.addEventListener("click", () => {
        trayMode = button.dataset.mode === "recording"
          ? "recording"
          : button.dataset.mode === "hidden"
            ? "hidden"
            : "always";
        renderTrayMode();
      });
    }
    renderTrayMode();

    const renderWhisperModel = (): void => {
      for (const button of Array.from(whisperModelEl.querySelectorAll<HTMLButtonElement>("button"))) {
        button.classList.toggle("active", button.dataset.model === whisperModel);
        button.setAttribute("aria-pressed", String(button.dataset.model === whisperModel));
      }
    };

    for (const button of Array.from(whisperModelEl.querySelectorAll<HTMLButtonElement>("button"))) {
      button.addEventListener("click", () => {
        whisperModel = button.dataset.model === "large" ? "large" : "small";
        renderWhisperModel();
      });
    }
    renderWhisperModel();

    const renderLanguage = (): void => {
      for (const button of Array.from(languageEl.querySelectorAll<HTMLButtonElement>("button"))) {
        button.classList.toggle("active", button.dataset.language === language);
        button.setAttribute("aria-pressed", String(button.dataset.language === language));
      }
    };

    for (const button of Array.from(languageEl.querySelectorAll<HTMLButtonElement>("button"))) {
      button.addEventListener("click", async () => {
        const next: Lang = button.dataset.language === "ru" ? "ru" : "en";
        if (next === language) return;
        language = next;
        // Apply immediately across the shell, overlays and native tray, then
        // persist so the choice survives relaunch.
        window.__nori.applyLanguage(next);
        render();
        try {
          const config = await api.updateSettings({ language: next });
          window.__nori.setConfig(config);
        } catch (error) {
          showToast(String(error), "danger");
        }
      });
    }
    renderLanguage();

    const renderCloseMode = (): void => {
      for (const button of Array.from(closeModeEl.querySelectorAll<HTMLButtonElement>("button"))) {
        button.classList.toggle("active", button.dataset.closeMode === closeMode);
        button.setAttribute("aria-pressed", String(button.dataset.closeMode === closeMode));
      }
    };

    for (const button of Array.from(closeModeEl.querySelectorAll<HTMLButtonElement>("button"))) {
      button.addEventListener("click", () => {
        closeMode = button.dataset.closeMode === "delete" ? "delete" : "hide";
        renderCloseMode();
      });
    }
    renderCloseMode();

    const renderAutoDelete = (): void => {
      for (const button of Array.from(autoDeleteEl.querySelectorAll<HTMLButtonElement>("button"))) {
        const active = Number(button.dataset.days) === autoDeleteDays;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      }
    };

    for (const button of Array.from(autoDeleteEl.querySelectorAll<HTMLButtonElement>("button"))) {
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
      if (!event.metaKey && !event.ctrlKey && !event.altKey && !isFunctionKey(code)) {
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
      button.addEventListener("click", () => overlay.dispatchEvent(new CustomEvent("nori:close")));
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
          whisperModel === "small" ? "ggml-small.bin" : "ggml-large-v3-turbo-q5_0.bin";
        const config = await api.updateSettings({
          hotkeys,
          ghost_opacity: opacity / 100,
          tray_mode: trayMode,
          whisper_model: modelFile,
          language,
          close_button_mode: closeMode,
          auto_delete_days: autoDeleteDays,
        });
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
  };

  render();
  panel.querySelector<HTMLInputElement>("#opacity")?.focus();
}
