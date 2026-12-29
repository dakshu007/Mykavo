"""Other companies' marks as crafted pixel blocks, from renders of the real ones.

    python3 scripts/landing-art/logos.py <folder of 480px-high transparent PNGs>

Each mark keeps its owner's shape and colour. A single-colour mark sits in
white on a block of its colour; a multi-colour mark keeps its colours on a
light block.
"""
import sys
from pathlib import Path
from PIL import Image
from icons import box
from scenes import border, canvas, rect, save
import scenes

raw = Path(sys.argv[1])
G = 26

# name: (block colour, or None for a light block; crop of the source as fractions)
MARKS = {
    "wordpress": ("#21759b", None),
    "shopify": ("#6fae4e", None),
    "discord": ("#5865f2", None),
    "googlesearchconsole": ("#458cf5", None),
    "supabase": ("#24a56e", None),
    "android": ("#2fae66", None),
    "vercel": ("#1d1d22", None),
    "netlify": ("#0aa898", None),
    "githubactions": ("#2088ff", None),
    "webflow": ("#146ef5", None),
    "woocommerce": ("#96588a", (0, 0, 0.36, 1)),
    "wix": ("#0c6efc", None),
    "squarespace": ("#1d1d22", None),
    "framer": ("#0055ff", None),
    "openai": ("#1d1d22", None),
    "linear": ("#22232a", (0, 0, 0.26, 1)),
    "eleven": ("#1d1d22", (0, 0, 0.082, 1)),
    "clickhouse": ("#1d1d22", None),
    "linkedin": ("#0a66c2", None),
    "instagram": ("#d6337c", None),
    "youtube": ("#e2231a", None),
    "slack": (None, None),
    "google": (None, None),
    "chrome": (None, None),
    "claude": (None, None),
    "moda": (None, None),
}


def mix(a, b, t):
    pa, pb = (tuple(int(c[i : i + 2], 16) for i in (1, 3, 5)) for c in (a, b))
    return "#%02x%02x%02x" % tuple(round(x + (y - x) * t) for x, y in zip(pa, pb))


for name, (colour, crop) in MARKS.items():
    src = Image.open(raw / f"{name}.png").convert("RGBA")
    src = src.crop(src.getbbox())
    if crop:
        w, h = src.size
        src = src.crop((int(crop[0] * w), int(crop[1] * h), int(crop[2] * w), int(crop[3] * h)))
        src = src.crop(src.getbbox())
    scale = G / max(src.size)
    small = src.resize((max(1, round(src.width * scale)), max(1, round(src.height * scale))), Image.Resampling.BOX)
    canvas(40, 42)
    face = colour or "#fffdf6"
    side = mix(face, "#000000", 0.42) if colour else "#cbbf9c"
    box(1, 1, 38, 40, face, side, mix(face, "#ffffff", 0.45) if colour else "#ffffff", 3)
    rect(2, 37, 36, 1, side)
    rect(4, 38, 32, 2, side)
    ox, oy = 1 + (36 - small.width) // 2, 1 + (36 - small.height) // 2
    drop = mix(face, "#000000", 0.3) if colour else "#d8cdb0"
    cells = [(x, y, small.getpixel((x, y))) for y in range(small.height) for x in range(small.width)]
    cells = [(x, y, p) for x, y, p in cells if p[3] > 118]
    for x, y, _ in cells:
        rect(ox + x + 1, oy + y + 1, 1, 1, drop)
    for x, y, p in cells:
        rect(ox + x, oy + y, 1, 1, "#ffffff" if colour else p[:3] + (255,))
    border("#1c1613")
    save(f"logo-{name}")
