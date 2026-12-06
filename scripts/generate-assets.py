#!/usr/bin/env python3
"""Build Nori's GitHub visual assets from live macOS screenshots.

Source screenshots are captured with `screencapture -l <CGWindowID>`; this
script only crops, frames and typesets them. Run from the repo root:

    python3 scripts/generate-assets.py
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path("/tmp/nori-shots")
MASCOT = Path("/tmp/nori-mascot.png")

BG = (11, 12, 14)
BG_2 = (17, 18, 21)
SURFACE = (17, 18, 21)
INDIGO = (94, 106, 210)
MINT = (62, 207, 142)
WHITE = (240, 242, 247)
TEXT = (214, 218, 228)
MUTED = (138, 144, 162)
FAINT = (94, 100, 118)

FONT_PATH = "/System/Library/Fonts/SFNS.ttf"
MONO_PATH = "/System/Library/Fonts/SFNSMono.ttf"


def font(size: int, weight: str = "Regular") -> ImageFont.FreeTypeFont:
    face = ImageFont.truetype(FONT_PATH, size)
    try:
        face.set_variation_by_name(weight)
    except Exception:
        pass
    return face


def mono(size: int, weight: str = "Regular") -> ImageFont.FreeTypeFont:
    face = ImageFont.truetype(MONO_PATH, size)
    try:
        face.set_variation_by_name(weight)
    except Exception:
        pass
    return face


def gradient(size: tuple[int, int], top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    width, height = size
    strip = Image.new("RGB", (1, height))
    pixels = strip.load()
    for y in range(height):
        t = y / max(1, height - 1)
        pixels[0, y] = tuple(round(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
    return strip.resize((width, height))


def glow(base: Image.Image, center: tuple[int, int], radius: int, color: tuple[int, int, int], strength: int) -> None:
    mask = Image.new("L", base.size, 0)
    draw = ImageDraw.Draw(mask)
    x, y = center
    draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(radius // 2))
    tint = Image.new("RGBA", base.size, (*color, 0))
    tint.putalpha(mask.point(lambda v: v * strength // 255))
    base.alpha_composite(tint)


def rounded_mask(size: tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask


def shadow(base: Image.Image, box: tuple[int, int, int, int], radius: int, blur: int = 42, alpha: int = 170, offset: tuple[int, int] = (0, 26)) -> None:
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    draw.rounded_rectangle(
        (box[0] + offset[0], box[1] + offset[1], box[2] + offset[0], box[3] + offset[1]),
        radius=radius,
        fill=(0, 0, 0, alpha),
    )
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    base.alpha_composite(layer)


def pasted(base: Image.Image, image: Image.Image, box: tuple[int, int, int, int], radius: int, border: tuple[int, int, int, int] | None = (255, 255, 255, 34)) -> None:
    x0, y0, x1, y1 = box
    size = (x1 - x0, y1 - y0)
    image = image.resize(size, Image.LANCZOS).convert("RGBA")
    mask = rounded_mask(size, radius)
    base.paste(image, (x0, y0), mask)
    if border:
        ImageDraw.Draw(base).rounded_rectangle(
            (x0, y0, x1 - 1, y1 - 1), radius=radius, outline=border, width=1
        )


def text_width(draw: ImageDraw.ImageDraw, text: str, face: ImageFont.FreeTypeFont) -> int:
    box = draw.textbbox((0, 0), text, font=face)
    return box[2] - box[0]


def draw_text(base: Image.Image, xy: tuple[int, int], text: str, face: ImageFont.FreeTypeFont, fill, anchor: str = "la") -> None:
    ImageDraw.Draw(base).text(xy, text, font=face, fill=fill, anchor=anchor)


def tracked(base: Image.Image, xy: tuple[int, int], text: str, face: ImageFont.FreeTypeFont, fill, spacing: int) -> int:
    draw = ImageDraw.Draw(base)
    x, y = xy
    for char in text:
        draw.text((x, y), char, font=face, fill=fill, anchor="la")
        x += text_width(draw, char, face) + spacing
    return x - xy[0]


def chip(base: Image.Image, xy: tuple[int, int], label: str, face: ImageFont.FreeTypeFont, accent=INDIGO, dot=True, height=50) -> int:
    draw = ImageDraw.Draw(base)
    pad = 21
    dot_w = 16 if dot else 0
    tw = text_width(draw, label, face)
    width = tw + pad * 2 + dot_w
    x, y = xy
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.rounded_rectangle(
        (x, y, x + width, y + height),
        radius=height // 2,
        fill=(*accent, 26),
        outline=(*accent, 110),
        width=1,
    )
    if dot:
        cy = y + height // 2
        od.ellipse((x + pad - 2, cy - 4, x + pad + 6, cy + 4), fill=(*accent, 255))
    base.alpha_composite(overlay)
    draw.text((x + pad + dot_w, y + height // 2), label, font=face, fill=(222, 225, 240, 255), anchor="lm")
    return width


def version_pill(base: Image.Image, xy: tuple[int, int], label: str = "v0.1.0") -> int:
    draw = ImageDraw.Draw(base)
    face = mono(22, "Medium")
    tw = text_width(draw, label, face)
    width, height = tw + 38, 42
    x, y = xy
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.rounded_rectangle((x, y, x + width, y + height), radius=21, fill=(*MINT, 26), outline=(*MINT, 115), width=1)
    base.alpha_composite(overlay)
    draw.text((x + width / 2, y + height / 2 + 1), label, font=face, fill=(*MINT, 255), anchor="mm")
    return width


def mascot(size: int) -> Image.Image:
    art = Image.open(MASCOT).convert("RGBA")
    radius = round(370 / art.width * size)
    art = art.resize((size, size), Image.LANCZOS)
    art.putalpha(rounded_mask((size, size), radius))
    return art


def crop_shot(name: str) -> Image.Image:
    shot = Image.open(SHOTS / name).convert("RGB")
    # The native window lives inside a black capture canvas.
    return shot.crop((40, 36, 1680, 1198))


def frame_shot(base: Image.Image, shot: Image.Image, box: tuple[int, int, int, int], radius: int) -> None:
    shadow(base, box, radius)
    pasted(base, shot, box, radius)
    # Subtle inner top highlight.
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ImageDraw.Draw(overlay).line(
        (box[0] + radius, box[1] + 1, box[2] - radius, box[1] + 1),
        fill=(255, 255, 255, 26),
        width=1,
    )
    base.alpha_composite(overlay)


def banner(language: str) -> None:
    width, height = 2000, 800
    base = gradient((width, height), (13, 14, 17), (9, 10, 12)).convert("RGBA")
    glow(base, (1510, 420), 520, INDIGO, 70)
    glow(base, (250, 80), 380, MINT, 16)

    # Fine baseline grid on the left, almost invisible.
    grid = Image.new("RGBA", base.size, (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grid)
    for x in range(0, 1000, 48):
        gdraw.line((x, 0, x, height), fill=(255, 255, 255, 5), width=1)
    for y in range(0, height, 48):
        gdraw.line((0, y, 1000, y), fill=(255, 255, 255, 5), width=1)
    base.alpha_composite(grid)

    base.alpha_composite(mascot(146), (92, 92))

    if language == "ru":
        tagline = ["Крошечный блокнот для macOS,", "который живёт на горячей клавише."]
        chips = ["Живая математика (fend)", "Whisper Large v3 Turbo", "Vision OCR", "Smart Clip", "~4 МБ DMG", "~100 МБ RAM"]
        footer = "Tauri 2 · Rust · Apple Silicon · офлайн-первый"
    else:
        tagline = ["A tiny macOS notebook that lives", "behind one keyboard shortcut."]
        chips = ["Live Math (fend)", "Whisper Large v3 Turbo", "Vision OCR", "Smart Clip", "~4 MB DMG", "~100 MB RAM"]
        footer = "Tauri 2 · Rust · Apple Silicon · offline-first"

    draw_text(base, (266, 100), "Nori", font(112, "Bold"), (*WHITE, 255))
    title_w = text_width(ImageDraw.Draw(base), "Nori", font(112, "Bold"))
    version_pill(base, (266 + title_w + 22, 132))

    face = font(31, "Regular")
    for index, line in enumerate(tagline):
        draw_text(base, (268, 258 + index * 46), line, face, (*MUTED, 255))

    chip_face = font(20, "Medium")
    x, y = 266, 382
    for label in chips:
        needed = text_width(ImageDraw.Draw(base), label, chip_face) + 21 * 2 + 16
        if x + needed > 990:
            x = 266
            y += 64
        x += chip(base, (x, y), label, chip_face) + 12

    draw_text(base, (268, height - 84), footer, font(19, "Regular"), (*FAINT, 255))

    shot = crop_shot(f"main-{language}.png")
    frame_shot(base, shot, (1012, 58, 1962, 742), 24)

    base.convert("RGB").save(ROOT / ("banner-ru.png" if language == "ru" else "banner.png"), optimize=True)
    print("wrote", "banner-ru.png" if language == "ru" else "banner.png")


def social() -> None:
    width, height = 1280, 640
    base = gradient((width, height), (13, 14, 17), (9, 10, 12)).convert("RGBA")
    glow(base, (700, 420), 360, INDIGO, 78)
    glow(base, (120, 40), 240, MINT, 16)

    base.alpha_composite(mascot(92), (64, 62))
    draw_text(base, (180, 66), "Nori", font(74, "Bold"), (*WHITE, 255))
    title_w = text_width(ImageDraw.Draw(base), "Nori", font(74, "Bold"))
    version_pill(base, (180 + title_w + 18, 88))

    draw_text(base, (66, 198), "A tiny macOS notebook with live math,", font(25, "Regular"), (*TEXT, 255))
    draw_text(base, (66, 234), "OCR and offline call transcripts.", font(25, "Regular"), (*TEXT, 255))

    chip_face = font(16, "Medium")
    x, y = 66, 300
    for label in ["Live Math (fend)", "Whisper Large v3 Turbo", "Vision OCR", "Smart Clip", "~4 MB DMG", "~100 MB RAM"]:
        needed = text_width(ImageDraw.Draw(base), label, chip_face) + 21 * 2 + 16
        if x + needed > 590:
            x = 66
            y += 48
        x += chip(base, (x, y), label, chip_face, height=38) + 10

    draw_text(base, (66, height - 66), "github.com/mrpixoff/Nori", mono(17, "Medium"), (*FAINT, 255))

    shot = crop_shot("main-en.png")
    frame_shot(base, shot, (600, 100, 1222, 541), 18)

    base.convert("RGB").save(ROOT / "social-preview.png", optimize=True)
    print("wrote social-preview.png")


def screenshots(language: str) -> None:
    width, height = 1800, 1620
    base = gradient((width, height), (13, 14, 17), (9, 10, 12)).convert("RGBA")
    glow(base, (900, 160), 640, INDIGO, 30)
    glow(base, (1600, 1300), 520, MINT, 14)

    if language == "ru":
        eyebrow = "ЖИВЫЕ СКРИНШОТЫ"
        title = "Nori в работе"
        subtitle = "Редактор, палитра команд, настройки и первый запуск — нативно на macOS."
        captions = [
            ("01", "Редактор: живая математика и расшифровка созвона"),
            ("02", "Палитра команд ⌘K с поиском по заметкам"),
            ("03", "Настройки: горячие клавиши и переключение EN | RU"),
            ("04", "Первый запуск: маскот и разрешения macOS"),
        ]
        files = ["main-ru.png", "palette-ru.png", "settings-ru.png", "onboarding-ru.png"]
    else:
        eyebrow = "LIVE NATIVE SCREENS"
        title = "Nori in action"
        subtitle = "Editor, command palette, settings and first run — captured live on macOS."
        captions = [
            ("01", "Editor with live math and a call transcript"),
            ("02", "Command palette ⌘K with instant note search"),
            ("03", "Settings: global hotkeys and instant EN | RU switching"),
            ("04", "First run: mascot and macOS permissions"),
        ]
        files = ["main-en.png", "palette-en.png", "settings-en.png", "onboarding-en.png"]

    tracked(base, (70, 74), eyebrow, mono(18, "Semibold"), (*INDIGO, 255), 4)
    draw_text(base, (68, 106), title, font(62, "Bold"), (*WHITE, 255))
    draw_text(base, (70, 188), subtitle, font(25, "Regular"), (*MUTED, 255))

    margin, gap, top = 70, 32, 268
    col_w = (width - margin * 2 - gap) // 2
    img_h = round(col_w / (1640 / 1162))
    row_h = img_h + 64

    for index in range(4):
        number, caption = captions[index]
        col = index % 2
        row = index // 2
        x = margin + col * (col_w + gap)
        y = top + row * (row_h + gap)
        box = (x, y, x + col_w, y + img_h)
        frame_shot(base, crop_shot(files[index]), box, 18)
        badge_y = y + img_h + 22
        overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(overlay)
        od.rounded_rectangle(
            (x, badge_y, x + 38, badge_y + 26),
            radius=8,
            fill=(*INDIGO, 34),
            outline=(*INDIGO, 105),
            width=1,
        )
        base.alpha_composite(overlay)
        draw = ImageDraw.Draw(base)
        draw.text((x + 19, badge_y + 13), number, font=mono(14, "Semibold"), fill=(*INDIGO, 255), anchor="mm")
        draw.text((x + 52, badge_y + 13), caption, font=font(20, "Medium"), fill=(*TEXT, 255), anchor="lm")

    name = "screenshot-ru.png" if language == "ru" else "screenshot-en.png"
    base.convert("RGB").save(ROOT / name, optimize=True)
    print("wrote", name)


def main() -> None:
    missing = [path for path in (SHOTS, MASCOT) if not path.exists()]
    if missing:
        sys.exit(f"missing source material: {missing}")
    if "--banners-only" in sys.argv:
        banner("en")
        banner("ru")
        social()
        return
    banner("en")
    banner("ru")
    social()
    screenshots("en")
    screenshots("ru")


if __name__ == "__main__":
    main()
