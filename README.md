<p align="center"><img src="icon.svg" width="88" height="88" alt=""></p>

<h1 align="center">Source Finder</h1>

<p align="center"><strong>Click a citation in a PDF, get the paper it cites.</strong><br>
A Zotero 10 and 11 plugin: select a reference, or hover a citation, and Source Finder finds the work in Crossref,
Europe PMC, OpenAlex, Semantic Scholar or Open Library, adds it to your library with a free PDF when Unpaywall or arXiv has one,
and links it, so clicking <code>[12]</code> opens it. No free copy? It takes you to the publisher or your library.</p>

<p align="center">
  <a href="https://github.com/iliasbeshimov/zotero-source-finder/releases/latest"><strong>Download</strong></a> ·
  <a href="#install">How to install</a> ·
  <a href="https://zoteroplugins.org/p/zotero-source-finder">Its card on zoteroplugins.org</a>
</p>

<p align="center">
  <a href="https://zoteroplugins.org/p/zotero-source-finder"><img src="https://zoteroplugins.org/badge/zotero-source-finder.svg" alt="Zotero Plugins grade"></a>
  <a href="https://github.com/iliasbeshimov/zotero-source-finder/releases/latest"><img src="docs/badges/release.svg" alt="Release"></a>
  <a href="https://www.zotero.org/download/"><img src="docs/badges/zotero.svg" alt="Works with Zotero 10 and 11"></a>
  <a href="#check-what-you-install"><img src="docs/badges/build.svg" alt="Reproducible build, attested"></a>
  <a href="LICENSE"><img src="docs/badges/license.svg" alt="MIT"></a>
</p>

<p align="center"><img src="docs/readme/steps.png" width="840" alt="Getting a cited paper by hand takes six steps: scroll to the references, copy the title, search for it, find a free PDF, download it, drag it into Zotero. With Source Finder, three: select a reference, get its free PDF if there is one, and click the citation to open it"></p>

<p align="center"><img src="docs/readme/click-to-open.png" width="840" alt="In Zotero, the citation [11, 12] in a paper's text is clicked, and the paper it cites, Are Subject-Specific Musculoskeletal Models Robust to the Uncertainties in Parameter Identification?, is open in its own tab"></p>
<p align="center"><sub>Zotero 10 on Linux, from the end-to-end test (the pointer, outlines and arrow are drawn in).
Step by step, and more <a href="#screenshots">screenshots</a>, below.</sub></p>

## What it does

Select a reference in a PDF open in Zotero (in the reference list, or the citation in the text), or hover a
citation, and Source Finder:

1. checks your library first, without going online: if you have the paper, it opens it;
2. otherwise, when you click **Find source**, reads the DOI the reference prints, the DOI or PubMed link the
   publisher set over it in the PDF ("[CrossRef]", "[PubMed]"), and the DOI the publisher matched to it in the
   reference list it deposited with Crossref; then searches Crossref, Europe PMC, OpenAlex, Semantic Scholar and,
   for a book, Open Library, one after another until one of them has the work for certain, naming each as it goes;
3. adds it with its PDF when there is a legal free copy: one Unpaywall knows of (through Zotero's own lookup), or a
   preprint on arXiv, which it also looks for when Unpaywall has nothing;
4. when nothing is free, takes you to the publisher's page (read it there through your library, or buy it), to your
   library's own lookup if you've set one in Zotero, or for a book to the libraries that hold it; the Zotero
   Connector saves it from there and it is linked as it arrives. Or it adds the paper and asks the publisher for
   the PDF from your computer, which works on a campus network or a library VPN;
5. links it to the paper that cites it (Zotero's Related items), and marks the citation in the PDF: clicking
   `[12]` opens the cited paper.

References already in your library are matched and marked as soon as the PDF opens: by a printed DOI or arXiv
number, an item already related to the paper, or the whole title with the first author and year.

### Every reference in a paper at once

**Find all references** (the Source Finder mark in the reader's toolbar, or a right click on the page) looks up every
reference of the paper the same way, one after another, and lists each in [its window](#its-window) under the paper as
it is done. That includes references Zotero's reader didn't find in the PDF: Source Finder takes them from the
reference list the publisher deposited with Crossref. Nothing is added on its own. Under the paper's title:

- **Add all found** adds every work found that isn't in your library yet, with its PDF where a free copy exists,
  each linked to the paper;
- **Add … not found, as written** makes an item from the reference itself for what no catalogue has (a report, a
  manual, a web page, an old article): its title, authors, year and journal as the publisher deposited them, or as
  the reference prints them. Extra says it was added as written and keeps the reference, so you can tell it from a
  catalogue record;
- "Is this it?" rows show the close records, each with **This one**.

When a PDF it added doesn't look like the work (the title isn't on its first two pages, or it's far shorter than
the pages the reference cites), Source Finder tags the PDF **Source Finder: check this PDF** and says so in its
window. It never deletes or replaces a file. A scanned PDF with no text is left alone.

No AI, and nothing to sign up for. Matching is deterministic: a printed DOI or arXiv number, or the title plus the
first author's surname and year, decides (a letter the PDF's text lost in a long word, as in "infltration", is
forgiven). Anything weaker is shown as "Is this it?" with up to three records, and
nothing is added until you pick one. Two optional [settings](#settings) make the free services answer more: your
email for Crossref, and a free OpenAlex key.

## Its window

**Tools → Source Finder…** opens a window with what it has found for you:

- four numbers: papers added to your library, PDFs it found, papers linked to the paper that cites them, and papers
  opened in one click;
- every reference you looked up, under the paper it's cited in, with what came of it (in your library with its PDF,
  still to get, or not found) and what to do next: open it, add it, Find PDF, Library Lookup, the publisher's page,
  Add as written, Google Scholar, or Report a miss; after **Find all references**, the paper's references in their
  printed order, with Add all found;
- its settings, the same as in Zotero's settings.

<p align="center"><img src="docs/readme/window.png" width="760" alt="Source Finder's window: since Dec 9, 5 references looked up and 3 found; 2 papers added, 1 PDF found, 2 linked, 1 opened in one click; the references grouped under the paper they are cited in, each with its state (in your library with its PDF, in your library with no PDF yet, no free copy found, not found) and buttons such as Open PDF, Find PDF, Publisher page, Search Google Scholar and Report a miss"></p>

The list is kept on this computer only, in a file in Zotero's data folder (`source-finder/history.json`). Share
never includes it, and **Clear list** empties it.

## Where it looks

In this order, each asked only while the ones before it have nothing that fits for certain:

| Question | Where Source Finder looks | What that is |
|---|---|---|
| Do you have it already? | Your Zotero library, on this computer | My Library and your group libraries. Nothing is sent. |
| Which work is it? | The reference itself, in the PDF | The DOI it prints, and the DOI or PubMed ID in the links the publisher set over it ("[CrossRef]", "[PubMed]"). Nothing is sent. |
| | The citing paper's reference list, at [Crossref](https://www.crossref.org) | The list its publisher deposited, with the DOI it matched to each reference: one request per paper. Also completes a reference Zotero's reader cut short. |
| | The citing paper's reference list, at [Semantic Scholar](https://www.semanticscholar.org) | Only when the publisher deposited none (arXiv preprints, many small publishers): the works Semantic Scholar lists, each paired with a reference by its title, never by its place. One request per paper. |
| | The citing paper's reference list, at [OpenAlex](https://openalex.org) | Only when neither the publisher nor Semantic Scholar has one: the works OpenAlex's record of the paper cites, paired the same way. One request per paper, then one per 50 references (these count against OpenAlex's daily allowance, like a search). |
| | The citing paper's DOI, at [Crossref](https://www.crossref.org) | Only for a paper with no DOI in Zotero, to find its reference list: the record with the very same title, first author and year. One request per paper. |
| | [Crossref](https://www.crossref.org) | The registry where publishers record DOIs for journal articles, books, chapters and conference papers. |
| | [Europe PMC](https://europepmc.org) | PubMed and more: life-science papers, with a DOI or without one, and the record behind a PubMed ID. |
| | [OpenAlex](https://openalex.org) | An open catalogue of scholarly works that also covers preprints, arXiv and works without a Crossref DOI. Also asked for DOIs Crossref doesn't hold. |
| | [Semantic Scholar](https://www.semanticscholar.org) | A catalogue of papers that is strong on computer science and conference papers. |
| | [Open Library](https://openlibrary.org) | The Internet Archive's catalogue of books, for a reference that reads like a book. |
| Is there a free PDF? | [Unpaywall](https://unpaywall.org), through Zotero | Unpaywall's index of legal open-access copies, from Zotero's own mirror of it (the lookup behind Zotero's "Find Available PDF"). |
| | [arXiv](https://arxiv.org) | A preprint server: always free. Semantic Scholar's record of the DOI names the preprint, or arXiv's own search finds the same title by the same first author. |
| | [Open Library](https://openlibrary.org) | Books free to read, or to borrow, at the Internet Archive. |
| No free copy? | The publisher's page | Read it there with your library's access, or buy it. |
| | Your library, through Zotero's Library Lookup | Your library's link resolver, if you've chosen your library in Zotero's settings (General → Locate). |
| | [WorldCat](https://search.worldcat.org), for a book | The libraries that hold it. |

The panel says where it is looking as it goes ("Searching OpenAlex…"), and under the result where it came from:
"From Crossref · PDF via Unpaywall", "From Crossref · a preprint: it may differ from the published version", or
"From Crossref · checked Unpaywall, Semantic Scholar and arXiv".

A DOI from a link or from the publisher's list counts only as much as a printed one: the record it names must have
its title in the reference, or Source Finder asks "Is this it?" instead of adding it.

Never used: AI services, Sci-Hub or any other shadow library, and Google Scholar, except when you click **Search
Google Scholar**, which opens it in your browser. Google Scholar has no public API and turns away automated
searches with CAPTCHAs, so Source Finder can't search it for you; it is offered only after the catalogues above
have no answer.

## Screenshots

<p align="center"><img src="docs/readme/demo.gif" width="840" alt="Source Finder in Zotero, in six steps: a reference is selected in a PDF; Find source searches Crossref first, then other catalogues; it is found in Crossref with a free PDF via Unpaywall; Add with PDF adds it and links it to the paper; the citation [12] in the text is marked; one click opens the cited paper in a new tab"></p>
<p align="center"><sub>Zotero 10 on Linux, recorded from the end-to-end test (the pointer is drawn in).</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/readme/panel.png" alt="Source Finder's panel in Zotero's selection popup: the work, Free copy available, From Crossref · PDF via Unpaywall, and Add with PDF"><br><sub>Found in Crossref, with a free PDF via Unpaywall.</sub></td>
<td width="50%"><img src="docs/readme/no-free-copy.png" alt="The panel for a paywalled paper: No free copy found, From Crossref · checked Unpaywall, Semantic Scholar and arXiv, with Open publisher page and Library Lookup"><br><sub>No free copy anywhere: the publisher's page, or your library's own lookup.</sub></td>
</tr>
<tr>
<td><img src="docs/readme/hover-popup.png" alt="Zotero's citation popup on hovering [1], with Source Finder's panel under the reference"><br><sub>Hovering a citation: the panel in Zotero's own citation popup.</sub></td>
<td><img src="docs/readme/linked-citation.png" alt="A citation in the text marked by Source Finder, with a tooltip naming the PDF a click opens"><br><sub>A linked citation: its tooltip names the PDF a click opens.</sub></td>
</tr>
<tr>
<td><img src="docs/readme/limit-note.png" alt="The panel for a reference OpenAlex couldn't be searched for: Not found in Crossref or Semantic Scholar, Not searched: OpenAlex's free searches for today are used up, with Try again, Search Google Scholar and Report a miss, and a note: your network's free searches for today are used up, until 12:08 AM; a free key gives you 1,000 searches a day, with the button Add a free key"><br><sub>OpenAlex's free searches for the day used up: the panel says so, and how to get more. Report a miss opens a GitHub issue, filled in.</sub></td>
<td><img src="docs/readme/settings.png" alt="Source Finder's settings in Zotero: your email for Crossref, a free OpenAlex key with Get a free key and Check, and your library's link resolver"><br><sub>The settings that button opens: an email for Crossref, a free OpenAlex key.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/readme/in-library.png" alt="A reference saved from the browser: marked In library in the reference list, the panel says In your library · linked to this paper, and a notice says it was saved and linked"><br><sub>Saved from the browser with the Zotero Connector: linked as it arrives, and marked in the reference list.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/readme/numbers.png" alt="Your numbers in Source Finder's settings: what it counted on this computer since Dec 8, 2026 (4 references looked up: 3 found, 1 not found; 1 added with a PDF, 2 linked; papers opened 1 time), with the buttons Share these numbers and Start counting again"><br><sub>Your numbers: counted on your computer, never sent unless you press Share, then Send.</sub></td>
</tr>
</table>

## Settings

Optional, in Zotero's **Settings → Source Finder**, or the Settings tab of its window (**Tools → Source Finder…**).
Source Finder works without them; they make the free services answer more.

- **Your email, for Crossref.** Crossref answers requests that carry an email in its faster lane: 3 searches a
  second instead of 1, in a pool of their own. The email goes to Crossref with each search, and nowhere else.
- **A free OpenAlex key.** Without one, OpenAlex allows about 100 searches a day, shared by everyone on your
  network, and turns searches away while it's busy. A free key gives you 1,000 a day of your own. Sign up at
  [openalex.org](https://openalex.org/signup) (free), copy the key from its
  [API key page](https://openalex.org/settings/api-key), and paste it in.
  **Check** shows whether it works and how much of today's allowance is left; it costs nothing. The key goes only
  to OpenAlex, in a request header, never in a web address.
- **Your library**, for Library Lookup: the link resolver chosen in Zotero's own settings (General → Locate). The
  page shows which one, with a button to choose it.
- **Keenable, to search the web as a last resort.** Off unless you turn it on. For a reference no catalogue found,
  Source Finder sends the reference text to [Keenable](https://keenable.ai)'s web search, looks for a DOI, ISBN or
  PubMed ID on the pages it returns, and checks that record like any other: nothing is added on a web page's word.
  Keenable keeps the searches it receives. Without a key it allows 1,000 searches an hour; academics can get
  100,000 a month free with their own key ([keenable.ai/edu](https://keenable.ai/edu)). The key goes only to
  Keenable, in a request header.

Your email and keys are kept in Zotero's settings on this computer. When a service turns a search away, the
panel's note has a button that opens this page at the setting that helps.

## Your numbers

Source Finder never sends anything about how you use it. It counts what it does for you, on this computer only:
references looked up, where each was found, papers added, linked and opened, and services that turned a search
away. **Settings → Source Finder → Your numbers** shows them. No reference, title or DOI is in them.

Two buttons send something, and both go through your browser, where you see all of it first:
- **Share these numbers…** opens [zoteroplugins.org/source-finder/share](https://zoteroplugins.org/source-finder/share)
  with the counts in the part of the address after "#", which browsers don't send. The page lists them and sends
  them only when you press **Send**: the counts, the days they cover, Source Finder's and Zotero's versions, your
  operating system, and whether you've set an email or a key (never the email or the key). No ID: each share holds
  only what's new since the last one, so shares can't be linked. They're kept privately and never published;
  [the server's code](https://github.com/iliasbeshimov/zotero-atlas/tree/main/server) says exactly what it keeps.
- **Report a miss**, on a reference it didn't find or a list without the right one, opens a new GitHub issue filled
  in with the reference as selected, what was searched, and the versions. It's public: edit it and post it, or close
  the tab.

## Install

Zotero 10 and 11.

1. Download `source-finder-<version>.xpi` from the [latest release](https://github.com/iliasbeshimov/zotero-source-finder/releases/latest)
   (in Firefox, right-click the link and choose "Save Link As…").
2. In Zotero, open **Tools → Plugins**, click the gear icon, choose **Install Plugin From File…** and pick the file.

Or find it in [Zotero Atlas](https://zoteroatlas.com), which installs the exact file zoteroplugins.org checked.

Zotero checks this project's releases for updates and installs one only if it matches the SHA-256 in that
release's `updates.json`.

## How it works

- **Selection.** Zotero finds a PDF's reference list and pairs each citation with its references ("[7–9]" →
  7, 8 and 9). A selection that touches a reference-list entry uses the whole entry, however little of it was
  selected; a selection over citations uses the references they point to; otherwise the selected text itself is
  used, when it reads like a reference.
- **The panel** appears in Zotero's selection popup and in its citation popup (on hover). It checks the library
  first, offline, then waits for a click on "Find source".
- **States** of a reference: in your library (Open PDF / Find PDF), free copy available (Add with PDF), free preprint
  on arXiv (Add with PDF), free to read or borrow (a book at Open Library), no free copy (Open publisher page /
  Library Lookup / Find in a library / Add to library), is this it? (pick one), not found (search Google Scholar),
  couldn't search (try again). Under a result, a line names where it came from, or where it looked.
- **Free copies:** a paper on arXiv always has one; for anything else, Unpaywall, through Zotero's mirror of it,
  then a preprint on arXiv: the one Semantic Scholar's record of the DOI names, or one arXiv's search finds with the
  same title and the same first author. A preprint is added as the published paper's record with the preprint's
  PDF ("Submitted Version"), after Zotero has tried the publisher's PDF through your connection.
- **Adding** uses Zotero's own import, into the citing paper's library and collections: an arXiv preprint through
  arXiv's record, anything else by DOI, arXiv ID or ISBN. If the import brings no PDF, Zotero's "Find Available
  PDF" runs, then arXiv's PDF when the work is on arXiv. Source Finder never merges or deletes items.
- **Add to library**, when there is no free copy, is the same import with "Find Available PDF": Zotero asks the
  publisher for the PDF from your computer, so it gets one wherever your network has access (a campus network, a
  library VPN). Zotero does not send these requests through a library proxy; for that, use **Open publisher page**
  or **Library Lookup**.
- **Open publisher page**, **Library Lookup** and **Find in a library** open your browser and watch for 30 minutes
  for the work to arrive (by DOI or title) through the Zotero Connector, and link it when it does.
- **Marks** are drawn over the reader's page, never written into the PDF. A marked citation opens the cited PDF
  when clicked, in place of Zotero's jump to the reference list. Hovering it shows a tooltip naming that PDF;
  Zotero's own citation popup may open too, with the full reference.
- **Where Zotero's reader misses a reference list**, a reference you select there is marked where you selected it
  once it's in your library. Where you selected it is kept on this computer, in a file in Zotero's data folder
  (`source-finder/spots.json`), so the mark is there when you open the PDF again.

## What it contacts, and when

Nothing until the reader clicks a button. Then:

| When | Host | What is sent |
|---|---|---|
| Find source | `api.crossref.org`: the citing paper's record, for the reference list its publisher deposited (once per paper; with none, `api.semanticscholar.org` for its list, then `api.openalex.org`; for a paper with no DOI in Zotero, first a Crossref search for its DOI); then, while nothing fits for certain, `www.ebi.ac.uk` (Europe PMC), `api.openalex.org`, `api.semanticscholar.org`, and `openlibrary.org` for a book | the citing paper's DOI (or, with none, its title and first author); the printed or linked DOI or PubMed ID, or the reference text (Crossref) and the title, as printed and as the paper's list gives it (the others); your email to Crossref and your key to OpenAlex if you set them |
| Find all references | the same, for each reference of the paper in turn | the same |
| Find source, only if you turned Keenable on and nothing else found it | `api.keenable.ai`; then Crossref, OpenAlex, Open Library or Europe PMC for an identifier the results name | the reference text; your Keenable key if you set one |
| Add, for a work with a PubMed ID and no DOI | `eutils.ncbi.nlm.nih.gov`, through Zotero's PubMed translator | the PubMed ID |
| Looking for a free copy | `services.zotero.org` (Zotero's mirror of Unpaywall); then `api.semanticscholar.org` and `export.arxiv.org` | the DOI; the DOI, title and first author |
| Add | the hosts Zotero's translators use: `doi.org`, `data.crosscite.org`, `export.arxiv.org`, the publisher, the free copy's host | the DOI, arXiv ID or ISBN |
| Add, for a paper with a free preprint | `arxiv.org` | the arXiv ID |
| Add (Zotero itself) | `api.zotero.org`: Zotero checks every new item against its list of retracted papers | the first characters of a hash of the item's DOI |
| Check, in the settings | `api.openalex.org` | your key, if you've set one |
| Open publisher page / Library Lookup / Find in a library / Get a free key / Search Google Scholar | the reader's browser: `doi.org`, your library's resolver, `search.worldcat.org`, `openlibrary.org`, `openalex.org` or `scholar.google.com` | the DOI, the title and authors, or the ISBN |
| Report a miss | the reader's browser: `github.com`, a new issue | the reference and what was searched, when you post it |
| Share these numbers | the reader's browser: `zoteroplugins.org`, then `zoteroatlas.com` when you press Send | the counts, after you press Send ([Your numbers](#your-numbers)) |

## When a service says no

The catalogues are free, and each limits how much it answers. What they allow, from their documentation and their
own response headers, and what Source Finder does about it (checked 2026-12-07):

- **Crossref**, without an email: one request at a time, 1 search a second (5 a second for a known DOI). Source
  Finder queues its requests and spaces them to stay under that. With your email in the [settings](#settings),
  3 searches a second in a separate pool; Crossref counts it per address, so use your own.
- **OpenAlex**, without a key: $0.10 of use a day for your whole network (an IPv4 address or an IPv6 /64), reset at
  midnight UTC. Looking up a DOI is free; a title search costs $0.001, so about 100 searches a day. And while its
  search cluster is busy, OpenAlex turns away searches without a key: on 40 harder references (books, theses,
  conference papers) it turned away every search from the 18th on. A free key gives 1,000 searches a day of your
  own, and no busy-time refusals.
- **Semantic Scholar**, without a key: one pool shared by everyone without one, often busy (it was for all 40). It is
  a bonus: when it is busy, the others still answer.
- **Open Library**: 1 request a second. **arXiv**: one request every 3 seconds. Source Finder spaces its requests
  to both.
- **Europe PMC**: no key and no published limit. Source Finder spaces its requests, about 6 a second, and asks it
  before OpenAlex, so OpenAlex's daily searches go further.

When a service refuses, Source Finder skips it for a while instead of waiting, asks the others, and says so. The
exception is a Crossref search turned away for its usual 20 seconds: Source Finder waits that out, since skipping
Crossref often means not finding the reference at all. Otherwise:
- under the result, "Not searched: OpenAlex was busy" (or "is refusing requests", "OpenAlex's free searches for
  today are used up", "didn't answer"), with **Try again**. A refused search is never shown as "not found", and nothing is
  added.
- when the reader can do something about it, a note under the panel says what, with a button that opens the
  setting: "OpenAlex wasn't searched: without a key, it turns searches away when busy. A free key gives you 1,000
  searches a day. **Add a free key…**", or Crossref's faster lane with your email.
- an OpenAlex key that isn't active yet (OpenAlex emails a link) or that OpenAlex doesn't accept is set aside, the
  search goes on without it, and the note says so.

**Unpaywall, through Zotero**, publishes no limit. If it doesn't answer, Source Finder still looks on arXiv, and the
panel says Unpaywall couldn't be checked. **Publishers** sometimes refuse automated downloads ("Add to library"):
the paper is then added without a PDF, and the panel offers the publisher's page.

## Limits

- **Zotero 10 and 11 only.** The citation and reference map is inside Zotero's reader and is not a documented plugin
  interface (Zotero 11 moved it, and 1.3.2 reads it in both places). Source Finder reads it defensively (selected text still works without it), but a Zotero update can
  break the marks and the selection-to-entry matching.
- **Scanned PDFs** without a text layer have no references to find. Zotero detects references on up to 100 pages.
- **Where Zotero's reader misses a reference list**, only the references you select are marked, and its citations
  don't open them: Zotero pairs a citation with its reference, and here it has none. Select one reference at a
  time there; a selection holding several is looked up but not marked. One such paper, an author's manuscript made
  in Word, had two labels in a flow diagram taken for its references and its real list missed.
  **Find all references** still lists such a paper's references when its publisher deposited them with Crossref.
- **Works without a DOI** are added from their Crossref or OpenAlex record. OpenAlex records made from bad OCR can
  carry misspelled names ("Jfirgen Schmidhuber"); one-word names and institutions are dropped, but a misspelling
  is kept.
- **Author–year styles** work for selections; how well Zotero pairs "(Smith, 2010)" with its entry varies by paper.
- **Matching**, measured against the live catalogues:
  - a biomedical paper (PLOS ONE, 34 references): 34 right, none wrong, both with its printed DOIs and with them
    removed;
  - a computer-science paper (arXiv 1706.03762, 40 references, almost no DOIs: preprints, NeurIPS, ICLR, ACL):
    39 found and 1 shown as "Is this it?" with the right work as the only suggestion. Every work found was the
    right one, checked by hand, since there is no answer key. In a second run, OpenAlex did not answer for 2 of
    them, which the panel shows as "Couldn't check" with "Try again". For some, the record found is another form of
    the same work: the published paper for a cited preprint, a technical report (Penn Treebank), or a copy deposited
    on ResearchGate.
  - 40 harder references written in author–year styles (books in English, French, German and Portuguese, theses,
    reports, software, a dataset, conference papers without DOIs, a law): 21 found, 14 "Is this it?", 5 not found
    (a WHO situation report, the GDPR, an IPCC report, *Imagined Communities*, and scikit-learn while OpenAlex and
    Semantic Scholar were busy). Before Semantic Scholar and Open Library were added: 20, 13 and 7. Two of the 21
    were another form of the work: the 1973 report version of Tversky and Kahneman's 1974 *Science* paper, and
    an excerpt of Kuhn's book reprinted in an anthology. Books from Open Library are offered as "Is this it?" more
    often than found, since a book's editions differ in year.
- **Free copies**, measured on the same two papers: "Free copy available" for 18 of the 34 biomedical references and
  34 of the 40 computer-science ones. Most of the rest are paywalled (Elsevier, Taylor & Francis, IEEE). The arXiv
  search finds free preprints Unpaywall doesn't know: "Deep Residual Learning for Image Recognition" (CVPR 2016) and
  "Generative adversarial networks" (Communications of the ACM 2020) among 31 harder references with DOIs.

## Tested in Zotero, and not yet

The end-to-end test below runs in Zotero 10.0.3, 10.0.10 and 11.0 and covers:
- selecting a reference-list entry, and selecting citations in the text
- "Find source", then "Add with PDF"
- "Open publisher page", then a save arriving and being linked
- the marks
- clicking a mark: the PDF opens, and Zotero does not also jump to the reference list
- the hover popup, on linked and unlinked citations
- lookups without a DOI (by title and arXiv number) and adding a work that has none
- an arXiv preprint counted as a free copy and added with its PDF
- a reference that prints only an arXiv number, matched in the library offline
- "Add to library" offered when there is no free copy (not clicked: the test has no library access), and "Library
  Lookup" with a library's link resolver set, asking it by DOI
- a paywalled paper's free preprint found on arXiv, and added with the published record and the preprint's PDF
- a book without a DOI offered from Open Library with its ISBN, and added by it
- OpenAlex turning searches away (faked): the panel says "not found" and that OpenAlex wasn't searched, offers
  "Try again" and "Search Google Scholar", its note's button opens the settings at the key, the key field is
  Zotero's own setting, and **Check** says when OpenAlex doesn't accept a key and shows today's allowance
- OpenAlex's free searches for the day used up (faked, as OpenAlex documents it: no budget left, and when it
  resets): the panel says so, and its note says until when and offers the key
- "Report a miss" on a reference not found: a new GitHub issue filled in with the reference and what was searched
- the counts kept on this computer, "Your numbers" in the settings, and "Share these numbers": the page's address
  holds the counts after "#" only, never the email or the key, and a second share right away has nothing new
- a PDF in which Zotero's reader finds no reference list: a reference selected there is found in the library and
  marked where it was selected, still beside it after zooming in, and marked again when the PDF is opened again and
  after Source Finder restarts

Not yet run in Zotero:
- the "Is this it?" choice
- the Google Scholar search, clicked
- the menu for a citation linked to several works
- a PDF with no parent item
- group libraries
- Windows and macOS (the test runs on Linux)

## Check what you install

All the plugin's code is in `bootstrap.js` and [content/](content/), with `manifest.json`, `prefs.xhtml` (the
settings page) and `icon.svg`. The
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
python3 badges.py            # the README badges in docs/badges, after a version change
node test/live-check.js refs.json [contact-email]   # accuracy against the live catalogues
```

`refs.json` holds `{ "entries": [{ "index", "text" }], "truth": { "<index>": "<doi>" } }`.

The end-to-end test drives a real Zotero 10 or 11 in a throwaway container: it opens a paper, selects references with
the mouse, clicks the panel's buttons and the marks, and takes screenshots. The container is the plugin sandbox
of [zoteroplugins.org](https://github.com/iliasbeshimov/zoteroplugins.org) (see its `sandbox/README.md`).

```sh
sh test/sandbox/build-driver.sh <pone.0262936.pdf> "$PWD/test/sandbox/build"
# then, from the zoteroplugins.org checkout:
EXTRA_DIR=<this folder>/test/sandbox/build SLOT=61 ATLAS_TIMEOUT=600 \
  sandbox/run.sh atlas 10.0.3 <this folder>/dist/source-finder-<version>.xpi
```

The pictures come from the same test. Build the driver with `DEMO=1` and it also saves the screen at each step;
then `python3 test/sandbox/make-demo.py <run>/results` (Pillow) writes the animation, `docs/readme/demo.gif`, from the
scenes in [test/sandbox/storyboard.py](test/sandbox/storyboard.py), and the screenshots are crops of that run's
pictures. The two pictures at the top are made by `python3 test/sandbox/make-pictures.py <run>/results` (Playwright
and Pillow): it draws `docs/readme/steps.png`, and makes `docs/readme/click-to-open.png` from a run at twice the
resolution (`ATLAS_SCALE=2` before `sandbox/run.sh`).

## Test paper

The end-to-end test and the live check use Akhundov R, Saxby DJ, Diamond LE, Edwards S, Clausen P, Dooley K,
Blyton S, Snodgrass SJ, "Is subject-specific musculoskeletal modelling worth the extra effort or is generic
modelling worth the shortcut?", PLOS ONE (2022), https://doi.org/10.1371/journal.pone.0262936, published under
CC BY 4.0. The PDF is not stored in this repository. The animation and the second picture at the top also show the first page of the paper it adds:
Valente G, Pitto L, Testi D, Seth A, Delp SL, Stagni R, Viceconti M, Taddei F, "Are subject-specific musculoskeletal
models robust to the uncertainties in parameter identification?", PLOS ONE (2014),
https://doi.org/10.1371/journal.pone.0112625, CC BY 4.0.

## Who makes it

Source Finder is made by the people who run [zoteroplugins.org](https://zoteroplugins.org), the catalogue that
checks and grades every Zotero plugin. It is graded there by the same pipeline and rules as every other plugin,
and nothing on its card is edited by hand.

## License

[MIT](LICENSE)
