// The panel Source Finder adds to the reader's popups: the selection popup and Zotero's citation popup.
//
// Nothing leaves the computer until the reader clicks "Find source": before that, the panel only checks the
// library. Each reference then ends in one of these states:
//   in your library        Open PDF (or Find PDF), and the reference is linked to the paper that cites it
//   free copy available    Add with PDF
//   no free copy           Open in browser (the Zotero Connector saves it with the reader's own access), or Add
//                          without PDF
//   is this it?            up to three close records, none accepted until the reader picks one
//   not found / couldn't check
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
.sf-small{font-size:11px}`;

  function createUI({ lookup, library, actions, linker, log }) {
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

    function fill(row, doc, { title, metaLine, status, statusClass, buttons = [], extra = [] }) {
      row.replaceChildren();
      if (title) row.append(h(doc, "div", "sf-title", title));
      if (metaLine) row.append(h(doc, "div", "sf-meta", metaLine));
      for (const x of extra) row.append(x);
      if (status) row.append(h(doc, "div", `sf-status ${statusClass || ""}`, status));
      if (buttons.length) {
        const bar = h(doc, "div", "sf-actions");
        bar.append(...buttons);
        row.append(bar);
      }
    }

    // ---------- the states of one reference

    async function inLibrary(row, doc, record, ctx, { justLinked } = {}) {
      const linked = justLinked ?? (ctx.citing ? await actions.link(ctx.citing, record.id).catch(() => false) : false);
      if (linked) linker.invalidate();
      const file = await actions.bestFile(record.id);
      const status = `In your library${linked ? " · linked to this paper" : ""}`;
      const openBtn = (f) => button(doc, `Open ${fileLabel(f)}`, () => actions.open(f.id), true);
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
              const f = await actions.findPDF(record.id);
              if (f) {
                linker.invalidate();
                return fill(row, doc, { title: record.title, metaLine: meta(record), status: "PDF added", statusClass: "sf-ok", buttons: [openBtn(f)] });
              }
              fill(row, doc, {
                title: record.title,
                metaLine: meta(record),
                status: "No PDF found. Your library's access may work on the publisher's page.",
                statusClass: "sf-warn",
                buttons: [button(doc, "Open publisher page", () => Zotero.launchURL(actions.browserURL(record, "")))],
              });
            },
            true,
          ),
        ],
      });
    }

    async function found(row, doc, work, entry, ctx) {
      const hits = await library.findWork(work, ctx.citing?.libraryID);
      if (hits.length) return inLibrary(row, doc, hits[0], ctx);
      fill(row, doc, { title: work.title, metaLine: meta(work), status: "Checking for a free copy…", statusClass: "sf-hint" });
      const free = await actions.freeCopy(work);

      const add = async (pdf) => {
        const trying = pdf ? (free ? "Adding, with its PDF…" : "Adding, and asking for the PDF through your connection…") : "Adding…";
        fill(row, doc, { title: work.title, metaLine: meta(work), status: trying, statusClass: "sf-hint" });
        let res;
        try {
          res = await actions.add(work, ctx.citing, { pdf });
        } catch (e) {
          log(`add failed: ${e?.stack || e}`);
          return fill(row, doc, {
            title: work.title,
            metaLine: meta(work),
            status: "Couldn't add it.",
            statusClass: "sf-warn",
            buttons: [button(doc, "Try again", () => add(pdf), true), button(doc, "Open in browser", browser)],
          });
        }
        linker.invalidate();
        const linkedText = res.linked ? " · linked to this paper" : "";
        if (res.file) {
          notice(`Added “${work.title}” with its ${fileLabel(res.file)}.`);
          return fill(row, doc, {
            title: work.title,
            metaLine: meta(work),
            status: `Added with its ${fileLabel(res.file)}${linkedText}`,
            statusClass: "sf-ok",
            buttons: [button(doc, `Open ${fileLabel(res.file)}`, () => actions.open(res.file.id), true)],
          });
        }
        notice(`Added “${work.title}”${pdf ? "; no PDF found" : ""}.`);
        fill(row, doc, {
          title: work.title,
          metaLine: meta(work),
          status: pdf && !free ? `Added${linkedText}. No PDF through this connection: the publisher's page may work in your browser.` : `Added without a PDF${linkedText}`,
          statusClass: "sf-ok",
          buttons: [button(doc, "Open publisher page", () => Zotero.launchURL(actions.browserURL(work, entry.text)))],
        });
      };

      const browser = () => {
        actions.openInBrowser(work, ctx.citing, entry.text, async (item, linked) => {
          linker.invalidate();
          notice(`Saved “${item.getField("title")}”${linked ? " and linked it" : ""}.`);
          if (!row.isConnected) return;
          const rec = library.recordOf(item);
          inLibrary(row, doc, rec, ctx, { justLinked: linked }).catch((e) => log(e));
        });
        fill(row, doc, {
          title: work.title,
          metaLine: meta(work),
          status: "Opened in your browser. Save it with the Zotero Connector; it is linked here when it arrives.",
          statusClass: "sf-hint",
        });
      };

      const tryAccess = () => {
        const b = button(doc, "Add, try my access", () => add(true));
        b.title = "Adds it and asks the publisher for the PDF from this computer: works on a campus network or a library VPN.";
        return b;
      };

      if (free) {
        return fill(row, doc, {
          title: work.title,
          metaLine: meta(work),
          status: "Free copy available",
          statusClass: "sf-ok",
          buttons: [button(doc, "Add with PDF", () => add(true), true), button(doc, "Add without PDF", () => add(false))],
        });
      }
      fill(row, doc, {
        title: work.title,
        metaLine: meta(work),
        status: work.doi ? (free === null ? "Couldn't check for a free copy." : "No free copy found.") : "No DOI, so no free-copy check.",
        statusClass: "sf-warn",
        // On a campus network or a library VPN, the publisher often hands Zotero the PDF directly; elsewhere the
        // browser (signed in to the library, with the Zotero Connector) is the way.
        buttons: [button(doc, "Open in browser", browser, true), tryAccess(), button(doc, "Add without PDF", () => add(false))],
      });
    }

    function choose(row, doc, candidates, entry, ctx) {
      const extra = [h(doc, "div", "sf-excerpt", excerpt(entry.text)), h(doc, "div", "sf-status", "Is this it?")];
      for (const c of candidates) {
        const cand = h(doc, "div", "sf-cand");
        cand.append(h(doc, "div", "sf-title", c.work.title));
        cand.append(h(doc, "div", "sf-meta sf-small", [meta(c.work), c.by === "the book it is in" ? "the book the chapter is in" : null].filter(Boolean).join(" · ")));
        const bar = h(doc, "div", "sf-actions");
        bar.append(button(doc, "This one", () => found(row, doc, c.work, entry, ctx)));
        cand.append(bar);
        extra.push(cand);
      }
      fill(row, doc, {
        extra,
        buttons: [button(doc, "None of these: search Google Scholar", () => actions.openInBrowser(null, ctx.citing, entry.text))],
      });
    }

    async function resolveRow(row, doc, entry, ctx) {
      fill(row, doc, { extra: [h(doc, "div", "sf-excerpt", excerpt(entry.text))], status: "Looking it up…", statusClass: "sf-hint" });
      const r = await lookup.resolve(entry.text);
      if (r.status === "found") return found(row, doc, r.work, entry, ctx);
      if (r.status === "choose") return choose(row, doc, r.candidates, entry, ctx);
      const scholar = button(doc, "Search Google Scholar", () => actions.openInBrowser(null, ctx.citing, entry.text));
      if (r.status === "not-found") {
        return fill(row, doc, {
          extra: [h(doc, "div", "sf-excerpt", excerpt(entry.text))],
          status: "Not found in Crossref or OpenAlex.",
          statusClass: "sf-warn",
          buttons: [scholar],
        });
      }
      fill(row, doc, {
        extra: [h(doc, "div", "sf-excerpt", excerpt(entry.text))],
        status: `Couldn't check: ${r.services.join(" and ")} didn't answer.`,
        statusClass: "sf-warn",
        buttons: [button(doc, "Try again", () => resolveRow(row, doc, entry, ctx), true), scholar],
      });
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
      for (const e of list) known.push(await library.findEntry(e.text, { relatedIDs, libraryID: ctx.citing?.libraryID }).catch(() => null));
      const rows = list.map(() => h(doc, "div", "sf-row"));
      panelEl.replaceChildren(...rows);
      const unknown = [];
      for (let i = 0; i < list.length; i++) {
        if (known[i]) {
          const rec = known[i].record;
          const f = await actions.bestFile(rec.id);
          if (f) {
            fill(rows[i], doc, {
              title: rec.title,
              metaLine: meta(rec),
              status: "In your library",
              statusClass: "sf-ok",
              buttons: [
                button(doc, `Open ${fileLabel(f)}`, async () => {
                  if (ctx.citing && (await actions.link(ctx.citing, rec.id).catch(() => false))) linker.invalidate();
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
          for (const i of unknown) await resolveRow(rows[i], doc, list[i], ctx).catch((e) => log(`lookup failed: ${e?.stack || e}`));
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
      panel(doc, el, sel.entries, { citing: root.SFReader.citingOf(reader) }).catch((e) => log(`panel failed: ${e?.stack || e}`));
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
