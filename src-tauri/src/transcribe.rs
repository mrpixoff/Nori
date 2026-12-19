//! Offline call transcription: model management, WAV decoding and `whisper-rs`.
//!
//! The Whisper model is loaded only for the duration of one job and dropped
//! afterwards, so idle RAM stays close to the editor itself.

use crate::audio::ChannelEnergy;
use crate::macos_native::{emit_toast_pub, NOTE_UPDATED_EVENT, RECORDING_EVENT};
use crate::AppState;
use chrono::Local;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Emitter, Manager};
use whisper_rs::{
    FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperError,
};

pub const MODEL_DIR_NAME: &str = "models";
pub const TRANSCRIPTION_EVENT: &str = "nori://transcription";

/// Default model used when the config does not name an absolute path.
pub const DEFAULT_MODEL: &str = "ggml-large-v3-turbo-q5_0.bin";
const MODEL_BASE_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";
/// Published SHA-256 digests for the whisper.cpp models Nori can download.
const MODEL_SHA256: &[(&str, &str)] = &[
    (
        "ggml-large-v3-turbo-q5_0.bin",
        "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
    ),
    (
        "ggml-small.bin",
        "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    ),
    (
        "ggml-base.bin",
        "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    ),
    (
        "ggml-medium.bin",
        "6c14d5adee5f86394037b4e4e8b59f1673b6cee10e3cf0b11bbdbee79c156208",
    ),
];
static MODEL_TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub fn expected_model_sha256(file_name: &str) -> Option<&'static str> {
    MODEL_SHA256
        .iter()
        .find(|(name, _)| *name == file_name)
        .map(|(_, digest)| *digest)
}

pub fn sha256_hex_file(path: &Path) -> Result<String, String> {
    let mut file =
        fs::File::open(path).map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|e| format!("cannot read {}: {e}", path.display()))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    Ok(out)
}

pub fn sha256_matches_file(path: &Path, expected: &str) -> Result<bool, String> {
    Ok(sha256_hex_file(path)?.eq_ignore_ascii_case(expected))
}

fn unique_model_temp(path: &Path, file_name: &str) -> PathBuf {
    let sequence = MODEL_TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    path.with_file_name(format!(
        ".{file_name}.{}.{}.download",
        std::process::id(),
        sequence
    ))
}

pub fn cache_root() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "cannot locate home directory".to_string())?;
    let current = home.join(".cache").join("nori");
    if !current.exists() {
        // Earlier builds used `~/.cache/kiro` or the macOS default
        // `~/Library/Caches/{kiro,nori}`. Move whichever exists first.
        let mut legacy = vec![
            home.join(".cache").join("kiro"),
            home.join("Library").join("Caches").join("nori"),
            home.join("Library").join("Caches").join("kiro"),
        ];
        while let Some(candidate) = legacy.pop() {
            if candidate.exists() {
                if fs::rename(&candidate, &current).is_ok() {
                    break;
                }
            }
        }
    }
    Ok(current)
}

pub fn model_path(model: &str) -> Result<PathBuf, String> {
    let raw = Path::new(model);
    if raw.is_absolute() {
        return Ok(raw.to_path_buf());
    }
    let name = raw
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .unwrap_or(DEFAULT_MODEL);
    Ok(cache_root()?.join(MODEL_DIR_NAME).join(name))
}

/// Convert whisper's centisecond counters to `mm:ss` (or `h:mm:ss`).
pub fn format_timestamp(centiseconds: i64) -> String {
    let total = (centiseconds.max(0) / 100) as u64;
    let seconds = total % 60;
    let minutes = (total / 60) % 60;
    let hours = total / 3600;
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes:02}:{seconds:02}")
    }
}

/// Which recorded channel dominates a Whisper segment.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Speaker {
    Me,
    Interlocutor,
}

impl Speaker {
    pub fn label(self) -> &'static str {
        match self {
            Speaker::Me => "Я",
            Speaker::Interlocutor => "Собеседник",
        }
    }
}

/// A single whisper segment as shown in the note.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TranscriptLine {
    pub start_cs: i64,
    pub end_cs: i64,
    pub text: String,
    pub speaker: Option<Speaker>,
}

/// Compare average microphone and system-audio loudness for a segment.
pub fn speaker_for_span(
    start_cs: i64,
    end_cs: i64,
    energy: &ChannelEnergy,
) -> Option<Speaker> {
    if energy.system.is_empty() && energy.mic.is_empty() {
        return None;
    }
    let window_ms = energy.window_ms.max(1) as u64;
    let index = |centiseconds: i64| -> usize {
        (centiseconds.max(0) as u64 * 10 / window_ms) as usize
    };
    let start = index(start_cs);
    let end = index(end_cs).max(start + 1);
    let average = |values: &[f32]| -> f32 {
        if values.is_empty() {
            return 0.0;
        }
        let from = start.min(values.len() - 1);
        let to = end.min(values.len()).max(from + 1);
        values[from..to].iter().sum::<f32>() / (to - from) as f32
    };
    let mic = average(&energy.mic);
    let system = average(&energy.system);
    Some(if mic >= system {
        Speaker::Me
    } else {
        Speaker::Interlocutor
    })
}

pub fn format_transcript(lines: &[TranscriptLine], captured_at: &str, audio_name: &str) -> String {
    let mut out = format!("### Call transcript · {captured_at}\n\nAudio: `{audio_name}`\n");
    if lines.is_empty() {
        out.push_str("\n_No speech recognized._\n");
        return out;
    }
    out.push('\n');
    for line in lines {
        let text = line.text.trim();
        if text.is_empty() {
            continue;
        }
        let speaker = line
            .speaker
            .map(|speaker| format!(" {}:", speaker.label()))
            .unwrap_or_default();
        out.push_str(&format!(
            "**[{} → {}]**{} {}\n\n",
            format_timestamp(line.start_cs),
            format_timestamp(line.end_cs),
            speaker,
            text
        ));
    }
    out
}

fn ensure_model(app: &AppHandle, model: &str) -> Result<PathBuf, String> {
    let path = model_path(model)?;
    if path.is_file() {
        return Ok(path);
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("cannot create model directory {}: {e}", parent.display()))?;
    }
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(DEFAULT_MODEL);
    let expected_sha256 = expected_model_sha256(file_name).ok_or_else(|| {
        format!("No integrity checksum is registered for Whisper model {file_name}; refusing to download it.")
    })?;
    let url = format!("{MODEL_BASE_URL}/{file_name}");
    let temp = unique_model_temp(&path, file_name);
    let _ = fs::remove_file(&temp);
    let language = crate::i18n::language(app);
    let download_message = if language.is_ru() {
        format!("Скачиваем модель Whisper {file_name}")
    } else {
        format!("Downloading Whisper model {file_name}")
    };
    let _ = app.emit(
        RECORDING_EVENT,
        json!({
            "state": "downloading",
            "message": download_message,
        }),
    );
    let toast = if language.is_ru() {
        format!("Скачиваем модель Whisper {file_name} (один раз)")
    } else {
        format!("Downloading Whisper model {file_name} (one time)")
    };
    emit_toast_pub(app, &toast, "info");
    let status = Command::new("curl")
        .args([
            "-L",
            "--fail",
            "--retry",
            "2",
            "--silent",
            "--show-error",
            "-o",
        ])
        .arg(&temp)
        .arg(&url)
        .status()
        .map_err(|e| format!("cannot run curl: {e}"))?;
    if !status.success() {
        let _ = fs::remove_file(&temp);
        return Err(format!(
            "Whisper model download failed. Check your connection or put {file_name} in {}",
            path.parent().map(|p| p.display().to_string()).unwrap_or_default()
        ));
    }
    if !sha256_matches_file(&temp, expected_sha256)? {
        let _ = fs::remove_file(&temp);
        return Err(format!(
            "Whisper model {file_name} failed its SHA-256 integrity check and was discarded"
        ));
    }
    fs::rename(&temp, &path).map_err(|e| format!("cannot store model: {e}"))?;
    Ok(path)
}

/// Parse the mono 16-bit PCM WAV files written by [`audio::write_wav`].
pub fn read_wav_mono(path: &Path) -> Result<Vec<f32>, String> {
    let bytes = fs::read(path).map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("not a RIFF/WAVE file".into());
    }
    let mut cursor = 12usize;
    let mut channels = 1u16;
    let mut bits = 16u16;
    let mut data: Option<&[u8]> = None;
    while cursor + 8 <= bytes.len() {
        let id = &bytes[cursor..cursor + 4];
        let size = u32::from_le_bytes([
            bytes[cursor + 4],
            bytes[cursor + 5],
            bytes[cursor + 6],
            bytes[cursor + 7],
        ]) as usize;
        let body = cursor + 8;
        let end = body.saturating_add(size).min(bytes.len());
        if id == b"fmt " && end >= body + 16 {
            channels = u16::from_le_bytes([bytes[body + 2], bytes[body + 3]]).max(1);
            bits = u16::from_le_bytes([bytes[body + 14], bytes[body + 15]]);
        } else if id == b"data" {
            data = Some(&bytes[body..end]);
        }
        cursor = body.saturating_add(size + (size & 1));
    }
    let data = data.ok_or_else(|| "WAV has no data chunk".to_string())?;
    if bits != 16 {
        return Err(format!("unsupported WAV bit depth: {bits}"));
    }
    let sample_count = data.len() / 2;
    let mut mono = Vec::with_capacity(sample_count / channels as usize);
    let mut frame = Vec::with_capacity(channels as usize);
    for chunk in data.chunks_exact(2) {
        let value = i16::from_le_bytes([chunk[0], chunk[1]]);
        frame.push(value as f32 / 32768.0);
        if frame.len() == channels as usize {
            mono.push(frame.iter().sum::<f32>() / channels as f32);
            frame.clear();
        }
    }
    Ok(mono)
}

fn run_whisper(
    model_path: &Path,
    samples: &[f32],
) -> Result<Vec<TranscriptLine>, WhisperError> {
    let context = WhisperContext::new_with_params(
        model_path,
        WhisperContextParameters::default(),
    )?;
    let mut state = context.create_state()?;
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    let threads = std::thread::available_parallelism()
        .map(|count| count.get().min(4))
        .unwrap_or(2) as i32;
    params.set_n_threads(threads);
    params.set_translate(false);
    params.set_language(None);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_single_segment(false);
    state.full(params, samples)?;

    let mut lines = Vec::new();
    for segment in state.as_iter() {
        let text = segment
            .to_str_lossy()
            .map(|value| value.trim().to_string())
            .unwrap_or_default();
        if text.is_empty() {
            continue;
        }
        lines.push(TranscriptLine {
            start_cs: segment.start_timestamp(),
            end_cs: segment.end_timestamp(),
            text,
            speaker: None,
        });
    }
    Ok(lines)
}

/// Transcribe a WAV in a background-friendly call and append the transcript to
/// the note that was active when recording started.
pub fn transcribe_and_append(
    app: &AppHandle,
    wav_path: PathBuf,
    note: String,
    audio_name: String,
    captured_at: String,
    duration_secs: u64,
    model: String,
    energy: ChannelEnergy,
) -> Result<String, String> {
    let model = if model.trim().is_empty() {
        DEFAULT_MODEL.to_string()
    } else {
        model
    };
    let model_path = ensure_model(app, &model)?;
    let _ = app.emit(
        RECORDING_EVENT,
        json!({
            "state": "transcribing",
            "message": "Transcribing offline with Whisper",
            "duration": duration_secs,
        }),
    );

    let samples = read_wav_mono(&wav_path)?;
    if samples.is_empty() {
        return Err("recording contains no audio samples".into());
    }

    let mut lines = run_whisper(&model_path, &samples)
        .map_err(|e| format!("Whisper failed: {e}"))?;
    for line in &mut lines {
        line.speaker = speaker_for_span(line.start_cs, line.end_cs, &energy);
    }
    // `context`/`state` are dropped inside `run_whisper`; the model is no
    // longer resident once this function continues.

    let block = format_transcript(&lines, &captured_at, &audio_name);
    crate::macos_native::flush_frontend(app)?;
    let state = app.state::<AppState>();
    let existing = state.notes.read(&note)?;
    if crate::notes::is_board_content(&existing) {
        return Err(
            "The recording target is an infinite board; transcripts can only be added to a regular note."
                .into(),
        );
    }
    let next = crate::macos_native::append_block(&existing, &block);
    let saved = state.notes.save(&note, &next)?;
    let final_note = saved.name;
    let _ = app.emit(NOTE_UPDATED_EVENT, final_note.clone());
    let _ = app.emit(
        TRANSCRIPTION_EVENT,
        json!({
            "note": final_note,
            "lines": lines.len(),
            "text": block,
            "audio": audio_name,
        }),
    );
    let _ = app.emit(
        RECORDING_EVENT,
        json!({
            "state": "idle",
            "message": crate::i18n::tr(
                crate::i18n::language(app),
                "Transcript ready",
                "Расшифровка готова",
            ),
        }),
    );
    emit_toast_pub(
        app,
        crate::i18n::tr(
            crate::i18n::language(app),
            "Transcript added to note",
            "Расшифровка добавлена в заметку",
        ),
        "success",
    );
    Ok(block)
}

/// Best-effort cleanup of very old recordings so the folder does not grow
/// without bound. Keeps the newest 40 files.
pub fn prune_recordings(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<_> = entries
        .flatten()
        .filter(|entry| {
            entry
                .path()
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("wav"))
                .unwrap_or(false)
        })
        .filter_map(|entry| {
            let modified = entry.metadata().ok()?.modified().ok()?;
            Some((modified, entry.path()))
        })
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, path) in files.into_iter().skip(40) {
        let _ = fs::remove_file(path);
    }
}

pub fn file_stamp() -> String {
    Local::now().format("%Y%m%d-%H%M%S").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_timestamps() {
        assert_eq!(format_timestamp(0), "00:00");
        assert_eq!(format_timestamp(550), "00:05");
        assert_eq!(format_timestamp(6_150), "01:01");
        assert_eq!(format_timestamp(360_000), "1:00:00");
        assert_eq!(format_timestamp(-10), "00:00");
    }

    #[test]
    fn formats_transcript_with_timestamps_and_audio() {
        let lines = vec![
            TranscriptLine {
                start_cs: 0,
                end_cs: 240,
                text: " Hello there. ".into(),
                speaker: None,
            },
            TranscriptLine {
                start_cs: 240,
                end_cs: 610,
                text: "We shipped Nori.".into(),
                speaker: None,
            },
        ];
        let block = format_transcript(&lines, "2026-12-02 10:00", "Recordings/call.wav");
        assert!(block.starts_with("### Call transcript · 2026-12-02 10:00"));
        assert!(block.contains("Audio: `Recordings/call.wav`"));
        assert!(block.contains("**[00:00 → 00:02]** Hello there."));
        assert!(block.contains("**[00:02 → 00:06]** We shipped Nori."));
    }

    #[test]
    fn labels_segments_by_dominant_channel() {
        let energy = ChannelEnergy {
            // 4 buckets of 1 s: user speaks first, the other side answers.
            system: vec![0.02, 0.02, 0.5, 0.5],
            mic: vec![0.5, 0.5, 0.02, 0.02],
            window_ms: 1000,
        };
        assert_eq!(speaker_for_span(0, 200, &energy), Some(Speaker::Me));
        assert_eq!(
            speaker_for_span(200, 400, &energy),
            Some(Speaker::Interlocutor)
        );
        let lines = vec![
            TranscriptLine {
                start_cs: 0,
                end_cs: 200,
                text: "Привет".into(),
                speaker: speaker_for_span(0, 200, &energy),
            },
            TranscriptLine {
                start_cs: 200,
                end_cs: 400,
                text: "Здравствуйте".into(),
                speaker: speaker_for_span(200, 400, &energy),
            },
        ];
        let block = format_transcript(&lines, "2026-12-02 10:00", "call.wav");
        assert!(block.contains("**[00:00 → 00:02]** Я: Привет"));
        assert!(block.contains("**[00:02 → 00:04]** Собеседник: Здравствуйте"));
    }

    #[test]
    fn empty_transcript_is_explicit() {
        let block = format_transcript(&[], "2026-12-02 10:00", "call.wav");
        assert!(block.contains("No speech recognized"));
    }

    #[test]
    fn reads_back_written_wav() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tone.wav");
        let samples: Vec<f32> = (0..1600)
            .map(|i| ((i as f32 / 1600.0) * std::f32::consts::TAU).sin() * 0.5)
            .collect();
        crate::audio::write_wav(&path, &samples, 16_000).unwrap();
        let read = read_wav_mono(&path).unwrap();
        assert_eq!(read.len(), samples.len());
        assert!((read[100] - samples[100]).abs() < 0.001);
    }

    #[test]
    fn model_paths_are_sandboxed() {
        let path = model_path("ggml-base.bin").unwrap();
        assert!(path.ends_with("nori/models/ggml-base.bin"));
        let large = model_path(DEFAULT_MODEL).unwrap();
        assert!(large.ends_with("nori/models/ggml-large-v3-turbo-q5_0.bin"));
        let nested = model_path("../../etc/passwd").unwrap();
        assert!(nested.ends_with("passwd"));
        assert!(!nested.to_string_lossy().contains(".."));
    }

    #[test]
    fn has_sha256_for_bundled_model_downloads_and_verifies_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("abc.bin");
        fs::write(&path, b"abc").unwrap();
        assert_eq!(
            sha256_hex_file(&path).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert!(sha256_matches_file(
            &path,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        )
        .unwrap());
        assert!(!sha256_matches_file(&path, &"0".repeat(64)).unwrap());

        for model in [DEFAULT_MODEL, "ggml-small.bin", "ggml-base.bin", "ggml-medium.bin"] {
            let digest = expected_model_sha256(model).unwrap();
            assert_eq!(digest.len(), 64);
            assert!(digest.chars().all(|ch| ch.is_ascii_hexdigit()));
        }
        assert!(expected_model_sha256("unknown.bin").is_none());

        let target = dir.path().join("ggml-base.bin");
        let first = unique_model_temp(&target, "ggml-base.bin");
        let second = unique_model_temp(&target, "ggml-base.bin");
        assert_ne!(first, second);
    }
}
