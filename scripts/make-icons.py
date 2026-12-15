#!/usr/bin/env python3
"""Draws Vivo's icons: two sheets (a copy of your files), the front one in the colour of the state.

  python3 scripts/make-icons.py

Writes src-tauri/icons/tray-{ok,problem,running,unknown}.png (72px, shown in the menu bar) and
app-icon.png (1024px). Then `pnpm tauri icon src-tauri/icons/app-icon.png` makes icon.icns and the rest.

Everything is drawn from the numbers below on a 88-unit grid at 12x and scaled down, so the edges are
smooth. Needs Pillow (`pip3 install pillow`).
"""
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw

K = 12
N = 88 * K
OUT = Path(__file__).resolve().parent.parent / "src-tauri" / "icons"

WHITE = (255, 255, 255, 255)
# A coloured icon cannot follow a light or dark menu bar, so the back sheet is a grey that shows on both.
BACK = (140, 140, 148, 255)
STATES = {
    "ok": (48, 190, 84),
    "problem": (255, 149, 0),
    "running": (10, 132, 255),
    "unknown": (99, 99, 112),
}

# The front sheet (the one that carries the mark) and the one behind it, in grid units.
FRONT = (4, 24, 60, 84)
BACK_SHEET = (26, 4, 84, 66)
RADIUS = 9
CX = (FRONT[0] + FRONT[2]) / 2
CY = (FRONT[1] + FRONT[3]) / 2
STROKE = 8.5
# macOS draws a menu bar icon 18pt high: 36px on a Retina screen. 72px is an exact 2:1 step down, so it stays sharp.
TRAY_PX = 72


def p(x, y):
    return (x * K, y * K)


def stamp(d, pts, width, color):
    """Round brush along a path: even edges, with no tick marks at the joints."""
    r = width / 2
    for x, y in pts:
        d.ellipse([p(x - r, y - r), p(x + r, y + r)], fill=color)


def dot(d, x, y, r, color):
    d.ellipse([p(x - r, y - r), p(x + r, y + r)], fill=color)


def segment(a, b, step=0.15):
    n = max(2, int(math.dist(a, b) / step))
    return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]


def arc(cx, cy, r, a0, a1, n=400):
    return [
        (cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)))
        for i in range(n + 1)
    ]


def bezier(pts, n=300):
    out = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        out.append(tuple(u**3 * pts[0][k] + 3 * u * u * t * pts[1][k] + 3 * u * t * t * pts[2][k] + t**3 * pts[3][k] for k in (0, 1)))
    return out


def mark_ok(d, color):
    path = segment((CX - 13, CY + 1), (CX - 4, CY + 11)) + segment((CX - 4, CY + 11), (CX + 14, CY - 11))
    stamp(d, path, STROKE, color)


def mark_problem(d, color):
    stamp(d, segment((CX, CY - 16), (CX, CY + 4)), STROKE, color)
    dot(d, CX, CY + 16, 5, color)


def mark_running(d, color):
    for dx in (-15, 0, 15):
        dot(d, CX + dx, CY, 5.6, color)


def mark_unknown(d, color, gap=3.0):
    """A hook that runs on into the stem as one curve (no kink), then a dot with a gap below."""
    r = 9.5
    cy = CY - 11
    hook = arc(CX, cy, r, -198, 24)
    end = hook[-1]
    a = math.radians(24)
    tangent = (-math.sin(a), math.cos(a))
    stem_end = cy + r + 6
    path = hook + bezier([end, (end[0] + tangent[0] * 7, end[1] + tangent[1] * 7), (CX, stem_end - 6), (CX, stem_end)])[1:]
    stamp(d, path, STROKE, color)
    dot_r = STROKE * 0.58
    dot(d, CX, stem_end + STROKE / 2 + gap + dot_r, dot_r, color)


MARKS = {"ok": mark_ok, "problem": mark_problem, "running": mark_running, "unknown": mark_unknown}


def sheets(front_color, mark_color, back_color, state):
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([p(BACK_SHEET[0], BACK_SHEET[1]), p(BACK_SHEET[2], BACK_SHEET[3])], radius=RADIUS * K, fill=back_color)
    # A clear gap round the front sheet, so the two read as separate pages.
    cut = Image.new("L", (N, N), 0)
    ImageDraw.Draw(cut).rounded_rectangle(
        [p(FRONT[0] - 5, FRONT[1] - 5), p(FRONT[2] + 5, FRONT[3] + 5)], radius=(RADIUS + 4) * K, fill=255
    )
    im = Image.composite(Image.new("RGBA", (N, N), (0, 0, 0, 0)), im, cut)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([p(FRONT[0], FRONT[1]), p(FRONT[2], FRONT[3])], radius=RADIUS * K, fill=front_color)
    MARKS[state](d, mark_color)
    return im


def tray(state):
    return sheets(STATES[state] + (255,), WHITE, BACK, state).resize((TRAY_PX, TRAY_PX), Image.LANCZOS)


def app_icon():
    """The sheets in white on Vivo's blue, in the rounded square macOS expects (about 80% of the canvas)."""
    size = 1024
    blue = (44, 110, 232, 255)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inset = int(size * 0.0977)
    ImageDraw.Draw(canvas).rounded_rectangle([inset, inset, size - inset, size - inset], radius=int(size * 0.18), fill=blue)
    glyph = sheets(WHITE, blue, (255, 255, 255, 150), "ok")
    # The drawing fills its grid; leave room inside the square.
    glyph = glyph.crop(p(2, 2) + p(86, 86)).resize((int(size * 0.5),) * 2, Image.LANCZOS)
    canvas.alpha_composite(glyph, ((size - glyph.width) // 2, (size - glyph.height) // 2))
    return canvas


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for state in STATES:
        tray(state).save(OUT / f"tray-{state}.png")
    app_icon().save(OUT / "app-icon.png")
    print("wrote", ", ".join(f"tray-{s}.png" for s in STATES), "and app-icon.png in", OUT)


if __name__ == "__main__":
    sys.exit(main())
