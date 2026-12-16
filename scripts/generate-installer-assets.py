#!/usr/bin/env python3
"""Gera assets do instalador NSIS (Win) e DMG (Mac) a partir do ícone da marca."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "apps" / "desktop" / "build"
ICON_PATH = BUILD / "icon.png"
ASSETS_DIR = Path(
    r"C:\Users\gabri\.cursor\projects\c-Users-gabri-OneDrive-Desktop-dev-assistent\assets"
)

CANVAS = (12, 13, 16)
ACCENT = (13, 116, 206)
FG = (244, 245, 247)
MUTED = (168, 173, 182)


def load_icon(size: int) -> Image.Image:
    icon = Image.open(ICON_PATH).convert("RGBA")
    icon = icon.resize((size, size), Image.Resampling.LANCZOS)
    return icon


def vertical_gradient(size: tuple[int, int], top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    w, h = size
    img = Image.new("RGB", size, top)
    draw = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(h - 1, 1)
        color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        draw.line([(0, y), (w, y)], fill=color)
    return img


def soft_glow(base: Image.Image, center: tuple[int, int], radius: int, color: tuple[int, int, int], alpha: int) -> Image.Image:
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    x, y = center
    draw.ellipse(
        (x - radius, y - radius, x + radius, y + radius),
        fill=(*color, alpha),
    )
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=radius // 2))
    return Image.alpha_composite(base.convert("RGBA"), overlay)


def try_font(size: int) -> ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "/System/Library/Fonts/SFNS.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size=size)
        except OSError:
            continue
    return ImageFont.load_default()


def fit_cover(src: Image.Image, size: tuple[int, int]) -> Image.Image:
    tw, th = size
    sw, sh = src.size
    scale = max(tw / sw, th / sh)
    nw, nh = int(sw * scale), int(sh * scale)
    resized = src.resize((nw, nh), Image.Resampling.LANCZOS)
    left = (nw - tw) // 2
    top = (nh - th) // 2
    return resized.crop((left, top, left + tw, top + th))


def make_sidebar() -> None:
    size = (164, 314)
    src_candidates = [
        ASSETS_DIR / "installer-sidebar-source.jpg",
        ASSETS_DIR / "installer-sidebar-source.png",
    ]
    src = next((p for p in src_candidates if p.exists()), None)

    if src:
        img = fit_cover(Image.open(src).convert("RGB"), size)
        # Escurece levemente para o texto do NSIS contrastar no rodapé.
        img = ImageEnhance.Brightness(img).enhance(0.92)
    else:
        img = vertical_gradient(size, (10, 11, 14), (22, 24, 30))
        rgba = soft_glow(img, (82, 150), 90, ACCENT, 70)
        icon = load_icon(88)
        x = (size[0] - icon.width) // 2
        y = 72
        rgba.paste(icon, (x, y), icon)
        draw = ImageDraw.Draw(rgba)
        font = try_font(16)
        label = "Dev Assistant"
        bbox = draw.textbbox((0, 0), label, font=font)
        tw = bbox[2] - bbox[0]
        draw.text(((size[0] - tw) // 2, y + icon.height + 18), label, fill=FG, font=font)
        img = rgba.convert("RGB")

    out = BUILD / "installerSidebar.bmp"
    img.save(out, format="BMP")
    print(f"[ok] {out.relative_to(ROOT)} ({img.size[0]}x{img.size[1]})")


def make_header() -> None:
    size = (150, 57)
    img = vertical_gradient(size, (14, 15, 18), (24, 28, 36))
    rgba = soft_glow(img, (28, 28), 36, ACCENT, 55)
    icon = load_icon(36)
    rgba.paste(icon, (10, (size[1] - icon.height) // 2), icon)
    draw = ImageDraw.Draw(rgba)
    font = try_font(13)
    draw.text((52, 18), "Dev Assistant", fill=FG, font=font)
    out = BUILD / "installerHeader.bmp"
    rgba.convert("RGB").save(out, format="BMP")
    print(f"[ok] {out.relative_to(ROOT)} ({size[0]}x{size[1]})")


def make_dmg_background() -> None:
    size = (660, 400)
    src_candidates = [
        ASSETS_DIR / "dmg-background-source.jpg",
        ASSETS_DIR / "dmg-background-source.png",
    ]
    src = next((p for p in src_candidates if p.exists()), None)

    if src:
        base = fit_cover(Image.open(src).convert("RGBA"), size)
        base = ImageEnhance.Brightness(base).enhance(0.85)
        base = ImageEnhance.Color(base).enhance(0.9)
    else:
        base = vertical_gradient(size, (10, 11, 14), (20, 22, 28)).convert("RGBA")
        base = soft_glow(base, (330, 180), 160, ACCENT, 45)

    draw = ImageDraw.Draw(base)
    # Áreas-guia suaves (ícone do app à esquerda, Applications à direita).
    for cx in (180, 480):
        draw.ellipse(
            (cx - 64, 170, cx + 64, 298),
            outline=(255, 255, 255, 28),
            width=2,
        )

    icon = load_icon(56)
    base.paste(icon, ((size[0] - icon.width) // 2, 36), icon)

    title_font = try_font(22)
    sub_font = try_font(13)
    title = "Dev Assistant"
    bbox = draw.textbbox((0, 0), title, font=title_font)
    tw = bbox[2] - bbox[0]
    draw.text(((size[0] - tw) // 2, 100), title, fill=FG + (255,), font=title_font)

    hint = "Arraste o app para Applications"
    bbox = draw.textbbox((0, 0), hint, font=sub_font)
    tw = bbox[2] - bbox[0]
    draw.text(((size[0] - tw) // 2, 340), hint, fill=MUTED + (255,), font=sub_font)

    # Seta sutil entre os dois slots.
    draw.line((250, 234, 410, 234), fill=(*ACCENT, 120), width=2)
    draw.polygon([(410, 234), (398, 226), (398, 242)], fill=(*ACCENT, 160))

    out = BUILD / "dmgBackground.png"
    base.convert("RGBA").save(out, format="PNG")
    print(f"[ok] {out.relative_to(ROOT)} ({size[0]}x{size[1]})")


def main() -> None:
    if not ICON_PATH.exists():
        raise SystemExit(f"Ícone não encontrado: {ICON_PATH}")
    BUILD.mkdir(parents=True, exist_ok=True)
    make_sidebar()
    make_header()
    make_dmg_background()


if __name__ == "__main__":
    main()
