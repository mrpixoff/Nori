import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  Appearance,
  Bootstrap,
  CalcLine,
  CloseButtonMode,
  ConfigView,
  GhostStatus,
  NoteMeta,
  PermissionKind,
  PermissionStatus,
  QrResult,
  RenameResult,
  SaveResult,
  SwitchResult,
  TrayMode,
} from "./types";

export const api = {
  bootstrap: () => invoke<Bootstrap>("bootstrap"),
  saveNote: (name: string, content: string) =>
    invoke<SaveResult>("save_note", { name, content }),
  createNote: (title: string) => invoke<NoteMeta>("create_note", { title }),
  renameNote: (name: string, title: string) =>
    invoke<RenameResult>("rename_note", { name, title }),
  deleteNote: (name: string, permanent = false) =>
    invoke<SwitchResult>("delete_note", { name, permanent }),
  switchNote: (name: string) => invoke<SwitchResult>("switch_note", { name }),
  listNotes: (query?: string) =>
    invoke<NoteMeta[]>("list_notes", { query: query ?? null }),
  setTemp: (name: string, temp: boolean) =>
    invoke<SaveResult>("set_temp", { name, temp }),
  settings: () => invoke<ConfigView>("settings_snapshot"),
  updateSettings: (update: {
    hotkeys?: Record<string, string> | null;
    ghost_opacity?: number | null;
    tray_mode?: TrayMode | null;
    whisper_model?: string | null;
    language?: "en" | "ru" | null;
    close_button_mode?: CloseButtonMode | null;
    auto_delete_days?: 0 | 7 | 14 | 30 | null;
    theme?: Appearance["theme"] | null;
    accent?: Appearance["accent"] | null;
    font_family?: Appearance["font_family"] | null;
    editor_font_size?: number | null;
    dark_shade?: Appearance["dark_shade"] | null;
    light_shade?: Appearance["light_shade"] | null;
  }) =>
    invoke<ConfigView>("update_settings", { update }),
  hide: () => invoke<void>("hide_window"),
  saveTabs: (tabs: string[], active: string) =>
    invoke<ConfigView>("save_tabs", { tabs, active }),
  completeOnboarding: () => invoke<ConfigView>("complete_onboarding"),
  permissionStatus: () => invoke<PermissionStatus>("permission_status"),
  requestPermission: (kind: PermissionKind) =>
    invoke<PermissionStatus>("request_permission", { kind }),
  show: () => invoke<void>("show_window"),
  toggle: () => invoke<void>("toggle_window"),
  quit: () => invoke<void>("quit_app"),
  calculate: (lines: string[]) => invoke<CalcLine[]>("calculate_lines", { lines }),
  toggleGhost: () => invoke<GhostStatus>("toggle_ghost"),
  ghostStatus: () => invoke<GhostStatus>("ghost_status"),
  smartClip: () => invoke<string>("smart_clip"),
  ocr: () => invoke<string>("ocr_to_note"),
  toggleRecording: () =>
    invoke<{ recording: boolean; seconds: number }>("toggle_recording"),
  qr: (text: string) => invoke<QrResult>("make_qr", { text }),
  validateAccelerator: (input: string) =>
    invoke<{ accelerator: string; pretty: string }>("validate_accelerator", { input }),
  openNotesFolder: () => invoke<string>("open_notes_folder"),
  saveClipboardImage: () => invoke<string | null>("save_clipboard_image"),
  importImage: (path: string) => invoke<string>("import_image", { path }),
  deleteAsset: (path: string) => invoke<void>("delete_asset", { path }),
  saveBoardClipboardImage: () => invoke<string | null>("save_board_clipboard_image"),
  importBoardImage: (path: string) => invoke<string>("import_board_image", { path }),
  importBoardPdf: (path: string) => invoke<string[]>("import_board_pdf", { path }),
  importBoardImageBytes: (bytes: number[]) =>
    invoke<string>("import_board_image_bytes", { bytes }),
  importBoardPdfBytes: (bytes: number[]) =>
    invoke<string[]>("import_board_pdf_bytes", { bytes }),
  deleteBoardAsset: (path: string) => invoke<void>("delete_board_asset", { path }),
  pickBoardFiles: () => invoke<string[]>("pick_board_files"),
  exportBoardPng: (name: string, bytes: number[]) =>
    invoke<string | null>("export_board_png", { name, bytes }),
  openExternalNote: () => invoke<SwitchResult | null>("open_external_note"),
  exportNoteAs: (name: string, content: string) =>
    invoke<string | null>("export_note_as", { name, content }),
  nativeInsertReady: (id: number, error: string | null = null) =>
    invoke<void>("native_insert_ready", { id, error }),
};

export function onFocusEditor(handler: () => void): Promise<UnlistenFn> {
  return listen("nori://focus-editor", handler);
}

export function onGlobalAction(
  handler: (action: string) => void,
): Promise<UnlistenFn> {
  return listen<string>("nori://global-action", (event) => handler(event.payload));
}

export function onNotesChanged(handler: () => void): Promise<UnlistenFn> {
  return listen("nori://notes-changed", handler);
}

export function onNoteUpdatedFromDisk(
  handler: (note: string, content: string, block?: string) => void,
): Promise<UnlistenFn> {
  return listen<{ note: string; content: string; block?: string }>(
    "nori://note-updated-from-disk",
    (event) => handler(event.payload.note, event.payload.content, event.payload.block),
  );
}

export function onTrayNewNote(handler: () => void): Promise<UnlistenFn> {
  return listen("nori://tray-new-note", handler);
}

export function onOpenSettings(handler: () => void): Promise<UnlistenFn> {
  return listen("nori://open-settings", handler);
}

export function onToast(
  handler: (message: string, tone: string) => void,
): Promise<UnlistenFn> {
  return listen<{ message: string; tone: string }>("nori://toast", (event) =>
    handler(event.payload.message, event.payload.tone),
  );
}

export function onRecording(
  handler: (payload: Record<string, unknown>) => void,
): Promise<UnlistenFn> {
  return listen<Record<string, unknown>>("nori://recording", (event) =>
    handler(event.payload),
  );
}

export function onTranscription(
  handler: (payload: Record<string, unknown>) => void,
): Promise<UnlistenFn> {
  return listen<Record<string, unknown>>("nori://transcription", (event) =>
    handler(event.payload),
  );
}

export function onNativeState(handler: () => void): Promise<UnlistenFn> {
  return listen("nori://state-changed", handler);
}

export function onGhostChanged(
  handler: (status: GhostStatus) => void,
): Promise<UnlistenFn> {
  return listen<GhostStatus>("nori://ghost-changed", (event) =>
    handler(event.payload),
  );
}

export function onNativeInsertPrepare(
  handler: (id: number) => void,
): Promise<UnlistenFn> {
  return listen<{ id: number }>("nori://native-insert-prepare", (event) =>
    handler(event.payload.id),
  );
}

export function onQuitRequested(handler: () => void): Promise<UnlistenFn> {
  return listen("nori://quit-requested", () => handler());
}
