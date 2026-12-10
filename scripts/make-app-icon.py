"""Crop/enlarge desktop app icon and emit PNG + multi-size ICO."""

from __future__ import annotations

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "apps" / "desktop" / "build" / "icon.png"
OUT_PNG = SRC
OUT_ICO = ROOT / "apps" / "desktop" / "build" / "icon.ico"


def fit_on_square(cropped: Image.Image, size: int, margin_ratio: float = 0.05) -> Image.Image:
    margin = max(1, int(size * margin_ratio))
    inner = size - 2 * margin
    cw, ch = cropped.size
    scale = min(inner / cw, inner / ch)
    nw = max(1, int(cw * scale))
    nh = max(1, int(ch * scale))
    scaled = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(scaled, ((size - nw) // 2, (size - nh) // 2), scaled)
    return canvas


def main() -> None:
    im = Image.open(SRC).convert("RGBA")
    bbox = im.split()[-1].getbbox()
    if not bbox:
        raise SystemExit("icon has no opaque pixels")
    cropped = im.crop(bbox)

    canvas = fit_on_square(cropped, 1024, margin_ratio=0.05)
    canvas.save(OUT_PNG, "PNG")

    # Pillow gera as resolucoes a partir do PNG maior.
    sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    canvas.save(OUT_ICO, format="ICO", sizes=sizes)

    bb = canvas.split()[-1].getbbox()
    fill = ((bb[2] - bb[0]) * (bb[3] - bb[1])) / (1024 * 1024)
    print(f"png bbox={bb} fill={fill:.3f}")
    print(f"ico {OUT_ICO} bytes={OUT_ICO.stat().st_size}")


if __name__ == "__main__":
    main()
