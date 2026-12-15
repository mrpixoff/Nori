//! Markdown note storage, autosave and ephemeral-note lifecycle.

use chrono::{Duration, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

pub const NOTE_EXT: &str = "md";
pub const TEMP_TTL_HOURS: i64 = 24;
pub const ASSETS_DIR: &str = "Assets";
pub const MAX_DESCRIPTION_LEN: usize = 120;
const META_FILE: &str = "notes-meta.json";
const MAX_TITLE_LEN: usize = 80;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct NoteMeta {
    pub name: String,
    pub title: String,
    pub description: String,
    pub modified_ms: i64,
    pub size: u64,
    pub temp: bool,
    pub created_ms: i64,
    pub expires_ms: Option<i64>,
    pub preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
struct NoteSidecar {
    created_ms: i64,
    temp: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct MetaDb {
    notes: BTreeMap<String, NoteSidecar>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaveResult {
    pub name: String,
    pub saved_ms: i64,
    pub size: u64,
    pub temp: bool,
    pub expires_ms: Option<i64>,
}

#[derive(Debug)]
pub struct NotesStore {
    root: PathBuf,
    meta_path: PathBuf,
}

impl NotesStore {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        let root = root.into();
        let meta_path = root.join(".config").join(META_FILE);
        Self { root, meta_path }
    }

    pub fn default_store() -> Result<Self, String> {
        let home = dirs::home_dir().ok_or_else(|| "cannot locate home directory".to_string())?;
        let documents = home.join("Documents");
        let current = documents.join("Nori");
        let legacy = documents.join("Kiro");
        if !current.exists() && legacy.exists() {
            let _ = fs::rename(&legacy, &current);
        }
        Ok(Self::new(current))
    }

    pub fn new_with_meta(root: impl Into<PathBuf>, meta_path: impl Into<PathBuf>) -> Self {
        Self {
            root: root.into(),
            meta_path: meta_path.into(),
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn ensure_root(&self) -> Result<(), String> {
        fs::create_dir_all(&self.root)
            .map_err(|e| format!("cannot create notes directory {}: {e}", self.root.display()))
    }

    fn load_meta(&self) -> MetaDb {
        let Ok(raw) = fs::read_to_string(&self.meta_path) else {
            return MetaDb::default();
        };
        serde_json::from_str(&raw).unwrap_or_default()
    }

    fn save_meta(&self, db: &MetaDb) -> Result<(), String> {
        let json = serde_json::to_string_pretty(db).map_err(|e| e.to_string())?;
        if let Some(parent) = self.meta_path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        crate::config::atomic_write(&self.meta_path, json.as_bytes())
            .map_err(|e| format!("cannot write note metadata: {e}"))
    }

    /// Clean a heading for use as a file name. Returns `None` when nothing
    /// meaningful is left, so auto-rename can never turn a note into
    /// `Untitled.md` just because the user typed `#`.
    pub fn sanitize_title_opt(title: &str) -> Option<String> {
        let trimmed = title.trim().trim_end_matches(".md");
        let mut out = String::with_capacity(trimmed.len());
        for ch in trimmed.chars() {
            if ch.is_control() {
                continue;
            }
            match ch {
                '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => out.push('-'),
                _ => out.push(ch),
            }
        }
        let cleaned = out.trim().trim_matches('.').trim();
        let result: String = cleaned.chars().take(MAX_TITLE_LEN).collect();
        let result = result.trim().trim_matches('.').trim().to_string();
        if result.is_empty() {
            None
        } else {
            Some(result)
        }
    }

    pub fn sanitize_title(title: &str) -> String {
        Self::sanitize_title_opt(title).unwrap_or_else(|| "Untitled".into())
    }

    fn valid_name(name: &str) -> bool {
        !name.is_empty()
            && !name.contains('/')
            && !name.contains('\\')
            && !name.contains("..")
            && !name.starts_with('.')
            && Path::new(name)
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.eq_ignore_ascii_case(NOTE_EXT))
                .unwrap_or(false)
    }

    pub fn path_for(&self, name: &str) -> Result<PathBuf, String> {
        if !Self::valid_name(name) {
            return Err(format!("invalid note name: {name}"));
        }
        Ok(self.root.join(name))
    }

    pub fn exists(&self, name: &str) -> bool {
        self.path_for(name).map(|path| path.is_file()).unwrap_or(false)
    }

    pub fn list(&self) -> Result<Vec<NoteMeta>, String> {
        self.ensure_root()?;
        let db = self.load_meta();
        let mut notes = Vec::new();
        let entries = fs::read_dir(&self.root)
            .map_err(|e| format!("cannot list {}: {e}", self.root.display()))?;
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if path
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| !ext.eq_ignore_ascii_case(NOTE_EXT))
                .unwrap_or(true)
            {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
                continue;
            };
            let Ok(meta) = fs::metadata(&path) else {
                continue;
            };
            let modified = meta.modified().ok();
            let modified_ms = system_time_ms(modified);
            let created_ms = system_time_ms(meta.created().ok())
                .min(modified_ms)
                .max(0);
            let sidecar = db.notes.get(&name).cloned().unwrap_or(NoteSidecar {
                created_ms,
                temp: false,
            });
            let created_ms = if sidecar.created_ms > 0 {
                sidecar.created_ms.min(modified_ms.max(1))
            } else {
                created_ms
            };
            let expires_ms = sidecar
                .temp
                .then(|| created_ms + Duration::hours(TEMP_TTL_HOURS).num_milliseconds());
            let content = fs::read_to_string(&path).unwrap_or_default();
            let preview = make_preview(&content);
            let title = content
                .lines()
                .find_map(|line| line.strip_prefix("# "))
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .unwrap_or_else(|| name.trim_end_matches(".md"))
                .to_string();
            let description = parse_description(&content);
            notes.push(NoteMeta {
                name,
                title,
                description,
                modified_ms,
                size: meta.len(),
                temp: sidecar.temp,
                created_ms,
                expires_ms,
                preview,
            });
        }
        notes.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
        Ok(notes)
    }

    pub fn read(&self, name: &str) -> Result<String, String> {
        let path = self.path_for(name)?;
        fs::read_to_string(&path).map_err(|e| format!("cannot read {name}: {e}"))
    }

    pub fn save(&self, name: &str, content: &str) -> Result<SaveResult, String> {
        self.ensure_root()?;
        let path = self.path_for(name)?;
        crate::config::atomic_write(&path, content.as_bytes())
            .map_err(|e| format!("cannot save {name}: {e}"))?;

        // A first line like `# Meeting notes` owns the file name. Empty or
        // missing headings (including a lone `#`) never rename anything.
        let mut current = name.to_string();
        if let Some(heading) = first_line_heading(content) {
            if let Some(base) = Self::sanitize_title_opt(&heading) {
                current = self.rename(&current, &base)?;
            }
        }

        let now = Utc::now().timestamp_millis();
        let mut db = self.load_meta();
        let sidecar = db.notes.entry(current.clone()).or_insert(NoteSidecar {
            created_ms: now,
            temp: false,
        });
        if sidecar.created_ms <= 0 {
            sidecar.created_ms = now;
        }
        let (temp, expires_ms) = (
            sidecar.temp,
            sidecar
                .temp
                .then(|| sidecar.created_ms + Duration::hours(TEMP_TTL_HOURS).num_milliseconds()),
        );
        self.save_meta(&db)?;
        Ok(SaveResult {
            name: current,
            saved_ms: now,
            size: content.len() as u64,
            temp,
            expires_ms,
        })
    }

    pub fn create(&self, title: &str) -> Result<NoteMeta, String> {
        self.ensure_root()?;
        let base = Self::sanitize_title(title);
        let mut candidate = format!("{base}.md");
        let mut counter = 2;
        while self.exists(&candidate) {
            candidate = format!("{base}-{counter}.md");
            counter += 1;
            if counter > 9999 {
                return Err("cannot allocate a new note name".into());
            }
        }
        let content = format!("# {base}\n\n");
        self.save(&candidate, &content)?;
        let now = Utc::now().timestamp_millis();
        let mut db = self.load_meta();
        db.notes.insert(
            candidate.clone(),
            NoteSidecar {
                created_ms: now,
                temp: false,
            },
        );
        self.save_meta(&db)?;
        self.list()?
            .into_iter()
            .find(|note| note.name == candidate)
            .ok_or_else(|| "note was created but cannot be listed".to_string())
    }

    /// Import an external Markdown file into the notes folder under a unique
    /// name. Returns the stored file name.
    pub fn import_note(&self, preferred_name: &str, content: &str) -> Result<String, String> {
        self.ensure_root()?;
        let base = Self::sanitize_title(preferred_name);
        let mut candidate = format!("{base}.md");
        let mut counter = 2;
        while self.exists(&candidate) {
            candidate = format!("{base}-{counter}.md");
            counter += 1;
            if counter > 9999 {
                return Err("cannot allocate a note name".into());
            }
        }
        crate::config::atomic_write(&self.root.join(&candidate), content.as_bytes())
            .map_err(|e| format!("cannot write {candidate}: {e}"))?;
        let now = Utc::now().timestamp_millis();
        let mut db = self.load_meta();
        db.notes.insert(
            candidate.clone(),
            NoteSidecar {
                created_ms: now,
                temp: false,
            },
        );
        self.save_meta(&db)?;
        Ok(candidate)
    }

    /// Rename a note file, keeping its content and sidecar metadata. Returns the
    /// new file name (which may be unchanged when the title normalizes to the
    /// current one). Never overwrites an existing note.
    pub fn rename(&self, name: &str, title: &str) -> Result<String, String> {
        let old_path = self.path_for(name)?;
        if !old_path.is_file() {
            return Err(format!("note {name} does not exist"));
        }
        let base = Self::sanitize_title(title);
        let mut candidate = format!("{base}.md");
        let mut counter = 2;
        while candidate != name && self.exists(&candidate) {
            candidate = format!("{base}-{counter}.md");
            counter += 1;
            if counter > 9999 {
                return Err("cannot allocate a new note name".into());
            }
        }
        if candidate == name {
            return Ok(candidate);
        }
        let new_path = self.path_for(&candidate)?;
        fs::rename(&old_path, &new_path)
            .map_err(|e| format!("cannot rename {name}: {e}"))?;
        let mut db = self.load_meta();
        if let Some(sidecar) = db.notes.remove(name) {
            db.notes.insert(candidate.clone(), sidecar);
        }
        self.save_meta(&db)?;
        Ok(candidate)
    }

    /// Delete a note file and its sidecar metadata.
    pub fn delete(&self, name: &str) -> Result<(), String> {
        let path = self.path_for(name)?;
        if !path.is_file() {
            return Err(format!("note {name} does not exist"));
        }
        fs::remove_file(&path).map_err(|e| format!("cannot delete {name}: {e}"))?;
        let mut db = self.load_meta();
        if db.notes.remove(name).is_some() {
            self.save_meta(&db)?;
        }
        Ok(())
    }

    /// Move a note to the macOS Trash, falling back to a permanent delete only
    /// when Trash is unavailable.
    pub fn delete_to_trash(&self, name: &str) -> Result<(), String> {
        let path = self.path_for(name)?;
        if !path.is_file() {
            return Err(format!("note {name} does not exist"));
        }
        #[cfg(target_os = "macos")]
        {
            if crate::macos_native::trash_path(&path).is_err() {
                fs::remove_file(&path).map_err(|e| format!("cannot delete {name}: {e}"))?;
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            fs::remove_file(&path).map_err(|e| format!("cannot delete {name}: {e}"))?;
        }
        let mut db = self.load_meta();
        if db.notes.remove(name).is_some() {
            self.save_meta(&db)?;
        }
        Ok(())
    }

    /// Delete notes whose file modification time is older than `days`. The
    /// active note is always preserved. `0` disables the sweep.
    pub fn purge_inactive(&self, days: u32, keep: Option<&str>) -> Result<Vec<String>, String> {
        if days == 0 {
            return Ok(Vec::new());
        }
        self.ensure_root()?;
        let cutoff = Utc::now() - Duration::days(days as i64);
        let cutoff_ms = cutoff.timestamp_millis();
        let mut removed = Vec::new();
        let entries = fs::read_dir(&self.root)
            .map_err(|e| format!("cannot list {}: {e}", self.root.display()))?;
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let is_note = path
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.eq_ignore_ascii_case(NOTE_EXT))
                .unwrap_or(false);
            if !is_note {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()).map(str::to_string) else {
                continue;
            };
            if keep == Some(name.as_str()) {
                continue;
            }
            let modified_ms = fs::metadata(&path)
                .ok()
                .and_then(|meta| meta.modified().ok())
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            if modified_ms > 0 && modified_ms <= cutoff_ms {
                if fs::remove_file(&path).is_ok() {
                    removed.push(name);
                }
            }
        }
        if !removed.is_empty() {
            let mut db = self.load_meta();
            for name in &removed {
                db.notes.remove(name);
            }
            self.save_meta(&db)?;
        }
        Ok(removed)
    }

    pub fn assets_dir(&self) -> PathBuf {
        self.root.join(ASSETS_DIR)
    }

    fn next_asset_path(&self) -> Result<PathBuf, String> {
        let dir = self.assets_dir();
        fs::create_dir_all(&dir)
            .map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
        let stamp = Utc::now().format("%Y%m%d-%H%M%S").to_string();
        let mut name = format!("{stamp}.png");
        let mut counter = 2;
        while dir.join(&name).exists() {
            name = format!("{stamp}-{counter}.png");
            counter += 1;
            if counter > 9999 {
                return Err("cannot allocate an asset name".into());
            }
        }
        Ok(dir.join(name))
    }

    /// Persist raw PNG bytes under `Assets/` and return the relative markdown
    /// path, e.g. `Assets/20261207-143002.png`.
    pub fn save_image_bytes(&self, bytes: &[u8]) -> Result<String, String> {
        let path = self.next_asset_path()?;
        fs::write(&path, bytes).map_err(|e| format!("cannot save image: {e}"))?;
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "invalid asset name".to_string())?;
        Ok(format!("{ASSETS_DIR}/{name}"))
    }

    /// Import a dropped image. PNG files are copied as-is; JPEG/WebP/GIF are
    /// converted to PNG with macOS `sips` so the note always points at `.png`.
    pub fn save_image_file(&self, source: &Path) -> Result<String, String> {
        if !source.is_file() {
            return Err(format!("image {} does not exist", source.display()));
        }
        let ext = source
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .ok_or_else(|| "unsupported image".to_string())?;
        if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif") {
            return Err(format!("unsupported image type: .{ext}"));
        }
        let dest = self.next_asset_path()?;
        if ext == "png" {
            fs::copy(source, &dest).map_err(|e| format!("cannot copy image: {e}"))?;
        } else {
            let status = std::process::Command::new("sips")
                .args([
                    "-s",
                    "format",
                    "png",
                    &source.to_string_lossy(),
                    "--out",
                    &dest.to_string_lossy(),
                ])
                .status()
                .map_err(|e| format!("cannot convert image: {e}"))?;
            if !status.success() || !dest.is_file() {
                return Err("cannot convert this image to PNG".into());
            }
        }
        let name = dest
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "invalid asset name".to_string())?;
        Ok(format!("{ASSETS_DIR}/{name}"))
    }

    /// Resolve an `Assets/...` reference to an absolute path, refusing any
    /// path that escapes the assets directory.
    pub fn asset_path(&self, relative: &str) -> Result<PathBuf, String> {
        let trimmed = relative.trim();
        let Some(name) = trimmed.strip_prefix(&format!("{ASSETS_DIR}/")) else {
            return Err(format!("invalid asset path: {relative}"));
        };
        if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains("..") {
            return Err(format!("invalid asset path: {relative}"));
        }
        let path = self.assets_dir().join(name);
        if !path.is_file() {
            return Err(format!("asset {relative} does not exist"));
        }
        Ok(path)
    }

    pub fn delete_asset(&self, relative: &str) -> Result<(), String> {
        let path = self.asset_path(relative)?;
        fs::remove_file(&path).map_err(|e| format!("cannot delete asset: {e}"))
    }

    pub fn set_temp(&self, name: &str, temp: bool) -> Result<SaveResult, String> {
        let path = self.path_for(name)?;
        if !path.is_file() {
            return Err(format!("note {name} does not exist"));
        }
        let now = Utc::now().timestamp_millis();
        let mut db = self.load_meta();
        let sidecar = db.notes.entry(name.to_string()).or_insert(NoteSidecar {
            created_ms: now,
            temp: false,
        });
        sidecar.temp = temp;
        if sidecar.created_ms <= 0 {
            sidecar.created_ms = now;
        }
        let expires_ms = temp
            .then(|| sidecar.created_ms + Duration::hours(TEMP_TTL_HOURS).num_milliseconds());
        self.save_meta(&db)?;
        let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        Ok(SaveResult {
            name: name.to_string(),
            saved_ms: now,
            size,
            temp,
            expires_ms,
        })
    }

    /// Remove temp notes older than 24h. The currently open note is never removed.
    pub fn purge_expired(&self, keep: Option<&str>) -> Result<Vec<String>, String> {
        let now = Utc::now().timestamp_millis();
        let db = self.load_meta();
        let mut removed = Vec::new();
        for (name, sidecar) in &db.notes {
            if !sidecar.temp {
                continue;
            }
            let created = if sidecar.created_ms > 0 {
                sidecar.created_ms
            } else {
                let Ok(path) = self.path_for(name) else {
                    continue;
                };
                let Ok(meta) = fs::metadata(&path) else {
                    continue;
                };
                system_time_ms(meta.created().ok())
            };
            let expired = created > 0
                && created + Duration::hours(TEMP_TTL_HOURS).num_milliseconds() <= now;
            if expired && keep != Some(name.as_str()) {
                if let Ok(path) = self.path_for(name) {
                    let _ = fs::remove_file(path);
                }
                removed.push(name.clone());
            }
        }
        if !removed.is_empty() {
            let mut db = self.load_meta();
            for name in &removed {
                db.notes.remove(name);
            }
            self.save_meta(&db)?;
        }
        Ok(removed)
    }

    pub fn temp_remaining_secs(&self, name: &str) -> Option<i64> {
        let db = self.load_meta();
        let sidecar = db.notes.get(name)?;
        if !sidecar.temp || sidecar.created_ms <= 0 {
            return None;
        }
        let expires = sidecar.created_ms + Duration::hours(TEMP_TTL_HOURS).num_milliseconds();
        Some(((expires - Utc::now().timestamp_millis()) / 1000).max(0))
    }

    pub fn search(&self, query: &str) -> Result<Vec<NoteMeta>, String> {
        let query = query.trim().to_lowercase();
        let notes = self.list()?;
        if query.is_empty() {
            return Ok(notes);
        }
        let mut scored = Vec::new();
        for note in notes {
            let name_hit = note
                .name
                .to_lowercase()
                .contains(query.as_str());
            if name_hit {
                scored.push(note);
                continue;
            }
            let content = self.read(&note.name).unwrap_or_default().to_lowercase();
            if content.contains(query.as_str()) {
                scored.push(note);
            }
        }
        Ok(scored)
    }
}

fn system_time_ms(time: Option<std::time::SystemTime>) -> i64 {
    time.and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn first_line_heading(content: &str) -> Option<String> {
    let first = content.lines().next()?;
    let first = first.trim_start_matches('\u{feff}').trim_start();
    first
        .strip_prefix("# ")
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_string)
}

fn parse_description(content: &str) -> String {
    let description = content
        .lines()
        .find_map(|line| line.trim_start().strip_prefix("## "))
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .unwrap_or_default();
    description.chars().take(MAX_DESCRIPTION_LEN).collect()
}

fn make_preview(content: &str) -> String {
    let plain: String = content
        .lines()
        .filter(|line| !line.trim_start().starts_with("<!-- nori-sketch:"))
        .map(|line| line.trim_start_matches('#').trim())
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    plain.chars().take(140).collect()
}

#[cfg(test)]
pub fn format_remaining(seconds: i64) -> String {
    if seconds >= 3600 {
        format!("{}h", seconds / 3600)
    } else if seconds >= 60 {
        format!("{}m", seconds / 60)
    } else {
        format!("{}s", seconds.max(0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread::sleep;
    use std::time::Duration as StdDuration;
    use tempfile::TempDir;

    fn store() -> (TempDir, NotesStore) {
        let dir = TempDir::new().unwrap();
        let store = NotesStore::new_with_meta(
            dir.path().join("notes"),
            dir.path().join("config").join("notes-meta.json"),
        );
        (dir, store)
    }

    #[test]
    fn creates_reads_and_lists_markdown_notes() {
        let (_dir, store) = store();
        let note = store.create("Meeting ideas").unwrap();
        assert_eq!(note.name, "Meeting ideas.md");
        assert!(store.root().join("Meeting ideas.md").is_file());

        store.save("Meeting ideas.md", "# Meeting ideas\n\n- ship Nori\n").unwrap();
        assert_eq!(
            store.read("Meeting ideas.md").unwrap(),
            "# Meeting ideas\n\n- ship Nori\n"
        );
        let listed = store.list().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].title, "Meeting ideas");
        assert!(listed[0].preview.contains("ship Nori"));
    }

    #[test]
    fn save_is_atomic_and_updates_size() {
        let (_dir, store) = store();
        store.save("Atomic.md", "hello").unwrap();
        let saved = store.save("Atomic.md", "hello world").unwrap();
        assert_eq!(saved.size, 11);
        assert!(saved.saved_ms > 0);
        assert_eq!(store.read("Atomic.md").unwrap(), "hello world");
    }

    #[test]
    fn names_are_sanitized_and_unique() {
        let (_dir, store) = store();
        assert_eq!(NotesStore::sanitize_title("a/b:c*?"), "a-b-c--");
        assert_eq!(NotesStore::sanitize_title("   "), "Untitled");
        let first = store.create("Daily note").unwrap();
        let second = store.create("Daily note").unwrap();
        assert_eq!(first.name, "Daily note.md");
        assert_eq!(second.name, "Daily note-2.md");
    }

    #[test]
    fn renames_notes_and_never_overwrites() {
        let (_dir, store) = store();
        store.save("Old.md", "# Old\n\nkeep me\n").unwrap();
        store.save("Taken.md", "already here").unwrap();

        let renamed = store.rename("Old.md", "New name").unwrap();
        assert_eq!(renamed, "New name.md");
        assert!(!store.exists("Old.md"));
        assert_eq!(store.read("New name.md").unwrap(), "# Old\n\nkeep me\n");

        let collision = store.rename("New name.md", "Taken").unwrap();
        assert_eq!(collision, "Taken-2.md");
        assert!(store.exists("Taken.md"));
        assert_eq!(store.read("Taken-2.md").unwrap(), "# Old\n\nkeep me\n");

        // Renaming to the same title is a no-op.
        assert_eq!(store.rename("Taken-2.md", "Taken-2").unwrap(), "Taken-2.md");
    }

    #[test]
    fn deletes_notes_and_metadata() {
        let (_dir, store) = store();
        store.create("Remove me").unwrap();
        store.set_temp("Remove me.md", true).unwrap();
        assert!(store.exists("Remove me.md"));
        store.delete("Remove me.md").unwrap();
        assert!(!store.exists("Remove me.md"));
        assert!(store.list().unwrap().is_empty());
        assert!(store.delete("Remove me.md").is_err());
    }

    #[test]
    fn rejects_path_traversal() {
        let (_dir, store) = store();
        assert!(store.read("../secrets.md").is_err());
        assert!(store.save("nested/evil.md", "x").is_err());
        assert!(store.save(".hidden.md", "x").is_err());
        assert!(store.save("note.txt", "x").is_err());
    }

    #[test]
    fn ephemeral_notes_expire_after_24_hours() {
        let (dir, store) = store();
        store.create("Volatile").unwrap();
        store.set_temp("Volatile.md", true).unwrap();
        let remaining = store.temp_remaining_secs("Volatile.md").unwrap();
        assert!(remaining > 86_000 && remaining <= 86_400);

        // Keep a second note alive as the active one.
        store.create("Permanent").unwrap();

        // Rewrite metadata as if the temp note is 25 hours old.
        let meta_path = dir.path().join("config").join("notes-meta.json");
        let mut db: MetaDb =
            serde_json::from_str(&fs::read_to_string(&meta_path).unwrap()).unwrap();
        db.notes.get_mut("Volatile.md").unwrap().created_ms =
            Utc::now().timestamp_millis() - Duration::hours(25).num_milliseconds();
        fs::write(&meta_path, serde_json::to_string(&db).unwrap()).unwrap();

        let removed = store.purge_expired(Some("Permanent.md")).unwrap();
        assert_eq!(removed, vec!["Volatile.md".to_string()]);
        assert!(!store.exists("Volatile.md"));
        assert!(store.exists("Permanent.md"));
        assert!(store.list().unwrap().iter().all(|note| note.name != "Volatile.md"));
    }

    #[test]
    fn active_temp_note_is_not_purged() {
        let (dir, store) = store();
        store.create("Live").unwrap();
        store.set_temp("Live.md", true).unwrap();
        let meta_path = dir.path().join("config").join("notes-meta.json");
        let mut db: MetaDb =
            serde_json::from_str(&fs::read_to_string(&meta_path).unwrap()).unwrap();
        db.notes.get_mut("Live.md").unwrap().created_ms =
            Utc::now().timestamp_millis() - Duration::hours(48).num_milliseconds();
        fs::write(&meta_path, serde_json::to_string(&db).unwrap()).unwrap();
        assert!(store.purge_expired(Some("Live.md")).unwrap().is_empty());
        assert!(store.exists("Live.md"));
    }

    #[test]
    fn temp_flag_can_be_removed() {
        let (_dir, store) = store();
        store.create("Maybe").unwrap();
        let on = store.set_temp("Maybe.md", true).unwrap();
        assert!(on.temp);
        assert!(on.expires_ms.is_some());
        let off = store.set_temp("Maybe.md", false).unwrap();
        assert!(!off.temp);
        assert!(off.expires_ms.is_none());
        assert!(store.temp_remaining_secs("Maybe.md").is_none());
    }

    #[test]
    fn search_matches_names_and_contents() {
        let (_dir, store) = store();
        store.save("Groceries.md", "# Groceries\n\nmilk, bread\n").unwrap();
        store.save("Work.md", "# Work\n\nfinish the Nori release\n").unwrap();
        let by_name = store.search("grocer").unwrap();
        assert_eq!(by_name.len(), 1);
        assert_eq!(by_name[0].name, "Groceries.md");
        let by_body = store.search("release").unwrap();
        assert_eq!(by_body.len(), 1);
        assert_eq!(by_body[0].name, "Work.md");
    }

    #[test]
    fn list_orders_by_modified_desc() {
        let (_dir, store) = store();
        store.save("Old.md", "old").unwrap();
        sleep(StdDuration::from_millis(12));
        store.save("New.md", "new").unwrap();
        let notes = store.list().unwrap();
        assert_eq!(notes[0].name, "New.md");
    }

    #[test]
    fn autosave_renames_by_first_heading() {
        let (_dir, store) = store();
        store.create("Untitled").unwrap();
        let saved = store
            .save(
                "Untitled.md",
                "# Project Alpha\n\n## A calm description\n\nship it\n",
            )
            .unwrap();
        assert_eq!(saved.name, "Project Alpha.md");
        assert!(!store.exists("Untitled.md"));
        assert!(store.exists("Project Alpha.md"));

        // Saving again with the same heading is a no-op.
        let again = store.save("Project Alpha.md", "# Project Alpha\n\nmore\n").unwrap();
        assert_eq!(again.name, "Project Alpha.md");
    }

    #[test]
    fn empty_heading_never_breaks_the_file_name() {
        let (_dir, store) = store();
        store.save("Keep me.md", "just text").unwrap();
        assert_eq!(store.save("Keep me.md", "#\n").unwrap().name, "Keep me.md");
        assert_eq!(store.save("Keep me.md", "#   \nbody").unwrap().name, "Keep me.md");
        assert_eq!(store.save("Keep me.md", "## Only subtitle\n").unwrap().name, "Keep me.md");
        assert!(store.exists("Keep me.md"));
    }

    #[test]
    fn auto_rename_sanitizes_and_uses_dash_suffix_on_collision() {
        let (_dir, store) = store();
        store.save("Taken.md", "# Taken\n").unwrap();
        store.save("Draft.md", "# Draft\n").unwrap();
        let saved = store
            .save("Draft.md", "# a/b:c*? \"quoted\" <tag> | pipe\n")
            .unwrap();
        assert_eq!(saved.name, "a-b-c-- -quoted- -tag- - pipe.md");

        // `#` itself is a legal filename character and is preserved.
        let hashed = store.save("Hash.md", "# C# notes\n").unwrap();
        assert_eq!(hashed.name, "C# notes.md");

        // Colliding headings get `-2`, then `-3`.
        let collision = store.save("C# notes.md", "# Taken\n").unwrap();
        assert_eq!(collision.name, "Taken-2.md");
        let third = store
            .save("Another.md", "# Taken\n")
            .unwrap();
        assert_eq!(third.name, "Taken-3.md");
        assert!(store.exists("Taken.md"));
    }

    #[test]
    fn list_exposes_the_first_description_subtitle() {
        let (_dir, store) = store();
        store
            .save(
                "Brief.md",
                "# Weekly brief\n\n## Product and design notes\n\nbody\n",
            )
            .unwrap();
        let listed = store.list().unwrap();
        assert_eq!(listed[0].title, "Weekly brief");
        assert_eq!(listed[0].description, "Product and design notes");

        store.save("Plain.md", "# Plain\n\nno subtitle\n").unwrap();
        let plain = store
            .list()
            .unwrap()
            .into_iter()
            .find(|note| note.name == "Plain.md")
            .unwrap();
        assert!(plain.description.is_empty());
    }

    #[test]
    fn purges_inactive_notes_by_modification_time() {
        let (dir, store) = store();
        store.save("Fresh.md", "# Fresh\n").unwrap();
        store.save("Stale.md", "# Stale\n").unwrap();
        store.save("Kept.md", "# Kept\n").unwrap();

        // Backdate two files by hand.
        let old = std::time::SystemTime::now() - StdDuration::from_secs(20 * 24 * 3600);
        for name in ["Stale.md", "Kept.md"] {
            let file = fs::File::options()
                .write(true)
                .open(dir.path().join("notes").join(name))
                .unwrap();
            file.set_modified(old).unwrap();
        }

        let removed = store.purge_inactive(14, Some("Kept.md")).unwrap();
        assert_eq!(removed, vec!["Stale.md".to_string()]);
        assert!(!store.exists("Stale.md"));
        assert!(store.exists("Kept.md"));
        assert!(store.exists("Fresh.md"));

        // 0 disables the sweep.
        assert!(store.purge_inactive(0, None).unwrap().is_empty());
    }

    #[test]
    fn stores_images_in_assets_and_resolves_them_safely() {
        let (_dir, store) = store();
        let png = b"\x89PNG\r\n\x1a\nfake".to_vec();
        let relative = store.save_image_bytes(&png).unwrap();
        assert!(relative.starts_with("Assets/"));
        assert!(relative.ends_with(".png"));
        let absolute = store.asset_path(&relative).unwrap();
        assert_eq!(fs::read(&absolute).unwrap(), png);
        assert!(store.asset_path("../config.json").is_err());
        assert!(store.asset_path("Assets/../notes.md").is_err());

        // A second image in the same second gets a `-2` suffix.
        let second = store.save_image_bytes(&png).unwrap();
        assert_ne!(relative, second);

        store.delete_asset(&relative).unwrap();
        assert!(store.asset_path(&relative).is_err());
    }

    #[test]
    fn sketch_blocks_round_trip_with_the_note() {
        let (_dir, store) = store();
        // {"v":1,"s":[{"c":"accent","w":4,"o":1,"p":[10,20,50,300,180,80]}]}
        let block = "<!-- nori-sketch:v1:eyJ2IjoxLCJzIjpbeyJjIjoiYWNjZW50IiwidyI6NCwibyI6MSwicCI6WzEwLDIwLDUwLDMwMCwxODAsODBdfV19 -->";
        let content = format!(
            "# Sketch test\n\nIntro paragraph.\n{block}\n\nOutro paragraph.\n"
        );

        store.save("Sketch test.md", &content).unwrap();
        // The embedded block is stored byte-exact, no sidecar needed.
        assert_eq!(store.read("Sketch test.md").unwrap(), content);

        let listed = store.list().unwrap();
        let note = listed.iter().find(|n| n.name == "Sketch test.md").unwrap();
        assert_eq!(note.title, "Sketch test");
        assert!(note.preview.contains("Intro paragraph."));
        assert!(note.preview.contains("Outro paragraph."));
        assert!(!note.preview.contains("nori-sketch:"));

        // Saving again after another edit keeps the sketch in place and intact,
        // even when the heading renames the file.
        let renamed = format!(
            "# Renamed sketch\n\nIntro paragraph.\n{block}\n\nOutro paragraph.\n"
        );
        let result = store.save("Sketch test.md", &renamed).unwrap();
        assert_eq!(result.name, "Renamed sketch.md");
        let stored = store.read("Renamed sketch.md").unwrap();
        assert_eq!(stored, renamed);
        assert!(stored.contains(block));

        // Importing (Open / Save As round-trip) also preserves the block exactly.
        let imported = store.import_note("Imported sketch", &stored).unwrap();
        assert_eq!(store.read(&imported).unwrap(), stored);
    }

    #[test]
    fn remaining_formats_compactly() {
        assert_eq!(format_remaining(23 * 3600), "23h");
        assert_eq!(format_remaining(61), "1m");
        assert_eq!(format_remaining(-5), "0s");
    }
}
