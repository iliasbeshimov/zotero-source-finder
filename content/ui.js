// The panel Source Finder adds to the reader's popups: the selection popup and Zotero's citation popup.
//
// Nothing leaves the computer until the reader clicks "Find source": before that, the panel only checks the
// library. Then it asks each source in turn, naming it as it goes, until one fits. Each reference ends in one of
// these states:
//   in your library        Open PDF (or Find PDF), and the reference is linked to the paper that cites it
//   free copy available    Add with PDF (Unpaywall's copy, or the arXiv preprint)
//   no free copy           Open publisher page or Library Lookup in the browser (the Zotero Connector saves it with
//                          the reader's own access, or they buy it there), or Add to library
//   is this it?            up to three close records, none accepted until the reader picks one
//   not found / couldn't search: Search Google Scholar, the one place left (it has no API to search for them), and
//                          Report a miss (a GitHub issue the reader fills in and posts)
// What it does is counted on this computer only (stats.js).
// When a service turned a search away, a note under the panel says why and how to avoid it (a free OpenAlex key, an
// email for Crossref), with a button to Source Finder's settings.
(function (root) {
  "use strict";
  const M = root.SFMatch;
  const Zotero = root.Zotero;

  const CSS = `
.sf-panel{border-top:1px solid rgba(128,128,128,.28);padding:7px 9px 9px;width:330px;max-width:100%;box-sizing:border-box;font:12px/1.4 -apple-system,system-ui,sans-serif;color:inherit;text-align:left;white-space:normal}
.selection-popup .sf-panel{width:auto;padding:7px 0 0}
.sf-row+.sf-row{margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,.28)}
.sf-title{font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sf-meta,.sf-hint,.sf-excerpt{opacity:.72}
.sf-excerpt{font-size:11px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sf-status{margin-top:3px}
.sf-ok{color:#12a150}
.sf-warn{color:#b45309}
.sf-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.sf-btn{font:inherit;padding:2px 9px;border-radius:5px;border:1px solid rgba(128,128,128,.5);background:transparent;color:inherit;cursor:pointer}
.sf-btn:hover{background:rgba(128,128,128,.14)}
.sf-primary{background:#2f6fdf;border-color:#2f6fdf;color:#fff}
.sf-primary:hover{background:#255bc0}
.sf-btn[disabled]{opacity:.5;cursor:default}
.sf-cand{margin-top:6px;padding-left:8px;border-left:2px solid rgba(128,128,128,.35)}
.sf-small{font-size:11px}
.sf-src{opacity:.6;margin-top:2px}
.sf-alert{margin-top:8px;padding:6px 8px;border-radius:6px;background:rgba(217,119,6,.13);border:1px solid rgba(217,119,6,.45)}
.sf-alert .sf-actions{margin-top:5px}`;

  function createUI({ lookup, library, actions, linker, log, openSettings, stats, history, about, spots }) {
    /** Counted on this computer only (stats.js). */
    const count = (name) => stats?.bump(name);
    /**
     * A reference selected where Zotero found none (ctx.spot), once it is a work in the library: kept, so the linker
     * marks it where it was selected (spots.js). Never the paper itself.
     */
    const keep = (ctx, itemOrID) => {
      if (!ctx?.spot || !spots) return;
      const item = typeof itemOrID === "number" ? Zotero.Items.get(itemOrID) : itemOrID;
      if (!item?.key || item.id === ctx.citing?.id) return;
      try {
        spots.remember(ctx.spot.file, { text: ctx.spot.text, position: ctx.spot.position, item: { lib: item.libraryID, key: item.key } });
      } catch (e) {
        log(`spot not kept: ${e}`);
      }
    };
    /** What came of a reference, for Source Finder's window: on this computer only (history.js). */
    const note = (ctx, entry, patch) =>
      Promise.resolve(history?.record(ctx?.citing || null, entry.text, patch)).catch((e) => log(`history: ${e}`));
    const h = (doc, tag, cls, text) => {
      const e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };
    const swallow = (e) => e.stopPropagation();

    function ensureStyle(doc) {
      if (doc.getElementById("sf-style")) return;
      const s = doc.createElement("style");
      s.id = "sf-style";
      s.textContent = CSS;
      (doc.head || doc.documentElement).append(s);
    }

    function button(doc, label, onClick, primary) {
      const b = h(doc, "button", `sf-btn${primary ? " sf-primary" : ""}`, label);
      b.type = "button";
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) b.addEventListener(type, swallow);
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (b.disabled) return;
        Promise.resolve(onClick(b)).catch((err) => log(`action failed: ${err?.stack || err}`));
      });
      return b;
    }

    const meta = (w) =>
      [
        (w.authors || [])
          .slice(0, 2)
          .map((a) => a.family)
          .filter(Boolean)
          .join(", ") + ((w.authors || []).length > 2 ? " et al." : ""),
        w.year,
        w.container,
      ]
        .filter(Boolean)
        .join(" · ");
    /** "A", "A and B", "A, B and C". */
    const and = (xs, word = "and") => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${word} ${xs[xs.length - 1]}`);
    const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    /**
     * Why services weren't heard (lookup.js: a refusal after one retry, a busy service, the day's allowance), grouped:
     * "OpenAlex and Semantic Scholar were busy".
     */
    const WHY = {
      limited: (s) => `${and(s)} ${s.length > 1 ? "are" : "is"} refusing requests`,
      busy: (s) => `${and(s)} ${s.length > 1 ? "were" : "was"} busy`,
      daily: (s) => `${and(s.map((x) => `${x}'s`))} free searches for today are used up`,
      down: (s) => `${and(s)} didn't answer`,
    };
    function why(skipped) {
      const groups = new Map();
      for (const k of skipped) {
        const w = WHY[k.why] ? k.why : "down";
        if (!groups.has(w)) groups.set(w, []);
        if (!groups.get(w).includes(k.service)) groups.get(w).push(k.service);
      }
      return [...groups].map(([w, services]) => WHY[w](services)).join("; ");
    }
    const excerpt = (text) => M.stripLabel(text).slice(0, 160);
    const fileLabel = (file) => (file && file.attachmentContentType === "application/pdf" ? "PDF" : "file");

    function notice(line) {
      try {
        const pw = new Zotero.ProgressWindow({ closeOnClick: true });
        pw.changeHeadline("Source Finder");
        pw.addDescription(line);
        pw.show();
        pw.startCloseTimer(5000);
      } catch {}
    }

    /**
     * Zotero places its popups for what they hold when they open; the panel grows after that. When it would run past
     * the bottom of the window, it scrolls instead, so its buttons stay in reach.
     */
    function fit(el, reveal) {
      const panelEl = el?.closest?.(".sf-panel");
      if (!panelEl) return;
      const scrolled = panelEl.scrollTop;
      panelEl.style.maxHeight = "";
      panelEl.style.overflowY = "";
      const win = panelEl.ownerDocument.defaultView;
      const r = panelEl.getBoundingClientRect();
      const room = Math.floor(win.innerHeight - r.top - 16);
      if (r.height > room && room >= 120) {
        panelEl.style.maxHeight = `${room}px`;
        panelEl.style.overflowY = "auto";
        panelEl.scrollTop = scrolled;
        // A note added at the end (what to do about a refusal) is scrolled into view, its button last.
        if (reveal) {
          const below = el.getBoundingClientRect().bottom - panelEl.getBoundingClientRect().bottom;
          if (below > 0) panelEl.scrollTop += Math.ceil(below) + 6;
        }
      }
    }

    function fill(row, doc, { title, metaLine, status, statusClass, source, buttons = [], extra = [] }) {
      row.replaceChildren();
      if (title) row.append(h(doc, "div", "sf-title", title));
      if (metaLine) row.append(h(doc, "div", "sf-meta", metaLine));
      for (const x of extra) row.append(x);
      if (status) row.append(h(doc, "div", `sf-status ${statusClass || ""}`, status));
      if (source) row.append(h(doc, "div", "sf-src sf-small", source));
      if (buttons.length) {
        const bar = h(doc, "div", "sf-actions");
        bar.append(...buttons);
        row.append(bar);
      }
      fit(row);
    }

    // ---------- the states of one reference

    async function inLibrary(row, doc, record, ctx, { justLinked } = {}) {
      keep(ctx, record.id);
      const linked = justLinked ?? (ctx.citing ? await actions.link(ctx.citing, record.id).catch(() => false) : false);
      if (linked) linker.invalidate();
      if (linked && justLinked === undefined) count("linked");
      const file = await actions.bestFile(record.id);
      const status = `In your library${linked ? " · linked to this paper" : ""}`;
      const openBtn = (f) =>
        button(doc, `Open ${fileLabel(f)}`, () => {
          count("opened_pdf");
          return actions.open(f.id);
        }, true);
      if (file) return fill(row, doc, { title: record.title, metaLine: meta(record), status, statusClass: "sf-ok", buttons: [openBtn(file)] });
      fill(row, doc, {
        title: record.title,
        metaLine: meta(record),
        status: `${status} · no PDF`,
        statusClass: "sf-ok",
        buttons: [
          button(
            doc,
            "Find PDF",
            async (b) => {
              b.disabled = true;
              b.textContent = "Looking for a PDF…";
              count("find_pdf");
              const f = await actions.findPDF(record.id);
              if (f) {
                count("find_pdf_found");
                linker.invalidate();
                return fill(row, doc, { title: record.title, metaLine: meta(record), status: "PDF added", statusClass: "sf-ok", buttons: [openBtn(f)] });
              }
              fill(row, doc, {
                title: record.title,
                metaLine: meta(record),
                status: "No PDF found. Your library's access may work on the publisher's page.",
                statusClass: "sf-warn",
                buttons: [
                  button(doc, "Open publisher page", () => {
                    count("open_publisher");
                    Zotero.launchURL(actions.browserURL(record, ""));
                  }),
                ],
              });
            },
            true,
          ),
        ],
      });
    }

    async function found(row, doc, work, entry, ctx) {
      const hits = await library.findWork(work, ctx.citing?.libraryID);
      if (hits.length) {
        count("in_library");
        note(ctx, entry, { outcome: "found", work, item: Zotero.Items.get(hits[0].id) });
        return inLibrary(row, doc, hits[0], ctx);
      }
      const from = work.source ? `From ${work.source}` : null;
      const looking = (service) =>
        fill(row, doc, { title: work.title, metaLine: meta(work), status: `Looking for a free copy${service ? `: ${service}…` : "…"}`, statusClass: "sf-hint", source: from });
      looking(null);
      const copy = await actions.freeCopy(work, { onStep: looking });
      note(ctx, entry, { outcome: "found", work, free: copy.free ? copy.via : false });
      const book = !work.doi && (work.type === "book" || !!work.isbn);
      count(
        copy.free
          ? { Unpaywall: "free_unpaywall", arXiv: "free_arxiv", "Internet Archive": "free_archive" }[copy.via] || "free_other"
          : work.ebook === "borrowable"
            ? "borrowable"
            : copy.free === null && !book
              ? "free_unknown"
              : "no_free",
      );
      // Where the record came from, and where the free copy is (Zotero's open-access lookup is its own mirror of
      // Unpaywall), or where it was looked for.
      const missed = why(copy.skipped.filter((k) => !copy.checked.includes(k.service)));
      const source = [
        from,
        copy.via === "Unpaywall"
          ? "PDF via Unpaywall"
          : copy.via === "arXiv"
            ? copy.found
              ? "a preprint: it may differ from the published version"
              : "PDF from arXiv"
            : copy.via === "Internet Archive"
              ? "free at the Internet Archive"
              : copy.checked.length
                ? `checked ${and(copy.checked)}`
                : null,
        missed || null,
      ]
        .filter(Boolean)
        .join(" · ");
      // A free preprint the record didn't name: added with the published record, then its PDF from arXiv.
      const target = copy.via === "arXiv" && !M.arxivOf(work) ? { ...work, arxiv: copy.arxiv } : work;

      const add = async (pdf) => {
        const trying = pdf ? (copy.free ? "Adding, with its PDF…" : "Adding, and asking the publisher for the PDF through your connection…") : "Adding…";
        count(pdf ? "add_with_pdf" : "add_without_pdf");
        fill(row, doc, { title: work.title, metaLine: meta(work), status: trying, statusClass: "sf-hint" });
        let res;
        try {
          res = await actions.add(target, ctx.citing, { pdf });
        } catch (e) {
          log(`add failed: ${e?.stack || e}`);
          count("add_failed");
          return fill(row, doc, {
            title: work.title,
            metaLine: meta(work),
            status: "Couldn't add it.",
            statusClass: "sf-warn",
            buttons: [button(doc, "Try again", () => add(pdf), true), ...(work.doi ? [button(doc, "Open publisher page", () => browser(undefined, undefined, "open_publisher"))] : [])],
          });
        }
        linker.invalidate();
        keep(ctx, res.item);
        count("added");
        if (res.file) count("added_with_file");
        if (res.linked) count("linked");
        note(ctx, entry, { item: res.item, file: !!res.file, linked: !!res.linked, added: true });
        const linkedText = res.linked ? " · linked to this paper" : "";
        if (res.file) {
          notice(res.doubt ? `Added “${work.title}”; its PDF may not be this work.` : `Added “${work.title}” with its ${fileLabel(res.file)}.`);
          return fill(row, doc, {
            title: work.title,
            metaLine: meta(work),
            status: res.doubt
              ? `Added${linkedText}. Its PDF may not be this work (its first pages don't read as it): open it to check. It's tagged “Source Finder: check this PDF”.`
              : `Added with its ${fileLabel(res.file)}${linkedText}`,
            statusClass: res.doubt ? "sf-warn" : "sf-ok",
            buttons: [
              button(doc, `Open ${fileLabel(res.file)}`, () => {
                count("opened_pdf");
                return actions.open(res.file.id);
              }, true),
            ],
          });
        }
        if (res.pending) {
          notice(`Added “${work.title}”; its PDF is still downloading.`);
          return fill(row, doc, {
            title: work.title,
            metaLine: meta(work),
            status: `Added${linkedText}. Its PDF is still downloading from a slow server; it appears on the item when it comes.`,
            statusClass: "sf-ok",
            buttons: getIt(),
          });
        }
        notice(`Added “${work.title}”${pdf ? "; no PDF found" : ""}.`);
        fill(row, doc, {
          title: work.title,
          metaLine: meta(work),
          status: pdf && !copy.free ? `Added${linkedText}. No PDF through this connection.` : `Added without a PDF${linkedText}`,
          statusClass: "sf-ok",
          buttons: getIt(),
        });
      };

      /** Open a page in the browser, and link the item if the reader saves it there with the Zotero Connector. */
      const browser = (url, where = "the publisher's page", kind = "open_publisher") => {
        count(kind);
        note(ctx, entry, { went: { open_publisher: "publisher", open_library: "library", open_worldcat: "worldcat", open_openlibrary: "openlibrary" }[kind] || "publisher" });
        actions.openInBrowser(work, ctx.citing, entry.text, async (item, linked) => {
          linker.invalidate();
          keep(ctx, item);
          count("saved_from_browser");
          if (linked) count("linked");
          note(ctx, entry, { item, linked: !!linked, added: true });
          notice(`Saved “${item.getField("title")}”${linked ? " and linked it" : ""}.`);
          if (!row.isConnected) return;
          const rec = library.recordOf(item);
          inLibrary(row, doc, rec, ctx, { justLinked: linked }).catch((e) => log(e));
        }, url);
        fill(row, doc, {
          title: work.title,
          metaLine: meta(work),
          status: `Opened ${where} in your browser. Save it there with the Zotero Connector and it's linked here.`,
          statusClass: "sf-hint",
        });
      };

      /** Where to get a copy that isn't free: the publisher, the reader's library, a library catalogue. */
      const getIt = () => {
        const out = [];
        const publisher = actions.publisherURL(work);
        const libraryPage = actions.libraryURL(work);
        if (publisher) {
          const b = button(doc, "Open publisher page", () => browser(publisher));
          b.title = "The publisher's page: read it there with your library's access, or buy it.";
          out.push(b);
        }
        if (libraryPage) {
          const b = button(doc, "Library Lookup", () => browser(libraryPage, "your library's page for it", "open_library"));
          b.title = "Your library's link resolver (set in Zotero's settings, General → Locate): whether your library has it.";
          out.push(b);
        } else if (book) {
          const b = button(doc, "Find in a library", () => browser(actions.catalogueURL(work), "WorldCat, the libraries' catalogue,", "open_worldcat"));
          b.title = "WorldCat: the libraries near you that hold it.";
          out.push(b);
        }
        return out;
      };

      if (copy.free && copy.via === "Internet Archive") {
        return fill(row, doc, {
          title: work.title,
          metaLine: meta(work),
          status: "Free to read online",
          statusClass: "sf-ok",
          source,
          buttons: [
            button(doc, "Read at Open Library", () => browser(actions.openLibraryURL(work), "Open Library", "open_openlibrary"), true),
            button(doc, "Add to library", () => add(false)),
          ],
        });
      }
      if (copy.free) {
        return fill(row, doc, {
          title: work.title,
          metaLine: meta(work),
          status: copy.via === "arXiv" && copy.found ? "Free preprint on arXiv" : "Free copy available",
          statusClass: "sf-ok",
          source,
          buttons: [button(doc, "Add with PDF", () => add(true), true), button(doc, "Add without PDF", () => add(false))],
        });
      }
      const buttons = getIt();
      if (buttons[0]) buttons[0].classList.add("sf-primary");
      if (work.ebook === "borrowable" && work.openLibrary) {
        buttons.unshift(button(doc, "Borrow at Open Library", () => browser(actions.openLibraryURL(work), "Open Library", "open_openlibrary"), true));
        buttons[1]?.classList.remove("sf-primary");
      }
      // Added through this connection: on a campus network or a library VPN the publisher often hands Zotero the PDF.
      const addIt = button(doc, "Add to library", () => add(!book));
      addIt.title = book
        ? "Adds it to your library, without a file."
        : "Adds it, and asks the publisher for the PDF from this computer: that works on a campus network or a library VPN.";
      buttons.push(addIt);
      fill(row, doc, {
        title: work.title,
        metaLine: meta(work),
        status:
          work.ebook === "borrowable"
            ? "Free to borrow with an Open Library account"
            : copy.free === null && !book
              ? "Couldn't check for a free copy."
              : "No free copy found.",
        statusClass: "sf-warn",
        source,
        buttons,
      });
    }

    function choose(row, doc, candidates, entry, ctx, missed) {
      const extra = [h(doc, "div", "sf-excerpt", excerpt(entry.text)), h(doc, "div", "sf-status", "Is this it?")];
      for (const c of candidates) {
        const cand = h(doc, "div", "sf-cand");
        cand.append(h(doc, "div", "sf-title", c.work.title));
        cand.append(h(doc, "div", "sf-meta sf-small", [meta(c.work), c.by === "the book it is in" ? "the book the chapter is in" : null, c.work.source].filter(Boolean).join(" · ")));
        const bar = h(doc, "div", "sf-actions");
        bar.append(
          button(doc, "This one", () => {
            count("picked");
            return found(row, doc, c.work, entry, ctx);
          }),
        );
        cand.append(bar);
        extra.push(cand);
      }
      fill(row, doc, {
        extra,
        source: missed ? `Not searched: ${missed}.` : null,
        buttons: [
          scholarButton(doc, entry, ctx, "None of these: search Google Scholar"),
          reportButton(doc, entry, ctx, `It offered ${candidates.length === 1 ? "one close record" : `${candidates.length} close records`} to choose from, and none was it.`, missed),
        ],
      });
    }

    /** A reference it should have found: a GitHub issue, filled in, that the reader checks and posts themselves. */
    function reportButton(doc, entry, ctx, outcome, missed) {
      const b = button(doc, "Report a miss", () => {
        count("reported");
        note(ctx, entry, { reported: true });
        Zotero.launchURL(root.SFStats.reportURL({ text: M.stripLabel(entry.text), outcome, missed, ...(about?.() || {}) }));
      });
      b.title = "Opens a new issue on GitHub, filled in with this reference and what was searched. It's public: you can edit it before posting.";
      return b;
    }

    /** Google Scholar, the place left when no catalogue has it. It has no API: the reader searches it. */
    function scholarButton(doc, entry, ctx, label = "Search Google Scholar") {
      const b = button(doc, label, () => {
        count("scholar");
        note(ctx, entry, { scholar: true });
        actions.openInBrowser(null, ctx.citing, entry.text);
      });
      b.title = "Google Scholar finds copies on authors' own pages. It has no public API, so Source Finder can't search it for you.";
      return b;
    }

    /** What the lookup gets besides the text: the identifiers the reference links to, its number, the citing paper's DOI. */
    function findOptions(entry, ctx) {
      const ids = M.idsOfLinks(entry.links);
      // The paper's DOI (its field, else Extra), or its title, author and year for the lookup to find its DOI by.
      const info = ctx?.citing ? root.SFReader.citingInfo(ctx.citing) : null;
      return { hints: { ...ids, index: entry.index ?? null }, citingDOI: info?.doi || null, citing: info && !info.doi ? info.paper : null };
    }

    async function resolveRow(row, doc, entry, ctx, alerts) {
      const searching = (service) =>
        fill(row, doc, { extra: [h(doc, "div", "sf-excerpt", excerpt(entry.text))], status: `Searching ${service || "the catalogues"}…`, statusClass: "sf-hint" });
      searching(null);
      count("looked_up");
      const r = await lookup.resolve(entry.text, { onStep: searching, ...findOptions(entry, ctx) });
      const refused = new Set((r.skipped || []).map((k) => `refused_${root.SFStats.slug(k.service)}_${root.SFStats.slug(k.why)}`));
      for (const name of refused) count(name);
      if (r.status === "found") {
        count("found");
        count(`found_${root.SFStats.slug(r.work.source)}`);
        return found(row, doc, r.work, entry, ctx);
      }
      const missed = why(r.skipped);
      const again = () =>
        button(doc, "Try again", () => {
          count("retry");
          return resolveRow(row, doc, entry, ctx, alerts);
        }, true);
      if (r.status === "choose") {
        count("choose");
        note(ctx, entry, { outcome: "choose", said: `It offered ${r.candidates.length === 1 ? "one close record" : `${r.candidates.length} close records`} to choose from, and none was it.`, missed: missed || null });
        choose(row, doc, r.candidates, entry, ctx, missed);
      } else if (r.status === "not-found") {
        count("not_found");
        const status = `Not found in ${and(r.checked, "or")}.`;
        note(ctx, entry, { outcome: "not_found", said: status, missed: missed || null });
        fill(row, doc, {
          extra: [h(doc, "div", "sf-excerpt", excerpt(entry.text))],
          status,
          statusClass: "sf-warn",
          source: missed ? `Not searched: ${missed}.` : null,
          buttons: [...(missed ? [again()] : []), scholarButton(doc, entry, ctx), reportButton(doc, entry, ctx, status, missed)],
        });
      } else {
        count("couldnt_search");
        note(ctx, entry, { outcome: "unchecked", said: `Couldn't search: ${missed}.`, missed: missed || null });
        fill(row, doc, {
          extra: [h(doc, "div", "sf-excerpt", excerpt(entry.text))],
          status: `Couldn't search: ${missed}.`,
          statusClass: "sf-warn",
          buttons: [again(), scholarButton(doc, entry, ctx)],
        });
      }
      // A refusal that may have cost the answer (the others are asked only while nothing fits for certain): the note
      // goes under the row once it is drawn. Scrolled into view when the panel is capped, unless the row is a list
      // to choose from, which matters more.
      alerts?.add(r.skipped, r.status !== "choose");
    }

    /**
     * The note under the panel when a service turned searches away and the reader can do something about it: a
     * free OpenAlex key (its own allowance, no busy-time refusals), or an email for Crossref's faster lane. Once per
     * panel, however many references hit it.
     */
    function limitAlert(doc, panelEl) {
      const seen = [];
      let el = null;
      const render = () => {
        const st = lookup.status();
        const openAlex = seen.find((k) => k.service === "OpenAlex" && k.why !== "down");
        const crossref = seen.find((k) => k.service === "Crossref" && k.why === "limited");
        let text = null;
        let action = null;
        if (st.keyTrouble === "inactive") {
          text = "Your OpenAlex key isn't active yet: open the link in OpenAlex's email. Until then, searches go without it.";
          action = ["OpenAlex settings", "#sf-openalex"];
        } else if (st.keyTrouble === "rejected") {
          text = "OpenAlex didn't accept your key, so searches went without it.";
          action = ["Check the key", "#sf-openalex"];
        } else if (openAlex && st.hasKey) {
          text = openAlex.why === "daily" ? `OpenAlex wasn't searched: your key's searches for today are used up${openAlex.until ? `, until ${clock(openAlex.until)}` : ""}.` : "OpenAlex wasn't searched: it is refusing requests right now.";
        } else if (openAlex) {
          text = `${
            openAlex.why === "daily"
              ? `OpenAlex wasn't searched: your network's free searches for today are used up${openAlex.until ? `, until ${clock(openAlex.until)}` : ""}.`
              : openAlex.why === "busy"
                ? "OpenAlex wasn't searched: without a key, it turns searches away when busy."
                : "OpenAlex wasn't searched: it is refusing requests without a key."
          } A free key gives you 1,000 searches a day.`;
          action = ["Add a free key…", "#sf-openalex"];
        } else if (crossref) {
          text = st.hasEmail ? "Crossref is limiting requests right now; try again in a minute." : "Crossref is limiting requests right now. With your email added, it answers in a faster lane.";
          if (!st.hasEmail) action = ["Add your email…", "#sf-crossref"];
        }
        if (!text) return;
        const fresh = !el;
        el ??= h(doc, "div", "sf-alert");
        el.replaceChildren(h(doc, "div", "sf-small", text));
        if (action && openSettings) {
          const bar = h(doc, "div", "sf-actions");
          bar.append(
            button(doc, action[0], () => {
              count("alert_settings");
              return openSettings(action[1]);
            }),
          );
          el.append(bar);
        }
        if (!el.isConnected) panelEl.append(el);
        fit(el, fresh && reveal);
      };
      let reveal = false;
      return {
        /** Notes a row's refusals; `show` scrolls a capped panel to the note when it first appears. */
        add(skipped, show) {
          seen.push(...(skipped || []));
          reveal = !!show;
          render();
        },
      };
    }

    // ---------- the panel

    /**
     * Fill `panelEl` for a list of references. The library is checked at once; the outside services only after a click.
     * @param {{citing: object|null}} ctx
     */
    async function panel(doc, panelEl, entries, ctx) {
      const relatedIDs = ctx.citing
        ? ctx.citing.relatedItems.map((key) => Zotero.Items.getIDFromLibraryAndKey(ctx.citing.libraryID, key)).filter(Boolean)
        : [];
      const list = entries.slice(0, 5);
      const known = [];
      for (const e of list) known.push(await library.findEntry(e.text, { relatedIDs, libraryID: ctx.citing?.libraryID, dois: M.idsOfLinks(e.links).dois }).catch(() => null));
      const rows = list.map(() => h(doc, "div", "sf-row"));
      panelEl.replaceChildren(...rows);
      const unknown = [];
      for (let i = 0; i < list.length; i++) {
        if (known[i]) {
          const rec = known[i].record;
          keep(ctx, rec.id);
          const f = await actions.bestFile(rec.id);
          if (f) {
            fill(rows[i], doc, {
              title: rec.title,
              metaLine: meta(rec),
              status: "In your library",
              statusClass: "sf-ok",
              buttons: [
                button(doc, `Open ${fileLabel(f)}`, async () => {
                  count("opened_pdf");
                  const linked = ctx.citing ? await actions.link(ctx.citing, rec.id).catch(() => false) : false;
                  if (linked) linker.invalidate();
                  note(ctx, list[i], { outcome: "in_library", item: Zotero.Items.get(rec.id), linked: !!linked, opened: true });
                  await actions.open(f.id);
                }, true),
              ],
            });
          } else {
            inLibraryNoFile(rows[i], doc, rec, ctx);
          }
        } else {
          unknown.push(i);
          fill(rows[i], doc, { extra: [h(doc, "div", "sf-excerpt", excerpt(list[i].text))] });
        }
      }
      if (!unknown.length) return;
      const go = button(
        doc,
        unknown.length === 1 ? "Find source" : `Find ${unknown.length} sources`,
        async () => {
          bar.remove();
          const alerts = limitAlert(doc, panelEl);
          for (const i of unknown) await resolveRow(rows[i], doc, list[i], ctx, alerts).catch((e) => log(`lookup failed: ${e?.stack || e}`));
        },
        true,
      );
      const bar = h(doc, "div", "sf-actions");
      bar.append(go);
      panelEl.append(bar);
    }

    function inLibraryNoFile(row, doc, rec, ctx) {
      fill(row, doc, {
        title: rec.title,
        metaLine: meta(rec),
        status: "In your library · no PDF",
        statusClass: "sf-ok",
        buttons: [button(doc, "Find PDF", () => inLibrary(row, doc, rec, ctx).then(() => row.querySelector(".sf-primary")?.click()), true)],
      });
    }

    function mount(doc, container) {
      ensureStyle(doc);
      const el = h(doc, "div", "sf-panel");
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) el.addEventListener(type, swallow);
      container.append(el);
      return el;
    }

    /** Zotero.Reader "renderTextSelectionPopup": add the panel when the selection is about references. */
    function selectionPopup(event) {
      const { reader, doc, params, append } = event;
      const sel = root.SFReader.entriesForSelection(reader, params && params.annotation);
      log(`selection: ${sel ? `${sel.entries.length} from ${sel.from}` : "no reference"}`);
      if (!sel || !sel.entries.length) return;
      const holder = doc.createElement("div");
      append(holder);
      const el = mount(doc, holder);
      const ctx = { citing: root.SFReader.citingOf(reader) };
      // Not one of Zotero's references: where it was selected stands in for it, if it turns out to be in the library.
      // One reference only, since several split from one selection share its rectangles.
      const position = params?.annotation?.position;
      const file = root.SFReader.fileOf(reader);
      if (sel.from === "text" && sel.entries.length === 1 && position && file && reader.type === "pdf")
        ctx.spot = { file, text: sel.entries[0].text, position: root.SFReader.plainPosition(position) };
      panel(doc, el, sel.entries, ctx).catch((e) => log(`panel failed: ${e?.stack || e}`));
    }

    /** Zotero's citation popup (shown on hover): the same panel under the reference it shows. */
    function citationPopup(doc, container, entries, citing) {
      const el = mount(doc, container);
      panel(doc, el, entries, { citing }).catch((e) => log(`panel failed: ${e?.stack || e}`));
    }

    return { selectionPopup, citationPopup, panel };
  }

  root.SFUI = { createUI };
})(this);
