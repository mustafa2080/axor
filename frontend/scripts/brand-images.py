#!/usr/bin/env python3
"""Draws the two brand images the <head> points at (ADR-0055), from the AXOR mark itself:

  public/images/brand/axor-share-1200x630.png   Open Graph / Twitter share image
  public/images/brand/axor-logo-512.png         Organization logo for JSON-LD

Same geometry and colours as public/favicon.svg (the «القمة» mark of ADR-0057: navy tile #051C3C with a
#0E3F75 edge, white A, cyan dot #20B1FA) and the same type as the site (IBM Plex Sans Arabic, Latin subset,
weight 600 as the wordmark on the site, from @fontsource). The share image is the mark and the name on the
page navy #010D20 over a faint grid, closed by one cyan hairline. No photo, no generated art, no slogan.
Run by hand when the mark changes; the PNGs are committed:

  python3 scripts/brand-images.py        (needs Pillow, fontTools and brotli)
"""
import io
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'images' / 'brand'
FONT = ROOT / 'node_modules' / '@fontsource' / 'ibm-plex-sans-arabic' / 'files' / 'ibm-plex-sans-arabic-latin-600-normal.woff2'
NAVY = (0x01, 0x0D, 0x20)  # page background
TILE = (0x05, 0x1C, 0x3C)
EDGE = (0x0E, 0x3F, 0x75)
GRID = (0x06, 0x1B, 0x38)  # the grid line colour already blended on the page navy
CYAN = (0x20, 0xB1, 0xFA)
WHITE = (255, 255, 255)
SCALE = 4  # draw large, then reduce: smooth edges without an SVG renderer


def mark(size: int, background=NAVY) -> Image.Image:
    """The 64x64 mark of favicon.svg at `size` pixels, on `background` outside the rounded tile."""
    big = size * SCALE
    unit = big / 64
    image = Image.new('RGB', (big, big), background)
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((unit, unit, 63 * unit, 63 * unit), radius=14 * unit, fill=TILE, outline=EDGE, width=round(2 * unit))
    points = [(17 * unit, 47 * unit), (32 * unit, 17 * unit), (47 * unit, 47 * unit)]
    width = round(8 * unit)
    draw.line(points, fill=WHITE, width=width, joint='curve')
    for x, y in points:  # round caps and a round join
        draw.ellipse((x - width / 2, y - width / 2, x + width / 2, y + width / 2), fill=WHITE)
    draw.ellipse((27 * unit, 38 * unit, 37 * unit, 48 * unit), fill=CYAN)
    return image.resize((size, size), Image.LANCZOS)


def wordmark_font(pixels: int) -> ImageFont.FreeTypeFont:
    font = TTFont(str(FONT))
    font.flavor = None  # woff2 -> plain sfnt, in memory
    data = io.BytesIO()
    font.save(data)
    data.seek(0)
    return ImageFont.truetype(data, pixels)


def share() -> Image.Image:
    width, height, tile = 1200, 630, 200
    factor = SCALE // 2
    image = Image.new('RGB', (width * factor, height * factor), NAVY)
    draw = ImageDraw.Draw(image)
    # Faint grid, as behind the page bands (48px cells).
    cell = 48 * factor
    for x in range(0, image.width, cell):
        draw.line((x, 0, x, image.height), fill=GRID, width=factor)
    for y in range(0, image.height, cell):
        draw.line((0, y, image.width, y), fill=GRID, width=factor)
    font = wordmark_font(150 * factor)
    left, top, right, bottom = draw.textbbox((0, 0), 'AXOR', font=font)
    gap = 56 * factor
    total = tile * factor + gap + (right - left)
    x = (image.width - total) // 2
    y = (image.height - tile * factor) // 2
    image.paste(mark(tile * factor), (x, y))
    text_y = y + (tile * factor - (bottom - top)) // 2 - top
    draw.text((x + tile * factor + gap - left, text_y), 'AXOR', font=font, fill=WHITE)
    # One cyan hairline closes the image, as under the site header.
    draw.rectangle((0, image.height - 6 * factor, image.width, image.height), fill=CYAN)
    return image.resize((width, height), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
share().save(OUT / 'axor-share-1200x630.png', optimize=True)
mark(512).save(OUT / 'axor-logo-512.png', optimize=True)
for name in ('axor-share-1200x630.png', 'axor-logo-512.png'):
    print(name, (OUT / name).stat().st_size, 'bytes', Image.open(OUT / name).size)
