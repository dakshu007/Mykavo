"""Pixel icons for the landing page: solid little objects with a lit top left,
a shaded right side and a dark outline. Requires Pillow.

    python3 scripts/landing-art/icons.py
"""
from scenes import canvas, rect, oval, poly, border, save
import scenes

W = 40


def new():
    canvas(W, W)


def line(points, c, w=1):
    scenes.d.line(points, fill=c, width=w)


def box(x, y, w, h, fill, shade, shine, r=2):
    """The rounded block the server is made of."""
    for i in range(r):
        rect(x + r - i, y + i, w - 2 * (r - i), h - 2 * i, shade)
    rect(x, y + r, w, h - 2 * r, shade)
    for i in range(r):
        rect(x + r - i, y + i, w - 2 * (r - i) - 2, h - 2 * i - 2, fill)
    rect(x, y + r, w - 2, h - 2 * r - 1, fill)
    rect(x + r, y, w - 2 * r - 1, 2, shine)
    rect(x, y + r, 2, h - 2 * r - 2, shine)


def sheet(x=7, y=3, w=26, h=34):
    box(x, y, w, h, "#fffdf2", "#d9cfae", "#ffffff", 1)


# --- the eight things MyKavo watches ---------------------------------------
new()  # picture: visual
box(3, 6, 34, 28, "#c98645", "#8f5a2b", "#efb878")
rect(7, 10, 26, 20, "#a6e3ff")
oval(27, 15, 3, 3, "#ffd31a")
poly([(7, 29), (15, 17), (24, 29)], "#37a868")
poly([(18, 29), (26, 20), (32, 29)], "#1f8a55")
rect(7, 28, 26, 2, "#1f8a55")
border()
save("ic-picture")

new()  # page: content
sheet()
rect(11, 9, 12, 3, "#4f7fd6")
for i, w in enumerate((18, 15, 18, 11)):
    rect(11, 16 + i * 5, w, 2, "#b3a988")
border()
save("ic-page")


def chain(broken):
    new()
    for x, c, dark, light in ((3, "#9fb3fa", "#5164ad", "#e4edff"), (19, "#ffcf3a", "#c98a08", "#fff2ae")):
        dy = (-3 if x == 3 else 4) if broken else 0
        box(x, 13 + dy, 18, 13, c, dark, light, 3)
        rect(x + 5, 17 + dy, 8, 5, (0, 0, 0, 0))
    if broken:
        for x, y in ((19, 5), (23, 7), (15, 30), (19, 32)):
            rect(x, y, 2, 3, "#e5484d")
    else:
        rect(19, 18, 4, 3, "#5164ad")
    border()
    save("ic-chain-broken" if broken else "ic-chain")


chain(False)
chain(True)

new()  # puzzle piece: scripts
box(5, 11, 25, 25, "#b98cf0", "#7a4fb8", "#e3cdff", 1)
oval(17, 8, 4, 4, "#b98cf0")
oval(16, 7, 2, 2, "#e3cdff")
oval(33, 23, 4, 4, "#7a4fb8")
oval(32, 22, 3, 3, "#b98cf0")
oval(6, 24, 3, 3, (0, 0, 0, 0))
border()
save("ic-puzzle")

new()  # stopwatch: performance
rect(17, 2, 6, 4, "#8fa0b8")
rect(18, 5, 4, 4, "#6d7d96")
rect(30, 8, 4, 4, "#8fa0b8")
oval(20, 23, 14, 14, "#e06a1e")
oval(19, 22, 13, 13, "#ff9f45")
oval(20, 23, 10, 10, "#fffdf2")
rect(19, 15, 2, 9, "#28201b")
line([(20, 23), (26, 19)], "#e5484d", 2)
border()
save("ic-stopwatch")

new()  # a button and a pointer: conversion
box(2, 9, 36, 16, "#ffd31a", "#d9930a", "#fff3a0", 3)
rect(8, 15, 18, 3, "#28201b")
poly([(21, 17), (21, 35), (25, 31), (28, 37), (31, 35), (28, 29), (34, 29)], "#ffffff")
border()
save("ic-button")

# --- people -------------------------------------------------------------------
new()  # briefcase
rect(14, 4, 12, 3, "#6b4326")
rect(14, 4, 3, 7, "#6b4326")
rect(23, 4, 3, 7, "#6b4326")
box(3, 10, 34, 25, "#c67b43", "#8a4b22", "#eeb07c")
rect(3, 20, 34, 2, "#8a4b22")
rect(17, 18, 6, 6, "#ffd31a")
border()
save("ic-briefcase")

new()  # laptop
box(6, 5, 28, 21, "#49566b", "#2f3a4d", "#8294b0")
rect(9, 8, 22, 14, "#17202f")
for x, y, w, c in ((11, 10, 6, "#7affb0"), (13, 13, 10, "#ffe27a"), (13, 16, 7, "#8fd3ff"), (11, 19, 4, "#7affb0")):
    rect(x, y, w, 2, c)
box(2, 27, 36, 7, "#aebbd0", "#7888a3", "#e6edf8", 1)
border()
save("ic-laptop")

new()  # rising bars: SEO teams
for x, h, c, s, l in ((4, 12, "#7cc7ff", "#3b8fd0", "#c9e9ff"), (15, 20, "#5cc98a", "#2d8a55", "#b3f0ca"), (26, 30, "#ffcf3a", "#c98a08", "#fff2ae")):
    box(x, 36 - h, 10, h, c, s, l, 1)
border()
save("ic-bars")

new()  # toolbox
rect(13, 5, 14, 3, "#8fa0b8")
rect(13, 5, 3, 8, "#8fa0b8")
rect(24, 5, 3, 8, "#6d7d96")
box(3, 12, 34, 23, "#e5484d", "#9c2a35", "#ff9b95")
rect(3, 21, 34, 3, "#9c2a35")
rect(9, 19, 5, 7, "#ffd31a")
rect(26, 19, 5, 7, "#ffd31a")
border()
save("ic-toolbox")

new()  # shopping bag
line([(14, 13), (14, 6), (26, 6), (26, 13)], "#1f7a50", 3)
box(6, 12, 28, 24, "#3fbf80", "#1f7a50", "#a4f0c6", 1)
rect(12, 17, 3, 3, "#14573a")
rect(25, 17, 3, 3, "#14573a")
border()
save("ic-bag")

new()  # key
oval(12, 13, 10, 10, "#d9930a")
oval(11, 12, 9, 9, "#ffd31a")
rect(8, 6, 6, 2, "#fff3a0")
oval(11, 12, 3, 3, (0, 0, 0, 0))
for i in range(16):
    rect(17 + i, 18 + i, 5, 5, "#ffc51a")
rect(32, 26, 5, 4, "#ffc51a")
rect(27, 32, 4, 5, "#d9930a")
border()
save("ic-key")

# --- free tools -----------------------------------------------------------------
new()  # two states of one page
box(2, 5, 21, 26, "#fffdf2", "#d9cfae", "#ffffff", 1)
rect(6, 9, 11, 7, "#8fd3ff")
rect(6, 19, 11, 2, "#b3a988")
box(17, 10, 21, 26, "#fff3b0", "#dfb93a", "#fffbe0", 1)
rect(21, 14, 11, 7, "#ff8a7a")
rect(21, 24, 11, 2, "#b3903a")
rect(21, 28, 7, 2, "#b3903a")
border()
save("ic-compare")

new()  # tag
poly([(3, 4), (20, 4), (37, 21), (21, 37), (3, 19)], "#c4477a")
poly([(3, 4), (19, 4), (34, 20), (20, 34), (3, 18)], "#ff7fae")
rect(4, 5, 14, 2, "#ffc6dc")
rect(4, 5, 2, 12, "#ffc6dc")
oval(11, 12, 3, 3, "#ffffff")
border()
save("ic-tag")

new()  # signpost
rect(18, 4, 4, 33, "#8a5a35")
rect(18, 4, 2, 33, "#b98253")
poly([(5, 7), (29, 7), (35, 12), (29, 17), (5, 17)], "#ffcf3a")
rect(5, 7, 24, 2, "#fff2ae")
poly([(35, 21), (11, 21), (5, 26), (11, 31), (35, 31)], "#5cc98a")
rect(11, 21, 24, 2, "#b3f0ca")
border()
save("ic-signpost")

new()  # a ghost: pages Google cannot see
oval(20, 17, 14, 13, "#c9d6ea")
oval(18, 16, 12, 12, "#f4f8ff")
rect(6, 17, 29, 16, "#c9d6ea")
rect(6, 17, 25, 16, "#f4f8ff")
for x in (6, 16, 26):
    rect(x, 33, 5, 3, "#f4f8ff")
rect(12, 14, 4, 6, "#28201b")
rect(23, 14, 4, 6, "#28201b")
rect(17, 22, 5, 4, "#28201b")
border()
save("ic-ghost")

new()  # palette
oval(19, 21, 17, 15, "#a9621a")
oval(18, 20, 16, 14, "#e9a35a")
oval(16, 16, 10, 6, "#f7c68c")
oval(26, 28, 4, 3, (0, 0, 0, 0))
for x, y, c in ((9, 19, "#e5484d"), (14, 12, "#ffd31a"), (23, 11, "#3fbf80"), (30, 17, "#4f7fd6"), (12, 27, "#b98cf0")):
    oval(x, y, 3, 3, c)
border()
save("ic-palette")

new()  # robot
rect(19, 2, 3, 6, "#6d7d96")
oval(20, 3, 2, 2, "#e5484d")
box(5, 8, 30, 21, "#9fb3fa", "#5164ad", "#e4edff", 3)
rect(9, 13, 22, 9, "#22304c")
rect(12, 15, 5, 5, "#7affb0")
rect(23, 15, 5, 5, "#7affb0")
rect(14, 25, 12, 2, "#5164ad")
box(10, 30, 20, 7, "#8fa0b8", "#5c6b83", "#d5deeb", 1)
border()
save("ic-robot")

new()  # padlock
rect(11, 4, 18, 4, "#8fa0b8")
rect(10, 6, 4, 14, "#aebbd0")
rect(26, 6, 4, 14, "#7888a3")
box(5, 17, 30, 20, "#ffd31a", "#d9930a", "#fff3a0")
oval(20, 25, 3, 3, "#28201b")
rect(19, 26, 3, 6, "#28201b")
border()
save("ic-lock")

# --- everything else -------------------------------------------------------------
new()  # approval stamp
oval(20, 8, 6, 6, "#8a5232")
oval(19, 7, 4, 4, "#c67b43")
rect(17, 12, 6, 9, "#a5643a")
box(6, 20, 28, 9, "#c67b43", "#7b4827", "#eeb07c", 2)
rect(4, 30, 32, 5, "#22a566")
rect(4, 30, 32, 1, "#8ff0bd")
border()
save("ic-stamp")

new()  # bell
oval(20, 34, 4, 3, "#c98a08")
oval(20, 15, 11, 11, "#ffcf3a")
rect(9, 15, 23, 13, "#ffcf3a")
rect(28, 12, 4, 16, "#d9930a")
rect(12, 9, 3, 15, "#fff3a0")
rect(5, 27, 31, 4, "#ffcf3a")
rect(5, 30, 31, 2, "#c98a08")
rect(18, 2, 5, 4, "#c98a08")
border()
save("ic-bell")

new()  # speech bubble
box(3, 5, 34, 23, "#ffffff", "#c5d2e6", "#ffffff", 3)
poly([(9, 27), (19, 27), (9, 36)], "#c5d2e6")
for x in (11, 18, 25):
    rect(x, 14, 4, 4, "#28201b")
border()
save("ic-chat")

new()  # phone
box(10, 2, 21, 36, "#3b4962", "#222c3f", "#8092b3", 3)
rect(13, 7, 14, 25, "#bfe9ff")
rect(13, 9, 14, 8, "#fffdf2")
rect(15, 11, 4, 4, "#e5484d")
rect(20, 11, 5, 1, "#8a8a7a")
rect(20, 14, 5, 1, "#8a8a7a")
rect(18, 34, 5, 2, "#8092b3")
border()
save("ic-phone")

new()  # report with a ribbon
sheet(5, 3, 26, 34)
rect(9, 8, 10, 3, "#4f7fd6")
for x, h, c in ((9, 6, "#7cc7ff"), (14, 10, "#5cc98a"), (19, 8, "#ffcf3a")):
    rect(x, 25 - h, 4, h, c)
rect(9, 28, 14, 2, "#b3a988")
rect(26, 27, 3, 10, "#c93c40")
rect(31, 27, 3, 10, "#e5484d")
oval(30, 24, 6, 6, "#ffcf3a")
oval(29, 23, 3, 3, "#fff3a0")
border()
save("ic-report")

new()  # plug: connections
rect(12, 2, 4, 9, "#aebbd0")
rect(24, 2, 4, 9, "#7888a3")
box(7, 10, 26, 14, "#ff8f2c", "#b9560e", "#ffc387")
rect(13, 23, 14, 5, "#d56a10")
rect(18, 27, 4, 7, "#28201b")
rect(18, 33, 14, 4, "#28201b")
border()
save("ic-plug")

new()  # wrench on a page: the fix
sheet(4, 3, 25, 33)
rect(8, 8, 13, 3, "#ff9b95")
rect(8, 13, 13, 3, "#8ff0bd")
rect(8, 18, 9, 3, "#8ff0bd")
for i in range(9):
    rect(20 + i, 33 - i, 5, 4, "#b9c6d8")
rect(28, 17, 4, 9, "#b9c6d8")
rect(34, 21, 5, 4, "#8fa0b8")
rect(28, 23, 9, 4, "#b9c6d8")
border()
save("ic-fix")

new()  # quill and paper: the writer
sheet(3, 6, 25, 31)
for i, w in enumerate((14, 11, 14)):
    rect(7, 14 + i * 5, w, 2, "#b3a988")
poly([(37, 2), (24, 14), (17, 30), (30, 22), (38, 10)], "#4f7fd6")
poly([(37, 2), (25, 14), (20, 26), (31, 14)], "#a9c6ff")
line([(37, 3), (15, 33)], "#28201b", 1)
border()
save("ic-quill")

new()  # webhook: a little socket
box(4, 4, 32, 32, "#3b4962", "#222c3f", "#8092b3", 4)
rect(10, 12, 4, 15, "#7affb0")
rect(13, 9, 3, 4, "#7affb0")
rect(13, 26, 3, 4, "#7affb0")
rect(26, 12, 4, 15, "#7affb0")
rect(24, 9, 3, 4, "#7affb0")
rect(24, 26, 3, 4, "#7affb0")
rect(18, 18, 4, 4, "#ffd31a")
border()
save("ic-webhook")

new()  # letter: email
box(2, 8, 36, 25, "#fffdf2", "#d9cfae", "#ffffff", 2)
line([(3, 10), (19, 23), (20, 23), (36, 10)], "#c9a94a", 2)
oval(20, 24, 4, 4, "#e5484d")
rect(18, 22, 2, 2, "#ffb3ae")
border()
save("ic-mail")

new()  # globe: any website
oval(20, 20, 17, 17, "#2f7dac")
oval(19, 19, 16, 16, "#6cc3f0")
oval(15, 14, 8, 8, "#a6e3ff")
poly([(8, 12), (17, 8), (20, 15), (13, 22), (6, 20)], "#4cbf6b")
poly([(23, 18), (32, 15), (34, 23), (26, 32), (22, 26)], "#3aa55a")
border()
save("ic-globe")
