//! Native macOS integrations: window activation, ghost overlay, Smart Clip
//! and Vision OCR.

use crate::config::NoriConfig;
use crate::notes::NotesStore;
use crate::{AppState, show_main_window};
use chrono::Local;
use objc2::{AnyThread, ClassType, msg_send};
use objc2::runtime::AnyObject;
use objc2_foundation::{NSArray, NSDictionary, NSString, NSURL};
use objc2_vision::{
    VNImageRequestHandler, VNRecognizeTextRequest, VNRequestTextRecognitionLevel,
};
use serde::Serialize;
#[cfg(not(target_os = "macos"))]
use std::io::Write;
#[cfg(not(target_os = "macos"))]
use std::process::Stdio;
use std::collections::HashMap;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

/// NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary.
const COLLECTION_BEHAVIOR: usize = (1 << 0) | (1 << 8);
pub const GHOST_EVENT: &str = "nori://ghost-changed";
pub const TOAST_EVENT: &str = "nori://toast";
pub const RECORDING_EVENT: &str = "nori://recording";
pub const NOTE_UPDATED_EVENT: &str = "nori://note-updated";
/// Emitted after Smart Clip / OCR / transcription writes a note on disk. The
/// payload contains the full file so the editor can replace stale buffer text.
pub const NOTE_UPDATED_FROM_DISK_EVENT: &str = "nori://note-updated-from-disk";
/// Emitted before a native insertion so the frontend can flush unsaved editor
/// text (and autosave renames) before Rust reads the note from disk.
pub const PREPARE_NATIVE_INSERT_EVENT: &str = "nori://native-insert-prepare";

type FlushSender = std::sync::mpsc::Sender<Result<(), String>>;
static PREPARE_COUNTER: AtomicU64 = AtomicU64::new(1);
static PREPARE_WAITERS: OnceLock<Mutex<HashMap<u64, FlushSender>>> = OnceLock::new();

fn prepare_waiters() -> &'static Mutex<HashMap<u64, FlushSender>> {
    PREPARE_WAITERS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Called from the frontend after `flushSave()` completes (or fails) for a
/// pending native insertion request.
pub fn complete_frontend_flush(id: u64, error: Option<String>) {
    let sender = prepare_waiters()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&id);
    if let Some(sender) = sender {
        let result = match error {
            Some(message) => Err(message),
            None => Ok(()),
        };
        let _ = sender.send(result);
    }
}

/// Ask the frontend to finish any debounced/queued save and wait for its ack.
pub fn flush_frontend(app: &AppHandle) -> Result<(), String> {
    if app.get_webview_window("main").is_none() {
        return Ok(());
    }
    let id = PREPARE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let (sender, receiver) = std::sync::mpsc::channel();
    prepare_waiters()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(id, sender);
    if let Err(error) = app.emit(PREPARE_NATIVE_INSERT_EVENT, serde_json::json!({ "id": id })) {
        prepare_waiters()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&id);
        return Err(format!("cannot ask the editor to save: {error}"));
    }
    let response = receiver.recv_timeout(Duration::from_secs(10));
    prepare_waiters()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&id);
    match response {
        Ok(result) => result,
        Err(_) => Err("The editor did not finish saving before the native action".into()),
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct GhostStatus {
    pub active: bool,
    pub opacity: f64,
}

#[cfg(target_os = "macos")]
pub fn activate_app() {
    unsafe {
        let Some(cls) = objc2::runtime::AnyClass::get(c"NSApplication") else {
            return;
        };
        let app: *mut AnyObject = msg_send![cls, sharedApplication];
        if !app.is_null() {
            let _: () = msg_send![app, activateIgnoringOtherApps: true];
        }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn activate_app() {}

pub fn configure_window(window: &WebviewWindow, _config: &NoriConfig) -> tauri::Result<()> {
    window.set_always_on_top(true)?;
    #[cfg(target_os = "macos")]
    {
        let ptr = window.ns_window()?;
        if !ptr.is_null() {
            unsafe {
                let ns_window = ptr as *mut AnyObject;
                let _: () = msg_send![ns_window, setCollectionBehavior: COLLECTION_BEHAVIOR];
                let _: () = msg_send![ns_window, setHidesOnDeactivate: false];
                let _: () = msg_send![ns_window, setReleasedWhenClosed: false];
            }
        }
    }
    Ok(())
}

fn set_window_alpha(window: &WebviewWindow, alpha: f64) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let ptr = window.ns_window().map_err(|e| e.to_string())?;
        if ptr.is_null() {
            return Err("window is not available".into());
        }
        unsafe {
            let ns_window = ptr as *mut AnyObject;
            let _: () = msg_send![ns_window, setAlphaValue: alpha];
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, alpha);
    }
    Ok(())
}

pub fn toggle_ghost_impl(app: &AppHandle) -> Result<GhostStatus, String> {
    let state = app.state::<AppState>();
    let opacity = state
        .config
        .lock()
        .map_err(|_| "config state poisoned".to_string())?
        .ghost_opacity;
    let mut active = state
        .ghost
        .lock()
        .map_err(|_| "ghost state poisoned".to_string())?;
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "main window missing".to_string())?;

    if *active {
        *active = false;
        set_window_alpha(&window, 1.0)?;
        window
            .set_ignore_cursor_events(false)
            .map_err(|e| e.to_string())?;
        window.set_always_on_top(true).map_err(|e| e.to_string())?;
        drop(active);
        activate_app();
        let _ = window.set_focus();
        let status = GhostStatus {
            active: false,
            opacity,
        };
        let _ = app.emit(GHOST_EVENT, status.clone());
        Ok(status)
    } else {
        *active = true;
        let _ = window.show();
        window.set_always_on_top(true).map_err(|e| e.to_string())?;
        set_window_alpha(&window, opacity)?;
        window
            .set_ignore_cursor_events(true)
            .map_err(|e| e.to_string())?;
        let status = GhostStatus {
            active: true,
            opacity,
        };
        let _ = app.emit(GHOST_EVENT, status.clone());
        Ok(status)
    }
}

/// Native macOS open panel for choosing a Markdown file. Must run on the main
/// thread.
#[cfg(target_os = "macos")]
#[allow(deprecated)]
pub fn pick_open_file() -> Result<Option<String>, String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
    use objc2_foundation::NSString;

    let mtm = MainThreadMarker::new()
        .ok_or_else(|| "open panel must run on the main thread".to_string())?;
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(false);
    panel.setAllowsMultipleSelection(false);
    let markdown = NSString::from_str("md");
    let types = NSArray::from_slice(&[&*markdown]);
    panel.setAllowedFileTypes(Some(&types));
    if panel.runModal() == NSModalResponseOK {
        if let Some(url) = panel.URL() {
            if let Some(path) = url.path() {
                return Ok(Some(path.to_string()));
            }
        }
    }
    Ok(None)
}

#[cfg(not(target_os = "macos"))]
pub fn pick_open_file() -> Result<Option<String>, String> {
    Ok(None)
}

/// Native multi-select panel for images and PDFs dropped/picked for the board.
#[cfg(target_os = "macos")]
#[allow(deprecated)]
pub fn pick_board_files() -> Result<Vec<String>, String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
    use objc2_foundation::NSString;

    activate_app();
    let mtm = MainThreadMarker::new()
        .ok_or_else(|| "open panel must run on the main thread".to_string())?;
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(false);
    panel.setAllowsMultipleSelection(true);
    let png = NSString::from_str("png");
    let jpg = NSString::from_str("jpg");
    let jpeg = NSString::from_str("jpeg");
    let webp = NSString::from_str("webp");
    let pdf = NSString::from_str("pdf");
    let types = NSArray::from_slice(&[&*png, &*jpg, &*jpeg, &*webp, &*pdf]);
    panel.setAllowedFileTypes(Some(&types));
    let mut picked = Vec::new();
    if panel.runModal() == NSModalResponseOK {
        for url in panel.URLs().iter() {
            if let Some(path) = url.path() {
                picked.push(path.to_string());
            }
        }
    }
    Ok(picked)
}

#[cfg(not(target_os = "macos"))]
pub fn pick_board_files() -> Result<Vec<String>, String> {
    Ok(Vec::new())
}

/// Native macOS save panel for exporting the active note. Must run on the main
/// thread.
#[cfg(target_os = "macos")]
#[allow(deprecated)]
pub fn pick_save_file(default_name: &str) -> Result<Option<String>, String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseOK, NSSavePanel};
    use objc2_foundation::NSString;

    let mtm = MainThreadMarker::new()
        .ok_or_else(|| "save panel must run on the main thread".to_string())?;
    let panel = NSSavePanel::savePanel(mtm);
    panel.setCanCreateDirectories(true);
    panel.setNameFieldStringValue(&NSString::from_str(default_name));
    let markdown = NSString::from_str("md");
    let types = NSArray::from_slice(&[&*markdown]);
    panel.setAllowedFileTypes(Some(&types));
    panel.setAllowsOtherFileTypes(true);
    if panel.runModal() == NSModalResponseOK {
        if let Some(url) = panel.URL() {
            if let Some(path) = url.path() {
                return Ok(Some(path.to_string()));
            }
        }
    }
    Ok(None)
}

#[cfg(not(target_os = "macos"))]
pub fn pick_save_file(_default_name: &str) -> Result<Option<String>, String> {
    Ok(None)
}

/// Native macOS save panel for exporting a board PNG. Must run on the main thread.
#[cfg(target_os = "macos")]
#[allow(deprecated)]
pub fn pick_save_file_png(default_name: &str) -> Result<Option<String>, String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseOK, NSSavePanel};
    use objc2_foundation::NSString;

    let mtm = MainThreadMarker::new()
        .ok_or_else(|| "save panel must run on the main thread".to_string())?;
    let panel = NSSavePanel::savePanel(mtm);
    panel.setCanCreateDirectories(true);
    panel.setNameFieldStringValue(&NSString::from_str(default_name));
    let png = NSString::from_str("png");
    let types = NSArray::from_slice(&[&*png]);
    panel.setAllowedFileTypes(Some(&types));
    panel.setAllowsOtherFileTypes(true);
    if panel.runModal() == NSModalResponseOK {
        if let Some(url) = panel.URL() {
            if let Some(path) = url.path() {
                return Ok(Some(path.to_string()));
            }
        }
    }
    Ok(None)
}

#[cfg(not(target_os = "macos"))]
pub fn pick_save_file_png(_default_name: &str) -> Result<Option<String>, String> {
    Ok(None)
}

pub fn ghost_status_impl(app: &AppHandle) -> Result<GhostStatus, String> {
    let state = app.state::<AppState>();
    let active = *state
        .ghost
        .lock()
        .map_err(|_| "ghost state poisoned".to_string())?;
    let opacity = state
        .config
        .lock()
        .map_err(|_| "config state poisoned".to_string())?
        .ghost_opacity;
    Ok(GhostStatus { active, opacity })
}

pub fn refresh_ghost_opacity(app: &AppHandle, opacity: f64) {
    if let Ok(status) = ghost_status_impl(app) {
        if status.active {
            if let Some(window) = app.get_webview_window("main") {
                let _ = set_window_alpha(&window, opacity);
            }
        }
    }
}

/// Format a Smart Clip quote. Kept pure so it is covered by unit tests.
pub fn format_smart_clip(
    text: &str,
    app_name: &str,
    url: Option<&str>,
    time: &str,
    template: &str,
) -> String {
    let clipped = truncate_clip(text, 20_000);
    let quoted = clipped
        .lines()
        .map(|line| {
            if line.trim().is_empty() {
                ">".to_string()
            } else {
                format!("> {}", line.trim_end())
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let source = smart_clip_source(app_name, url);
    let template = if template.contains("{text}") {
        template
    } else {
        "{text}\n>\n> — {source} · {time}\n"
    };
    template
        .replace("{text}", &quoted)
        .replace("{source}", &source)
        .replace("{time}", time)
        .trim_end()
        .to_string()
}

pub fn format_ocr_block(text: &str, time: &str) -> String {
    let clipped = truncate_clip(text, 20_000);
    format!("## Screen capture · {time}\n\n{}\n", clipped.trim_end())
}

fn truncate_clip(text: &str, max: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= max {
        return trimmed.to_string();
    }
    let mut out: String = trimmed.chars().take(max).collect();
    out.push('…');
    out
}

pub fn append_block(existing: &str, block: &str) -> String {
    let mut out = existing.trim_end().to_string();
    if !out.is_empty() {
        out.push_str("\n\n");
    }
    out.push_str(block.trim_end());
    out.push('\n');
    out
}

fn run_command(binary: &str, args: &[&str]) -> Result<String, String> {
    let output = Command::new(binary)
        .args(args)
        // AppleScript and pbpaste emit UTF-8; forcing the locale prevents
        // Cyrillic text from being decoded as invalid bytes.
        .env("LANG", "en_US.UTF-8")
        .env("LC_ALL", "en_US.UTF-8")
        .output()
        .map_err(|e| format!("cannot run {binary}: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("{binary} failed")
        } else {
            stderr
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn osascript(script: &str) -> Result<String, String> {
    run_command("osascript", &["-e", script])
}

/// Read the clipboard as a native Unicode string. `NSPasteboardTypeString`
/// already hands us UTF-8/UTF-16 decoded text, so Cyrillic survives intact.
#[cfg(target_os = "macos")]
fn clipboard_read() -> String {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
    unsafe {
        NSPasteboard::generalPasteboard()
            .stringForType(NSPasteboardTypeString)
            .map(|value| value.to_string())
            .unwrap_or_default()
    }
}

#[cfg(not(target_os = "macos"))]
fn clipboard_read() -> String {
    Command::new("pbpaste")
        .env("LANG", "en_US.UTF-8")
        .env("LC_ALL", "en_US.UTF-8")
        .output()
        .ok()
        .map(|output| String::from_utf8_lossy(&output.stdout).to_string())
        .unwrap_or_default()
}

#[cfg(target_os = "macos")]
fn clipboard_write(text: &str) -> Result<(), String> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
    let pasteboard = NSPasteboard::generalPasteboard();
    pasteboard.clearContents();
    let value = NSString::from_str(text);
    let written = unsafe { pasteboard.setString_forType(&value, NSPasteboardTypeString) };
    if written {
        Ok(())
    } else {
        Err("cannot write to the clipboard".into())
    }
}

#[cfg(not(target_os = "macos"))]
fn clipboard_write(text: &str) -> Result<(), String> {
    let mut child = Command::new("pbcopy")
        .env("LANG", "en_US.UTF-8")
        .env("LC_ALL", "en_US.UTF-8")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| format!("cannot restore clipboard: {e}"))?;
    if let Some(stdin) = child.stdin.as_mut() {
        stdin
            .write_all(text.as_bytes())
            .map_err(|e| format!("cannot restore clipboard: {e}"))?;
    }
    child
        .wait()
        .map_err(|e| format!("cannot restore clipboard: {e}"))?;
    Ok(())
}

/// Snapshot of every pasteboard type + data captured before a Smart Clip
/// copy. macOS keeps the full `(type, NSData)` set so images, files, RTF and
/// URLs survive the copy; other platforms keep an empty set.
#[cfg(target_os = "macos")]
#[derive(Default)]
struct ClipboardSnapshot {
    items: Vec<(String, objc2::rc::Retained<objc2_foundation::NSData>)>,
}

#[cfg(not(target_os = "macos"))]
#[derive(Default)]
struct ClipboardSnapshot {
    previous_text: String,
}

/// Capture every type currently on the general pasteboard, with its data.
#[cfg(target_os = "macos")]
fn clipboard_snapshot() -> ClipboardSnapshot {
    use objc2_app_kit::NSPasteboard;
    let pasteboard = NSPasteboard::generalPasteboard();
    let mut items = Vec::new();
    if let Some(types) = pasteboard.types() {
        for type_ref in types.iter() {
            let key = type_ref.to_string();
            // Dynamic `dyn.*` UTIs are abstract: they can never be declared
            // or written back via `setData:forType:`, so keep them out of the
            // snapshot instead of failing the restore later.
            if key.starts_with("dyn.") {
                continue;
            }
            if let Some(data) = pasteboard.dataForType(&type_ref) {
                items.push((key, data));
            }
        }
    }
    ClipboardSnapshot { items }
}

#[cfg(not(target_os = "macos"))]
fn clipboard_snapshot() -> ClipboardSnapshot {
    ClipboardSnapshot {
        previous_text: clipboard_read(),
    }
}

/// Clear the pasteboard without writing any replacement content.
#[cfg(target_os = "macos")]
fn clipboard_clear() {
    use objc2_app_kit::NSPasteboard;
    let pasteboard = NSPasteboard::generalPasteboard();
    let _ = pasteboard.clearContents();
}

#[cfg(not(target_os = "macos"))]
fn clipboard_clear() {
    let _ = clipboard_write("");
}

/// Restore every captured type back onto the pasteboard.
///
/// Types are declared with `declareTypes:owner:` before writing: macOS only
/// accepts `setData:forType:` for types the pasteboard item declares, and raw
/// system/dynamic UTIs (`public.*`, `dyn.*`) are rejected without it. The
/// restore is best-effort — a type that still refuses to be written is skipped
/// rather than failing the whole Smart Clip capture.
#[cfg(target_os = "macos")]
fn clipboard_restore(snapshot: &ClipboardSnapshot) -> Result<(), String> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
    use objc2_foundation::{NSArray, NSString};

    let pasteboard = NSPasteboard::generalPasteboard();
    if snapshot.items.is_empty() {
        return Ok(());
    }

    // Text is restored first so the selection copy is never left without the
    // plain-text representation.
    let text_type = unsafe { NSPasteboardTypeString }.to_string();
    let mut ordered: Vec<(String, objc2::rc::Retained<objc2_foundation::NSData>)> =
        snapshot.items.clone();
    ordered.sort_by(|a, b| (a.0 != text_type).cmp(&(b.0 != text_type)));

    let declared: Vec<objc2::rc::Retained<NSString>> = ordered
        .iter()
        .map(|(key, _)| NSString::from_str(key))
        .collect();
    let types = NSArray::from_retained_slice(&declared);
    // Owner is `None`: all declared data is written immediately below.
    unsafe {
        let _ = pasteboard.declareTypes_owner(&types, None);
    }
    let mut wrote_text = false;
    for (type_key, data) in &ordered {
        let type_ns = NSString::from_str(type_key);
        // `data` is `&Retained<NSData>`; double-deref to `&NSData`.
        let ok = pasteboard.setData_forType(Some(&**data), &type_ns);
        if !ok {
            eprintln!("[nori] clipboard restore skipped type {type_key}");
            continue;
        }
        if type_key == &text_type {
            wrote_text = true;
        }
    }
    // Guarantee plain text survives even if its raw data write was rejected
    // (for example a promised or read-only system type).
    if !wrote_text {
        if let Some((_, data)) = snapshot.items.iter().find(|(key, _)| key == &text_type) {
            let bytes = data.to_vec();
            let text = String::from_utf8_lossy(&bytes);
            let value = NSString::from_str(&text);
            let ok = unsafe { pasteboard.setString_forType(&value, NSPasteboardTypeString) };
            if !ok {
                eprintln!("[nori] clipboard restore could not fall back to plain text");
            }
        }
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn clipboard_restore(snapshot: &ClipboardSnapshot) -> Result<(), String> {
    clipboard_write(&snapshot.previous_text)
}

/// Return the clipboard image as PNG bytes. macOS screenshots are usually
/// TIFF, so convert those with `sips`; copied PNGs are used directly.
#[cfg(target_os = "macos")]
pub fn clipboard_image_png() -> Option<Vec<u8>> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypePNG, NSPasteboardTypeTIFF};
    let pasteboard = NSPasteboard::generalPasteboard();
    unsafe {
        if let Some(data) = pasteboard.dataForType(NSPasteboardTypePNG) {
            let bytes = data.to_vec();
            if !bytes.is_empty() {
                return Some(bytes);
            }
        }
        let data = pasteboard.dataForType(NSPasteboardTypeTIFF)?;
        let raw = data.to_vec();
        if raw.is_empty() {
            return None;
        }
        let dir = std::env::temp_dir();
        let stamp = std::process::id();
        let tiff = dir.join(format!("nori-clipboard-{stamp}.tiff"));
        let png = dir.join(format!("nori-clipboard-{stamp}.png"));
        std::fs::write(&tiff, raw).ok()?;
        let status = Command::new("sips")
            .args([
                "-s",
                "format",
                "png",
                &tiff.to_string_lossy(),
                "--out",
                &png.to_string_lossy(),
            ])
            .status()
            .ok()?;
        let output = if status.success() {
            std::fs::read(&png).ok()
        } else {
            None
        };
        let _ = std::fs::remove_file(&tiff);
        let _ = std::fs::remove_file(&png);
        output.filter(|bytes| !bytes.is_empty())
    }
}

#[cfg(not(target_os = "macos"))]
pub fn clipboard_image_png() -> Option<Vec<u8>> {
    None
}

/// Move a file to the user's Trash with NSFileManager.
#[cfg(target_os = "macos")]
pub fn trash_path(path: &std::path::Path) -> Result<(), String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let manager = NSFileManager::defaultManager();
    let value = NSString::from_str(&path.to_string_lossy());
    let url = NSURL::fileURLWithPath(&value);
    manager
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|error| error.localizedDescription().to_string())
}

#[cfg(not(target_os = "macos"))]
pub fn trash_path(path: &std::path::Path) -> Result<(), String> {
    std::fs::remove_file(path).map_err(|e| e.to_string())
}

fn escape_applescript(text: &str) -> String {
    text.replace('\\', "\\\\").replace('"', "\\\"")
}

fn notify(title: &str, message: &str) {
    let script = format!(
        "display notification \"{}\" with title \"{}\"",
        escape_applescript(message),
        escape_applescript(title)
    );
    let _ = osascript(&script);
}

#[cfg(target_os = "macos")]
fn accessibility_trusted() -> bool {
    // `NULL` options perform a silent check. We show our own actionable dialog
    // instead of letting macOS decide when to prompt.
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrustedWithOptions(options: *const std::ffi::c_void) -> u8;
    }
    unsafe { AXIsProcessTrustedWithOptions(std::ptr::null()) != 0 }
}

#[cfg(not(target_os = "macos"))]
fn accessibility_trusted() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PermissionStatus {
    pub microphone: bool,
    pub accessibility: bool,
    pub screen_capture: bool,
}

#[cfg(target_os = "macos")]
fn load_avfoundation() {
    #[link(name = "System", kind = "dylib")]
    extern "C" {
        fn dlopen(path: *const std::ffi::c_char, mode: std::ffi::c_int) -> *mut std::ffi::c_void;
    }
    // The class must exist even if AVFoundation was not loaded lazily yet.
    unsafe {
        dlopen(
            c"/System/Library/Frameworks/AVFoundation.framework/AVFoundation".as_ptr(),
            1, // RTLD_LAZY
        );
    }
}

#[cfg(target_os = "macos")]
fn av_audio_media_type() -> *const AnyObject {
    #[link(name = "AVFoundation", kind = "framework")]
    extern "C" {
        static AVMediaTypeAudio: *const AnyObject;
    }
    unsafe { AVMediaTypeAudio }
}

/// `AVAuthorizationStatus`: 0 not determined, 1 restricted, 2 denied,
/// 3 authorized.
#[cfg(target_os = "macos")]
fn microphone_status() -> isize {
    load_avfoundation();
    let Some(cls) = objc2::runtime::AnyClass::get(c"AVCaptureDevice") else {
        return 0;
    };
    unsafe { msg_send![cls, authorizationStatusForMediaType: av_audio_media_type()] }
}

#[cfg(target_os = "macos")]
fn microphone_authorized() -> bool {
    microphone_status() == 3
}

#[cfg(not(target_os = "macos"))]
fn microphone_authorized() -> bool {
    true
}

#[cfg(target_os = "macos")]
fn request_microphone_access() {
    load_avfoundation();
    if microphone_status() == 3 {
        return;
    }
    if let Some(cls) = objc2::runtime::AnyClass::get(c"AVCaptureDevice") {
        // Native macOS prompt. Onboarding keeps polling permission_status, so
        // the card flips to "Разрешено" once the user answers.
        let block: block2::RcBlock<dyn Fn(objc2::runtime::Bool)> =
            block2::RcBlock::new(move |_granted: objc2::runtime::Bool| {});
        unsafe {
            let _: () = msg_send![
                cls,
                requestAccessForMediaType: av_audio_media_type(),
                completionHandler: &*block
            ];
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    // Always offer the exact System Settings pane as a reliable fallback.
    open_privacy_pane("Privacy_Microphone");
}

#[cfg(not(target_os = "macos"))]
fn request_microphone_access() {}

#[cfg(target_os = "macos")]
fn screen_capture_authorized() -> bool {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGPreflightScreenCaptureAccess() -> u8;
    }
    unsafe { CGPreflightScreenCaptureAccess() != 0 }
}

#[cfg(not(target_os = "macos"))]
fn screen_capture_authorized() -> bool {
    true
}

pub fn permission_status_impl() -> PermissionStatus {
    PermissionStatus {
        // AVCaptureDevice is the primary source, but TCC sometimes reports a
        // stale status. Opening the real input stream through CoreAudio is the
        // ground truth: if it opens, the microphone is actually usable.
        microphone: microphone_authorized() || crate::audio::microphone_available(),
        accessibility: accessibility_trusted(),
        screen_capture: screen_capture_authorized(),
    }
}

#[cfg(target_os = "macos")]
fn request_screen_capture() {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGRequestScreenCaptureAccess() -> u8;
    }
    unsafe {
        CGRequestScreenCaptureAccess();
    }
}

#[cfg(not(target_os = "macos"))]
fn request_screen_capture() {}

fn open_privacy_pane(anchor: &str) {
    let url = format!(
        "x-apple.systempreferences:com.apple.preference.security?{anchor}"
    );
    let _ = Command::new("open").arg(url).spawn();
}

pub fn request_permission_impl(kind: &str) -> Result<PermissionStatus, String> {
    match kind {
        "microphone" => request_microphone_access(),
        "accessibility" => open_privacy_pane("Privacy_Accessibility"),
        "screen_capture" | "screen" => {
            // Triggers the macOS "record this screen" prompt when possible; the
            // settings pane remains the reliable fallback on older releases.
            request_screen_capture();
            open_privacy_pane("Privacy_ScreenCapture");
        }
        other => return Err(format!("unknown permission: {other}")),
    }
    std::thread::sleep(Duration::from_millis(250));
    Ok(permission_status_impl())
}

fn prompt_accessibility_settings() {
    let script = r#"display dialog "Smart Clip needs Accessibility permission to copy the selected text.\n\nEnable Nori in System Settings → Privacy & Security → Accessibility." buttons {"Cancel", "Open Settings"} default button "Open Settings" with title "Nori · Accessibility" with icon caution
if button returned of result is "Open Settings" then
    do shell script "open 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'"
end if"#;
    let _ = osascript(script);
}

/// Pick the text Smart Clip should quote. When the app has no selection the
/// pasteboard may still hold something the user copied themselves; in that case
/// keep it instead of aborting the clip.
pub fn resolve_clipboard_text(selected: &str, previous: &str) -> String {
    let selected = selected.trim();
    if !selected.is_empty() {
        return selected.to_string();
    }
    previous.trim().to_string()
}

fn capture_selection() -> Result<String, String> {
    // Save the user's clipboard, blank it so a missing copy is detectable, then
    // copy the selection with a physical key code (layout-independent) and give
    // the frontmost app time to publish the new pasteboard contents.
    // The snapshot keeps every pasteboard type (text, images, files, RTF, URLs)
    // so Smart Clip no longer wipes non-text content the user had copied.
    let previous = clipboard_read();
    let snapshot = clipboard_snapshot();
    clipboard_clear();
    let copy_result = osascript(
        "tell application \"System Events\" to key code 8 using command down",
    );
    // Slow Electron apps can take a few hundred ms to fill the pasteboard.
    let mut selected = String::new();
    for _ in 0..6 {
        std::thread::sleep(Duration::from_millis(80));
        selected = clipboard_read();
        if !selected.trim().is_empty() {
            break;
        }
    }
    let restore = clipboard_restore(&snapshot);
    restore?;
    // If Cmd+C did not change the pasteboard (no selection, or the user copied
    // just before the hotkey), fall back to the existing clipboard text.
    let text = resolve_clipboard_text(&selected, &previous);
    if text.is_empty() {
        copy_result.map_err(|e| {
            format!("Accessibility permission is required to copy the selection: {e}")
        })?;
        return Err("No text is selected or copied. Select something or copy text first.".into());
    }
    Ok(text)
}

#[cfg(target_os = "macos")]
fn frontmost_app_name() -> Result<String, String> {
    use objc2_app_kit::NSWorkspace;
    // NSWorkspace is the authoritative source for the real frontmost app.
    let workspace = NSWorkspace::sharedWorkspace();
    if let Some(app) = workspace.frontmostApplication() {
        if let Some(name) = app.localizedName() {
            let name = name.to_string();
            if !name.trim().is_empty() {
                return Ok(name);
            }
        }
    }
    osascript("tell application \"System Events\" to get name of first application process whose frontmost is true")
        .map(|name| name.trim().to_string())
}

#[cfg(not(target_os = "macos"))]
fn frontmost_app_name() -> Result<String, String> {
    Err("frontmost app detection is only available on macOS".into())
}

/// Map the live frontmost app to the exact AppleScript application name. Only
/// supported browsers return a script; everything else must not invent a URL.
fn browser_script(app_name: &str) -> Option<String> {
    let lower = app_name.trim().to_ascii_lowercase();
    let (application, script_body) = if lower == "google chrome" || lower == "chrome" {
        (
            "Google Chrome",
            "get URL of active tab of front window",
        )
    } else if lower == "arc" {
        ("Arc", "get URL of active tab of front window")
    } else if lower == "brave browser" || lower == "brave" {
        ("Brave Browser", "get URL of active tab of front window")
    } else if lower == "safari" {
        ("Safari", "get URL of front document")
    } else {
        return None;
    };
    Some(format!(
        "tell application \"{}\" to {}",
        escape_applescript(application),
        script_body
    ))
}

fn browser_url(app_name: &str) -> Option<String> {
    let script = browser_script(app_name)?;
    osascript(&script)
        .ok()
        .map(|url| url.trim().to_string())
        .filter(|url| !url.is_empty() && url != "missing value")
}

/// Describe the source shown in a quote: only append a URL that was actually
/// read from the live frontmost browser. Unsupported apps get name + time.
pub fn smart_clip_source(app_name: &str, url: Option<&str>) -> String {
    let name = app_name.trim();
    let name = if name.is_empty() { "Unknown app" } else { name };
    match url.map(str::trim).filter(|url| !url.is_empty()) {
        Some(url) if url.chars().count() > 70 => {
            // Long search-result URLs become one compact Markdown link instead
            // of a ten-line raw URL inside the note.
            format!("[{name}]({url})")
        }
        Some(url) => format!("{name} · {url}"),
        None => name.to_string(),
    }
}

/// Append a block to a note file and verify the bytes really landed on disk.
/// Returns `(final_name, content)`: the save can rename the note from its first
/// `# heading`, just like a frontend autosave.
pub fn append_to_note_disk_named(
    store: &NotesStore,
    name: &str,
    block: &str,
) -> Result<(String, String), String> {
    let existing = store.read(name)?;
    if crate::notes::is_board_content(&existing) {
        return Err(
            "This note is an infinite board. Open a regular note before inserting Markdown text."
                .into(),
        );
    }
    let next = append_block(&existing, block);
    let saved = store.save(name, &next)?;
    let final_name = saved.name;
    let on_disk = store.read(&final_name)?;
    if on_disk != next {
        return Err(format!(
            "note {final_name} was written but the file on disk does not match"
        ));
    }
    Ok((final_name, on_disk))
}

/// Append a block and return the resulting file content (kept for tests).
#[cfg(test)]
pub fn append_to_note_disk(
    store: &NotesStore,
    name: &str,
    block: &str,
) -> Result<String, String> {
    Ok(append_to_note_disk_named(store, name, block)?.1)
}

fn append_to_active_note(app: &AppHandle, block: &str) -> Result<(String, String), String> {
    // Flush the debounced editor buffer first so we do not append to a stale
    // file or clobber the user's latest keystrokes when the event comes back.
    flush_frontend(app)?;
    let state = app.state::<AppState>();
    let name = state
        .active_note
        .lock()
        .map_err(|_| "active note state poisoned".to_string())?
        .clone()
        .ok_or_else(|| "no active note".to_string())?;
    let (final_name, content) = append_to_note_disk_named(&state.notes, &name, block)?;
    if final_name != name {
        {
            let mut active = state
                .active_note
                .lock()
                .map_err(|_| "active note state poisoned".to_string())?;
            if active.as_deref() == Some(name.as_str()) {
                *active = Some(final_name.clone());
            }
        }
        crate::persist_active_note(&state);
        crate::mutate_tabs(&state, |config| {
            if let Some(tab) = config.open_tabs.iter_mut().find(|tab| **tab == name) {
                *tab = final_name.clone();
            }
            if config.active_tab.as_deref() == Some(name.as_str()) {
                config.active_tab = Some(final_name.clone());
            }
        });
        let _ = app.emit("nori://notes-changed", ());
    }
    // The full text travels with the event so the frontend can replace its
    // editor buffer (and `lastSavedValue`) instead of racing the autosave.
    // The inserted `block` is also carried: if the user typed newer text after
    // `flush_frontend`, the frontend appends the block to its live buffer
    // instead of clobbering it with the on-disk snapshot (BUG-1).
    let _ = app.emit(
        NOTE_UPDATED_FROM_DISK_EVENT,
        serde_json::json!({ "note": final_name, "content": content, "block": block }),
    );
    let _ = app.emit(NOTE_UPDATED_EVENT, final_name.clone());
    Ok((final_name, content))
}

pub fn emit_toast_pub(app: &AppHandle, message: &str, tone: &str) {
    emit_toast(app, message, tone);
}

pub fn notify_error(app: &AppHandle, title: &str, message: &str) {
    notify(&format!("Nori · {title}"), message);
    emit_toast(app, message, "danger");
}

fn emit_toast(app: &AppHandle, message: &str, tone: &str) {
    let _ = app.emit(
        TOAST_EVENT,
        serde_json::json!({ "message": message, "tone": tone }),
    );
}

pub fn smart_clip_impl(app: &AppHandle) -> Result<String, String> {
    if !accessibility_trusted() {
        prompt_accessibility_settings();
        return Err(
            "Accessibility permission is required for Smart Clip. Enable Nori in System Settings → Privacy & Security → Accessibility."
                .into(),
        );
    }
    // Resolve the source before copying so the AppleScript copy cannot change
    // which app we attribute the quote to.
    let app_name = frontmost_app_name().unwrap_or_else(|_| "Unknown app".into());
    let url = browser_url(&app_name);
    let text = capture_selection()?;
    let time = Local::now().format("%H:%M").to_string();
    let template = app
        .state::<AppState>()
        .config
        .lock()
        .map_err(|_| "config state poisoned".to_string())?
        .smart_clip_template
        .clone();
    let quote = format_smart_clip(&text, &app_name, url.as_deref(), &time, &template);
    let (note, _content) = append_to_active_note(app, &quote)?;
    let language = crate::i18n::language(app);
    let confirmation = if language.is_ru() {
        format!("Цитата из {app_name}")
    } else {
        format!("Clipped from {app_name}")
    };
    notify("Nori · Smart Clip", &format!("{confirmation} → {note}"));
    emit_toast(app, &confirmation, "success");
    Ok(quote)
}

#[cfg(target_os = "macos")]
fn recognize_text(path: &str) -> Result<String, String> {
    unsafe {
        let ns_path = NSString::from_str(path);
        let url = NSURL::fileURLWithPath(&ns_path);
        let options = NSDictionary::new();
        let handler = VNImageRequestHandler::initWithURL_options(
            VNImageRequestHandler::alloc(),
            &url,
            &options,
        );
        let request = VNRecognizeTextRequest::new();
        request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
        request.setUsesLanguageCorrection(true);
        // Russian first, English second, matching the user's notes and calls.
        let languages = [NSString::from_str("ru-RU"), NSString::from_str("en-US")];
        let language_refs = [&*languages[0], &*languages[1]];
        request.setRecognitionLanguages(&NSArray::from_slice(&language_refs));
        request.setAutomaticallyDetectsLanguage(false);
        let request_ref: &objc2_vision::VNRequest = request.as_super();
        let requests = NSArray::from_slice(&[request_ref]);
        handler
            .performRequests_error(&requests)
            .map_err(|error| error.localizedDescription().to_string())?;
        let observations = request
            .results()
            .ok_or_else(|| "Vision returned no observations".to_string())?;
        let mut lines = Vec::new();
        for observation in observations.iter() {
            if let Some(candidate) = observation.topCandidates(1).firstObject() {
                let line = candidate.string().to_string();
                if !line.trim().is_empty() {
                    lines.push(line);
                }
            }
        }
        Ok(lines.join("\n"))
    }
}

#[cfg(not(target_os = "macos"))]
fn recognize_text(_path: &str) -> Result<String, String> {
    Err("Vision OCR is only available on macOS".into())
}

fn capture_screen_region() -> Result<std::path::PathBuf, String> {
    let path = std::env::temp_dir().join(format!("nori-ocr-{}.png", std::process::id()));
    let _ = std::fs::remove_file(&path);
    let status = Command::new("screencapture")
        .args(["-i", "-x", "-t", "png"])
        .arg(&path)
        .status()
        .map_err(|e| format!("cannot start screencapture: {e}"))?;
    if !status.success() {
        return Err("Screen capture was cancelled".into());
    }
    let meta = std::fs::metadata(&path).map_err(|_| "Screen capture was cancelled".to_string())?;
    if meta.len() < 128 {
        let _ = std::fs::remove_file(&path);
        return Err("Screen capture was empty".into());
    }
    Ok(path)
}

pub fn ocr_impl(app: &AppHandle) -> Result<String, String> {
    // Get Nori out of the way before the interactive region picker appears, and
    // give the compositor a moment to remove the window from the screen.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    std::thread::sleep(Duration::from_millis(180));

    let outcome = (|| -> Result<(String, String), String> {
        let path = capture_screen_region()?;
        let recognized = recognize_text(&path.to_string_lossy());
        let _ = std::fs::remove_file(&path);
        let text = recognized?;
        if text.trim().is_empty() {
            return Err("No text recognized in that region".into());
        }
        let time = Local::now().format("%H:%M").to_string();
        let (note, _content) = append_to_active_note(app, &format_ocr_block(&text, &time))?;
        Ok((text, note))
    })();

    // Bring Nori back immediately, with the editor focused, whether the capture
    // succeeded or was cancelled.
    show_main_window(app);
    if let Ok((text, note)) = &outcome {
        let language = crate::i18n::language(app);
        let message = if language.is_ru() {
            format!("OCR добавлен в {note}")
        } else {
            format!("OCR inserted into {note}")
        };
        emit_toast(app, &message, "success");
        return Ok(text.clone());
    }
    outcome.map(|(text, _)| text)
}

pub fn handle_global_action(app: &AppHandle, action: crate::config::Action) {
    match action {
        crate::config::Action::Toggle => crate::toggle_main_window(app),
        crate::config::Action::Ghost => {
            if let Err(error) = toggle_ghost_impl(app) {
                emit_toast(app, &error, "danger");
            }
        }
        crate::config::Action::Clip => {
            let handle = app.clone();
            std::thread::spawn(move || {
                if let Err(error) = smart_clip_impl(&handle) {
                    notify("Nori · Smart Clip", &error);
                    emit_toast(&handle, &error, "danger");
                }
            });
        }
        crate::config::Action::Ocr => {
            let handle = app.clone();
            std::thread::spawn(move || {
                if let Err(error) = ocr_impl(&handle) {
                    notify("Nori · OCR", &error);
                    emit_toast(&handle, &error, "danger");
                }
            });
        }
        crate::config::Action::Record => crate::audio::toggle_recording_action(app),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_multiline_smart_clip_quote() {
        let quote = format_smart_clip(
            "First line\n\nSecond line",
            "Google Chrome",
            Some("https://nori.test/article"),
            "12:34",
            "{text}\n>\n> — {source} · {time}\n",
        );
        assert_eq!(
            quote,
            "> First line\n>\n> Second line\n>\n> — Google Chrome · https://nori.test/article · 12:34"
        );
    }

    #[test]
    fn browser_scripts_only_target_real_browsers() {
        assert!(browser_script("Google Chrome")
            .unwrap()
            .contains("URL of active tab of front window"));
        assert!(browser_script("Arc")
            .unwrap()
            .contains("URL of active tab of front window"));
        assert!(browser_script("Brave Browser")
            .unwrap()
            .contains("URL of active tab of front window"));
        assert!(browser_script("Safari")
            .unwrap()
            .contains("URL of front document"));
        assert!(browser_script("Notes").is_none());
        assert!(browser_script("Finder").is_none());
    }

    #[test]
    fn unsupported_apps_never_get_a_fabricated_url() {
        assert_eq!(smart_clip_source("Notes", None), "Notes");
        assert_eq!(
            smart_clip_source("Google Chrome", Some("https://nori.test")),
            "Google Chrome · https://nori.test"
        );
        assert_eq!(smart_clip_source("Notes", Some("   ")), "Notes");
    }

    #[test]
    fn long_urls_use_a_compact_markdown_link() {
        let url = format!("https://www.google.com/search?q={}", "nori".repeat(20));
        assert!(url.chars().count() > 70);
        assert_eq!(
            smart_clip_source("Google Chrome", Some(&url)),
            format!("[Google Chrome]({url})")
        );
        assert_eq!(
            smart_clip_source("Google Chrome", Some("https://nori.test/short")),
            "Google Chrome · https://nori.test/short"
        );
    }

    #[test]
    fn smart_clip_uses_custom_template_and_falls_back_when_broken() {
        let custom = format_smart_clip("hello", "Chrome", None, "09:05", "«{text}» ({source}, {time})");
        assert_eq!(custom, "«> hello» (Chrome, 09:05)");
        let fallback = format_smart_clip("hello", "Chrome", None, "09:05", "no placeholders");
        assert!(fallback.contains("> hello"));
        assert!(fallback.contains("Chrome"));
    }

    #[test]
    fn clip_text_is_trimmed_and_truncated() {
        let long = "x".repeat(20_050);
        let out = truncate_clip(&long, 20_000);
        assert_eq!(out.chars().count(), 20_001);
        assert!(out.ends_with('…'));
        assert_eq!(truncate_clip("  hi  ", 10), "hi");
    }

    #[test]
    fn appends_blocks_with_one_blank_line() {
        assert_eq!(append_block("", "hello"), "hello\n");
        assert_eq!(append_block("body\n", "quote"), "body\n\nquote\n");
        assert_eq!(append_block("body\n\n", "quote\n"), "body\n\nquote\n");
    }

    #[test]
    fn smart_clip_and_ocr_pipeline_really_writes_the_md_file() {
        let dir = tempfile::tempdir().unwrap();
        let store = NotesStore::new_with_meta(
            dir.path().join("notes"),
            dir.path().join("config").join("notes-meta.json"),
        );
        store.save("Inbox.md", "# Inbox\n\nNotes live here.\n").unwrap();

        let quote = format_smart_clip(
            "Quote pulled from Chrome",
            "Google Chrome",
            Some("https://nori.test/quote"),
            "14:30",
            "{text}\n>\n> — {source} · {time}\n",
        );
        let after_clip = append_to_note_disk(&store, "Inbox.md", &quote).unwrap();
        let disk_after_clip =
            std::fs::read_to_string(store.root().join("Inbox.md")).unwrap();
        assert!(disk_after_clip.contains("# Inbox"));
        assert!(disk_after_clip.contains("Quote pulled from Chrome"));
        assert_eq!(disk_after_clip, after_clip);

        let ocr = format_ocr_block("Recognized screen text", "14:32");
        let after_ocr = append_to_note_disk(&store, "Inbox.md", &ocr).unwrap();
        let disk_after_ocr =
            std::fs::read_to_string(store.root().join("Inbox.md")).unwrap();
        assert!(disk_after_ocr.contains("Recognized screen text"));
        assert_eq!(disk_after_ocr, after_ocr);
        println!(
            "[disk-proof] {} now contains:\n{}",
            store.root().join("Inbox.md").display(),
            disk_after_ocr
        );
    }

    #[test]
    fn clipboard_falls_back_to_existing_text() {
        assert_eq!(resolve_clipboard_text("selection", "old"), "selection");
        assert_eq!(resolve_clipboard_text("  ", "already copied"), "already copied");
        assert_eq!(resolve_clipboard_text("", "  "), "");
    }

    #[test]
    fn formats_ocr_block_with_timestamp() {
        let block = format_ocr_block("Recognized text\nsecond line", "14:02");
        assert_eq!(
            block,
            "## Screen capture · 14:02\n\nRecognized text\nsecond line\n"
        );
    }

    #[test]
    fn apple_script_strings_are_escaped() {
        assert_eq!(
            escape_applescript("a \"quoted\" \\ path"),
            "a \\\"quoted\\\" \\\\ path"
        );
    }

    #[test]
    fn native_appends_refuse_board_files_and_can_follow_renames() {
        let dir = tempfile::tempdir().unwrap();
        let store = NotesStore::new_with_meta(
            dir.path().join("notes"),
            dir.path().join("config").join("notes-meta.json"),
        );
        let board = "# Board\n<!-- nori-board:v1 -->\n{\"version\":1,\"nodes\":[],\"camera\":{\"x\":0,\"y\":0,\"scale\":1},\"grid\":true}\n";
        store.save("Board.md", board).unwrap();
        let error = append_to_note_disk_named(&store, "Board.md", "> quote").unwrap_err();
        assert!(error.contains("board"));
        assert_eq!(store.read("Board.md").unwrap(), board);

        store.save("Inbox.md", "# Inbox\n\nBody\n").unwrap();
        let (final_name, content) =
            append_to_note_disk_named(&store, "Inbox.md", "> quote").unwrap();
        assert_eq!(final_name, "Inbox.md");
        assert!(content.contains("> quote"));
    }
}
