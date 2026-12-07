// Finding the work a reference cites, in free catalogues that need no key: Crossref first, OpenAlex when Crossref
// has nothing. Records are judged by match.js; nothing here decides on its own.
//
// Rules learned in Source Finder (handoff section 5):
//  - Crossref answers one request at a time; several at once get HTTP 429. Requests to it are queued.
//  - OpenAlex without a key is a small allowance shared by everyone on the network, so it is the fallback.
//  - A service that fails is not "not found": the result says "unchecked" and names the service.
//
// `request(url, options)` is passed in: Zotero.HTTP in Zotero, fetch in the Node tests. It resolves to
// { status, json } and never throws (status 0 for a network failure).
(function (root) {
  "use strict";
  const M = root.SFMatch || (typeof require === "function" ? require("./match.js") : null);

  const CROSSREF = "https://api.crossref.org";
  const OPENALEX = "https://api.openalex.org";
  const CROSSREF_SELECT = "DOI,title,subtitle,author,editor,issued,type,container-title,ISBN";
  const SEARCH_CHARS = 400;

  /** A Crossref work as a candidate record. */
  function fromCrossref(m) {
    if (!m || !m.DOI) return null;
    const people = (m.author && m.author.length ? m.author : m.editor) || [];
    const dateParts = (m.issued && m.issued["date-parts"] && m.issued["date-parts"][0]) || [];
    const title = [m.title && m.title[0], m.subtitle && m.subtitle[0]].filter(Boolean).join(": ");
    return {
      doi: String(m.DOI).toLowerCase(),
      title,
      authors: people.map((a) => ({ family: a.family || a.name || "", given: a.given || "" })),
      year: typeof dateParts[0] === "number" ? dateParts[0] : null,
      type: m.type || null,
      container: (m["container-title"] && m["container-title"][0]) || "",
      isbn: (m.ISBN && m.ISBN[0]) || null,
      source: "Crossref",
    };
  }

  /** An OpenAlex work as a candidate record. */
  const NOT_A_PERSON = /\b(?:universit|institut|fakult|facult|department|dept\b|school|college|laborator|cent(?:er|re)\b|informatik|hospital|consortium|collaboration)/i;

  function fromOpenAlex(w) {
    if (!w || !(w.title || w.display_name)) return null;
    // OpenAlex has names only as one string, and some records come from bad OCR ("Yoshua", "Fakultit F/jr
    // Informatik"): keep names of two words or more that are not an institution.
    const person = (name) => {
      const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
      if (parts.length < 2 || NOT_A_PERSON.test(name)) return null;
      return { family: parts.pop(), given: parts.join(" ") };
    };
    const arxiv = (w.locations || [])
      .map((l) => /arxiv\.org\/abs\/([^\sv]+)/i.exec(l.landing_page_url || "")?.[1])
      .find(Boolean);
    return {
      doi: w.doi ? String(w.doi).replace(/^https?:\/\/doi\.org\//i, "").toLowerCase() : null,
      title: w.title || w.display_name,
      authors: (w.authorships || []).map((a) => person(a.author && a.author.display_name)).filter(Boolean),
      year: w.publication_year || null,
      type: w.type_crossref || w.type || null,
      container: (w.primary_location && w.primary_location.source && w.primary_location.source.display_name) || "",
      arxiv: arxiv || null,
      openAccessURL: (w.open_access && w.open_access.oa_url) || null,
      source: "OpenAlex",
    };
  }

  /**
   * @param {{request:Function, mailto?:string, delay?:Function, log?:Function}} opts
   */
  function createLookup(opts) {
    const request = opts.request;
    const mailto = opts.mailto || "";
    const wait = opts.delay || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const log = opts.log || (() => {});

    // One Crossref request at a time, everywhere in this Zotero.
    let crossrefChain = Promise.resolve();
    function crossref(path) {
      const run = crossrefChain.then(() => get(`${CROSSREF}${path}${mailto ? `${path.includes("?") ? "&" : "?"}mailto=${encodeURIComponent(mailto)}` : ""}`));
      crossrefChain = run.catch(() => {});
      return run;
    }

    /** GET with one retry after a rate limit or a server error. Resolves to { status, json }. */
    async function get(url) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await request(url, { method: "GET", headers: { Accept: "application/json" } });
        log(`${r.status} ${url}`);
        if (r.status === 429 || r.status >= 500 || r.status === 0) {
          if (attempt === 0) {
            await wait(r.status === 429 ? 2000 : 1000);
            continue;
          }
        }
        return r;
      }
      return { status: 0 };
    }

    const failed = (r) => r.status === 0 || r.status === 429 || r.status >= 500;

    async function crossrefByDOI(doi, errors) {
      const r = await crossref(`/works/${encodeURIComponent(doi)}`);
      if (r.status === 200) return fromCrossref(r.json && r.json.message);
      if (failed(r)) errors.add("Crossref");
      return null;
    }

    async function crossrefSearch(text, errors) {
      const q = encodeURIComponent(text.slice(0, SEARCH_CHARS));
      const r = await crossref(`/works?rows=5&select=${CROSSREF_SELECT}&query.bibliographic=${q}`);
      if (r.status === 200) return ((r.json && r.json.message && r.json.message.items) || []).map(fromCrossref).filter(Boolean);
      if (failed(r)) errors.add("Crossref");
      return [];
    }

    async function openAlexByDOI(doi, errors) {
      const r = await get(`${OPENALEX}/works/doi:${encodeURIComponent(doi)}`);
      if (r.status === 200) return fromOpenAlex(r.json);
      if (failed(r)) errors.add("OpenAlex");
      return null;
    }

    async function openAlexSearch(title, errors) {
      const r = await get(`${OPENALEX}/works?per-page=5&search=${encodeURIComponent(title.slice(0, 250))}`);
      if (r.status === 200) return ((r.json && r.json.results) || []).map(fromOpenAlex).filter(Boolean);
      if (failed(r)) errors.add("OpenAlex");
      return [];
    }

    /**
     * The work one reference cites.
     * @param {string} entry - the reference as printed
     * @returns {Promise<
     *   {status:'found', work:object, by:string} |
     *   {status:'choose', candidates:{work:object, by:string, score:number}[]} |
     *   {status:'not-found'} |
     *   {status:'unchecked', services:string[]}
     * >}
     */
    async function resolve(entry) {
      const text = M.stripLabel(entry).slice(0, 1200);
      const errors = new Set();
      const pool = [];
      const best = () => M.rank(text, pool);
      const strong = () => best().find((x) => x.level === "strong");

      // 1. The DOI the reference prints, each reading in turn; OpenAlex for DOIs Crossref does not hold (DataCite).
      for (const doi of M.doiReadings(text).slice(0, 3)) {
        const c = (await crossrefByDOI(doi, errors)) || (await openAlexByDOI(doi, errors));
        if (c) pool.push(c);
        if (strong()) break;
      }
      // 2. An arXiv number: its DataCite DOI, through OpenAlex.
      const arxiv = M.arxivId(text);
      if (!strong() && arxiv && /^\d{4}\.\d{4,5}$/.test(arxiv)) {
        const c = await openAlexByDOI(`10.48550/arxiv.${arxiv}`, errors);
        if (c) pool.push({ ...c, arxiv });
      }
      // 3. Crossref's search for references, with the reference as printed.
      if (!strong()) pool.push(...(await crossrefSearch(text, errors)));
      // 4. OpenAlex by title, only when nothing so far comes close.
      if (!best().length) {
        const title = M.titleGuess(text);
        if (title) pool.push(...(await openAlexSearch(title, errors)));
      }

      const ranked = best();
      const top = ranked[0];
      if (top && top.level === "strong") {
        // The same work under two DOIs (preprint and published version): keep the one the reference names.
        return { status: "found", work: top.work, by: top.by };
      }
      if (ranked.length) return { status: "choose", candidates: ranked.slice(0, 3).map(({ work, by, score }) => ({ work, by, score })) };
      if (errors.size) return { status: "unchecked", services: [...errors] };
      return { status: "not-found" };
    }

    return { resolve, crossrefByDOI, crossrefSearch, openAlexSearch };
  }

  const api = { createLookup, fromCrossref, fromOpenAlex };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SFLookup = api;
})(this);
