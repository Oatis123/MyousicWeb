"""Generate crisp oatis-style v4.2 pixel musical note desktop icons (icon.ico, icon.png, tray.png)."""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BUILD_DIR = ROOT / "build"

# Canonical oatis-style v4.2 Carbon tokens
BG_OUTER = (11, 11, 12, 255)      # #0B0B0C
SURFACE = (20, 20, 22, 255)       # #141416
OLED = (6, 6, 7, 255)             # #060607
LINE = (38, 38, 44, 255)          # #26262C
LINE_STRONG = (86, 86, 98, 255)   # #565662
INK = (240, 240, 243, 255)        # #F0F0F3
GLACIER = (134, 179, 230, 255)    # #86B3E6
CORAL = (247, 122, 94, 255)       # #F77A5E


def render_app_icon(size: int) -> Image.Image:
    """Render a crisp pixel-art beamed musical note inside a Carbon/OLED chassis on a 32x32 grid."""
    grid = 32
    base = Image.new("RGBA", (grid, grid), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)

    # Matte anodized aluminum chassis plate with sharp 1px chamfered corners
    d.rectangle((2, 1, 29, 30), fill=SURFACE)
    d.rectangle((1, 2, 30, 29), fill=SURFACE)

    # 1px structural perimeter border
    d.line((2, 1, 29, 1), fill=LINE_STRONG)
    d.line((2, 30, 29, 30), fill=LINE)
    d.line((1, 2, 1, 29), fill=LINE)
    d.line((30, 2, 30, 29), fill=LINE)

    # Recessed OLED screen well
    d.rectangle((5, 5, 26, 26), fill=OLED, outline=LINE)

    # Pixel-art beamed eighth note (♫) centered inside the 20x20 inner OLED cavity (6..25)
    # Stepped diagonal top beam (glacier) with single coral peak accent at top-right
    d.rectangle((12, 10, 15, 11), fill=GLACIER)
    d.rectangle((16, 9, 18, 10), fill=GLACIER)
    d.rectangle((19, 8, 22, 9), fill=GLACIER)
    d.rectangle((21, 8, 22, 9), fill=CORAL)

    # Left and right vertical stems (2px wide)
    d.rectangle((12, 12, 13, 21), fill=INK)
    d.rectangle((21, 10, 22, 19), fill=INK)

    # Left notehead (crisp rounded 5x4 pixel oval at bottom-left: x=8..13, y=20..23)
    d.rectangle((9, 20, 12, 23), fill=INK)
    d.rectangle((8, 21, 13, 22), fill=INK)

    # Right notehead (crisp rounded 5x4 pixel oval at bottom-right: x=17..22, y=18..21)
    d.rectangle((18, 18, 21, 21), fill=INK)
    d.rectangle((17, 19, 22, 20), fill=INK)

    if size == grid:
        return base
    return base.resize((size, size), Image.Resampling.NEAREST)


def render_tray_icon(size: int = 32) -> Image.Image:
    """High-contrast 16x16 pixel musical note tray icon readable on dark and light taskbars."""
    grid = 16
    base = Image.new("RGBA", (grid, grid), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)

    # Solid Carbon square housing with hairline border
    d.rectangle((1, 1, 14, 14), fill=BG_OUTER, outline=LINE_STRONG)

    # Bold pixel beamed note (♫) inside 12x12 inner area (2..13)
    # Top stepped beam
    d.rectangle((6, 4, 8, 5), fill=GLACIER)
    d.rectangle((9, 3, 10, 4), fill=GLACIER)
    d.rectangle((11, 3, 11, 4), fill=CORAL)

    # Two 1px stems
    d.rectangle((6, 6, 6, 11), fill=INK)
    d.rectangle((11, 5, 11, 10), fill=INK)

    # Two 3x2 pixel noteheads
    d.rectangle((4, 10, 6, 11), fill=INK)
    d.rectangle((9, 9, 11, 10), fill=INK)

    if size == grid:
        return base
    return base.resize((size, size), Image.Resampling.NEAREST)


def main() -> None:
    BUILD_DIR.mkdir(parents=True, exist_ok=True)

    icon_256 = render_app_icon(256)
    icon_256.save(BUILD_DIR / "icon.png", format="PNG")

    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    ico_frames = [render_app_icon(s[0]) for s in ico_sizes]
    ico_frames[-1].save(
        BUILD_DIR / "icon.ico",
        format="ICO",
        sizes=ico_sizes,
        append_images=ico_frames[:-1],
    )

    tray = render_tray_icon(32)
    tray.save(BUILD_DIR / "tray.png", format="PNG")
    print(f"Generated pixel note icons in {BUILD_DIR}")


if __name__ == "__main__":
    main()
