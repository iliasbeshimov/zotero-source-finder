#!/bin/sh
# Packs the end-to-end driver with its test paper: [DEMO=1] sh test/sandbox/build-driver.sh <paper.pdf> <out-dir>
# The paper is 10.1371/journal.pone.0262936 (PLOS ONE, CC BY 4.0), from
# https://journals.plos.org/plosone/article/file?id=10.1371/journal.pone.0262936&type=printable
set -eu
here=$(cd "$(dirname "$0")" && pwd)
paper=$1
out=$2
mkdir -p "$out"
tmp=$(mktemp -d)
cp "$here/driver/manifest.json" "$here/driver/bootstrap.js" "$tmp/"
cp "$paper" "$tmp/paper.pdf"
# A note whose one reference Zotero's reader doesn't find as a reference list (make-note.py).
python3 "$here/make-note.py" "$tmp/note.pdf"
# DEMO=1: the driver also saves frames for the README's animation (test/sandbox/make-demo.py).
files="manifest.json bootstrap.js paper.pdf note.pdf"
if [ "${DEMO:-}" = 1 ]; then : > "$tmp/demo"; files="$files demo"; fi
rm -f "$out/driver.xpi"
(cd "$tmp" && zip -q -r "$out/driver.xpi" $files)
rm -rf "$tmp"
echo "$out/driver.xpi"
