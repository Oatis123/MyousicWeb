"""Generate crisp oatis-style v4.2 desktop icons (icon.ico, icon.png, tray.png)."""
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
    """Render a crisp geometric Chassis & Display icon on a 32x32 pixel grid, nearest-scaled."""
    grid = 32
    base = Image.new("RGBA", (grid, grid), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)

    # Matte anodized aluminum chassis plate with sharp 2px chamfer corners
    d.rectangle((2, 1, 29, 30), fill=SURFACE)
    d.rectangle((1, 2, 30, 29), fill=SURFACE)

    # 1px perimeter border
    d.line((2, 1, 29, 1), fill=LINE_STRONG)
    d.line((2, 30, 29, 30), fill=LINE)
    d.line((1, 2, 1, 29), fill=LINE)
    d.line((30, 2, 30, 29), fill=LINE)

    # Recessed OLED screen well inside the chassis
    d.rectangle((5, 5, 26, 26), fill=OLED, outline=LINE)

    # 5 crisp stepped pixel audio spectrum bars inside the OLED well
    # (bar_x, height_cells, is_peak_coral)
    bars = [
        (7, 6, False),
        (11, 11, False),
        (15, 15, True),
        (19, 10, False),
        (23, 7, False),
    ]
    bottom = 23
    for x, height, peak_coral in bars:
        top = bottom - height + 1
        for y in range(bottom, top - 1, -2):
            is_top = y <= top + 1
            color = CORAL if (peak_coral and is_top) else (GLACIER if is_top else INK)
            d.rectangle((x, y - 1, x + 1, y), fill=color)

    if size == grid:
        return base
    return base.resize((size, size), Image.Resampling.NEAREST)


def render_tray_icon(size: int = 32) -> Image.Image:
    """High-contrast 16x16 grid tray icon readable on both dark & light Windows taskbars."""
    grid = 16
    base = Image.new("RGBA", (grid, grid), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)

    # Solid dark carbon square housing with hairline border
    d.rectangle((1, 1, 14, 14), fill=BG_OUTER, outline=LINE_STRONG)

    # Three bold crisp bars + single coral peak dot
    d.rectangle((3, 8, 4, 12), fill=INK)
    d.rectangle((7, 5, 8, 12), fill=GLACIER)
    d.rectangle((7, 3, 8, 4), fill=CORAL)
    d.rectangle((11, 7, 12, 12), fill=INK)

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
    print(f"Generated icons in {BUILD_DIR}")


if __name__ == "__main__":
    main()
