#!/usr/bin/env python3
"""Makes the sample themes' logos and TV pictures (assets/sample-themes/*/).

Two made-up pubs (Cas, 2026-11-30): "The Magpie & Lantern", a traditional old English pub,
and "Glitch & Tonic", a modern bar for a younger crowd. Everything is drawn here from
scratch, so the files are our own work and ship under the repository's licence. Lettering
in the logos is turned into outlines from fonts under the SIL Open Font Licence (Liberation
Serif from the system, Funnel Display from assets/fonts/), so the SVGs need no font.

Needs Python 3 with Pillow, numpy and fontTools (pip install fonttools brotli), and the
Liberation fonts (fonts-liberation). Run from the repository root:
    python3 tools/sample-themes/make.py
The output is deterministic (fixed random seeds).
"""
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.misc.transform import Transform

OUT = os.path.join("assets", "sample-themes")
SERIF_BOLD = "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf"
FUNNEL = os.path.join("assets", "fonts", "funnel-display-wght.woff2")
W, H = 1920, 1080


# ---------------------------------------------------------------- lettering as outlines

class Face:
    def __init__(self, path, wght=None):
        self.font = TTFont(path)
        if wght is not None and "fvar" in self.font:
            from fontTools.varLib.instancer import instantiateVariableFont
            self.font = instantiateVariableFont(self.font, {"wght": wght})
        self.gs = self.font.getGlyphSet()
        self.cmap = self.font.getBestCmap()
        self.upm = self.font["head"].unitsPerEm

    def glyph(self, ch):
        return self.cmap.get(ord(ch), self.cmap[ord(" ")])

    def advance(self, ch, size, track=0.0):
        return self.gs[self.glyph(ch)].width * size / self.upm + track

    def draw(self, ch, t):
        """SVG path data for one glyph, drawn through the affine Transform t (font units in)."""
        pen = SVGPathPen(self.gs)
        self.gs[self.glyph(ch)].draw(TransformPen(pen, t))
        return pen.getCommands()

    def line(self, text, size, x, y, anchor="middle", track=0.0):
        """A line of text with its baseline at y. anchor: start, middle or end."""
        total = sum(self.advance(c, size, track) for c in text) - track
        cx = x - {"start": 0, "middle": total / 2, "end": total}[anchor]
        s = size / self.upm
        out = []
        for c in text:
            out.append(self.draw(c, Transform(s, 0, 0, -s, cx, y)))
            cx += self.advance(c, size, track)
        return " ".join(out)

    def arc(self, text, size, cx, cy, r, top=True, track=0.0):
        """Text round a circle, centred at the top (reading clockwise, letters pointing out)
        or at the bottom (reading left to right, letters pointing in). r is the baseline."""
        advs = [self.advance(c, size, track) for c in text]
        total = sum(advs) - track
        s = size / self.upm
        out, pos = [], -total / 2
        for c, a in zip(text, advs):
            mid = pos + (a - track) / 2
            ang = mid / r
            if top:
                px, py, rot = cx + r * math.sin(ang), cy - r * math.cos(ang), ang
            else:
                px, py, rot = cx + r * math.sin(ang), cy + r * math.cos(ang), -ang
            g = self.gs[self.glyph(c)].width * s
            t = Transform().translate(px, py).rotate(rot).translate(-g / 2, 0).scale(s, -s)
            out.append(self.draw(c, t))
            pos += a
        return " ".join(out)


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


# ---------------------------------------------------------------- The Magpie & Lantern

BRASS = "#e3b563"
CREAM = "#f0e3c6"
OAK = "#18120b"
SOOT = "#120f0c"


def magpie_logo():
    serif = Face(SERIF_BOLD)
    c = 256
    top = serif.arc("THE MAGPIE & LANTERN", 34, c, c, 196, top=True, track=3.2)
    bottom = serif.arc("FREE HOUSE  ·  EST. 1784", 25, c, c, 222, top=False, track=3.0)
    # The magpie, drawn facing right in a 100 x 70 box, then placed on the bracket.
    bird = (
        "M70 6 C80 1 90 7 88 15 L101 17 L87 21 C85 31 78 41 66 46 C58 50 48 50 42 46"
        " L5 69 L0 64 L33 38 C37 26 49 18 61 13 C64 10 66 8 70 6 Z"
    )
    belly = "M67 29 C73 34 70 43 61 46 C54 48 48 46 46 43 C53 41 61 36 67 29 Z"
    wing = "M41 28 C50 23 60 23 63 27 C57 32 48 34 40 34 Z"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<title>The Magpie &amp; Lantern</title>
<defs>
<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffcf73" stop-opacity="0.85"/><stop offset="0.55" stop-color="#f0a947" stop-opacity="0.28"/><stop offset="1" stop-color="#f0a947" stop-opacity="0"/></radialGradient>
<linearGradient id="pane" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe3a0"/><stop offset="1" stop-color="#f2a443"/></linearGradient>
</defs>
<circle cx="256" cy="256" r="250" fill="{OAK}"/>
<circle cx="256" cy="256" r="241" fill="none" stroke="{BRASS}" stroke-width="5"/>
<circle cx="256" cy="256" r="170" fill="{CREAM}" stroke="{BRASS}" stroke-width="6"/>
<circle cx="256" cy="256" r="160" fill="none" stroke="{OAK}" stroke-width="1.5" stroke-dasharray="2 5"/>
<path d="{top}" fill="{BRASS}"/>
<path d="{bottom}" fill="{BRASS}"/>
<circle cx="44" cy="256" r="6" fill="{BRASS}"/><circle cx="468" cy="256" r="6" fill="{BRASS}"/>
<g fill="none" stroke="{SOOT}" stroke-linecap="round">
  <path d="M128 172 H330" stroke-width="7"/>
  <path d="M128 172 C120 150 146 140 152 156 C156 166 144 170 140 162" stroke-width="5"/>
  <path d="M150 172 C168 196 196 200 214 182" stroke-width="4"/>
  <path d="M330 172 C342 172 346 160 338 156" stroke-width="5"/>
  <path d="M290 172 V188" stroke-width="4"/>
</g>
<circle cx="290" cy="262" r="108" fill="url(#glow)"/>
<g stroke="{SOOT}" stroke-linejoin="round">
  <circle cx="290" cy="196" r="8" fill="none" stroke-width="4"/>
  <path d="M290 204 L326 226 H254 Z" fill="{SOOT}" stroke-width="4"/>
  <path d="M260 226 H320 L314 316 H266 Z" fill="url(#pane)" stroke-width="7"/>
  <path d="M290 226 V316 M263 270 H317" fill="none" stroke-width="4"/>
  <path d="M258 316 H322 L316 330 H264 Z" fill="{SOOT}" stroke-width="3"/>
  <path d="M282 330 L290 346 L298 330 Z" fill="{SOOT}" stroke-width="2"/>
</g>
<path d="M282 248 C282 238 290 232 290 232 C290 232 298 240 297 250 C296 258 284 258 282 248 Z" fill="#fff4d8" opacity="0.9"/>
<g transform="translate(158 104) scale(0.96)">
  <path d="{bird}" fill="{SOOT}"/>
  <path d="M5 69 L0 64 L33 38 L40 44 Z" fill="#1f3a44"/>
  <path d="{belly}" fill="{CREAM}"/>
  <path d="{wing}" fill="{CREAM}"/>
  <circle cx="81" cy="12.5" r="1.8" fill="{CREAM}"/>
  <path d="M57 48 L55 69 M63 47 L63 69" stroke="{SOOT}" stroke-width="3" stroke-linecap="round"/>
</g>
<path d="M196 370 H316" stroke="{SOOT}" stroke-width="2"/>
<path d="M248 370 L256 362 L264 370 L256 378 Z" fill="{SOOT}"/>
</svg>
"""


# ---------------------------------------------------------------- Glitch & Tonic

PINK = "#ff4fa0"
CYAN = "#3ee6ff"
NIGHT = "#0f0d14"


def glitch_logo():
    funnel = Face(FUNNEL, wght=800)
    big = funnel.line("G&T", 196, 256, 318, track=-6)
    small = funnel.line("GLITCH & TONIC", 33, 256, 410, track=4)
    # Pixel bubbles rising out of the letters, like tonic in a glass.
    bubbles = "".join(
        f'<rect x="{x}" y="{y}" width="{s}" height="{s}" fill="{fill}"/>'
        for x, y, s, fill in [
            (392, 150, 16, CYAN), (414, 118, 11, PINK), (380, 104, 9, "#f5f3f7"), (430, 84, 8, CYAN), (400, 62, 7, PINK),
        ]
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<title>Glitch &amp; Tonic</title>
<rect x="16" y="16" width="480" height="480" rx="112" fill="{NIGHT}"/>
<rect x="16" y="16" width="480" height="480" rx="112" fill="none" stroke="{PINK}" stroke-width="6"/>
<g>
  <path d="{big}" fill="{CYAN}" transform="translate(-9 4)"/>
  <path d="{big}" fill="{PINK}" transform="translate(9 -4)"/>
  <path d="{big}" fill="#f5f3f7"/>
  <rect x="60" y="228" width="392" height="9" fill="{NIGHT}"/>
  <rect x="60" y="266" width="392" height="5" fill="{NIGHT}"/>
</g>
{bubbles}
<path d="{small}" fill="{PINK}"/>
</svg>
"""


# ---------------------------------------------------------------- TV pictures

def glow_layer(size, draw_fn, radii=(4, 18, 60), weights=(1.0, 0.8, 0.6)):
    """Draws bright shapes on black, then adds blurred copies of them for a soft glow."""
    base = Image.new("RGB", size, (0, 0, 0))
    draw_fn(ImageDraw.Draw(base))
    acc = np.asarray(base, dtype=np.float32)
    out = acc.copy()
    for r, w in zip(radii, weights):
        out += np.asarray(base.filter(ImageFilter.GaussianBlur(r)), dtype=np.float32) * w
    return out


def to_image(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGB")


def bokeh(arr, rng, n, colours, rmin, rmax, ymin, ymax, alpha=(0.25, 0.7), blur=2.5):
    """Out-of-focus lights: soft discs with a slightly brighter rim, added on top."""
    layer = Image.new("RGB", (W, H), (0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(n):
        r = rng.uniform(rmin, rmax)
        x, y = rng.uniform(-r, W + r), rng.uniform(ymin, ymax)
        col = colours[rng.integers(len(colours))]
        a = rng.uniform(*alpha)
        fill = tuple(int(c * a) for c in col)
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill)
        rim = tuple(min(255, int(c * a * 1.35)) for c in col)
        d.ellipse([x - r, y - r, x + r, y + r], outline=rim, width=max(1, int(r * 0.08)))
    return arr + np.asarray(layer.filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32)


def magpie_picture():
    """The back bar after dark: oak panelling, a shelf of bottles, brass lamps, warm lights."""
    rng = np.random.default_rng(1784)
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    # Oak: vertical boards with stretched grain noise.
    grain = rng.normal(0, 1, (H // 24 + 1, W)).astype(np.float32)
    grain = np.asarray(Image.fromarray(grain).resize((W, H), Image.BICUBIC))
    board = (x // 150) % 2
    oak = np.stack([46 + 8 * grain + 6 * board, 30 + 5 * grain + 4 * board, 18 + 3 * grain + 2 * board], -1)
    seams = (np.abs((x % 150) - 0) < 3)[..., None]
    oak = np.where(seams, oak * 0.45, oak)
    img = oak
    # Upper wall: deep bottle green above the shelf line.
    wall = np.stack([np.full_like(x, 20), np.full_like(x, 34), np.full_like(x, 27)], -1) + rng.normal(0, 2.2, (H, W, 1))
    img = np.where((y < 600)[..., None], wall, img)
    # Bottles on two shelves, as dark silhouettes with a lit edge.
    shelf = Image.new("RGB", (W, H), (0, 0, 0))
    mask = Image.new("L", (W, H), 0)
    sd, md = ImageDraw.Draw(shelf), ImageDraw.Draw(mask)
    glass = [(120, 70, 30), (60, 90, 50), (140, 100, 40), (90, 40, 30), (170, 140, 90), (50, 70, 80)]
    for base_y in (330, 590):
        xx = 40
        while xx < W - 40:
            bw = int(rng.integers(34, 60))
            bh = int(rng.integers(130, 220))
            neck = bw // 3
            col = glass[rng.integers(len(glass))]
            top = base_y - bh
            md.rounded_rectangle([xx, top + bh // 3, xx + bw, base_y], radius=bw // 4, fill=255)
            md.rectangle([xx + bw // 2 - neck // 2, top, xx + bw // 2 + neck // 2, top + bh // 3 + 8], fill=255)
            sd.rounded_rectangle([xx, top + bh // 3, xx + bw, base_y], radius=bw // 4, fill=col)
            sd.rectangle([xx + bw // 2 - neck // 2, top, xx + bw // 2 + neck // 2, top + bh // 3 + 8], fill=col)
            sd.rectangle([xx + 5, top + bh // 3 + 10, xx + 9, base_y - 10], fill=tuple(min(255, c + 90) for c in col))
            if rng.random() < 0.6:
                sd.rectangle([xx + 6, top + bh // 2, xx + bw - 6, top + bh // 2 + bh // 5], fill=(214, 196, 160))
            xx += bw + int(rng.integers(6, 26))
        md.rectangle([0, base_y, W, base_y + 22], fill=255)
        sd.rectangle([0, base_y, W, base_y + 22], fill=(70, 44, 24))
        sd.rectangle([0, base_y, W, base_y + 3], fill=(150, 110, 60))
    m = np.asarray(mask.filter(ImageFilter.GaussianBlur(1)), dtype=np.float32)[..., None] / 255
    img = img * (1 - m) + np.asarray(shelf, dtype=np.float32) * 0.55 * m
    # Brass wall lamps with a warm pool of light.
    def lamps(d):
        for lx in (300, 960, 1620):
            d.ellipse([lx - 34, 80, lx + 34, 140], fill=(255, 196, 110))
            d.rectangle([lx - 4, 40, lx + 4, 82], fill=(160, 110, 50))
    img = img + glow_layer((W, H), lamps, radii=(6, 40, 160), weights=(0.9, 0.9, 1.4)) * 0.75
    # Bar top in the foreground: dark polished oak with a brass rail.
    bar = (y > 900)[..., None]
    top_col = np.stack([30 + 10 * grain, 18 + 6 * grain, 10 + 3 * grain], -1)
    img = np.where(bar, top_col, img)
    img = np.where(((y > 900) & (y < 908))[..., None], np.array([200, 150, 80], np.float32), img)
    # Warm lights out of focus, and a vignette.
    img = to_image(img).filter(ImageFilter.GaussianBlur(5))
    img = bokeh(np.asarray(img, dtype=np.float32), rng, 26, [(255, 190, 100), (255, 160, 70), (250, 220, 160)], 16, 48, 0, 640,
                alpha=(0.1, 0.38), blur=4)
    v = 1 - 0.55 * (((x - W / 2) / (W / 1.4)) ** 2 + ((y - H / 2) / (H / 1.2)) ** 2)
    return to_image(img * v[..., None])


def glitch_picture():
    """Bare concrete, neon tubes and a pink and cyan glow: a bar with a playlist on."""
    rng = np.random.default_rng(2077)
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    # Concrete: layered noise, cool grey, with shutter-board lines.
    n1 = np.asarray(Image.fromarray(rng.normal(0, 1, (H // 8, W // 8)).astype(np.float32)).resize((W, H), Image.BICUBIC))
    n2 = rng.normal(0, 1, (H, W)).astype(np.float32)
    c = 34 + 7 * n1 + 1.4 * n2
    c = c - 10 * ((y % 270) < 3)
    img = np.stack([c * 0.95, c * 0.95, c * 1.08], -1)
    # Neon: a squiggle, a ring and a triangle on the wall, with their glow.
    def tubes(d):
        pts = [(220 + i * 12, 300 + 70 * math.sin(i / 4.5)) for i in range(60)]
        d.line(pts, fill=(255, 79, 160), width=12, joint="curve")
        # A lime wheel.
        d.ellipse([1260, 170, 1580, 490], outline=(62, 230, 255), width=12)
        d.ellipse([1292, 202, 1548, 458], outline=(62, 230, 255), width=4)
        for k in range(8):
            a = k * math.pi / 4
            d.line([(1420 + 22 * math.cos(a), 330 + 22 * math.sin(a)), (1420 + 116 * math.cos(a), 330 + 116 * math.sin(a))], fill=(62, 230, 255), width=4)
        # A tall glass with bubbles rising in it.
        d.line([(1090, 470), (1110, 820), (1270, 820), (1290, 470)], fill=(255, 79, 160), width=11, joint="curve")
        d.line([(1104, 560), (1276, 560)], fill=(255, 79, 160), width=6)
        for bx, by, br in [(1160, 740, 10), (1215, 680, 8), (1180, 620, 6), (1230, 600, 5)]:
            d.ellipse([bx - br, by - br, bx + br, by + br], outline=(62, 230, 255), width=4)
        d.line([(0, 1010), (W, 1010)], fill=(160, 90, 255), width=6)
        for i in range(9):
            d.rectangle([1620 + (i % 3) * 34, 640 + (i // 3) * 34, 1640 + (i % 3) * 34, 660 + (i // 3) * 34], fill=(62, 230, 255))
    img = img + glow_layer((W, H), tubes, radii=(5, 26, 110), weights=(1.0, 1.1, 1.6))
    # Coloured wash from the floor lights.
    wash = np.stack([
        110 * np.exp(-(((x - 300) / 700) ** 2 + ((y - H) / 500) ** 2)),
        20 * np.exp(-(((x - 300) / 700) ** 2 + ((y - H) / 500) ** 2)) + 60 * np.exp(-(((x - 1500) / 600) ** 2 + ((y - H) / 450) ** 2)),
        70 * np.exp(-(((x - 300) / 700) ** 2 + ((y - H) / 500) ** 2)) + 90 * np.exp(-(((x - 1500) / 600) ** 2 + ((y - H) / 450) ** 2)),
    ], -1)
    img = img + wash
    img = bokeh(img, rng, 22, [(255, 79, 160), (62, 230, 255), (160, 90, 255)], 10, 40, 760, H, alpha=(0.1, 0.35), blur=6)
    v = 1 - 0.5 * (((x - W / 2) / (W / 1.3)) ** 2 + ((y - H / 2) / (H / 1.1)) ** 2)
    return to_image(img * v[..., None]).filter(ImageFilter.GaussianBlur(1.2))


def main():
    write(os.path.join(OUT, "magpie-and-lantern", "logo.svg"), magpie_logo())
    write(os.path.join(OUT, "glitch-and-tonic", "logo.svg"), glitch_logo())
    magpie_picture().save(os.path.join(OUT, "magpie-and-lantern", "picture.webp"), quality=78, method=6)
    glitch_picture().save(os.path.join(OUT, "glitch-and-tonic", "picture.webp"), quality=78, method=6)


if __name__ == "__main__":
    main()
