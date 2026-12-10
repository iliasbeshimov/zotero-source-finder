// The reader's own Zotero library as an index: which items a resolved work or a printed reference points to.
// Nothing here asks any outside service.
(function (root) {
  "use strict";
  const M = root.SFMatch;
  const Zotero = root.Zotero;

  const field = (item, name) => {
    try {
      return item.getField(name) || "";
    } catch {
      return "";
    }
  };
  const cleanDOI = (s) => {
    try {
      return (Zotero.Utilities.cleanDOI(String(s || "")) || "").toLowerCase();
    } catch {
      return "";
    }
  };

  /**
   * The arXiv number an item carries: its arXiv DOI, its archive ID ("arXiv:2106.01345", how Zotero saves
   * preprints), an arxiv.org address, or an "arXiv:" line in Extra.
   */
  function arxivOfItem(item, doi) {
    const fromDOI = M.arxivOfDOI(doi);
    if (fromDOI) return fromDOI;
    const id = /^arxiv:\s*(\S+)$/i.exec(field(item, "archiveID").trim())?.[1];
    const url = /arxiv\.org\/(?:abs|pdf)\/([^\s?#]+?)(?:\.pdf)?(?:[?#]|$)/i.exec(field(item, "url"))?.[1];
    const extra = /^arxiv:\s*(\S+)/im.exec(field(item, "extra"))?.[1];
    const found = id || url || extra;
    return found ? found.toLowerCase().replace(/v\d+$/, "") : null;
  }

  /** A library item in the shape match.js judges. */
  function recordOf(item) {
    let extraDOI = "";
    try {
      extraDOI = item.getExtraField("DOI") || "";
    } catch {}
    const title = field(item, "title");
    const year = /\b(1[5-9]\d\d|20\d\d)\b/.exec(field(item, "date"))?.[1];
    const doi = cleanDOI(field(item, "DOI") || extraDOI) || null;
    return {
      id: item.id,
      libraryID: item.libraryID,
      doi,
      arxiv: arxivOfItem(item, doi),
      title,
      norm: M.normalize(title),
      // A single-field creator ("Cochrane Airways Group") is a body, not a person.
      authors: item.getCreators().map((c) => ({ family: c.lastName || c.name || "", org: c.fieldMode === 1 })),
      year: year ? Number(year) : null,
      type: item.itemType,
    };
  }

  function createLibrary() {
    let records = null;
    let byDOI = new Map();
    let byArxiv = new Map();
    let building = null;

    function invalidate() {
      records = null;
    }

    async function ensure() {
      if (records) return;
      if (!building) {
        building = (async () => {
          const recs = [];
          const dois = new Map();
          const arxivs = new Map();
          const put = (map, key, r) => {
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(r);
          };
          for (const lib of Zotero.Libraries.getAll()) {
            if (lib.libraryType !== "user" && lib.libraryType !== "group") continue;
            for (const item of await Zotero.Items.getAll(lib.libraryID, true, false)) {
              if (!item.isRegularItem()) continue;
              const r = recordOf(item);
              recs.push(r);
              if (r.doi) put(dois, r.doi, r);
              if (r.arxiv) put(arxivs, r.arxiv, r);
            }
          }
          records = recs;
          byDOI = dois;
          byArxiv = arxivs;
        })().finally(() => {
          building = null;
        });
      }
      await building;
    }

    const preferring = (hits, libraryID) => [...hits].sort((a, b) => (b.libraryID === libraryID) - (a.libraryID === libraryID));
    const sameAuthor = (r, work) => {
      const theirs = new Set(M.leadNames(work.authors).map(M.normalize).filter(Boolean));
      return M.leadNames(r.authors).some((n) => theirs.has(M.normalize(n)));
    };

    /** Items for a resolved work: its DOI, its arXiv number, or the same title with the same first author or year. */
    async function findWork(work, libraryID) {
      await ensure();
      let hits = work.doi ? byDOI.get(String(work.doi).toLowerCase()) || [] : [];
      const arxiv = M.arxivOf(work);
      if (!hits.length && arxiv) hits = byArxiv.get(arxiv) || [];
      if (!hits.length && work.title) {
        const t = M.normalize(work.title);
        if (t.split(" ").length >= 3) {
          hits = records.filter(
            (r) => r.norm === t && (sameAuthor(r, work) || (r.year && work.year && Math.abs(r.year - work.year) <= 1)),
          );
        }
      }
      return preferring(hits, libraryID);
    }

    /**
     * The item a printed reference points to, without asking any service: the DOI or arXiv number it prints; an item already
     * related to the citing paper (the reader confirmed those, so a close match is enough); or a strong match on
     * the whole title, first author and year.
     */
    async function findEntry(entryText, { relatedIDs = [], libraryID, dois = [] } = {}) {
      await ensure();
      // The DOI it prints, then the one its link points to.
      for (const doi of [...M.doiReadings(entryText), ...dois]) {
        const hits = byDOI.get(doi);
        if (hits?.length) return { record: preferring(hits, libraryID)[0], by: "doi" };
      }
      const arxiv = M.arxivId(entryText)?.toLowerCase();
      if (arxiv && byArxiv.get(arxiv)?.length) return { record: preferring(byArxiv.get(arxiv), libraryID)[0], by: "arxiv" };
      let best = null;
      for (const r of records) {
        if (!relatedIDs.includes(r.id)) continue;
        const j = M.judge(entryText, r);
        if (j.level !== "none" && (!best || j.score > best.score)) best = { record: r, by: "related", score: j.score };
      }
      if (best) return best;
      const words = new Set(M.normalize(M.stripLabel(entryText)).split(" "));
      for (const r of records) {
        if (!r.norm || r.norm.length < 20) continue;
        const key = M.keyWords(r.title)[0];
        if (key && !words.has(key)) continue; // cheap test first: the title's first meaningful word
        const j = M.judge(entryText, r);
        if (j.level === "strong" && (!best || j.score > best.score)) best = { record: r, by: "title", score: j.score };
      }
      return best;
    }

    return { ensure, invalidate, findWork, findEntry, recordOf };
  }

  root.SFLibrary = { createLibrary, recordOf };
})(this);
