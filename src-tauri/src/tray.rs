//! Optional menu-bar (tray) icon: a minimal monochrome Nori ghost.

use crate::config::{Action, Language, NoriConfig, TrayMode};
use crate::{AppState, toggle_main_window};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

const TRAY_ID: &str = "nori-tray";
const TRAY_SIZE: u32 = 44;
/// 44×44 RGBA alpha mask; macOS re-colors template images automatically.
const TRAY_ICON: &[u8] = include_bytes!("../icons/tray.rgba");

fn labels(language: Language) -> TrayLabels {
    match language {
        Language::Ru => TrayLabels {
            toggle: "Показать / Скрыть Nori",
            new_note: "Новая заметка",
            record: "Начать / Остановить запись",
            ocr: "Текст с экрана (OCR)",
            settings: "Настройки…",
            quit: "Выйти из Nori",
            tooltip: "Nori",
        },
        Language::En => TrayLabels {
            toggle: "Show / Hide Nori",
            new_note: "New Note",
            record: "Record / Stop Call",
            ocr: "Capture Text from Screen",
            settings: "Settings…",
            quit: "Quit Nori",
            tooltip: "Nori",
        },
    }
}

struct TrayLabels {
    toggle: &'static str,
    new_note: &'static str,
    record: &'static str,
    ocr: &'static str,
    settings: &'static str,
    quit: &'static str,
    tooltip: &'static str,
}

fn build_menu(app: &AppHandle, language: Language) -> Result<Menu<tauri::Wry>, String> {
    let text = labels(language);
    let toggle = MenuItem::with_id(app, "toggle", text.toggle, true, Some("Alt+Space"))
        .map_err(|e| e.to_string())?;
    let new_note = MenuItem::with_id(app, "new-note", text.new_note, true, Some("CmdOrCtrl+N"))
        .map_err(|e| e.to_string())?;
    let record = MenuItem::with_id(
        app,
        "record",
        text.record,
        true,
        Some("CmdOrCtrl+Shift+R"),
    )
    .map_err(|e| e.to_string())?;
    let ocr = MenuItem::with_id(
        app,
        "ocr",
        text.ocr,
        true,
        Some("Alt+Shift+S"),
    )
    .map_err(|e| e.to_string())?;
    let settings = MenuItem::with_id(app, "settings", text.settings, true, Some("CmdOrCtrl+,"))
        .map_err(|e| e.to_string())?;
    let quit = MenuItem::with_id(app, "quit", text.quit, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let separator = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    Menu::with_items(
        app,
        &[&toggle, &new_note, &record, &ocr, &settings, &separator, &quit],
    )
    .map_err(|e| e.to_string())
}

fn language_of(app: &AppHandle) -> Language {
    app.state::<AppState>()
        .config
        .lock()
        .map(|config: std::sync::MutexGuard<'_, NoriConfig>| config.language)
        .unwrap_or_default()
}

/// Rebuild the native menu after the language changes. Called from
/// `update_settings`, so labels switch instantly.
pub fn rebuild(app: &AppHandle) -> Result<(), String> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    let menu = build_menu(app, language_of(app))?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    let tooltip = labels(language_of(app)).tooltip;
    let _ = tray.set_tooltip(Some(tooltip));
    Ok(())
}

pub fn setup(app: &AppHandle) -> Result<(), String> {
    let language = language_of(app);
    let menu = build_menu(app, language)?;

    let handle = app.clone();
    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(Image::new_owned(
            TRAY_ICON.to_vec(),
            TRAY_SIZE,
            TRAY_SIZE,
        ))
        .tooltip(labels(language).tooltip)
        // Left click toggles the window; right click (or control-click) opens
        // the native menu with every common action.
        .show_menu_on_left_click(false)
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle" => toggle_main_window(app),
            "new-note" => {
                crate::show_main_window(app);
                let _ = app.emit("nori://tray-new-note", ());
            }
            "record" => crate::audio::toggle_recording_action(app),
            "ocr" => crate::macos_native::handle_global_action(app, Action::Ocr),
            "settings" => {
                crate::show_main_window(app);
                let _ = app.emit("nori://open-settings", ());
            }
            "quit" => {
                // Let the frontend flush unsaved editor/board state first; the
                // `quit_app` command then stops capture and exits.
                if app.emit("nori://quit-requested", ()).is_err() {
                    app.exit(0);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(move |_tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(&handle);
            }
        })
        .build(app)
        .map_err(|e| format!("cannot create tray icon: {e}"))?;
    apply_mode(app);
    Ok(())
}

/// Recompute tray visibility from the saved mode and the recorder state.
pub fn apply_mode(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let state = app.state::<AppState>();
    let mode = state
        .config
        .lock()
        .map(|config| config.tray_mode)
        .unwrap_or(TrayMode::Hidden);
    let recording = state
        .recorder
        .lock()
        .map(|recorder| recorder.is_some())
        .unwrap_or(false);
    let visible = match mode {
        TrayMode::Always => true,
        TrayMode::Recording => recording,
        TrayMode::Hidden => false,
    };
    if let Err(error) = tray.set_visible(visible) {
        eprintln!("[nori] cannot update tray visibility: {error}");
    }
}
