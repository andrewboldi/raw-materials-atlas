#!/usr/bin/env python3
"""Generate the application icon set in src-tauri/icons/.

Produces a periodic-table-style "Rm" tile in matching brand colors
(dark surface + amber accent) at every size Tauri's bundler expects.
Run: python3 scripts/gen_icon.py
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ICON_DIR = Path(__file__).resolve().parent.parent / "src-tauri" / "icons"
ICON_DIR.mkdir(parents=True, exist_ok=True)

BG = (10, 10, 10, 255)
PANEL = (28, 28, 28, 255)
ACCENT = (240, 173, 78, 255)
INK = (245, 245, 245, 255)
DIM = (163, 163, 163, 255)


def _font(size: int) -> ImageFont.FreeTypeFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    ]
    for c in candidates:
        if Path(c).exists():
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def _font_regular(size: int) -> ImageFont.FreeTypeFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
    ]
    for c in candidates:
        if Path(c).exists():
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def render(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), BG)
    draw = ImageDraw.Draw(img)

    # Outer rounded panel
    pad = max(1, size // 12)
    radius = max(2, size // 8)
    draw.rounded_rectangle(
        (pad, pad, size - pad, size - pad),
        radius=radius,
        fill=PANEL,
        outline=ACCENT,
        width=max(1, size // 64),
    )

    # Atomic number ("13" — aluminum, a representative everyday metal)
    if size >= 48:
        num_font = _font_regular(max(8, size // 7))
        draw.text(
            (pad + size // 14, pad + size // 18),
            "13",
            fill=DIM,
            font=num_font,
        )

    # Symbol "Rm" centered
    sym_font = _font(max(10, int(size * 0.46)))
    text = "Rm"
    bbox = draw.textbbox((0, 0), text, font=sym_font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    cx = (size - tw) // 2 - bbox[0]
    cy = (size - th) // 2 - bbox[1] + size // 32
    draw.text((cx, cy), text, fill=INK, font=sym_font)

    # Mass label at bottom
    if size >= 64:
        mass_font = _font_regular(max(7, size // 14))
        mass_text = "26.98"
        mbox = draw.textbbox((0, 0), mass_text, font=mass_font)
        mw = mbox[2] - mbox[0]
        draw.text(
            ((size - mw) // 2 - mbox[0], size - pad - (size // 7)),
            mass_text,
            fill=ACCENT,
            font=mass_font,
        )

    return img


def main() -> None:
    sizes = {
        "32x32.png": 32,
        "128x128.png": 128,
        "128x128@2x.png": 256,
        "icon.png": 512,
    }
    for name, size in sizes.items():
        img = render(size)
        out = ICON_DIR / name
        img.save(out, "PNG", optimize=True)
        print(f"wrote {out} ({size}x{size})")

    # .ico bundles multiple resolutions
    ico_sizes = [16, 24, 32, 48, 64, 128, 256]
    base = render(256)
    base.save(ICON_DIR / "icon.ico", format="ICO", sizes=[(s, s) for s in ico_sizes])
    print(f"wrote {ICON_DIR / 'icon.ico'} (multi-res)")


if __name__ == "__main__":
    main()
