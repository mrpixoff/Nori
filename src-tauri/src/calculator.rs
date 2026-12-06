//! Soulver-style live line calculator powered by `fend-core`.
//!
//! Nori evaluates each line independently. Prose is stripped away so
//! "Билеты 15000 + отель 4500 * 4" becomes a plain arithmetic expression,
//! while genuine unit conversions are evaluated verbatim first.

use fend_core::{Context, ExchangeRateFnV2, ExchangeRateFnV2Options, Interrupt};
use serde::Serialize;
use std::error::Error;

struct Never;
impl Interrupt for Never {
    fn should_interrupt(&self) -> bool {
        false
    }
}

/// Offline reference rates (USD base). They make currency conversion useful
/// without a network round-trip; fend marks converted results as approximate.
struct OfflineRates;

impl ExchangeRateFnV2 for OfflineRates {
    fn relative_to_base_currency(
        &self,
        currency: &str,
        _options: &ExchangeRateFnV2Options,
    ) -> Result<f64, Box<dyn Error + Send + Sync + 'static>> {
        let rate = match currency.to_ascii_uppercase().as_str() {
            "USD" => 1.0,
            "EUR" => 0.9259,
            "GBP" => 0.7874,
            "RUB" => 90.909,
            "KZT" => 500.0,
            "UAH" => 41.667,
            "BYN" => 3.2258,
            "JPY" => 156.25,
            "CNY" => 7.2464,
            "CHF" => 0.885,
            "CAD" => 1.3889,
            "AUD" => 1.5152,
            "TRY" => 34.4828,
            "INR" => 83.3333,
            "BRL" => 5.0,
            "KRW" => 1388.8889,
            "SGD" => 1.3333,
            "HKD" => 7.8125,
            "NOK" => 10.6383,
            "SEK" => 10.5263,
            "DKK" => 6.8966,
            "PLN" => 4.0,
            "CZK" => 22.7273,
            "AED" => 3.6765,
            "ILS" => 3.7037,
            "MXN" => 17.2414,
            "ZAR" => 18.1818,
            "NZD" => 1.6393,
            other => {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    format!("no offline rate for {other}"),
                )
                .into())
            }
        };
        Ok(rate)
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CalcLine {
    pub line: usize,
    pub source: String,
    pub expression: String,
    pub result: String,
}

pub fn calculate_lines(lines: &[String]) -> Vec<CalcLine> {
    lines
        .iter()
        .enumerate()
        .filter_map(|(index, source)| {
            calculate_line(source).map(|(expression, result)| CalcLine {
                line: index,
                source: source.clone(),
                expression,
                result,
            })
        })
        .collect()
}

pub fn calculate_line(source: &str) -> Option<(String, String)> {
    if source.len() > 600 {
        return None;
    }
    let trimmed = strip_markdown_prefix(source);
    if trimmed.trim().is_empty() || trimmed.contains("://") {
        return None;
    }
    if looks_like_rendered_equation(trimmed)
        || looks_like_date(trimmed)
        || looks_like_phone(trimmed)
        || looks_like_time(trimmed)
    {
        return None;
    }

    let normalized = normalize_units(&normalize_numbers(&normalize_percentages(trimmed)));
    let cleaned = strip_prose(&normalized);
    let mut candidates = vec![normalized];
    if !cleaned.trim().is_empty() && cleaned != candidates[0] {
        candidates.push(cleaned);
    }

    for candidate in candidates {
        let candidate = candidate.trim();
        if candidate.is_empty() || !has_math_intent(candidate) || !candidate.chars().any(|c| c.is_ascii_digit()) {
            continue;
        }
        if let Some(result) = evaluate(candidate) {
            return Some((candidate.to_string(), result));
        }
    }
    None
}

fn evaluate(candidate: &str) -> Option<String> {
    let mut context = Context::new();
    context.set_exchange_rate_handler_v2(OfflineRates);
    let result = fend_core::evaluate_with_interrupt(candidate, &mut context, &Never).ok()?;
    let raw = result.get_main_result();
    if raw.trim().is_empty()
        || raw.len() > 90
        || raw.contains('\n')
        || raw.contains('\r')
        || raw.chars().any(|c| c.is_control())
        || raw.trim() == candidate.trim()
        || !raw.chars().any(|c| c.is_ascii_digit())
    {
        return None;
    }
    let formatted = format_result(raw);
    let currency_conversion = (candidate.contains(" in ") || candidate.contains(" to "))
        && formatted
            .split_whitespace()
            .any(|token| is_currency_code(token));
    if currency_conversion && !formatted.starts_with('≈') {
        Some(format!("≈ {formatted}"))
    } else {
        Some(formatted)
    }
}

fn is_currency_code(token: &str) -> bool {
    matches!(
        token,
        "USD" | "EUR" | "GBP" | "RUB" | "KZT" | "UAH" | "BYN" | "JPY" | "CNY" | "CHF"
            | "CAD" | "AUD" | "TRY" | "INR" | "BRL" | "KRW" | "SGD" | "HKD" | "NOK" | "SEK"
            | "DKK" | "PLN" | "CZK" | "AED" | "ILS" | "MXN" | "ZAR" | "NZD"
    )
}

fn strip_markdown_prefix(line: &str) -> &str {
    let mut value = line.trim();
    loop {
        let before = value.len();
        for marker in ["# ", "## ", "### ", "> ", "- ", "* ", "+ "] {
            if let Some(rest) = value.strip_prefix(marker) {
                value = rest.trim_start();
                break;
            }
        }
        if value.starts_with("- [ ] ") || value.starts_with("- [x] ") {
            value = value[6..].trim_start();
        }
        // Ordered list markers: "1. " — but never strip "1.5".
        if let Some(dot) = value.find(". ") {
            if dot > 0 && dot <= 3 && value[..dot].chars().all(|c| c.is_ascii_digit()) {
                value = value[dot + 2..].trim_start();
            }
        }
        if value.len() == before {
            break;
        }
    }
    value
}

fn looks_like_rendered_equation(line: &str) -> bool {
    if let Some((_, right)) = line.rsplit_once(" = ") {
        let right = right.trim();
        if right.chars().any(|c| c.is_ascii_digit())
            && !right.contains(['+', '*', '/', '^', '%'])
        {
            return true;
        }
    }
    false
}

fn looks_like_date(line: &str) -> bool {
    let value = line.trim();
    if value.contains(" + ") || value.contains(" * ") || value.contains(" / ") || value.contains('%') {
        return false;
    }
    let separators = ['-', '/', '.'];
    let primary = separators
        .iter()
        .find(|sep| value.matches(**sep).count() == 2)
        .copied();
    let Some(sep) = primary else {
        return false;
    };
    let parts: Vec<&str> = value.split(sep).collect();
    if parts.len() != 3 || parts.iter().any(|part| part.is_empty()) {
        return false;
    }
    if !parts.iter().all(|part| part.chars().all(|c| c.is_ascii_digit())) {
        return false;
    }
    let first_len = parts[0].len();
    let last_len = parts[2].len();
    (first_len == 4 && (2..=4).contains(&last_len))
        || ((1..=2).contains(&first_len)
            && parts[1].parse::<u32>().map(|m| (1..=12).contains(&m)).unwrap_or(false)
            && (2..=4).contains(&last_len))
}

fn looks_like_phone(line: &str) -> bool {
    let value = line.trim();
    let digit_count = value.chars().filter(|c| c.is_ascii_digit()).count();
    if digit_count < 7 || digit_count > 15 {
        return false;
    }
    if value.contains(['*', '/', '%', '^']) || value.contains(" - ") {
        return false;
    }
    let international = value.starts_with('+');
    let body = value.strip_prefix('+').unwrap_or(value).trim();
    let dashes = body.matches('-').count();
    if dashes == 0 {
        return false;
    }
    if international && dashes >= 2 {
        return true;
    }
    if dashes != 1 {
        return false;
    }
    let Some((left, right)) = body.split_once('-') else {
        return false;
    };
    let left_digits = left.chars().filter(|c| c.is_ascii_digit()).count();
    let right_digits = right.chars().filter(|c| c.is_ascii_digit()).count();
    left_digits >= 3
        && right_digits >= 3
        && left_digits <= 4
        && right_digits <= 4
}

fn looks_like_time(line: &str) -> bool {
    let value = line.trim();
    value.contains(':')
        && !value.contains(['+', '*', '/', '%', '^'])
        && value
            .split(':')
            .all(|part| part.chars().filter(|c| !c.is_whitespace()).all(|c| c.is_ascii_digit() || c == ':'))
        && value.chars().filter(|c| c.is_ascii_digit()).count() >= 3
}

fn has_math_intent(line: &str) -> bool {
    let lower = line.to_lowercase();
    let symbols = ['+', '*', '/', '^', '%', '×', '÷'];
    if line.chars().any(|c| symbols.contains(&c)) {
        return true;
    }
    if lower.contains(" - ") || lower.starts_with('-') && lower.matches('-').count() > 1 {
        return true;
    }
    [" of ", " in ", " to ", " per ", " plus ", " minus ", " times ", " divided ", " by ", " mod "]
        .iter()
        .any(|needle| lower.contains(needle))
}

fn normalize_percentages(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let mut out = String::with_capacity(input.len());
    let mut index = 0;
    while index < chars.len() {
        if chars[index].is_ascii_digit() {
            let start = index;
            while index < chars.len() && (chars[index].is_ascii_digit() || chars[index] == '.') {
                index += 1;
            }
            let number: String = chars[start..index].iter().collect();
            if index < chars.len() && chars[index] == '%' {
                let rest: String = chars[index + 1..].iter().collect();
                if rest.trim_start().to_lowercase().starts_with("of ") {
                    out.push_str(&number);
                    out.push('%');
                } else {
                    out.push('(');
                    out.push_str(&number);
                    out.push_str("/100)");
                }
                index += 1;
            } else {
                out.push_str(&number);
            }
        } else {
            out.push(chars[index]);
            index += 1;
        }
    }
    out
}

fn normalize_units(input: &str) -> String {
    // "5 ft + 3 in" → "5 ft + 3 inches"; never touch "120 km in miles".
    let chars: Vec<char> = input.chars().collect();
    let mut out = String::with_capacity(input.len());
    let mut index = 0;
    while index < chars.len() {
        if index + 1 < chars.len()
            && chars[index] == 'i'
            && chars[index + 1] == 'n'
            && index > 0
            && chars[index - 1] == ' '
            && index >= 2
            && chars[index - 2].is_ascii_digit()
        {
            let following = chars.get(index + 2).copied();
            let trailing = matches!(following, None | Some(' ') | Some('+') | Some('-') | Some('*') | Some('/') | Some(')'));
            if trailing {
                out.push_str("inches");
                index += 2;
                continue;
            }
        }
        out.push(chars[index]);
        index += 1;
    }
    out
}

fn normalize_numbers(input: &str) -> String {
    let mut text: Vec<char> = input
        .replace('\u{2212}', "-")
        .replace('×', "*")
        .replace('÷', "/")
        .replace('\u{00a0}', " ")
        .replace('\u{202f}', " ")
        .replace("->", " to ")
        .chars()
        .collect();

    // Decimal commas → dots; thousands commas (exactly 3 trailing digits) vanish.
    let mut out = String::with_capacity(text.len());
    let mut index = 0;
    while index < text.len() {
        let ch = text[index];
        if ch == ',' {
            let prev_digit = index > 0 && text[index - 1].is_ascii_digit();
            let mut digits_after = 0;
            let mut cursor = index + 1;
            while cursor < text.len() && text[cursor].is_ascii_digit() {
                digits_after += 1;
                cursor += 1;
            }
            let next_is_digit = digits_after > 0;
            if prev_digit && next_is_digit {
                if digits_after == 3 {
                    // 1,000 or 1,000,000 → thousands separator.
                    index += 1;
                    continue;
                }
                out.push('.');
                index += 1;
                continue;
            }
        }
        out.push(ch);
        index += 1;
    }
    text = out.chars().collect();

    // Spaces inside digit groups are thousands separators: 15 000 → 15000.
    let mut out = String::with_capacity(text.len());
    let mut index = 0;
    while index < text.len() {
        let ch = text[index];
        if ch == ' ' && index > 0 && index + 1 < text.len() {
            let prev_digit = text[index - 1].is_ascii_digit();
            if prev_digit && text[index + 1].is_ascii_digit() {
                let mut cursor = index + 1;
                let start = cursor;
                while cursor < text.len() && text[cursor].is_ascii_digit() {
                    cursor += 1;
                }
                let group = cursor - start;
                let after_is_digit = cursor < text.len() && text[cursor].is_ascii_digit();
                if group == 3 && !after_is_digit {
                    index += 1;
                    continue;
                }
            }
        }
        out.push(ch);
        index += 1;
    }
    out.trim().to_string()
}

fn is_keep_word(word: &str) -> bool {
    const KEEP: &[&str] = &[
        "of", "in", "to", "per", "plus", "minus", "times", "divided", "by", "mod", "modulo",
        "and", "as", "off", "from", "into", "approx", "about", "than",
        "a", "an", "the",
        "mm", "cm", "m", "km", "in", "inch", "inches", "ft", "foot", "feet", "yd", "yard",
        "yards", "mi", "mile", "miles", "nm", "um", "micron", "microns",
        "mg", "g", "gram", "grams", "kg", "kilogram", "kilograms", "t", "tonne", "tonnes",
        "lb", "lbs", "pound", "pounds", "oz", "ounce", "ounces", "stone",
        "ml", "l", "liter", "liters", "litre", "litres", "gal", "gallon", "gallons",
        "cup", "cups", "tbsp", "tsp",
        "ms", "s", "sec", "secs", "second", "seconds", "min", "mins", "minute", "minutes",
        "h", "hr", "hrs", "hour", "hours", "day", "days", "week", "weeks", "month",
        "months", "year", "years",
        "bit", "bits", "byte", "bytes", "kb", "mb", "gb", "tb", "kib", "mib", "gib",
        "hz", "khz", "mhz", "ghz", "mph", "kph", "kmh", "mps", "fps",
        "c", "f", "k", "celsius", "fahrenheit", "kelvin",
        "j", "kj", "cal", "kcal", "wh", "kwh", "w", "kw", "hp",
        "pa", "kpa", "bar", "atm", "psi", "m2", "m3", "cm2", "cm3", "ft2", "ft3",
        "usd", "eur", "rub", "gbp", "jpy", "cny", "chf", "cad", "aud", "hkd", "sgd",
        "nzd", "sek", "nok", "dkk", "pln", "czk", "try", "inr", "brl", "krw", "zar",
        "mxn", "aed", "ils", "kzt", "uah", "byn",
        "dollar", "dollars", "euro", "euros", "rubles", "roubles", "ruble", "pound",
        "yen", "yuan", "franc", "francs",
        "sqrt", "sin", "cos", "tan", "log", "ln", "pi", "e",
    ];
    KEEP.contains(&word)
}

fn strip_prose(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut word = String::new();
    let flush = |word: &mut String, out: &mut String| {
        if word.is_empty() {
            return;
        }
        if is_keep_word(&word.to_lowercase()) {
            out.push_str(word);
        } else {
            out.push(' ');
        }
        word.clear();
    };
    for ch in input.chars() {
        if ch.is_alphabetic() {
            word.push(ch);
        } else {
            flush(&mut word, &mut out);
            out.push(ch);
        }
    }
    flush(&mut word, &mut out);
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn format_result(raw: &str) -> String {
    let text = raw.replace("approx. ", "≈ ").replace("approx ", "≈ ");
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut index = 0;
    while index < chars.len() {
        let ch = chars[index];
        let prev_alpha = index > 0 && chars[index - 1].is_ascii_alphabetic();
        if (ch.is_ascii_digit() || (ch == '-' && !prev_alpha && index + 1 < chars.len() && chars[index + 1].is_ascii_digit()))
            && !prev_alpha
        {
            let start = index;
            if chars[index] == '-' {
                index += 1;
            }
            while index < chars.len() && (chars[index].is_ascii_digit() || chars[index] == '.') {
                index += 1;
            }
            let next_alpha = index < chars.len() && chars[index].is_ascii_alphabetic();
            let token: String = chars[start..index].iter().collect();
            if next_alpha {
                out.push_str(&token);
            } else {
                out.push_str(&format_number(&token));
            }
        } else {
            out.push(ch);
            index += 1;
        }
    }
    out
}

fn format_number(token: &str) -> String {
    let Ok(value) = token.parse::<f64>() else {
        return token.to_string();
    };
    if !value.is_finite() || value.abs() >= 1e15 || (value != 0.0 && value.abs() < 1e-6) {
        return token.to_string();
    }
    let rounded = if value.fract() == 0.0 {
        format!("{value:.0}")
    } else {
        let mut decimal = format!("{value:.4}");
        while decimal.ends_with('0') {
            decimal.pop();
        }
        if decimal.ends_with('.') {
            decimal.pop();
        }
        decimal
    };
    let (sign, digits) = if let Some(rest) = rounded.strip_prefix('-') {
        ("-", rest)
    } else {
        ("", rounded.as_str())
    };
    let (integer, fraction) = match digits.split_once('.') {
        Some((integer, fraction)) => (integer, Some(fraction)),
        None => (digits, None),
    };
    let mut grouped = String::new();
    let bytes = integer.as_bytes();
    for (position, byte) in bytes.iter().enumerate() {
        if position > 0 && (bytes.len() - position) % 3 == 0 {
            grouped.push(' ');
        }
        grouped.push(*byte as char);
    }
    match fraction {
        Some(fraction) if !fraction.is_empty() => format!("{sign}{grouped}.{fraction}"),
        _ => format!("{sign}{grouped}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn calc(line: &str) -> Option<String> {
        calculate_line(line).map(|(_, result)| result)
    }

    #[test]
    fn simple_arithmetic() {
        assert_eq!(calc("1 + 1").as_deref(), Some("2"));
        assert_eq!(calc("2+2*3").as_deref(), Some("8"));
        assert_eq!(calc("-5 + 3").as_deref(), Some("-2"));
        assert_eq!(calc("10 / 4").as_deref(), Some("2.5"));
    }

    #[test]
    fn prose_and_numbers_in_one_line() {
        assert_eq!(
            calc("Билеты 15000 + отель 4500 * 4").as_deref(),
            Some("33 000")
        );
        assert_eq!(
            calc("Tickets 15000 + hotel 4500 * 4").as_deref(),
            Some("33 000")
        );
        assert_eq!(calc("I paid $20 + $5").as_deref(), Some("$25"));
    }

    #[test]
    fn percentages() {
        assert_eq!(calc("15% of 84000").as_deref(), Some("12 600"));
        assert_eq!(calc("84000 * 15%").as_deref(), Some("12 600"));
    }

    #[test]
    fn unit_conversions() {
        let miles = calc("120 km in miles").unwrap();
        assert!(miles.starts_with('≈'), "{miles}");
        assert!(miles.contains("74.5"), "{miles}");
        assert!(miles.contains("miles"), "{miles}");
        assert_eq!(calc("5 ft + 3 in").is_some(), true);
    }

    #[test]
    fn currency_conversion_uses_offline_rates() {
        let euros = calc("100 USD in EUR").unwrap();
        assert!(euros.contains('≈'), "{euros}");
        assert!(euros.contains("EUR"), "{euros}");
        assert!(euros.contains("92.5"), "{euros}");
    }

    #[test]
    fn comma_and_space_number_formats() {
        assert_eq!(calc("1,5 + 2,5").as_deref(), Some("4"));
        assert_eq!(calc("15 000 + 4 500").as_deref(), Some("19 500"));
        assert_eq!(calc("1,000 + 250").as_deref(), Some("1 250"));
    }

    #[test]
    fn invalid_expressions_never_panic() {
        for line in [
            "",
            "   ",
            "hello world",
            "1 + ",
            "((((((",
            "1 / 0",
            "1e999999",
            "😀😀😀",
            "abc + def",
        ] {
            let _ = calculate_line(line);
        }
        assert_eq!(calc("hello world"), None);
        assert_eq!(calc("1 + "), None);
        assert_eq!(calc("(((((("), None);
    }

    #[test]
    fn dates_phones_times_and_urls_are_ignored() {
        assert_eq!(calc("2026-12-01"), None);
        assert_eq!(calc("12/01/2026"), None);
        assert_eq!(calc("555-1234"), None);
        assert_eq!(calc("+1 555-123-4567"), None);
        assert_eq!(calc("Meeting at 15:30"), None);
        assert_eq!(calc("https://nori.test/2+2"), None);
    }

    #[test]
    fn already_rendered_results_do_not_loop() {
        assert_eq!(calc("2 + 2 = 4"), None);
        assert_eq!(calc("Билеты 15000 + 4500 * 4 = 33000"), None);
    }

    #[test]
    fn markdown_markers_are_tolerated() {
        assert_eq!(calc("- 2 + 2").as_deref(), Some("4"));
        assert_eq!(calc("1. 10 * 3").as_deref(), Some("30"));
        assert_eq!(calc("## 4 + 4").as_deref(), Some("8"));
    }

    #[test]
    fn large_numbers_are_grouped_like_soulver() {
        assert_eq!(format_number("33000"), "33 000");
        assert_eq!(format_number("1234567"), "1 234 567");
        assert_eq!(format_number("999.99999"), "1 000");
        assert_eq!(format_number("0.3333333333"), "0.3333");
        assert_eq!(format_number("-12600"), "-12 600");
    }

    #[test]
    fn calculates_many_lines_at_once() {
        let lines = vec![
            "total 1 + 2".to_string(),
            "no math here".to_string(),
            "15% of 200".to_string(),
        ];
        let result = calculate_lines(&lines);
        assert_eq!(result.len(), 2);
        assert_eq!(result[0].line, 0);
        assert_eq!(result[0].result, "3");
        assert_eq!(result[1].line, 2);
        assert_eq!(result[1].result, "30");
    }

    #[test]
    fn russian_prose_is_stripped_from_arithmetic() {
        assert_eq!(
            calc("Обед 450 + такси 350 * 2").as_deref(),
            Some("1 150")
        );
        let (expression, _) = calculate_line("Обед 450 + такси 350 * 2").unwrap();
        assert_eq!(expression, "450 + 350 * 2");
    }

    #[test]
    fn currency_conversion_to_rub_works() {
        let rub = calc("100 USD to RUB").unwrap();
        assert!(rub.contains('≈'), "{rub}");
        assert!(rub.contains("RUB"), "{rub}");
        assert!(rub.contains("9 090"), "{rub}");
    }

    #[test]
    fn source_and_expression_are_reported() {
        let (expression, result) = calculate_line("Билеты 15000 + отель 4500 * 4").unwrap();
        assert_eq!(expression, "15000 + 4500 * 4");
        assert_eq!(result, "33 000");
    }
}
