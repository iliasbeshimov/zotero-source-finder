// Source Finder's start and stop: wires the modules to Zotero.
(function (root) {
  "use strict";
  const Zotero = root.Zotero;
  const { setInterval, clearInterval, setTimeout } = root.ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");

  /**
   * Zotero.HTTP as lookup.js wants it: { status, json, text, header(name) }, never throwing; Zotero's own retrying
   * off (lookup.js retries once).
   */
  async function request(url, { method = "GET", headers = {}, body = null, text = false } = {}) {
    try {
      const xhr = await Zotero.HTTP.request(method, url, {
        headers,
        body,
        responseType: text ? "text" : "json",
        successCodes: false,
        timeout: 20000,
        errorDelayMax: 0,
      });
      return {
        status: xhr.status,
        json: text ? null : xhr.response,
        text: text ? xhr.response : null,
        header: (name) => xhr.getResponseHeader(name),
      };
    } catch (e) {
      const xhr = e?.xmlhttp;
      return { status: xhr?.status || e?.status || 0, json: null, text: null, header: (name) => xhr?.getResponseHeader?.(name) ?? null };
    }
  }

  // The settings (Zotero Settings → Source Finder): an email for Crossref, a key for OpenAlex, Keenable's web search
  // (off unless turned on) and a key for it. All optional.
  const PREF = {
    email: "extensions.source-finder.contactEmail",
    key: "extensions.source-finder.openAlexKey",
    keenable: "extensions.source-finder.keenable",
    keenableKey: "extensions.source-finder.keenableKey",
  };
  const prefs = () => ({
    mailto: String(Zotero.Prefs.get(PREF.email, true) || "").trim(),
    openAlexKey: String(Zotero.Prefs.get(PREF.key, true) || "").trim(),
    keenable: Zotero.Prefs.get(PREF.keenable, true) === true,
    keenableKey: String(Zotero.Prefs.get(PREF.keenableKey, true) || "").trim(),
  });

  function start({ id, version, rootURI }) {
    const log = (m) => Zotero.debug(`[source-finder] ${m}`);
    // The plugin's scope has no timers of its own: lookup.js waits before a retry with this one.
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));
    const lookup = root.SFLookup.createLookup({ request, prefs, delay, log });
    const library = root.SFLibrary.createLibrary();
    const actions = root.SFActions.createActions({ library, lookup, log });
    // Counted on this computer only; see stats.js.
    const stats = root.SFStats.createStats({
      get: (pref) => String(Zotero.Prefs.get(pref, true) || ""),
      set: (pref, value) => Zotero.Prefs.set(pref, value, true),
    });
    // The references looked up, for Source Finder's window: on this computer only, in Zotero's data folder, apart
    // from the counts (history.js).
    const historyDir = root.PathUtils.join(Zotero.DataDirectory.dir, "source-finder");
    const historyFile = root.PathUtils.join(historyDir, "history.json");
    const history = root.SFHistory.createHistory({
      load: async () => ((await root.IOUtils.exists(historyFile)) ? root.IOUtils.readUTF8(historyFile) : null),
      save: async (text) => {
        await root.IOUtils.makeDirectory(historyDir, { ignoreExisting: true });
        await root.IOUtils.writeUTF8(historyFile, text, { tmpPath: `${historyFile}.tmp` });
      },
      log,
    });
    // Where references were selected in PDFs whose reference list Zotero missed (spots.js): on this computer only,
    // in Zotero's data folder.
    const spotsFile = root.PathUtils.join(historyDir, "spots.json");
    const spots = root.SFSpots.createSpots({
      load: async () => ((await root.IOUtils.exists(spotsFile)) ? root.IOUtils.readUTF8(spotsFile) : null),
      save: async (text) => {
        await root.IOUtils.makeDirectory(historyDir, { ignoreExisting: true });
        await root.IOUtils.writeUTF8(spotsFile, text, { tmpPath: `${spotsFile}.tmp` });
      },
      log,
    });
    const linker = root.SFReader.createLinker({ library, actions, log, stats, spots });
    spots.onChange(() => linker.invalidate());

    // Zotero removes the pane by itself when the plugin stops.
    const pane = Zotero.PreferencePanes.register({
      pluginID: id,
      id: "source-finder-prefs",
      src: `${rootURI}prefs.xhtml`,
      scripts: [`${rootURI}content/texts.js`, `${rootURI}content/settings.js`],
      label: "Source Finder",
      image: `${rootURI}icon.svg`,
    }).catch((e) => {
      log(`settings pane failed: ${e}`);
      return null;
    });
    /** Open Source Finder's settings at one section ("#sf-openalex", "#sf-crossref"). */
    const openSettings = async (section) => {
      const paneID = await pane;
      Zotero.Utilities.Internal.openPreferences(paneID || "zotero-prefpane-general", section && paneID ? { scrollTo: section } : {});
    };

    /** What a share page or a report carries about this copy: versions and system, never a setting's value. */
    const about = () => ({ v: version, zotero: Zotero.version, os: Zotero.isWin ? "windows" : Zotero.isMac ? "mac" : "linux" });
    const ui = root.SFUI.createUI({ lookup, library, actions, linker, log, openSettings, stats, history, about, spots });
    linker.setUI(ui);

    const onSelection = (event) => {
      try {
        ui.selectionPopup(event);
      } catch (e) {
        log(`selection popup failed: ${e?.stack || e}`);
      }
    };
    Zotero.Reader.registerEventListener("renderTextSelectionPopup", onSelection, id);

    // Find all references: every reference of the paper in the reader, listed in Source Finder's window (paper.js).
    const paper = root.SFPaper.createPaper({ lookup, library, actions, history, linker, log, stats });
    const findAllIn = (reader) => {
      const citing = root.SFReader.citingOf(reader);
      openWindow("found", citing ? `${citing.libraryID}/${citing.key}` : null);
      if (!citing) return null;
      return paper.findAll(reader).catch((e) => log(`find all failed: ${e?.stack || e}`));
    };
    // In the reader's toolbar: the Source Finder mark, for a PDF in the library.
    const onToolbar = (event) => {
      try {
        const { reader, doc, append } = event;
        if (reader.type !== "pdf" || !root.SFReader.citingOf(reader)) return;
        const b = doc.createElement("button");
        b.className = "toolbar-button source-finder-all";
        b.title = "Find all references (Source Finder)";
        b.setAttribute("aria-label", "Find all references with Source Finder");
        const NS = "http://www.w3.org/2000/svg";
        const svg = doc.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", "0 0 20 20");
        svg.setAttribute("width", "20");
        svg.setAttribute("height", "20");
        for (const [tag, attrs] of [
          ["path", { d: "M7 3H4v14h3M13 3h3v14h-3", fill: "none", stroke: "currentColor", "stroke-width": "1.6" }],
          ["rect", { x: "8", y: "5", width: "4", height: "10", rx: "0.6", fill: "#2f6fdf" }],
        ]) {
          const el = doc.createElementNS(NS, tag);
          for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
          svg.append(el);
        }
        b.append(svg);
        b.addEventListener("click", () => findAllIn(reader));
        append(b);
      } catch (e) {
        log(`toolbar button failed: ${e?.stack || e}`);
      }
    };
    Zotero.Reader.registerEventListener("renderToolbar", onToolbar, id);
    // And in the menu of a right click on the page.
    const onViewMenu = (event) => {
      const { reader, append } = event;
      if (reader.type !== "pdf" || !root.SFReader.citingOf(reader)) return;
      append({ label: "Find All References with Source Finder", onCommand: () => findAllIn(reader) });
    };
    Zotero.Reader.registerEventListener("createViewContextMenu", onViewMenu, id);

    const notifierID = Zotero.Notifier.registerObserver(
      {
        notify: async (event, type, ids) => {
          if (type !== "item") return;
          // Highlights and notes are items too: only works and their files change what is in the library. A deleted
          // item can no longer be looked at, so a delete always counts.
          if (event === "add" || event === "modify") {
            const relevant = Zotero.Items.get(ids).some((it) => it && (it.isRegularItem() || it.isAttachment()));
            if (!relevant) return;
          }
          library.invalidate();
          linker.invalidate();
          if (event === "add") await actions.onItemsAdded(ids).catch((e) => log(`watch failed: ${e}`));
        },
      },
      ["item"],
      "source-finder",
    );

    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      linker
        .tick()
        .catch((e) => log(`tick failed: ${e?.stack || e}`))
        .finally(() => {
          busy = false;
        });
    }, 1000);

    // For the settings pane, the end-to-end test and debugging in Run JavaScript.
    /** The share page for what's new since the last share (stats.js), or null when nothing is. */
    const shareLink = () => {
      const d = stats.sinceShare();
      if (!Object.keys(d.n).length) return null;
      const p = prefs();
      return root.SFStats.shareURL({ ...about(), ...d, key: !!p.openAlexKey, email: !!p.mailto });
    };
    /** A Report a miss issue for a reference, as the panel's button opens it. */
    const reportLink = (text, outcome, missed) => root.SFStats.reportURL({ text: root.SFMatch.stripLabel(text), outcome, missed: missed || undefined, ...about() });

    // Source Finder's window: what it found, and its settings. One at a time.
    const WINDOW = "source-finder:hub";
    const openWindow = (tab, paperKey = null) => {
      const open = Services.wm.getMostRecentWindow(WINDOW);
      if (open) {
        open.focus();
        if (tab) open.sourceFinderShow?.(tab, paperKey);
        return open;
      }
      const args = { tab: tab || "found", paper: paperKey };
      args.wrappedJSObject = args;
      return Zotero.getMainWindow().openDialog(
        "chrome://source-finder/content/hub.xhtml",
        "source-finder",
        "chrome,centerscreen,resizable,dialog=no,width=860,height=700",
        args,
      );
    };

    // Tools → Source Finder…, in each main window, under Zotero's own Plugins item.
    const menus = new Map();
    const addToWindow = (win) => {
      const doc = win?.document;
      const popup = doc?.getElementById("menu_ToolsPopup");
      if (!popup || menus.has(win)) return;
      const item = doc.createXULElement("menuitem");
      item.id = "source-finder-menu";
      item.setAttribute("label", "Source Finder…");
      item.setAttribute("class", "menuitem-iconic");
      item.setAttribute("image", `${rootURI}icon.svg`);
      item.addEventListener("command", () => openWindow("found"));
      const after = doc.getElementById("zotero-atlas-menu") || doc.getElementById("menu_addons");
      if (after?.parentNode === popup) after.after(item);
      else popup.appendChild(item);
      menus.set(win, item);
    };
    const removeFromWindow = (win) => {
      menus.get(win)?.remove();
      menus.delete(win);
    };
    for (const win of Zotero.getMainWindows()) addToWindow(win);

    const strip = (text) => root.SFMatch.stripLabel(text);
    Zotero.SourceFinder = { version, rootURI, lookup, library, actions, linker, openSettings, prefs, stats, history, spots, about, shareLink, reportLink, openWindow, strip, paper, findAllIn, reader: root.SFReader, match: root.SFMatch };
    log(`started ${version}`);

    return {
      onMainWindowLoad: addToWindow,
      onMainWindowUnload: removeFromWindow,
      stop() {
        for (const win of [...menus.keys()]) removeFromWindow(win);
        const open = Services.wm.getEnumerator(WINDOW);
        while (open.hasMoreElements()) open.getNext().close();
        clearInterval(timer);
        Zotero.Notifier.unregisterObserver(notifierID);
        Zotero.Reader.unregisterEventListener("renderTextSelectionPopup", onSelection);
        Zotero.Reader.unregisterEventListener("renderToolbar", onToolbar);
        Zotero.Reader.unregisterEventListener("createViewContextMenu", onViewMenu);
        linker.removeAll();
        delete Zotero.SourceFinder;
      },
    };
  }

  root.SFApp = { start };
})(this);
