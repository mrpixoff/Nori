//! Call recording: system audio through ScreenCaptureKit, microphone through
//! cpal, 16 kHz mono mixing and a plain PCM WAV writer.

use crate::macos_native::RECORDING_EVENT;
use crate::transcribe;
use crate::{AppState, macos_native};
use chrono::Local;
use serde::Serialize;
use serde_json::json;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub const TARGET_RATE: u32 = 16_000;
/// Ask ScreenCaptureKit for the native macOS mix format. We downmix and
/// band-limit ourselves instead of relying on its 16 kHz downsampler.
pub const NATIVE_RATE: u32 = 48_000;
/// Resolution used to compare microphone vs system loudness for speaker labels.
pub const ENERGY_WINDOW_MS: u32 = 50;

/// Per-channel RMS envelopes aligned in time. Small enough to keep for a whole
/// call (50 ms windows => a few hundred KB per hour).
#[derive(Debug, Clone, Default)]
pub struct ChannelEnergy {
    pub system: Vec<f32>,
    pub mic: Vec<f32>,
    pub window_ms: u32,
}

/// Root-mean-square loudness for fixed windows of mono audio.
pub fn rms_envelope(samples: &[f32], sample_rate: u32, window_ms: u32) -> Vec<f32> {
    let window = (sample_rate as usize * window_ms.max(1) as usize / 1000).max(1);
    samples
        .chunks(window)
        .map(|chunk| {
            let sum: f32 = chunk.iter().map(|sample| sample * sample).sum();
            (sum / chunk.len().max(1) as f32).sqrt()
        })
        .collect()
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct RecordState {
    pub recording: bool,
    pub seconds: u64,
}

/// Collected audio for one finished call.
pub struct RecordingData {
    pub system: Vec<f32>,
    pub system_rate: u32,
    pub mic: Vec<f32>,
    pub mic_rate: u32,
    pub duration: Duration,
    /// Note active when recording started; later tab switches do not move it.
    pub target_note: Option<String>,
}

pub struct Recorder {
    stream: screencapturekit::prelude::SCStream,
    mic_stream: Option<cpal::Stream>,
    system: Arc<Mutex<Vec<f32>>>,
    mic: Arc<Mutex<Vec<f32>>>,
    level: Arc<AtomicU32>,
    flag: Arc<AtomicBool>,
    started: Instant,
    system_rate: Arc<AtomicU32>,
    mic_rate: Arc<AtomicU32>,
    target_note: Option<String>,
    microphone_error: Option<String>,
}

impl Recorder {
    pub fn stop(mut self) -> RecordingData {
        self.flag.store(false, Ordering::SeqCst);
        let _ = self.stream.stop_capture();
        if let Some(mic) = self.mic_stream.take() {
            drop(mic);
        }
        let duration = self.started.elapsed();
        let system = take_buffer(&self.system);
        let mic = take_buffer(&self.mic);
        RecordingData {
            system,
            system_rate: self.system_rate.load(Ordering::Relaxed).max(8_000),
            mic,
            mic_rate: self.mic_rate.load(Ordering::Relaxed).max(8_000),
            duration,
            target_note: self.target_note.take(),
        }
    }
}

fn take_buffer(buffer: &Arc<Mutex<Vec<f32>>>) -> Vec<f32> {
    match Arc::try_unwrap(Arc::clone(buffer)) {
        Ok(mutex) => mutex.into_inner().unwrap_or_default(),
        Err(shared) => std::mem::take(&mut *shared.lock().unwrap_or_else(|e| e.into_inner())),
    }
}

fn store_level(level: &AtomicU32, samples: &[f32]) {
    if samples.is_empty() {
        return;
    }
    let mean = samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32;
    let rms = mean.sqrt().clamp(0.0, 1.0);
    level.store(rms.to_bits(), Ordering::Relaxed);
}

fn push_interleaved<T>(data: &[T], channels: usize, out: &Arc<Mutex<Vec<f32>>>, level: &AtomicU32)
where
    T: cpal::Sample + cpal::SizedSample,
    f32: cpal::FromSample<T>,
{
    if channels == 0 {
        return;
    }
    let mut mono = Vec::with_capacity(data.len() / channels);
    for frame in data.chunks(channels) {
        let sum: f32 = frame.iter().map(|value| <f32 as cpal::FromSample<T>>::from_sample_(*value)).sum();
        mono.push(sum / frame.len() as f32);
    }
    store_level(level, &mono);
    if let Ok(mut guard) = out.lock() {
        guard.extend_from_slice(&mono);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct AudioSampleFormat {
    bits: u16,
    is_float: bool,
    big_endian: bool,
}

/// Parse a ScreenCaptureKit audio sample buffer into mono f32 samples using
/// the sample buffer's real Core Audio format description instead of guessing
/// from the byte length.
pub fn sck_mono(
    sample: &screencapturekit::cm::CMSampleBuffer,
) -> Option<(Vec<f32>, u32)> {
    let description = sample.format_description()?;
    let rate = description.audio_sample_rate()?.round() as u32;
    let bits = description.audio_bits_per_channel()? as u16;
    let channels_hint = description.audio_channel_count().unwrap_or(1).max(1) as usize;
    let format = AudioSampleFormat {
        bits,
        is_float: description.audio_is_float(),
        big_endian: description.audio_is_big_endian(),
    };
    let list = sample.audio_buffer_list().ok()?;
    if list.num_buffers() == 0 {
        return None;
    }
    if list.num_buffers() == 1 {
        let buffer = list.get(0)?;
        let channels = if buffer.number_channels > 0 {
            buffer.number_channels as usize
        } else {
            channels_hint
        };
        let samples = decode_samples(buffer.data(), format);
        if samples.is_empty() {
            return None;
        }
        return Some((downmix_interleaved(&samples, channels), rate));
    }

    let mut channels: Vec<Vec<f32>> = Vec::with_capacity(list.num_buffers());
    for buffer in list.iter() {
        let samples = decode_samples(buffer.data(), format);
        if !samples.is_empty() {
            channels.push(samples);
        }
    }
    let len = channels.iter().map(|ch| ch.len()).min().unwrap_or(0);
    if len == 0 {
        return None;
    }
    let mut mono = Vec::with_capacity(len);
    for index in 0..len {
        let sum: f32 = channels.iter().map(|ch| ch[index]).sum();
        mono.push(sum / channels.len() as f32);
    }
    Some((mono, rate))
}

fn decode_samples(bytes: &[u8], format: AudioSampleFormat) -> Vec<f32> {
    let sample_bytes = (format.bits / 8) as usize;
    if sample_bytes == 0 || bytes.len() % sample_bytes != 0 {
        return Vec::new();
    }
    match (format.is_float, format.bits) {
        (true, 32) => bytes
            .chunks_exact(4)
            .map(|chunk| {
                let raw = [chunk[0], chunk[1], chunk[2], chunk[3]];
                if format.big_endian {
                    f32::from_be_bytes(raw)
                } else {
                    f32::from_le_bytes(raw)
                }
            })
            .collect(),
        (true, 64) => bytes
            .chunks_exact(8)
            .map(|chunk| {
                let mut raw = [0u8; 8];
                raw.copy_from_slice(chunk);
                let value = if format.big_endian {
                    f64::from_be_bytes(raw)
                } else {
                    f64::from_le_bytes(raw)
                };
                value as f32
            })
            .collect(),
        (false, 16) => bytes
            .chunks_exact(2)
            .map(|chunk| {
                let raw = [chunk[0], chunk[1]];
                let value = if format.big_endian {
                    i16::from_be_bytes(raw)
                } else {
                    i16::from_le_bytes(raw)
                };
                value as f32 / 32768.0
            })
            .collect(),
        (false, 24) => bytes
            .chunks_exact(3)
            .map(|chunk| {
                let value = if format.big_endian {
                    ((chunk[0] as i32) << 16) | ((chunk[1] as i32) << 8) | chunk[2] as i32
                } else {
                    ((chunk[2] as i32) << 16) | ((chunk[1] as i32) << 8) | chunk[0] as i32
                };
                let signed = if value & 0x80_0000 != 0 {
                    value | !0xFF_FFFF
                } else {
                    value
                };
                signed as f32 / 8_388_608.0
            })
            .collect(),
        (false, 32) => bytes
            .chunks_exact(4)
            .map(|chunk| {
                let raw = [chunk[0], chunk[1], chunk[2], chunk[3]];
                let value = if format.big_endian {
                    i32::from_be_bytes(raw)
                } else {
                    i32::from_le_bytes(raw)
                };
                value as f32 / 2_147_483_648.0
            })
            .collect(),
        (false, 64) => bytes
            .chunks_exact(8)
            .map(|chunk| {
                let mut raw = [0u8; 8];
                raw.copy_from_slice(chunk);
                let value = if format.big_endian {
                    i64::from_be_bytes(raw)
                } else {
                    i64::from_le_bytes(raw)
                };
                value as f64 as f32 / 9_223_372_036_854_775_808.0
            })
            .collect(),
        _ => Vec::new(),
    }
}

pub fn downmix_interleaved(samples: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return samples.to_vec();
    }
    samples
        .chunks(channels)
        .map(|frame| frame.iter().sum::<f32>() / frame.len() as f32)
        .collect()
}

/// Band-limited resampler built on a precomputed windowed-sinc kernel.
///
/// Naive linear interpolation aliases badly when 48 kHz system/microphone audio
/// is decimated to Whisper's 16 kHz. The kernel low-passes at the destination
/// Nyquist frequency before interpolation, and phases are quantized into a
/// lookup table so long calls stay fast. Empty input stays empty.
pub fn resample_mono(samples: &[f32], from: u32, to: u32) -> Vec<f32> {
    if samples.is_empty() || from == 0 || to == 0 || from == to {
        return samples.to_vec();
    }
    let out_len = ((samples.len() as u64 * to as u64) / from as u64) as usize;
    if out_len == 0 {
        return Vec::new();
    }

    const PHASES: usize = 512;
    let step = from as f64 / to as f64;
    let downsampling = to < from;
    // Cycles per input sample; keep a little headroom below Nyquist.
    let cutoff = 0.5 * (to.min(from) as f64 / from as f64) * 0.94;
    let half_width = if downsampling {
        (8.0 * step).max(8.0)
    } else {
        8.0
    };
    let half = half_width.ceil() as isize;
    let taps = (half * 2 + 1) as usize;
    let pi = std::f64::consts::PI;

    let mut kernel = vec![0f32; PHASES * taps];
    for phase in 0..PHASES {
        let frac = phase as f64 / PHASES as f64;
        let mut sum = 0f64;
        for tap in 0..taps {
            let x = (tap as isize - half) as f64 - frac;
            let weight = if x.abs() >= half_width {
                0.0
            } else {
                // At x = 0 the ideal low-pass kernel equals 2 * cutoff, not 1:
                // the `sinc` factor omits that scaling everywhere else.
                let sinc = if x.abs() < 1e-9 {
                    2.0 * cutoff
                } else {
                    (2.0 * pi * cutoff * x).sin() / (pi * x)
                };
                let window = 0.5 + 0.5 * (pi * x / half_width).cos();
                sinc * window
            };
            kernel[phase * taps + tap] = weight as f32;
            sum += weight;
        }
        if sum.abs() > 1e-12 {
            for tap in 0..taps {
                kernel[phase * taps + tap] = (kernel[phase * taps + tap] as f64 / sum) as f32;
            }
        }
    }

    let last = samples.len() - 1;
    let mut out = Vec::with_capacity(out_len);
    for index in 0..out_len {
        let position = index as f64 * step;
        let base = position.floor() as isize;
        let frac = position - base as f64;
        let phase = ((frac * PHASES as f64).round() as usize).min(PHASES - 1);
        let start = base - half;
        let coeffs = &kernel[phase * taps..(phase + 1) * taps];
        let mut acc = 0f64;
        for (tap, weight) in coeffs.iter().enumerate() {
            let source = start + tap as isize;
            let sample = if source < 0 {
                samples[0]
            } else if source as usize > last {
                samples[last]
            } else {
                samples[source as usize]
            };
            acc += sample as f64 * *weight as f64;
        }
        out.push((acc as f32).clamp(-1.0, 1.0));
    }
    out
}

fn soft_clip(sample: f32) -> f32 {
    let magnitude = sample.abs();
    if magnitude <= 0.8 {
        return sample;
    }
    let headroom = (magnitude - 0.8) / 0.2;
    let shaped = 0.8 + 0.2 * headroom.tanh();
    sample.signum() * shaped.min(1.0)
}

/// Sum two 16 kHz mono tracks, applying gentle saturation above -2 dBFS.
pub fn mix_tracks(system: &[f32], mic: &[f32]) -> Vec<f32> {
    let len = system.len().max(mic.len());
    let mut out = Vec::with_capacity(len);
    for index in 0..len {
        let a = system.get(index).copied().unwrap_or(0.0);
        let b = mic.get(index).copied().unwrap_or(0.0);
        out.push(soft_clip(a + b));
    }
    out
}

/// Write a mono 16-bit PCM WAV. The header is assembled manually so the
/// recorder does not need an extra audio-format dependency.
pub fn write_wav(path: &Path, samples: &[f32], sample_rate: u32) -> Result<(), String> {
    let frames = samples.len() as u32;
    let data_len = frames * 2;
    let byte_rate = sample_rate * 2;
    let mut out = Vec::with_capacity(44 + data_len as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for sample in samples {
        let value = (sample.clamp(-1.0, 1.0) * 32767.0).round() as i16;
        out.extend_from_slice(&value.to_le_bytes());
    }
    std::fs::write(path, out).map_err(|e| format!("cannot write {}: {e}", path.display()))
}

fn start_streams() -> Result<Recorder, String> {
    let system = Arc::new(Mutex::new(Vec::new()));
    let mic = Arc::new(Mutex::new(Vec::new()));
    let level = Arc::new(AtomicU32::new(0));
    let system_rate = Arc::new(AtomicU32::new(TARGET_RATE));
    let mic_rate = Arc::new(AtomicU32::new(TARGET_RATE));

    let content = screencapturekit::prelude::SCShareableContent::get()
        .map_err(|e| format!("Screen Recording permission is required: {e}"))?;
    let display = content
        .displays()
        .into_iter()
        .next()
        .ok_or_else(|| "no display available for system audio".to_string())?;
    let filter = screencapturekit::prelude::SCContentFilter::create()
        .with_display(&display)
        .with_excluding_windows(&[])
        .build()
        .map_err(|e| format!("cannot build audio filter: {e}"))?;
    let configuration = screencapturekit::prelude::SCStreamConfiguration::new()
        .with_captures_audio(true)
        .with_excludes_current_process_audio(true)
        .with_sample_rate(NATIVE_RATE as i32)
        .with_channel_count(2);

    let mut stream = screencapturekit::prelude::SCStream::new(&filter, &configuration)
        .map_err(|e| format!("cannot start system audio stream: {e}"))?;
    let system_buffer = Arc::clone(&system);
    let system_level = Arc::clone(&level);
    let system_rate_writer = Arc::clone(&system_rate);
    stream
        .add_output_handler(
            move |sample, kind| {
                if kind != screencapturekit::prelude::SCStreamOutputType::Audio {
                    return;
                }
                if let Some((mono, rate)) = sck_mono(&sample) {
                    system_rate_writer.store(rate, Ordering::Relaxed);
                    store_level(&system_level, &mono);
                    if let Ok(mut guard) = system_buffer.lock() {
                        guard.extend_from_slice(&mono);
                    }
                }
            },
            screencapturekit::prelude::SCStreamOutputType::Audio,
        )
        .map_err(|e| format!("cannot attach system audio handler: {e}"))?;
    stream
        .start_capture()
        .map_err(|e| format!("cannot capture system audio: {e}"))?;

    let (mic_stream, microphone_error) =
        match start_microphone(Arc::clone(&mic), Arc::clone(&mic_rate), Arc::clone(&level)) {
            Ok(stream) => (Some(stream), None),
            Err(error) => (None, Some(error)),
        };

    Ok(Recorder {
        stream,
        mic_stream,
        system,
        mic,
        level,
        flag: Arc::new(AtomicBool::new(true)),
        started: Instant::now(),
        system_rate,
        mic_rate,
        target_note: None,
        microphone_error,
    })
}

fn start_microphone(
    buffer: Arc<Mutex<Vec<f32>>>,
    rate_holder: Arc<AtomicU32>,
    level: Arc<AtomicU32>,
) -> Result<cpal::Stream, String> {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

    let host = cpal::default_host();
    let device = host
        .default_input_device()
        .ok_or_else(|| "no default input device".to_string())?;
    let supported = device
        .default_input_config()
        .map_err(|error| format!("cannot read input format: {error}"))?;
    let sample_format = supported.sample_format();
    let config: cpal::StreamConfig = supported.into();
    let channels = config.channels as usize;
    rate_holder.store(config.sample_rate, Ordering::Relaxed);
    let err_fn = |_error: cpal::Error| {};

    let stream = match sample_format {
        cpal::SampleFormat::F32 => device.build_input_stream(
            config,
            move |data: &[f32], _| push_interleaved(data, channels, &buffer, &level),
            err_fn,
            None,
        ),
        cpal::SampleFormat::I16 => device.build_input_stream(
            config,
            move |data: &[i16], _| push_interleaved(data, channels, &buffer, &level),
            err_fn,
            None,
        ),
        cpal::SampleFormat::U16 => device.build_input_stream(
            config,
            move |data: &[u16], _| push_interleaved(data, channels, &buffer, &level),
            err_fn,
            None,
        ),
        cpal::SampleFormat::I32 => device.build_input_stream(
            config,
            move |data: &[i32], _| push_interleaved(data, channels, &buffer, &level),
            err_fn,
            None,
        ),
        cpal::SampleFormat::I8 => device.build_input_stream(
            config,
            move |data: &[i8], _| push_interleaved(data, channels, &buffer, &level),
            err_fn,
            None,
        ),
        cpal::SampleFormat::U8 => device.build_input_stream(
            config,
            move |data: &[u8], _| push_interleaved(data, channels, &buffer, &level),
            err_fn,
            None,
        ),
        other => return Err(format!("unsupported input sample format: {other:?}")),
    }
    .map_err(|error| format!("cannot open microphone stream: {error}"))?;
    stream
        .play()
        .map_err(|error| format!("cannot start microphone stream: {error}"))?;
    Ok(stream)
}

/// Real permission probe: ask CoreAudio to open the default input stream. When
/// macOS has granted microphone access this succeeds even if AVCaptureDevice
/// still reports a stale authorization status.
pub fn microphone_available() -> bool {
    start_microphone(
        Arc::new(Mutex::new(Vec::with_capacity(256))),
        Arc::new(AtomicU32::new(0)),
        Arc::new(AtomicU32::new(0)),
    )
    .is_ok()
}

fn emit_recording(app: &AppHandle, value: serde_json::Value) {
    let _ = app.emit(RECORDING_EVENT, value);
}

fn spawn_ticker(
    app: AppHandle,
    flag: Arc<AtomicBool>,
    level: Arc<AtomicU32>,
    started: Instant,
) {
    std::thread::Builder::new()
        .name("nori-rec-ticker".into())
        .spawn(move || {
            while flag.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(500));
                if !flag.load(Ordering::SeqCst) {
                    break;
                }
                let seconds = started.elapsed().as_secs();
                let rms = f32::from_bits(level.load(Ordering::Relaxed)).clamp(0.0, 0.9);
                emit_recording(
                    &app,
                    json!({ "state": "recording", "seconds": seconds, "level": rms + 0.1 }),
                );
            }
        })
        .ok();
}

/// Keep an active recording pointed at the same note when that note is
/// renamed (manual rename or autosave heading rename) during the call.
pub fn retarget_recording(app: &AppHandle, old_name: &str, new_name: &str) {
    if old_name == new_name {
        return;
    }
    let state = app.state::<AppState>();
    let Ok(mut guard) = state.recorder.lock() else {
        return;
    };
    if let Some(recorder) = guard.as_mut() {
        if recorder.target_note.as_deref() == Some(old_name) {
            recorder.target_note = Some(new_name.to_string());
        }
    }
}

pub fn toggle_recording_action(app: &AppHandle) {
    if let Err(error) = toggle_recording_impl(app) {
        let title = crate::i18n::tr(crate::i18n::language(app), "Recording", "Запись");
        macos_native::notify_error(app, title, &error);
    }
}

pub fn toggle_recording_impl(app: &AppHandle) -> Result<RecordState, String> {
    let state = app.state::<AppState>();
    let existing = state
        .recorder
        .lock()
        .map_err(|_| "recorder state poisoned".to_string())?
        .take();

    if let Some(recorder) = existing {
        let data = recorder.stop();
        crate::tray::apply_mode(app);
        return finish_recording(app, data);
    }

    let target_note = state
        .active_note
        .lock()
        .map_err(|_| "active note poisoned".to_string())?
        .clone();
    if let Some(name) = target_note.as_deref() {
        if let Ok(existing) = state.notes.read(name) {
            if crate::notes::is_board_content(&existing) {
                let language = crate::i18n::language(app);
                return Err(crate::i18n::tr(
                    language,
                    "Open a regular note before recording a call",
                    "Откройте обычную заметку перед записью звонка",
                )
                .to_string());
            }
        }
    }
    let mut recorder = start_streams()?;
    recorder.target_note = target_note;
    let microphone_error = recorder.microphone_error.clone();
    let seconds = recorder.started.elapsed().as_secs();
    let flag = Arc::clone(&recorder.flag);
    let level = Arc::clone(&recorder.level);
    let started = recorder.started;
    state
        .recorder
        .lock()
        .map_err(|_| "recorder state poisoned".to_string())?
        .replace(recorder);
    crate::tray::apply_mode(app);
    spawn_ticker(app.clone(), flag, level, started);
    macos_native::activate_app();
    emit_recording(
        app,
        json!({ "state": "recording", "seconds": seconds, "level": 0.2 }),
    );
    if let Some(error) = microphone_error {
        let language = crate::i18n::language(app);
        let message = if language.is_ru() {
            format!("Микрофон недоступен — записываем только системный звук ({error})")
        } else {
            format!("Microphone unavailable — recording system audio only ({error})")
        };
        emit_toast(app, &message, "danger");
    }
    emit_toast(
        app,
        crate::i18n::tr(
            crate::i18n::language(app),
            "Recording started",
            "Запись началась",
        ),
        "success",
    );
    Ok(RecordState {
        recording: true,
        seconds,
    })
}

fn emit_toast(app: &AppHandle, message: &str, tone: &str) {
    let _ = app.emit(
        macos_native::TOAST_EVENT,
        json!({ "message": message, "tone": tone }),
    );
}

fn finish_recording(app: &AppHandle, data: RecordingData) -> Result<RecordState, String> {
    let seconds = data.duration.as_secs();
    let system = resample_mono(&data.system, data.system_rate, TARGET_RATE);
    let mic = resample_mono(&data.mic, data.mic_rate, TARGET_RATE);
    let language = crate::i18n::language(app);
    if system.is_empty() && mic.is_empty() {
        emit_recording(
            app,
            json!({
                "state": "idle",
                "message": crate::i18n::tr(language, "Recording was empty", "Запись пустая"),
            }),
        );
        return Err("No audio was captured. Check Microphone and Screen Recording permissions.".into());
    }
    // Keep compact per-channel loudness so the transcriber can label each
    // Whisper segment as "Я" (mic) or "Собеседник" (system audio).
    let energy = ChannelEnergy {
        system: rms_envelope(&system, TARGET_RATE, ENERGY_WINDOW_MS),
        mic: rms_envelope(&mic, TARGET_RATE, ENERGY_WINDOW_MS),
        window_ms: ENERGY_WINDOW_MS,
    };
    let mixed = mix_tracks(&system, &mic);
    if mixed.len() < TARGET_RATE as usize / 2 {
        emit_recording(
            app,
            json!({
                "state": "idle",
                "message": crate::i18n::tr(language, "Recording too short", "Запись слишком короткая"),
            }),
        );
        return Err("Recording was shorter than half a second".into());
    }

    let state = app.state::<AppState>();
    // The transcript belongs to the note that was active when recording
    // started, even if the user switched tabs while the call was running.
    let note = data
        .target_note
        .clone()
        .ok_or_else(|| "no active note to hold the transcript".to_string())?;
    let output_dir = state.notes.root().join("Recordings");
    std::fs::create_dir_all(&output_dir)
        .map_err(|e| format!("cannot create recordings directory: {e}"))?;
    let file_name = format!("call-{}.wav", transcribe::file_stamp());
    let wav_path = output_dir.join(&file_name);
    write_wav(&wav_path, &mixed, TARGET_RATE)?;
    transcribe::prune_recordings(&output_dir);

    let config = state
        .config
        .lock()
        .map_err(|_| "config state poisoned".to_string())?
        .clone();
    let model = config.whisper_model.clone();
    let captured_at = Local::now().format("%Y-%m-%d %H:%M").to_string();
    let audio_name = format!("Recordings/{file_name}");
    emit_recording(
        app,
        json!({
            "state": "processing",
            "seconds": seconds,
            "message": crate::i18n::tr(
                language,
                "Saving audio and starting transcription",
                "Сохраняем звук и запускаем расшифровку",
            ),
            "note": note,
            "audio": audio_name,
        }),
    );
    emit_toast(
        app,
        &format!(
            "{} {} {}",
            crate::i18n::tr(language, "Recording", "Запись"),
            format_duration(seconds),
            crate::i18n::tr(language, "saved · transcribing", "сохранена · расшифровка")
        ),
        "info",
    );

    let handle = app.clone();
    let path = wav_path.clone();
    std::thread::Builder::new()
        .name("nori-whisper".into())
        .spawn(move || {
            if let Err(error) = transcribe::transcribe_and_append(
                &handle,
                path,
                note,
                audio_name,
                captured_at,
                seconds,
                model,
                energy,
            ) {
                let title = crate::i18n::tr(
                    crate::i18n::language(&handle),
                    "Transcription",
                    "Расшифровка",
                );
                macos_native::notify_error(&handle, title, &error);
                let _ = handle.emit(
                    RECORDING_EVENT,
                    json!({ "state": "idle", "message": error }),
                );
            }
        })
        .map_err(|e| format!("cannot start transcription thread: {e}"))?;

    Ok(RecordState {
        recording: false,
        seconds,
    })
}

/// Render a compact duration for status messages and tests.

/// Synchronously stop capture and persist the raw audio during app quit so no
/// recording thread is left running after the process exits.
pub fn stop_recording_for_quit(app: &AppHandle) {
    let state = app.state::<AppState>();
    let existing = state
        .recorder
        .lock()
        .ok()
        .and_then(|mut guard| guard.take());
    let Some(recorder) = existing else {
        return;
    };
    let data = recorder.stop();
    let system = resample_mono(&data.system, data.system_rate, TARGET_RATE);
    let mic = resample_mono(&data.mic, data.mic_rate, TARGET_RATE);
    let mixed = mix_tracks(&system, &mic);
    if mixed.len() < TARGET_RATE as usize / 2 {
        return;
    }
    let output_dir = state.notes.root().join("Recordings");
    if std::fs::create_dir_all(&output_dir).is_err() {
        return;
    }
    let file_name = format!("call-{}.wav", transcribe::file_stamp());
    let _ = write_wav(&output_dir.join(file_name), &mixed, TARGET_RATE);
    transcribe::prune_recordings(&output_dir);
}

pub fn format_duration(seconds: u64) -> String {
    let minutes = seconds / 60;
    let rest = seconds % 60;
    if minutes >= 60 {
        format!("{}:{:02}:{:02}", minutes / 60, minutes % 60, rest)
    } else {
        format!("{minutes:02}:{rest:02}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    #[test]
    fn downmix_averages_channels() {
        let stereo = [0.4, 0.2, -0.5, 0.5, 1.0, 0.0];
        let mono = downmix_interleaved(&stereo, 2);
        assert_eq!(mono.len(), 3);
        assert!((mono[0] - 0.3).abs() < 1e-6);
        assert!((mono[1] - 0.0).abs() < 1e-6);
        assert!((mono[2] - 0.5).abs() < 1e-6);
        assert_eq!(downmix_interleaved(&stereo, 1), stereo);
    }

    #[test]
    fn resampling_keeps_expected_length_and_shape() {
        let source: Vec<f32> = (0..4800)
            .map(|i| (i as f32 / 4800.0 * TAU).sin())
            .collect();
        let out = resample_mono(&source, 48_000, 16_000);
        assert_eq!(out.len(), 1600);
        assert!((out[0] - source[0]).abs() < 1e-3);
        assert_eq!(resample_mono(&source, 16_000, 16_000), source);
        assert!(resample_mono(&[], 48_000, 16_000).is_empty());
    }

    #[test]
    fn downsampling_suppresses_frequencies_above_destination_nyquist() {
        let source: Vec<f32> = (0..4_800)
            .map(|i| (i as f32 * 10_000.0 / 48_000.0 * TAU).sin())
            .collect();
        let out = resample_mono(&source, 48_000, 16_000);
        let rms = (out.iter().map(|s| s * s).sum::<f32>() / out.len() as f32).sqrt();
        assert!(rms < 0.2, "10 kHz tone leaked through at RMS {rms}");
    }

    #[test]
    fn rms_envelope_tracks_per_channel_loudness() {
        // 1 second at 16 kHz, 50 ms windows => 20 buckets.
        let loud = vec![0.5f32; 16_000];
        let quiet = vec![0.05f32; 16_000];
        let loud_env = rms_envelope(&loud, 16_000, ENERGY_WINDOW_MS);
        let quiet_env = rms_envelope(&quiet, 16_000, ENERGY_WINDOW_MS);
        assert_eq!(loud_env.len(), 20);
        assert_eq!(quiet_env.len(), 20);
        assert!((loud_env[0] - 0.5).abs() < 1e-6);
        assert!(quiet_env[0] < loud_env[0]);
    }

    #[test]
    fn mixing_preserves_quiet_audio_and_limits_loud_audio() {
        let system = [0.2, 0.2, -0.2, 0.9];
        let mic = [0.2, 0.0, -0.2, 0.9];
        let mixed = mix_tracks(&system, &mic);
        assert!((mixed[0] - 0.4).abs() < 1e-6);
        assert!((mixed[1] - 0.2).abs() < 1e-6);
        assert!((mixed[2] + 0.4).abs() < 1e-6);
        assert!(mixed[3] > 0.9 && mixed[3] < 1.0);
        assert!(mixed.iter().all(|s| s.abs() <= 1.0));
    }

    #[test]
    fn wav_header_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("out.wav");
        let samples = vec![0.0, 0.25, -0.25, 1.0, -1.0];
        write_wav(&path, &samples, TARGET_RATE).unwrap();
        let bytes = std::fs::read(&path).unwrap();
        assert_eq!(&bytes[0..4], b"RIFF");
        assert_eq!(&bytes[8..12], b"WAVE");
        assert_eq!(bytes.len(), 44 + samples.len() * 2);
        assert_eq!(
            u32::from_le_bytes([bytes[24], bytes[25], bytes[26], bytes[27]]),
            TARGET_RATE
        );
        assert_eq!(
            u32::from_le_bytes([bytes[40], bytes[41], bytes[42], bytes[43]]) as usize,
            samples.len() * 2
        );
    }

    #[test]
    fn formats_durations() {
        assert_eq!(format_duration(0), "00:00");
        assert_eq!(format_duration(65), "01:05");
        assert_eq!(format_duration(3_661), "1:01:01");
    }
    #[test]
    fn decodes_audio_by_core_audio_format_not_buffer_length() {
        // 16-bit stereo samples: 4 bytes per frame, a byte length divisible by
        // 4 must still decode as PCM16 instead of being misread as f32.
        let samples = [0i16, 16384, -16384, 32767];
        let mut bytes = Vec::new();
        for sample in samples {
            bytes.extend_from_slice(&sample.to_le_bytes());
        }
        let format = AudioSampleFormat {
            bits: 16,
            is_float: false,
            big_endian: false,
        };
        let decoded = decode_samples(&bytes, format);
        assert_eq!(decoded.len(), 4);
        assert!((decoded[0] - 0.0).abs() < 1e-6);
        assert!((decoded[1] - 0.5).abs() < 1e-6);
        assert!((decoded[2] + 0.5).abs() < 1e-6);
        assert!((decoded[3] - 0.99997).abs() < 1e-3);

        let mut float_bytes = Vec::new();
        for sample in [0.25f32, -0.5f32] {
            float_bytes.extend_from_slice(&sample.to_le_bytes());
        }
        let decoded_float = decode_samples(
            &float_bytes,
            AudioSampleFormat {
                bits: 32,
                is_float: true,
                big_endian: false,
            },
        );
        assert_eq!(decoded_float, vec![0.25, -0.5]);
    }

}
