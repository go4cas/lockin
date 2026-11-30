#!/usr/bin/env python3
"""Makes the demo quizzes' pictures and clips (assets/demos/full-tour/media/).

Everything is drawn or synthesised here from scratch, so the files are our own work and ship
under the repository's licence. Needs Python 3 with Pillow, and ffmpeg (libx264, aac, libmp3lame).
Run from the repository root:  python3 tools/demo-media/make.py
The output is deterministic apart from the encoders' own metadata.
"""
import math, os, random, shutil, struct, subprocess, sys, tempfile, wave
from PIL import Image, ImageDraw

OUT = os.path.join("assets", "demos", "full-tour", "media")
W, H = 960, 540
INK = (18, 22, 28)
CHALK = (240, 236, 226)
RED, BLUE, YELLOW, GREEN = (214, 48, 49), (38, 99, 214), (246, 196, 38), (39, 160, 90)


def save(img, name):
    img.save(os.path.join(OUT, name), optimize=True)


def flag():
    """A white flag with a red disc (Japan). Plain shapes, no emblem artwork."""
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    fw, fh = 720, 480
    x0, y0 = (W - fw) // 2, (H - fh) // 2
    d.rectangle([x0, y0, x0 + fw, y0 + fh], fill=(255, 255, 255))
    r = int(fh * 3 / 10)
    cx, cy = W // 2, H // 2
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(188, 0, 45))
    save(img, "flag.png")


def clock(h=10, m=10):
    """A clock face showing ten past ten."""
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    cx, cy, r = W // 2, H // 2, 230
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=CHALK, outline=(90, 90, 90), width=10)
    for i in range(60):
        a = math.radians(i * 6 - 90)
        long = i % 5 == 0
        r1 = r - (40 if long else 22)
        d.line([cx + r1 * math.cos(a), cy + r1 * math.sin(a), cx + (r - 14) * math.cos(a), cy + (r - 14) * math.sin(a)],
               fill=INK, width=8 if long else 3)
    def hand(angle, length, width):
        a = math.radians(angle - 90)
        d.line([cx, cy, cx + length * math.cos(a), cy + length * math.sin(a)], fill=INK, width=width)
    hand((h % 12) * 30 + m * 0.5, 120, 16)
    hand(m * 6, 185, 10)
    d.ellipse([cx - 14, cy - 14, cx + 14, cy + 14], fill=RED)
    save(img, "clock.png")


def paint():
    """Two paint blobs, blue + yellow = ?"""
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    d.ellipse([110, 150, 350, 390], fill=BLUE)
    d.ellipse([610, 150, 850, 390], fill=YELLOW)
    # a plus sign between them
    d.rectangle([440, 260, 520, 280], fill=CHALK)
    d.rectangle([470, 230, 490, 310], fill=CHALK)
    save(img, "paint.png")


def scatter(count, seed, draw_one, size):
    """`count` shapes spread over the picture without overlapping."""
    rnd = random.Random(seed)
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    placed = []
    while len(placed) < count:
        x, y = rnd.randint(size + 10, W - size - 10), rnd.randint(size + 10, H - size - 10)
        if all((x - a) ** 2 + (y - b) ** 2 > (2.4 * size) ** 2 for a, b in placed):
            placed.append((x, y))
            draw_one(d, x, y, size, rnd)
    return img


DOTS = 47
STARS = 23


def dots():
    colours = [RED, BLUE, YELLOW, GREEN, CHALK]
    save(scatter(DOTS, 7, lambda d, x, y, s, rnd: d.ellipse([x - s, y - s, x + s, y + s], fill=rnd.choice(colours)), 22), "dots.png")


def stars():
    def star(d, x, y, s, rnd):
        pts = []
        for i in range(10):
            a = math.radians(i * 36 - 90)
            rr = s if i % 2 == 0 else s * 0.45
            pts.append((x + rr * math.cos(a), y + rr * math.sin(a)))
        d.polygon(pts, fill=YELLOW)
    save(scatter(STARS, 11, star, 34), "stars.png")


RATE = 44100


def tone(freq, seconds, volume=0.35):
    n = int(RATE * seconds)
    out = []
    for i in range(n):
        t = i / RATE
        env = min(1.0, t / 0.01) * min(1.0, (seconds - t) / 0.06)   # soft start and end, no clicks
        s = math.sin(2 * math.pi * freq * t) + 0.3 * math.sin(4 * math.pi * freq * t) + 0.1 * math.sin(6 * math.pi * freq * t)
        out.append(volume * env * s / 1.4)
    return out


def write_wav(path, samples):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32767)) for s in samples))


def melody(tmp):
    """'Twinkle, Twinkle, Little Star': a traditional tune, public domain. Synthesised here."""
    C, D, E, F, G, A = 261.63, 293.66, 329.63, 349.23, 392.00, 440.00
    beat = 0.42
    notes = [C, C, G, G, A, A, (G, 2), F, F, E, E, D, D, (C, 2)]
    samples = []
    for n in notes:
        f, beats = (n if isinstance(n, tuple) else (n, 1))
        samples += tone(f, beat * beats - 0.04) + [0.0] * int(RATE * 0.04)
    samples += [0.0] * int(RATE * 0.5)
    wav = os.path.join(tmp, "tune.wav")
    write_wav(wav, samples)
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libmp3lame", "-b:a", "64k", "-ac", "1",
         "-map_metadata", "-1", os.path.join(OUT, "tune.mp3")])


# The video: shapes pop up one at a time, each with a beep. Three of them are red circles.
SHAPES = [("circle", RED), ("square", BLUE), ("circle", RED), ("triangle", GREEN), ("square", RED),
          ("circle", YELLOW), ("circle", RED), ("triangle", BLUE)]
RED_CIRCLES = sum(1 for s, c in SHAPES if s == "circle" and c == RED)
FPS, STEP, LEAD = 25, 0.9, 0.8   # seconds per shape, quiet start


def video(tmp):
    frames = os.path.join(tmp, "frames")
    os.makedirs(frames)
    total = LEAD + STEP * len(SHAPES) + 1.0
    count = int(total * FPS)
    for i in range(count):
        t = i / FPS
        img = Image.new("RGB", (640, 360), INK)
        d = ImageDraw.Draw(img)
        k = int((t - LEAD) // STEP) if t >= LEAD else -1
        if 0 <= k < len(SHAPES):
            into = (t - LEAD) - k * STEP
            if into < STEP - 0.15:
                shape, colour = SHAPES[k]
                grow = min(1.0, into / 0.12)
                s = int(110 * grow)
                cx, cy = 320, 180
                if shape == "circle":
                    d.ellipse([cx - s, cy - s, cx + s, cy + s], fill=colour)
                elif shape == "square":
                    d.rectangle([cx - s, cy - s, cx + s, cy + s], fill=colour)
                else:
                    d.polygon([(cx, cy - s), (cx + s, cy + s * 0.85), (cx - s, cy + s * 0.85)], fill=colour)
        # a thin progress line along the bottom
        d.rectangle([0, 352, int(640 * t / total), 360], fill=(90, 90, 90))
        img.save(os.path.join(frames, f"{i:04d}.png"))
    audio = [0.0] * int(RATE * total)
    for k in range(len(SHAPES)):
        start = int(RATE * (LEAD + k * STEP))
        b = tone(660 if SHAPES[k][1] == RED else 520, 0.18, 0.3)
        audio[start:start + len(b)] = b
    wav = os.path.join(tmp, "beeps.wav")
    write_wav(wav, audio)
    run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", os.path.join(frames, "%04d.png"), "-i", wav,
         "-c:v", "libx264", "-profile:v", "main", "-pix_fmt", "yuv420p", "-crf", "30", "-preset", "veryslow",
         "-c:a", "aac", "-b:a", "64k", "-ac", "1", "-movflags", "+faststart", "-shortest", "-map_metadata", "-1",
         os.path.join(OUT, "shapes.mp4")])


def run(cmd):
    subprocess.run(cmd, check=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    flag(); clock(); paint(); dots(); stars()
    tmp = tempfile.mkdtemp()
    try:
        melody(tmp)
        video(tmp)
    finally:
        shutil.rmtree(tmp)
    print(f"Wrote {OUT}: dots={DOTS}, stars={STARS}, red circles in the video={RED_CIRCLES}")
    for f in sorted(os.listdir(OUT)):
        print(f"  {f}  {os.path.getsize(os.path.join(OUT, f)) // 1024} KB")


if __name__ == "__main__":
    sys.exit(main())
