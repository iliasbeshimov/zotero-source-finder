<p align="center"><img src="icon.svg" width="88" height="88" alt=""></p>

<h1 align="center">Source Finder</h1>

<p align="center"><strong>Click a citation in a PDF, get the paper it cites.</strong><br>
A Zotero 10 plugin: select a reference, or hover a citation, and Source Finder finds the work, adds it to your
library with a free PDF when there is one, and links it, so clicking <code>[12]</code> opens it.</p>

<p align="center">
  <a href="https://github.com/iliasbeshimov/zotero-source-finder/releases/latest"><strong>Download</strong></a> ·
  <a href="#install">How to install</a> ·
  <a href="https://zoteroplugins.org/p/zotero-source-finder">Its card on zoteroplugins.org</a>
</p>

<p align="center">
  <a href="https://zoteroplugins.org/p/zotero-source-finder"><img src="https://zoteroplugins.org/badge/zotero-source-finder.svg" alt="Zotero Plugins grade"></a>
  <a href="https://github.com/iliasbeshimov/zotero-source-finder/releases/latest"><img src="https://img.shields.io/github/v/release/iliasbeshimov/zotero-source-finder?label=release&color=2f6fdf" alt="Release"></a>
  <a href="https://www.zotero.org/download/"><img src="https://img.shields.io/badge/Zotero-10-cc2936" alt="Works with Zotero 10"></a>
  <a href="#check-what-you-install"><img src="https://img.shields.io/badge/build-reproducible%2C%20attested-5b3fc4" alt="Reproducible build, attested"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/iliasbeshimov/zotero-source-finder?color=777" alt="MIT"></a>
</p>

<p align="center"><img src="docs/readme/panel.png" width="580" alt="A reference selected in a PDF in Zotero, with Source Finder's panel in the selection popup: the work it cites, Free copy available, and Add with PDF"></p>
<p align="center"><img src="docs/readme/linked-citation.png" width="640" alt="A citation in the text marked by Source Finder, with a tooltip naming the PDF it opens"></p>
<p align="center"><sub>Zotero 10 on Linux, in the end-to-end test: a reference selected, and later a citation linked to the paper
it cites.</sub></p>

## What it does

Select a reference in a PDF open in Zotero (in the reference list, or the citation in the text), or hover a
citation, and Source Finder:

1. checks your library first, without going online: if you have the paper, it opens it;
2. otherwise finds the work it cites (Crossref, then OpenAlex) when you click **Find source**;
3. adds it with its PDF when a free copy exists (Zotero's open-access lookup, or arXiv);
4. otherwise opens it in your browser, where the Zotero Connector saves it with your library's access, or adds it
   and asks the publisher for the PDF from your computer, which works on a campus network or a library VPN;
5. links it to the paper that cites it (Zotero's Related items), and marks the citation in the PDF: clicking
   `[12]` opens the cited paper.

References already in your library are matched and marked as soon as the PDF opens: by a printed DOI or arXiv
number, an item already related to the paper, or the whole title with the first author and year.

No AI and no API key. Matching is deterministic: a printed DOI or arXiv number, or the title plus the first
author's surname and year, decides. Anything weaker is shown as "Is this it?" with up to three records, and
nothing is added until you pick one.

## Install

Zotero 10 only.

1. Download `source-finder-<version>.xpi` from the [latest release](https://github.com/iliasbeshimov/zotero-source-finder/releases/latest)
   (in Firefox, right-click the link and choose "Save Link As…").
2. In Zotero, open **Tools → Plugins**, click the gear icon, choose **Install Plugin From File…** and pick the file.

Or find it in [Zotero Atlas](https://zoteroatlas.com), which installs the exact file zoteroplugins.org checked.

Zotero checks this project's releases for updates and installs one only if it matches the SHA-256 in that
release's `updates.json`.

## How it works

- **Selection.** Zotero 10 finds a PDF's reference list and pairs each citation with its references ("[7–9]" →
  7, 8 and 9). A selection that touches a reference-list entry uses the whole entry, however little of it was
  selected; a selection over citations uses the references they point to; otherwise the selected text itself is
  used, when it reads like a reference.
- **The panel** appears in Zotero's selection popup and in its citation popup (on hover). It checks the library
  first, offline, then waits for a click on "Find source".
- **States** of a reference: in your library (Open PDF / Find PDF), free copy available (Add with PDF), no free copy
  (Open in browser / Add, try my access / Add without PDF), is this it? (pick one), not found (search Google
  Scholar), couldn't check (try again).
- **Free copies:** a paper on arXiv always has one; for anything else, Zotero's own open-access lookup decides.
- **Adding** uses Zotero's own import, into the citing paper's library and collections: an arXiv preprint through
  arXiv's record, anything else by DOI, arXiv ID or ISBN. If the import brings no PDF, Zotero's "Find Available
  PDF" runs, then arXiv's PDF when the work is on arXiv. Source Finder never merges or deletes items.
- **Add, try my access** is the same import with "Find Available PDF": Zotero asks the publisher for the PDF from
  your computer, so it gets one wherever your network has access (a campus network, a library VPN). Zotero does not
  send these requests through a library proxy; for that, use **Open in browser**.
- **Open in browser** watches for 30 minutes for the work to arrive (by DOI or title) and links it when it does.
- **Marks** are drawn over the reader's page, never written into the PDF. A marked citation opens the cited PDF
  when clicked, in place of Zotero's jump to the reference list. Hovering it shows a tooltip naming that PDF, in
  place of Zotero's reference popup.

## What it contacts, and when

Nothing until the reader clicks a button. Then:

| When | Host | What is sent |
|---|---|---|
| Find source | `api.crossref.org`, then `api.openalex.org` if needed | the printed DOI, or the reference text |
| Checking for a free copy | `services.zotero.org` (Zotero's own open-access lookup) | the DOI |
| Add | the hosts Zotero's translators use: `doi.org`, `data.crosscite.org`, `export.arxiv.org`, the publisher, the free copy's host | the DOI, arXiv ID or ISBN |
| Add, for a paper on arXiv with no PDF yet | `arxiv.org` | the arXiv ID |
| Add (Zotero itself) | `api.zotero.org`: Zotero checks every new item against its list of retracted papers | the first characters of a hash of the item's DOI |
| Open in browser / Search Google Scholar | the reader's browser: `doi.org` or `scholar.google.com` | the DOI, or the title |

Crossref asks automated clients for a contact address. Set one in Zotero's Config Editor as
`extensions.source-finder.contactEmail` to use Crossref's faster pool; without it, requests are anonymous.

## Limits

- **Zotero 10 only.** The citation and reference map is inside Zotero's reader and is not a documented plugin
  interface. Source Finder reads it defensively (selected text still works without it), but a Zotero update can
  break the marks and the selection-to-entry matching.
- **Scanned PDFs** without a text layer have no references to find. Zotero detects references on up to 100 pages.
- **Works without a DOI** are added from their Crossref or OpenAlex record. OpenAlex records made from bad OCR can
  carry misspelled names ("Jfirgen Schmidhuber"); one-word names and institutions are dropped, but a misspelling
  is kept.
- **Author–year styles** work for selections; how well Zotero pairs "(Smith, 2010)" with its entry varies by paper.
- **Free copies**, measured on the same two papers: "Free copy available" for 18 of the 34 biomedical references and
  34 of the 40 computer-science ones. Most of the rest are paywalled (Elsevier, Taylor & Francis, IEEE).
- **Matching** has been measured on two papers, against live Crossref and OpenAlex:
  - a biomedical paper (PLOS ONE, 34 references): 34 right, none wrong, both with its printed DOIs and with them
    removed;
  - a computer-science paper (arXiv 1706.03762, 40 references, almost no DOIs: preprints, NeurIPS, ICLR, ACL):
    39 found and 1 shown as "Is this it?" with the right work as the only suggestion. Every work found was the
    right one, checked by hand, since there is no answer key. In a second run, OpenAlex did not answer for 2 of
    them, which the panel shows as "Couldn't check" with "Try again". For some, the record found is another form of
    the same work: the published paper for a cited preprint, a technical report (Penn Treebank), or a copy deposited
    on ResearchGate.

  Humanities papers, with books, chapters and author–year references, are not yet measured.

## Tested in Zotero, and not yet

The end-to-end test below runs in Zotero 10.0.3 and covers:
- selecting a reference-list entry, and selecting citations in the text
- "Find source", then "Add with PDF"
- "Open in browser", then a save arriving and being linked
- the marks
- clicking a mark: the PDF opens, and Zotero does not also jump to the reference list
- the hover popup, on linked and unlinked citations
- lookups without a DOI (by title and arXiv number) and adding a work that has none
- an arXiv preprint counted as a free copy and added with its PDF
- a reference that prints only an arXiv number, matched in the library offline
- "Add, try my access" offered when there is no free copy (not clicked: the test has no library access)

Not yet run in Zotero:
- the "Is this it?" choice
- "not found", leading to the Google Scholar search
- the menu for a citation linked to several works
- a PDF with no parent item
- group libraries
- selecting text that Zotero did not recognise as a reference
- zooming after the marks are drawn
- Windows and macOS (the test runs on Linux)

## Check what you install

All the plugin's code is in `bootstrap.js` and [content/](content/), with `manifest.json` and `icon.svg`. The
plugin file is those files zipped as they are, with nothing compiled or bundled:

- **Unzip it and compare** (rename the `.xpi` to `.zip` if your computer won't open it): the files are exactly the
  ones in this repository at that release's tag.
- **Rebuild it:** `python3 build.py` on the tagged commit makes a byte-identical file on any system. Compare its
  SHA-256 with the downloaded file's (`shasum -a 256 <file>` on a Mac or Linux, `Get-FileHash <file>` in Windows
  PowerShell).
- **Check where it was built:** each release's files are built by [the release workflow](.github/workflows/release.yml)
  from the tagged commit and come with GitHub's build attestation:
  `gh attestation verify <file> --repo iliasbeshimov/zotero-source-finder`.

## Build and test

```sh
npm test                     # unit tests for the matching rules (Node 20+)
python3 build.py             # dist/source-finder-<version>.xpi and dist/updates.json
node test/live-check.js refs.json [contact-email]   # accuracy against live Crossref and OpenAlex
```

`refs.json` holds `{ "entries": [{ "index", "text" }], "truth": { "<index>": "<doi>" } }`.

The end-to-end test drives a real Zotero 10 in a throwaway container: it opens a paper, selects references with
the mouse, clicks the panel's buttons and the marks, and takes screenshots. The container is the plugin sandbox
of [zoteroplugins.org](https://github.com/iliasbeshimov/zoteroplugins.org) (see its `sandbox/README.md`).

```sh
sh test/sandbox/build-driver.sh <pone.0262936.pdf> "$PWD/test/sandbox/build"
# then, from the zoteroplugins.org checkout:
EXTRA_DIR=<this folder>/test/sandbox/build SLOT=61 ATLAS_TIMEOUT=600 \
  sandbox/run.sh atlas 10.0.3 <this folder>/dist/source-finder-<version>.xpi
```

## Test paper

The end-to-end test and the live check use Akhundov R, Saxby DJ, Diamond LE, Edwards S, Clausen P, Dooley K,
Blyton S, Snodgrass SJ, "Is subject-specific musculoskeletal modelling worth the extra effort or is generic
modelling worth the shortcut?", PLOS ONE (2022), https://doi.org/10.1371/journal.pone.0262936, published under
CC BY 4.0. The PDF is not stored in this repository.

## Who makes it

Source Finder is made by the people who run [zoteroplugins.org](https://zoteroplugins.org), the catalogue that
checks and grades every Zotero plugin. It is graded there by the same pipeline and rules as every other plugin,
and nothing on its card is edited by hand.

## License

[MIT](LICENSE)
