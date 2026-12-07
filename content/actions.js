// What the reader can do with a found source: open it, add it (with its PDF when a free copy exists), get it
// through their own browser, and link it to the paper that cites it. Everything goes through Zotero's own
// functions: Add Item by Identifier, Find Full Text, Zotero's open-access lookup, Related items.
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

  function createActions({ library, log }) {
    const freeCache = new Map();
    const watches = [];

    /**
     * Whether a free copy exists: always for a paper on arXiv, otherwise when Zotero's open-access lookup knows
     * one. null when it could not be asked.
     */
    async function freeCopy(work) {
      if (M.arxivOf(work)) return true;
      const doi = work?.doi;
      if (!doi) return null;
      if (freeCache.has(doi)) return freeCache.get(doi);
      let found = null;
      try {
        found = (await Zotero.Utilities.Internal.getOpenAccessPDFURLs(doi)).length > 0;
        freeCache.set(doi, found);
      } catch (e) {
        log(`open-access lookup failed: ${e}`);
      }
      return found;
    }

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
      item.setCreators(
        (work.authors || [])
          .filter((a) => a.family)
          .slice(0, 30)
          .map((a) => ({ lastName: a.family, firstName: a.given || "", creatorType: "author" })),
      );
      if (collections.length) item.setCollections(collections);
      await item.saveTx();
      return item;
    }

    /**
     * Add a work to the library the way Add Item by Identifier does (which also saves a free PDF when Zotero's
     * "download associated files" setting is on, the default), then Find Full Text if no file came, then link it.
     */
    async function add(work, citing, { pdf = true } = {}) {
      const { libraryID, collections } = target(citing);
      library.invalidate();
      const have = (await library.findWork(work, libraryID)).find((r) => r.libraryID === libraryID);
      let item = have ? Zotero.Items.get(have.id) : null;
      const created = !item;
      const arxiv = M.arxivOf(work);
      if (!item) {
        // An arXiv preprint through arXiv's own record first (Zotero's arXiv import brings the PDF), then its DOI.
        const preprint = M.arxivOfDOI(work.doi);
        const identifiers = [
          preprint && { arXiv: preprint },
          work.doi && { DOI: work.doi },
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
      }
      let file = await bestFile(item.id);
      if (!file && pdf) {
        try {
          file = (await Zotero.Attachments.addAvailableFile(item)) || null;
        } catch (e) {
          log(`Find Full Text failed: ${e}`);
        }
      }
      if (!file && pdf) file = await arxivPDF(item, arxiv);
      // The item is in the library by now: a failed link must not report the add as failed.
      const linked = await link(citing, item.id).catch((e) => {
        log(`linking failed: ${e}`);
        return false;
      });
      library.invalidate();
      return { item, file, created, linked };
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
      return file || (await arxivPDF(item, library.recordOf(item).arxiv));
    }

    function browserURL(work, entryText) {
      if (work?.doi) return `https://doi.org/${work.doi}`;
      const q = work?.title || M.titleGuess(entryText) || M.stripLabel(entryText).slice(0, 200);
      return `https://scholar.google.com/scholar?q=${encodeURIComponent(q)}`;
    }

    /**
     * Send the reader to the work's page in their own browser (their library's access applies there), and link
     * the item when the Zotero Connector saves it. Nothing is created here, so the Connector's save is the only copy.
     */
    function openInBrowser(work, citing, entryText, onLinked) {
      if (work) {
        watches.push({
          doi: work.doi || null,
          norm: M.normalize(work.title || ""),
          citingID: citing?.id ?? null,
          until: Date.now() + 30 * 60 * 1000,
          onLinked,
        });
      }
      Zotero.launchURL(browserURL(work, entryText));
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

    return { freeCopy, bestFile, open, link, add, findPDF, openInBrowser, onItemsAdded, browserURL };
  }

  root.SFActions = { createActions };
})(this);
