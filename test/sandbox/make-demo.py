#!/usr/bin/env python3
"""Make the README's animation and stills from an end-to-end run with DEMO=1.

  DEMO=1 sh test/sandbox/build-driver.sh <paper.pdf> <dir>      # the driver that saves frames
  (run the end-to-end test with that driver; see the README)
  python3 test/sandbox/make-demo.py <run>/results [--sheet]     # docs/readme/demo.gif

The driver saves the screen raw (XWD, as Xvfb keeps it) at each step, with where the pointer is: its mouse
events don't move the X pointer, so the pointer is drawn here. Each scene is cropped from the 1400 x 900 window
at full size (no scaling, so the text stays sharp) and gets a caption. --sheet writes a contact sheet of every
frame instead, with the pointer drawn, to check positions. Needs Pillow.
"""
from __future__ import annotations

import json
import pathlib
import struct
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent.parent / "docs" / "readme"
FONTS = [
    "/System/Library/Fonts/SFNS.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]


def read_xwd(path: pathlib.Path) -> Image.Image:
    data = path.read_bytes()
    f = lambda i: struct.unpack_from(">I", data, i * 4)[0]  # noqa: E731
    header, width, height, byte_order, bpp, bpl, ncolors = f(0), f(4), f(5), f(7), f(11), f(12), f(19)
    if bpp != 32:
        raise SystemExit(f"{path}: {bpp} bits per pixel, expected 32")
    start = header + ncolors * 12
    raw = "BGRX" if byte_order == 0 else "XRGB"
    return Image.frombuffer("RGB", (width, height), data[start:start + bpl * height], "raw", raw, bpl, 1)


def font(size: int) -> ImageFont.FreeTypeFont:
    for p in FONTS:
        if pathlib.Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


# An arrow pointer, 1 px = 1 screen px, its tip at (0, 0).
ARROW = [(0, 0), (0, 17), (4, 13), (7, 20), (10, 19), (7, 12), (12, 12)]


def draw_pointer(im: Image.Image, xy, click=False) -> None:
    d = ImageDraw.Draw(im)
    x, y = xy
    if click:
        d.ellipse([x - 13, y - 13, x + 13, y + 13], outline=(47, 111, 223), width=3)
    pts = [(x + px, y + py) for px, py in ARROW]
    d.polygon(pts, fill=(255, 255, 255))
    d.line(pts + [pts[0]], fill=(20, 20, 20), width=1)


def caption(im: Image.Image, text: str, step: str) -> Image.Image:
    """The frame with a caption bar under it."""
    bar = 46
    out = Image.new("RGB", (im.width, im.height + bar), (28, 25, 23))
    out.paste(im, (0, 0))
    d = ImageDraw.Draw(out)
    big, small = font(19), font(15)
    d.rounded_rectangle([14, im.height + 11, 40, im.height + 35], radius=6, fill=(47, 111, 223))
    d.text((27, im.height + 23), step, font=small, fill=(255, 255, 255), anchor="mm")
    d.text((52, im.height + 23), text, font=big, fill=(250, 250, 249), anchor="lm")
    return out


def sheet(results: pathlib.Path, frames: list[dict]) -> None:
    thumbs = []
    for fr in frames:
        im = read_xwd(results / "frames" / f"{fr['n']}.xwd").crop((0, 0, 1400, 900))
        if fr.get("pointer"):
            draw_pointer(im, fr["pointer"], fr.get("click"))
        im = im.resize((467, 300))
        ImageDraw.Draw(im).text((6, 4), f"{fr['n']} {fr['label']}", fill=(220, 0, 0), font=font(14))
        thumbs.append(im)
    cols = 4
    rows = (len(thumbs) + cols - 1) // cols
    s = Image.new("RGB", (cols * 467, rows * 300), (255, 255, 255))
    for i, t in enumerate(thumbs):
        s.paste(t, ((i % cols) * 467, (i // cols) * 300))
    dest = results / "demo-sheet.png"
    s.save(dest)
    print(dest)


def main() -> None:
    results = pathlib.Path(sys.argv[1])
    frames = json.loads((results / "atlas.json").read_text())["frames"]
    if "--sheet" in sys.argv:
        return sheet(results, frames)
    from storyboard import SCENES, SIZE  # noqa: PLC0415 (the scenes, beside this file)

    # Labels are taken in order: a repeated label ("select [12]: drag") is the next frame with it.
    at = 0

    def take(label: str) -> dict:
        nonlocal at
        for i in range(at, len(frames)):
            if frames[i]["label"] == label:
                at = i + 1
                return frames[i]
        raise SystemExit(f"no frame '{label}' after frame {at}")

    out: list[Image.Image] = []
    durations: list[int] = []
    prev_pointer = prev_crop = out_screen = None
    for n, scene in enumerate(SCENES, 1):
        crop = scene["crop"]
        box = (crop[0], crop[1], crop[0] + SIZE[0], crop[1] + SIZE[1])
        # The pointer glides on from the last scene only when the view stays where it was.
        if crop != prev_crop:
            prev_pointer = None
        prev_crop = crop
        for label, ms in scene["frames"]:
            fr = take(label)
            screen = read_xwd(results / "frames" / f"{fr['n']}.xwd")
            pointer = fr.get("pointer")
            # The pointer glides from where it was, over the earlier screen.
            if prev_pointer and pointer and prev_pointer != pointer and scene.get("glide", True):
                base = out_screen
                for k in range(1, 7):
                    t = k / 7
                    xy = (prev_pointer[0] + (pointer[0] - prev_pointer[0]) * t, prev_pointer[1] + (pointer[1] - prev_pointer[1]) * t)
                    im = base.copy()
                    draw_pointer(im, (xy[0] - crop[0], xy[1] - crop[1]))
                    out.append(caption(im.crop((0, 0, SIZE[0], SIZE[1])), scene["caption"], str(n)))
                    durations.append(40)
            im = screen.crop(box)
            out_screen = screen.crop(box)
            out_screen = out_screen.crop((0, 0, SIZE[0], SIZE[1]))
            if pointer:
                draw_pointer(im, (pointer[0] - crop[0], pointer[1] - crop[1]), fr.get("click"))
            out.append(caption(im, scene["caption"], str(n)))
            durations.append(ms)
            prev_pointer = pointer
    # One palette for every frame, without dithering: flat UI colours stay flat and frames differ only where the
    # screen changed, which keeps the file small. The UI's saturated colours (buttons, status text, the highlight
    # colours in Zotero's popup) are kept exactly; the rest is a median cut of all frames.
    counts: dict = {}
    for im in out:
        for c, rgb in im.getcolors(maxcolors=1 << 24):
            counts[rgb] = counts.get(rgb, 0) + c
    accents = [rgb for rgb in sorted(counts, key=counts.get, reverse=True) if max(rgb) - min(rgb) >= 60 and counts[rgb] >= 40][:48]
    sample = Image.new("RGB", (out[0].width, out[0].height * len(out)))
    for i, im in enumerate(out):
        sample.paste(im, (0, i * out[0].height))
    rest = sample.quantize(colors=256 - len(accents), method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).getpalette()
    colors = accents + [tuple(rest[i:i + 3]) for i in range(0, 3 * (256 - len(accents)), 3)]
    pal = Image.new("P", (1, 1))
    pal.putpalette([v for rgb in colors for v in rgb])
    frames_p = [im.quantize(palette=pal, dither=Image.Dither.NONE) for im in out]
    OUT.mkdir(parents=True, exist_ok=True)
    dest = OUT / "demo.gif"
    frames_p[0].save(dest, save_all=True, append_images=frames_p[1:], duration=durations, loop=0, optimize=False, disposal=1)
    print(dest, f"{dest.stat().st_size / 1e6:.2f} MB", f"{len(out)} frames", f"{sum(durations) / 1000:.1f} s")


if __name__ == "__main__":
    sys.path.insert(0, str(HERE))
    main()
