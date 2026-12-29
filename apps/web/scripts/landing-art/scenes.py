"""Pixel sprites for the landing page, drawn at native size. Requires Pillow.

    python3 scripts/landing-art/scenes.py

Writes to public/landing. garden, mill, sails, cloud*, buddy, mark, heart,
server, bolt, lens and shield come from the founder's own redesign draft
(mykavo-redesign-2027); everything here is drawn in the same palette so the
two sets sit together.
"""
from pathlib import Path
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parents[2] / "public/landing"
INK = "#28201b"


def canvas(w, h):
    global im, d
    im = Image.new("RGBA", (w, h))
    d = ImageDraw.Draw(im)


def rect(x, y, w, h, c):
    d.rectangle((x, y, x + w - 1, y + h - 1), c)


def oval(x, y, rx, ry, c):
    d.ellipse((x - rx, y - ry, x + rx, y + ry), c)


def poly(points, c):
    d.polygon(points, c)


def border(c=INK):
    old = im.copy()
    for x in range(im.width):
        for y in range(im.height):
            if old.getpixel((x, y))[3]:
                continue
            for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
                if 0 <= x + dx < im.width and 0 <= y + dy < im.height and old.getpixel((x + dx, y + dy))[3]:
                    rect(x, y, 1, 1, c)
                    break


def save(name):
    q = im.quantize(64, method=Image.Quantize.FASTOCTREE)
    q.save(out / f"{name}.png", optimize=True)


# ------------------------------------------------------------------- Kavo --


def body(dx=0, step=0, eyes="open", mouth="smile"):
    """Kavo: 26 wide, feet at y=36. The body starts at (4+dx, 11)."""
    for i, x in enumerate((9, 20)):
        lift = 1 if step == i + 1 else 0
        rect(x + dx, 29, 5, 6 - lift, "#f9a519")
        rect(x + dx, 31 - lift, 4, 3, "#ffdb05")
    inset = [3, 1, 1] + [0] * 14 + [1, 1, 3]
    for i, k in enumerate(inset):
        rect(4 + k + dx, 11 + i, 26 - k * 2, 1, "#f79204")
        if i < 19:
            rect(4 + k + dx, 11 + i, 25 - k * 2, 1, "#ffbf00")
        if i < 18:
            rect(4 + k + dx, 11 + i, 24 - k * 2, 1, "#ffdc00")
    rect(7 + dx, 11, 18, 1, "#ffef65")
    rect(5 + dx, 12, 3, 1, "#ffef65")
    rect(4 + dx, 14, 1, 11, "#ffef65")
    for x in (9, 21):
        if eyes == "open":
            rect(x + dx, 16, 4, 6, INK)
        elif eyes == "right":
            rect(x + 2 + dx, 16, 4, 6, INK)
        elif eyes == "happy":
            rect(x + dx, 17, 4, 2, INK)
            rect(x - 1 + dx, 19, 2, 2, INK)
            rect(x + 3 + dx, 19, 2, 2, INK)
    if mouth == "smile":
        rect(13 + dx, 22, 2, 2, INK)
        rect(15 + dx, 24, 4, 2, INK)
        rect(19 + dx, 22, 2, 2, INK)
    elif mouth == "worry":
        rect(14 + dx, 24, 6, 2, INK)
        rect(13 + dx, 25, 2, 2, INK)
        rect(19 + dx, 25, 2, 2, INK)
    elif mouth == "oh":
        rect(15 + dx, 22, 4, 4, INK)
    for x in (7, 23):
        rect(x + dx, 23, 4, 2, "#ff9745")


def arm(up=True):
    if up:
        rect(29, 21, 6, 4, "#e59a09")
        rect(33, 17, 5, 7, "#ffdb05")
    else:
        rect(29, 23, 6, 5, "#efa118")
        rect(30, 23, 5, 4, "#ffdb05")


# Two frames side by side: the walk.
frames = []
for step in (1, 2):
    canvas(36, 38)
    body(1, step, "right")
    border()
    frames.append(im.copy())
canvas(72, 38)
im.paste(frames[0], (0, 0))
im.paste(frames[1], (36, 0))
save("kavo-walk")

# Postman, with a cap and a letter.
canvas(48, 38)
body(0, 0, "right")
rect(6, 6, 20, 5, "#3a63c4")
rect(6, 6, 20, 1, "#7c9cf0")
rect(4, 10, 27, 2, "#27468f")
rect(14, 7, 4, 3, "#ffdc00")
arm(False)
rect(33, 20, 13, 10, "#fffdf2")
d.line([(33, 20), (39, 25), (45, 20)], fill="#c9bda3")
rect(38, 24, 3, 3, "#e5484d")
border()
save("kavo-post")

# Engineer, with a hard hat and a wrench.
canvas(48, 40)
body(0, 0, "right")
rect(7, 5, 19, 6, "#ff8f2c")
rect(9, 3, 15, 3, "#ff8f2c")
rect(9, 3, 9, 1, "#ffc387")
rect(15, 2, 4, 8, "#ffb25e")
rect(4, 10, 27, 2, "#d56a10")
arm(True)
for i in range(4):
    rect(38 - 0, 20 - i * 3, 4, 4, "#b9c6d8")
rect(36, 5, 3, 6, "#b9c6d8")
rect(41, 5, 3, 6, "#8fa0b8")
rect(36, 10, 8, 3, "#a5b4c9")
border()
save("kavo-fix")

# Inspector, with the magnifying glass.
canvas(52, 40)
body(0, 0, "right", "oh")
arm(False)
for i in range(6):
    rect(34 + i, 26 - i, 4, 4, "#f39734")
oval(43, 13, 8, 8, "#5673bc")
oval(43, 13, 6, 6, "#7fd8f5")
oval(42, 12, 4, 4, "#b8f2ff")
rect(39, 9, 3, 2, "#ffffff")
border()
save("kavo-look")

# Night watch, with a lantern.
canvas(50, 40)
body(0, 0, "right")
arm(False)
rect(35, 14, 1, 10, "#6b4a2c")
rect(35, 13, 8, 1, "#6b4a2c")
rect(39, 15, 8, 2, "#8b5a2b")
rect(39, 17, 8, 9, "#ffe88a")
rect(41, 19, 4, 5, "#fff9d6")
rect(39, 26, 8, 2, "#8b5a2b")
border()
save("kavo-lamp")

# Gardener, with a watering can.
canvas(54, 38)
body(0, 0, "right")
rect(6, 7, 22, 4, "#e9c27a")
rect(3, 10, 28, 2, "#c99749")
rect(11, 4, 12, 4, "#e9c27a")
rect(11, 7, 12, 1, "#c0533b")
arm(False)
rect(34, 20, 11, 10, "#4fa6d8")
rect(34, 20, 11, 2, "#a6defa")
rect(43, 20, 2, 10, "#2f7dac")
rect(45, 22, 4, 3, "#4fa6d8")
rect(48, 19, 3, 4, "#4fa6d8")
rect(37, 17, 6, 3, "#2f7dac")
rect(39, 18, 2, 2, (0, 0, 0, 0))
border()
save("kavo-water")

# Photographer.
canvas(50, 38)
body(0, 0, "right")
arm(False)
rect(33, 18, 15, 11, "#49566b")
rect(33, 18, 15, 2, "#76859c")
rect(36, 15, 6, 3, "#49566b")
oval(41, 24, 4, 4, "#dbe6f5")
oval(41, 24, 2, 2, "#2a3950")
rect(45, 20, 2, 2, "#ffdc00")
border()
save("kavo-cam")

# Worried and overjoyed.
canvas(40, 38)
body(0, 0, "open", "worry")
rect(27, 13, 2, 4, "#8fd3ff")
border()
save("kavo-worry")
canvas(44, 40)
body(4, 0, "happy", "smile")
rect(1, 13, 5, 7, "#ffdb05")
rect(4, 18, 5, 4, "#e59a09")
rect(37, 13, 5, 7, "#ffdb05")
rect(33, 18, 6, 4, "#e59a09")
border()
save("kavo-yay")

# ----------------------------------------------------------------- objects --


def house(name, roof, roof_dark, wall, wall_dark, lit, door):
    canvas(48, 46)
    rect(7, 20, 34, 25, wall)
    rect(33, 20, 8, 25, wall_dark)
    for y in range(26, 44, 6):
        rect(9, y, 3, 1, wall_dark)
        rect(28, y + 3, 3, 1, wall_dark)
    for i in range(15):
        rect(23 - i - 4, 6 + i, 10 + i * 2 - (i > 0), 1, roof)
        rect(28 + i // 2, 6 + i, 5 + i // 2, 1, roof_dark)
    rect(4, 20, 40, 2, roof_dark)
    rect(34, 5, 5, 8, wall_dark)
    rect(33, 4, 7, 2, roof_dark)
    glass, shine = ("#ffe27a", "#fffbd8") if lit else ("#33415f", "#4a5b80")
    for x in (11, 30):
        rect(x, 27, 8, 8, door)
        rect(x + 1, 28, 6, 6, glass)
        rect(x + 1, 28, 3, 3, shine)
        rect(x + 4, 28, 1, 6, door)
        rect(x + 1, 31, 6, 1, door)
    rect(20, 33, 8, 12, door)
    rect(21, 34, 5, 11, "#8a5232" if lit else "#4b3a4d")
    rect(25, 39, 1, 2, "#ffdc7a")
    border("#3a2a24" if lit else "#151c30")
    save(name)


DAY = {
    "red": ("#e8693c", "#b84a2b", "#fff1c9", "#eec287"),
    "blue": ("#4f7fd6", "#3459a3", "#f2f6ff", "#c7d5ef"),
    "green": ("#3fa974", "#2a7a55", "#fff8e2", "#e3cf9f"),
    "purple": ("#d98a2b", "#a9621a", "#ffeede", "#e7bd96"),
}
for key, (r, rd, w, wd) in DAY.items():
    house(f"house-{key}", r, rd, w, wd, True, "#7a4a30")
# At night: the same house with the lights on, and with them off.
house("night-on", "#5b6fae", "#3d4d85", "#a9b4d8", "#7f8bb8", True, "#3b3558")
house("night-off", "#36426e", "#272f55", "#56628c", "#414c74", False, "#232a48")

# A bug: what a deploy leaves behind.
canvas(24, 20)
for x in (3, 9, 15):
    rect(x, 15, 2, 4, "#5b1d2a")
for x in (3, 18):
    rect(x, 2, 2, 4, "#5b1d2a")
oval(11, 11, 9, 6, "#e5484d")
oval(10, 9, 7, 3, "#ff7b78")
rect(11, 6, 1, 11, "#8f2433")
rect(5, 10, 3, 3, "#5b1d2a")
rect(14, 8, 3, 3, "#5b1d2a")
rect(17, 9, 5, 5, "#5b1d2a")
rect(20, 10, 1, 1, "#ffffff")
border("#3d1019")
save("bug")

# Envelope, crate, flags, mailbox, wheel.
canvas(28, 20)
rect(1, 1, 26, 18, "#fffdf2")
rect(1, 16, 26, 3, "#e6d9b8")
d.line([(1, 1), (13, 11), (14, 11), (26, 1)], fill="#c9b78a", width=2)
rect(12, 9, 5, 5, "#e5484d")
border()
save("envelope")

canvas(30, 28)
rect(1, 6, 28, 21, "#dd9a55")
rect(1, 6, 28, 3, "#f3bf84")
rect(24, 9, 5, 18, "#b9773a")
rect(12, 6, 6, 21, "#fff1c9")
rect(12, 6, 6, 2, "#fffbe9")
rect(4, 20, 5, 3, "#8a5a2c")
border()
save("crate")

for name, c, s in (("flag-ok", "#22b573", "#7be3b2"), ("flag-bad", "#e5484d", "#ff9b95")):
    canvas(18, 28)
    rect(3, 2, 2, 25, "#8a5a35")
    rect(5, 3, 11, 8, c)
    rect(5, 3, 11, 2, s)
    rect(13, 11, 3, 1, c)
    border()
    save(name)

canvas(38, 46)
rect(17, 26, 5, 19, "#a86f42")
rect(17, 26, 2, 19, "#cf9662")
rect(3, 10, 32, 17, "#3a63c4")
rect(6, 7, 26, 3, "#3a63c4")
rect(3, 10, 14, 17, "#5c86e8")
rect(6, 7, 11, 3, "#5c86e8")
rect(6, 7, 10, 1, "#aac3ff")
rect(6, 14, 8, 2, "#1f3a7d")
rect(29, 3, 2, 9, "#c93c40")
rect(31, 3, 5, 5, "#e5484d")
border()
save("mailbox")

canvas(14, 14)
oval(7, 7, 6, 6, "#39445c")
oval(7, 7, 4, 4, "#8b9ab8")
oval(7, 7, 1, 1, "#39445c")
save("wheel")

# The locomotive.
canvas(64, 48)
rect(2, 14, 22, 22, "#e5484d")
rect(2, 14, 22, 3, "#ff8b86")
rect(6, 19, 13, 9, "#bfeaff")
rect(6, 19, 6, 4, "#f3fcff")
rect(0, 10, 27, 4, "#8f2433")
rect(24, 20, 32, 16, "#ffd31a")
rect(24, 20, 32, 3, "#fff094")
rect(24, 33, 32, 3, "#e79a0a")
rect(54, 22, 6, 13, "#49566b")
rect(44, 8, 7, 12, "#49566b")
rect(42, 5, 11, 4, "#39445c")
rect(32, 13, 6, 7, "#e79a0a")
rect(0, 36, 62, 4, "#39445c")
for x in (9, 24, 40, 54):
    oval(x, 41, 5, 5, "#28201b")
    oval(x, 41, 3, 3, "#aab6cc")
border()
save("engine")

# What grows on each plan: a sprout, a sunflower, a whole bed.


def soil(w, y):
    rect(4, y, w - 8, 6, "#9a5f35")
    rect(4, y, w - 8, 2, "#c28350")
    rect(8, y + 6, w - 16, 4, "#7b4827")


def leaf(x, y, flip=1):
    for i in range(6):
        rect(x + (i if flip > 0 else -i - 3), y - i // 2, 4, 3, "#4cbf6b")
    rect(x + (4 if flip > 0 else -7), y - 3, 3, 1, "#a5edb0")


def sunflower(x, y, h):
    rect(x, y - h, 2, h, "#2d8a4a")
    leaf(x + 2, y - h // 3)
    leaf(x, y - h // 2, -1)
    for dx, dy in ((0, -7), (5, -5), (7, 0), (5, 5), (0, 7), (-5, 5), (-7, 0), (-5, -5)):
        oval(x + 1 + dx, y - h + dy, 3, 3, "#ffce1f")
        rect(x + dx, y - h + dy - 2, 2, 1, "#fff09a")
    oval(x + 1, y - h, 4, 4, "#8a4b22")
    rect(x - 1, y - h - 2, 2, 2, "#c67b43")


canvas(64, 60)
soil(64, 48)
rect(31, 30, 2, 18, "#2d8a4a")
leaf(33, 34)
leaf(31, 38, -1)
border()
save("grow-free")
canvas(64, 60)
soil(64, 48)
sunflower(31, 48, 30)
border()
save("grow-pro")
canvas(96, 60)
soil(96, 48)
sunflower(20, 48, 24)
sunflower(47, 48, 32)
sunflower(74, 48, 22)
border()
save("grow-agency")

# A flower that is fine, and the same flower when its page broke.
for name, ok in (("flower-ok", True), ("flower-bad", False)):
    canvas(26, 34)
    stem = "#2d8a4a" if ok else "#8c8a52"
    rect(12, 12, 2, 20, stem)
    if ok:
        leaf(14, 26)
        for dx, dy in ((0, -5), (5, 0), (0, 5), (-5, 0)):
            oval(12 + dx, 9 + dy, 3, 3, "#ff8bb0")
            rect(11 + dx, 7 + dy, 2, 1, "#ffd3e2")
        oval(12, 9, 2, 2, "#ffd31a")
    else:
        rect(14, 12, 5, 2, stem)
        rect(18, 13, 2, 4, stem)
        for dx, dy in ((0, -3), (3, 1), (-3, 1), (0, 4)):
            oval(18 + dx, 19 + dy, 2, 2, "#a68a8f")
        rect(6, 28, 5, 2, "#b0a16a")
    border()
    save(name)

# Moon and a strip of grass that tiles.
canvas(34, 34)
oval(16, 16, 15, 15, "#fff3c0")
oval(14, 14, 12, 12, "#fffbe4")
for x, y, r in ((10, 10, 2), (20, 18, 3), (12, 22, 2)):
    oval(x, y, r, r, "#ecd992")
save("moon")
for name, top, mid, low, tuft in (
    ("grass", "#8bdc62", "#5cbf55", "#3f9c4d", "#b7f07f"),
    ("grass-night", "#35507f", "#263c69", "#1c2d54", "#4a6aa0"),
):
    canvas(96, 24)
    rect(0, 6, 96, 18, mid)
    rect(0, 6, 96, 4, top)
    rect(0, 16, 96, 8, low)
    for i, x in enumerate((3, 14, 22, 37, 45, 58, 69, 78, 90)):
        h = 3 + i % 3
        rect(x, 6 - h, 2, h, top)
        rect(x + 2, 6 - h + 2, 2, h - 2, tuft)
        rect((x * 7) % 92, 12, 3, 1, tuft)
        rect((x * 5) % 90, 17, 4, 1, mid)
    save(name)
