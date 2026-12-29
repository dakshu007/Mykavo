"""Nine-slice pixel frames: every card and button on the landing page is one of
these, stretched with CSS border-image. Requires Pillow.

    python3 scripts/landing-art/frames.py
"""
from scenes import canvas, rect, save

# name: face, highlight, shade, outline
FRAMES = {
    "white": ("#ffffff", "#ffffff", "#d8e2ef", "#28201b"),
    "soft": ("#ffffff", "#ffffff", "#dfe8f3", "#b9c8db"),
    "yellow": ("#ffda14", "#fff29a", "#e89f0b", "#28201b"),
    "ink": ("#1b222e", "#4a566b", "#0b0f16", "#0b0f16"),
    "butter": ("#fff6cf", "#fffdf0", "#efd583", "#28201b"),
    "sky": ("#dcf1ff", "#f6fcff", "#a5d3f1", "#28201b"),
    "mint": ("#d9f7e4", "#f4fff8", "#93d8b1", "#28201b"),
    "rose": ("#ffe3e1", "#fff6f5", "#f0aaa5", "#28201b"),
    "peach": ("#ffe9d6", "#fff8f1", "#efbd92", "#28201b"),
    "night": ("#22305a", "#40528a", "#141d3b", "#0b1128"),
    "red": ("#e5484d", "#ff9b95", "#a12a35", "#28201b"),
    "green": ("#22a566", "#8ff0bd", "#117144", "#28201b"),
}

for name, (face, light, shade, line) in FRAMES.items():
    canvas(18, 18)
    # stepped outline: two steps at every corner
    rect(3, 0, 12, 18, line)
    rect(0, 3, 18, 12, line)
    rect(1, 1, 16, 16, line)
    for x, y in ((0, 0), (17, 0), (0, 17), (17, 17)):
        rect(x, y, 1, 1, (0, 0, 0, 0))
    # face
    rect(3, 1, 12, 16, face)
    rect(1, 3, 16, 12, face)
    rect(2, 2, 14, 14, face)
    # light from the top left, shade along the bottom
    rect(3, 1, 12, 1, light)
    rect(2, 2, 1, 1, light)
    rect(1, 3, 1, 11, light)
    rect(3, 15, 12, 2, shade)
    rect(2, 15, 14, 1, shade)
    rect(1, 14, 1, 1, shade)
    rect(16, 14, 1, 1, shade)
    save(f"frame-{name}")
