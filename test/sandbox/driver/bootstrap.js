/* global Zotero, Services, ChromeUtils, IOUtils, Components */
// End-to-end driver for Source Finder, for the throwaway Zotero in the plugin sandbox only. It plays a reader:
// opens a paper, selects reference-list entries with the mouse, clicks the panel's buttons, clicks the marks, and
// hovers a citation. Everything it sees goes to /results/atlas.json, with screenshots in /results/shots.
//
// The paper (paper.pdf, packed beside this file by build-driver.sh) is the PLOS ONE paper
// 10.1371/journal.pone.0262936 (CC BY 4.0). The references it uses:
//   [29] PeerJ 2016, open access: added before the reader opens, so it is "already in the library"
//   [12] PLoS One 2014, open access: found and added with its PDF from the selection panel
//   [23] IEEE TBME 2007, no free copy: "Open in browser", then saved as the Zotero Connector would save it
//   [1]  hovered, for Zotero's citation popup
const XHTML = "http://www.w3.org/1999/xhtml";
const SHOTS = "/results/shots";
const out = { checks: {}, steps: [], errors: [], launched: [] };
let rootURI;

function install() {}
function uninstall() {}
function shutdown() {}
function startup(data) {
  rootURI = data.rootURI;
  run()
    .catch((e) => out.errors.push(String(e?.stack || e)))
    .finally(done);
}

const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (s) => {
  out.steps.push({ s, at: Date.now() / 1000 });
  Zotero.debug(`[sf-e2e] ${s}`);
};
const check = (name, ok, detail) => {
  out.checks[name] = { ok: !!ok, detail: detail ?? null };
  step(`${ok ? "PASS" : "FAIL"} ${name}`);
};
async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (_e) {}
    await delay(250);
  }
  return null;
}

async function snapScreen(name) {
  try {
    const buf = await IOUtils.read("/tmp/fb/Xvfb_screen0");
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const f = (i) => dv.getUint32(i * 4, false);
    const [headerSize, width, height, bpp, bpl, ncolors] = [f(0), f(4), f(5), f(11), f(12), f(19)];
    const lsb = f(7) === 0;
    const start = headerSize + ncolors * 12;
    const win = Zotero.getMainWindow();
    const canvas = win.document.createElementNS(XHTML, "canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(width, height);
    const px = bpp / 8;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const o = start + y * bpl + x * px;
        const p = (y * width + x) * 4;
        img.data[p] = lsb ? buf[o + 2] : buf[o + 1];
        img.data[p + 1] = lsb ? buf[o + 1] : buf[o + 2];
        img.data[p + 2] = lsb ? buf[o] : buf[o + 3];
        img.data[p + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
    await IOUtils.write(`${SHOTS}/${name}.png`, new Uint8Array(await blob.arrayBuffer()));
    step(`screen ${name}`);
  } catch (e) {
    out.errors.push(`screen ${name}: ${e}`);
  }
}

const docsOf = (doc, acc = []) => {
  if (!doc) return acc;
  acc.push(doc);
  for (const f of doc.querySelectorAll("iframe, browser")) {
    try {
      docsOf(f.contentDocument, acc);
    } catch {}
  }
  return acc;
};
const findAll = (sel) => docsOf(Zotero.getMainWindow().document).flatMap((d) => [...d.querySelectorAll(sel)]);
const textOf = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();

/** Real mouse events at an element's centre, in the window it belongs to. */
function clickEl(el) {
  const r = el.getBoundingClientRect();
  const w = Components.utils.unwaiveXrays(el.ownerDocument.defaultView);
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  w.focus();
  w.windowUtils.sendMouseEvent("mousemove", x, y, 0, 0, 0);
  w.windowUtils.sendMouseEvent("mousedown", x, y, 0, 1, 0);
  w.windowUtils.sendMouseEvent("mouseup", x, y, 0, 1, 0);
  return [Math.round(x), Math.round(y)];
}
const buttonIn = (root, label) => [...(root?.querySelectorAll("button.sf-btn") || [])].find((b) => label.test(b.textContent));

function extractPaper() {
  const Ci = Components.interfaces;
  const uri = Services.io.newURI(rootURI).QueryInterface(Ci.nsIJARURI);
  const xpi = uri.JARFile.QueryInterface(Ci.nsIFileURL).file;
  const zr = Components.classes["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
  zr.open(xpi);
  const dest = Zotero.getTempDirectory();
  dest.append("paper.pdf");
  zr.extract("paper.pdf", dest);
  zr.close();
  return dest.path;
}

/** An import by DOI as the Zotero Connector or "Add Item by Identifier" would make it: no plugin involved. */
async function importDOI(doi) {
  const translate = new Zotero.Translate.Search();
  translate.setIdentifier({ DOI: doi });
  translate.setTranslator(await translate.getTranslators());
  const items = await translate.translate({ libraryID: Zotero.Libraries.userLibraryID, collections: false, saveAttachments: true });
  return items[0] || null;
}

const itemsByDOI = async (doi) =>
  (await Zotero.Items.getAll(Zotero.Libraries.userLibraryID, true, false)).filter(
    (it) => it.isRegularItem() && String(it.getField("DOI") || "").toLowerCase() === doi.toLowerCase(),
  );
const pdfOf = (it) =>
  it
    .getAttachments()
    .map((id) => Zotero.Items.get(id))
    .find((a) => a.attachmentContentType === "application/pdf");

async function run() {
  await Zotero.uiReadyPromise;
  await IOUtils.makeDirectory(SHOTS, { ignoreExisting: true });
  Zotero.Debug.setStore(true);
  try {
    Zotero.getMainWindow().moveTo(0, 0);
    Zotero.getMainWindow().resizeTo(1400, 900);
  } catch (e) {
    out.errors.push(`resize: ${e}`);
  }
  out.zotero = Zotero.version;
  const SF = await waitFor(() => Zotero.SourceFinder, 60000);
  check("plugin started", SF, SF?.version);
  if (!SF) return;
  const origLaunch = Zotero.launchURL;
  Zotero.launchURL = (url) => {
    out.launched.push({ url, at: Date.now() / 1000 });
    step(`launchURL ${url}`);
  };
  await delay(3000);

  // 1. Already in the library: [29], added before the paper is opened, not related to it.
  step("phase seed start");
  const seeded = await importDOI("10.7717/peerj.2652");
  check("seed: [29] imported with its PDF", seeded && pdfOf(seeded), seeded?.getField("title"));
  step("phase seed end");

  // 2. The citing paper, with its PDF, opened in the reader.
  const path = extractPaper();
  const parent = new Zotero.Item("journalArticle");
  parent.libraryID = Zotero.Libraries.userLibraryID;
  parent.setField("title", "Is subject-specific musculoskeletal modelling worth the extra effort or is generic modelling worth the shortcut?");
  parent.setField("DOI", "10.1371/journal.pone.0262936");
  await parent.saveTx();
  const att = await Zotero.Attachments.importFromFile({ file: path, parentItemID: parent.id });
  step("phase quiet start");
  const reader = await Zotero.Reader.open(att.id);
  await reader._initPromise;
  const view = await waitFor(() => reader._internalReader?._primaryView, 30000);
  await view.initializedPromise;
  const tabID = reader.tabID;
  const overlays = await waitFor(() => {
    const store = view._processedPageOverlays;
    return store && Object.keys(store).length ? store : null;
  }, 90000);
  check("reader found references", overlays);
  const pdfWin = Components.utils.unwaiveXrays(view._iframeWindow);
  const pdfViewer = view._iframeWindow.PDFViewerApplication.pdfViewer;

  // Offline links: [29] should be marked without any request.
  const links = await waitFor(() => {
    const l = SF.linker.linksFor(reader);
    return l && l.has("n29") ? l : null;
  }, 30000);
  check("offline link for the reference already in the library", links?.has("n29"), links ? [...links.keys()] : null);
  await delay(1500);
  const marks0 = findAll(".sf-mark").length;
  out.marksAfterOpen = marks0;
  check("marks drawn for it", marks0 > 0, marks0);

  // Citations and references, as the plugin reads them.
  const refs = [];
  const cites = [];
  for (const key of Object.keys(view._processedPageOverlays))
    for (const o of view._processedPageOverlays[key] || []) {
      if (o.type === "reference") refs.push(o);
      else if (o.type === "citation") cites.push(o);
    }
  const refByIndex = (n) => refs.find((o) => o.references?.[0]?.index === n);
  const citeOf = (n) => cites.find((o) => (o.references || []).some((r) => r.index === n) && o.references.length === 1) || cites.find((o) => (o.references || []).some((r) => r.index === n));
  const plain = (p) => JSON.parse(JSON.stringify(p));

  // The [29] citation, marked.
  const c29 = citeOf(29);
  if (c29) {
    await reader.navigate({ position: plain(c29.position) });
    await delay(2500);
    await snapScreen("01-already-in-library-mark");
  }
  step("phase quiet end");

  /** Select a reference-list entry with the mouse, as a reader would. Returns the selection popup's panel. */
  async function selectEntry(n) {
    const ref = refByIndex(n);
    if (!ref) throw new Error(`no reference ${n}`);
    // Clear any earlier selection with a click in the page's empty left margin (the page starts at x≈20, its text
    // at x≈100 in this 1400-pixel window).
    pdfWin.windowUtils.sendMouseEvent("mousedown", 40, 300, 0, 1, 0);
    pdfWin.windowUtils.sendMouseEvent("mouseup", 40, 300, 0, 1, 0);
    await delay(500);
    for (let i = 0; i < 3 && pdfViewer.currentPageNumber !== ref.position.pageIndex + 1; i++) {
      await reader.navigate({ position: plain(ref.position) });
      await delay(2000);
    }
    out[`page${n}`] = pdfViewer.currentPageNumber;
    // Zotero gives an entry as one rectangle around all its lines. Drag from the start of its first line to the
    // middle of its last: a partial selection, as a reader would make it.
    const c = view.getClientRect(ref.position.rects[0], ref.position.pageIndex);
    const [left, top, right, bottom] = [Math.min(c[0], c[2]), Math.min(c[1], c[3]), Math.max(c[0], c[2]), Math.max(c[1], c[3])];
    const lines = Math.max(1, Math.round((bottom - top) / 12));
    const x1 = left + 3;
    const y1 = top + (bottom - top) / (2 * lines);
    const x2 = left + (right - left) * 0.6;
    const y2 = bottom - (bottom - top) / (2 * lines);
    pdfWin.focus();
    pdfWin.windowUtils.sendMouseEvent("mousemove", x1, y1, 0, 0, 0);
    pdfWin.windowUtils.sendMouseEvent("mousedown", x1, y1, 0, 1, 0);
    for (let i = 1; i <= 10; i++) {
      pdfWin.windowUtils.sendMouseEvent("mousemove", x1 + ((x2 - x1) * i) / 10, y1 + ((y2 - y1) * i) / 10, 0, 0, 0);
      await delay(60);
    }
    pdfWin.windowUtils.sendMouseEvent("mouseup", x2, y2, 0, 1, 0);
    const p = await waitFor(() => findAll(".selection-popup .sf-panel").pop(), 8000);
    if (!p) {
      out[`select${n}`] = { popups: findAll(".selection-popup").length, popupText: findAll(".selection-popup").map(textOf), drag: [x1, y1, x2, y2].map(Math.round) };
      await snapScreen(`select-${n}-no-panel`);
    }
    return p;
  }

  // 3. Select [12] and add it with its PDF.
  let panel = await selectEntry(12);
  check("selection popup shows the panel", panel, textOf(panel));
  if (panel) {
    out.panelWidth = Math.round(panel.getBoundingClientRect().width);
    const popup = panel.closest(".selection-popup");
    const pr = popup?.getBoundingClientRect();
    const nr = panel.getBoundingClientRect();
    out.selectionPopupRect = pr ? { left: Math.round(pr.left), right: Math.round(pr.right), panelLeft: Math.round(nr.left), panelRight: Math.round(nr.right) } : null;
    check("panel fits inside the selection popup", pr && nr.left >= pr.left - 1 && nr.right <= pr.right + 1, out.selectionPopupRect);
    await snapScreen("02-selection-panel");
    const find = await waitFor(() => buttonIn(panel, /^Find source/), 5000);
    check("panel offers Find source", find, textOf(panel));
    if (find) {
      step("click Find source [12]");
      out.clickFind12 = clickEl(find);
      await delay(300);
      check("popup stays open after a click inside it", panel.isConnected);
      const addBtn = await waitFor(() => panel.isConnected && buttonIn(panel, /^Add with PDF/), 45000);
      out.panel12AfterFind = textOf(panel);
      check("[12] found, free copy offered", addBtn, out.panel12AfterFind);
      await snapScreen("03-found-free-copy");
      if (addBtn) {
        step("click Add with PDF [12]");
        clickEl(addBtn);
        const added = await waitFor(() => /Added/.test(textOf(panel)) && textOf(panel), 90000);
        out.panel12AfterAdd = textOf(panel);
        check("[12] added", added, out.panel12AfterAdd);
        await snapScreen("04-added");
      }
    }
  }
  const items12 = await itemsByDOI("10.1371/journal.pone.0112625");
  const it12 = items12[0];
  const pdf12 = it12 && pdfOf(it12);
  check("[12] item in the library, once", items12.length === 1, items12.map((i) => i.getField("title")));
  check("[12] has its PDF", pdf12, pdf12?.getField("title"));
  check("[12] related to the citing paper", it12 && parent.relatedItems.includes(it12.key), parent.relatedItems);
  const linked12 = await waitFor(() => SF.linker.linksFor(reader)?.get("n12"), 15000);
  check("[12] linked in the reader", linked12, linked12);

  // 4. Click the [12] citation's mark: the added PDF opens, and Zotero does not also jump to the reference list.
  const c12 = citeOf(12);
  if (c12 && linked12) {
    Zotero.getMainWindow().Zotero_Tabs.select(tabID);
    await reader.navigate({ position: plain(c12.position) });
    await delay(2500);
    const want = view.getClientRect(c12.position.rects[0], c12.position.pageIndex);
    const cx = (want[0] + want[2]) / 2;
    const cy = (want[1] + want[3]) / 2;
    const mark = await waitFor(
      () =>
        [...view._iframeWindow.document.querySelectorAll(".sf-mark")].find((m) => {
          const r = m.getBoundingClientRect();
          return cx >= r.left - 2 && cx <= r.right + 2 && cy >= r.top - 2 && cy <= r.bottom + 2;
        }),
      8000,
    );
    check("mark over the [12] citation", mark, { want: [...want].map(Math.round) });
    await snapScreen("05-linked-citation");
    if (mark) {
      const pageBefore = pdfViewer.currentPageNumber;
      const readersBefore = Zotero.Reader._readers.length;
      step("click [12] mark");
      clickEl(mark);
      const opened = await waitFor(() => Zotero.Reader._readers.find((r) => r.itemID === pdf12?.id), 15000);
      const pageAfter = pdfViewer.currentPageNumber;
      check("clicking the mark opens the cited PDF", opened, { readersBefore, readersAfter: Zotero.Reader._readers.length });
      await delay(2500);
      await snapScreen("06-cited-pdf-open");
      Zotero.getMainWindow().Zotero_Tabs.select(tabID);
      await delay(2500);
      const pageLater = pdfViewer.currentPageNumber;
      check("Zotero did not also jump to the reference list", pageAfter === pageBefore && pageLater === pageBefore, { pageBefore, pageAfter, pageLater });

      // Hover the marked citation: the mark sits over it, so its tooltip names what a click opens. Zotero's own
      // popup is recorded, not required: it does not open under a mark.
      const [hx, hy] = [(want[0] + want[2]) / 2, (want[1] + want[3]) / 2];
      pdfWin.focus();
      pdfWin.windowUtils.sendMouseEvent("mousemove", hx - 40, hy, 0, 0, 0);
      await delay(200);
      pdfWin.windowUtils.sendMouseEvent("mousemove", hx, hy, 0, 0, 0);
      await delay(2500);
      out.linkedHover = { markTitle: mark.title, zoteroPopup: findAll(".citation-popup").length };
      check("a marked citation's tooltip names the PDF it opens", /^Open PDF: Are Subject-Specific/.test(mark.title), out.linkedHover);
      await snapScreen("06b-hover-linked-citation");
      pdfWin.windowUtils.sendMouseEvent("mousemove", 40, 300, 0, 0, 0);
      await delay(800);
    }
  }

  // 5. [23]: no free copy. "Open in browser", then the Connector's save arrives and is linked.
  panel = await selectEntry(23);
  check("[23] selection popup shows the panel", panel, textOf(panel));
  if (panel) {
    const find = await waitFor(() => buttonIn(panel, /^Find source/), 5000);
    if (find) {
      step("click Find source [23]");
      clickEl(find);
      const browserBtn = await waitFor(() => panel.isConnected && buttonIn(panel, /^Open in browser/), 45000);
      out.panel23AfterFind = textOf(panel);
      check("[23] found, no free copy, Open in browser offered", browserBtn, out.panel23AfterFind);
      check("[23] no free copy: Add, try my access offered", buttonIn(panel, /^Add, try my access/), out.panel23AfterFind);
      await snapScreen("07-no-free-copy");
      if (browserBtn) {
        step("click Open in browser [23]");
        clickEl(browserBtn);
        await delay(500);
        check("browser opened at the DOI", out.launched.some((l) => /doi\.org\/10\.1109\/tbme\.2007\.901024/i.test(l.url)), out.launched);
        step("connector-style save of [23]");
        const saved = await importDOI("10.1109/TBME.2007.901024");
        check("[23] saved", saved, saved?.getField("title"));
        const rel = await waitFor(() => saved && parent.relatedItems.includes(saved.key), 15000);
        check("[23] linked when the save arrived", rel, parent.relatedItems);
        const l23 = await waitFor(() => SF.linker.linksFor(reader)?.get("n23"), 15000);
        check("[23] marked in the reader", l23, l23);
        await delay(1500);
        out.panel23AfterSave = panel.isConnected ? textOf(panel) : null;
        await snapScreen("08-saved-from-browser");
      }
    }
  }

  // 6. Hover the [1] citation: Zotero's citation popup, with the panel under it.
  const c1 = citeOf(1);
  if (c1) {
    // Click away first so no selection popup is left open.
    pdfWin.windowUtils.sendMouseEvent("mousedown", 5, 5, 0, 1, 0);
    pdfWin.windowUtils.sendMouseEvent("mouseup", 5, 5, 0, 1, 0);
    await reader.navigate({ position: plain(c1.position) });
    await delay(2500);
    const r = view.getClientRect(c1.position.rects[0], c1.position.pageIndex);
    const x = (r[0] + r[2]) / 2;
    const y = (r[1] + r[3]) / 2;
    pdfWin.focus();
    pdfWin.windowUtils.sendMouseEvent("mousemove", x - 30, y, 0, 0, 0);
    await delay(200);
    pdfWin.windowUtils.sendMouseEvent("mousemove", x, y, 0, 0, 0);
    const hp = await waitFor(() => findAll(".citation-popup .sf-panel")[0], 8000);
    out.hoverPopupText = hp ? textOf(hp.closest(".citation-popup")) : findAll(".citation-popup").map(textOf);
    check("hover popup shows the panel", hp, out.hoverPopupText);
    if (hp) {
      const popup = hp.closest(".citation-popup");
      const pr = popup.getBoundingClientRect();
      const vw = popup.ownerDocument.defaultView.innerWidth;
      const vh = popup.ownerDocument.defaultView.innerHeight;
      out.hoverPopupRect = { left: Math.round(pr.left), top: Math.round(pr.top), right: Math.round(pr.right), bottom: Math.round(pr.bottom), vw, vh };
      check("hover popup inside the window", pr.left >= 0 && pr.top >= 0 && pr.right <= vw && pr.bottom <= vh, out.hoverPopupRect);
      await snapScreen("09-hover-popup");
      const find = buttonIn(hp, /^Find source/);
      if (find) {
        step("click Find source in the hover popup [1]");
        clickEl(find);
        const done1 = await waitFor(() => hp.isConnected && !/Looking it up|Checking for a free copy/.test(textOf(hp)) && hp.querySelector(".sf-status") && textOf(hp), 45000);
        out.hoverAfterFind = hp.isConnected ? textOf(hp) : "(popup closed)";
        check("hover popup survives a click and shows the result", done1, out.hoverAfterFind);
        await snapScreen("10-hover-after-find");
      }
    }
  }

  // 7. No DOI printed: lookups by arXiv number and by title (Crossref, then OpenAlex) inside Zotero, and adding a work
  // without a DOI. Entries from arXiv 1706.03762; called directly, without the panel.
  step("phase no-doi start");
  const cs = {
    16: "[16] Łukasz Kaiser and Samy Bengio. Can active memory replace attention? In Advances in Neural Information Processing Systems, (NIPS), 2016.",
    12: "[12] Sepp Hochreiter, Yoshua Bengio, Paolo Frasconi, and Jürgen Schmidhuber. Gradient flow in recurrent nets: the difficulty of learning long-term dependencies, 2001.",
    1: "[1] Jimmy Lei Ba, Jamie Ryan Kiros, and Geoffrey E Hinton. Layer normalization. arXiv preprint arXiv:1607.06450, 2016.",
  };
  out.noDOI = {};
  for (const [n, text] of Object.entries(cs)) {
    const r = await SF.lookup.resolve(text);
    out.noDOI[n] = { status: r.status, by: r.by || null, doi: r.work?.doi ?? null, title: r.work?.title ?? null, services: r.services || null };
  }
  check("no-DOI lookups inside Zotero", ["16", "12", "1"].every((n) => out.noDOI[n].status === "found"), out.noDOI);
  const r12 = await SF.lookup.resolve(cs[12]);
  if (r12.status === "found") {
    const res = await SF.actions.add(r12.work, parent, { pdf: false });
    const it = res.item;
    out.noDOIAdd = { doi: r12.work.doi, type: Zotero.ItemTypes.getName(it.itemTypeID), title: it.getField("title"), creators: it.getCreators().map((c) => c.lastName), date: it.getField("date"), created: res.created, linked: res.linked };
    check("work without a DOI added from its record, and linked", it.getField("title") && it.getCreators().length && res.linked && parent.relatedItems.includes(it.key), out.noDOIAdd);
  }
  const r16 = await SF.lookup.resolve(cs[16]);
  if (r16.status === "found") {
    out.arxivFree = await SF.actions.freeCopy(r16.work);
    check("an arXiv preprint counts as a free copy", out.arxivFree === true, { doi: r16.work.doi, arxiv: r16.work.arxiv, free: out.arxivFree });
    const res = await SF.actions.add(r16.work, parent, { pdf: true });
    out.arxivAdd = { doi: r16.work.doi, type: Zotero.ItemTypes.getName(res.item.itemTypeID), title: res.item.getField("title"), file: res.file ? res.file.attachmentContentType : null, linked: res.linked };
    check("preprint added by its arXiv DOI", res.item.getField("title") && res.linked, out.arxivAdd);
    check("preprint added with its PDF", out.arxivAdd.file === "application/pdf", out.arxivAdd);
    // A reference that prints only the arXiv number, with no title to match on: found in the library offline.
    SF.library.invalidate();
    const id = SF.library.recordOf(res.item).arxiv;
    const hit = await SF.library.findEntry(`[30] Kaiser L, Bengio S. arXiv:${id}v2, 2016.`, {});
    out.arxivOffline = { id, hit: hit ? { id: hit.record.id, by: hit.by } : null, want: res.item.id };
    check("a printed arXiv number is matched in the library offline", hit?.record.id === res.item.id && hit?.by === "arxiv", out.arxivOffline);
  }
  step("phase no-doi end");

  Zotero.launchURL = origLaunch;
  out.finalLinks = [...(SF.linker.linksFor(reader) || new Map()).entries()].map(([k, v]) => ({ k, title: v.title, by: v.by, file: !!v.fileID }));
  await snapScreen("11-end");
}

async function done() {
  try {
    const log = await Zotero.Debug.get();
    out.pluginLog = String(log)
      .split("\n")
      .filter((l) => /\[source-finder\]|\[sf-e2e\]/.test(l))
      .slice(-300);
  } catch (e) {
    out.errors.push(`debug log: ${e}`);
  }
  try {
    await IOUtils.writeJSON("/results/atlas.json", out);
  } finally {
    Services.prefs.setBoolPref("atlas-sandbox.done", true);
  }
}
