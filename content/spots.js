// Where the reader selected a reference that Zotero's reader didn't find in a PDF's reference list, and the work in
// the library it turned out to be, so Source Finder marks that reference itself.
//
// Zotero 10 finds most reference lists, and Source Finder marks the entries it finds (reader.js). Where it misses one
// (some manuscripts made in Word, for one), a selected reference is still found, added and linked; this keeps where
// it was selected in that PDF and which item it is, so the reference gets its mark then and whenever the PDF is
// opened again. Its citations in the text still don't open it: only Zotero's map pairs a citation with its entry.
//
// Kept on this computer only, in a file in Zotero's data folder (source-finder/spots.json): for each PDF, the
// rectangles selected on its pages, the item's library and key, and the start of the reference as selected. Never
// sent. The newest 300 per PDF, in the 1,000 PDFs most recently marked.
(function (root) {
  "use strict";
  const PER_FILE = 300;
  const FILES = 1000;

  // ---------- positions: { pageIndex, rects: [[x1, y1, x2, y2], …], nextPageRects? }, in PDF points

  const box = (r) => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  /** Two rectangles on one page overlap by at least half the height of the shorter one: the same line of text. */
  function rectsOverlap(r1, r2) {
    const a = box(r1);
    const b = box(r2);
    const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    return w > 0 && h > 0 && h >= 0.5 * Math.min(a[3] - a[1], b[3] - b[1]);
  }
  /** A position's rectangles by page: a selection can run onto the next page. */
  function pagesOf(pos) {
    const out = [{ page: pos.pageIndex, rects: pos.rects || [] }];
    if (pos.nextPageRects) out.push({ page: pos.pageIndex + 1, rects: pos.nextPageRects });
    return out;
  }
  function positionsOverlap(p, q) {
    for (const a of pagesOf(p))
      for (const b of pagesOf(q)) if (a.page === b.page) for (const r1 of a.rects) for (const r2 of b.rects) if (rectsOverlap(r1, r2)) return true;
    return false;
  }

  const num = (x) => Math.round(Number(x) * 100) / 100;
  const rectsOf = (list) =>
    Array.isArray(list) ? list.filter((r) => Array.isArray(r) && r.length === 4 && r.every((x) => Number.isFinite(Number(x)))).map((r) => r.map(num)) : [];
  /** A position as plain numbers, or null when it isn't one. */
  function cleanPosition(p) {
    if (!p || !Number.isInteger(p.pageIndex) || p.pageIndex < 0) return null;
    const rects = rectsOf(p.rects);
    if (!rects.length) return null;
    const next = rectsOf(p.nextPageRects);
    return next.length ? { pageIndex: p.pageIndex, rects, nextPageRects: next } : { pageIndex: p.pageIndex, rects };
  }
  const sameRects = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /**
   * @param {{load: () => Promise<string|null>, save: (text: string) => Promise<void>, now?: () => string,
   *   log?: (m: string) => void, perFile?: number, files?: number}} store
   */
  function createSpots({ load, save, now = () => new Date().toISOString(), log = () => {}, perFile = PER_FILE, files = FILES }) {
    let state = { v: 1, files: {} };
    let writing = Promise.resolve();
    const listeners = new Set();

    const notify = () => {
      for (const fn of listeners) {
        try {
          fn();
        } catch {}
      }
    };
    const changed = () => {
      const text = JSON.stringify(state);
      writing = writing.then(() => save(text)).catch((e) => log(`spots not saved: ${e}`));
      notify();
      return writing;
    };

    /** Put one spot in `s`: a spot it overlaps in the same PDF is replaced. Returns false when nothing changed. */
    function put(s, file, spot) {
      const f = (s.files[file] ??= { at: spot.at, spots: [] });
      const old = f.spots.filter((x) => positionsOverlap(x.position, spot.position));
      if (old.length === 1 && old[0].item.lib === spot.item.lib && old[0].item.key === spot.item.key && sameRects(old[0].position, spot.position)) return false;
      f.spots = f.spots.filter((x) => !old.includes(x));
      f.spots.push(spot);
      if (f.spots.length > perFile) f.spots.splice(0, f.spots.length - perFile);
      f.at = spot.at;
      const names = Object.keys(s.files);
      if (names.length > files) {
        names.sort((a, b) => (s.files[a].at < s.files[b].at ? -1 : 1));
        for (const n of names.slice(0, names.length - files)) delete s.files[n];
      }
      return true;
    }

    const ready = (async () => {
      try {
        const text = await load();
        const s = text ? JSON.parse(text) : null;
        if (s && s.v === 1 && s.files && typeof s.files === "object") {
          const read = {};
          for (const [file, f] of Object.entries(s.files)) {
            const spots = (Array.isArray(f?.spots) ? f.spots : [])
              .map((x) => ({ ...x, position: cleanPosition(x?.position) }))
              .filter((x) => x.position && x.item && x.item.lib != null && x.item.key);
            if (spots.length) read[file] = { at: String(f.at || ""), spots };
          }
          // Spots kept before the file was read go on top of it.
          const mine = state;
          state = { v: 1, files: read };
          for (const [file, f] of Object.entries(mine.files)) for (const spot of f.spots) put(state, file, spot);
          notify();
        }
      } catch (e) {
        log(`spots unreadable, starting anew: ${e}`);
      }
    })();

    /**
     * Keep where a reference was selected in a PDF and the item it is. `file`: the PDF ("<libraryID>/<key>" of its
     * attachment). `item`: { lib, key }. Returns true when something changed.
     */
    function remember(file, { text, position, item }) {
      const pos = cleanPosition(position);
      if (!file || !pos || !item || item.lib == null || !item.key) return false;
      const spot = {
        position: pos,
        item: { lib: item.lib, key: String(item.key) },
        text: String(text || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 300),
        at: now(),
      };
      if (!put(state, String(file), spot)) return false;
      changed();
      return true;
    }

    /** The spots kept for one PDF, oldest first. */
    const of = (file) => [...(state.files[String(file)]?.spots || [])];

    /** Called after each change. Returns a function that stops it. */
    function onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }

    return { ready, remember, of, onChange, flushed: () => writing };
  }

  const api = { createSpots, cleanPosition, positionsOverlap, pagesOf, box, PER_FILE, FILES };
  root.SFSpots = api;
  if (typeof module !== "undefined") module.exports = api;
})(this);
