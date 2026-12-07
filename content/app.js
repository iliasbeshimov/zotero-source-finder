// Source Finder's start and stop: wires the modules to Zotero.
(function (root) {
  "use strict";
  const Zotero = root.Zotero;
  const { setInterval, clearInterval, setTimeout } = root.ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");

  /** Zotero.HTTP as lookup.js wants it: { status, json }, never throwing; Zotero's own retrying off (lookup.js retries once). */
  async function request(url, { method = "GET", headers = {}, body = null } = {}) {
    try {
      const xhr = await Zotero.HTTP.request(method, url, {
        headers,
        body,
        responseType: "json",
        successCodes: false,
        timeout: 20000,
        errorDelayMax: 0,
      });
      return { status: xhr.status, json: xhr.response };
    } catch (e) {
      return { status: e?.xmlhttp?.status || e?.status || 0, json: null };
    }
  }

  function start({ id, version }) {
    const log = (m) => Zotero.debug(`[source-finder] ${m}`);
    const mailto = Zotero.Prefs.get("extensions.source-finder.contactEmail", true) || "";
    // The plugin's scope has no timers of its own: lookup.js waits before a retry with this one.
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));
    const lookup = root.SFLookup.createLookup({ request, mailto, delay, log });
    const library = root.SFLibrary.createLibrary();
    const actions = root.SFActions.createActions({ library, log });
    const linker = root.SFReader.createLinker({ library, actions, log });
    const ui = root.SFUI.createUI({ lookup, library, actions, linker, log });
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

    // For the end-to-end test and for debugging in Run JavaScript.
    Zotero.SourceFinder = { version, lookup, library, actions, linker };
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
