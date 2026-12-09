// Finding the work a reference cites, in free catalogues: Crossref first, then OpenAlex, Semantic Scholar and, for
// books, Open Library, for as long as nothing fits for certain. And a free preprint on arXiv for a work Unpaywall
// has no free copy of. Records are judged by match.js; nothing here decides on its own.
//
// Each service's limits (its documentation and its own response headers, 2026-12-07):
//  - Crossref: one request at a time. Without a contact email (its public pool) 5 a second for one DOI and 1 a
//    second for a search; with one (its polite pool) 10 and 3. Requests are queued and spaced to that.
//  - OpenAlex: without a key, $0.10 a day (a DOI lookup is free, a search costs $0.001: about 100 searches),
//    shared by everyone on the network (an IPv4 address or an IPv6 /64), reset at midnight UTC; and searches
//    without a key are turned away while its search cluster is busy. A free key gives $1 a day of one's own.
//  - Semantic Scholar: without a key, one pool for everyone without one; often busy.
//  - Open Library: 1 request a second. arXiv: one request every 3 seconds, one at a time.
// A service that refuses is skipped for a while, not waited for, and the result names it: a refusal is never
// "not found". The OpenAlex key goes in a header, never in an address (addresses are logged, and debug logs get
// shared); the contact email is left out of the log.
//
// `request(url, options)` is passed in: Zotero.HTTP in Zotero, fetch in the Node tests. It resolves to
// { status, json, text, header(name) } and never throws (status 0 for a network failure).
(function (root) {
  "use strict";
  const M = root.SFMatch || (typeof require === "function" ? require("./match.js") : null);

  const CROSSREF = "https://api.crossref.org";
  const OPENALEX = "https://api.openalex.org";
  const S2 = "https://api.semanticscholar.org/graph/v1";
  const OPEN_LIBRARY = "https://openlibrary.org";
  const ARXIV = "https://export.arxiv.org/api/query";
  const CROSSREF_SELECT = "DOI,title,subtitle,author,editor,issued,type,container-title,ISBN";
  const S2_FIELDS = "title,year,authors,externalIds,venue,journal,publicationTypes";
  const OPEN_LIBRARY_FIELDS = "key,title,subtitle,author_name,first_publish_year,isbn,publisher,ebook_access";
  const SEARCH_CHARS = 400;
  // A free OpenAlex record, for checking a key and reading the day's allowance without spending any of it.
  const OPENALEX_PROBE = "/works/W2741809807";

  /** A Crossref work as a candidate record. */
  function fromCrossref(m) {
    if (!m || !m.DOI) return null;
    const people = (m.author && m.author.length ? m.author : m.editor) || [];
    const dateParts = (m.issued && m.issued["date-parts"] && m.issued["date-parts"][0]) || [];
    const title = [m.title && m.title[0], m.subtitle && m.subtitle[0]].filter(Boolean).join(": ");
    return {
      doi: String(m.DOI).toLowerCase(),
      title,
      authors: people.map((a) => ({ family: a.family || a.name || "", given: a.given || "", ...(!a.family && a.name ? { org: true } : {}) })),
      year: typeof dateParts[0] === "number" ? dateParts[0] : null,
      type: m.type || null,
      container: (m["container-title"] && m["container-title"][0]) || "",
      isbn: (m.ISBN && m.ISBN[0]) || null,
      source: "Crossref",
    };
  }

  const NOT_A_PERSON = /\b(?:universit|institut|fakult|facult|department|dept\b|school|college|laborator|cent(?:er|re)\b|informatik|hospital|consortium|collaboration)/i;

  /** A name given as one string ("Kaiming He") as { family, given }; null for one word or an institution. */
  function person(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2 || NOT_A_PERSON.test(name)) return null;
    return { family: parts.pop(), given: parts.join(" ") };
  }

  /** An OpenAlex work as a candidate record. */
  function fromOpenAlex(w) {
    if (!w || !(w.title || w.display_name)) return null;
    // OpenAlex has names only as one string, and some records come from bad OCR ("Yoshua", "Fakultit F/jr
    // Informatik"): keep names of two words or more that are not an institution.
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

  /** A Semantic Scholar paper as a candidate record. */
  function fromSemanticScholar(p) {
    if (!p || !p.title) return null;
    const ids = p.externalIds || {};
    const types = p.publicationTypes || [];
    return {
      doi: ids.DOI ? String(ids.DOI).toLowerCase() : null,
      title: p.title,
      authors: (p.authors || []).map((a) => person(a.name)).filter(Boolean),
      year: p.year || null,
      type: types.includes("Book") ? "book" : types.includes("Conference") ? "proceedings-article" : types.includes("JournalArticle") ? "journal-article" : null,
      container: (p.journal && p.journal.name) || p.venue || "",
      arxiv: ids.ArXiv || null,
      source: "Semantic Scholar",
    };
  }

  /** An Open Library work (a book, all its editions) as a candidate record. */
  function fromOpenLibrary(d) {
    if (!d || !d.title) return null;
    const isbns = d.isbn || [];
    return {
      doi: null,
      title: d.subtitle ? `${d.title}: ${d.subtitle}` : d.title,
      authors: (d.author_name || []).map(person).filter(Boolean),
      year: d.first_publish_year || null,
      type: "book",
      container: (d.publisher && d.publisher[0]) || "",
      isbn: isbns.find((i) => /^97[89]\d{10}$/.test(i)) || isbns[0] || null,
      openLibrary: d.key || null,
      // public: free to read at the Internet Archive; borrowable: free to borrow with an Open Library account.
      ebook: d.ebook_access || null,
      source: "Open Library",
    };
  }

  const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  /** arXiv's Atom answer as { id, title, authors } entries; the id without its version. */
  function arxivEntries(xml) {
    const out = [];
    const text = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => XML_ENTITIES[e]).replace(/\s+/g, " ").trim();
    for (const m of String(xml || "").matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
      const e = m[1];
      const id = /<id>\s*https?:\/\/arxiv\.org\/abs\/(\S+?)(?:v\d+)?\s*<\/id>/.exec(e)?.[1];
      const title = /<title>([\s\S]*?)<\/title>/.exec(e)?.[1];
      if (!id || !title) continue;
      out.push({ id, title: text(title), authors: [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((a) => text(a[1])) });
    }
    return out;
  }

  // Where a reference reads like a journal article or a chapter, not a whole book: a volume and issue, page
  // numbers, a journal or a conference.
  const NOT_A_BOOK = /\b\d+\s*\(\s*[\d–-]+\s*\)|\bvol(?:ume)?\.?\s*\d|\bpp?\.\s*\d|[;:]\s*\d+\s*[-–]\s*\d+|\b(?:journal|proceedings|conference|transactions|letters|arxiv|preprint|in:)/i;
  const bookLike = (text) => !NOT_A_BOOK.test(text) && !M.doiReadings(text).length;

  /** The reference's first author's surname, when it leads the way author lists write it ("Kuhn, T.", "Kuhn TS"). */
  const leadSurname = (text) => /^\s*([\p{Lu}][\p{L}'’-]+)(?:,|\s+[\p{Lu}]{1,3}\b)/u.exec(M.stripLabel(text))?.[1] || null;

  const nextMidnightUTC = (t) => {
    const d = new Date(t);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  };

  /**
   * @param {{request:Function, prefs?:Function, mailto?:string, delay?:Function, log?:Function, now?:Function}} opts
   *   prefs() gives { mailto, openAlexKey } as set now (read on each request, so a change applies at once).
   */
  function createLookup(opts) {
    const request = opts.request;
    const prefs = opts.prefs || (() => ({ mailto: opts.mailto || "", openAlexKey: opts.openAlexKey || "" }));
    const mailto = () => String(prefs().mailto || "").trim();
    const wait = opts.delay || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const log = opts.log || (() => {});
    const now = opts.now || (() => Date.now());
    const header = (r, name) => (typeof r.header === "function" ? r.header(name) : null);

    /** GET with one retry after a server error or no answer, and after a rate limit unless `limitRetry` is false. */
    async function get(url, { headers = {}, text = false, limitRetry = true } = {}) {
      let r = { status: 0 };
      for (let attempt = 0; attempt < 2; attempt++) {
        r = await request(url, { method: "GET", headers: { Accept: text ? "application/atom+xml" : "application/json", ...headers }, text });
        log(`${r.status} ${url.replace(/([?&]mailto=)[^&]*/i, "$1…")}`);
        const again = r.status >= 500 || r.status === 0 || (r.status === 429 && limitRetry);
        if (!again || attempt === 1) break;
        await wait(r.status === 429 ? 2000 : 1000);
      }
      return r;
    }

    /** One request at a time to a service, `gap()` ms apart. */
    function paced(gap) {
      let chain = Promise.resolve();
      let last = Number.NEGATIVE_INFINITY;
      return (fn) => {
        const run = chain.then(async () => {
          const ms = last + gap() - now();
          if (ms > 0) await wait(ms);
          last = now();
          return fn();
        });
        chain = run.catch(() => {});
        return run;
      };
    }
    const openAlexQueue = paced(() => 120);
    const s2Queue = paced(() => 1100);
    const openLibraryQueue = paced(() => 1050);
    const arxivQueue = paced(() => 3100);

    // One Crossref request at a time, everywhere in this Zotero, spaced to Crossref's limits for its kind.
    let crossrefChain = Promise.resolve();
    const lastCrossref = { list: Number.NEGATIVE_INFINITY, single: Number.NEGATIVE_INFINITY };
    function crossref(path) {
      const kind = path.startsWith("/works?") ? "list" : "single";
      const email = mailto();
      const gap = kind === "list" ? (email ? 350 : 1050) : email ? 110 : 210;
      const url = `${CROSSREF}${path}${email ? `${path.includes("?") ? "&" : "?"}mailto=${encodeURIComponent(email)}` : ""}`;
      const run = crossrefChain.then(async () => {
        const ms = lastCrossref[kind] + gap - now();
        if (ms > 0) await wait(ms);
        lastCrossref[kind] = now();
        return get(url);
      });
      crossrefChain = run.catch(() => {});
      return run;
    }

    // ---------- refusals, the day's OpenAlex allowance, the key

    // Services that refused lately, until when, and for what: { why, until, scope: "search" | "all" }.
    const refusals = new Map();
    const refusing = (service, kind) => {
      const s = refusals.get(service);
      if (!s || s.until <= now()) return null;
      return s.scope === "all" || kind === "search" ? s : null;
    };
    let openAlexUsage = null;
    let keyTrouble = null;

    function noteUsage(r, keyed) {
      const limit = Number.parseFloat(header(r, "x-ratelimit-limit-usd"));
      if (!Number.isFinite(limit)) return;
      const remaining = Number.parseFloat(header(r, "x-ratelimit-remaining-usd"));
      const reset = Number.parseFloat(header(r, "x-ratelimit-reset"));
      openAlexUsage = {
        keyed,
        limit,
        remaining: Number.isFinite(remaining) ? remaining : null,
        resetAt: Number.isFinite(reset) ? now() + reset * 1000 : nextMidnightUTC(now()),
        at: now(),
      };
    }

    /** What OpenAlex's 429 means: its search cluster busy (searches without a key), the day's allowance, or a burst. */
    function openAlexRefusal(r) {
      const body = r.json || {};
      const message = `${body.error || ""} ${body.message || ""}`;
      const after = Number(body.retryAfter ?? header(r, "retry-after")) || 0;
      if (/anonymous search|elevated load|search cluster/i.test(message)) return { why: "busy", until: now() + Math.max(after, 30) * 1000, scope: "search" };
      const remaining = Number.parseFloat(header(r, "x-ratelimit-remaining-usd"));
      if (/budget|daily|per day|credit/i.test(message) || remaining <= 0) {
        const reset = Number.parseFloat(header(r, "x-ratelimit-reset"));
        return { why: "daily", until: Number.isFinite(reset) && reset > 0 ? now() + reset * 1000 : nextMidnightUTC(now()), scope: "search" };
      }
      return { why: "busy", until: now() + Math.max(after, 5) * 1000, scope: "all" };
    }

    // A refusal (a rate limit, a block) or no answer at all; anything else is an answer (404: no such DOI).
    const failure = (r) => ([401, 403, 429].includes(r.status) ? "limited" : r.status === 0 || r.status === 408 || r.status >= 500 ? "down" : null);
    /** Notes a failed request (service → why; a refusal outranks no answer). */
    const fail = (notes, service, r) => {
      const why = failure(r);
      if (why && notes.get(service) !== "limited") notes.set(service, why);
    };

    /** An OpenAlex request: with the reader's key when there is one (in a header), without it when it is refused. */
    async function openAlex(path, kind, notes, checked) {
      const held = refusing("OpenAlex", kind);
      if (held) {
        notes.set("OpenAlex", held.why);
        return null;
      }
      const key = String(prefs().openAlexKey || "").trim();
      const useKey = !!key && !(keyTrouble && keyTrouble.key === key && keyTrouble.until > now());
      let r = await openAlexQueue(() => get(`${OPENALEX}${path}`, { headers: useKey ? { Authorization: `Bearer ${key}` } : {}, limitRetry: false }));
      let keyed = useKey;
      if (useKey && (r.status === 401 || r.status === 403)) {
        // Not activated yet (OpenAlex emails a link) or not a key it knows: go on without it, and say so.
        keyTrouble = { key, why: /activ/i.test(JSON.stringify(r.json || "")) ? "inactive" : "rejected", until: now() + 5 * 60 * 1000 };
        keyed = false;
        r = await openAlexQueue(() => get(`${OPENALEX}${path}`, { limitRetry: false }));
      } else if (useKey && r.status === 200) keyTrouble = null;
      noteUsage(r, keyed);
      if (r.status === 429) {
        const s = openAlexRefusal(r);
        refusals.set("OpenAlex", s);
        notes.set("OpenAlex", s.why);
        return null;
      }
      if (r.status === 200 || r.status === 404) {
        checked.add("OpenAlex");
        return r;
      }
      fail(notes, "OpenAlex", r);
      return null;
    }

    /** A request to a best-effort service: skipped for a minute after it refuses. */
    async function bestEffort(service, queue, url, notes, checked, { text = false } = {}) {
      const held = refusing(service, "all");
      if (held) {
        notes.set(service, held.why);
        return null;
      }
      const r = await queue(() => get(url, { text, limitRetry: false }));
      if (r.status === 200 || r.status === 404) {
        checked.add(service);
        return r;
      }
      if (r.status === 429) {
        refusals.set(service, { why: "busy", until: now() + 60 * 1000, scope: "all" });
        notes.set(service, "busy");
        return null;
      }
      fail(notes, service, r);
      return null;
    }

    // ---------- each source

    async function crossrefByDOI(doi, notes, checked) {
      const r = await crossref(`/works/${encodeURIComponent(doi)}`);
      if (r.status === 200 || r.status === 404) checked.add("Crossref");
      if (r.status === 200) return fromCrossref(r.json && r.json.message);
      fail(notes, "Crossref", r);
      return null;
    }

    async function crossrefSearch(text, notes, checked) {
      const held = refusing("Crossref", "search");
      if (held) {
        notes.set("Crossref", held.why);
        return [];
      }
      const q = encodeURIComponent(text.slice(0, SEARCH_CHARS));
      const r = await crossref(`/works?rows=5&select=${CROSSREF_SELECT}&query.bibliographic=${q}`);
      if (r.status === 200) {
        checked.add("Crossref");
        return ((r.json && r.json.message && r.json.message.items) || []).map(fromCrossref).filter(Boolean);
      }
      // Refused even after the retry: let the next references of this batch skip it for a little while.
      if (r.status === 429) refusals.set("Crossref", { why: "limited", until: now() + 20 * 1000, scope: "search" });
      fail(notes, "Crossref", r);
      return [];
    }

    async function openAlexByDOI(doi, notes, checked) {
      const r = await openAlex(`/works/doi:${encodeURIComponent(doi)}`, "single", notes, checked);
      return r && r.status === 200 ? fromOpenAlex(r.json) : null;
    }

    async function openAlexSearch(title, notes, checked) {
      const r = await openAlex(`/works?per-page=5&search=${encodeURIComponent(title.slice(0, 250))}`, "search", notes, checked);
      return r && r.status === 200 ? ((r.json && r.json.results) || []).map(fromOpenAlex).filter(Boolean) : [];
    }

    async function semanticScholarMatch(title, notes, checked) {
      const url = `${S2}/paper/search/match?query=${encodeURIComponent(title.slice(0, 250))}&fields=${S2_FIELDS}`;
      const r = await bestEffort("Semantic Scholar", s2Queue, url, notes, checked);
      return r && r.status === 200 ? ((r.json && r.json.data) || []).map(fromSemanticScholar).filter(Boolean) : [];
    }

    async function openLibrarySearch(text, title, notes, checked) {
      const author = leadSurname(text);
      const url = `${OPEN_LIBRARY}/search.json?title=${encodeURIComponent(title.slice(0, 200))}${author ? `&author=${encodeURIComponent(author)}` : ""}&limit=5&fields=${OPEN_LIBRARY_FIELDS}`;
      const r = await bestEffort("Open Library", openLibraryQueue, url, notes, checked);
      return r && r.status === 200 ? ((r.json && r.json.docs) || []).map(fromOpenLibrary).filter(Boolean) : [];
    }

    // A service that answered one request and refused another (OpenAlex: a free DOI lookup, then a search turned
    // away) counts as skipped, not checked.
    const report = (notes, checked) => ({
      checked: [...checked].filter((s) => !notes.has(s)),
      skipped: [...notes].map(([service, why]) => ({ service, why, until: refusals.get(service)?.until ?? null })),
    });

    /**
     * The work one reference cites. Each source is asked only while nothing fits for certain.
     * @param {string} entry - the reference as printed
     * @param {{onStep?: (service:string) => void}} [options] - told each source as it is asked
     * @returns {Promise<(
     *   {status:'found', work:object, by:string} |
     *   {status:'choose', candidates:{work:object, by:string, score:number}[]} |
     *   {status:'not-found'} |
     *   {status:'unchecked', services:string[], limited:string[]}
     * ) & {checked:string[], skipped:{service:string, why:string, until:number|null}[]}>}
     *   checked: the sources that answered; skipped: those that refused ("limited", "busy", "daily") or didn't
     *   answer ("down").
     */
    async function resolve(entry, { onStep } = {}) {
      const text = M.stripLabel(entry).slice(0, 1200);
      const notes = new Map();
      const checked = new Set();
      const step = (service) => {
        try {
          onStep?.(service);
        } catch {}
      };
      const pool = [];
      const best = () => M.rank(text, pool);
      const strong = () => best().find((x) => x.level === "strong");

      // 1. The DOI the reference prints, each reading in turn; OpenAlex for DOIs Crossref does not hold (DataCite).
      for (const doi of M.doiReadings(text).slice(0, 3)) {
        step("Crossref");
        let c = await crossrefByDOI(doi, notes, checked);
        if (!c) {
          step("OpenAlex");
          c = await openAlexByDOI(doi, notes, checked);
        }
        if (c) pool.push(c);
        if (strong()) break;
      }
      // 2. An arXiv number: its DataCite DOI, through OpenAlex.
      const arxiv = M.arxivId(text);
      if (!strong() && arxiv && /^\d{4}\.\d{4,5}$/.test(arxiv)) {
        step("OpenAlex");
        const c = await openAlexByDOI(`10.48550/arxiv.${arxiv}`, notes, checked);
        if (c) pool.push({ ...c, arxiv });
      }
      // 3. Crossref's search for references, with the reference as printed.
      if (!strong()) {
        step("Crossref");
        pool.push(...(await crossrefSearch(text, notes, checked)));
      }
      // 4–6. By title: OpenAlex, then Semantic Scholar's title match, then Open Library for what reads like a book.
      const title = M.titleGuess(text);
      if (title && !strong()) {
        step("OpenAlex");
        pool.push(...(await openAlexSearch(title, notes, checked)));
      }
      if (title && !strong()) {
        step("Semantic Scholar");
        pool.push(...(await semanticScholarMatch(title, notes, checked)));
      }
      if (title && !strong() && bookLike(text)) {
        step("Open Library");
        pool.push(...(await openLibrarySearch(text, title, notes, checked)));
      }

      const extra = report(notes, checked);
      const ranked = best();
      const top = ranked[0];
      // The same work under two DOIs (preprint and published version): the best fit, which names the reference's.
      if (top && top.level === "strong") return { status: "found", work: top.work, by: top.by, ...extra };
      if (ranked.length) return { status: "choose", candidates: ranked.slice(0, 3).map(({ work, by, score }) => ({ work, by, score })), ...extra };
      if (!checked.size && notes.size) {
        return { status: "unchecked", services: [...notes.keys()], limited: [...notes].filter(([, why]) => why !== "down").map(([s]) => s), ...extra };
      }
      return { status: "not-found", ...extra };
    }

    /**
     * A free preprint of a work, on arXiv: Semantic Scholar's record of its DOI names it, or arXiv's own search
     * finds the same title by the same first author.
     * @returns {Promise<{arxiv:string|null, via?:string, checked:string[], skipped:object[]}>}
     */
    async function preprintOf(work, { onStep } = {}) {
      const notes = new Map();
      const checked = new Set();
      const step = (service) => {
        try {
          onStep?.(service);
        } catch {}
      };
      if (work.doi) {
        step("Semantic Scholar");
        const path = work.doi.split("/").map(encodeURIComponent).join("/");
        const r = await bestEffort("Semantic Scholar", s2Queue, `${S2}/paper/DOI:${path}?fields=externalIds`, notes, checked);
        const id = r && r.status === 200 && r.json && r.json.externalIds && r.json.externalIds.ArXiv;
        if (id) return { arxiv: String(id).replace(/v\d+$/, ""), via: "Semantic Scholar", ...report(notes, checked) };
      }
      const title = M.normalize(work.title || "");
      if (M.keyWords(work.title || "").length >= 2) {
        step("arXiv");
        const r = await bestEffort("arXiv", arxivQueue, `${ARXIV}?search_query=${encodeURIComponent(`ti:"${title}"`)}&max_results=5`, notes, checked, { text: true });
        const first = M.normalize(work.authors?.[0]?.family || "");
        const hit =
          r && r.status === 200
            ? arxivEntries(r.text).find((e) => M.normalize(e.title) === title && (!first || e.authors.some((a) => ` ${M.normalize(a)} `.includes(` ${first} `))))
            : null;
        if (hit) return { arxiv: hit.id, via: "arXiv", ...report(notes, checked) };
      }
      return { arxiv: null, ...report(notes, checked) };
    }

    /**
     * OpenAlex's answer to a key (or to no key), from a free record: whether it works, and the day's allowance.
     * Spends nothing.
     */
    async function checkOpenAlex(key) {
      const k = String(key || "").trim();
      const r = await request(`${OPENALEX}${OPENALEX_PROBE}`, { method: "GET", headers: { Accept: "application/json", ...(k ? { Authorization: `Bearer ${k}` } : {}) } });
      log(`${r.status} ${OPENALEX}${OPENALEX_PROBE}${k ? " (with the key)" : ""}`);
      if (r.status === 200) {
        noteUsage(r, !!k);
        if (k) keyTrouble = null;
        return { ok: true, usage: openAlexUsage };
      }
      if (k && (r.status === 401 || r.status === 403)) {
        const why = /activ/i.test(JSON.stringify(r.json || "")) ? "inactive" : "rejected";
        keyTrouble = { key: k, why, until: now() + 5 * 60 * 1000 };
        return { ok: false, why };
      }
      return { ok: false, why: r.status === 0 ? "down" : "limited", status: r.status };
    }

    /** What the settings and the panel show: the day's OpenAlex allowance, a key that doesn't work, refusals. */
    function status() {
      const t = now();
      const key = String(prefs().openAlexKey || "").trim();
      return {
        openAlexUsage,
        keyTrouble: keyTrouble && keyTrouble.until > t && keyTrouble.key === key ? keyTrouble.why : null,
        refusals: [...refusals].filter(([, s]) => s.until > t).map(([service, s]) => ({ service, why: s.why, until: s.until })),
        hasEmail: !!mailto(),
        hasKey: !!key,
      };
    }

    return { resolve, preprintOf, checkOpenAlex, status, crossrefByDOI, crossrefSearch, openAlexSearch };
  }

  const api = { createLookup, fromCrossref, fromOpenAlex, fromSemanticScholar, fromOpenLibrary, arxivEntries };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SFLookup = api;
})(this);
