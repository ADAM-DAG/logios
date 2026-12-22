"""Render the Logios app icon: the 7x7 pixel-disc mark, white on black."""
import sys
from PIL import Image, ImageDraw

GRID = ["..XXX..", ".XXX.X.", "XXXX..X", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX.."]

def render(size, mark_frac=0.56, fg=(255, 255, 255, 255), bg=(0, 0, 0, 255)):
    ss = 4
    S = size * ss
    img = Image.new("RGBA", (S, S), bg)
    d = ImageDraw.Draw(img)
    box = S * mark_frac
    cell = box / 7
    gap = cell * 0.16
    side = cell - gap
    r = side * 0.22
    x0 = (S - box) / 2
    y0 = (S - box) / 2
    for y, row in enumerate(GRID):
        for x, c in enumerate(row):
            if c == "X":
                lx = x0 + x * cell + gap / 2
                ly = y0 + y * cell + gap / 2
                d.rounded_rectangle([lx, ly, lx + side, ly + side], radius=r, fill=fg)
    return img.resize((size, size), Image.LANCZOS)

if __name__ == "__main__":
    out = sys.argv[1]
    render(1024).convert("RGB").save(f"{out}/icon-1024.png")
    render(1024, bg=(0, 0, 0, 0)).save(f"{out}/icon-1024-dark.png")
    render(1024, fg=(255, 255, 255, 255), bg=(0, 0, 0, 0)).convert("LA").save(f"{out}/icon-1024-tinted.png")
