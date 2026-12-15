// What the reader can do with a found source: open it, add it (with its PDF when a free copy exists), get it
// through their own browser (the publisher's page, their library's link resolver, a library catalogue), and link it
// to the paper that cites it. Everything goes through Zotero's own functions: Add Item by Identifier, Find Full
// Text, Zotero's open-access lookup, Library Lookup's resolver, Related items.
(function (root) {
  "use strict";
  const M = root.SFMatch;
  const Zotero = root.Zotero;

  const CROSSREF_TO_ZOTERO = {
    "journal-article": "journalArticle",
    article: "journalArticle",
    book: "book",
    "edited-book": "book",
    monograph: "book",
    "book-chapter": "bookSection",
    "proceedings-article": "conferencePaper",
    "posted-content": "preprint",
    preprint: "preprint",
    report: "report",
    dissertation: "thesis",
  };

  const BOOK = new Set(["book", "edited-book", "monograph", "reference-book"]);

  // The tag on a PDF Source Finder saved whose first pages don't read as the work (pdfFits in match.js): kept, never
  // removed, for the reader to check. It shows in Zotero's tag selector.
  const DOUBT_TAG = "Source Finder: check this PDF";

  function createActions({ library, lookup, log }) {
    const freeCache = new Map();
    const watches = [];

    /**
     * A free copy of a work, and where it is:
     *   { free: true, via: "arXiv", arxiv, found }     on arXiv: the record names it, or Semantic Scholar or arXiv's
     *                                                  own search finds it (`found`); a preprint, then
     *   { free: true, via: "Unpaywall" }               Zotero's open-access lookup (its mirror of Unpaywall) knows one
     *   { free: true, via: "Internet Archive" }        a book free to read online (Open Library)
     *   { free: false }                                none found; { free: null }: nothing could be asked
     * with `checked` (the services that answered) and `skipped` (those that refused or didn't answer).
     */
    async function freeCopy(work, { onStep } = {}) {
      const key = work?.doi || `${M.normalize(work?.title || "")}|${M.normalize(work?.authors?.[0]?.family || "")}`;
      if (freeCache.has(key)) return freeCache.get(key);
      const step = (service) => {
        try {
          onStep?.(service);
        } catch {}
      };
      const checked = [];
      const skipped = [];
      const done = (r) => {
        // Only a sure answer is kept: a service that refused may answer next time.
        if (!skipped.length) freeCache.set(key, r);
        return r;
      };
      const arxiv = M.arxivOf(work);
      if (arxiv) return { free: true, via: "arXiv", arxiv, checked, skipped };
      if (work?.ebook === "public" && work.openLibrary) return { free: true, via: "Internet Archive", checked, skipped };
      if (work?.doi) {
        step("Unpaywall");
        try {
          const found = (await Zotero.Utilities.Internal.getOpenAccessPDFURLs(work.doi)).length > 0;
          checked.push("Unpaywall");
          if (found) return done({ free: true, via: "Unpaywall", checked, skipped });
        } catch (e) {
          log(`open-access lookup failed: ${e}`);
          skipped.push({ service: "Unpaywall", why: "down", until: null });
        }
      }
      // A preprint on arXiv, for anything but a book.
      if (lookup && work?.title && !BOOK.has(work.type)) {
        const p = await lookup.preprintOf(work, { onStep });
        checked.push(...p.checked);
        skipped.push(...p.skipped);
        if (p.arxiv) return done({ free: true, via: "arXiv", arxiv: p.arxiv, found: p.via, checked, skipped });
      }
      return done({ free: checked.length ? false : null, checked, skipped });
    }

    /** The work's page at its publisher (its DOI), or null. */
    const publisherURL = (work) => (work?.doi ? `https://doi.org/${work.doi}` : null);

    /**
     * The work at the reader's library, through the link resolver set in Zotero's settings (General → Locate, the
     * one Library Lookup uses), or null when none is set.
     */
    function libraryURL(work) {
      const base = Zotero.Prefs.get("openURL.resolver");
      if (!base || !work) return null;
      const book = BOOK.has(work.type) || (!work.doi && !!work.isbn);
      const json = {
        itemType: book ? "book" : CROSSREF_TO_ZOTERO[work.type] || "journalArticle",
        title: work.title || "",
        creators: (work.authors || []).filter((a) => a.family).map((a) => ({ creatorType: "author", lastName: a.family, firstName: a.given || "" })),
        date: work.year ? String(work.year) : "",
        DOI: work.doi || "",
        ISBN: work.isbn || "",
        ...(book ? {} : { publicationTitle: work.container || "" }),
      };
      let co = null;
      try {
        co = Zotero.OpenURL.createContextObject(json, "1.0");
      } catch (e) {
        log(`OpenURL failed: ${e}`);
      }
      if (!co) return null;
      // As Zotero's own Library Lookup joins them.
      const join = base.endsWith("?") ? "" : base.includes("login?url=") ? "?" : base.includes("?") ? "&" : "?";
      return base + join + co;
    }

    /** A book in library catalogues worldwide (WorldCat): by its ISBN, else its title and author. */
    function catalogueURL(work) {
      const q = work?.isbn ? `bn:${work.isbn}` : [work?.title, work?.authors?.[0]?.family].filter(Boolean).join(" ");
      return `https://search.worldcat.org/search?q=${encodeURIComponent(q)}`;
    }

    /** The book's page at Open Library (read or borrow it there), or null. */
    const openLibraryURL = (work) => (work?.openLibrary ? `https://openlibrary.org${work.openLibrary}` : null);

    /**
     * The PDF from arXiv, through Zotero's own download (it checks the file is a PDF and names it the way the
     * reader's settings say). Zotero's open-access lookup has no copy for arXiv's own DOIs, and a published
     * version's DOI may lead to a paywall when its preprint is free.
     */
    async function arxivPDF(item, arxiv) {
      if (!arxiv) return null;
      try {
        return (
          (await Zotero.Attachments.addFileFromURLs(item, [
            { url: `https://arxiv.org/pdf/${arxiv}`, pageURL: `https://arxiv.org/abs/${arxiv}`, articleVersion: "submittedVersion", accessMethod: "arxiv" },
          ])) || null
        );
      } catch (e) {
        log(`arXiv PDF failed for ${arxiv}: ${e}`);
        return null;
      }
    }

    /**
     * Whether a PDF Source Finder just saved reads as the work: its first two pages, from Zotero's own text extraction,
     * hold the title, and it isn't much shorter than the item's page range. One that doesn't is tagged DOUBT_TAG.
     * True when it is doubted; false when it fits or can't be told (a scan with no text layer).
     */
    async function doubtPDF(item, file) {
      if (!file || !item || file.attachmentContentType !== "application/pdf") return false;
      try {
        const { text, totalPages } = (await Zotero.PDFWorker.getFullText(file.id, 2)) || {};
        const pages = item.getField("pages") || "";
        const { fits, why } = M.pdfFits({ text: text || "", totalPages: Number.isInteger(totalPages) ? totalPages : null }, { title: item.getField("title"), pages });
        if (fits !== false) return false;
        log(`PDF may not be the work (${why}): ${item.getField("title")}`);
        file.addTag(DOUBT_TAG);
        await file.saveTx();
        return true;
      } catch (e) {
        log(`PDF check failed: ${e}`);
        return false;
      }
    }

    /** Whether a file carries the tag of a PDF Source Finder doubted. */
    const doubted = (file) => !!file?.getTags?.().some((t) => t.tag === DOUBT_TAG);

    /** The item's best file (a PDF first), or null. */
    async function bestFile(itemID) {
      const item = Zotero.Items.get(itemID);
      if (!item || !item.isRegularItem()) return null;
      return (await item.getBestAttachment()) || null;
    }

    async function open(attachmentID) {
      await Zotero.Reader.open(attachmentID, null, { openInBackground: false });
    }

    /** Relate the citing paper and the cited item both ways. Zotero relates items only within one library. */
    async function link(citing, itemID) {
      const cited = Zotero.Items.get(itemID);
      if (!citing || !cited || citing.id === cited.id || citing.libraryID !== cited.libraryID) return false;
      if (!Zotero.Libraries.get(citing.libraryID).editable) return false;
      if (citing.relatedItems.includes(cited.key)) return true;
      citing.addRelatedItem(cited);
      cited.addRelatedItem(citing);
      await Zotero.DB.executeTransaction(async () => {
        await citing.save();
        await cited.save();
      });
      return true;
    }

    /** Where a new item goes: the citing paper's library and collections, when that library can be written to. */
    function target(citing) {
      const lib = citing && Zotero.Libraries.get(citing.libraryID);
      if (lib && lib.editable) return { libraryID: citing.libraryID, collections: citing.getCollections() };
      return { libraryID: Zotero.Libraries.userLibraryID, collections: [] };
    }

    async function fromMetadata(work, libraryID, collections) {
      const type = CROSSREF_TO_ZOTERO[work.type] || "journalArticle";
      const item = new Zotero.Item(type);
      item.libraryID = libraryID;
      const set = (name, value) => {
        if (!value) return;
        try {
          item.setField(name, String(value));
        } catch {}
      };
      set("title", work.title);
      set("date", work.year);
      set("publicationTitle", work.container);
      set("DOI", work.doi);
      set("url", work.url);
      // Where the record came from, as Zotero's own translators say it ("Crossref", "Europe PMC").
      set("libraryCatalog", work.source);
      if (work.pmid) set("extra", `PMID: ${work.pmid}`);
      item.setCreators(
        (work.authors || [])
          .filter((a) => a.family)
          .slice(0, 30)
          .map((a) => (a.org ? { name: a.family, creatorType: "author" } : { lastName: a.family, firstName: a.given || "", creatorType: "author" })),
      );
      if (collections.length) item.setCollections(collections);
      await item.saveTx();
      return item;
    }

    const WRITTEN_TYPES = { "journal-article": "journalArticle", book: "book", document: "document" };

    /**
     * "Add as written": an item made from the reference as it reads (match.js writtenWork) when no catalogue has the
     * work: a report, a manual, a web page, an old article. Extra says so and keeps the reference, so it can be told
     * from a catalogue record and checked. Linked to the paper that cites it.
     */
    async function addAsWritten(work, citing) {
      const { libraryID, collections } = target(citing);
      library.invalidate();
      const have = (await library.findWork(work, libraryID)).find((r) => r.libraryID === libraryID);
      let item = have ? Zotero.Items.get(have.id) : null;
      const created = !item;
      if (!item) {
        item = new Zotero.Item(WRITTEN_TYPES[work.type] || "document");
        item.libraryID = libraryID;
        const set = (name, value) => {
          if (!value) return;
          try {
            item.setField(name, String(value));
          } catch {}
        };
        set("title", work.title);
        set("date", work.year);
        set("publicationTitle", work.container);
        set("volume", work.volume);
        set("pages", work.pages);
        set("ISBN", work.isbn);
        set("url", work.url);
        set("extra", `Added by Source Finder as the reference reads: no catalogue had it.\n${work.text || ""}`.trim());
        item.setCreators(
          (work.authors || [])
            .filter((a) => a.family)
            .slice(0, 30)
            .map((a) => (a.org ? { name: a.family, creatorType: "author" } : { lastName: a.family, firstName: a.given || "", creatorType: "author" })),
        );
        if (collections.length) item.setCollections(collections);
        await item.saveTx();
      }
      const linked = await link(citing, item.id).catch((e) => {
        log(`linking failed: ${e}`);
        return false;
      });
      library.invalidate();
      return { item, created, linked };
    }

    // How long adding waits for the PDF. A slow or failing server (a repository timing out again and again) would
    // otherwise hold the row for many minutes. The download goes on, and the PDF lands on the item when it comes.
    const PDF_WAIT = 90 * 1000;

    /**
     * Add a work to the library the way Add Item by Identifier does (which also saves a free PDF when Zotero's
     * "download associated files" setting is on, the default), then Find Full Text if no file came, then link it.
     * `pending`: the item is in, its PDF still on its way after PDF_WAIT.
     */
    async function add(work, citing, { pdf = true } = {}) {
      const { libraryID, collections } = target(citing);
      library.invalidate();
      const have = (await library.findWork(work, libraryID)).find((r) => r.libraryID === libraryID);
      const created = !have;
      const arxiv = M.arxivOf(work);
      const job = (async () => {
        let item = have ? Zotero.Items.get(have.id) : null;
        if (!item) {
          // An arXiv preprint through arXiv's own record first (Zotero's arXiv import brings the PDF), then its DOI;
          // without one, its PubMed ID, arXiv number or ISBN.
          const preprint = M.arxivOfDOI(work.doi);
          const identifiers = [
            preprint && { arXiv: preprint },
            work.doi && { DOI: work.doi },
            !work.doi && work.pmid && { PMID: String(work.pmid) },
            !work.doi && arxiv && { arXiv: arxiv },
            !work.doi && !arxiv && work.isbn && { ISBN: work.isbn },
          ].filter(Boolean);
          for (const identifier of identifiers) {
            try {
              const t = new Zotero.Translate.Search();
              t.setIdentifier(identifier);
              t.setTranslator(await t.getTranslators());
              const items = await t.translate({ libraryID, collections: collections.length ? collections : false, saveAttachments: pdf });
              item = items[0] || null;
            } catch (e) {
              log(`identifier lookup failed for ${JSON.stringify(identifier)}: ${e}`);
            }
            if (item) break;
          }
          if (!item) item = await fromMetadata(work, libraryID, collections);
          // A record its publisher deposited without a title: Zotero's import writes "[No title found]". The title
          // Source Finder matched the reference to (from Europe PMC, OpenAlex) goes in its place.
          else if (M.placeholderTitle(item.getField("title")) && work.title && !M.placeholderTitle(work.title)) {
            item.setField("title", work.title);
            await item.saveTx();
          }
        }
        const had = await bestFile(item.id);
        let file = had;
        if (!file && pdf) {
          try {
            file = (await Zotero.Attachments.addAvailableFile(item)) || null;
          } catch (e) {
            log(`Find Full Text failed: ${e}`);
          }
        }
        if (!file && pdf) file = await arxivPDF(item, arxiv);
        // Only a PDF this add saved is checked (with a new item, or on one the reader had without a file): a file the
        // reader already had is theirs.
        const doubt = file && (created || !had) ? await doubtPDF(item, file) : doubted(file);
        return { item, file, doubt };
      })();
      let got = await Promise.race([job, Zotero.Promise.delay(PDF_WAIT).then(() => null)]);
      let pending = false;
      if (!got) {
        // Still going: the record is saved before its PDF is fetched, so it is in the library by now.
        library.invalidate();
        const hit = (await library.findWork(work, libraryID).catch(() => [])).find((r) => r.libraryID === libraryID);
        if (hit) {
          got = { item: Zotero.Items.get(hit.id), file: null, doubt: false };
          pending = true;
          job.then(
            () => library.invalidate(),
            (e) => log(`add finished with an error: ${e}`),
          );
        } else got = await job;
      }
      const { item, file, doubt } = got;
      // The item is in the library by now: a failed link must not report the add as failed.
      const linked = await link(citing, item.id).catch((e) => {
        log(`linking failed: ${e}`);
        return false;
      });
      library.invalidate();
      return { item, file, created, linked, pending, doubt: !!doubt };
    }

    async function findPDF(itemID) {
      const item = Zotero.Items.get(itemID);
      if (!item) return null;
      let file = null;
      try {
        file = (await Zotero.Attachments.addAvailableFile(item)) || null;
      } catch (e) {
        log(`Find Full Text failed: ${e}`);
      }
      file = file || (await arxivPDF(item, library.recordOf(item).arxiv));
      if (file) await doubtPDF(item, file);
      return file;
    }

    function browserURL(work, entryText) {
      if (work?.doi) return `https://doi.org/${work.doi}`;
      const q = work?.title || M.titleGuess(entryText) || M.stripLabel(entryText).slice(0, 200);
      return `https://scholar.google.com/scholar?q=${encodeURIComponent(q)}`;
    }

    /**
     * Send the reader to the work's page in their own browser (their library's access applies there), and link
     * the item when the Zotero Connector saves it. Nothing is created here, so the Connector's save is the only copy.
     * `url`: another page than the publisher's (the library's resolver, Open Library).
     */
    function openInBrowser(work, citing, entryText, onLinked, url) {
      if (work) {
        watches.push({
          doi: work.doi || null,
          norm: M.normalize(work.title || ""),
          citingID: citing?.id ?? null,
          until: Date.now() + 30 * 60 * 1000,
          onLinked,
        });
      }
      Zotero.launchURL(url || browserURL(work, entryText));
    }

    /** Called with the IDs of items just added to the library: link any the reader went to fetch. */
    async function onItemsAdded(ids) {
      const now = Date.now();
      for (let i = watches.length - 1; i >= 0; i--) if (watches[i].until < now) watches.splice(i, 1);
      if (!watches.length) return;
      for (const id of ids) {
        const item = Zotero.Items.get(id);
        if (!item || !item.isRegularItem()) continue;
        const r = library.recordOf(item);
        for (let i = watches.length - 1; i >= 0; i--) {
          const w = watches[i];
          const same = (w.doi && r.doi === w.doi) || (w.norm.split(" ").length >= 3 && r.norm === w.norm);
          if (!same) continue;
          watches.splice(i, 1);
          const linked = await link(Zotero.Items.get(w.citingID), item.id).catch(() => false);
          try {
            w.onLinked?.(item, linked);
          } catch {}
        }
      }
    }

    return { freeCopy, bestFile, open, link, add, addAsWritten, findPDF, doubted, openInBrowser, onItemsAdded, browserURL, publisherURL, libraryURL, catalogueURL, openLibraryURL };
  }

  root.SFActions = { createActions };
})(this);
