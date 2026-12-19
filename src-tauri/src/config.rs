//! Persistent Nori configuration (`~/.config/nori/config.json`).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

pub const CONFIG_DIR_NAME: &str = "nori";
pub const CONFIG_FILE_NAME: &str = "config.json";
pub const DEFAULT_GHOST_OPACITY: f64 = 0.45;
pub const MIN_GHOST_OPACITY: f64 = 0.15;
pub const MAX_GHOST_OPACITY: f64 = 0.95;
pub const DEFAULT_WHISPER_MODEL: &str = "ggml-large-v3-turbo-q5_0.bin";
pub const SMALL_WHISPER_MODEL: &str = "ggml-small.bin";
pub const LEGACY_WHISPER_MODEL: &str = "ggml-base.bin";
pub const LEGACY_OCR_HOTKEY: &str = "CommandOrControl+Shift+KeyS";
pub const DEFAULT_OCR_HOTKEY: &str = "Alt+Shift+KeyS";
pub const CONFIG_VERSION: u32 = 9;
pub const AUTO_DELETE_CHOICES: [u32; 4] = [0, 7, 14, 30];

/// Appearance preference persisted in config.json.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    System,
    Light,
    Dark,
}

impl Default for Theme {
    fn default() -> Self {
        Self::System
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Accent {
    Blue,
    Indigo,
    Emerald,
    Amber,
    Coral,
}

impl Default for Accent {
    fn default() -> Self {
        Self::Blue
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FontFamily {
    System,
    Serif,
    Mono,
}

impl Default for FontFamily {
    fn default() -> Self {
        Self::System
    }
}

/// Paper shade used by the dark theme.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DarkShade {
    Graphite,
    Midnight,
    WarmCharcoal,
    Black,
}

impl Default for DarkShade {
    fn default() -> Self {
        Self::Graphite
    }
}

/// Paper shade used by the light theme.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LightShade {
    Paper,
    White,
    Sage,
    Mist,
}

impl Default for LightShade {
    fn default() -> Self {
        Self::Paper
    }
}

pub const MIN_EDITOR_FONT_SIZE: u8 = 14;
pub const MAX_EDITOR_FONT_SIZE: u8 = 18;
pub const DEFAULT_EDITOR_FONT_SIZE: u8 = 16;

/// UI language. Detected from the macOS locale on first launch, then persisted.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    En,
    Ru,
}

impl Default for Language {
    fn default() -> Self {
        detect_system_language()
    }
}

impl Language {
    pub fn code(self) -> &'static str {
        match self {
            Language::En => "en",
            Language::Ru => "ru",
        }
    }

    pub fn is_ru(self) -> bool {
        matches!(self, Language::Ru)
    }
}

/// Read the user's preferred macOS language (falling back to `LANG`). Any
/// Russian locale (`ru_RU`, `ru-RU`, …) selects Russian; everything else gets
/// English.
pub fn detect_system_language() -> Language {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(value) = std::env::var(key) {
            if value.to_ascii_lowercase().starts_with("ru") {
                return Language::Ru;
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("defaults")
            .args(["read", "-g", "AppleLocale"])
            .output()
        {
            if output.status.success() {
                let locale = String::from_utf8_lossy(&output.stdout);
                if locale.trim().to_ascii_lowercase().starts_with("ru") {
                    return Language::Ru;
                }
            }
        }
        if let Ok(output) = std::process::Command::new("defaults")
            .args(["read", "-g", "AppleLanguages"])
            .output()
        {
            if output.status.success() {
                let list = String::from_utf8_lossy(&output.stdout);
                if list.to_ascii_lowercase().contains("(ru)") {
                    return Language::Ru;
                }
            }
        }
    }
    Language::En
}

/// When the menu-bar (tray) icon should be visible.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrayMode {
    Always,
    Recording,
    Hidden,
}

impl Default for TrayMode {
    fn default() -> Self {
        Self::Always
    }
}

/// What the `×` button on a tab does. `Hide` keeps the markdown file on disk,
/// `Delete` removes it after a confirmation dialog.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CloseButtonMode {
    Hide,
    Delete,
}

impl Default for CloseButtonMode {
    fn default() -> Self {
        Self::Hide
    }
}

/// Every global action Nori can bind. `Toggle` is always present.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Toggle,
    Record,
    Ghost,
    Clip,
    Ocr,
}

impl Action {
    pub const ALL: [Action; 5] = [
        Action::Toggle,
        Action::Record,
        Action::Ghost,
        Action::Clip,
        Action::Ocr,
    ];

    pub fn key(self) -> &'static str {
        match self {
            Action::Toggle => "toggle",
            Action::Record => "record",
            Action::Ghost => "ghost",
            Action::Clip => "clip",
            Action::Ocr => "ocr",
        }
    }

    pub fn label(self, language: Language) -> &'static str {
        match (self, language) {
            (Action::Toggle, Language::Ru) => "Показать / скрыть Nori",
            (Action::Record, Language::Ru) => "Начать / остановить запись звонка",
            (Action::Ghost, Language::Ru) => "Переключить режим призрака",
            (Action::Clip, Language::Ru) => "Smart Clip: захватить контекст",
            (Action::Ocr, Language::Ru) => "OCR: текст с экрана",
            (Action::Toggle, Language::En) => "Show / hide Nori",
            (Action::Record, Language::En) => "Start / stop call recording",
            (Action::Ghost, Language::En) => "Toggle ghost overlay",
            (Action::Clip, Language::En) => "Smart Clip: capture context",
            (Action::Ocr, Language::En) => "OCR: grab text from screen",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Hotkeys {
    pub toggle: String,
    pub record: String,
    pub ghost: String,
    pub clip: String,
    pub ocr: String,
}

impl Default for Hotkeys {
    fn default() -> Self {
        Self {
            toggle: "Alt+Space".into(),
            record: "CommandOrControl+Shift+KeyR".into(),
            ghost: "CommandOrControl+Shift+KeyG".into(),
            clip: "CommandOrControl+Shift+KeyC".into(),
            ocr: DEFAULT_OCR_HOTKEY.into(),
        }
    }
}

impl Hotkeys {
    pub fn get(&self, action: Action) -> &str {
        match action {
            Action::Toggle => &self.toggle,
            Action::Record => &self.record,
            Action::Ghost => &self.ghost,
            Action::Clip => &self.clip,
            Action::Ocr => &self.ocr,
        }
    }

    pub fn set(&mut self, action: Action, value: String) {
        match action {
            Action::Toggle => self.toggle = value,
            Action::Record => self.record = value,
            Action::Ghost => self.ghost = value,
            Action::Clip => self.clip = value,
            Action::Ocr => self.ocr = value,
        }
    }

    pub fn pairs(&self) -> Vec<(Action, String)> {
        Action::ALL
            .iter()
            .map(|action| (*action, self.get(*action).to_string()))
            .collect()
    }

    /// Reject duplicates that would make global registration fail.
    pub fn validate_unique(&self) -> Result<(), String> {
        let mut seen = std::collections::HashMap::new();
        for action in Action::ALL {
            let value = self.get(action);
            if let Some(previous) = seen.insert(value.to_ascii_lowercase(), action) {
                return Err(format!(
                    "{} and {} use the same shortcut",
                    previous.label(Language::En),
                    action.label(Language::En)
                ));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct NoriConfig {
    pub version: u32,
    pub hotkeys: Hotkeys,
    pub ghost_opacity: f64,
    pub active_note: Option<String>,
    pub whisper_model: String,
    pub smart_clip_template: String,
    pub tray_mode: TrayMode,
    /// Names of notes that currently have an open tab, in display order.
    pub open_tabs: Vec<String>,
    /// Note shown in the active tab. Kept in sync with `active_note`.
    pub active_tab: Option<String>,
    pub onboarding_completed: bool,
    pub language: Language,
    /// Behaviour of the tab `×` button.
    pub close_button_mode: CloseButtonMode,
    /// Purge notes untouched for this many days on launch. 0 disables it.
    pub auto_delete_days: u32,
    /// System / light / dark appearance.
    pub theme: Theme,
    /// Accent color for active tabs, selection and controls.
    pub accent: Accent,
    /// Editor typeface group.
    pub font_family: FontFamily,
    /// Editor font size in CSS pixels (14–18).
    pub editor_font_size: u8,
    /// Paper shade for the dark theme.
    pub dark_shade: DarkShade,
    /// Paper shade for the light theme.
    pub light_shade: LightShade,
}

impl Default for NoriConfig {
    fn default() -> Self {
        Self {
            version: CONFIG_VERSION,
            hotkeys: Hotkeys::default(),
            ghost_opacity: DEFAULT_GHOST_OPACITY,
            active_note: None,
            whisper_model: DEFAULT_WHISPER_MODEL.into(),
            smart_clip_template: "{text}\n>\n> — {source} · {time}\n".into(),
            tray_mode: TrayMode::default(),
            open_tabs: Vec::new(),
            active_tab: None,
            onboarding_completed: false,
            language: Language::default(),
            close_button_mode: CloseButtonMode::default(),
            auto_delete_days: 0,
            theme: Theme::default(),
            accent: Accent::default(),
            font_family: FontFamily::default(),
            editor_font_size: DEFAULT_EDITOR_FONT_SIZE,
            dark_shade: DarkShade::default(),
            light_shade: LightShade::default(),
        }
    }
}

impl NoriConfig {
    pub fn normalize(&mut self) {
        if !self.ghost_opacity.is_finite() {
            self.ghost_opacity = DEFAULT_GHOST_OPACITY;
        }
        self.ghost_opacity = self
            .ghost_opacity
            .clamp(MIN_GHOST_OPACITY, MAX_GHOST_OPACITY);
        if !AUTO_DELETE_CHOICES.contains(&self.auto_delete_days) {
            self.auto_delete_days = 0;
        }
        self.editor_font_size = self
            .editor_font_size
            .clamp(MIN_EDITOR_FONT_SIZE, MAX_EDITOR_FONT_SIZE);
        if self.version < CONFIG_VERSION {
            // Base and Small used to be the implicit defaults. Upgrade those
            // exact values to Large v3 Turbo once; an explicit other model is
            // preserved.
            if self.whisper_model.trim().is_empty()
                || self.whisper_model == LEGACY_WHISPER_MODEL
                || self.whisper_model == SMALL_WHISPER_MODEL
            {
                self.whisper_model = DEFAULT_WHISPER_MODEL.into();
            }
            // v0.2.0 shipped OCR on ⌘⇧S, which collides with Save As in the
            // app's own shortcut handling. Move the old default to ⌥⇧S once.
            if self.hotkeys.ocr == LEGACY_OCR_HOTKEY {
                self.hotkeys.ocr = DEFAULT_OCR_HOTKEY.into();
            }
            self.version = CONFIG_VERSION;
        }
        if self.whisper_model.trim().is_empty() {
            self.whisper_model = DEFAULT_WHISPER_MODEL.into();
        }
        // v1 shipped a template that already contained the quote marker while
        // the formatter also quotes `{text}`. Migrate that one exact value.
        if self.smart_clip_template == "> {text}\n>\n> — {source} · {time}\n" {
            self.smart_clip_template = "{text}\n>\n> — {source} · {time}\n".into();
        }
        // `active_note` is the pre-tabs field. Keep both names in sync so older
        // configs and the tray/menu paths behave identically.
        if self.active_tab.is_none() {
            self.active_tab = self.active_note.clone();
        }
        if self.active_note.is_none() {
            self.active_note = self.active_tab.clone();
        }
        self.open_tabs.retain(|name| !name.trim().is_empty());
        let mut seen = std::collections::HashSet::new();
        self.open_tabs.retain(|name| seen.insert(name.clone()));
    }

    pub fn load_or_create() -> Result<Self, String> {
        let path = config_path()?;
        Self::load_from(&path)
    }

    pub fn load_from(path: &Path) -> Result<Self, String> {
        if !path.exists() {
            let mut config = Self::default();
            config.normalize();
            config.save_to(path)?;
            return Ok(config);
        }
        let raw = fs::read_to_string(path)
            .map_err(|e| format!("cannot read {}: {e}", path.display()))?;
        let mut config: Self = serde_json::from_str(&raw).unwrap_or_else(|error| {
            eprintln!("[nori] invalid config, using defaults: {error}");
            Self::default()
        });
        let before = config.clone();
        config.normalize();
        if config != before {
            let _ = config.save_to(path);
        }
        Ok(config)
    }

    pub fn save_to(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
        }
        let mut copy = self.clone();
        copy.normalize();
        let json = serde_json::to_string_pretty(&copy)
            .map_err(|e| format!("cannot serialize config: {e}"))?;
        atomic_write(path, json.as_bytes())
            .map_err(|e| format!("cannot write {}: {e}", path.display()))
    }
}

/// Decide which tabs to open on launch. Stored tabs are kept when they still
/// exist; an empty or stale list opens every note so an upgrade never hides
/// old files. The active note is always present.
pub fn resolve_open_tabs(stored: &[String], available: &[String], active: &str) -> Vec<String> {
    let known: std::collections::HashSet<&str> =
        available.iter().map(|name| name.as_str()).collect();
    let mut tabs: Vec<String> = Vec::new();
    for name in stored {
        if known.contains(name.as_str()) && !tabs.contains(name) {
            tabs.push(name.clone());
        }
    }
    if tabs.is_empty() {
        tabs = available.to_vec();
    }
    if !tabs.is_empty() && !tabs.iter().any(|name| name == active) {
        if known.contains(active) {
            tabs.push(active.to_string());
        }
    }
    tabs
}

pub fn config_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "cannot locate home directory".to_string())?;
    let config_root = home.join(".config");
    let current = config_root.join(CONFIG_DIR_NAME);
    // Carry existing users across the Kiro → Nori rename.
    let legacy = config_root.join("kiro");
    if !current.exists() && legacy.exists() {
        let _ = fs::rename(&legacy, &current);
    }
    Ok(current.join(CONFIG_FILE_NAME))
}

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);
static PATH_LOCKS: OnceLock<Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>> = OnceLock::new();

fn path_lock(path: &Path) -> Arc<Mutex<()>> {
    let key = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .unwrap_or_default()
            .join(path)
    };
    let locks = PATH_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = locks.lock().unwrap_or_else(|error| error.into_inner());
    guard
        .entry(key)
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let lock = path_lock(path);
    let _locked = lock.lock().unwrap_or_else(|error| error.into_inner());
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("nori.tmp");
    let sequence = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp = parent.join(format!(
        ".{file_name}.{}.{}.tmp",
        std::process::id(),
        sequence
    ));
    fs::write(&tmp, bytes)?;
    match fs::rename(&tmp, path) {
        Ok(()) => Ok(()),
        Err(error) => {
            let _ = fs::remove_file(&tmp);
            Err(error)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn defaults_are_sane() {
        let config = NoriConfig::default();
        assert_eq!(config.hotkeys.toggle, "Alt+Space");
        assert!((config.ghost_opacity - 0.45).abs() < f64::EPSILON);
        assert!(config.hotkeys.validate_unique().is_ok());
    }

    #[test]
    fn missing_config_is_created_on_first_load() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("nested").join("config.json");
        let config = NoriConfig::load_from(&path).unwrap();
        assert!(path.exists());
        assert_eq!(config.version, CONFIG_VERSION);
        let raw = fs::read_to_string(path).unwrap();
        assert!(raw.contains("\"toggle\""));
    }

    #[test]
    fn config_round_trips_and_clamps_opacity() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        let mut config = NoriConfig::default();
        config.ghost_opacity = 0.82;
        config.active_note = Some("Ideas.md".into());
        config.hotkeys.toggle = "CommandOrControl+Shift+KeyK".into();
        config.save_to(&path).unwrap();

        let loaded = NoriConfig::load_from(&path).unwrap();
        assert_eq!(loaded.active_note.as_deref(), Some("Ideas.md"));
        assert_eq!(loaded.hotkeys.toggle, "CommandOrControl+Shift+KeyK");

        let mut broken = NoriConfig::default();
        broken.ghost_opacity = f64::NAN;
        broken.normalize();
        assert_eq!(broken.ghost_opacity, DEFAULT_GHOST_OPACITY);

        let mut too_dark = NoriConfig::default();
        too_dark.ghost_opacity = 0.0;
        too_dark.normalize();
        assert_eq!(too_dark.ghost_opacity, MIN_GHOST_OPACITY);
    }

    #[test]
    fn corrupt_config_falls_back_to_defaults() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        fs::write(&path, "{not json").unwrap();
        let config = NoriConfig::load_from(&path).unwrap();
        assert_eq!(config, NoriConfig::default());
    }

    #[test]
    fn migrates_legacy_default_models_to_large_v3_turbo() {
        let dir = TempDir::new().unwrap();
        for legacy_model in [LEGACY_WHISPER_MODEL, SMALL_WHISPER_MODEL] {
            let path = dir.path().join(format!("config-{legacy_model}.json"));
            let legacy = serde_json::json!({
                "version": 1,
                "hotkeys": Hotkeys::default(),
                "ghost_opacity": 0.45,
                "active_note": null,
                "whisper_model": legacy_model,
                "smart_clip_template": "{text}\n>\n> — {source} · {time}\n"
            });
            fs::write(&path, legacy.to_string()).unwrap();
            let config = NoriConfig::load_from(&path).unwrap();
            assert_eq!(config.version, CONFIG_VERSION);
            assert_eq!(config.whisper_model, DEFAULT_WHISPER_MODEL);
        }

        // An explicit non-default model is preserved.
        let mut custom = NoriConfig::default();
        custom.whisper_model = "ggml-medium.bin".into();
        custom.version = 1;
        custom.normalize();
        assert_eq!(custom.whisper_model, "ggml-medium.bin");
    }

    #[test]
    fn paper_shades_round_trip_and_default_when_missing() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        let mut config = NoriConfig::default();
        assert_eq!(config.dark_shade, DarkShade::Graphite);
        assert_eq!(config.light_shade, LightShade::Paper);
        config.dark_shade = DarkShade::WarmCharcoal;
        config.light_shade = LightShade::Sage;
        config.save_to(&path).unwrap();

        let loaded = NoriConfig::load_from(&path).unwrap();
        assert_eq!(loaded.dark_shade, DarkShade::WarmCharcoal);
        assert_eq!(loaded.light_shade, LightShade::Sage);

        let raw = fs::read_to_string(&path).unwrap();
        let mut value: serde_json::Value = serde_json::from_str(&raw).unwrap();
        value.as_object_mut().unwrap().remove("dark_shade");
        value.as_object_mut().unwrap().remove("light_shade");
        fs::write(&path, value.to_string()).unwrap();
        let upgraded = NoriConfig::load_from(&path).unwrap();
        assert_eq!(upgraded.dark_shade, DarkShade::Graphite);
        assert_eq!(upgraded.light_shade, LightShade::Paper);
    }

    #[test]
    fn tray_mode_round_trips_and_defaults_when_missing() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        let mut config = NoriConfig::default();
        assert_eq!(config.tray_mode, TrayMode::Always);
        config.tray_mode = TrayMode::Recording;
        config.save_to(&path).unwrap();
        assert_eq!(NoriConfig::load_from(&path).unwrap().tray_mode, TrayMode::Recording);

        let raw = fs::read_to_string(&path).unwrap();
        let mut value: serde_json::Value = serde_json::from_str(&raw).unwrap();
        value.as_object_mut().unwrap().remove("tray_mode");
        fs::write(&path, value.to_string()).unwrap();
        assert_eq!(NoriConfig::load_from(&path).unwrap().tray_mode, TrayMode::Always);
    }

    #[test]
    fn persists_open_tabs_and_onboarding_on_disk() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        let mut config = NoriConfig::default();
        assert!(!config.onboarding_completed);
        config.open_tabs = vec!["Inbox.md".into(), "Ideas.md".into()];
        config.active_tab = Some("Ideas.md".into());
        config.onboarding_completed = true;
        config.save_to(&path).unwrap();

        let raw = fs::read_to_string(&path).unwrap();
        assert!(raw.contains("\"open_tabs\""));
        assert!(raw.contains("\"onboarding_completed\": true"));
        let loaded = NoriConfig::load_from(&path).unwrap();
        assert_eq!(loaded.open_tabs, vec!["Inbox.md", "Ideas.md"]);
        assert_eq!(loaded.active_tab.as_deref(), Some("Ideas.md"));
        assert_eq!(loaded.active_note.as_deref(), Some("Ideas.md"));
        assert!(loaded.onboarding_completed);
    }

    #[test]
    fn v2_config_on_disk_opens_every_note_after_upgrade() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        // Exact shape written by Nori v2: no tabs, no onboarding flag.
        let legacy = r#"{
  "version": 2,
  "hotkeys": {
    "toggle": "Alt+Space",
    "record": "CommandOrControl+Shift+KeyR",
    "ghost": "CommandOrControl+Shift+KeyG",
    "clip": "CommandOrControl+Shift+KeyC",
    "ocr": "CommandOrControl+Shift+KeyS"
  },
  "ghost_opacity": 0.45,
  "active_note": "Ideas.md",
  "whisper_model": "ggml-small.bin",
  "smart_clip_template": "{text}\n>\n> — {source} · {time}\n",
  "tray_mode": "always"
}"#;
        fs::write(&path, legacy).unwrap();

        let mut config = NoriConfig::load_from(&path).unwrap();
        assert!(config.open_tabs.is_empty());
        let available = vec![
            "Inbox.md".to_string(),
            "Ideas.md".to_string(),
            "Archive.md".to_string(),
        ];
        config.open_tabs = resolve_open_tabs(&config.open_tabs, &available, "Ideas.md");
        config.active_tab = Some("Ideas.md".into());
        config.save_to(&path).unwrap();

        // Read the upgraded config back from disk: every note must be a tab.
        let on_disk = fs::read_to_string(&path).unwrap();
        let reloaded: NoriConfig = serde_json::from_str(&on_disk).unwrap();
        assert_eq!(reloaded.version, CONFIG_VERSION);
        assert_eq!(
            reloaded.open_tabs,
            vec!["Inbox.md", "Ideas.md", "Archive.md"]
        );
        assert_eq!(reloaded.active_tab.as_deref(), Some("Ideas.md"));
        println!("[config-proof] upgraded config on disk:\n{on_disk}");
    }

    #[test]
    fn empty_or_stale_tabs_fall_back_to_all_notes() {
        let available = vec![
            "Inbox.md".to_string(),
            "Ideas.md".to_string(),
            "Archive.md".to_string(),
        ];
        // Upgrade case: no stored tabs => every note opens.
        assert_eq!(
            resolve_open_tabs(&[], &available, "Ideas.md"),
            vec!["Inbox.md", "Ideas.md", "Archive.md"]
        );
        // Stale names are dropped, live ones keep their order.
        let stored = vec!["Closed.md".to_string(), "Archive.md".to_string()];
        assert_eq!(
            resolve_open_tabs(&stored, &available, "Ideas.md"),
            vec!["Archive.md", "Ideas.md"]
        );
    }

    #[test]
    fn language_round_trips_and_labels_follow_it() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        let mut config = NoriConfig::default();
        config.language = Language::Ru;
        config.save_to(&path).unwrap();
        let loaded = NoriConfig::load_from(&path).unwrap();
        assert_eq!(loaded.language, Language::Ru);
        assert_eq!(Action::Toggle.label(Language::Ru), "Показать / скрыть Nori");
        assert_eq!(Action::Toggle.label(Language::En), "Show / hide Nori");

        let mut legacy = serde_json::json!({
            "version": 4,
            "hotkeys": Hotkeys::default(),
            "ghost_opacity": 0.45,
        });
        legacy.as_object_mut().unwrap().remove("language");
        fs::write(&path, legacy.to_string()).unwrap();
        let upgraded = NoriConfig::load_from(&path).unwrap();
        assert_eq!(upgraded.version, CONFIG_VERSION);
        let raw = fs::read_to_string(&path).unwrap();
        assert!(raw.contains("\"language\""));
    }

    #[test]
    fn tab_and_cleanup_options_round_trip_with_safe_defaults() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        let mut config = NoriConfig::default();
        assert_eq!(config.close_button_mode, CloseButtonMode::Hide);
        assert_eq!(config.auto_delete_days, 0);

        config.close_button_mode = CloseButtonMode::Delete;
        config.auto_delete_days = 30;
        config.save_to(&path).unwrap();
        let loaded = NoriConfig::load_from(&path).unwrap();
        assert_eq!(loaded.close_button_mode, CloseButtonMode::Delete);
        assert_eq!(loaded.auto_delete_days, 30);

        // Unknown cleanup windows fall back to Off instead of deleting notes.
        let mut bogus = NoriConfig::default();
        bogus.auto_delete_days = 3;
        bogus.normalize();
        assert_eq!(bogus.auto_delete_days, 0);
    }

    #[test]
    fn v5_config_gets_the_new_options_without_losing_old_values() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        let legacy = serde_json::json!({
            "version": 5,
            "hotkeys": Hotkeys::default(),
            "ghost_opacity": 0.55,
            "active_note": "Ideas.md",
            "language": "ru",
            "open_tabs": ["Ideas.md"]
        });
        fs::write(&path, legacy.to_string()).unwrap();
        let config = NoriConfig::load_from(&path).unwrap();
        assert_eq!(config.version, CONFIG_VERSION);
        assert_eq!(config.close_button_mode, CloseButtonMode::Hide);
        assert_eq!(config.auto_delete_days, 0);
        assert_eq!(config.language, Language::Ru);
        assert_eq!(config.active_note.as_deref(), Some("Ideas.md"));
        let raw = fs::read_to_string(&path).unwrap();
        assert!(raw.contains("\"close_button_mode\": \"hide\""));
        assert!(raw.contains("\"auto_delete_days\": 0"));
    }

    #[test]
    fn duplicate_bindings_are_rejected() {
        let mut hotkeys = Hotkeys::default();
        hotkeys.clip = hotkeys.ghost.clone();
        assert!(hotkeys.validate_unique().is_err());
    }

    #[test]
    fn every_action_has_a_settable_field() {
        let mut hotkeys = Hotkeys::default();
        for action in Action::ALL {
            hotkeys.set(action, format!("Alt+Shift+Key{}", action.key().chars().next().unwrap().to_ascii_uppercase()));
            assert_eq!(hotkeys.get(action), format!("Alt+Shift+Key{}", action.key().chars().next().unwrap().to_ascii_uppercase()));
        }
    }

    #[test]
    fn migrates_legacy_ocr_default_without_touching_custom_shortcuts() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("config.json");
        let legacy = serde_json::json!({
            "version": 8,
            "hotkeys": {
                "toggle": "Alt+Space",
                "record": "CommandOrControl+Shift+KeyR",
                "ghost": "CommandOrControl+Shift+KeyG",
                "clip": "CommandOrControl+Shift+KeyC",
                "ocr": LEGACY_OCR_HOTKEY
            },
            "ghost_opacity": 0.45
        });
        fs::write(&path, legacy.to_string()).unwrap();
        let config = NoriConfig::load_from(&path).unwrap();
        assert_eq!(config.version, CONFIG_VERSION);
        assert_eq!(config.hotkeys.ocr, DEFAULT_OCR_HOTKEY);
        assert_eq!(DEFAULT_OCR_HOTKEY, "Alt+Shift+KeyS");
        assert_eq!(NoriConfig::load_from(&path).unwrap().hotkeys.ocr, DEFAULT_OCR_HOTKEY);

        let mut custom = NoriConfig::default();
        custom.version = 8;
        custom.hotkeys.ocr = "CommandOrControl+Alt+KeyO".into();
        custom.normalize();
        assert_eq!(custom.hotkeys.ocr, "CommandOrControl+Alt+KeyO");
    }

    #[test]
    fn concurrent_atomic_writes_never_collide_or_leave_temp_files() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("notes").join("Concurrent.md");
        let mut handles = Vec::new();
        for index in 0..8 {
            let target = path.clone();
            handles.push(std::thread::spawn(move || {
                let payload = format!("# Note {index}\n{}", "x".repeat(20_000));
                for _ in 0..10 {
                    atomic_write(&target, payload.as_bytes()).unwrap();
                }
            }));
        }
        for handle in handles {
            handle.join().unwrap();
        }
        let final_content = fs::read_to_string(&path).unwrap();
        assert!(final_content.starts_with("# Note "));
        let leftovers = fs::read_dir(path.parent().unwrap())
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .ends_with(".tmp")
            })
            .count();
        assert_eq!(leftovers, 0);
    }
}
