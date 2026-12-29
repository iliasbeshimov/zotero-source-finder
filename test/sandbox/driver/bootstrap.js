/* global Zotero, Services, ChromeUtils, IOUtils, PathUtils, Components */
// End-to-end driver for Source Finder, for the throwaway Zotero in the plugin sandbox only. It plays a reader:
// opens a paper, selects reference-list entries with the mouse, clicks the panel's buttons, clicks the marks, and
// hovers a citation. Everything it sees goes to /results/atlas.json, with screenshots in /results/shots.
//
// The paper (paper.pdf, packed beside this file by build-driver.sh) is the PLOS ONE paper
// 10.1371/journal.pone.0262936 (CC BY 4.0). The references it uses:
//   [29] PeerJ 2016, open access: added before the reader opens, so it is "already in the library"
//   [12] PLoS One 2014, open access: found and added with its PDF from the selection panel
//   [23] IEEE TBME 2007, no free copy: "Open publisher page" (and Library Lookup, with a resolver set), then saved
//        as the Zotero Connector would save it
//   [1]  hovered, for Zotero's citation popup
//   [5]  last, with the catalogues faked: OpenAlex turning searches away, its note, and the settings it opens
// Then note.pdf (make-note.py): a note citing [29] with no reference list for Zotero's reader to find, where the
// reference is marked where it was selected.
const XHTML = "http://www.w3.org/1999/xhtml";
const SHOTS = "/results/shots";
const out = { checks: {}, steps: [], errors: [], launched: [], frames: [] };
let rootURI;

function install() {}
function uninstall() {}
function shutdown() {}
function startup(data) {
  rootURI = data.rootURI;
  run()
    .catch((e) => out.errors.push(`${e}\n${e?.stack || ""}`))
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

// Frames for the README's animation, only in a driver built with DEMO=1 (it then holds a file named "demo"): the
// screen as Xvfb keeps it, copied raw (XWD), and where the pointer is, which test/sandbox/make-demo.py draws (the
// driver's mouse events don't move the X pointer).
let demo = false;
let pointer = null;
async function frame(label, { click = false } = {}) {
  if (!demo) return;
  try {
    const n = String(out.frames.length).padStart(3, "0");
    await IOUtils.copy("/tmp/fb/Xvfb_screen0", `/results/frames/${n}.xwd`);
    out.frames.push({ n, label, at: Date.now(), pointer, click });
  } catch (e) {
    out.errors.push(`frame ${label}: ${e}`);
  }
}
/** A point in a window's CSS pixels, on the screen. */
function onScreen(win, x, y) {
  const w = Components.utils.unwaiveXrays(win);
  return [Math.round(w.mozInnerScreenX + x), Math.round(w.mozInnerScreenY + y)];
}
/** For the animation: the pointer glides to an element, then clicks it. */
async function demoClick(el, label) {
  if (!demo) return clickEl(el);
  const r = el.getBoundingClientRect();
  const to = onScreen(el.ownerDocument.defaultView, r.left + r.width / 2, r.top + r.height / 2);
  pointer = to;
  await frame(`${label} (pointer)`);
  const xy = clickEl(el);
  await frame(label, { click: true });
  return xy;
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
  const win = el.ownerDocument.defaultView;
  const w = Components.utils.unwaiveXrays(win);
  const u = win.windowUtils || w.windowUtils;
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  w.focus();
  sendMouse(win, "mousemove", x, y, 0, 0, 0);
  sendMouse(win, "mousedown", x, y, 0, 1, 0);
  sendMouse(win, "mouseup", x, y, 0, 1, 0);
  return [Math.round(x), Math.round(y)];
}
const buttonIn = (root, label) => [...(root?.querySelectorAll("button.sf-btn") || [])].find((b) => label.test(b.textContent));

function extractPaper(name = "paper.pdf") {
  const Ci = Components.interfaces;
  const uri = Services.io.newURI(rootURI).QueryInterface(Ci.nsIJARURI);
  const xpi = uri.JARFile.QueryInterface(Ci.nsIFileURL).file;
  const zr = Components.classes["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
  zr.open(xpi);
  const dest = Zotero.getTempDirectory();
  dest.append(name);
  zr.extract(name, dest);
  zr.close();
  return dest.path;
}
// Where make-note.py writes the note's reference: its lines' start and baselines, in PDF points on page 1.
const NOTE_REF = { x: 72, lines: [400, 386, 372, 358] };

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

// A mouse event in a window: windowUtils.sendMouseEvent where it exists (Zotero 10), else the window's own
// synthesizeMouseEvent (Zotero 11's Firefox), with the button held between mousedown and mouseup for a drag.
const pressed = new WeakSet();
function sendMouse(win, type, x, y, button = 0, clickCount = 0, modifiers = 0) {
  const u = win.windowUtils;
  if (u && typeof u.sendMouseEvent === "function") return u.sendMouseEvent(type, x, y, button, clickCount, modifiers);
  if (typeof win.synthesizeMouseEvent === "function") {
    if (type === "mousedown") pressed.add(win);
    const buttons = type === "mouseup" ? 0 : pressed.has(win) ? 1 : 0;
    if (type === "mouseup") pressed.delete(win);
    return win.synthesizeMouseEvent(type, x, y, { button, buttons, clickCount, modifiers }, { isDOMEventSynthesized: true });
  }
  // Else a native event through the X server, as a real mouse would send it (screen pixels; the sandbox runs at 1x),
  // sent from Zotero's main window: a page in the reader has no windowUtils of its own in Zotero 11.
  const main = Zotero.getMainWindow();
  const mu = main.windowUtils;
  const msg = { mousedown: mu.NATIVE_MOUSE_MESSAGE_BUTTON_DOWN ?? 1, mouseup: mu.NATIVE_MOUSE_MESSAGE_BUTTON_UP ?? 2, mousemove: mu.NATIVE_MOUSE_MESSAGE_MOVE ?? 3 }[type];
  if (msg == null) throw new Error(`no native mouse message for ${type}`);
  const [sx, sy] = onScreen(win, x, y);
  return mu.sendNativeMouseEvent(sx, sy, msg, button, modifiers, main.document.documentElement, null);
}

// The reader's citations and references by page: Zotero 10's one map, or Zotero 11's loaded pages (Source Finder asks
// Zotero 11 for the rest when the paper opens).
function overlayStore(view) {
  if (view._processedPageOverlays) return view._processedPageOverlays;
  const out = {};
  for (const k of Object.keys(view._pdfPages || {})) if (view._pdfPages[k]?.overlays?.length) out[k] = view._pdfPages[k].overlays;
  return out;
}

async function run() {
  await Zotero.uiReadyPromise;
  demo = (() => {
    const Ci = Components.interfaces;
    const uri = Services.io.newURI(rootURI).QueryInterface(Ci.nsIJARURI);
    const zr = Components.classes["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
    zr.open(uri.JARFile.QueryInterface(Ci.nsIFileURL).file);
    const has = zr.hasEntry("demo");
    zr.close();
    return has;
  })();
  await IOUtils.makeDirectory(SHOTS, { ignoreExisting: true });
  await IOUtils.makeDirectory("/results/frames", { ignoreExisting: true });
  Zotero.Debug.setStore(true);
  try {
    Zotero.getMainWindow().moveTo(0, 0);
    Zotero.getMainWindow().resizeTo(1400, 900);
  } catch (e) {
    out.errors.push(`resize: ${e}`);
  }
  out.zotero = Zotero.version;
  if (demo) {
    // Xvfb draws the real X pointer, which the driver's events don't move: park it in the corner, out of the crops.
    try {
      const w = Zotero.getMainWindow();
      w.windowUtils.sendNativeMouseEvent(1399, 899, w.windowUtils.NATIVE_MOUSE_MESSAGE_MOVE ?? 3, 0, 0, w.document.documentElement);
    } catch (e) {
      out.errors.push(`park pointer: ${e}`);
    }
  }
  const SF = await waitFor(() => Zotero.SourceFinder, 60000);
  check("plugin started", SF, SF?.version);
  if (!SF) return;
  const origLaunch = Zotero.launchURL;
  Zotero.launchURL = (url) => {
    out.launched.push({ url, at: Date.now() / 1000 });
    step(`launchURL ${url}`);
  };
  await delay(3000);

  // 0. Source Finder's window before anything was looked up: a few words on how to start, nothing else.
  try {
    Zotero.getMainWindow().document.getElementById("source-finder-menu")?.doCommand();
    const hub0 = await waitFor(() => Services.wm.getMostRecentWindow("source-finder:hub"), 15000);
    const welcome = hub0 && (await waitFor(() => hub0.document.readyState === "complete" && !hub0.document.getElementById("welcome").hidden && hub0.document.getElementById("welcome"), 10000));
    check("window, first time: how to start, and no numbers", welcome && hub0.document.getElementById("overview").hidden && /Find source/.test(textOf(welcome)), textOf(welcome));
    if (hub0) {
      try {
        hub0.moveTo(0, 0);
        hub0.resizeTo(1000, 860);
      } catch {}
      await delay(1200);
      await snapScreen("00-window-first");
      hub0.close();
      await delay(500);
    }
  } catch (e) {
    out.errors.push(`window first: ${e?.stack || e}`);
  }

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
    const store = overlayStore(view);
    return Object.values(store).some((o) => o.some((x) => x.type === "reference")) ? store : null;
  }, 90000);
  check("reader found references", overlays);
  const pdfWin = Components.utils.unwaiveXrays(view._iframeWindow);
  // Zotero 11's Firefox gives windowUtils only on the window as chrome sees it, not on the unwaived one.
  const pdfUtils = view._iframeWindow.windowUtils || pdfWin.windowUtils;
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
  const store = overlayStore(view);
  for (const key of Object.keys(store))
    for (const o of store[key] || []) {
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
    sendMouse(view._iframeWindow, "mousedown", 40, 300, 0, 1, 0);
    sendMouse(view._iframeWindow, "mouseup", 40, 300, 0, 1, 0);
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
    sendMouse(view._iframeWindow, "mousemove", x1, y1, 0, 0, 0);
    pointer = onScreen(pdfWin, x1, y1);
    await frame(`select [${n}]: start`);
    sendMouse(view._iframeWindow, "mousedown", x1, y1, 0, 1, 0);
    for (let i = 1; i <= 10; i++) {
      const [x, y] = [x1 + ((x2 - x1) * i) / 10, y1 + ((y2 - y1) * i) / 10];
      sendMouse(view._iframeWindow, "mousemove", x, y, 0, 0, 0);
      await delay(60);
      if (i % 2 === 0) {
        pointer = onScreen(pdfWin, x, y);
        await frame(`select [${n}]: drag`);
      }
    }
    sendMouse(view._iframeWindow, "mouseup", x2, y2, 0, 1, 0);
    const p = await waitFor(() => findAll(".selection-popup .sf-panel").pop(), 8000);
    if (p) {
      await delay(400);
      await frame(`select [${n}]: panel`);
    }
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
      out.clickFind12 = await demoClick(find, "Find source [12]");
      await delay(300);
      await frame("[12] looking it up");
      check("popup stays open after a click inside it", panel.isConnected);
      const addBtn = await waitFor(() => panel.isConnected && buttonIn(panel, /^Add with PDF/), 45000);
      out.panel12AfterFind = textOf(panel);
      check("[12] found, free copy offered", addBtn, out.panel12AfterFind);
      await snapScreen("03-found-free-copy");
      await frame("[12] found, free copy");
      if (addBtn) {
        step("click Add with PDF [12]");
        await demoClick(addBtn, "Add with PDF [12]");
        await delay(300);
        await frame("[12] adding");
        const added = await waitFor(() => /Added/.test(textOf(panel)) && textOf(panel), 90000);
        out.panel12AfterAdd = textOf(panel);
        check("[12] added", added, out.panel12AfterAdd);
        await delay(300);
        await snapScreen("04-added");
        // In the animation, after Source Finder's "Added" notice has gone (it closes after 5 s).
        if (demo) await delay(5500);
        await frame("[12] added");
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
    if (demo) {
      // Close the selection popup left from adding [12], with a click in the page's empty margin.
      sendMouse(view._iframeWindow, "mousedown", 40, 300, 0, 1, 0);
      sendMouse(view._iframeWindow, "mouseup", 40, 300, 0, 1, 0);
      await delay(500);
    }
    Zotero.getMainWindow().Zotero_Tabs.select(tabID);
    await reader.navigate({ position: plain(c12.position) });
    await delay(2500);
    const want = view.getClientRect(c12.position.rects[0], c12.position.pageIndex);
    const cx = (want[0] + want[2]) / 2;
    const cy = (want[1] + want[3]) / 2;
    const markAt = () =>
      [...view._iframeWindow.document.querySelectorAll(".sf-mark")].find((m) => {
        const r = m.getBoundingClientRect();
        return cx >= r.left - 2 && cx <= r.right + 2 && cy >= r.top - 2 && cy <= r.bottom + 2;
      });
    const mark = await waitFor(markAt, 8000);
    check("mark over the [12] citation", mark, { want: [...want].map(Math.round) });
    await snapScreen("05-linked-citation");
    if (demo && mark) {
      // The marked citation, with the pointer just above it; then it clicks (hovering first would also open Zotero's
      // own popup for the whole citation, over the frame).
      const mr = mark.getBoundingClientRect();
      pointer = onScreen(view._iframeWindow, mr.left + mr.width / 2 + 30, mr.top - 60);
      await frame("[12] citation, marked");
    }
    if (mark) {
      const pageBefore = pdfViewer.currentPageNumber;
      const readersBefore = Zotero.Reader._readers.length;
      step("click [12] mark");
      await demoClick(mark, "click [12]");
      const opened = await waitFor(() => Zotero.Reader._readers.find((r) => r.itemID === pdf12?.id), 15000);
      const pageAfter = pdfViewer.currentPageNumber;
      check("clicking the mark opens the cited PDF", opened, { readersBefore, readersAfter: Zotero.Reader._readers.length });
      await delay(2500);
      await snapScreen("06-cited-pdf-open");
      await frame("[12] cited PDF open");
      Zotero.getMainWindow().Zotero_Tabs.select(tabID);
      await delay(2500);
      const pageLater = pdfViewer.currentPageNumber;
      check("Zotero did not also jump to the reference list", pageAfter === pageBefore && pageLater === pageBefore, { pageBefore, pageAfter, pageLater });

      // Hover the marked citation: the mark sits over it, so its tooltip names what a click opens. Zotero's own
      // popup is recorded, not required: it can open too (here, right after a click, it doesn't).
      const [hx, hy] = [(want[0] + want[2]) / 2, (want[1] + want[3]) / 2];
      pdfWin.focus();
      sendMouse(view._iframeWindow, "mousemove", hx - 40, hy, 0, 0, 0);
      await delay(200);
      sendMouse(view._iframeWindow, "mousemove", hx, hy, 0, 0, 0);
      await delay(2500);
      out.linkedHover = { markTitle: mark.title, zoteroPopup: findAll(".citation-popup").length };
      check("a marked citation's tooltip names the PDF it opens", /^Open PDF: Are Subject-Specific/.test(mark.title), out.linkedHover);
      await snapScreen("06b-hover-linked-citation");
      sendMouse(view._iframeWindow, "mousemove", 40, 300, 0, 0, 0);
      await delay(800);
    }
  }

  // 5. [23]: no free copy. "Open publisher page", then the Connector's save arrives and is linked. With a library's
  // link resolver set in Zotero's settings, "Library Lookup" too.
  const RESOLVER = "https://library.example.edu/openurl";
  Zotero.Prefs.set("openURL.resolver", RESOLVER);
  panel = await selectEntry(23);
  check("[23] selection popup shows the panel", panel, textOf(panel));
  if (panel) {
    const find = await waitFor(() => buttonIn(panel, /^Find source/), 5000);
    if (find) {
      step("click Find source [23]");
      clickEl(find);
      const browserBtn = await waitFor(() => panel.isConnected && buttonIn(panel, /^Open publisher page/), 60000);
      out.panel23AfterFind = textOf(panel);
      check("[23] found, no free copy, Open publisher page offered", browserBtn, out.panel23AfterFind);
      check("[23] no free copy: says where it looked", /No free copy found\..*checked Unpaywall/.test(out.panel23AfterFind), out.panel23AfterFind);
      check("[23] no free copy: Add to library offered", buttonIn(panel, /^Add to library/), out.panel23AfterFind);
      const lib = buttonIn(panel, /^Library Lookup/);
      check("[23] Library Lookup offered with a resolver set", lib, out.panel23AfterFind);
      out.libraryURL = SF.actions.libraryURL({ doi: "10.1109/tbme.2007.901024", title: "OpenSim", type: "journal-article", authors: [{ family: "Delp", given: "Scott L" }], year: 2007 });
      const pr = panel.getBoundingClientRect();
      out.panel23Rect = { top: Math.round(pr.top), bottom: Math.round(pr.bottom), vh: panel.ownerDocument.defaultView.innerHeight, scrolls: panel.style.overflowY === "auto" };
      check("[23] the panel stays inside the window (it scrolls when it must)", pr.bottom <= out.panel23Rect.vh, out.panel23Rect);
      check("Library Lookup asks the resolver by DOI", out.libraryURL?.startsWith(`${RESOLVER}?`) && /rft_id=info%3Adoi%2F10\.1109%2Ftbme\.2007\.901024|rft_id=info:doi\/10\.1109/i.test(out.libraryURL), out.libraryURL);
      await snapScreen("07-no-free-copy");
      if (browserBtn) {
        step("click Open publisher page [23]");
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
    sendMouse(view._iframeWindow, "mousedown", 5, 5, 0, 1, 0);
    sendMouse(view._iframeWindow, "mouseup", 5, 5, 0, 1, 0);
    await reader.navigate({ position: plain(c1.position) });
    await delay(2500);
    const r = view.getClientRect(c1.position.rects[0], c1.position.pageIndex);
    const x = (r[0] + r[2]) / 2;
    const y = (r[1] + r[3]) / 2;
    pdfWin.focus();
    sendMouse(view._iframeWindow, "mousemove", x - 30, y, 0, 0, 0);
    await delay(200);
    sendMouse(view._iframeWindow, "mousemove", x, y, 0, 0, 0);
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
        const done1 = await waitFor(() => hp.isConnected && !/Searching|Looking for a free copy/.test(textOf(hp)) && hp.querySelector(".sf-status") && textOf(hp), 60000);
        out.hoverAfterFind = hp.isConnected ? textOf(hp) : "(popup closed)";
        check("hover popup survives a click and shows the result", done1, out.hoverAfterFind);
        await delay(600); // the screen catches up with the page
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
    check("an arXiv preprint counts as a free copy", out.arxivFree?.free === true && out.arxivFree.via === "arXiv", { doi: r16.work.doi, arxiv: r16.work.arxiv, free: out.arxivFree });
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

  // 8. Beyond Unpaywall and Crossref: a paywalled paper's free preprint on arXiv, and a book from Open Library.
  step("phase more-sources start");
  const resnet = { doi: "10.1109/cvpr.2016.90", title: "Deep Residual Learning for Image Recognition", authors: [{ family: "He", given: "Kaiming" }], year: 2016, type: "proceedings-article", source: "Crossref" };
  out.resnetFree = await SF.actions.freeCopy(resnet);
  // Unpaywall has listed a free copy of this paper since late 2026; arXiv is the fallback when it has none.
  check("a paywalled paper's free copy: Unpaywall's, else the arXiv preprint", out.resnetFree.free === true && (out.resnetFree.via === "arXiv" ? out.resnetFree.arxiv === "1512.03385" : true), out.resnetFree);
  if (out.resnetFree.arxiv) {
    const res = await SF.actions.add({ ...resnet, arxiv: out.resnetFree.arxiv }, parent, { pdf: true });
    const f = res.file;
    out.resnetAdd = { title: res.item.getField("title"), doi: res.item.getField("DOI"), file: f?.attachmentContentType ?? null, url: f?.getField("url") ?? null };
    check("added with the published record and the preprint's PDF", /deep residual/i.test(out.resnetAdd.title) && out.resnetAdd.file === "application/pdf", out.resnetAdd);
  }
  const book = "Goodfellow, I., Bengio, Y., & Courville, A. (2016). Deep learning. Cambridge, MA: MIT Press.";
  const rb = await SF.lookup.resolve(book);
  const bw = rb.work || rb.candidates?.find((c) => c.work.source === "Open Library")?.work;
  out.book = { status: rb.status, checked: rb.checked, skipped: rb.skipped, work: bw ? { title: bw.title, isbn: bw.isbn, source: bw.source, ebook: bw.ebook } : null };
  // OpenAlex has had a record of this book since late 2026; Open Library is the fallback, with the ISBN.
  check("a book without a DOI: found (OpenAlex, else Open Library with its ISBN)", /^deep learning$/i.test(bw?.title || "") && (bw.source !== "Open Library" || !!bw.isbn), out.book);
  if (bw?.isbn) {
    const res = await SF.actions.add(bw, parent, { pdf: false });
    out.bookAdd = { type: Zotero.ItemTypes.getName(res.item.itemTypeID), title: res.item.getField("title"), isbn: res.item.getField("ISBN"), creators: res.item.getCreators().map((c) => c.lastName) };
    check("the book added by its ISBN", out.bookAdd.type === "book" && out.bookAdd.creators.includes("Goodfellow"), out.bookAdd);
  }
  step("phase more-sources end");

  // 9. Last (its refusals linger in the lookup's memory): the catalogues faked, OpenAlex turning searches away as it
  // does when busy. The panel says so under the result, and its button opens Source Finder's settings.
  step("phase limits start");
  const realRequest = Zotero.HTTP.request;
  const fake = (status, response, headers = {}) => ({ status, response, getResponseHeader: (n) => headers[n.toLowerCase()] ?? null });
  const BUSY = { error: "Rate limit exceeded", message: "Anonymous search is temporarily rate-limited while the search cluster is under elevated load. Please retry in 32s, or use a free API key for uninterrupted access.", retryAfter: 32 };
  Zotero.HTTP.request = async function (method, url, ...rest) {
    if (/^https:\/\/api\.crossref\.org\/works\?/.test(url)) return fake(200, { message: { items: [] } });
    if (/^https:\/\/api\.crossref\.org\//.test(url)) return fake(404, null);
    if (/^https:\/\/api\.openalex\.org\/works\?/.test(url)) return fake(429, BUSY, { "retry-after": "32" });
    if (/^https:\/\/api\.openalex\.org\//.test(url)) return fake(404, null);
    if (/^https:\/\/api\.semanticscholar\.org\//.test(url)) return fake(404, { error: "Title match not found" });
    if (/^https:\/\/openlibrary\.org\//.test(url)) return fake(200, { docs: [] });
    if (/^https:\/\/www\.ebi\.ac\.uk\/europepmc\//.test(url)) return fake(200, { hitCount: 0, resultList: { result: [] } });
    return realRequest.call(this, method, url, ...rest);
  };
  try {
    panel = await selectEntry(5);
    const find = panel && (await waitFor(() => buttonIn(panel, /^Find source/), 5000));
    if (find) {
      step("click Find source [5], OpenAlex busy");
      clickEl(find);
      const alert = await waitFor(() => panel.isConnected && panel.querySelector(".sf-alert"), 60000);
      out.panel5 = textOf(panel);
      check("not found, and says OpenAlex wasn't searched", /Not found in Crossref.*Not searched: OpenAlex( and Semantic Scholar were| was) busy/.test(out.panel5), out.panel5);
      check("not found: Try again, and Search Google Scholar", buttonIn(panel, /^Try again/) && buttonIn(panel, /^Search Google Scholar/), out.panel5);
      check("a note under the panel: OpenAlex busy, a free key", alert && /without a key, it turns searches away when busy.*1,000 searches a day/.test(textOf(alert)), textOf(alert));
      await snapScreen("12-openalex-busy");
      const toSettings = alert && buttonIn(alert, /^Add a free key/);
      check("the note's button: Add a free key", toSettings, textOf(alert));
      if (toSettings) {
        // Shown, not scrolled out of sight: inside the panel's visible part and the window.
        const b = toSettings.getBoundingClientRect();
        const p = panel.getBoundingClientRect();
        out.alertButton = { button: [Math.round(b.top), Math.round(b.bottom)], panel: [Math.round(p.top), Math.round(p.bottom)], window: panel.ownerDocument.defaultView.innerHeight };
        check("the note's button is in sight", b.top >= p.top && b.bottom <= p.bottom && b.bottom <= out.alertButton.window, out.alertButton);
      }
      // Report a miss: a GitHub issue, filled in, opened in the browser (captured here); nothing is sent.
      const report = buttonIn(panel, /^Report a miss/);
      check("not found: Report a miss offered", report, out.panel5);
      if (report) {
        const before = out.launched.length;
        clickEl(report);
        await waitFor(() => out.launched.length > before, 5000);
        const url = out.launched[before]?.url || "";
        const u = url ? new URL(url) : null;
        out.reportURL = url;
        check(
          "Report a miss opens a new GitHub issue, filled in with the reference and what was searched",
          u && u.origin + u.pathname === "https://github.com/iliasbeshimov/zotero-source-finder/issues/new" &&
            u.searchParams.get("template") === "missed-reference.md" &&
            /^Missed: /.test(u.searchParams.get("title")) &&
            /Not found in Crossref/.test(u.searchParams.get("body")) &&
            new RegExp(`Source Finder ${SF.version.replace(/\./g, "\\.")} · Zotero `).test(u.searchParams.get("body")),
          url.slice(0, 400),
        );
      }
      if (toSettings) {
        Zotero.HTTP.request = realRequest;
        clickEl(toSettings);
        const prefWin = await waitFor(() => Services.wm.getMostRecentWindow("zotero:pref"), 15000);
        const pane = prefWin && (await waitFor(() => prefWin.document.getElementById("sf-prefs") && prefWin.document.getElementById("sf-key-status")?.textContent && prefWin.document.getElementById("sf-prefs"), 20000));
        check("the button opens Source Finder's settings", pane, prefWin?.document.title);
        if (pane) {
          const doc = prefWin.document;
          try {
            prefWin.moveTo(0, 0);
            prefWin.resizeTo(1000, 860);
          } catch {}
          await delay(1500);
          const key = doc.getElementById("sf-key");
          const r = key.getBoundingClientRect();
          out.settings = { text: textOf(pane), keyTop: Math.round(r.top), resolver: textOf(doc.getElementById("sf-resolver")) };
          check("settings: an email field, a key field, the library's resolver", doc.getElementById("sf-email") && key && out.settings.resolver.includes(RESOLVER), out.settings);
          check("settings: the fields start empty", doc.getElementById("sf-email").value === "" && key.value === "", [doc.getElementById("sf-email").value, key.value]);
          check("settings scrolled to the key", r.top >= 0 && r.bottom <= prefWin.innerHeight, out.settings);
          Zotero.Prefs.set("extensions.source-finder.openAlexKey", "example-key", true);
          await delay(300);
          check("the key field is Zotero's own setting", key.value === "example-key", key.value);
          step("click Check (a key OpenAlex doesn't know)");
          doc.getElementById("sf-check").doCommand();
          const refused = await waitFor(() => /doesn't accept this key/.test(doc.getElementById("sf-key-status").textContent), 20000);
          check("Check says when OpenAlex doesn't accept a key", refused, doc.getElementById("sf-key-status").textContent);
          Zotero.Prefs.clear("extensions.source-finder.openAlexKey", true);
          await delay(300);
          check("cleared, the key field is empty again", key.value === "", key.value);
          step("click Check (no key)");
          doc.getElementById("sf-check").doCommand();
          const said = await waitFor(() => /searches a day/.test(doc.getElementById("sf-key-status").textContent) && doc.getElementById("sf-key-status").textContent, 20000);
          check("Check shows today's OpenAlex allowance", said, doc.getElementById("sf-key-status").textContent);
          await delay(500);
          await snapScreen("13-settings");

          // Your numbers: counted on this computer; Share opens the share page with them after "#" only.
          const counted = SF.stats.counts().n;
          out.counts = counted;
          check("counted on this computer: lookups, where found, the miss reported", counted.looked_up >= 3 && counted.found_crossref >= 1 && counted.not_found >= 1 && counted.reported === 1, counted);
          const numbers = doc.getElementById("sf-numbers-text");
          check("settings: Your numbers says what was counted", /references? looked up: \d+ found \(Crossref \d+/.test(textOf(numbers)), textOf(numbers));
          Zotero.Prefs.set("extensions.source-finder.contactEmail", "reader@example.edu", true);
          Zotero.Prefs.set("extensions.source-finder.openAlexKey", "secret-key-123", true);
          const before = out.launched.length;
          step("click Share these numbers");
          doc.getElementById("sf-share").doCommand();
          await waitFor(() => out.launched.length > before, 5000);
          const share = out.launched[before]?.url || "";
          out.shareURL = share;
          const [page, frag = ""] = share.split("#");
          const q = new URLSearchParams(frag);
          check(
            "Share opens zoteroplugins.org with the numbers after '#' only, settings as yes or no",
            page === "https://zoteroplugins.org/source-finder/share" && q.get("v") === SF.version && q.get("email") === "1" && q.get("key") === "1" && Number(q.get("looked_up")) === counted.looked_up,
            share,
          );
          check("the share page's address holds neither the email nor the key", !/reader@example|reader%40example|secret-key-123/.test(share), share);
          check("after Share, the settings say to press Send in the browser", /press Send there/.test(textOf(doc.getElementById("sf-share-status"))), textOf(doc.getElementById("sf-share-status")));
          doc.getElementById("sf-share").doCommand();
          await delay(300);
          check("a second Share right away has nothing new", out.launched.length === before + 1 && /Nothing new/.test(textOf(doc.getElementById("sf-share-status"))), textOf(doc.getElementById("sf-share-status")));
          Zotero.Prefs.clear("extensions.source-finder.contactEmail", true);
          Zotero.Prefs.clear("extensions.source-finder.openAlexKey", true);
          doc.getElementById("sf-numbers").scrollIntoView({ block: "start" });
          await delay(600);
          await snapScreen("15-numbers");
          prefWin.close();
        }
      }
    }

    // The day's allowance used up, as OpenAlex documents it (no budget left, and when it resets), once the busy
    // refusal above has run out: the note says until when, and offers the key.
    step("OpenAlex's daily allowance used up");
    await waitFor(() => !SF.lookup.status().refusals.some((x) => x.service === "OpenAlex"), 60000);
    Zotero.HTTP.request = async function (method, url, ...rest) {
      if (/^https:\/\/api\.crossref\.org\/works\?/.test(url)) return fake(200, { message: { items: [] } });
      if (/^https:\/\/api\.crossref\.org\//.test(url)) return fake(404, null);
      if (/^https:\/\/api\.openalex\.org\/works\?/.test(url)) return fake(429, { error: "Rate limit exceeded" }, { "x-ratelimit-limit-usd": "0.1", "x-ratelimit-remaining-usd": "0", "x-ratelimit-reset": "3600" });
      if (/^https:\/\/api\.openalex\.org\//.test(url)) return fake(404, null);
      if (/^https:\/\/api\.semanticscholar\.org\//.test(url)) return fake(404, { error: "Title match not found" });
      if (/^https:\/\/openlibrary\.org\//.test(url)) return fake(200, { docs: [] });
      if (/^https:\/\/www\.ebi\.ac\.uk\/europepmc\//.test(url)) return fake(200, { hitCount: 0, resultList: { result: [] } });
      return realRequest.call(this, method, url, ...rest);
    };
    panel = await selectEntry(7);
    const find7 = panel && (await waitFor(() => buttonIn(panel, /^Find source/), 5000));
    if (find7) {
      step("click Find source [7], OpenAlex's day used up");
      clickEl(find7);
      const alert = await waitFor(() => panel.isConnected && panel.querySelector(".sf-alert"), 60000);
      out.panel7 = textOf(panel);
      check("daily: the row says OpenAlex's searches for today are used up", /Not searched: .*OpenAlex's free searches for today are used up/.test(out.panel7), out.panel7);
      check("daily: the note says until when, and what a key gives", alert && /your network's free searches for today are used up, until \S.*A free key gives you 1,000 searches a day/.test(textOf(alert)), textOf(alert));
      const key7 = alert && buttonIn(alert, /^Add a free key/);
      const b = key7?.getBoundingClientRect();
      const pr = panel.getBoundingClientRect();
      check("daily: the note's button, in sight", key7 && b.top >= pr.top && b.bottom <= pr.bottom, key7 && [Math.round(b.top), Math.round(b.bottom), Math.round(pr.top), Math.round(pr.bottom)]);
      await snapScreen("14-openalex-daily");
    }
  } finally {
    Zotero.HTTP.request = realRequest;
    Zotero.Prefs.clear("openURL.resolver");
  }
  step("phase limits end");

  // 10. Source Finder's window, from Tools: four numbers, every reference looked up in this paper with what came of
  // it and what to do next, the filters, its settings, and Clear. The list is a file in Zotero's data folder; the
  // share page never carries it.
  step("phase window start");
  try {
    const main = Zotero.getMainWindow();
    const menu = main.document.getElementById("source-finder-menu");
    check("Tools → Source Finder…", menu?.parentNode?.id === "menu_ToolsPopup" && menu.getAttribute("label") === "Source Finder…", menu?.getAttribute("label") ?? null);
    await SF.history.flushed();
    const refs = SF.history.list();
    out.history = refs.map((e) => ({ text: e.text.slice(0, 50), outcome: e.outcome ?? null, item: !!e.item, file: e.file ?? null, went: e.went ?? null, reported: !!e.reported, free: e.free ?? null }));
    const ref = (n) => refs.find((e) => e.text.startsWith(`${n} `) || e.text.startsWith(`[${n}]`) || e.text.startsWith(`${n}.`));
    check("list: [12] found and added with its PDF", ref(12)?.item && ref(12).file === true && ref(12).outcome === "found", out.history);
    check("list: [23] no free copy, the publisher's page opened, then saved", ref(23)?.went === "publisher" && ref(23).item, out.history);
    check("list: [5] not found, the miss reported", ref(5)?.outcome === "not_found" && ref(5).reported, out.history);
    const listFile = PathUtils.join(Zotero.DataDirectory.dir, "source-finder", "history.json");
    check("the list is a file in Zotero's data folder", await IOUtils.exists(listFile), listFile);
    const t12 = ref(12)?.work?.title || "";
    check("the share page's address holds nothing from the list", out.shareURL && t12 && !out.shareURL.toLowerCase().includes(t12.split(" ").slice(0, 3).join(" ").toLowerCase()) && !/Subject|Specific/i.test(out.shareURL), { share: out.shareURL, t12 });

    menu?.doCommand();
    const hub = await waitFor(() => Services.wm.getMostRecentWindow("source-finder:hub"), 15000);
    check("the menu item opens Source Finder's window", hub, hub?.document?.title ?? null);
    if (hub) {
      const doc = hub.document;
      await waitFor(() => doc.readyState === "complete" && doc.querySelector(".paper .ref"), 20000);
      try {
        hub.moveTo(0, 0);
        hub.resizeTo(1000, 860);
      } catch {}
      await delay(1500);
      const rows = () => [...doc.querySelectorAll(".ref")].map((r) => ({ state: r.dataset.state, text: textOf(r) }));
      out.window = {
        summary: textOf(doc.getElementById("summary")),
        tiles: [...doc.querySelectorAll(".tile")].map(textOf),
        chips: [...doc.querySelectorAll(".chip")].map(textOf),
        head: textOf(doc.querySelector(".paper .head")),
        rows: rows(),
      };
      check("window: a sentence and four numbers", /^Since .+, you looked up \d+ references?, and Source Finder found \d+/.test(out.window.summary) && out.window.tiles.length === 4, out.window);
      check("window: grouped under the paper they're cited in", out.window.head.includes(String(parent.getField("title")).slice(0, 30)), out.window.head);
      const r12 = out.window.rows.find((r) => /Subject-Specific/i.test(r.text));
      check("window: [12] in your library with its PDF, Open PDF", r12?.state === "library" && /In your library, with its PDF/.test(r12.text) && /Open PDF/.test(r12.text), r12);
      check("window: [5] not found, Search Google Scholar and Report a miss", out.window.rows.some((r) => r.state === "missed" && /Not found/.test(r.text) && /Search Google Scholar/.test(r.text) && /Report a miss/.test(r.text)), out.window.rows);
      check("window: the list is kept on this computer only", /kept on this computer only and is never shared/.test(textOf(doc.querySelector("footer"))), textOf(doc.querySelector("footer")));
      await snapScreen("16-window");

      const open12 = [...doc.querySelectorAll(".ref")].find((r) => /Subject-Specific/i.test(r.textContent))?.querySelector("button.primary");
      if (open12) {
        const it12 = ref(12)?.item && Zotero.Items.getByLibraryAndKey(ref(12).item.lib, ref(12).item.key);
        const file12 = it12 && (await it12.getBestAttachment());
        main.Zotero_Tabs.select("zotero-pane");
        await delay(500);
        clickEl(open12);
        const shown = () => Zotero.Reader.getByTabID(main.Zotero_Tabs.selectedID);
        const opened = await waitFor(() => file12 && shown()?.itemID === file12.id, 15000);
        check("window: Open PDF opens the cited paper", opened, { want: file12?.id ?? null, tab: main.Zotero_Tabs.selectedID, item: shown()?.itemID ?? null });
        hub.focus();
        await delay(800);
      }

      const chip = doc.querySelector('.chip[data-chip="missed"]');
      if (chip) {
        clickEl(chip);
        await delay(800);
        const shown = rows();
        check("window: Not found shows only those", shown.length > 0 && shown.every((r) => r.state === "missed"), shown);
        // Report a miss from the window: the same issue as from the panel, with what was searched and what wasn't.
        const row7 = [...doc.querySelectorAll(".ref")].find((r) => /Neptune/.test(r.textContent));
        const rep7 = row7 && [...row7.querySelectorAll("button")].find((b) => /^Report a miss/.test(b.textContent));
        if (rep7) {
          const before = out.launched.length;
          clickEl(rep7);
          await waitFor(() => out.launched.length > before, 5000);
          const u = out.launched[before] ? new URL(out.launched[before].url) : null;
          const body = u?.searchParams.get("body") || "";
          out.windowReport = body.slice(0, 600);
          check("window: Report a miss says what was searched and what wasn't", /Not found in Crossref/.test(body) && /Not searched: .*OpenAlex/.test(body) && /Neptune RR/.test(body), out.windowReport);
          const marked = await waitFor(() => [...doc.querySelectorAll(".ref")].find((r) => /Neptune/.test(r.textContent) && /you reported it/.test(r.textContent)), 5000);
          check("window: the row then says you reported it", marked, rows());
        }
        clickEl(doc.querySelector('.chip[data-chip="all"]'));
        await delay(500);
      }

      clickEl(doc.getElementById("tab-settings"));
      await delay(1000);
      out.windowSettings = { text: textOf(doc.getElementById("settings")).slice(0, 600) };
      check("window: settings, with the key, the email and the library", !doc.getElementById("settings").hidden && doc.getElementById("key") && doc.getElementById("email") && /OpenAlex: a free API key/.test(out.windowSettings.text), out.windowSettings);
      doc.getElementById("key").value = "window-key-1";
      doc.getElementById("key").dispatchEvent(new hub.Event("change"));
      check("window: the key typed there is Source Finder's setting", Zotero.Prefs.get("extensions.source-finder.openAlexKey", true) === "window-key-1", Zotero.Prefs.get("extensions.source-finder.openAlexKey", true));
      Zotero.Prefs.clear("extensions.source-finder.openAlexKey", true);
      doc.getElementById("key").value = "";
      await snapScreen("17-window-settings");

      clickEl(doc.getElementById("tab-found"));
      await delay(600);
      Components.utils.unwaiveXrays(hub).confirm = () => true;
      clickEl(doc.getElementById("clear"));
      const cleared = await waitFor(() => !doc.querySelector(".ref") && SF.history.list().length === 0, 10000);
      check("window: Clear empties the list, and the numbers stay", cleared && doc.querySelectorAll(".tile").length === 4 && SF.stats.counts().n.looked_up > 0, textOf(doc.getElementById("list")));
      await snapScreen("18-window-cleared");
      hub.close();
    }
  } catch (e) {
    out.errors.push(`window: ${e?.stack || e}`);
  }
  step("phase window end");

  Zotero.launchURL = origLaunch;
  out.finalLinks = [...(SF.linker.linksFor(reader) || new Map()).entries()].map(([k, v]) => ({ k, title: v.title, by: v.by, file: !!v.fileID }));
  await snapScreen("11-end");

  // 11. A PDF whose reference Zotero's reader doesn't find (note.pdf): selected with the mouse, the reference is found
  // in the library ([29], seeded above) and marked where it was selected, with no click; again when the PDF is opened
  // again, and after Source Finder restarts, read back from its file.
  step("phase spots start");
  try {
    const noteParent = new Zotero.Item("journalArticle");
    noteParent.libraryID = Zotero.Libraries.userLibraryID;
    noteParent.setField("title", "Notes on joint-angle statistics");
    await noteParent.saveTx();
    const noteAtt = await Zotero.Attachments.importFromFile({ file: extractPaper("note.pdf"), parentItemID: noteParent.id });
    const file = `${noteAtt.libraryID}/${noteAtt.key}`;
    const openNote = async () => {
      const r = await Zotero.Reader.open(noteAtt.id);
      await r._initPromise;
      const v = await waitFor(() => r._internalReader?._primaryView, 30000);
      await v.initializedPromise;
      await waitFor(() => v._iframeWindow?.PDFViewerApplication?.pdfViewer?._pages?.[0]?.div, 20000);
      await delay(2000);
      // The reference is in the page's lower half, below the window at the reader's starting zoom.
      await r.navigate({ position: { pageIndex: 0, rects: [[NOTE_REF.x, NOTE_REF.lines.at(-1) - 4, 540, NOTE_REF.lines[0] + 12]] } });
      await delay(2000);
      return { r, v };
    };
    let { r: nr, v: nv } = await openNote();
    const types = [];
    { const st = overlayStore(nv); for (const k of Object.keys(st)) for (const o of st[k] || []) types.push(o.type); }
    check("note: Zotero's reader finds no reference list in it", !types.includes("reference"), types);

    // In window pixels. The reader reads only arrays made in its own window.
    const clientBox = (v, r) => {
      const c = v.getClientRect(Components.utils.cloneInto(r, nr._iframeWindow), 0);
      return { left: Math.min(c[0], c[2]), top: Math.min(c[1], c[3]), right: Math.max(c[0], c[2]), bottom: Math.max(c[1], c[3]) };
    };
    // Drag from the start of the reference's first line into its last ("PMID: 27833816.").
    const nWin = Components.utils.unwaiveXrays(nv._iframeWindow);
    const nUtils = nv._iframeWindow.windowUtils || nWin.windowUtils;
    const first = clientBox(nv, [NOTE_REF.x, NOTE_REF.lines[0], NOTE_REF.x + 1, NOTE_REF.lines[0] + 6]);
    const last = clientBox(nv, [NOTE_REF.x + 60, NOTE_REF.lines.at(-1), NOTE_REF.x + 61, NOTE_REF.lines.at(-1) + 6]);
    const [x1, y1, x2, y2] = [first.left + 1, (first.top + first.bottom) / 2, last.left, (last.top + last.bottom) / 2];
    nWin.focus();
    sendMouse(nv._iframeWindow, "mousemove", x1, y1, 0, 0, 0);
    sendMouse(nv._iframeWindow, "mousedown", x1, y1, 0, 1, 0);
    for (let i = 1; i <= 10; i++) {
      sendMouse(nv._iframeWindow, "mousemove", x1 + ((x2 - x1) * i) / 10, y1 + ((y2 - y1) * i) / 10, 0, 0, 0);
      await delay(60);
    }
    sendMouse(nv._iframeWindow, "mouseup", x2, y2, 0, 1, 0);
    // This tab's popup: the first paper's tab may still hold one.
    const popups = (sel) => [...nr._iframeWindow.document.querySelectorAll(sel)];
    const notePanel = await waitFor(() => popups(".selection-popup .sf-panel").find((p) => /In your library/.test(textOf(p))), 10000);
    out.notePanel = notePanel ? textOf(notePanel) : { popups: popups(".selection-popup").map(textOf), drag: [x1, y1, x2, y2].map(Math.round) };
    if (!notePanel) await snapScreen("19-note-no-panel");
    check("note: the selection shows the panel, the reference in your library", notePanel, out.notePanel);

    const kept = await waitFor(() => SF.spots.of(file).length && SF.spots.of(file), 5000);
    out.noteSpots = kept;
    check("note: where it was selected is kept, with the item it is", kept?.length === 1 && kept[0].item.key === seeded.key && kept[0].position.pageIndex === 0, kept);

    // The mark: a bar down the left side of the lines selected, and a pill beside the last of them, past the widest
    // (the selection stops partway along the last line; the pill doesn't cover the rest of it).
    const spotMarks = (v) => [...v._iframeWindow.document.querySelectorAll(".sf-mark.sf-spot")];
    const placed = (v) => {
      const els = spotMarks(v);
      const bar = els.find((e) => !e.textContent);
      const pill = els.find((e) => e.textContent);
      const pos = Zotero.SourceFinder?.spots.of(file)[0]?.position;
      if (!bar || !pill || !pos) return null;
      const lines = pos.rects.map((r) => clientBox(v, r));
      const block = { left: Math.min(...lines.map((l) => l.left)), top: Math.min(...lines.map((l) => l.top)), bottom: Math.max(...lines.map((l) => l.bottom)), right: Math.max(...lines.map((l) => l.right)) };
      const end = lines.at(-1);
      const b = bar.getBoundingClientRect();
      const p = pill.getBoundingClientRect();
      const mid = (p.top + p.bottom) / 2;
      const ok =
        b.right <= block.left + 1 && b.left >= block.left - 14 && Math.abs(b.top - block.top) < 3 && Math.abs(b.bottom - block.bottom) < 3 && mid > end.top && mid < end.bottom && p.left >= block.right && p.left <= block.right + 12;
      return { ok, pill, bar: [b.left, b.top, b.bottom].map(Math.round), pillAt: [p.left, p.top, p.bottom].map(Math.round), block: [block.left, block.top, block.bottom, block.right].map(Math.round), lines: pos.rects.length };
    };
    let at = await waitFor(() => placed(nv), 10000);
    out.noteMark = at && { bar: at.bar, pill: at.pillAt, block: at.block, lines: at.lines, label: at.pill.textContent, title: at.pill.title };
    check("note: marked where it was selected, with no click", at?.ok, out.noteMark);
    check("note: the mark says PDF and names the work", at && at.pill.textContent === "PDF ↗" && /^Open PDF: Region-of-interest/.test(at.pill.title), out.noteMark);
    await delay(800);
    await snapScreen("19-note-marked");

    nr.zoomIn?.();
    await delay(2500);
    at = await waitFor(() => placed(nv), 10000);
    out.noteMarkZoomed = at && { bar: at.bar, pill: at.pillAt, block: at.block };
    check("note: still beside it after zooming in", at?.ok, out.noteMarkZoomed);
    await snapScreen("20-note-zoomed");

    const want = pdfOf(seeded);
    if (at) clickEl(at.pill);
    const opened29 = at && (await waitFor(() => Zotero.Reader._readers.find((r) => r.itemID === want?.id), 15000));
    check("note: clicking the mark opens [29]'s PDF", opened29, { want: want?.id ?? null, open: Zotero.Reader._readers.map((r) => r.itemID) });

    await SF.spots.flushed();
    const spotsFile = PathUtils.join(Zotero.DataDirectory.dir, "source-finder", "spots.json");
    check("note: kept in a file in Zotero's data folder", await IOUtils.exists(spotsFile), spotsFile);

    const tabs = Zotero.getMainWindow().Zotero_Tabs;
    if (opened29) tabs.close(opened29.tabID);
    tabs.close(nr.tabID);
    await delay(1500);
    ({ r: nr, v: nv } = await openNote());
    at = await waitFor(() => placed(nv), 15000);
    check("note: marked again when it is opened again", at?.ok, at && { bar: at.bar, pill: at.pillAt, block: at.block });
    await snapScreen("21-note-reopened");

    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    const addon = await AddonManager.getAddonByID("source-finder@zoteroplugins.org");
    await addon.reload();
    const SF2 = await waitFor(() => Zotero.SourceFinder !== SF && Zotero.SourceFinder, 30000);
    await SF2?.spots.ready;
    check("note: read back from the file when Source Finder restarts", SF2?.spots.of(file).length === 1, SF2 ? SF2.spots.of(file) : null);
    at = await waitFor(() => placed(nv), 15000);
    check("note: and marked again by it", at?.ok, at && { bar: at.bar, pill: at.pillAt, block: at.block });
  } catch (e) {
    out.errors.push(`spots: ${e?.stack || e}`);
  }
  step("phase spots end");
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
