/* global Zotero, document, setTimeout, SFTexts */
// Source Finder's settings page (prefs.xhtml; the defaults are in prefs.js): the key check, the day's OpenAlex
// allowance, the library's resolver, and the reader's own numbers (stats.js) with the button that shares them. The
// email and the key fields are Zotero's own `preference` fields. Zotero loads this into the settings window, after
// texts.js (the words this page shares with Source Finder's window).
(() => {
  "use strict";
  // texts.js, loaded just before into the same scope (Zotero gives a pane's scripts a scope of their own).
  const { usageLine, PROBLEM, numbersText } = SFTexts;
  // The address OpenAlex gives for it (its API reference, and the page it shows automated visitors).
  const KEY_PAGE = "https://openalex.org/settings/api-key"; // asks to sign in or sign up first
  // Keenable's free allowance for academic research, and where to apply for it.
  const KEENABLE_PAGE = "https://keenable.ai/edu";

  function init(root) {
    if (root.dataset.sfReady) return;
    root.dataset.sfReady = "1";
    const $ = (id) => document.getElementById(id);
    const sf = () => Zotero.SourceFinder;
    const status = $("sf-key-status");
    const show = (text) => {
      status.textContent = text || "";
    };

    const st = sf()?.lookup.status();
    show(
      st?.keyTrouble
        ? PROBLEM[st.keyTrouble]
        : usageLine(st?.openAlexUsage) || "Check shows today's allowance, with your key or without one. It costs nothing.",
    );

    $("sf-check").addEventListener("command", async () => {
      const key = $("sf-key").value.trim();
      show("Asking OpenAlex…");
      const r = await sf()?.lookup.checkOpenAlex(key);
      if (!r) return show("Source Finder isn't running.");
      show(r.ok ? usageLine(r.usage) || "The key works." : PROBLEM[r.why] || PROBLEM.down);
    });
    $("sf-get-key").addEventListener("command", () => Zotero.launchURL(KEY_PAGE));
    $("sf-keenable-get").addEventListener("command", () => Zotero.launchURL(KEENABLE_PAGE));
    $("sf-open-hub").addEventListener("command", () => sf()?.openWindow("found"));

    const resolver = Zotero.Prefs.get("openURL.resolver");
    $("sf-resolver").textContent = resolver
      ? `Your resolver: ${resolver}`
      : "No library chosen yet, so Library Lookup isn't offered. Find your library in the list there.";
    $("sf-choose-library").addEventListener("command", () =>
      Zotero.Utilities.Internal.openPreferences("zotero-prefpane-general", { scrollTo: "#zotero-prefpane-locate-groupbox" }),
    );

    const numbers = () => {
      const c = sf()?.stats.counts();
      $("sf-numbers-text").textContent = c ? numbersText(c) : "Source Finder isn't running.";
    };
    const shareStatus = (text) => {
      $("sf-share-status").textContent = text || "";
    };
    numbers();
    $("sf-share").addEventListener("command", () => {
      const s = sf();
      if (!s) return shareStatus("Source Finder isn't running.");
      const url = s.shareLink();
      if (!url) return shareStatus("Nothing new to share since the last time.");
      Zotero.launchURL(url);
      s.stats.markShared();
      shareStatus("Opened in your browser: press Send there to share. Next time, only what's new from today is shared.");
    });
    $("sf-reset").addEventListener("command", () => {
      sf()?.stats.reset();
      numbers();
      shareStatus("");
    });
  }

  // Zotero loads this script before it inserts the pane, then sends the pane a "load" event.
  document.addEventListener(
    "load",
    (e) => {
      if (e.target?.id === "sf-prefs") init(e.target);
    },
    true,
  );
  const now = document.getElementById("sf-prefs");
  if (now) init(now);
  else setTimeout(() => document.getElementById("sf-prefs") && init(document.getElementById("sf-prefs")), 1000);
})();
