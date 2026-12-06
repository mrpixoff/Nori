//! Minimal runtime translations for backend-generated toasts and notification
//! titles. Frontend UI strings live in `src/i18n.ts`.

use crate::config::Language;
use crate::AppState;
use tauri::{AppHandle, Manager};

pub fn tr(language: Language, en: &'static str, ru: &'static str) -> &'static str {
    match language {
        Language::En => en,
        Language::Ru => ru,
    }
}

pub fn language(app: &AppHandle) -> Language {
    app.state::<AppState>()
        .config
        .lock()
        .map(|config| config.language)
        .unwrap_or_default()
}
