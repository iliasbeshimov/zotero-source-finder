// Words shared by Source Finder's settings page (settings.js) and its window (hub.js): the OpenAlex allowance, what
// a key check found, and the reader's numbers.
(function (root) {
  "use strict";
  const SEARCH_USD = 0.001;

  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const searches = (usd) => Math.floor(usd / SEARCH_USD + 1e-9).toLocaleString();

  /** The day's OpenAlex allowance, as OpenAlex last told it. */
  function usageLine(u) {
    if (!u) return null;
    const left = u.remaining == null ? "" : `; about ${searches(u.remaining)} left today, until ${clock(u.resetAt)}`;
    return u.keyed
      ? `The key works: about ${searches(u.limit)} searches a day of your own${left}.`
      : `Without a key: about ${searches(u.limit)} searches a day for your whole network${left}.`;
  }

  const PROBLEM = {
    inactive: "OpenAlex knows this key, but it isn't active yet: open the link in the email OpenAlex sent you, then press Check again.",
    rejected: "OpenAlex doesn't accept this key. Copy it again from your OpenAlex account's API key page.",
    limited: "OpenAlex is refusing requests right now. Try again in a minute.",
    down: "OpenAlex didn't answer. Try again in a minute.",
  };

  const SOURCE = { crossref: "Crossref", europe_pmc: "Europe PMC", openalex: "OpenAlex", semantic_scholar: "Semantic Scholar", open_library: "Open Library" };
  /** "2026-12-08" (or a full ISO time) → "Dec 8, 2026". */
  const date = (d) => new Date(String(d).length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

  /** Where the references were found, most first: "Crossref 12, OpenAlex 4". */
  function foundWhere(c) {
    return Object.entries(c.n)
      .filter(([k]) => k.startsWith("found_"))
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${SOURCE[k.slice(6)] || k.slice(6).replace(/_/g, " ")} ${n.toLocaleString()}`);
  }

  /** The reader's numbers, in two sentences. */
  function numbersText(c) {
    const v = (k) => c.n[k] || 0;
    if (!v("looked_up") && !v("opened_pdf") && !v("citation_opened")) return `Nothing counted yet (since ${date(c.since)}).`;
    const where = foundWhere(c);
    const looked = [
      `${v("found").toLocaleString()} found${where.length ? ` (${where.join(", ")})` : ""}`,
      v("picked") ? `${v("picked").toLocaleString()} picked from a list` : null,
      `${v("not_found").toLocaleString()} not found`,
    ].filter(Boolean);
    const opened = v("opened_pdf") + v("citation_opened");
    return [
      `Since ${date(c.since)}: ${plural(v("looked_up"), "reference")} looked up: ${looked.join(", ")}.`,
      `${v("added").toLocaleString()} added (${v("added_with_file").toLocaleString()} with a PDF), ${v("linked").toLocaleString()} linked; papers opened ${plural(opened, "time")}.`,
    ].join(" ");
  }

  /** What Source Finder has done for the reader, for the window's four numbers. */
  function tiles(c) {
    const v = (k) => c.n[k] || 0;
    return [
      { n: v("added") + v("saved_from_browser"), label: "papers added to your library", one: "paper added to your library" },
      { n: v("added_with_file") + v("find_pdf_found"), label: "PDFs it found for you", one: "PDF it found for you" },
      { n: v("linked"), label: "linked to the paper that cites them", one: "linked to the paper that cites it" },
      { n: v("citation_opened") + v("opened_pdf"), label: "papers opened in one click", one: "paper opened in one click" },
    ];
  }

  /** The sentence over them. */
  function summary(c) {
    const v = (k) => c.n[k] || 0;
    if (!v("looked_up") && !v("in_library") && !v("citation_opened")) return null;
    const where = foundWhere(c);
    const found = v("found") + v("picked");
    return `Since ${date(c.since)}, you looked up ${plural(v("looked_up"), "reference")}, and Source Finder found ${found.toLocaleString()}${where.length ? ` (${where.join(", ")})` : ""}.`;
  }

  const api = { usageLine, PROBLEM, SOURCE, date, plural, numbersText, tiles, summary, clock };
  root.SFTexts = api;
  if (typeof module !== "undefined") module.exports = api;
})(this);
