// The references Source Finder looked up for the reader, for its window (Tools → Source Finder…): what each was,
// in which paper, what came of it. Kept on this computer only, in a file in Zotero's data folder
// (source-finder/history.json), apart from the counts in stats.js: Share sends counts, never this list. Clear empties
// it. The newest 1,000 references are kept.
(function (root) {
  "use strict";
  const MAX = 1000;
  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  /**
   * The parts of a found work the window shows and its buttons need: the publisher's page, Library Lookup, and adding
   * it from the window (its identifiers, and its authors for a record that has none).
   */
  const AUTHORS = 20;
  const workOf = (w) =>
    w
      ? {
          title: w.title || "",
          authors: (w.authors || []).slice(0, AUTHORS).map((a) => ({ family: a.family || "", given: a.given || "", ...(a.org ? { org: true } : {}) })),
          more: (w.authors || []).length > AUTHORS,
          year: w.year || null,
          container: w.container || "",
          type: w.type || "",
          doi: w.doi || null,
          isbn: w.isbn || null,
          arxiv: w.arxiv || null,
          pmid: w.pmid || null,
          url: w.url || null,
          source: w.source || "",
        }
      : null;
  const itemRef = (it) => (it?.key ? { lib: it.libraryID, key: it.key } : null);

  /**
   * @param {{load: () => Promise<string|null>, save: (text: string) => Promise<void>, now?: () => string,
   *   log?: (m: string) => void, max?: number}} store
   */
  function createHistory({ load, save, now = () => new Date().toISOString(), log = () => {}, max = MAX }) {
    let state = { v: 1, since: null, refs: [] };
    let writing = Promise.resolve();
    const listeners = new Set();

    const ready = (async () => {
      try {
        const text = await load();
        const s = text ? JSON.parse(text) : null;
        if (s && s.v === 1 && Array.isArray(s.refs)) state = { v: 1, since: s.since || null, refs: s.refs };
      } catch (e) {
        log(`history unreadable, starting a new one: ${e}`);
      }
    })();

    const changed = () => {
      const text = JSON.stringify(state);
      writing = writing.then(() => save(text)).catch((e) => log(`history not saved: ${e}`));
      for (const fn of listeners) {
        try {
          fn();
        } catch {}
      }
      return writing;
    };

    /** One reference in one paper: the same selection again updates its entry. */
    const idOf = (paper, text) => `${paper ? `${paper.lib}/${paper.key}` : "-"}|${norm(text).slice(0, 240)}`;

    /**
     * Note what happened to a reference. `citing`: the paper it is in (a Zotero item, or null). `text`: the reference
     * as selected. `patch`: { outcome, work, item, file, linked, free, went, reported, scholar, opened } as known;
     * from "Find all references" also `index` (its place in the list), `missing` (Zotero didn't find it in the PDF),
     * `cands` (the records "Is this it?" offered) and `written` (the work as the reference reads, for "Add as written").
     */
    async function record(citing, text, patch = {}) {
      await ready;
      const paper = citing?.key ? { lib: citing.libraryID, key: citing.key, title: String(citing.getField?.("title") || "") } : null;
      const id = idOf(paper, text);
      const at = now();
      let e = state.refs.find((r) => r.id === id);
      if (!e) {
        e = { id, first: at, paper, text: String(text || "").replace(/\s+/g, " ").trim().slice(0, 1500) };
        state.refs.push(e);
      }
      e.at = at;
      if (paper?.title) e.paper = paper;
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) continue;
        if (k === "work") e.work = workOf(v);
        else if (k === "cands") e.cands = (v || []).slice(0, 3).map(workOf);
        else if (k === "item") e.item = itemRef(v);
        else if (k === "opened") e.opened = (e.opened || 0) + 1;
        else e[k] = v;
      }
      if (!state.since) state.since = at;
      if (state.refs.length > max) {
        state.refs.sort((a, b) => (a.at < b.at ? -1 : 1));
        state.refs.splice(0, state.refs.length - max);
      }
      await changed();
      return e;
    }

    /** Newest first. */
    const list = () => [...state.refs].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    const since = () => state.since;

    async function clear() {
      await ready;
      state = { v: 1, since: null, refs: [] };
      await changed();
    }

    /** Called after each change (the window redraws). Returns a function that stops it. */
    function onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }

    return { ready, record, list, since, clear, onChange, flushed: () => writing };
  }

  const api = { createHistory, MAX };
  root.SFHistory = api;
  if (typeof module !== "undefined") module.exports = api;
})(this);
