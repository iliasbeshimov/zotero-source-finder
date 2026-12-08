"""The README animation's scenes, for make-demo.py: which frames the end-to-end driver saved (by label), how long
each shows (ms), the part of the 1400 x 900 screen to show (its top-left corner), and the caption."""

SIZE = (840, 520)

SCENES = [
    {
        "caption": "Select a reference in a PDF",
        "crop": (460, 380),
        "glide": False,
        "frames": [
            ("select [12]: start", 700),
            ("select [12]: drag", 110),
            ("select [12]: drag", 110),
            ("select [12]: drag", 110),
            ("select [12]: drag", 110),
            ("select [12]: drag", 110),
            ("select [12]: panel", 1600),
        ],
    },
    {
        "caption": "Find source searches Crossref first, then other catalogues",
        "crop": (460, 380),
        "frames": [
            ("Find source [12] (pointer)", 500),
            ("Find source [12]", 350),
            ("[12] looking it up", 1100),
        ],
    },
    {
        "caption": "Found in Crossref, with a free PDF via Unpaywall",
        "crop": (460, 380),
        "frames": [
            ("[12] found, free copy", 2800),
            ("Add with PDF [12] (pointer)", 500),
            ("Add with PDF [12]", 350),
        ],
    },
    {
        "caption": "Added with its PDF, and linked to this paper",
        "crop": (460, 380),
        "frames": [
            ("[12] adding", 900),
            ("[12] added", 2600),
        ],
    },
    {
        "caption": "In the text, [12] is now marked as linked",
        "crop": (560, 300),
        "frames": [
            ("[12] citation, marked", 2200),
            ("click [12] (pointer)", 400),
            ("click [12]", 450),
        ],
    },
    {
        "caption": "One click opens the cited paper",
        "crop": (0, 0),
        "frames": [
            ("[12] cited PDF open", 3200),
        ],
    },
]
