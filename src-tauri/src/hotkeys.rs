//! Global hotkey registration, validation and human-readable rendering.

use crate::config::{Action, Hotkeys, Language};
use global_hotkey::hotkey::HotKey;
use global_hotkey::{GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState};
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

pub const ACTION_EVENT: &str = "nori://global-action";

pub struct HotkeyService {
    manager: GlobalHotKeyManager,
    bindings: Mutex<Vec<(Action, HotKey)>>,
    ids: Arc<Mutex<HashMap<u32, Action>>>,
}

impl HotkeyService {
    pub fn new(app: AppHandle, hotkeys: &Hotkeys) -> Result<Self, String> {
        let manager =
            GlobalHotKeyManager::new().map_err(|e| format!("hotkey manager: {e}"))?;
        let ids: Arc<Mutex<HashMap<u32, Action>>> = Arc::new(Mutex::new(HashMap::new()));
        let service = Self {
            manager,
            bindings: Mutex::new(Vec::new()),
            ids: ids.clone(),
        };
        service.register(hotkeys)?;

        let listener_app = app.clone();
        std::thread::Builder::new()
            .name("nori-hotkeys".into())
            .spawn(move || {
                let receiver = GlobalHotKeyEvent::receiver();
                while let Ok(event) = receiver.recv() {
                    if event.state != HotKeyState::Pressed {
                        continue;
                    }
                    let action = ids.lock().ok().and_then(|map| map.get(&event.id).copied());
                    if let Some(action) = action {
                        dispatch(&listener_app, action);
                    }
                }
            })
            .map_err(|e| format!("cannot start hotkey listener: {e}"))?;
        Ok(service)
    }

    /// Replace every registered shortcut atomically: on error the previous set stays active.
    pub fn register(&self, hotkeys: &Hotkeys) -> Result<(), String> {
        hotkeys.validate_unique()?;
        let mut parsed = Vec::new();
        for (action, accelerator) in hotkeys.pairs() {
            let hotkey = HotKey::from_str(&accelerator)
                .map_err(|e| format!("{}: {e}", action.label(Language::En)))?;
            parsed.push((action, hotkey));
        }

        let previous = self
            .bindings
            .lock()
            .map_err(|_| "hotkey state poisoned".to_string())?
            .clone();

        for (_, hotkey) in &previous {
            let _ = self.manager.unregister(*hotkey);
        }

        let mut registered = Vec::new();
        for (action, hotkey) in &parsed {
            if let Err(error) = self.manager.register(*hotkey) {
                for (_, done) in &registered {
                    let _ = self.manager.unregister(*done);
                }
                for (_, old) in &previous {
                    let _ = self.manager.register(*old);
                }
                return Err(format!(
                    "{} could not be registered: {error}",
                    action.label(Language::En)
                ));
            }
            registered.push((*action, *hotkey));
        }

        let mut ids = self.ids.lock().map_err(|_| "hotkey map poisoned".to_string())?;
        ids.clear();
        for (action, hotkey) in &registered {
            ids.insert(hotkey.id(), *action);
        }
        let mut current = self
            .bindings
            .lock()
            .map_err(|_| "hotkey state poisoned".to_string())?;
        *current = registered;
        Ok(())
    }
}

fn dispatch(app: &AppHandle, action: Action) {
    let _ = app.emit(ACTION_EVENT, action);
    crate::macos_native::handle_global_action(app, action);
}

/// Convert user-recorded accelerators into global-hotkey's canonical grammar.
pub fn normalize_accelerator(input: &str) -> Result<String, String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("shortcut is empty".into());
    }
    let mut command_or_control = false;
    let mut control = false;
    let mut alt = false;
    let mut shift = false;
    let mut key: Option<String> = None;

    for raw in input.split('+') {
        let token = raw.trim();
        if token.is_empty() {
            return Err("shortcut contains an empty token".into());
        }
        match token.to_ascii_lowercase().as_str() {
            "cmd" | "command" | "meta" | "super" | "cmdorctrl" | "commandorcontrol" => {
                command_or_control = true
            }
            "ctrl" | "control" => control = true,
            "alt" | "option" | "opt" => alt = true,
            "shift" => shift = true,
            _ => {
                if key.is_some() {
                    return Err("shortcut can contain only one non-modifier key".into());
                }
                key = Some(normalize_key(token)?);
            }
        }
    }

    let key = key.ok_or_else(|| "shortcut has no key".to_string())?;
    if !command_or_control && !control && !alt && !shift && !is_function_key(&key) {
        return Err("use at least one modifier (⌘, ⌃, ⌥ or ⇧)".into());
    }

    let mut parts = Vec::new();
    if command_or_control {
        parts.push("CommandOrControl");
    }
    if control {
        parts.push("Control");
    }
    if alt {
        parts.push("Alt");
    }
    if shift {
        parts.push("Shift");
    }
    parts.push(&key);
    let canonical = parts.join("+");
    HotKey::from_str(&canonical)
        .map_err(|e| format!("unsupported shortcut: {e}"))?;
    Ok(canonical)
}

fn is_function_key(key: &str) -> bool {
    let Some(number) = key.strip_prefix('F') else {
        return false;
    };
    number
        .parse::<u8>()
        .map(|n| (1..=20).contains(&n))
        .unwrap_or(false)
}

fn normalize_key(token: &str) -> Result<String, String> {
    let lower = token.to_ascii_lowercase();
    let named = match lower.as_str() {
        "space" => Some("Space"),
        "enter" | "return" => Some("Enter"),
        "tab" => Some("Tab"),
        "escape" | "esc" => Some("Escape"),
        "backspace" => Some("Backspace"),
        "delete" | "del" => Some("Delete"),
        "arrowup" | "up" => Some("ArrowUp"),
        "arrowdown" | "down" => Some("ArrowDown"),
        "arrowleft" | "left" => Some("ArrowLeft"),
        "arrowright" | "right" => Some("ArrowRight"),
        "home" => Some("Home"),
        "end" => Some("End"),
        "pageup" => Some("PageUp"),
        "pagedown" => Some("PageDown"),
        "comma" | "," => Some("Comma"),
        "period" | "." => Some("Period"),
        "slash" | "/" => Some("Slash"),
        "semicolon" | ";" => Some("Semicolon"),
        "quote" | "'" => Some("Quote"),
        "bracketleft" | "[" => Some("BracketLeft"),
        "bracketright" | "]" => Some("BracketRight"),
        "backslash" | "\\" => Some("Backslash"),
        "minus" | "-" => Some("Minus"),
        "equal" | "=" => Some("Equal"),
        "backquote" | "`" => Some("Backquote"),
        "insert" => Some("Insert"),
        "capslock" => Some("CapsLock"),
        "numlock" => Some("NumLock"),
        "arrow" => None,
        _ => None,
    };
    if let Some(named) = named {
        return Ok(named.to_string());
    }
    if let Some(rest) = token.strip_prefix("Key").or_else(|| token.strip_prefix("key")) {
        if rest.len() == 1 && rest.chars().next().unwrap().is_ascii_alphabetic() {
            return Ok(format!("Key{}", rest.to_ascii_uppercase()));
        }
    }
    if let Some(rest) = token.strip_prefix("Digit").or_else(|| token.strip_prefix("digit")) {
        if rest.len() == 1 && rest.chars().next().unwrap().is_ascii_digit() {
            return Ok(format!("Digit{rest}"));
        }
    }
    if token.chars().count() == 1 {
        let ch = token.chars().next().unwrap();
        if ch.is_ascii_alphabetic() {
            return Ok(format!("Key{}", ch.to_ascii_uppercase()));
        }
        if ch.is_ascii_digit() {
            return Ok(format!("Digit{ch}"));
        }
    }
    if is_function_key(&token.to_ascii_uppercase()) {
        return Ok(token.to_ascii_uppercase());
    }
    Err(format!("unknown key: {token}"))
}

/// macOS-friendly labels: ⌘⇧K, ⌥Space.
pub fn pretty_accelerator(accelerator: &str) -> String {
    let Ok(hotkey) = HotKey::from_str(accelerator) else {
        return accelerator.to_string();
    };
    let mut out = String::new();
    if hotkey.mods.contains(global_hotkey::hotkey::Modifiers::CONTROL) {
        out.push('⌃');
    }
    if hotkey.mods.contains(global_hotkey::hotkey::Modifiers::ALT) {
        out.push('⌥');
    }
    if hotkey.mods.contains(global_hotkey::hotkey::Modifiers::SHIFT) {
        out.push('⇧');
    }
    if hotkey.mods.contains(global_hotkey::hotkey::Modifiers::META) {
        out.push('⌘');
    }
    out.push_str(&pretty_key(&hotkey.key.to_string()));
    out
}

fn pretty_key(key: &str) -> String {
    match key {
        "Space" => "Space".into(),
        "Enter" => "↩".into(),
        "Tab" => "⇥".into(),
        "Escape" => "Esc".into(),
        "Backspace" => "⌫".into(),
        "Delete" => "⌦".into(),
        "ArrowUp" => "↑".into(),
        "ArrowDown" => "↓".into(),
        "ArrowLeft" => "←".into(),
        "ArrowRight" => "→".into(),
        "Comma" => ",".into(),
        "Period" => ".".into(),
        "Slash" => "/".into(),
        "Semicolon" => ";".into(),
        "Quote" => "'".into(),
        "BracketLeft" => "[".into(),
        "BracketRight" => "]".into(),
        "Backslash" => "\\".into(),
        "Minus" => "-".into(),
        "Equal" => "=".into(),
        "Backquote" => "`".into(),
        other => other
            .strip_prefix("Key")
            .or_else(|| other.strip_prefix("Digit"))
            .unwrap_or(other)
            .to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_parse() {
        let defaults = Hotkeys::default();
        let toggle = HotKey::from_str(&defaults.toggle).unwrap();
        assert_eq!(toggle.to_string(), "alt+Space");
        for (_, accelerator) in defaults.pairs() {
            assert!(HotKey::from_str(&accelerator).is_ok(), "{accelerator}");
        }
    }

    #[test]
    fn normalizes_recorded_shortcuts() {
        assert_eq!(
            normalize_accelerator("cmd+shift+k").unwrap(),
            "CommandOrControl+Shift+KeyK"
        );
        assert_eq!(
            normalize_accelerator("Option + Space").unwrap(),
            "Alt+Space"
        );
        assert_eq!(
            normalize_accelerator("ctrl+alt+,").unwrap(),
            "Control+Alt+Comma"
        );
        assert_eq!(
            normalize_accelerator("shift+cmd+1").unwrap(),
            "CommandOrControl+Shift+Digit1"
        );
    }

    #[test]
    fn rejects_dangerous_or_invalid_shortcuts() {
        assert!(normalize_accelerator("").is_err());
        assert!(normalize_accelerator("K").is_err());
        assert!(normalize_accelerator("Alt+").is_err());
        assert!(normalize_accelerator("Alt+KeyA+KeyB").is_err());
        assert!(normalize_accelerator("Hyper+KeyA").is_err());
        assert!(normalize_accelerator("Alt+NoSuchKey").is_err());
        assert!(normalize_accelerator("Space").is_err());
        assert!(normalize_accelerator("F5").is_ok());
    }

    #[test]
    fn physical_key_codes_are_layout_independent() {
        use global_hotkey::hotkey::Code;
        let cases = [
            ("CommandOrControl+Shift+KeyR", Code::KeyR),
            ("CommandOrControl+Shift+KeyG", Code::KeyG),
            ("CommandOrControl+Shift+KeyC", Code::KeyC),
            ("CommandOrControl+Shift+KeyS", Code::KeyS),
            ("CommandOrControl+KeyK", Code::KeyK),
            ("CommandOrControl+Comma", Code::Comma),
        ];
        for (accelerator, expected) in cases {
            let hotkey = HotKey::from_str(accelerator).unwrap();
            assert_eq!(hotkey.key, expected, "{accelerator}");
        }
        assert_eq!(
            normalize_accelerator("CommandOrControl+Shift+KeyR").unwrap(),
            "CommandOrControl+Shift+KeyR"
        );
    }

    #[test]
    fn pretty_prints_macos_glyphs() {
        assert_eq!(pretty_accelerator("Alt+Space"), "⌥Space");
        assert_eq!(
            pretty_accelerator("CommandOrControl+Shift+KeyK"),
            "⇧⌘K"
        );
        assert_eq!(
            pretty_accelerator("Control+Alt+Digit1"),
            "⌃⌥1"
        );
    }

    #[test]
    fn duplicate_accelerators_are_caught_before_os_registration() {
        let mut hotkeys = Hotkeys::default();
        hotkeys.ocr = hotkeys.record.clone();
        let error = hotkeys.validate_unique().unwrap_err();
        assert!(error.contains("same shortcut"));
    }
}
