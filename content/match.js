// Matching a reference as printed in a PDF to a catalogue record, by rule (no model).
//
// A wrong match is worse than a miss: it would import the wrong paper and link the reference to it. So a record is
// accepted on its own only on strong evidence, and anything weaker is shown to the reader to confirm:
//   strong  the DOI printed in the reference, with the record's title words in the reference too (a DOI from a
//           neighbouring reference glued onto this one must not win), or the record's whole title inside the
//           reference, its first author's surname present, and no year that contradicts it
//   weak    most of the title's words and the author or the year: "Is this it?"
//
// Pure functions. bootstrap.js loads this file into Zotero; the Node tests require it.
(function (root) {
  "use strict";

  // ---------- text

  /** Lower case, accents and ligatures folded, curly quotes straightened. */
  // Letters with no accent to take off: spelt out as a reader writes them without it ("Bøyum" as "Boyum").
  const PLAIN = { ø: "o", Ø: "O", ł: "l", Ł: "L", æ: "ae", Æ: "AE", œ: "oe", Œ: "OE", ß: "ss", đ: "d", Đ: "D", ð: "d", Ð: "D", þ: "th", Þ: "Th", ı: "i" };
  function fold(s) {
    return String(s ?? "")
      .replace(/[øØłŁæÆœŒßđĐðÐþÞı]/g, (c) => PLAIN[c])
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[‘’‚‛′]/g, "'")
      .replace(/[“”„‟″]/g, '"')
      .replace(/[‐-―−]/g, "-")
      .toLowerCase();
  }

  /** Words only: letters and digits, single spaces. A word broken at a line end ("musculo- skeletal") is joined. */
  function normalize(s) {
    return fold(s)
      .replace(/([a-z])-\s+([a-z])/g, "$1$2")
      .replace(/<[^>]+>/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  const squash = (s) => normalize(s).replace(/ /g, "");

  /** a and b differ by one letter at most: one added, dropped or changed. */
  function oneLetterOff(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }

  /**
   * A title (normalized) inside a reference (normalized), word for word, but for a long word or two a letter off: a
   * PDF's text can lose a letter ("infltration", where "fi" was one glyph). One such word in eight, at least one; only
   * words of six letters or more, and never one with a digit, so "Part 1" is never "Part 2" nor 2017 2018.
   */
  function nearlyInside(e, t) {
    const tw = t.split(" ");
    const ew = e.split(" ");
    if (tw.length < 5) return false;
    const allow = Math.max(1, Math.floor(tw.length / 8));
    for (let s = 0; s + tw.length <= ew.length; s++) {
      let off = 0;
      for (let k = 0; k < tw.length && off <= allow; k++) {
        const a = ew[s + k];
        const b = tw[k];
        if (a === b) continue;
        off += b.length >= 6 && /^[a-z]+$/.test(a) && /^[a-z]+$/.test(b) && oneLetterOff(a, b) ? 1 : allow + 1;
      }
      if (off <= allow) return true;
    }
    return false;
  }

  const STOP = new Set(
    "a an and are as at be by de del der des di du el en et for from has have i in is it la le les of on or than that the their this to und von was we were what when which with".split(
      " ",
    ),
  );

  /** The words of a title that carry meaning: four letters or more, or any number. */
  function keyWords(s) {
    return normalize(s)
      .split(" ")
      .filter((w) => w && !STOP.has(w) && (w.length >= 4 || /\d/.test(w)));
  }

  /** "12. Smith J..." or "[12] Smith J..." → "Smith J...": the printed label is not part of the reference. */
  function stripLabel(text) {
    return String(text ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^(?:\[\s*\d{1,4}\s*\]|\(\s*\d{1,4}\s*\)|\d{1,4}\s*[.)]|\d{1,4}\s+(?=[A-Z]))\s*/, "");
  }

  // ---------- identifiers

  const DOI_AT = /\b10\.\d{4,9}\/[^\s"<>]+/i;
  const TAIL = /[.,;:\]'"’”]+$/;
  const PAGE_WORD = /\/(?:full|abstract|pdf|epdf|pdfdirect|fulltext|full-text|html|meta|summary|references|figures)\/?$/i;

  function trimDOI(d) {
    let v = d.replace(TAIL, "");
    // A closing bracket belongs to the DOI only when the DOI opened it: "10.1016/s0021-9290(03)00010-1" keeps its own.
    while (v.endsWith(")") && (v.match(/\(/g) || []).length < (v.match(/\)/g) || []).length) {
      v = v.slice(0, -1).replace(TAIL, "");
    }
    return v.toLowerCase();
  }

  /**
   * Readings of the DOI a reference prints, most likely first, lower case. Only the first DOI is read: a second one
   * belongs to another reference glued onto this one. A reference list is set in narrow columns, so a long DOI is
   * often broken across lines and reads "10.1038/s41467- 023-41217-6"; the mended reading comes first and the
   * reading as written second, and the caller keeps the first one a catalogue knows.
   */
  function doiReadings(text) {
    const out = [];
    const add = (d) => {
      const v = trimDOI(d);
      // A publisher's address can go on past the DOI to name a page: ".../doi/10.1002/14651858.CD013518.pub2/full"
      // (Cochrane, Frontiers, Wiley). The reading without that word comes first, as written second.
      let core = v;
      while (PAGE_WORD.test(core)) core = core.replace(PAGE_WORD, "");
      for (const x of [core, v]) if (/^10\.\d{4,9}\/\S+$/.test(x) && !out.includes(x)) out.push(x);
    };
    const s = String(text ?? "");
    const m = DOI_AT.exec(s);
    if (!m) return out;
    const raw = m[0];
    const rest = s.slice(m.index + raw.length);
    const next = /^\s+([^\s"<>]+)/.exec(rest)?.[1] ?? "";
    const isYear = (w) => /^(?:1[5-9]|20)\d\d[.,;]?$/.test(w);
    const remainder = next && /^[-./_]?[\w()./-]*\d[\w()./-]*[.,;]?$/.test(next) && !isYear(next) && !/^pmid/i.test(next);
    if (remainder && (/[-./_(]$/.test(raw) || /^[-./_]/.test(next))) {
      add(raw + next);
      if (raw.endsWith("-")) add(raw.slice(0, -1) + next); // the hyphen was the printer's, not the DOI's
    }
    add(raw);
    return out;
  }

  /** The arXiv number a reference prints ("arXiv:1706.03762", "arxiv.org/abs/1706.03762v2"), or null. */
  function arxivId(text) {
    const s = String(text ?? "");
    const m = /arxiv[:\s./a-z]*?(\d{4}\.\d{4,5})(?:v\d+)?/i.exec(s);
    if (m) return m[1];
    // "CoRR, abs/1409.0473": CoRR is arXiv's computer-science section.
    const corr = /\bCoRR\b[,\s]*(?:abs\/)?(\d{4}\.\d{4,5})/i.exec(s);
    if (corr) return corr[1];
    const old = /arxiv[:\s]+([a-z-]+(?:\.[a-z]{2})?\/\d{7})/i.exec(s);
    return old ? old[1].toLowerCase() : null;
  }

  /** Years printed in a reference, outside its DOI and web addresses. */
  function yearsIn(text) {
    const s = String(text ?? "")
      .replace(/\b10\.\d{4,9}\/\S+/g, " ")
      .replace(/https?:\/\/\S+/g, " ");
    const max = new Date().getFullYear() + 1;
    const out = [];
    // Not inside a number ("0.1968", "123/2019"), but after a word whose space the PDF lost ("Investig.1968"; not "pp.1890").
    for (const m of s.matchAll(/(?:(?<![\d/.])|(?<=\p{L}{2}\.)(?<!\bpp\.))(1[89]\d\d|20\d\d)(?![\d/])/gu)) {
      const y = Number(m[1]);
      if (y >= 1800 && y <= max && !out.includes(y)) out.push(y);
    }
    return out;
  }

  /**
   * The likeliest title in a reference, for a title search: the sentence with the most words, counting against
   * commas and initials (author lists are full of both). Null when nothing reads like a title.
   */
  // A run of names: "Łukasz Kaiser and Samy Bengio", "Vinyals & Kaiser, Koo, and Hinton".
  const NAME_WORD = /^(?:\p{Lu}[\p{L}'’-]*\.?|and|&|et|al\.?|van|von|de|der|den|da|dos|del|la|le|di)$/u;
  // Where a work appeared, not what it is called.
  const VENUE = /^In\s+\p{Lu}|\b(?:Proceedings|Proc\.|Conference|Workshop|Symposium|Advances in|Transactions|arXiv|CoRR|preprint)\b/u;

  // What a reference says the work is, not part of its title: "(Doctoral dissertation)", "[Data set]".
  const DESCRIPTOR = /\s*[([](?:doctoral dissertation|ph\.?\s?d\.? (?:thesis|dissertation)|master'?s thesis|thesis|data ?set|computer software|software|computer program)[^)\]]*[)\]]/gi;
  // A year on its own, "(1962)" or "1962": in author–year styles the title comes next.
  const YEAR_ALONE = /(?:^|\()(?:1[5-9]|20)\d\d[a-z]?\)?$|\(n\.d\.\)$/;

  function titleGuess(text) {
    const s = stripLabel(text)
      .replace(/\b10\.\d{4,9}\/\S+/g, " ")
      .replace(/https?:\/\/\S+/g, " ")
      .replace(DESCRIPTOR, "");
    let best = null;
    let index = 0;
    let afterYear = false;
    for (const seg of s.split(/(?<=[.?!])\s+(?=[A-Z0-9"“'‘(\p{Lu}])|[“”"]/u)) {
      const raw = seg.trim().replace(/[.,;:]+$/, "");
      const t = raw.replace(/,\s*(?:19|20)\d\d$/, "");
      if (!t) continue;
      // The segment right after the year ("Goodfellow, I., … (2016). Deep learning. Cambridge, MA: MIT Press.") is
      // the title in author–year styles, however short; the place and publisher after it are not.
      const titleSlot = afterYear;
      afterYear = YEAR_ALONE.test(raw);
      const words = t.split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w)).length;
      const commas = (t.match(/,/g) || []).length;
      const initials = (t.match(/\b[A-Z]{1,3}\b(?![a-z])/g) || []).length;
      let score = words - 2 * commas - 2 * initials;
      const tokens = t.split(/\s+/).map((w) => w.replace(/[,;]$/, ""));
      const names = tokens.length >= 2 && tokens.every((w) => NAME_WORD.test(w)) && (/\s(?:and|&)\s/.test(t) || commas >= 1);
      // The authors come first. Later, a short run of capitalised words joined by "and" may be a title ("Pride and
      // Prejudice"); a longer list of names is still a list of names.
      if (names && (index === 0 || commas >= 2)) score -= index === 0 ? 100 : 6;
      if (VENUE.test(t)) score -= 4;
      if (titleSlot && !names) score += 3;
      if ((words >= 3 || (titleSlot && words >= 2)) && (!best || score > best.score)) best = { t, score };
      index++;
    }
    return best && best.score >= 3 ? best.t.slice(0, 250) : null;
  }

  // ---------- deciding

  const SKIP_TYPES = new Set(["component", "peer-review", "grant", "journal-issue", "journal-volume", "journal"]);

  /** Whether a surname occurs in the reference as a word (accents ignored; "van der Berg" as a run of words). */
  function hasName(entryNorm, family) {
    const f = normalize(family);
    if (!f || f.length < 2) return false;
    return ` ${entryNorm} `.includes(` ${f} `);
  }

  /**
   * Whether a surname is the reference's first author: in the name before the first comma, "and" or "&"
   * ("Pandy MG,", "Jimmy Lei Ba,", "Hochreiter, S.", "Diederik Kingma and").
   */
  function leadsWith(entry, family) {
    const f = normalize(family);
    if (!f || f.length < 2) return false;
    const chunk = stripLabel(entry).split(/[,;]|\s(?:and|&)\s/)[0];
    const head = normalize(chunk).split(" ").slice(0, 3 + f.split(" ").length).join(" ");
    return ` ${head} `.includes(` ${f} `);
  }

  const ORG_NAME = /\b(?:group|collaboration|collaborators|consortium|committee|investigators|network|society|association|organi[sz]ation|council|panel|task force|working party)\b/i;
  /** Whether an author is a body, not a person: marked so ({ org: true }), or a name of several words that says so. */
  const isOrg = (a) => !!a?.org || (/\s/.test(String(a?.family ?? "").trim()) && ORG_NAME.test(a.family));

  /**
   * The names a reference may lead with: the first author, and when that is a body ("Cochrane Airways Group", which
   * Crossref puts before the people) the first person too, since references cite the people.
   */
  function leadNames(authors) {
    const list = authors || [];
    const first = list[0]?.family ?? "";
    if (!isOrg(list[0])) return [first];
    const person = list.find((a) => a?.family && !isOrg(a))?.family;
    return person ? [first, person] : [first];
  }

  // A conference or a proceedings volume, where the reference names one as its venue.
  const EVENT = /\b(?:conference|proceedings|symposium|workshop|congress)\b/i;
  const arxivOfDOI = (doi) => {
    const m = /^10\.48550\/arxiv\.(.+)$/i.exec(String(doi || ""));
    return m ? m[1].toLowerCase().replace(/v\d+$/, "") : null;
  };
  /** A record's arXiv number: the one it names, or its arXiv DOI's. arXiv serves every paper free. */
  const arxivOf = (work) => (work?.arxiv ? String(work.arxiv).toLowerCase().replace(/v\d+$/, "") : null) || arxivOfDOI(work?.doi);

  const BOOK_TYPES = new Set(["book", "edited-book", "monograph", "reference-book", "book-set", "book-series"]);

  // What a reference to a whole book prints: a publisher ("Cambridge University Press", "McGraw-Hill") or an edition
  // ("2nd ed."). It may cite pages of it ("pp. 99–106") and still be a book.
  const PUBLISHER =
    /\b(?:press|publish(?:ers?|ing)|verlag|books)\b|\b\d+(?:st|nd|rd|th)\s+ed(?:ition|n)?\b|\b(?:mcgraw[- ]hill|wiley|elsevier|springer|crc|addison[- ]wesley|prentice[- ]hall|butterworth|heinemann|routledge|taylor\s*&\s*francis)\b/i;
  // What an article or a chapter prints: a volume and issue, a volume and its pages, a journal, a proceedings, "In:".
  const NOT_WHOLE_BOOK = /\b\d+\s*\(\s*[\d–-]+\s*\)|\bvol(?:ume)?\.?\s*\d|\b\d+\s*:\s*\d+\s*[-–]\s*\d+|\b(?:journal|proceedings|conference|transactions|letters|arxiv|preprint)\b|(?:^|[\s.,;])in:|\bIn\s+(?:\p{Lu}\p{L}*,|\p{Lu}\.)/iu;
  /** Whether a reference cites a whole book: it names a publisher or an edition, and nothing of an article or a chapter. */
  function readsLikeBook(text) {
    const s = stripLabel(text);
    return PUBLISHER.test(s) && !NOT_WHOLE_BOOK.test(s);
  }
  const ARTICLE_TYPES = new Set(["journal-article", "article"]);

  /** Whether the record is the book that holds the chapter the reference cites. */
  function inBook(entry, cand) {
    const s = fold(entry);
    const at = s.indexOf(fold(cand.title).slice(0, 30));
    const marker = /(?:^|[\s.,;])in[:\s]/.exec(s);
    const edited = /\b(?:eds?\.|editors?|edited by|\(eds?\.?\)|hrsg)/.test(s);
    if (!marker || !edited) return false;
    return BOOK_TYPES.has(cand.type) || (at >= 0 && at > marker.index);
  }

  /**
   * How well a catalogue record fits a reference.
   * @param {string} entry - the reference as printed
   * @param {{doi?:string,title?:string,authors?:{family:string}[],year?:number,type?:string,container?:string,pmid?:string}} cand
   * @param {{dois?:string[], pmids?:string[]}} [hints] - identifiers the reference doesn't print but points to: the
   *   links over it in the PDF, the publisher's own match in its deposited reference list. They count as printed.
   * @returns {{level:'strong'|'weak'|'none', by:string, score:number}}
   */
  function judge(entry, cand, hints) {
    const none = (by) => ({ level: "none", by, score: 0 });
    if (!cand || !cand.title) return none("no title");
    if (cand.type && SKIP_TYPES.has(cand.type)) return none(`type ${cand.type}`);
    const e = normalize(stripLabel(entry));
    const eWords = new Set(e.split(" "));
    const t = normalize(cand.title);
    const kw = keyWords(cand.title);
    const share = kw.length ? kw.filter((w) => eWords.has(w)).length / kw.length : 0;
    const long = t.split(" ").length >= 4 || t.length >= 25;
    const inside = long && (` ${e} `.includes(` ${t} `) || (squash(cand.title).length >= 20 && squash(entry).includes(squash(cand.title))) || nearlyInside(e, t));
    const leads = leadNames(cand.authors);
    const first = leads[0];
    const authorOk = leads.some((n) => hasName(e, n));
    const years = yearsIn(entry);
    // A book's record may know the year of every edition (Open Library's): the year printed is fine if any edition has it.
    const candYears = [...new Set([cand.year, ...(cand.years || [])].filter(Number.isInteger))];
    const yearOk = !candYears.length || !years.length ? null : years.some((y) => candYears.some((c) => Math.abs(y - c) <= 1));
    const containerOk = !!cand.container && normalize(cand.container).length >= 4 && ` ${e} `.includes(` ${normalize(cand.container)} `);
    const doi = String(cand.doi || "").toLowerCase();
    const pmidEq = !!cand.pmid && !!hints?.pmids?.includes(String(cand.pmid));
    const doiEq = (!!doi && (doiReadings(entry).includes(doi) || !!hints?.dois?.includes(doi))) || pmidEq;
    const printedArxiv = arxivId(entry);
    const arxivEq = !doiEq && !!printedArxiv && (String(cand.arxiv || "").toLowerCase() === printedArxiv.toLowerCase() || arxivOfDOI(cand.doi) === printedArxiv.toLowerCase());
    const idEq = doiEq || arxivEq;
    const score = share + (inside ? 0.5 : 0) + (authorOk ? 0.3 : 0) + (yearOk ? 0.2 : 0) + (containerOk ? 0.1 : 0) + (idEq ? 1 : 0);

    const idBy = pmidEq ? "pmid" : doiEq ? "doi" : "arxiv";
    if (idEq && share >= 0.5) return { level: "strong", by: idBy, score };
    // The PDF's text can glue a line's last word to the next ("communicativedevelopment"): with an identifier behind
    // the record, and its first author and year in the reference, such words count too.
    const squashed = squash(entry);
    const glued = kw.length ? kw.filter((w) => eWords.has(w) || (w.length >= 5 && squashed.includes(w))).length / kw.length : 0;
    if (idEq && glued >= 0.5 && authorOk && yearOk !== false) return { level: "strong", by: idBy, score };
    if (idEq) return { level: "weak", by: `${idBy}, other title`, score };
    // A chapter cited "In: Roe B, editor. The Big Book…": the book's title is inside the reference and its editor's
    // name too, yet the book is not the work cited. Shown, labelled, never accepted on its own.
    if (inside && inBook(entry, cand)) return { level: "weak", by: "the book it is in", score };
    // A reference to a book, and a journal article with its title: a review of the book, most often ("Cellular Solids:
    // Structure and Properties", reviewed in Materials Science and Engineering in 1990). Shown, never accepted on its own.
    const book = readsLikeBook(entry);
    if (inside && book && ARTICLE_TYPES.has(cand.type)) return { level: "weak", by: "an article with the book's title", score };
    if (inside && authorOk && yearOk !== false) return { level: "strong", by: "title", score };
    // The book cited, in a printing a year or three from the one the reference names (Cambridge's record of the 1997
    // edition, cited as its 1999 reprint): its whole title, its first author leading the reference.
    const bookRecord = BOOK_TYPES.has(cand.type) || cand.source === "Open Library";
    const near = years.length && candYears.length && years.some((y) => candYears.some((c) => Math.abs(y - c) <= 3));
    if (inside && book && bookRecord && first && leadsWith(entry, first) && near) return { level: "strong", by: "title, another printing", score };
    // A record whose title is the reference's whole title and then a subtitle the reference leaves out ("Isolation of
    // mononuclear cells and granulocytes from human blood. Isolation of mononuclear cells by one centrifugation…"):
    // the same work when its first author leads the reference and the printed year is its year.
    const printedTitle = normalize(titleGuess(entry) || "");
    const subtitled = printedTitle.split(" ").length >= 5 && t.startsWith(`${printedTitle} `) && t.length > printedTitle.length + 8;
    if (subtitled && first && leadsWith(entry, first) && yearOk === true && !inBook(entry, cand)) return { level: "strong", by: "title, and its subtitle", score };
    // A short title ("Measurement of Diversity", "Biological Feedback"), too short to count as inside the reference: the
    // very title the reference gives, by the author it leads with, in the year it prints.
    const shortExact = !long && t.split(" ").length >= 2 && printedTitle === t;
    if (shortExact && first && leadsWith(entry, first) && yearOk === true && !inBook(entry, cand) && !(book && ARTICLE_TYPES.has(cand.type)))
      return { level: "strong", by: "title, author and year", score };
    // A conference or proceedings record that only matches the venue the reference names: never offered.
    if (EVENT.test(cand.title) && !EVENT.test(titleGuess(entry) || "")) return none("a conference, not a paper");
    // Close but not certain: offered to the reader, never accepted. The first author must lead the reference; a record
    // with no authors needs the year and nearly the whole title.
    const hasAuthors = !!normalize(first);
    if (hasAuthors ? share >= 0.6 && leads.some((n) => leadsWith(entry, n)) : share >= 0.8 && yearOk === true)
      return { level: "weak", by: "close", score };
    return none("different");
  }

  /**
   * The best of several records for one reference: strong before weak, then by score. The same work from two
   * sources (by its DOI, or without one by title, first author and year) is offered once, as the record that fits
   * best, and of two that fit as well the one with an ISBN (a book from Open Library, which Zotero can add by it).
   */
  function rank(entry, cands, hints) {
    const order = { strong: 0, weak: 1 };
    // Above 0 when a fits better than b.
    const better = (a, b) => order[b.level] - order[a.level] || !!a.work.isbn - !!b.work.isbn || a.score - b.score;
    const keep = new Map();
    for (const c of cands) {
      const j = judge(entry, c, hints);
      if (j.level === "none") continue;
      const key = c.doi ? `doi:${String(c.doi).toLowerCase()}` : `t:${normalize(c.title)}|${normalize(c.authors?.[0]?.family ?? "")}|${c.year ?? ""}`;
      const x = { work: c, ...j };
      const had = keep.get(key);
      if (!had || better(x, had) > 0) keep.set(key, x);
    }
    return [...keep.values()].sort((a, b) => order[a.level] - order[b.level] || b.score - a.score);
  }

  /**
   * A selection that holds several numbered references ("3. … 4. … 5. …") split into them; anything else is one
   * reference. Labels must count up by one, so numbers inside a reference (volumes, pages) do not split it.
   */
  function splitSelection(text) {
    const s = String(text ?? "").replace(/\s+/g, " ").trim();
    const labels = [...s.matchAll(/(?:^|\s)(?:\[(\d{1,3})\]|(\d{1,3})\.)\s+(?=[A-ZÀ-ɏ])/g)].map((m) => ({
      n: Number(m[1] ?? m[2]),
      at: m.index + (m[0].startsWith(" ") ? 1 : 0),
    }));
    const runs = [];
    for (const l of labels) {
      const last = runs[runs.length - 1];
      if (last && l.n === last.n + 1) runs.push(l);
      else if (!runs.length && l.at === 0) runs.push(l);
    }
    if (runs.length < 2) return [s];
    return runs.map((l, i) => s.slice(l.at, runs[i + 1]?.at ?? s.length).trim());
  }

  /**
   * Whether selected text reads like a reference (and not like prose), so the popup offers a lookup only for
   * references: an identifier, or a year with an author written the way reference lists write them.
   */
  function looksLikeReference(text) {
    const s = String(text ?? "").replace(/\s+/g, " ").trim();
    if (s.length < 25 || s.length > 4000) return false;
    if (doiReadings(s).length || arxivId(s)) return true;
    if (!yearsIn(s).length || s.split(" ").length < 6) return false;
    // "Smith J," / "Smith JA." / "Smith, J." / "Smith, John," / "J. Smith,"
    return /(?:^|[\s(])[A-Z][A-Za-z'’-]+,?\s+(?:[A-Z]{1,3}\b[,.]?|[A-Z]\.\s?(?:[A-Z]\.)?)|(?:^|\s)[A-Z]\.\s?(?:[A-Z]\.\s?)?[A-Z][a-z'’-]+,|[A-Z][a-z'’-]+,\s+[A-Z][a-z]+,/.test(
      s,
    );
  }

  // ---------- identifiers a reference points to without printing them

  /**
   * The identifiers in the links over a reference (publishers link "[CrossRef]", "[PubMed]" and "DOI" to them):
   * { dois, pmids, arxiv }. Only the first DOI link counts, as for a printed DOI.
   */
  function idsOfLinks(urls) {
    const dois = [];
    const pmids = [];
    let arxiv = null;
    for (const raw of urls || []) {
      let u = String(raw || "").trim();
      try {
        u = decodeURIComponent(u);
      } catch {}
      const d = /^https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,9}\/\S+)$/i.exec(u);
      if (d && !dois.length) dois.push(trimDOI(d[1]));
      const p = /^https?:\/\/(?:www\.)?(?:ncbi\.nlm\.nih\.gov\/(?:pubmed|entrez\/query\.fcgi\?.*list_uids=)\/?|pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{1,9})\b/i.exec(u);
      if (p && !pmids.includes(p[1])) pmids.push(p[1]);
      const a = /^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/i.exec(u);
      if (a && !arxiv) arxiv = a[1];
    }
    return { dois, pmids, arxiv };
  }

  /** The PubMed ID a reference prints ("PMID: 18018689"), or null. */
  function pmidOf(text) {
    const m = /\bPMID:?\s*(\d{1,9})\b/i.exec(String(text ?? ""));
    return m ? m[1] : null;
  }

  /**
   * One entry of the reference list a publisher deposited with Crossref, as { doi, text, title, author, year }.
   * The text is the entry as the publisher printed it when it gave that, else its fields one after another.
   */
  function depositedEntry(r) {
    const doi = r && r.DOI ? String(r.DOI).toLowerCase() : null;
    const title = (r && (r["article-title"] || r["volume-title"] || r["series-title"])) || "";
    const parts = [r?.author, r?.year, title, r?.["journal-title"], r?.volume, r?.["first-page"]].filter(Boolean);
    // An entry deposited only as text ("Koh Y, Lee JM, … 2019."): its first name and its year, from the text.
    const text = String(r?.unstructured || "");
    const author = String(r?.author || (text ? text.split(/[,.(;]/)[0] : ""));
    const year = Number.parseInt(r?.year, 10) || (text ? yearsIn(text)[0] : null) || null;
    return { doi, text: String(r?.unstructured || parts.join(" ")), title: String(title), author, year };
  }

  /** The surname in a deposited author field, which comes as "Miow", "QH Miow" or "Kuo T.C.": its first word that isn't initials. */
  function surnameOf(author) {
    return (
      String(author || "")
        .split(/[\s,.;]+/)
        .find((w) => /\p{Ll}/u.test(w) && w.length >= 2) || ""
    );
  }

  /** How surely a deposited entry is this printed reference: 2 sure, 1 likely, 0 not. */
  function depositedFit(entry, d) {
    const e = normalize(stripLabel(entry));
    const eWords = new Set(e.split(" "));
    const squashed = squash(entry);
    if (d.title && squash(d.title).length >= 15 && squashed.includes(squash(d.title))) return 2;
    const years = yearsIn(entry);
    const yearOk = d.year ? years.some((y) => Math.abs(y - d.year) <= 1) : null;
    const authorOk = d.author ? hasName(e, surnameOf(d.author)) : null;
    const kw = keyWords(d.text);
    const share = kw.length ? kw.filter((w) => eWords.has(w)).length / kw.length : 0;
    if (share >= 0.7 && yearOk !== false) return 2;
    if (authorOk && yearOk && share >= 0.4) return 2;
    if ((authorOk || yearOk) && share >= 0.3) return 1;
    return 0;
  }

  /**
   * The DOIs the publisher's deposited list gives for a printed reference: the entry in the same place in the list
   * when it fits at all (lists are deposited in printed order), else the one entry that fits surely. An entry in its
   * place that surely is it but has no DOI gives none: another entry by the same group of authors, which can fit
   * surely on their names alone, never lends it its DOI.
   * @param {string} entry - the reference as printed
   * @param {object[]} deposited - Crossref's "reference" list for the citing paper
   * @param {number|null} index - the reference's printed number
   */
  function depositedDOIs(entry, deposited, index) {
    const list = (deposited || []).map(depositedEntry);
    if (!list.length) return [];
    const at = Number.isInteger(index) && index >= 1 && index <= list.length ? list[index - 1] : null;
    const fitAt = at ? depositedFit(entry, at) : 0;
    if (at && at.doi && fitAt >= 1) return [at.doi];
    if (at && fitAt === 2) return [];
    const sure = list.filter((d) => depositedFit(entry, d) === 2);
    return sure.length === 1 && sure[0].doi ? [sure[0].doi] : [];
  }

  /**
   * The publisher's own text of a printed reference that was cut short (Zotero's reader sometimes stops the last
   * entry of a list mid-title): the entry at the same number in its deposited list, when the printed text has no year
   * and holds that entry's author. Null when the printed reference looks whole or nothing fits.
   */
  function depositedCompletion(entry, deposited, index) {
    if (!Number.isInteger(index) || index < 1 || !deposited || index > deposited.length) return null;
    if (yearsIn(entry).length) return null;
    const at = depositedEntry(deposited[index - 1]);
    const surname = surnameOf(at.author);
    if (!surname || !hasName(normalize(stripLabel(entry)), surname)) return null;
    return at.text || null;
  }

  /**
   * The references in the publisher's deposited list that Zotero's reader didn't find in the PDF: each deposited entry
   * no detected reference fits, even only likely (an unsure pair counts as found, so no reference is looked up twice).
   * @param {{text:string,index?:number|null}[]} detected - the references Zotero found in the PDF
   * @param {object[]} deposited - Crossref's "reference" list for the citing paper
   * @returns {{text:string,index:number,doi:string|null,deposited:object}[]} in the list's order, numbered by place
   */
  function depositedExtras(detected, deposited) {
    const refs = detected || [];
    const list = (deposited || []).map(depositedEntry);
    const n = list.length;
    const claimed = new Set();
    // Numbered references whose numbers line up with the list (most fit the entry at their number): each is the
    // entry at its number, whatever its text (a reference cut short still holds its place).
    const placed = refs.filter((r) => Number.isInteger(r.index) && r.index >= 1 && r.index <= n);
    const fitting = placed.filter((r) => depositedFit(r.text, list[r.index - 1]) >= 1 || depositedCompletion(r.text, deposited, r.index));
    const aligned = placed.length >= 3 && fitting.length >= 0.8 * placed.length;
    const rest = [];
    for (const r of refs) {
      if (aligned && placed.includes(r)) claimed.add(r.index - 1);
      else rest.push(r);
    }
    // The others (unnumbered, or numbered in another order): each takes the one entry it fits best, if any fits.
    for (const r of rest) {
      let best = -1;
      let bestScore = 0;
      list.forEach((d, k) => {
        if (claimed.has(k)) return;
        const f = depositedFit(r.text, d);
        const score = f ? f + keyShare(r.text, d.text) : 0;
        if (score > bestScore) {
          best = k;
          bestScore = score;
        }
      });
      if (best >= 0) claimed.add(best);
    }
    const out = [];
    list.forEach((d, k) => {
      if (!claimed.has(k) && d.text.trim()) out.push({ text: d.text, index: k + 1, doi: d.doi, deposited: deposited[k] });
    });
    return out;
  }

  /**
   * The publisher's deposited entry for a printed reference, paired as depositedDOIs pairs them: the entry at its
   * number when it fits at all (or completes it), else the one entry that fits surely. Null when none does.
   */
  function depositedFor(entry, deposited, index) {
    const raw = deposited || [];
    if (!raw.length) return null;
    if (Number.isInteger(index) && index >= 1 && index <= raw.length) {
      const at = raw[index - 1];
      if (depositedFit(entry, depositedEntry(at)) >= 1 || depositedCompletion(entry, raw, index)) return at;
    }
    const sure = raw.filter((r) => depositedFit(entry, depositedEntry(r)) === 2);
    return sure.length === 1 ? sure[0] : null;
  }

  const INITIALS = /^(?:\p{Lu}\.?\s?-?){1,4}$/u;
  /**
   * The people (or the body) named before a title: "Pakos EE, Fotopoulos AD, Ioannidis JP", "Supuran, C.T., Neri,
   * D.", "QH Miow", "World Health Organization". Surnames are the words with small letters, the rest initials.
   */
  function namesIn(segment) {
    const s = String(segment || "")
      .replace(/\([^)]*\d[^)]*\)/g, " ")
      .replace(/\(?\b(?:1[5-9]|20)\d\d[a-z]?\)?/g, " ")
      .replace(/\bet al\b\.?/gi, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[.,;:\s]+$/, "");
    const out = [];
    for (const p of s.split(/\s*(?:;|,|&|\band\b)\s*/).filter(Boolean)) {
      if (INITIALS.test(p)) {
        if (out.length && !out[out.length - 1].given && !out[out.length - 1].org) out[out.length - 1].given = p.replace(/\s+/g, "");
        continue;
      }
      if (/\d/.test(p)) continue;
      const words = p.split(" ");
      const family = words.filter((w) => /\p{Ll}/u.test(w)).join(" ");
      const given = words.filter((w) => !/\p{Ll}/u.test(w)).join("");
      if (!family) continue;
      if (!given && words.length >= 3) out.push({ family: p, given: "", org: true });
      else out.push({ family, given });
    }
    return out.slice(0, 30);
  }

  /**
   * A work made from a reference as it reads, for "Add as written" when no catalogue has it: the publisher's
   * deposited fields where it gave them (so the title never carries the authors), else the reference's own text.
   * Null when no title can be told.
   * @returns {{title:string, authors:{family:string,given:string,org?:boolean}[], year:number|null, container:string,
   *   volume:string|null, pages:string|null, isbn:string|null, url:string|null, type:string, text:string}|null}
   */
  function writtenWork(text, dep) {
    const plain = stripLabel(dep?.unstructured || text);
    const url = (plain.match(/https?:\/\/[^\s<>"]+/) || [])[0]?.replace(/(?:PMID:?)?[.,;:)\]]*$/i, "") || null;
    // What isn't the work: where it is online and when that was looked at.
    const bare = plain
      .replace(/\b(?:Available (?:online|from|at)|Retrieved from|URL)\s*:?\s*https?:\/\/\S+/gi, " ")
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/\(\s*(?:accessed|cited|retrieved)[^)]*\)|\[\s*(?:accessed|cited|retrieved)[^\]]*\]/gi, " ")
      .replace(/\b(?:accessed|cited)(?: on)?\s+\d{1,2}\s+\w+\s+\d{4}|\b(?:accessed|cited)(?: on)?\s+\w+\s+\d{1,2},?\s+\d{4}/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const fielded = dep && (dep["article-title"] || dep["volume-title"]);
    let title = String(fielded || titleGuess(bare) || "")
      .replace(/[,;:\s]*\bAvailable (?:online|from|at)\b.*$/i, "")
      .replace(/[.\s]+$/, "")
      .trim();
    if (!title) return null;
    let at = bare.toLowerCase().indexOf(title.toLowerCase().slice(0, 30));
    let lead = at > 0 ? bare.slice(0, at) : "";
    if (!fielded) {
      // Names run into the title with no stop between ("Coates J, Swindale A, Bilinsky P, 2007 Household Food…"): the
      // title starts after the year.
      const m = title.match(/^(.*?\p{Lu}{1,3}),?\s*\(?(?:1[5-9]|20)\d\d[a-z]?\)?[.,:]?\s+(.+)$/u);
      if (m && namesIn(m[1]).length && m[1].split(/,\s*/).every((p) => /^[\p{L}'’ -]+\s\p{Lu}{1,3}$/u.test(p.trim()))) {
        lead = `${lead} ${m[1]}`;
        title = m[2];
      }
      // The first part of a reference names who made it: a body there ("National Statistical Office of Malawi.
      // Malawi in Figures. 2016") is the author, and the title comes next.
      const first = bare.split(/(?<=[.?!])\s+/)[0].replace(/[.\s]+$/, "");
      if (at === 0 && title === first) {
        const rest = titleGuess(bare.slice(first.length));
        if (rest) {
          lead = first;
          title = rest.replace(/[.\s]+$/, "");
        }
      }
      at = bare.toLowerCase().indexOf(title.toLowerCase().slice(0, 30));
    }
    if (title.split(/\s+/).length < 2) return null;
    let authors = namesIn(lead);
    const body = lead.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/[.,;:\s]+$/, "").trim();
    if (!authors.length && body && !/\d/.test(body)) authors = [{ family: body, given: "", org: true }];
    if (!authors.length && dep?.author) authors = namesIn(dep.author);
    const year = Number.parseInt(dep?.year, 10) || yearsIn(plain)[0] || null;
    const isbn = (String(dep?.ISBN || "").match(/97[89]\d{10}|\d{9}[\dX]/i) || [])[0] || null;
    let container = String(dep?.["journal-title"] || (dep?.["article-title"] && dep?.["volume-title"]) || dep?.["series-title"] || "");
    // A journal named right after the title, then a volume or pages ("… a meta-analysis. J Nucl Med. 2005;46:958-63").
    let journal = !!dep?.["journal-title"];
    if (!container && at >= 0) {
      const after = bare.slice(at + title.length).replace(/^[\s.?!]+/, "");
      const name = after.split(/[.;]\s|\s(?=(?:1[5-9]|20)\d\d\b)/)[0].replace(/[.,\s]+$/, "");
      if (name && /\p{L}{2}/u.test(name) && !/\d/.test(name) && name.split(/\s+/).length <= 8 && /\d+\s*\(\d+\)|\d+\s*:\s*\d+|\b(?:1[5-9]|20)\d\d\s*;\s*\d+/.test(after)) {
        container = name;
        journal = true;
      }
    }
    const type = journal ? "journal-article" : isbn || (dep?.["volume-title"] && !dep?.["article-title"]) ? "book" : "document";
    return { title, authors, year, container, volume: dep?.volume || null, pages: dep?.["first-page"] || null, isbn, url, type, text: plain };
  }

  // ---------- what is not a reference, and records that came back without a title

  // An article's licence or copyright line, which a PDF's reference list can run into ("Copyright © 2019 Sheikh, …
  // This is an open-access article distributed under the terms of the Creative Commons Attribution License").
  const BOILERPLATE = /^\s*(?:copyright\b|©)|\b(?:open[- ]access article distributed under|creative commons attribution|this (?:article|work) is licensed under|all rights reserved)\b/i;
  // The paper's own text the reader took for a reference, from beside a figure: a chart's axis numbers ("0 10 20 30 40 50 …"),
  // figure or table captions ("Figure 15. Probability of each model … Figure 16"), or a run far longer than any reference.
  const AXIS = /(?:-?\d+(?:\.\d+)?\s+){12,}/;
  const CAPTION = /\b(?:fig(?:ure)?s?\.?|table)\s+\d+/gi;
  const LONGEST = 1500;
  /** Whether a "reference" is a licence or copyright line, or the paper's own text, not a work. */
  const notAReference = (text) => {
    const t = stripLabel(text || "");
    return BOILERPLATE.test(t) || t.length > LONGEST || AXIS.test(t) || (t.match(CAPTION) || []).length >= 2;
  };

  /** A title that says there is none ("[No title found]", which Zotero's DOI import writes when Crossref has no title). */
  const placeholderTitle = (t) => /^\s*(?:\[\s*no title(?: found)?\s*\]|no title(?: found)?|\[?untitled\]?)?\s*$/i.test(String(t ?? ""));

  // ---------- identifiers on a web page

  /** Whether an ISBN (10 or 13 digits, hyphens dropped) has a valid check digit. */
  function isbnValid(isbn) {
    const s = String(isbn || "").replace(/[-\s]/g, "").toUpperCase();
    if (/^\d{13}$/.test(s)) {
      if (!/^97[89]/.test(s)) return false;
      const sum = [...s].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
      return sum % 10 === 0;
    }
    if (/^\d{9}[\dX]$/.test(s)) {
      const sum = [...s].reduce((a, c, i) => a + (c === "X" ? 10 : Number(c)) * (10 - i), 0);
      return sum % 11 === 0;
    }
    return false;
  }

  /**
   * The identifiers a web page names in its address, title or snippet (a search result): DOIs, ISBNs with a valid check
   * digit, PubMed and PubMed Central IDs, an arXiv number. Each is only a lead: its record is fetched and judged.
   */
  function idsOnPage({ url = "", title = "", snippet = "" } = {}) {
    let u = String(url || "");
    try {
      u = decodeURIComponent(u);
    } catch {}
    const text = `${u} ${title || ""} ${snippet || ""}`;
    const dois = [];
    for (const m of text.matchAll(/\b10\.\d{4,9}\/[^\s"<>?#\])]+/gi)) {
      let d = trimDOI(m[0]);
      while (PAGE_WORD.test(d)) d = d.replace(PAGE_WORD, "");
      if (/^10\.\d{4,9}\/\S{2,}$/.test(d) && !dois.includes(d)) dois.push(d);
    }
    const isbns = [];
    for (const m of text.matchAll(/(?<![\d-])(?:97[89][\d-]{10,14}|\d[\d-]{8,11}[\dXx])(?![\d-])/g)) {
      const s = m[0].replace(/-/g, "").toUpperCase();
      if ((s.length === 10 || s.length === 13) && isbnValid(s) && !isbns.includes(s)) isbns.push(s);
    }
    const pmids = [...u.matchAll(/(?:pubmed\.ncbi\.nlm\.nih\.gov\/|ncbi\.nlm\.nih\.gov\/pubmed\/|europepmc\.org\/(?:article|abstract)\/MED\/)(\d{1,9})\b/gi)].map((m) => m[1]);
    const pmcids = [...u.matchAll(/\b(PMC\d{4,9})\b/gi)].map((m) => m[1].toUpperCase());
    const arxiv = /arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/i.exec(u)?.[1] || null;
    return { dois, isbns, pmids: [...new Set(pmids)], pmcids: [...new Set(pmcids)], arxiv };
  }

  // ---------- is a downloaded PDF the work?

  /** The number of pages a record's page range spans ("1047-1058", "1047–58", "e123–e130"), or null. */
  function pageSpan(pages) {
    const m = /^\s*[A-Za-z]{0,2}(\d{1,6})\s*[-–]\s*[A-Za-z]{0,2}(\d{1,6})\s*$/.exec(String(pages || ""));
    if (!m) return null;
    const a = Number(m[1]);
    let b = Number(m[2]);
    // "1047–58": the last digits of the last page.
    if (b < a && m[2].length < m[1].length) b = Number(m[1].slice(0, m[1].length - m[2].length) + m[2]);
    return b >= a ? b - a + 1 : null;
  }

  /**
   * Whether the text of a PDF's first pages is the work it was saved for: its title there (the part before a colon,
   * when that is long enough to tell, or 80% of its key words, since a PDF's text layer garbles some), and a file
   * not much shorter than the record's page range (a one-page appendix of a twelve-page article).
   * @returns {{fits: boolean|null, why?: string}} null: can't tell (no text layer, no title)
   */
  function pdfFits({ text = "", totalPages = null } = {}, { title = "", pages = null } = {}) {
    const body = normalize(text);
    if (body.length < 200 || placeholderTitle(title) || keyWords(title).length < 2) return { fits: null };
    const head = String(title).split(/[:?]\s/)[0];
    const key = normalize(head).length >= 15 ? head : title;
    const squashed = body.replace(/ /g, "");
    const words = new Set(body.split(" "));
    const kw = keyWords(title);
    const share = kw.filter((w) => words.has(w) || (w.length >= 5 && squashed.includes(w))).length / kw.length;
    if (!(squash(key).length >= 10 && squashed.includes(squash(key))) && share < 0.8) return { fits: false, why: "title" };
    const span = pageSpan(pages);
    if (span && span >= 4 && Number.isInteger(totalPages) && totalPages > 0 && totalPages < span / 2) return { fits: false, why: "short" };
    return { fits: true };
  }

  /** The share of b's key words that a also has. */
  function keyShare(a, b) {
    const aw = new Set(normalize(stripLabel(a)).split(" "));
    const kw = keyWords(b);
    return kw.length ? kw.filter((w) => aw.has(w)).length / kw.length : 0;
  }

  const api = {
    readsLikeBook,
    notAReference,
    placeholderTitle,
    isbnValid,
    idsOnPage,
    pageSpan,
    pdfFits,
    idsOfLinks,
    depositedExtras,
    depositedFor,
    namesIn,
    writtenWork,
    depositedCompletion,
    pmidOf,
    depositedEntry,
    depositedDOIs,
    looksLikeReference,
    nearlyInside,
    fold,
    normalize,
    keyWords,
    stripLabel,
    doiReadings,
    arxivId,
    arxivOfDOI,
    arxivOf,
    yearsIn,
    titleGuess,
    judge,
    leadNames,
    rank,
    splitSelection,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SFMatch = api;
})(this);
