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
//  - Europe PMC (PubMed and more, life sciences): no key, no published limit; paced to about 6 a second.
//  - Keenable (web search, only when the reader turns it on in the settings): without a key 1,000 searches an hour
//    per network, with one 10 a second; asked last, for a reference no catalogue had, and only for the identifiers
//    (DOI, ISBN, PubMed ID) the pages it finds name. It keeps the searches it is sent.
// A citing paper with a DOI often has its reference list deposited with Crossref by its publisher, each entry with
// the DOI the publisher matched to it: one free request per paper, and the DOIs it gives are checked like printed ones.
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
  const EUROPE_PMC = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
  const KEENABLE = "https://api.keenable.ai/v1/search";
  const CROSSREF_SELECT = "DOI,title,subtitle,author,editor,issued,type,container-title,ISBN";
  const S2_FIELDS = "title,year,authors,externalIds,venue,journal,publicationTypes";
  const OPEN_LIBRARY_FIELDS = "key,title,subtitle,author_name,first_publish_year,publish_year,isbn,publisher,ebook_access";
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

  /**
   * An entry of a paper's reference list at Semantic Scholar, in the shape of an entry Crossref holds in a deposited
   * list ({ DOI, author, year, article-title, unstructured }), so the same pairing reads both.
   */
  function fromS2Reference(p) {
    if (!p || !p.title) return null;
    const ids = p.externalIds || {};
    const names = (p.authors || []).map((a) => String(a.name || "").trim()).filter(Boolean);
    const first = names[0] ? names[0].split(/\s+/).pop() : "";
    const who = names.length > 3 ? `${names.slice(0, 3).join(", ")} et al.` : names.join(", ");
    return {
      ...(ids.DOI ? { DOI: String(ids.DOI).toLowerCase() } : {}),
      ...(first ? { author: first } : {}),
      ...(p.year ? { year: String(p.year) } : {}),
      "article-title": p.title,
      unstructured: `${who}${who ? " " : ""}${p.year ? `(${p.year}). ` : ""}${p.title}.`,
    };
  }

  /** An entry of OpenAlex's reference list of a paper (a work it cites), in the deposited list's shape, like fromS2Reference. */
  function fromOpenAlexReference(w) {
    const work = fromOpenAlex(w);
    if (!work) return null;
    const names = work.authors.map((a) => `${a.given} ${a.family}`.trim());
    const first = work.authors[0]?.family || "";
    const who = names.length > 3 ? `${names.slice(0, 3).join(", ")} et al.` : names.join(", ");
    return {
      ...(work.doi ? { DOI: work.doi } : {}),
      ...(first ? { author: first } : {}),
      ...(work.year ? { year: String(work.year) } : {}),
      "article-title": work.title,
      unstructured: `${who}${who ? " " : ""}${work.year ? `(${work.year}). ` : ""}${work.title}.`,
    };
  }

  /** A Europe PMC result ("lite") as a candidate record. Its authors come as one string: "Gambarini G, Di Nardo D". */
  function fromEuropePMC(r) {
    if (!r || !r.title) return null;
    const authors = String(r.authorString || "")
      .replace(/\.$/, "")
      .split(/,\s*/)
      .map((a) => a.trim())
      .filter(Boolean)
      .map((a) => {
        const parts = a.split(/\s+/);
        // "Di Nardo D": the initials last. A name without initials is a body ("Cancer Genome Atlas Research Network").
        return parts.length >= 2 && /^[A-Z]{1,4}$/.test(parts[parts.length - 1])
          ? { family: parts.slice(0, -1).join(" "), given: parts[parts.length - 1] }
          : { family: a, given: "", org: true };
      });
    return {
      doi: r.doi ? String(r.doi).toLowerCase() : null,
      title: String(r.title).replace(/\.$/, ""),
      authors,
      year: Number.parseInt(r.pubYear, 10) || null,
      type: r.pubType === "book" ? "book" : "journal-article",
      container: r.journalTitle || "",
      pmid: r.pmid || null,
      // Its page at Europe PMC: the only address a record from outside PubMed (Agricola, Chinese journals) has.
      url: r.source && r.id ? `https://europepmc.org/article/${r.source}/${r.id}` : null,
      source: "Europe PMC",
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
      // Every edition's year: a reference cites the edition it read.
      years: [...new Set((d.publish_year || []).filter(Number.isInteger))].sort((a, b) => a - b),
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
  // Or names a publisher or an edition, though it cites pages ("Addison-Wesley: Reading, MA, 1978; pp. 99–106").
  const bookLike = (text) => !M.doiReadings(text).length && (!NOT_A_BOOK.test(text) || M.readsLikeBook(text));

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
    const prefs = opts.prefs || (() => ({ mailto: opts.mailto || "", openAlexKey: opts.openAlexKey || "", keenable: !!opts.keenable, keenableKey: opts.keenableKey || "" }));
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
    const europePMCQueue = paced(() => 160);
    const keenableQueue = paced(() => 1100);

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

    // Crossref turns a search away for a short while when this network asks too often. A wait that short is
    // worth it: skipping Crossref often means not finding the reference at all.
    const SHORT_WAIT = 25 * 1000;
    async function crossrefSearch(text, notes, checked) {
      let held = refusing("Crossref", "search");
      if (held && held.until - now() <= SHORT_WAIT) {
        await wait(Math.max(0, held.until - now()));
        held = refusing("Crossref", "search");
      }
      if (held) {
        notes.set("Crossref", held.why);
        return [];
      }
      const q = encodeURIComponent(text.slice(0, SEARCH_CHARS));
      const path = `/works?rows=5&select=${CROSSREF_SELECT}&query.bibliographic=${q}`;
      let r = await crossref(path);
      if (r.status === 429) {
        // Refused even after the retry: the next references of this batch hold back too, and this one asks again
        // once the while is over.
        refusals.set("Crossref", { why: "limited", until: now() + 20 * 1000, scope: "search" });
        await wait(20 * 1000);
        r = await crossref(path);
      }
      if (r.status === 200) {
        checked.add("Crossref");
        return ((r.json && r.json.message && r.json.message.items) || []).map(fromCrossref).filter(Boolean);
      }
      if (r.status === 429) refusals.set("Crossref", { why: "limited", until: now() + 20 * 1000, scope: "search" });
      fail(notes, "Crossref", r);
      return [];
    }

    // The reference lists publishers deposited, by the citing paper's DOI: [] when it has none (or no answer).
    const deposited = new Map();
    function depositedList(doi) {
      const key = String(doi || "").toLowerCase().trim();
      if (!/^10\.\d{4,9}\/\S+$/.test(key)) return Promise.resolve([]);
      if (!deposited.has(key)) {
        const p = crossref(`/works/${encodeURIComponent(key)}`).then((r) => {
          if (r.status !== 200) deposited.delete(key);
          return r.status === 200 ? (r.json && r.json.message && r.json.message.reference) || [] : [];
        });
        deposited.set(key, p);
      }
      return deposited.get(key);
    }

    /**
     * The paper's reference list from Semantic Scholar, for a paper whose publisher deposited none with Crossref (an
     * arXiv preprint, a small publisher), in the deposited list's shape. Not in the printed order: an entry is paired
     * with a reference only by fitting it. Asked once per paper; empty when Semantic Scholar has no list or refuses.
     */
    const s2Lists = new Map();
    function s2References(doi) {
      const key = String(doi || "").toLowerCase().trim();
      if (!/^10\.\d{4,9}\/\S+$/.test(key)) return Promise.resolve([]);
      if (!s2Lists.has(key)) {
        const url = `${S2}/paper/DOI:${encodeURIComponent(key)}/references?fields=title,year,authors,externalIds&limit=1000`;
        const p = bestEffort("Semantic Scholar", s2Queue, url, new Map(), new Set()).then((r) => {
          if (!r || r.status !== 200) {
            s2Lists.delete(key);
            return [];
          }
          return ((r.json && r.json.data) || []).map((x) => fromS2Reference(x && x.citedPaper)).filter(Boolean);
        });
        s2Lists.set(key, p);
      }
      return s2Lists.get(key);
    }

    /**
     * OpenAlex's reference list of a paper, for one neither its publisher nor Semantic Scholar has a list of: its
     * record names the works it cites (a free request), then those works come 50 to a request. In the deposited
     * list's shape, in no particular order. Empty when OpenAlex has none or refuses (a list request counts against
     * the day's allowance, like a search).
     */
    const OPENALEX_LIST_SELECT = "id,doi,title,display_name,publication_year,authorships,type,type_crossref";
    const oaLists = new Map();
    function openAlexReferences(doi) {
      const key = String(doi || "").toLowerCase().trim();
      if (!/^10\.\d{4,9}\/\S+$/.test(key)) return Promise.resolve([]);
      if (!oaLists.has(key)) {
        const p = (async () => {
          const notes = new Map();
          const checked = new Set();
          const r = await openAlex(`/works/doi:${encodeURIComponent(key)}?select=id,referenced_works`, "single", notes, checked);
          if (!r || r.status !== 200) {
            if (!r) oaLists.delete(key);
            return [];
          }
          const ids = ((r.json && r.json.referenced_works) || []).map((u) => String(u).split("/").pop()).filter((w) => /^W\d+$/.test(w));
          const out = [];
          for (let i = 0; i < ids.length; i += 50) {
            const q = await openAlex(`/works?filter=openalex_id:${ids.slice(i, i + 50).join("|")}&per-page=50&select=${OPENALEX_LIST_SELECT}`, "search", notes, checked);
            if (!q || q.status !== 200) {
              // Half a list would pair wrongly: none, and ask again next time.
              oaLists.delete(key);
              return [];
            }
            out.push(...((q.json && q.json.results) || []).map(fromOpenAlexReference).filter(Boolean));
          }
          return out;
        })();
        oaLists.set(key, p);
      }
      return oaLists.get(key);
    }

    /**
     * The reference list behind a paper: the one its publisher deposited with Crossref, in its printed order, else
     * Semantic Scholar's, else OpenAlex's, both in no particular order. { list, ordered, from }.
     */
    async function referenceList(doi) {
      const deposited = await depositedList(doi).catch(() => []);
      if (deposited.length) return { list: deposited, ordered: true, from: "publisher's list" };
      const s2 = await s2References(doi).catch(() => []);
      if (s2.length) return { list: s2, ordered: false, from: "Semantic Scholar's list" };
      return { list: await openAlexReferences(doi).catch(() => []), ordered: false, from: "OpenAlex's list" };
    }

    /**
     * A paper's DOI from its title, for one whose Zotero item has none (so its reference list can be found): Crossref's
     * record with the very same title, first author and year (a year either way: online and in print). Of a preprint
     * and its published version, the one the item is (a preprint, or not). Null unless exactly one DOI fits.
     * @param {{title?:string, author?:string, year?:number|null, preprint?:boolean}} paper - author: the first author's surname
     */
    const titleDOIs = new Map();
    function doiByTitle({ title, author, year, preprint = false } = {}) {
      const t = M.normalize(title || "");
      const surname = M.normalize(author || "");
      if (t.split(" ").length < 3 || !surname) return Promise.resolve(null);
      const key = `${t}|${surname}|${year || ""}|${preprint ? "p" : ""}`;
      if (!titleDOIs.has(key)) {
        const q = encodeURIComponent(`${title} ${author}`.slice(0, SEARCH_CHARS));
        const p = crossref(`/works?rows=10&select=${CROSSREF_SELECT}&query.bibliographic=${q}`).then((r) => {
          if (r.status !== 200) {
            titleDOIs.delete(key);
            return null;
          }
          // The title with its subtitle or without: Zotero keeps "Title: Subtitle", Crossref has them apart.
          const fits = ((r.json && r.json.message && r.json.message.items) || [])
            .filter((m) => m && !["component", "peer-review", "grant"].includes(m.type) && M.normalize((m.title && m.title[0]) || "") !== "")
            .filter((m) => M.normalize(m.title[0]) === t || M.normalize(`${m.title[0]} ${(m.subtitle && m.subtitle[0]) || ""}`) === t)
            .map(fromCrossref)
            .filter((w) => w && M.normalize(w.authors?.[0]?.family || "") === surname && (!year || !w.year || Math.abs(w.year - year) <= 1));
          const one = (ws) => {
            const dois = [...new Set(ws.map((w) => String(w.doi).toLowerCase()))];
            return dois.length === 1 ? dois[0] : null;
          };
          return one(fits) || one(fits.filter((w) => (w.type === "posted-content") === !!preprint));
        });
        titleDOIs.set(key, p);
      }
      return titleDOIs.get(key);
    }

    async function europePMC(query, size, notes, checked) {
      const url = `${EUROPE_PMC}?format=json&resultType=lite&pageSize=${size}&query=${encodeURIComponent(query)}`;
      const r = await bestEffort("Europe PMC", europePMCQueue, url, notes, checked);
      return r && r.status === 200 ? ((r.json && r.json.resultList && r.json.resultList.result) || []).map(fromEuropePMC).filter(Boolean) : null;
    }

    async function europePMCByPMID(pmid, notes, checked) {
      return (await europePMC(`EXT_ID:${pmid} AND SRC:MED`, 1, notes, checked)) || [];
    }

    /** By title: the title as a phrase, then (no hit) its key words, all of them in the title, then (no hit) the same
     * words with one wrong letter allowed in each: a PDF's text can lose one ("infltration", where "fi" was a ligature). */
    async function europePMCSearch(title, notes, checked) {
      const t = title.replace(/["()\[\]{}:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 250);
      if (t.split(" ").length < 3) return [];
      const hits = await europePMC(`TITLE:"${t}"`, 5, notes, checked);
      if (hits === null || hits.length) return hits || [];
      const kw = M.keyWords(t).slice(0, 10);
      if (kw.length < 3) return [];
      const all = await europePMC(`TITLE:(${kw.join(" AND ")})`, 5, notes, checked);
      if (all === null || all.length) return all || [];
      return (await europePMC(`TITLE:(${kw.map((w) => `${w}~1`).join(" AND ")})`, 5, notes, checked)) || [];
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

    /** A book by its ISBN at Open Library: the work, with that ISBN (the edition the page named). */
    async function openLibraryByISBN(isbn, notes, checked) {
      const url = `${OPEN_LIBRARY}/search.json?isbn=${encodeURIComponent(isbn)}&limit=1&fields=${OPEN_LIBRARY_FIELDS}`;
      const r = await bestEffort("Open Library", openLibraryQueue, url, notes, checked);
      return r && r.status === 200 ? ((r.json && r.json.docs) || []).map(fromOpenLibrary).filter(Boolean).map((w) => ({ ...w, isbn })) : [];
    }

    /**
     * Keenable's web search for a reference no catalogue had, when the reader turned it on: the pages it finds, as
     * { url, title, snippet }. With the reader's key when there is one (in a header), else Keenable's keyless search
     * (an app names itself there). Null when it refuses or doesn't answer.
     */
    async function keenableSearch(query, notes, checked) {
      const held = refusing("Keenable", "all");
      if (held) {
        notes.set("Keenable", held.why);
        return null;
      }
      const key = String(prefs().keenableKey || "").trim();
      const url = key ? KEENABLE : `${KEENABLE}/public`;
      const headers = { "Content-Type": "application/json", Accept: "application/json", ...(key ? { "X-API-Key": key } : { "X-Keenable-Title": "Source Finder for Zotero" }) };
      const r = await keenableQueue(() => request(url, { method: "POST", headers, body: JSON.stringify({ query: query.slice(0, 300), max_results: 8 }) }));
      log(`${r.status} ${url}`);
      if (r.status === 200) {
        checked.add("Keenable");
        return ((r.json && r.json.results) || []).map((x) => ({ url: x.url || "", title: x.title || "", snippet: x.snippet || "" }));
      }
      if (r.status === 429 || r.status === 402) {
        // Its allowance for the hour (no key) or the month (a key) used up: skipped for a while.
        const after = Number(header(r, "retry-after")) || 0;
        refusals.set("Keenable", { why: r.status === 402 ? "daily" : "busy", until: now() + Math.max(after, r.status === 402 ? 3600 : 600) * 1000, scope: "all" });
        notes.set("Keenable", r.status === 402 ? "daily" : "busy");
        return null;
      }
      fail(notes, "Keenable", r);
      return null;
    }

    /** The identifiers the pages Keenable finds for a reference name, in their order: at most a few of each. */
    async function webLeads(text, notes, checked) {
      const query = M.stripLabel(text).replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
      const pages = await keenableSearch(query, notes, checked);
      const out = { dois: [], isbns: [], pmids: [], pmcids: [] };
      for (const page of pages || []) {
        const ids = M.idsOnPage(page);
        for (const k of Object.keys(out)) for (const v of ids[k]) if (!out[k].includes(v)) out[k].push(v);
      }
      return { dois: out.dois.slice(0, 3), isbns: out.isbns.slice(0, 2), pmids: out.pmids.slice(0, 2), pmcids: out.pmcids.slice(0, 1) };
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
     * @param {{onStep?: (service:string) => void, hints?: {dois?:string[], pmids?:string[], arxiv?:string|null, index?:number|null},
     *   citingDOI?: string|null}} [options] - onStep is told each source as it is asked; hints are the identifiers in
     *   the links over the reference (match.js idsOfLinks) and its printed number; citingDOI is the DOI of the paper
     *   whose reference it is, for its publisher's deposited list
     * @returns {Promise<(
     *   {status:'found', work:object, by:string} |
     *   {status:'choose', candidates:{work:object, by:string, score:number}[]} |
     *   {status:'not-found'} |
     *   {status:'unchecked', services:string[], limited:string[]}
     * ) & {checked:string[], skipped:{service:string, why:string, until:number|null}[]}>}
     *   checked: the sources that answered; skipped: those that refused ("limited", "busy", "daily") or didn't
     *   answer ("down").
     */
    async function resolve(entry, { onStep, hints = {}, citingDOI = null, citing = null } = {}) {
      let text = M.stripLabel(entry).slice(0, 1200);
      const notes = new Map();
      const checked = new Set();
      const step = (service) => {
        try {
          onStep?.(service);
        } catch {}
      };
      // Identifiers the reference points to without printing them: the links over it in the PDF, and the DOI its
      // publisher matched to it in the list it deposited. Checked like a printed DOI: the record's title must be in
      // the reference.
      const linked = (hints.dois || []).map((d) => String(d).toLowerCase());
      let listed = [];
      let listFrom = "publisher's list";
      // The title of the reference as its list gives it, when its entry there has no DOI: spelt without the PDF's
      // glued words ("ofovarian") or a line's lost letter, so searched by too.
      let listedTitle = null;
      const printed = M.doiReadings(text).slice(0, 3);
      // A paper with no DOI in Zotero: its DOI by its title, for its reference list.
      if (!citingDOI && citing) citingDOI = await doiByTitle(citing).catch(() => null);
      if (citingDOI) {
        try {
          // Its printed number, from the reader or else from its label ("12.", "[12]").
          const label = /^\s*\[?(\d{1,4})[\].)]?\s/.exec(String(entry));
          const index = Number.isInteger(hints.index) ? hints.index : label ? Number(label[1]) : null;
          const { list, ordered, from } = await referenceList(citingDOI);
          listFrom = from || listFrom;
          // A reference cut short: searched and judged with the publisher's own text of it. A list in no order
          // (Semantic Scholar's) is paired by fit alone, never by number.
          const rest = ordered ? M.depositedCompletion(entry, list, index) : null;
          if (rest) text = `${text} ${rest}`.slice(0, 1200);
          listed = M.depositedDOIs(rest ? `${entry} ${rest}` : entry, list, ordered ? index : null);
          const paired = listed.length ? null : M.depositedFor(rest ? `${entry} ${rest}` : entry, list, ordered ? index : null);
          if (paired) listedTitle = paired["article-title"] || paired["volume-title"] || (paired.unstructured ? M.titleGuess(paired.unstructured) : null);
        } catch {}
      }
      const ids = {
        dois: [...new Set([...linked, ...listed])],
        pmids: [...new Set([...(hints.pmids || []), M.pmidOf(text)].filter(Boolean).map(String))],
      };
      const pool = [];
      const best = () => M.rank(text, pool, ids);
      const strong = () => best().find((x) => x.level === "strong");

      // 1. The DOI the reference prints, each reading in turn, then the ones it points to; OpenAlex for DOIs Crossref
      //    does not hold (DataCite).
      for (const doi of [...new Set([...printed, ...ids.dois])]) {
        step("Crossref");
        let c = await crossrefByDOI(doi, notes, checked);
        if (!c) {
          step("OpenAlex");
          c = await openAlexByDOI(doi, notes, checked);
        }
        if (c) pool.push(c);
        if (strong()) break;
      }
      // 1b. A PubMed ID, printed or linked: its record at Europe PMC (with its DOI when it has one).
      for (const pmid of ids.pmids.slice(0, 2)) {
        if (strong()) break;
        step("Europe PMC");
        pool.push(...(await europePMCByPMID(pmid, notes, checked)));
      }
      // 2. An arXiv number: its DataCite DOI, through OpenAlex.
      const arxiv = M.arxivId(text) || hints.arxiv || null;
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
      // 4–7. By title: Europe PMC (free, no daily allowance), OpenAlex, then Semantic Scholar's title match, then
      //      Open Library for what reads like a book.
      const title = M.titleGuess(text);
      const titles = [title, listedTitle].filter((t, k, all) => t && all.findIndex((u) => u && M.normalize(u) === M.normalize(t)) === k);
      for (const t of titles) {
        if (strong()) break;
        step("Europe PMC");
        pool.push(...(await europePMCSearch(t, notes, checked)));
      }
      // OpenAlex (a search counts against the day's allowance) and Semantic Scholar (one slow pool) once: by the list's
      // title when there is one, spelt as the publisher has it.
      const once = listedTitle || title;
      if (once && !strong()) {
        step("OpenAlex");
        pool.push(...(await openAlexSearch(once, notes, checked)));
      }
      if (once && !strong()) {
        step("Semantic Scholar");
        pool.push(...(await semanticScholarMatch(once, notes, checked)));
      }
      if (title && !strong() && bookLike(text)) {
        step("Open Library");
        pool.push(...(await openLibrarySearch(text, title, notes, checked)));
      }
      // 8. Last, when the reader turned it on: the web, through Keenable. Only the identifiers the pages it finds name
      //    are taken (a DOI, an ISBN, a PubMed ID), and each record is fetched from its catalogue and judged like any
      //    search hit: a web page is a lead, never evidence.
      if (!strong() && prefs().keenable) {
        step("Keenable");
        const leads = await webLeads(text, notes, checked);
        for (const doi of leads.dois) {
          if (strong()) break;
          step("Crossref");
          const c = (await crossrefByDOI(doi, notes, checked)) || (await openAlexByDOI(doi, notes, checked));
          if (c) pool.push(c);
        }
        for (const isbn of leads.isbns) {
          if (strong()) break;
          step("Open Library");
          pool.push(...(await openLibraryByISBN(isbn, notes, checked)));
        }
        for (const pmid of leads.pmids) {
          if (strong()) break;
          step("Europe PMC");
          pool.push(...(await europePMCByPMID(pmid, notes, checked)));
        }
        for (const pmcid of leads.pmcids) {
          if (strong()) break;
          step("Europe PMC");
          pool.push(...((await europePMC(`PMCID:${pmcid}`, 1, notes, checked)) || []));
        }
      }

      const extra = report(notes, checked);
      const ranked = best();
      const top = ranked[0];
      // The same work under two DOIs (preprint and published version): the best fit, which names the reference's.
      if (top && top.level === "strong") {
        const doi = String(top.work.doi || "").toLowerCase();
        const via = printed.includes(doi)
          ? "printed DOI"
          : linked.includes(doi)
            ? "PDF link"
            : listed.includes(doi)
              ? listFrom
              : top.work.pmid && ids.pmids.includes(String(top.work.pmid))
                ? "PubMed ID"
                : "search";
        return { status: "found", work: top.work, by: top.by, via, ...extra };
      }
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
        keenable: !!prefs().keenable,
      };
    }

    return { resolve, preprintOf, checkOpenAlex, status, crossrefByDOI, crossrefSearch, openAlexSearch, europePMCSearch, depositedList, s2References, openAlexReferences, referenceList, doiByTitle };
  }

  const api = { createLookup, fromCrossref, fromOpenAlex, fromSemanticScholar, fromS2Reference, fromOpenAlexReference, fromOpenLibrary, fromEuropePMC, arxivEntries };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SFLookup = api;
})(this);
