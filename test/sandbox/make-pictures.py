#!/usr/bin/env python3
"""Make the two pictures at the top of the README.

  python3 test/sandbox/make-pictures.py                  # docs/readme/steps.png
  python3 test/sandbox/make-pictures.py <run>/results    # and docs/readme/click-to-open.png, from a run

steps.png is drawn: getting a cited paper by hand beside the same with Source Finder. click-to-open.png is made
from an end-to-end run with DEMO=1 and ATLAS_SCALE=2 (frames 2800 x 1800, so the text stays sharp): the citation
in the text being clicked, and the cited paper open in its tab, with an outline, the pointer, an arrow and a label
drawn on. Both are 800 x 500 pages rendered at 2x (1600 x 1000) by Playwright's Chromium, in the system's font
(made on macOS). Needs Playwright for Python and Pillow.
"""
from __future__ import annotations

import importlib.util
import json
import pathlib
import re
import sys
import tempfile

from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = ROOT / "docs" / "readme"

INK, BLUE, MUTED = "#1c1917", "#2f6fdf", "#78716c"
FONT = '-apple-system, "SF Pro Display", "Helvetica Neue", system-ui, sans-serif'

CSS = f"""
*{{box-sizing:border-box;margin:0}}
html,body{{width:800px;height:500px;overflow:hidden}}
body{{font-family:{FONT};color:{INK};position:relative;-webkit-font-smoothing:antialiased;background:#e7eefb}}
.abs{{position:absolute}}
.view{{position:absolute;overflow:hidden;background:#fff}}
.view img{{position:absolute;max-width:none}}
.win{{position:absolute;overflow:hidden;background:#fff;border-radius:12px;border:1px solid rgba(28,25,23,.12);
     box-shadow:0 1px 2px rgba(0,0,0,.08),0 12px 32px rgba(28,25,23,.18)}}
"""


def page(body: str) -> str:
    return f"<!doctype html><html><head><meta charset=utf-8><style>{CSS}</style></head><body>{body}</body></html>"


# ---------------------------------------------------------------------------------------------------------------
# steps.png: six steps by hand, three with Source Finder, in the reader's words.

ICON = {
    "list": '<path d="M5 6h10M5 11h10M5 16h6"/><path d="M18 10v9m-3-3 3 3 3-3"/>',
    "copy": '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
    "search": '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
    "pdf": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 17h4"/>',
    "download": '<path d="M12 4v11m-4-4 4 4 4-4"/><path d="M5 17v3h14v-3"/>',
    "drag": '<path d="M4 8h6l2 2h8v9H4z"/><path d="M12 3v8m-3-3 3 3 3-3"/>',
    "select": '<path d="M4 6h10M4 18h8"/><rect x="3" y="10" width="18" height="4" rx="1" fill="#fff" stroke="none"/>',
    "pdfdown": '<path d="M6 3h8l4 4v14H6z"/><path d="M12 10v6m-3-3 3 3 3-3"/>',
    "link": '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/>'
            '<path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
}

BY_HAND = [("list", "Scroll to the references"), ("copy", "Copy the title"), ("search", "Search for it"),
           ("pdf", "Find a free PDF"), ("download", "Download it"), ("drag", "Drag it into Zotero")]
WITH_IT = [("select", "Select a reference", ""), ("pdfdown", "Get its free PDF", " if there is one"),
           ("link", "Click the citation to open it", "")]


def icon(name: str, x: int, y: int, filled: bool) -> str:
    bg, border, stroke = (BLUE, BLUE, "#fff") if filled else ("#fff", "#d6d3d1", MUTED)
    return (f'<div class="abs" style="left:{x}px;top:{y}px;width:36px;height:36px;border-radius:50%;background:{bg};'
            f'border:1.5px solid {border};display:flex;align-items:center;justify-content:center">'
            f'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="{stroke}" stroke-width="2.1" '
            f'stroke-linecap="round" stroke-linejoin="round">{ICON[name]}</svg></div>')


def steps() -> str:
    y0, dy = 84, 64
    b = ['<div class="abs" style="left:0;top:0;width:360px;height:500px;background:#f4f3f1"></div>',
         f'<div class="abs" style="left:36px;top:40px;font-size:16px;font-weight:700;letter-spacing:.1em;color:{MUTED}">'
         'BY HAND</div>',
         f'<div class="abs" style="left:53px;top:{y0 + 18}px;height:{dy * 5}px;border-left:2px dashed #cfccc8"></div>']
    for i, (ic, text) in enumerate(BY_HAND):
        y = y0 + i * dy
        b.append(icon(ic, 36, y, False))
        b.append(f'<div class="abs" style="left:86px;top:{y + 5}px;font-size:21px;color:#57534e;white-space:nowrap">'
                 f'{text}</div>')
    x0 = 400
    # The plugin's own icon beside the heading (30 px), so the side with three steps reads as Source Finder.
    logo = re.sub(r"<title>.*?</title>", "", (ROOT / "icon.svg").read_text())
    logo = logo.replace('width="96" height="96"', 'width="30" height="30"')
    b.append(f'<div class="abs" style="left:{x0}px;top:32px;width:30px;height:30px;'
             f'filter:drop-shadow(0 2px 6px rgba(28,25,23,.12))">{logo}</div>')
    b.append(f'<div class="abs" style="left:{x0 + 38}px;top:40px;font-size:16px;font-weight:700;letter-spacing:.1em;'
             f'color:{BLUE}">WITH SOURCE FINDER</div>')
    b.append(f'<div class="abs" style="left:{x0 + 17}px;top:{y0 + 18}px;height:{dy * 2}px;border-left:3px solid {BLUE}">'
             '</div>')
    for i, (ic, text, small) in enumerate(WITH_IT):
        y = y0 + i * dy
        b.append(icon(ic, x0, y, True))
        aside = f'<span style="font-weight:400;color:{MUTED};font-size:18px">{small}</span>' if small else ""
        b.append(f'<div class="abs" style="left:{x0 + 52}px;top:{y + 4}px;font-size:22px;font-weight:650;'
                 f'letter-spacing:-.01em;white-space:nowrap">{text}{aside}</div>')
    return page("".join(b))


# ---------------------------------------------------------------------------------------------------------------
# click-to-open.png: from a run's frames. Positions are in the screen's CSS pixels (the 1400 x 900 window).

CITE = (1063, 505, 72, 28)  # [11, 12] in the text, when it's clicked
TAB = (417, 40, 200, 28)  # the cited paper's tab, once it's open


def pointer(x: float, y: float, k: float = 1.6) -> str:
    pts = [(0, 0), (0, 17), (4, 13), (7, 20), (10, 19), (7, 12), (12, 12)]
    poly = " ".join(f"{px * k},{py * k}" for px, py in pts)
    return (f'<svg class="abs" style="left:{x}px;top:{y}px;overflow:visible" width="40" height="40">'
            f'<polygon points="{poly}" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>')


def view(src: str, fx: float, fy: float, scale: float, w: float, h: float, extra: str = "") -> str:
    """The screen from point (fx, fy) on, at a scale, in a w x h window."""
    return (f'<div class="view" style="left:0;top:0;width:{w}px;height:{h}px;{extra}">'
            f'<img src="{src}" style="left:{-fx * scale}px;top:{-fy * scale}px;width:{1400 * scale}px"></div>')


def click_to_open(clicked: str, opened: str) -> str:
    fade = ("-webkit-mask-image:linear-gradient(to right,transparent 0,#000 34px,#000 calc(100% - 34px),"
            "transparent 100%)")
    # The citing paper's line, clicked: top left.
    s1, (w1x, w1y, w1w, w1h) = 1.35, (34, 44, 460, 108)
    fx1, fy1 = 1100 - 250 / s1, 481
    cx, cy = w1x + (CITE[0] - fx1) * s1, w1y + (CITE[1] - fy1) * s1
    cw, ch = CITE[2] * s1, CITE[3] * s1
    # The cited paper, open in its tab: bottom right, running off the edges.
    s2, fx2, fy2, (w2x, w2y, w2w, w2h) = 0.74, 126, 38, (214, 222, 640, 330)
    tx, ty = w2x + (TAB[0] - fx2) * s2, w2y + (TAB[1] - fy2) * s2
    tw, th = TAB[2] * s2, TAB[3] * s2
    px, py = cx + cw - 10, cy + ch - 6
    return page(f"""
    <div class="win" style="left:{w1x}px;top:{w1y}px;width:{w1w}px;height:{w1h}px">{view(clicked, fx1, fy1, s1, w1w, w1h, fade)}</div>
    <div class="abs" style="left:{cx}px;top:{cy}px;width:{cw}px;height:{ch}px;border:3px solid {BLUE};border-radius:8px;
         box-shadow:0 0 0 4px rgba(47,111,223,.18)"></div>
    {pointer(px, py)}
    <div class="win" style="left:{w2x}px;top:{w2y}px;width:{w2w}px;height:{w2h}px">{view(opened, fx2, fy2, s2, w2w, w2h)}</div>
    <div class="abs" style="left:{tx - 4}px;top:{ty - 4}px;width:{tw + 8}px;height:{th + 8}px;border:3px solid {BLUE};
         border-radius:9px"></div>
    <svg class="abs" style="left:0;top:0" width="800" height="500">
      <defs><marker id="h" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4.5" markerHeight="4.5"
        orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{BLUE}"/></marker></defs>
      <path d="M {px + 24} {w1y + w1h + 8} C {px + 110} {w1y + w1h + 40}, {tx + tw + 60} {ty - 80}, {tx + tw / 2 + 30} {ty - 10}"
        fill="none" stroke="{BLUE}" stroke-width="4" stroke-linecap="round" marker-end="url(#h)"/>
    </svg>
    <div class="abs" style="left:{px + 96}px;top:{py + 40}px;font-size:22px;font-weight:650;background:{BLUE};color:#fff;
         padding:6px 16px;border-radius:99px;box-shadow:0 4px 14px rgba(47,111,223,.35);white-space:nowrap">
      Click the citation to open it</div>""")


def frames_png(results: pathlib.Path, tmp: pathlib.Path) -> tuple[str, str]:
    spec = importlib.util.spec_from_file_location("make_demo", HERE / "make-demo.py")
    make_demo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(make_demo)
    frames = {f["label"]: f["n"] for f in json.loads((results / "atlas.json").read_text())["frames"]}
    out = []
    # The frame just before the click: at 2x the reader is still repainting in the click's own frame.
    for label in ("click [12] (pointer)", "[12] cited PDF open"):
        im = make_demo.read_xwd(results / "frames" / f"{frames[label]}.xwd")
        if im.size != (2800, 1800):
            raise SystemExit(f"{label}: the screen is {im.size}, expected 2800 x 1800 (run with ATLAS_SCALE=2)")
        p = tmp / f"{frames[label]}.png"
        im.save(p)
        out.append(p.as_uri())
    return out[0], out[1]


def main() -> None:
    results = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    with tempfile.TemporaryDirectory() as t, sync_playwright() as p:
        tmp = pathlib.Path(t)
        pages = {"steps.png": steps()}
        if results:
            pages["click-to-open.png"] = click_to_open(*frames_png(results, tmp))
        browser = p.chromium.launch()
        try:
            tab = browser.new_page(viewport={"width": 800, "height": 500}, device_scale_factor=2)
            for name, html in pages.items():
                (tmp / "page.html").write_text(html)
                tab.goto((tmp / "page.html").as_uri(), wait_until="load")
                tab.screenshot(path=str(OUT / name))
                print(OUT / name)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
