// "Find all references": every reference of the paper open in the reader, looked up one after another the way the
// panel looks one up, each listed in Source Finder's window under the paper as soon as it is done. The references are
// the ones Zotero's reader found in the PDF and, from the reference list the publisher deposited with Crossref, the
// ones it missed. Nothing is added until the reader asks: "Add all found" adds every work found that isn't in the
// library yet, with its PDF when a free copy exists; "Add as written" makes an item from the reference itself for
// what no catalogue has (a report, a manual, a web page), marked as such in Extra.
(function (root) {
  "use strict";
  const M = root.SFMatch;
  const Zotero = root.Zotero;

  function createPaper({ lookup, library, actions, history, linker, log, stats, wait = (ms) => Zotero.Promise.delay(ms) }) {
    const count = (name) => stats?.bump(name);
    /** One run per paper: { key, title, total, done, running, stopping, adding, error }. */
    const runs = new Map();
    const listeners = new Set();
    const changed = () => {
      for (const fn of listeners) {
        try {
          fn();
        } catch {}
      }
    };
    const keyOf = (citing) => `${citing.libraryID}/${citing.key}`;
    // The paper's DOI: in Zotero (its DOI field, Extra), else Crossref's for its very title, first author and year.
    const doiOf = async (citing) => {
      const info = root.SFReader.citingInfo(citing);
      if (!info) return null;
      return info.doi || (await lookup.doiByTitle(info.paper).catch(() => null));
    };
    const titleOf = (citing) => {
      try {
        return String(citing.getField("title") || "");
      } catch {
        return "";
      }
    };

    /**
     * The paper's references: Zotero's (it finds them in the background after the PDF opens, so this waits for them
     * a while) and the deposited entries none of them is, in the list's order.
     */
    async function referencesOf(reader, citing, { patience = 30000 } = {}) {
      let found = root.SFReader.overlaysOf(reader);
      for (const until = Date.now() + patience; !found && Date.now() < until; ) {
        await wait(500);
        found = root.SFReader.overlaysOf(reader);
      }
      // A licence or copyright line the reader took for a reference is left out.
      const detected = (found?.references || []).filter((r) => !M.notAReference(r.text)).map((r) => ({ text: r.text, index: r.index ?? null, links: r.links || [] }));
      const citingDOI = await doiOf(citing);
      // The publisher's list, else Semantic Scholar's. Its entries no found reference takes are listed too: from a
      // list in no order (Semantic Scholar's) only when Zotero found none at all, since there a stray entry or one
      // paired wrongly would be looked up twice.
      const { list: deposited, ordered } = citingDOI ? await lookup.referenceList(citingDOI).catch(() => ({ list: [], ordered: false })) : { list: [], ordered: false };
      const extras = ordered || !detected.length ? M.depositedExtras(detected, deposited) : [];
      const missing = extras.map((x) => ({ text: x.text, index: ordered ? x.index : null, links: [], deposited: x.deposited, missing: true }));
      // Numbered references by their number, a missing entry in its place among them; unnumbered ones as they come.
      const entries = [...detected];
      for (const m of missing) {
        const at = entries.findIndex((e) => Number.isInteger(e.index) && e.index > m.index);
        if (at < 0) entries.push(m);
        else entries.splice(at, 0, m);
      }
      return { entries, citingDOI, deposited, ordered, detected: detected.length };
    }

    const note = (citing, entry, patch) => Promise.resolve(history.record(citing, entry.text, { index: entry.index ?? undefined, missing: entry.missing || undefined, ...patch })).catch((e) => log(`history: ${e}`));

    /** One reference, as the panel does it: the library first, then the catalogues; for a found work, a free copy. */
    async function one(entry, ctx) {
      const { citing, citingDOI, deposited, ordered, relatedIDs } = ctx;
      const ids = M.idsOfLinks(entry.links);
      const known = await library.findEntry(entry.text, { relatedIDs, libraryID: citing.libraryID, dois: ids.dois }).catch(() => null);
      if (known) {
        const item = Zotero.Items.get(known.record.id);
        const linked = await actions.link(citing, known.record.id).catch(() => false);
        count("in_library");
        return note(citing, entry, { outcome: "in_library", item, linked: !!linked });
      }
      count("looked_up");
      const r = await lookup.resolve(entry.text, { hints: { ...ids, index: entry.index ?? null }, citingDOI });
      for (const k of r.skipped || []) count(`refused_${root.SFStats.slug(k.service)}_${root.SFStats.slug(k.why)}`);
      const missed = (r.skipped || []).map((k) => k.service).join(", ") || null;
      const written = () => M.writtenWork(entry.text, entry.deposited || M.depositedFor(entry.text, deposited, ordered ? entry.index : null));
      if (r.status === "found") {
        count("found");
        count(`found_${root.SFStats.slug(r.work.source)}`);
        const hits = await library.findWork(r.work, citing.libraryID);
        if (hits.length) {
          const linked = await actions.link(citing, hits[0].id).catch(() => false);
          return note(citing, entry, { outcome: "found", work: r.work, item: Zotero.Items.get(hits[0].id), linked: !!linked, via: r.via });
        }
        const copy = await actions.freeCopy(r.work);
        return note(citing, entry, { outcome: "found", work: r.work, free: copy.free ? copy.via : false, arxiv: copy.arxiv || undefined, via: r.via });
      }
      if (r.status === "choose") {
        count("choose");
        return note(citing, entry, { outcome: "choose", cands: r.candidates.map((c) => c.work || c), said: "It offered close records to choose from.", missed, written: written() });
      }
      if (r.status === "not-found") {
        count("not_found");
        return note(citing, entry, { outcome: "not_found", said: `Not found in ${(r.checked || []).join(", ")}.`, missed, written: written() });
      }
      count("couldnt_search");
      return note(citing, entry, { outcome: "unchecked", said: `Couldn't search: ${missed}.`, missed });
    }

    /**
     * Look up every reference of the paper open in `reader`. Returns the run; null for a PDF outside the library
     * (no paper to list them under) or one already running.
     */
    async function findAll(reader) {
      const citing = root.SFReader.citingOf(reader);
      if (!citing) return null;
      const key = keyOf(citing);
      if (runs.get(key)?.running) return null;
      const run = { key, title: titleOf(citing), total: 0, done: 0, running: true, stopping: false, adding: false, error: null, missing: 0 };
      runs.set(key, run);
      changed();
      count("find_all");
      try {
        const { entries, citingDOI, deposited, ordered } = await referencesOf(reader, citing);
        run.total = entries.length;
        run.missing = entries.filter((e) => e.missing).length;
        changed();
        const relatedIDs = citing.relatedItems.map((k) => Zotero.Items.getIDFromLibraryAndKey(citing.libraryID, k)).filter(Boolean);
        const ctx = { citing, citingDOI, deposited, ordered, relatedIDs };
        for (const entry of entries) {
          if (run.stopping) break;
          try {
            await one(entry, ctx);
          } catch (e) {
            log(`find all: ${e?.stack || e}`);
          }
          run.done++;
          changed();
        }
        linker?.invalidate();
      } catch (e) {
        run.error = String(e?.message || e);
        log(`find all failed: ${e?.stack || e}`);
      } finally {
        run.running = false;
        changed();
      }
      return run;
    }

    const alive = (ref) => {
      const it = ref && Zotero.Items.getByLibraryAndKey(ref.lib, ref.key);
      return it && !it.deleted ? it : null;
    };
    const rowsOf = (citing) => history.list().filter((e) => e.paper && e.paper.lib === citing.libraryID && e.paper.key === citing.key);
    /** What the window offers for a paper: the found works not yet in the library, and what can be added as written. */
    function pending(citing) {
      const rows = rowsOf(citing);
      return {
        found: rows.filter((e) => e.outcome === "found" && e.work && !alive(e.item)),
        written: rows.filter((e) => (e.outcome === "not_found" || e.outcome === "choose") && e.written && !alive(e.item)),
      };
    }

    async function each(citing, rows, fn) {
      const key = keyOf(citing);
      const run = runs.get(key) || { key, title: titleOf(citing), total: 0, done: 0, running: false };
      // One at a time: a second click while adding does nothing.
      if (run.adding || run.running) return;
      runs.set(key, run);
      run.adding = true;
      run.addTotal = rows.length;
      run.added = 0;
      changed();
      try {
        for (const e of rows) {
          if (run.stopping) break;
          try {
            await fn(e);
          } catch (err) {
            log(`add all: ${err?.stack || err}`);
          }
          run.added++;
          changed();
        }
      } finally {
        run.adding = false;
        run.stopping = false;
        linker?.invalidate();
        changed();
      }
    }

    /** "Add all found": each found work not in the library yet, with its PDF when one can be had. */
    async function addAll(citing) {
      const rows = pending(citing).found;
      count("add_all");
      await each(citing, rows, async (e) => {
        const target = e.free === "arXiv" && e.arxiv && !M.arxivOf(e.work) ? { ...e.work, arxiv: e.arxiv } : e.work;
        const res = await actions.add(target, citing, { pdf: true });
        count("added");
        if (res.file) count("added_with_file");
        await history.record(citing, e.text, { item: res.item, linked: !!res.linked, file: !!res.file, pending: res.pending || undefined, doubt: res.doubt || undefined });
      });
      return rows.length;
    }

    /** "Add as written": an item from the reference itself for each one no catalogue had. */
    async function addAsWritten(citing) {
      const rows = pending(citing).written.filter((e) => e.outcome === "not_found");
      count("add_as_written");
      await each(citing, rows, async (e) => {
        const res = await actions.addAsWritten(e.written, citing);
        count("added_as_written");
        await history.record(citing, e.text, { item: res.item, linked: !!res.linked, asWritten: true });
      });
      return rows.length;
    }

    /** Stop a run (or an "Add all") after the reference it is on. */
    function stop(citing) {
      const run = runs.get(keyOf(citing));
      if (run && (run.running || run.adding)) {
        run.stopping = true;
        changed();
      }
    }

    const runOf = (citing) => (citing ? runs.get(keyOf(citing)) || null : null);
    function onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }

    return { referencesOf, findAll, addAll, addAsWritten, pending, stop, runOf, onChange };
  }

  root.SFPaper = { createPaper };
})(this);
