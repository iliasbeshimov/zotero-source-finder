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

  // The settings (Zotero Settings → Source Finder): an email for Crossref, a key for OpenAlex. Both optional.
  const PREF = { email: "extensions.source-finder.contactEmail", key: "extensions.source-finder.openAlexKey" };
  const prefs = () => ({
    mailto: String(Zotero.Prefs.get(PREF.email, true) || "").trim(),
    openAlexKey: String(Zotero.Prefs.get(PREF.key, true) || "").trim(),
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
    const linker = root.SFReader.createLinker({ library, actions, log, stats });

    // Zotero removes the pane by itself when the plugin stops.
    const pane = Zotero.PreferencePanes.register({
      pluginID: id,
      id: "source-finder-prefs",
      src: `${rootURI}prefs.xhtml`,
      scripts: [`${rootURI}content/settings.js`],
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
    const ui = root.SFUI.createUI({ lookup, library, actions, linker, log, openSettings, stats, about });
    linker.setUI(ui);

    const onSelection = (event) => {
      try {
        ui.selectionPopup(event);
      } catch (e) {
        log(`selection popup failed: ${e?.stack || e}`);
      }
    };
    Zotero.Reader.registerEventListener("renderTextSelectionPopup", onSelection, id);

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
    Zotero.SourceFinder = { version, lookup, library, actions, linker, openSettings, prefs, stats, about, shareLink };
    log(`started ${version}`);

    return {
      stop() {
        clearInterval(timer);
        Zotero.Notifier.unregisterObserver(notifierID);
        Zotero.Reader.unregisterEventListener("renderTextSelectionPopup", onSelection);
        linker.removeAll();
        delete Zotero.SourceFinder;
      },
    };
  }

  root.SFApp = { start };
})(this);
