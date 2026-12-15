export interface NoteMeta {
  name: string;
  title: string;
  description: string;
  modified_ms: number;
  size: number;
  temp: boolean;
  created_ms: number;
  expires_ms: number | null;
  preview: string;
}

export type ActionKey = "toggle" | "record" | "ghost" | "clip" | "ocr";

export type TrayMode = "always" | "recording" | "hidden";

export type CloseButtonMode = "hide" | "delete";

export interface HotkeyView {
  action: ActionKey;
  label: string;
  accelerator: string;
  pretty: string;
}

export type Language = "en" | "ru";

export type ThemePref = "system" | "light" | "dark";

export type Accent = "blue" | "indigo" | "emerald" | "amber" | "coral";

export type FontFamily = "system" | "serif" | "mono";

export type DarkShade = "graphite" | "midnight" | "warm_charcoal" | "black";

export type LightShade = "paper" | "white" | "sage" | "mist";

export interface Appearance {
  theme: ThemePref;
  accent: Accent;
  font_family: FontFamily;
  editor_font_size: number;
  dark_shade: DarkShade;
  light_shade: LightShade;
}

export interface ConfigView extends Appearance {
  hotkeys: HotkeyView[];
  ghost_opacity: number;
  active_note: string | null;
  whisper_model: string;
  tray_mode: TrayMode;
  open_tabs: string[];
  active_tab: string | null;
  onboarding_completed: boolean;
  language: Language;
  close_button_mode: CloseButtonMode;
  auto_delete_days: 0 | 7 | 14 | 30;
}

export interface PermissionStatus {
  microphone: boolean;
  accessibility: boolean;
  screen_capture: boolean;
}

export type PermissionKind = "microphone" | "accessibility" | "screen_capture";

export interface Bootstrap {
  note: string;
  content: string;
  notes: NoteMeta[];
  config: ConfigView;
  temp_remaining_secs: number | null;
  saved_ms: number;
  notes_root: string;
}

export interface SaveResult {
  name: string;
  saved_ms: number;
  size: number;
  temp: boolean;
  expires_ms: number | null;
}

export interface SwitchResult {
  note: string;
  content: string;
  temp_remaining_secs: number | null;
  notes: NoteMeta[];
}

export interface RenameResult extends SwitchResult {
  renamed: string;
}

export interface CalcLine {
  line: number;
  source: string;
  expression: string;
  result: string;
}

export interface GhostStatus {
  active: boolean;
  opacity: number;
}

export interface QrResult {
  svg: string;
  payload: string;
  truncated: boolean;
}

export interface RecordingPayload {
  state: "recording" | "processing" | "downloading" | "transcribing" | "idle";
  seconds?: number;
  level?: number;
  message?: string;
  note?: string;
  audio?: string;
  duration?: number;
}

export interface TranscriptionPayload {
  note: string;
  lines: number;
  text: string;
  audio: string;
}

export interface ToastPayload {
  message: string;
  tone?: "info" | "success" | "danger";
}
