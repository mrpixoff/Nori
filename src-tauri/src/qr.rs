//! QR generation for the in-window scanner overlay.

use qrcode::render::svg;
use qrcode::{EcLevel, QrCode};

/// A phone camera cannot reliably read a dense 2 000-character QR inside the
/// 380 px panel. 500 characters / ~900 UTF-8 bytes keeps the modules large.
pub const MAX_QR_CHARS: usize = 500;
pub const MAX_QR_BYTES: usize = 900;

#[derive(Debug, Clone)]
pub struct QrRender {
    pub svg: String,
    pub payload: String,
    /// True when the original selection was longer than the QR payload.
    pub truncated: bool,
}

/// Trim to 500 characters *and* 900 UTF-8 bytes on character boundaries.
pub fn truncate_for_qr(text: &str) -> (String, bool) {
    let mut out = String::new();
    let mut chars = 0;
    for ch in text.chars() {
        if chars >= MAX_QR_CHARS || out.len() + ch.len_utf8() > MAX_QR_BYTES {
            return (out, true);
        }
        out.push(ch);
        chars += 1;
    }
    (out, false)
}

pub fn render_svg(text: &str) -> Result<QrRender, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("nothing to encode — select text or write something first".into());
    }
    let (payload, truncated) = truncate_for_qr(trimmed);
    if payload.is_empty() {
        return Err("nothing to encode — select text or write something first".into());
    }
    let code = QrCode::with_error_correction_level(payload.as_bytes(), EcLevel::L)
        .map_err(|e| format!("cannot encode QR: {e}"))?;
    let image = code
        .render::<svg::Color>()
        .quiet_zone(true)
        // Large modules keep the QR crisp and instantly scannable.
        .module_dimensions(8, 8)
        .dark_color(svg::Color("#111215"))
        .light_color(svg::Color("#FFFFFF"))
        .build();
    Ok(QrRender {
        svg: image,
        payload,
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_svg_for_text() {
        let render = render_svg("Nori — hello from a QR code").unwrap();
        assert!(render.svg.starts_with("<?xml"));
        assert!(render.svg.contains("<svg"));
        assert!(render.svg.contains("#111215"));
        assert!(render.svg.contains("#FFFFFF"));
        assert!(!render.truncated);
    }

    #[test]
    fn rejects_empty_payloads() {
        assert!(render_svg("   ").is_err());
    }

    #[test]
    fn truncates_long_text_to_a_scannable_payload() {
        let long = "x".repeat(700);
        let render = render_svg(&long).unwrap();
        assert!(render.truncated);
        assert!(render.payload.chars().count() <= MAX_QR_CHARS);
        assert!(render.payload.len() <= MAX_QR_BYTES);
        assert_eq!(render.payload.chars().count(), MAX_QR_CHARS);
    }

    #[test]
    fn byte_limit_also_applies_to_cyrillic() {
        // 500 Cyrillic chars = 1 000 bytes > 900, so the byte cap wins.
        let (payload, truncated) = truncate_for_qr(&"ж".repeat(500));
        assert!(truncated);
        assert!(payload.len() <= MAX_QR_BYTES);
        assert_eq!(payload, "ж".repeat(MAX_QR_BYTES / 2));
    }

    #[test]
    fn handles_cyrillic_and_urls() {
        let render = render_svg("https://nori.test/киро?q=привет").unwrap();
        assert!(render.svg.contains("<svg"));
        assert_eq!(render.payload, "https://nori.test/киро?q=привет");
    }
}
