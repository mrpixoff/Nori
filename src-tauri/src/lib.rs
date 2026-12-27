//! Nori — headless, keyboard-first macOS notebook.

mod audio;
mod calculator;
mod config;
mod hotkeys;
mod i18n;
mod macos_native;
mod notes;
mod qr;
mod transcribe;
mod tray;

use config::{
    Accent, Action, CloseButtonMode, DarkShade, FontFamily, Hotkeys, Language, LightShade,
    NoriConfig, Theme, TrayMode,
};
use hotkeys::HotkeyService;
use notes::{NoteMeta, NotesStore, SaveResult};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

pub struct AppState {
    pub notes: NotesStore,
    pub config: Mutex<NoriConfig>,
    pub active_note: Mutex<Option<String>>,
    pub ghost: Mutex<bool>,
    pub recorder: Mutex<Option<audio::Recorder>>,
}

pub struct HotkeyState(pub Mutex<Option<HotkeyService>>);

#[derive(Debug, Serialize)]
pub struct HotkeyView {
    pub action: Action,
    pub label: String,
    pub accelerator: String,
    pub pretty: String,
}

#[derive(Debug, Serialize)]
pub struct ConfigView {
    pub hotkeys: Vec<HotkeyView>,
    pub ghost_opacity: f64,
    pub active_note: Option<String>,
    pub whisper_model: String,
    pub tray_mode: TrayMode,
    pub open_tabs: Vec<String>,
    pub active_tab: Option<String>,
    pub onboarding_completed: bool,
    pub language: Language,
    pub close_button_mode: CloseButtonMode,
    pub auto_delete_days: u32,
    pub theme: Theme,
    pub accent: Accent,
    pub font_family: FontFamily,
    pub editor_font_size: u8,
    pub dark_shade: DarkShade,
    pub light_shade: LightShade,
}

#[derive(Debug, Serialize)]
pub struct Bootstrap {
    pub note: String,
    pub content: String,
    pub notes: Vec<NoteMeta>,
    pub config: ConfigView,
    pub temp_remaining_secs: Option<i64>,
    pub saved_ms: i64,
    pub notes_root: String,
}

#[derive(Debug, Serialize)]
pub struct SwitchResult {
    pub note: String,
    pub content: String,
    pub temp_remaining_secs: Option<i64>,
    pub notes: Vec<NoteMeta>,
}

#[derive(Debug, Serialize)]
pub struct RenameResult {
    pub renamed: String,
    pub note: String,
    pub content: String,
    pub temp_remaining_secs: Option<i64>,
    pub notes: Vec<NoteMeta>,
}

#[derive(Debug, Serialize)]
pub struct QrResult {
    pub svg: String,
    pub payload: String,
    pub truncated: bool,
}

#[derive(Debug, Serialize)]
pub struct HotkeyValidation {
    pub accelerator: String,
    pub pretty: String,
}

#[derive(Debug, Deserialize)]
pub struct SettingsUpdate {
    pub hotkeys: Option<Hotkeys>,
    pub ghost_opacity: Option<f64>,
    pub tray_mode: Option<TrayMode>,
    pub whisper_model: Option<String>,
    pub language: Option<Language>,
    pub close_button_mode: Option<CloseButtonMode>,
    pub auto_delete_days: Option<u32>,
    pub theme: Option<Theme>,
    pub accent: Option<Accent>,
    pub font_family: Option<FontFamily>,
    pub editor_font_size: Option<u8>,
    pub dark_shade: Option<DarkShade>,
    pub light_shade: Option<LightShade>,
}

fn config_view(config: &NoriConfig) -> ConfigView {
    ConfigView {
        hotkeys: config
            .hotkeys
            .pairs()
            .into_iter()
            .map(|(action, accelerator)| HotkeyView {
                action,
                label: action.label(config.language).to_string(),
                pretty: hotkeys::pretty_accelerator(&accelerator),
                accelerator,
            })
            .collect(),
        ghost_opacity: config.ghost_opacity,
        active_note: config.active_note.clone(),
        whisper_model: config.whisper_model.clone(),
        tray_mode: config.tray_mode,
        open_tabs: config.open_tabs.clone(),
        active_tab: config.active_tab.clone(),
        onboarding_completed: config.onboarding_completed,
        language: config.language,
        close_button_mode: config.close_button_mode,
        auto_delete_days: config.auto_delete_days,
        theme: config.theme,
        accent: config.accent,
        font_family: config.font_family,
        editor_font_size: config.editor_font_size,
        dark_shade: config.dark_shade,
        light_shade: config.light_shade,
    }
}

fn current_switch_result(state: &AppState) -> Result<SwitchResult, String> {
    let name = state
        .active_note
        .lock()
        .map_err(|_| "state poisoned".to_string())?
        .clone()
        .ok_or_else(|| "no active note".to_string())?;
    let content = state.notes.read(&name)?;
    Ok(SwitchResult {
        temp_remaining_secs: state.notes.temp_remaining_secs(&name),
        note: name,
        content,
        notes: state.notes.list()?,
    })
}

fn bootstrap_for(state: &AppState) -> Result<Bootstrap, String> {
    let note = state
        .active_note
        .lock()
        .map_err(|_| "state poisoned".to_string())?
        .clone()
        .ok_or_else(|| "no active note".to_string())?;
    let content = state.notes.read(&note)?;
    let notes = state.notes.list()?;
    let config = state
        .config
        .lock()
        .map_err(|_| "state poisoned".to_string())?
        .clone();
    let temp_remaining_secs = state.notes.temp_remaining_secs(&note);
    let saved_ms = notes
        .iter()
        .find(|meta| meta.name == note)
        .map(|meta| meta.modified_ms)
        .unwrap_or(0);
    Ok(Bootstrap {
        note,
        content,
        notes,
        config: config_view(&config),
        temp_remaining_secs,
        saved_ms,
        notes_root: state.notes.root().display().to_string(),
    })
}

#[tauri::command]
fn bootstrap(state: State<'_, AppState>) -> Result<Bootstrap, String> {
    bootstrap_for(&state)
}

#[tauri::command]
fn save_note(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    content: String,
) -> Result<SaveResult, String> {
    let result = state.notes.save(&name, &content)?;
    if result.name != name {
        // Autosave renamed the file from its `# heading`. Keep the active note
        // and persisted tabs pointing at the new name.
        {
            let mut active = state
                .active_note
                .lock()
                .map_err(|_| "state poisoned".to_string())?;
            if active.as_deref() == Some(name.as_str()) {
                *active = Some(result.name.clone());
            }
        }
        audio::retarget_recording(&app, &name, &result.name);
        persist_active_note(&state);
        mutate_tabs(&state, |config| {
            if let Some(tab) = config.open_tabs.iter_mut().find(|tab| **tab == name) {
                *tab = result.name.clone();
            }
            if config.active_tab.as_deref() == Some(name.as_str()) {
                config.active_tab = Some(result.name.clone());
            }
        });
        let _ = app.emit("nori://notes-changed", ());
    }
    Ok(result)
}

#[tauri::command]
fn create_note(
    app: AppHandle,
    state: State<'_, AppState>,
    title: String,
) -> Result<NoteMeta, String> {
    let meta = state.notes.create(&title)?;
    *state
        .active_note
        .lock()
        .map_err(|_| "state poisoned".to_string())? = Some(meta.name.clone());
    persist_active_note(&state);
    let _ = app.emit("nori://notes-changed", ());
    Ok(meta)
}

#[tauri::command]
fn rename_note(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    title: String,
) -> Result<RenameResult, String> {
    let new_name = state.notes.rename_manual(&name, &title)?;
    {
        let mut active = state
            .active_note
            .lock()
            .map_err(|_| "state poisoned".to_string())?;
        if active.as_deref() == Some(name.as_str()) {
            *active = Some(new_name.clone());
        }
    }
    audio::retarget_recording(&app, &name, &new_name);
    persist_active_note(&state);
    mutate_tabs(&state, |config| {
        if let Some(tab) = config.open_tabs.iter_mut().find(|tab| **tab == name) {
            *tab = new_name.clone();
        }
        if config.active_tab.as_deref() == Some(name.as_str()) {
            config.active_tab = Some(new_name.clone());
        }
    });
    let result = current_switch_result(&state)?;
    let _ = app.emit("nori://notes-changed", ());
    Ok(RenameResult {
        renamed: new_name,
        note: result.note,
        content: result.content,
        temp_remaining_secs: result.temp_remaining_secs,
        notes: result.notes,
    })
}

#[tauri::command]
fn delete_note(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    permanent: Option<bool>,
) -> Result<SwitchResult, String> {
    let was_active = state
        .active_note
        .lock()
        .map_err(|_| "state poisoned".to_string())?
        .as_deref()
        == Some(name.as_str());
    if permanent.unwrap_or(false) {
        state.notes.delete(&name)?;
    } else {
        state.notes.delete_to_trash(&name)?;
    }
    // Drop the deleted note from the persisted tab set before choosing the
    // replacement, and only fall back to tabs that are still open.
    mutate_tabs(&state, |config| {
        config.open_tabs.retain(|tab| tab != &name);
    });
    if was_active {
        let available: std::collections::HashSet<String> = state
            .notes
            .list()?
            .into_iter()
            .map(|note| note.name)
            .collect();
        let open_next = state
            .config
            .lock()
            .map_err(|_| "config state poisoned".to_string())?
            .open_tabs
            .iter()
            .find(|tab| available.contains(*tab))
            .cloned();
        let next = match open_next {
            Some(tab) => tab,
            // Closing/deleting the last open tab always opens a clean sheet
            // instead of quietly loading some older note from disk.
            None => state.notes.create("Untitled")?.name,
        };
        *state
            .active_note
            .lock()
            .map_err(|_| "state poisoned".to_string())? = Some(next);
    }
    persist_active_note(&state);
    let result = current_switch_result(&state)?;
    let _ = app.emit("nori://notes-changed", ());
    Ok(result)
}

#[tauri::command]
fn switch_note(state: State<'_, AppState>, name: String) -> Result<SwitchResult, String> {
    let content = state.notes.read(&name)?;
    *state
        .active_note
        .lock()
        .map_err(|_| "state poisoned".to_string())? = Some(name.clone());
    persist_active_note(&state);
    Ok(SwitchResult {
        note: name.clone(),
        content,
        temp_remaining_secs: state.notes.temp_remaining_secs(&name),
        notes: state.notes.list()?,
    })
}

#[tauri::command]
fn list_notes(state: State<'_, AppState>, query: Option<String>) -> Result<Vec<NoteMeta>, String> {
    match query {
        Some(query) if !query.trim().is_empty() => state.notes.search(&query),
        _ => state.notes.list(),
    }
}

#[tauri::command]
fn set_temp(state: State<'_, AppState>, name: String, temp: bool) -> Result<SaveResult, String> {
    let result = state.notes.set_temp(&name, temp)?;
    Ok(result)
}

#[tauri::command]
fn purge_temp_notes(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let active = state
        .active_note
        .lock()
        .map_err(|_| "state poisoned".to_string())?
        .clone();
    state.notes.purge_expired(active.as_deref())
}

#[tauri::command]
fn settings_snapshot(state: State<'_, AppState>) -> Result<ConfigView, String> {
    let config = state
        .config
        .lock()
        .map_err(|_| "state poisoned".to_string())?
        .clone();
    Ok(config_view(&config))
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    hotkeys_state: State<'_, HotkeyState>,
    update: SettingsUpdate,
) -> Result<ConfigView, String> {
    // Normalise and register hotkeys first, outside the config lock. If the
    // new shortcut set cannot be registered the whole update is aborted and
    // neither the config file nor the in-memory state changes.
    let normalized_hotkeys = if let Some(hotkeys) = update.hotkeys {
        let mut normalized = hotkeys.clone();
        for action in Action::ALL {
            let canonical = hotkeys::normalize_accelerator(hotkeys.get(action))?;
            normalized.set(action, canonical);
        }
        normalized.validate_unique()?;
        let registered = hotkeys_state
            .0
            .lock()
            .map_err(|_| "hotkey state poisoned".to_string())?;
        if let Some(service) = registered.as_ref() {
            service.register(&normalized)?;
        }
        Some(normalized)
    } else {
        None
    };

    // Hold the config mutex for the entire read-modify-write so a concurrent
    // `persist_active_note` / `save_tabs` / `mutate_tabs` cannot write
    // between our clone and our `save_to`, rolling active_note/open_tabs back
    // to stale values on disk (BUG-3). The guard is the in-memory state, so
    // mutating through it and saving is one atomic step.
    let (tray_changed, language_changed, ghost_opacity) = {
        let mut config = state
            .config
            .lock()
            .map_err(|_| "state poisoned".to_string())?;

        if let Some(hotkeys) = normalized_hotkeys {
            config.hotkeys = hotkeys;
        }

        if let Some(opacity) = update.ghost_opacity {
            config.ghost_opacity = opacity;
        }
        if let Some(tray_mode) = update.tray_mode {
            config.tray_mode = tray_mode;
        }
        if let Some(model) = update.whisper_model {
            let trimmed = model.trim();
            if !trimmed.is_empty() {
                config.whisper_model = trimmed.to_string();
            }
        }
        if let Some(language) = update.language {
            config.language = language;
        }
        if let Some(mode) = update.close_button_mode {
            config.close_button_mode = mode;
        }
        if let Some(days) = update.auto_delete_days {
            config.auto_delete_days = days;
        }
        if let Some(theme) = update.theme {
            config.theme = theme;
        }
        if let Some(accent) = update.accent {
            config.accent = accent;
        }
        if let Some(family) = update.font_family {
            config.font_family = family;
        }
        if let Some(size) = update.editor_font_size {
            config.editor_font_size = size;
        }
        if let Some(shade) = update.dark_shade {
            config.dark_shade = shade;
        }
        if let Some(shade) = update.light_shade {
            config.light_shade = shade;
        }
        config.normalize();

        let path = config::config_path()?;
        config.save_to(&path)?;

        let tray_changed = update.tray_mode.is_some();
        let language_changed = update.language.is_some();
        (tray_changed, language_changed, update.ghost_opacity)
    };

    // Side effects that re-read the (already updated) state run after the
    // config lock is released; calling them while holding the lock would
    // self-deadlock because they lock config again.
    if let Some(opacity) = ghost_opacity {
        macos_native::refresh_ghost_opacity(&app, opacity);
    }
    if tray_changed {
        tray::apply_mode(&app);
    }
    if language_changed {
        if let Err(error) = tray::rebuild(&app) {
            eprintln!("[nori] cannot rebuild tray menu: {error}");
        }
    }
    emit_native_state(&app);

    let view = state
        .config
        .lock()
        .map_err(|_| "state poisoned".to_string())?
        .clone();
    Ok(config_view(&view))
}

#[tauri::command]
fn save_tabs(
    state: State<'_, AppState>,
    tabs: Vec<String>,
    active: String,
) -> Result<ConfigView, String> {
    let available: std::collections::HashSet<String> = state
        .notes
        .list()?
        .into_iter()
        .map(|note| note.name)
        .collect();
    let mut seen = std::collections::HashSet::new();
    let mut open: Vec<String> = tabs
        .into_iter()
        .filter(|name| available.contains(name) && seen.insert(name.clone()))
        .collect();
    if available.contains(&active) && !open.contains(&active) {
        open.push(active.clone());
    }

    // Mutate and persist in one critical section so a concurrent
    // `persist_active_note` / `update_settings` cannot write between the
    // clone and the `save_to` (BUG-3).
    let view = {
        let mut config = state
            .config
            .lock()
            .map_err(|_| "state poisoned".to_string())?;
        config.open_tabs = open;
        config.active_tab = Some(active.clone());
        config.active_note = Some(active);
        config.normalize();
        let path = config::config_path()?;
        config.save_to(&path)?;
        config_view(&config)
    };
    Ok(view)
}

#[tauri::command]
fn complete_onboarding(state: State<'_, AppState>) -> Result<ConfigView, String> {
    let view = {
        let mut config = state
            .config
            .lock()
            .map_err(|_| "state poisoned".to_string())?;
        config.onboarding_completed = true;
        let path = config::config_path()?;
        config.save_to(&path)?;
        config_view(&config)
    };
    Ok(view)
}

#[tauri::command]
fn permission_status() -> macos_native::PermissionStatus {
    macos_native::permission_status_impl()
}

#[tauri::command]
fn request_permission(kind: String) -> Result<macos_native::PermissionStatus, String> {
    macos_native::request_permission_impl(&kind)
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn show_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn toggle_window(app: AppHandle) {
    toggle_main_window(&app);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    // Stop audio capture and save whatever was recorded before shutting down.
    audio::stop_recording_for_quit(&app);
    app.exit(0);
}

#[tauri::command]
fn native_insert_ready(id: u64, error: Option<String>) {
    macos_native::complete_frontend_flush(id, error);
}

#[tauri::command]
fn toggle_ghost(app: AppHandle) -> Result<macos_native::GhostStatus, String> {
    macos_native::toggle_ghost_impl(&app)
}

#[tauri::command]
fn ghost_status(app: AppHandle) -> Result<macos_native::GhostStatus, String> {
    macos_native::ghost_status_impl(&app)
}

#[tauri::command]
async fn smart_clip(app: AppHandle) -> Result<String, String> {
    macos_native::smart_clip_impl(&app)
}

#[tauri::command]
async fn ocr_to_note(app: AppHandle) -> Result<String, String> {
    macos_native::ocr_impl(&app)
}

#[tauri::command]
fn toggle_recording(app: AppHandle) -> Result<audio::RecordState, String> {
    audio::toggle_recording_impl(&app)
}

#[tauri::command]
fn validate_accelerator(input: String) -> Result<HotkeyValidation, String> {
    let accelerator = hotkeys::normalize_accelerator(&input)?;
    Ok(HotkeyValidation {
        pretty: hotkeys::pretty_accelerator(&accelerator),
        accelerator,
    })
}

#[tauri::command]
fn calculate_lines(lines: Vec<String>) -> Vec<calculator::CalcLine> {
    calculator::calculate_lines(&lines)
}

#[tauri::command]
fn make_qr(text: String) -> Result<QrResult, String> {
    let render = qr::render_svg(&text)?;
    Ok(QrResult {
        svg: render.svg,
        payload: render.payload,
        truncated: render.truncated,
    })
}

#[tauri::command]
fn open_notes_folder(state: State<'_, AppState>) -> Result<String, String> {
    state.notes.ensure_root()?;
    let path = state.notes.root().display().to_string();
    std::process::Command::new("open")
        .arg(&path)
        .spawn()
        .map_err(|e| format!("cannot open Finder: {e}"))?;
    Ok(path)
}

/// Save the image currently on the macOS pasteboard and return its relative
/// markdown path. `None` means the pasteboard does not hold an image.
#[tauri::command]
fn save_clipboard_image(state: State<'_, AppState>) -> Result<Option<String>, String> {
    match macos_native::clipboard_image_png() {
        Some(bytes) => Ok(Some(state.notes.save_image_bytes(&bytes)?)),
        None => Ok(None),
    }
}

/// Import a file dropped onto the Nori window, converting it to PNG.
#[tauri::command]
fn import_image(state: State<'_, AppState>, path: String) -> Result<String, String> {
    state.notes.save_image_file(std::path::Path::new(&path))
}

#[tauri::command]
fn delete_asset(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state.notes.delete_asset(&path)
}

/// Save the image currently on the macOS pasteboard into board assets.
#[tauri::command]
fn save_board_clipboard_image(state: State<'_, AppState>) -> Result<Option<String>, String> {
    match macos_native::clipboard_image_png() {
        Some(bytes) => Ok(Some(state.notes.save_board_asset_bytes(&bytes, "png")?)),
        None => Ok(None),
    }
}

/// Import an image dropped or picked for the board into `.board-assets/`.
#[tauri::command]
fn import_board_image(state: State<'_, AppState>, path: String) -> Result<String, String> {
    state
        .notes
        .save_board_image_file(std::path::Path::new(&path))
}

/// Rasterize every PDF page into board images.
#[tauri::command]
fn import_board_pdf(state: State<'_, AppState>, path: String) -> Result<Vec<String>, String> {
    state
        .notes
        .save_board_pdf(std::path::Path::new(&path))
}

/// Import board image bytes from a native file input into `.board-assets/`.
#[tauri::command]
fn import_board_image_bytes(
    state: State<'_, AppState>,
    bytes: Vec<u8>,
) -> Result<String, String> {
    state.notes.save_board_image_bytes(&bytes)
}

/// Rasterize board PDF bytes from a native file input into board images.
#[tauri::command]
fn import_board_pdf_bytes(
    state: State<'_, AppState>,
    bytes: Vec<u8>,
) -> Result<Vec<String>, String> {
    state.notes.save_board_pdf_bytes(&bytes)
}

#[tauri::command]
fn delete_board_asset(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state.notes.delete_board_asset(&path)
}

/// Native multi-select picker for board images and PDFs.
#[tauri::command(async)]
fn pick_board_files(app: AppHandle) -> Result<Vec<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(macos_native::pick_board_files());
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())?
}

/// Export board PNG bytes through the native macOS save panel.
#[tauri::command(async)]
fn export_board_png(
    app: AppHandle,
    name: String,
    bytes: Vec<u8>,
) -> Result<Option<String>, String> {
    if bytes.is_empty() {
        return Err("empty PNG export".into());
    }
    let default_name = if name.to_ascii_lowercase().ends_with(".png") {
        name
    } else {
        format!("{name}.png")
    };
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(macos_native::pick_save_file_png(&default_name));
    })
    .map_err(|e| e.to_string())?;
    let picked = rx.recv().map_err(|e| e.to_string())??;
    let Some(path) = picked else {
        return Ok(None);
    };
    std::fs::write(&path, &bytes).map_err(|e| format!("cannot write {path}: {e}"))?;
    Ok(Some(path))
}

/// Open a Markdown file picked with the native macOS panel, import it into
/// the notes folder if needed, and switch to it.
#[tauri::command(async)]
fn open_external_note(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<SwitchResult>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(macos_native::pick_open_file());
    })
    .map_err(|e| e.to_string())?;
    let picked = rx.recv().map_err(|e| e.to_string())??;
    let Some(path) = picked else {
        return Ok(None);
    };
    let content = std::fs::read_to_string(&path)
        .map_err(|e| format!("cannot read {path}: {e}"))?;
    let preferred = std::path::Path::new(&path)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("Imported");
    let name = state.notes.import_note(preferred, &content)?;
    *state
        .active_note
        .lock()
        .map_err(|_| "state poisoned".to_string())? = Some(name.clone());
    persist_active_note(&state);
    let _ = app.emit("nori://notes-changed", ());
    Ok(Some(current_switch_result(&state)?))
}

/// Export the active note through the native macOS save panel.
#[tauri::command(async)]
fn export_note_as(
    app: AppHandle,
    name: String,
    content: String,
) -> Result<Option<String>, String> {
    let default_name = if name.ends_with(".md") {
        name
    } else {
        format!("{name}.md")
    };
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(macos_native::pick_save_file(&default_name));
    })
    .map_err(|e| e.to_string())?;
    let picked = rx.recv().map_err(|e| e.to_string())??;
    let Some(path) = picked else {
        return Ok(None);
    };
    std::fs::write(&path, content.as_bytes())
        .map_err(|e| format!("cannot write {path}: {e}"))?;
    Ok(Some(path))
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.center();
        let _ = window.show();
        macos_native::activate_app();
        let _ = window.set_focus();
        let _ = app.emit("nori://focus-editor", ());
    }
}

pub fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let visible = window.is_visible().unwrap_or(false);
        if visible {
            let _ = window.hide();
        } else {
            let _ = window.center();
            let _ = window.show();
            macos_native::activate_app();
            let _ = window.set_focus();
            let _ = app.emit("nori://focus-editor", ());
        }
    }
}

pub(crate) fn persist_active_note(state: &AppState) {
    let active = state.active_note.lock().ok().and_then(|v| v.clone());
    let Ok(mut config) = state.config.lock() else {
        return;
    };
    if config.active_note == active && config.active_tab == active {
        return;
    }
    config.active_note = active.clone();
    config.active_tab = active.clone();
    if let Some(name) = active.as_ref() {
        if !config.open_tabs.contains(name) {
            config.open_tabs.push(name.clone());
        }
    }
    if let Ok(path) = config::config_path() {
        let _ = config.save_to(&path);
    }
}

/// Apply a small change to the persisted tab state without disturbing the
/// rest of the config. Failures are silent: the frontend also syncs tabs.
pub(crate) fn mutate_tabs(state: &AppState, change: impl FnOnce(&mut NoriConfig)) {
    let Ok(mut config) = state.config.lock() else {
        return;
    };
    change(&mut config);
    config.normalize();
    if let Ok(path) = config::config_path() {
        let _ = config.save_to(&path);
    }
}

fn emit_native_state(app: &AppHandle) {
    let _ = app.emit("nori://state-changed", ());
}

fn init_active_note(store: &NotesStore, config: &mut NoriConfig) -> Result<String, String> {
    store.ensure_root()?;
    // Ephemeral notes older than 24h are swept on launch; the last active note is
    // excluded so a user never loses the note they are staring at.
    let keep = config.active_note.clone();
    let _ = store.purge_expired(keep.as_deref());
    if config.auto_delete_days > 0 {
        let _ = store.purge_inactive(
            config.auto_delete_days,
            keep.as_deref(),
            &config.open_tabs,
        );
    }

    if let Some(name) = config.active_note.as_deref() {
        if store.exists(name) {
            return Ok(name.to_string());
        }
    }
    let notes = store.list()?;
    if let Some(first) = notes.first() {
        return Ok(first.name.clone());
    }
    let welcome = store.create("Inbox")?;
    let body = "# Inbox\n\nNori is awake.\n\n- `⌥Space` hides this window\n- `⌘K` opens commands\n- `⌘,` opens settings\n";
    store.save(&welcome.name, body)?;
    Ok(welcome.name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            let notes = NotesStore::default_store()
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            let mut config = NoriConfig::load_or_create()
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            let active = init_active_note(&notes, &mut config)
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            // Tabs now live in config.json. On upgrade the list is empty, so
            // open every note instead of hiding old files.
            let available: Vec<String> = notes
                .list()
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?
                .into_iter()
                .map(|note| note.name)
                .collect();
            config.open_tabs = config::resolve_open_tabs(&config.open_tabs, &available, &active);
            config.active_tab = Some(active.clone());
            config.active_note = Some(active.clone());
            if let Ok(path) = config::config_path() {
                let _ = config.save_to(&path);
            }

            let state = AppState {
                notes,
                config: Mutex::new(config.clone()),
                active_note: Mutex::new(Some(active)),
                ghost: Mutex::new(false),
                recorder: Mutex::new(None),
            };
            app.manage(state);

            if let Err(error) = tray::setup(app.handle()) {
                eprintln!("[nori] tray setup failed: {error}");
            }

            let handle = app.handle().clone();
            let hotkey_service = match HotkeyService::new(handle.clone(), &config.hotkeys) {
                Ok(service) => Some(service),
                Err(error) => {
                    eprintln!("[nori] hotkey registration failed: {error}");
                    let mut fallback = config.hotkeys.clone();
                    fallback.toggle = "CommandOrControl+Shift+KeyK".into();
                    match HotkeyService::new(handle.clone(), &fallback) {
                        Ok(service) => {
                            eprintln!("[nori] fallback shortcut ⌘⇧K registered");
                            show_main_window(&handle);
                            Some(service)
                        }
                        Err(second) => {
                            eprintln!("[nori] fallback failed too: {second}");
                            None
                        }
                    }
                }
            };
            app.manage(HotkeyState(Mutex::new(hotkey_service)));

            if let Some(window) = app.get_webview_window("main") {
                macos_native::configure_window(&window, &config)?;
                let win = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = win.hide();
                    }
                });
            }

            // Background sweeper for ephemeral notes.
            let sweeper_app = app.handle().clone();
            std::thread::Builder::new()
                .name("nori-notes-sweeper".into())
                .spawn(move || loop {
                    std::thread::sleep(std::time::Duration::from_secs(600));
                    let state = sweeper_app.state::<AppState>();
                    let active = state
                        .active_note
                        .lock()
                        .ok()
                        .and_then(|value| value.clone());
                    if let Ok(removed) = state.notes.purge_expired(active.as_deref()) {
                        if !removed.is_empty() {
                            let _ = sweeper_app.emit("nori://notes-changed", removed);
                        }
                    }
                })
                .ok();

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            save_note,
            create_note,
            rename_note,
            delete_note,
            switch_note,
            list_notes,
            set_temp,
            purge_temp_notes,
            settings_snapshot,
            update_settings,
            save_tabs,
            complete_onboarding,
            permission_status,
            request_permission,
            hide_window,
            show_window,
            toggle_window,
            quit_app,
            native_insert_ready,
            open_notes_folder,
            open_external_note,
            export_note_as,
            save_clipboard_image,
            import_image,
            delete_asset,
            save_board_clipboard_image,
            import_board_image,
            import_board_pdf,
            import_board_image_bytes,
            import_board_pdf_bytes,
            delete_board_asset,
            pick_board_files,
            export_board_png,
            validate_accelerator,
            make_qr,
            toggle_ghost,
            ghost_status,
            smart_clip,
            ocr_to_note,
            toggle_recording,
            calculate_lines,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Nori");

    builder.run(|_app, _event| {});
}
