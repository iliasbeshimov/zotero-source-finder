// Zotero's reader, as Source Finder uses it.
//
// Zotero (10 and 11) finds the reference list of a PDF and the citations in its text, and pairs each citation with its
// references ("[7–9]" → references 7, 8 and 9). That map lives inside the reader and is not a documented plugin
// interface, so everything that reads it here tolerates its absence: without it, a selected reference is still
// looked up from the selected text.
//
// The linker draws a mark over every citation and reference-list entry whose work is already in the library,
// matched without asking any service. Clicking a marked citation opens the cited PDF. Marks are part of the reader's
// page, never written into the PDF.
//
// Where Zotero missed a reference, the reader's own selection stands in for it (spots.js): marked where it was
// selected, as the work it turned out to be. No citation in the text points to it.
(function (root) {
  "use strict";
  const M = root.SFMatch;
  const Zotero = root.Zotero;
  const { box, pagesOf, positionsOverlap } = root.SFSpots;
  const GREEN = "#12a150";
  /** A PDF in which Zotero found no references, or hasn't yet. */
  const NONE = Object.freeze({ references: Object.freeze([]), citations: Object.freeze([]) });

  function viewOf(reader) {
    try {
      return reader?._internalReader?._primaryView || null;
    } catch {
      return null;
    }
  }

  const plainPosition = (p) => JSON.parse(JSON.stringify({ pageIndex: p.pageIndex, rects: p.rects, nextPageRects: p.nextPageRects || null }));
  const textOfChars = (chars) => {
    let s = "";
    for (const ch of chars || []) {
      if (ch.ignorable) continue;
      s += ch.c;
      if (ch.spaceAfter || ch.lineBreakAfter) s += " ";
    }
    return s.trim();
  };
  // The text from its characters first: Zotero's own text of a reference runs the words at each line end together
  // ("ofpostoperative pain", "10.4049/jimmunol.172.4.2424PMID"), which costs searches their words and DOIs their end.
  const plainRef = (r) => {
    const text = String(textOfChars(r.chars) || r.text || "")
      .replace(/\s+/g, " ")
      .trim();
    return { index: r.index ?? null, text, position: plainPosition(r.position) };
  };
  /** The same reference, wherever it appears: its printed number, or the start of its text. */
  const keyOf = (ref) => (ref.index != null ? `n${ref.index}` : `t${M.normalize(ref.text).slice(0, 80)}`);

  // Zotero 10 keeps every page's citations and references in one map (_processedPageOverlays). Zotero 11 keeps them on
  // each page it has loaded (_pdfPages[i].overlays) and loads pages as they come into view, so the reference list at
  // the end of a paper isn't there until someone scrolls to it. For Zotero 11 the other pages are asked for once
  // (through the reader's own ensurePage: a quarter of a second for a 16-page paper), and each page's overlays are
  // kept here as they arrive, so a page the reader later lets go of isn't lost.
  const MAX_PAGES = 600;
  const gathered = new WeakMap();
  function storeOf(reader, view) {
    if (view._processedPageOverlays) return view._processedPageOverlays;
    const live = view._pdfPages;
    if (!live) return null;
    let g = gathered.get(reader);
    if (!g) {
      g = { pages: {}, asked: false, done: false };
      gathered.set(reader, g);
    }
    const data = view._documentData;
    const count = view._iframeWindow?.PDFViewerApplication?.pdfDocument?.numPages || 0;
    if (!g.asked && count && data && typeof data.ensurePage === "function") {
      g.asked = true;
      (async () => {
        for (let i = 0; i < Math.min(count, MAX_PAGES); i++) {
          try {
            await data.ensurePage(i);
          } catch (e) {
            Zotero.debug(`[source-finder] page ${i + 1} not loaded: ${e}`);
          }
        }
        g.done = true;
      })();
    }
    for (const k of Object.keys(live)) {
      const o = live[k]?.overlays;
      if (Array.isArray(o) && o.length) g.pages[k] = o;
    }
    // Not until every page has been asked for, so a list read halfway through loading isn't taken for the whole list.
    if (g.asked && !g.done) return null;
    return g.pages;
  }

  const overlayCache = new WeakMap();
  /** Zotero's citations and references for an open PDF, as plain objects; null while Zotero has not found them. */
  function overlaysOf(reader) {
    const view = viewOf(reader);
    const store = view && storeOf(reader, view);
    if (!store) return null;
    const pages = Object.keys(store);
    if (!pages.length) return null;
    const size = pages.reduce((n, k) => n + (store[k]?.length || 0), 0);
    const cached = overlayCache.get(reader);
    if (cached && cached.store === store && cached.pages === pages.length && cached.size === size) return cached.value;
    const references = [];
    const citations = [];
    const links = [];
    for (const key of pages) {
      for (const o of store[key] || []) {
        try {
          if (o.type === "external-link" && o.url && o.position) links.push({ url: String(o.url), position: plainPosition(o.position) });
          else if (o.type === "reference" && o.references && o.references[0]) references.push(plainRef(o.references[0]));
          else if (o.type === "citation" && o.references && o.references.length)
            citations.push({ word: textOfChars(o.word), position: plainPosition(o.position), refs: [...o.references].map(plainRef) });
        } catch (e) {
          Zotero.debug(`[source-finder] skipped an overlay: ${e}`);
        }
      }
    }
    // The links over each reference ("[CrossRef]", "[PubMed]", a DOI set as a link): what they point to helps find it.
    const linksOver = (r) => links.filter((l) => positionsOverlap(l.position, r.position)).map((l) => l.url);
    for (const r of references) {
      r.key = keyOf(r);
      r.links = linksOver(r);
    }
    for (const c of citations)
      for (const r of c.refs) {
        r.key = keyOf(r);
        r.links = linksOver(r);
      }
    const value = references.length ? { references, citations, links } : null;
    overlayCache.set(reader, { store, pages: pages.length, size, value });
    return value;
  }

  // ---------- selections

  /**
   * The references a selection is about: the reference-list entries it touches (each whole, however little of it
   * was selected); else the references of the citations it holds; else, when the text itself reads like a
   * reference, that text. Null when there is nothing to look up.
   */
  function entriesForSelection(reader, annotation) {
    const position = annotation && annotation.position;
    const ov = position ? overlaysOf(reader) : null;
    if (ov) {
      const refs = ov.references.filter((r) => positionsOverlap(r.position, position));
      if (refs.length) return { from: "reference list", entries: refs.slice(0, 5) };
      const cites = ov.citations.filter((c) => positionsOverlap(c.position, position));
      if (cites.length) {
        const seen = new Set();
        const entries = [];
        for (const c of cites)
          for (const r of c.refs)
            if (!seen.has(r.key)) {
              seen.add(r.key);
              entries.push(r);
            }
        return { from: "citations", words: cites.map((c) => c.word), entries: entries.slice(0, 5) };
      }
    }
    const text = String((annotation && annotation.text) || "");
    if (!M.looksLikeReference(text)) return null;
    const parts = M.splitSelection(text).slice(0, 5);
    // One reference selected where Zotero found none: the links over the selection are its links.
    const links = parts.length === 1 && ov?.links ? ov.links.filter((l) => positionsOverlap(l.position, position)).map((l) => l.url) : [];
    return { from: "text", entries: parts.map((t) => ({ index: null, text: t, key: null, links })) };
  }

  /** The paper an open PDF belongs to (the parent of its attachment), or null for a stand-alone PDF. */
  function citingOf(reader) {
    const att = Zotero.Items.get(reader.itemID);
    return (att && att.parentItem) || null;
  }

  /**
   * What the lookup knows of the paper a reader shows: its DOI (the DOI field, else one in Extra), and its title,
   * first author's surname and year (and whether it is a preprint), for finding its DOI when it has none.
   * @returns {{doi:string|null, paper:{title:string, author:string, year:number|null, preprint:boolean}}|null}
   */
  function citingInfo(citing) {
    if (!citing) return null;
    try {
      const field = (name) => {
        try {
          return String(citing.getField(name) || "").trim();
        } catch {
          return "";
        }
      };
      const doi = field("DOI") || M.doiReadings(field("extra"))[0] || null;
      const first = (citing.getCreators() || []).find((c) => c.lastName) || null;
      const year = Number.parseInt(/\b(1[5-9]|20)\d\d\b/.exec(field("date"))?.[0], 10) || null;
      const preprint = Zotero.ItemTypes.getName(citing.itemTypeID) === "preprint";
      return { doi, paper: { title: field("title"), author: first ? first.lastName : "", year, preprint } };
    } catch {
      return null;
    }
  }

  /** The PDF a reader shows, as spots.js names it: its attachment's "<libraryID>/<key>". */
  function fileOf(reader) {
    const att = reader && Zotero.Items.get(reader.itemID);
    return att && att.key ? `${att.libraryID}/${att.key}` : null;
  }

  // ---------- links and marks

  function createLinker({ library, actions, log, stats, spots }) {
    let ui = null;
    let version = 1;
    const states = new Map();
    const observers = new Map();

    const invalidate = () => {
      version++;
    };

    /**
     * The links for one open PDF: Zotero's references matched in the library, and the spots kept for it (spots.js)
     * as the items they name. A spot on a reference Zotero found and linked gives way to it.
     */
    async function compute(reader, ov, kept) {
      const state = states.get(reader) || { links: new Map(), spots: [], version: 0, ov: null, round: 0, computing: false };
      states.set(reader, state);
      if (state.computing) return;
      state.computing = true;
      const at = version;
      try {
        const citing = citingOf(reader);
        const relatedIDs = citing
          ? citing.relatedItems.map((key) => Zotero.Items.getIDFromLibraryAndKey(citing.libraryID, key)).filter(Boolean)
          : [];
        const links = new Map();
        for (const ref of ov.references) {
          const hit = await library.findEntry(ref.text, { relatedIDs, libraryID: citing?.libraryID, dois: M.idsOfLinks(ref.links).dois });
          if (!hit || (citing && hit.record.id === citing.id)) continue;
          const file = await actions.bestFile(hit.record.id);
          links.set(ref.key, { itemID: hit.record.id, fileID: file ? file.id : null, title: hit.record.title, by: hit.by });
        }
        const marked = [];
        for (const s of kept) {
          if (ov.references.some((r) => links.has(r.key) && positionsOverlap(r.position, s.position))) continue;
          const item = Zotero.Items.getByLibraryAndKey(s.item.lib, s.item.key);
          if (!item || item.deleted || !item.isRegularItem() || (citing && item.id === citing.id)) continue;
          const file = await actions.bestFile(item.id);
          marked.push({ position: s.position, link: { itemID: item.id, fileID: file ? file.id : null, title: String(item.getField("title") || ""), by: "selected" } });
        }
        state.links = links;
        state.spots = marked;
        state.version = at;
        state.ov = ov;
        state.round++;
      } catch (e) {
        log(`linking failed: ${e}`);
      } finally {
        state.computing = false;
      }
    }

    async function openLinked(link) {
      stats?.bump("citation_opened");
      if (link.fileID) return actions.open(link.fileID);
      const win = Zotero.getMainWindow();
      win.Zotero_Tabs.select("zotero-pane");
      await win.ZoteroPane.selectItem(link.itemID);
    }

    function stop(e) {
      e.stopPropagation();
      e.preventDefault();
    }

    function markEl(doc, css, title, onClick) {
      const el = doc.createElement("div");
      el.className = "sf-mark";
      el.style.cssText = `position:absolute;pointer-events:auto;cursor:pointer;${css}`;
      el.title = title;
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "dblclick"]) el.addEventListener(type, stop);
      el.addEventListener("click", (e) => {
        stop(e);
        onClick(el);
      });
      return el;
    }

    function chooser(doc, layer, at, links) {
      for (const old of layer.querySelectorAll(".sf-menu")) old.remove();
      const menu = doc.createElement("div");
      menu.className = "sf-menu";
      menu.style.cssText = `position:absolute;left:${at[0]}px;top:${at[1] + 3}px;z-index:10;pointer-events:auto;background:Canvas;color:CanvasText;border:1px solid rgba(128,128,128,.4);border-radius:6px;box-shadow:0 4px 14px rgba(0,0,0,.18);padding:4px;font:12px/1.35 system-ui,sans-serif;max-width:360px`;
      for (const l of links) {
        const item = doc.createElement("div");
        item.textContent = `${l.fileID ? "Open PDF" : "Show in library"}: ${l.title}`;
        item.style.cssText = "padding:4px 8px;border-radius:4px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
        for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) item.addEventListener(type, stop);
        item.addEventListener("mouseenter", () => {
          item.style.background = "rgba(128,128,128,.15)";
        });
        item.addEventListener("mouseleave", () => {
          item.style.background = "";
        });
        item.addEventListener("click", (e) => {
          stop(e);
          menu.remove();
          openLinked(l).catch((err) => log(`open failed: ${err}`));
        });
        menu.append(item);
      }
      layer.append(menu);
      const close = (e) => {
        if (!menu.contains(e.target)) {
          menu.remove();
          doc.removeEventListener("pointerdown", close, true);
        }
      };
      doc.addEventListener("pointerdown", close, true);
    }

    function draw(reader, ov) {
      const state = states.get(reader);
      const view = viewOf(reader);
      if (!state || !view) return;
      const win = view._iframeWindow;
      const pages = win?.PDFViewerApplication?.pdfViewer?._pages;
      if (!pages) return;
      const doc = win.document;
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        if (!page?.div || !page.viewport) continue;
        const sig = `${page.viewport.scale}|${page.viewport.rotation}|${state.round}`;
        let layer = page.div.querySelector(":scope > .sf-marks");
        if (layer && layer.dataset.sig === sig) continue;
        if (layer) layer.remove();
        layer = doc.createElement("div");
        layer.className = "sf-marks";
        layer.dataset.sig = sig;
        layer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:6;pointer-events:none";
        // PDF points to page pixels with the viewport's own transform, read as numbers: calling the viewport's
        // methods with arrays made here fails, since they belong to the reader's page and these to the plugin.
        const t = Array.from(page.viewport.transform, Number);
        const vp = (r) => box([t[0] * r[0] + t[2] * r[1] + t[4], t[1] * r[0] + t[3] * r[1] + t[5], t[0] * r[2] + t[2] * r[3] + t[4], t[1] * r[2] + t[3] * r[3] + t[5]]);
        for (const c of ov.citations) {
          if (c.position.pageIndex !== i) continue;
          const linked = c.refs.map((r) => state.links.get(r.key)).filter(Boolean);
          if (!linked.length) continue;
          const label = linked.map((l) => `${l.fileID ? "Open PDF" : "In your library"}: ${l.title}`).join("\n");
          for (const r of c.position.rects) {
            const [x1, y1, x2, y2] = vp(r);
            layer.append(
              markEl(
                doc,
                `left:${x1}px;top:${y1}px;width:${x2 - x1}px;height:${y2 - y1}px;border-bottom:2px solid ${GREEN};background:rgba(18,161,80,.10);border-radius:2px`,
                label,
                () => (linked.length === 1 ? openLinked(linked[0]).catch((e) => log(`open failed: ${e}`)) : chooser(doc, layer, [x1, y2], linked)),
              ),
            );
          }
        }
        // A reference-list entry: a bar down its left side and a pill after its last line, past its widest line: a
        // selection may stop partway along its last line, and the pill must not cover the rest. A spot's marks say so
        // in their class (tests).
        const entry = (position, l, spot) => {
          for (const part of pagesOf(position)) {
            if (part.page !== i || !part.rects.length) continue;
            const rs = part.rects.map(vp);
            const top = Math.min(...rs.map((r) => r[1]));
            const bottom = Math.max(...rs.map((r) => r[3]));
            const left = Math.min(...rs.map((r) => r[0]));
            const right = Math.max(...rs.map((r) => r[2]));
            const last = rs[rs.length - 1];
            const label = `${l.fileID ? "Open PDF" : "In your library"}: ${l.title}`;
            const bar = markEl(doc, `left:${left - 7}px;top:${top}px;width:3px;height:${bottom - top}px;background:${GREEN};border-radius:2px`, label, () => openLinked(l).catch((e) => log(`open failed: ${e}`)));
            const pill = markEl(
              doc,
              `left:${right + 4}px;top:${(last[1] + last[3]) / 2 - 7}px;height:14px;padding:0 5px;font:600 10px/14px system-ui,sans-serif;color:#fff;background:${l.fileID ? GREEN : "#6b7280"};border-radius:7px;white-space:nowrap`,
              label,
              () => openLinked(l).catch((e) => log(`open failed: ${e}`)),
            );
            pill.textContent = l.fileID ? "PDF ↗" : "In library";
            if (spot) for (const el of [bar, pill]) el.classList.add("sf-spot");
            layer.append(bar, pill);
          }
        };
        for (const ref of ov.references) {
          const l = state.links.get(ref.key);
          if (l) entry(ref.position, l);
        }
        for (const s of state.spots) entry(s.position, s.link, true);
        page.div.append(layer);
      }
    }

    function watchPopups(reader) {
      if (observers.has(reader) || !ui) return;
      const doc = reader._iframeWindow?.document;
      if (!doc?.documentElement) return;
      const MO = Zotero.getMainWindow().MutationObserver;
      const mo = new MO(() => {
        const popup = doc.querySelector(".citation-popup");
        if (!popup || popup.querySelector(".sf-panel")) return;
        const selected = viewOf(reader)?._selectedOverlay;
        if (!selected || selected.type !== "citation" || !selected.references?.length) return;
        const entries = [...selected.references].map(plainRef).map((r) => ({ ...r, key: keyOf(r) }));
        ui.citationPopup(doc, popup.querySelector(".inner") || popup, entries, citingOf(reader));
      });
      mo.observe(doc.documentElement, { childList: true, subtree: true });
      observers.set(reader, mo);
    }

    async function tick() {
      const open = new Set();
      for (const reader of Zotero.Reader._readers || []) {
        if (reader.type !== "pdf") continue;
        open.add(reader);
        watchPopups(reader);
        const kept = spots ? spots.of(fileOf(reader)) : [];
        const ov = overlaysOf(reader) || (kept.length ? NONE : null);
        if (!ov) continue;
        const state = states.get(reader);
        // Again when the library changed, or Zotero has read more pages.
        if (!state || state.version !== version || state.ov !== ov) await compute(reader, ov, kept);
        draw(reader, ov);
      }
      for (const reader of [...states.keys()]) if (!open.has(reader)) states.delete(reader);
      for (const [reader, mo] of [...observers]) {
        if (!open.has(reader)) {
          try {
            mo.disconnect();
          } catch {}
          observers.delete(reader);
        }
      }
    }

    function removeAll() {
      for (const mo of observers.values()) {
        try {
          mo.disconnect();
        } catch {}
      }
      observers.clear();
      for (const reader of Zotero.Reader._readers || []) {
        try {
          const doc = viewOf(reader)?._iframeWindow?.document;
          for (const el of doc ? doc.querySelectorAll(".sf-marks") : []) el.remove();
        } catch {}
      }
      states.clear();
    }

    /** For tests and the status line: the links found for an open PDF. */
    function linksFor(reader) {
      return states.get(reader)?.links || null;
    }

    /** For tests: the spots marked in an open PDF, as { position, link }. */
    function spotsFor(reader) {
      return states.get(reader)?.spots || null;
    }

    return { tick, invalidate, removeAll, linksFor, spotsFor, setUI: (u) => (ui = u) };
  }

  root.SFReader = { viewOf, overlaysOf, entriesForSelection, citingOf, citingInfo, fileOf, plainPosition, createLinker, keyOf };
})(this);
