// Source Finder's own numbers: what it did for the reader, counted on this computer only (references looked up,
// found and where, added, linked, opened). Source Finder never sends them. Two things leave only when the reader
// asks, through their own browser, and they see all of it first:
//   Share these numbers (settings): a page on zoteroplugins.org with the counts after "#", which browsers don't
//     send; it shows them and posts them only when the reader presses Send there. No ID: two shares can't be told
//     apart, so each share holds only what is new since the last one.
//   Report a miss (a reference it didn't find): a new GitHub issue, filled in, that the reader can edit and post.
(function (root) {
  "use strict";
  const PREF = { counts: "extensions.source-finder.counts", shared: "extensions.source-finder.shared" };
  // A count's name: lowercase words joined by "_", as the share page and the server accept them.
  const NAME = /^[a-z][a-z0-9_]{1,39}$/;
  const day = (d = new Date()) => d.toISOString().slice(0, 10);
  /** "Semantic Scholar" → "semantic_scholar", for a count's name. */
  const slug = (s) =>
    String(s || "other")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "other";

  /** @param {{get: (pref: string) => string, set: (pref: string, value: string) => void, today?: () => string}} store */
  function createStats({ get, set, today = () => day() }) {
    const read = (pref) => {
      try {
        const v = JSON.parse(get(pref) || "null");
        return v && typeof v === "object" && v.n && typeof v.n === "object" ? v : null;
      } catch {
        return null;
      }
    };
    /** { since: "YYYY-MM-DD", n: { name: count } } */
    const counts = () => read(PREF.counts) ?? { since: today(), n: {} };

    function bump(name, by = 1) {
      if (!NAME.test(name)) return;
      try {
        const c = counts();
        c.n[name] = (c.n[name] || 0) + by;
        set(PREF.counts, JSON.stringify(c));
      } catch {}
    }

    /** What is new since the last share (or since counting began): { from, to, n }. */
    function sinceShare() {
      const c = counts();
      const last = read(PREF.shared);
      const n = {};
      for (const [k, v] of Object.entries(c.n)) {
        const d = v - (last?.n?.[k] || 0);
        if (d > 0) n[k] = d;
      }
      return { from: last?.at || c.since, to: today(), n };
    }

    /** The share page was opened: next time, only what's new from here. */
    function markShared() {
      set(PREF.shared, JSON.stringify({ at: today(), n: counts().n }));
    }

    function reset() {
      set(PREF.counts, JSON.stringify({ since: today(), n: {} }));
      set(PREF.shared, "");
    }

    return { counts, bump, sinceShare, markShared, reset };
  }

  /**
   * The share page, with what it would send after "#" (never sent to the server by the browser), as plain
   * name=value pairs the reader can read in the address bar.
   * @param {{v: string, zotero: string, os: string, from: string, to: string, key: boolean, email: boolean, n: object}} p
   */
  function shareURL(p) {
    const q = new URLSearchParams();
    q.set("v", p.v);
    q.set("zotero", p.zotero);
    q.set("os", p.os);
    q.set("from", p.from);
    q.set("to", p.to);
    q.set("key", p.key ? "1" : "0");
    q.set("email", p.email ? "1" : "0");
    for (const [k, v] of Object.entries(p.n).sort(([a], [b]) => a.localeCompare(b))) if (NAME.test(k)) q.set(k, String(v));
    return `https://zoteroplugins.org/source-finder/share#${q.toString()}`;
  }

  /**
   * A new GitHub issue about a reference Source Finder didn't find, filled in for the reader to check and post. It
   * holds only the reference as selected, what was searched, and the versions.
   * @param {{text: string, outcome: string, missed?: string, v: string, zotero: string}} r
   */
  function reportURL(r) {
    const text = String(r.text || "")
      .replace(/\s+/g, " ")
      .trim();
    const short = text.length > 1500 ? `${text.slice(0, 1500)}…` : text;
    const title = `Missed: ${text.slice(0, 80)}${text.length > 80 ? "…" : ""}`;
    const body = [
      "**The reference, as selected in the PDF:**",
      "",
      `> ${short}`,
      "",
      `**What Source Finder said:** ${r.outcome}${r.missed ? ` Not searched: ${r.missed}.` : ""}`,
      "",
      "**What it should have found** (a DOI or a link, if you know it):",
      "",
      "",
      "",
      `Source Finder ${r.v} · Zotero ${r.zotero}`,
      "",
      "<!-- This issue will be public. Edit or remove anything you'd rather not share before posting. -->",
    ].join("\n");
    const q = new URLSearchParams({ template: "missed-reference.md", labels: "missed reference", title, body });
    return `https://github.com/iliasbeshimov/zotero-source-finder/issues/new?${q.toString()}`;
  }

  const api = { createStats, shareURL, reportURL, slug, day, PREF };
  root.SFStats = api;
  if (typeof module !== "undefined") module.exports = api;
})(this);
