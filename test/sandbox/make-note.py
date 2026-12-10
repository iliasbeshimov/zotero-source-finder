"""Writes note.pdf for the end-to-end driver: a one-page note whose only reference, to [29] of the test paper
(Pataky et al., PeerJ 2016), sits under "Further reading", with no reference list for Zotero's reader to find.

    python3 test/sandbox/make-note.py <out.pdf>

The reference's lines start at x = 72 with baselines at y = 400, 386, 372 and 358 (PDF points, from the bottom of a
US Letter page): NOTE_REF in driver/bootstrap.js selects them there. Plain Helvetica, no dependencies.
"""

import sys

TITLE = "Notes on joint-angle statistics"
BODY = [
    "Joint angles recorded over a gait cycle are curves, not single numbers. Testing them one point at a time",
    "inflates false positives, while reducing each curve to its peak throws away most of what was measured.",
    "Statistical parametric mapping treats the whole curve at once, and region-of-interest analyses sit between",
    "the two: a question about part of the cycle can be asked without giving up the rest of the curve.",
    "These notes collect what we used when planning the analyses for the next round of recordings.",
]
HEADING = "Further reading"
REFERENCE = [
    "Pataky TC, Robinson MA, Vanrenterghem J. Region-of-interest analyses of one-dimensional",
    "biomechanical trajectories: bridging 0D and 1D theory, augmenting statistical power.",
    "PeerJ. 2016; 4:e2652. https://doi.org/10.7717/peerj.2652",
    "PMID: 27833816.",
]
REFERENCE_X = 72
REFERENCE_BASELINES = [400, 386, 372, 358]


def esc(s):
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def text(font, size, x, y, s):
    return f"BT /{font} {size} Tf {x} {y} Td ({esc(s)}) Tj ET"


lines = [text("F2", 16, 72, 712, TITLE)]
for i, s in enumerate(BODY):
    lines.append(text("F1", 11, 72, 676 - 15 * i, s))
lines.append(text("F2", 12, 72, 430, HEADING))
for s, y in zip(REFERENCE, REFERENCE_BASELINES):
    lines.append(text("F1", 10, REFERENCE_X, y, s))
stream = "\n".join(lines).encode("latin-1")

objects = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
]
pdf = bytearray(b"%PDF-1.4\n")
offsets = []
for n, body in enumerate(objects, 1):
    offsets.append(len(pdf))
    pdf += b"%d 0 obj\n" % n + body + b"\nendobj\n"
xref = len(pdf)
pdf += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
for o in offsets:
    pdf += b"%010d 00000 n \n" % o
pdf += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref)

with open(sys.argv[1], "wb") as f:
    f.write(pdf)
