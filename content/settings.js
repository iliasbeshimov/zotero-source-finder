/* global Zotero, document, setTimeout */
// Source Finder's settings page (prefs.xhtml; the defaults are in prefs.js): the key check, the day's OpenAlex
// allowance, the library's resolver, and the reader's own numbers (stats.js) with the button that shares them. The email and the key fields are Zotero's own `preference` fields. Zotero loads
// this into the settings window.
(() => {
  "use strict";
  // The address OpenAlex gives for it (its API reference, and the page it shows automated visitors).
  const KEY_PAGE = "https://openalex.org/settings/api-key"; // asks to sign in or sign up first
  const SEARCH_USD = 0.001;

  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const searches = (usd) => Math.floor(usd / SEARCH_USD + 1e-9).toLocaleString();

  /** The day's OpenAlex allowance, as OpenAlex last told it. */
  function usageLine(u) {
    if (!u) return null;
    const left = u.remaining == null ? "" : `; about ${searches(u.remaining)} left today, until ${clock(u.resetAt)}`;
    return u.keyed
      ? `The key works: about ${searches(u.limit)} searches a day of your own${left}.`
      : `Without a key: about ${searches(u.limit)} searches a day for your whole network${left}.`;
  }

  const PROBLEM = {
    inactive: "OpenAlex knows this key, but it isn't active yet: open the link in the email OpenAlex sent you, then press Check again.",
    rejected: "OpenAlex doesn't accept this key. Copy it again from your OpenAlex account's API key page.",
    limited: "OpenAlex is refusing requests right now. Try again in a minute.",
    down: "OpenAlex didn't answer. Try again in a minute.",
  };

  const SOURCE = { crossref: "Crossref", openalex: "OpenAlex", semantic_scholar: "Semantic Scholar", open_library: "Open Library" };
  const date = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

  /** The reader's numbers, in two sentences. */
  function numbersText(c) {
    const v = (k) => c.n[k] || 0;
    if (!v("looked_up") && !v("opened_pdf") && !v("citation_opened")) return `Nothing counted yet (since ${date(c.since)}).`;
    const where = Object.entries(c.n)
      .filter(([k]) => k.startsWith("found_"))
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${SOURCE[k.slice(6)] || k.slice(6).replace(/_/g, " ")} ${n.toLocaleString()}`);
    const looked = [
      `${v("found").toLocaleString()} found${where.length ? ` (${where.join(", ")})` : ""}`,
      v("picked") ? `${v("picked").toLocaleString()} picked from a list` : null,
      `${v("not_found").toLocaleString()} not found`,
    ].filter(Boolean);
    const opened = v("opened_pdf") + v("citation_opened");
    return [
      `Since ${date(c.since)}: ${plural(v("looked_up"), "reference")} looked up: ${looked.join(", ")}.`,
      `${v("added").toLocaleString()} added (${v("added_with_file").toLocaleString()} with a PDF), ${v("linked").toLocaleString()} linked; papers opened ${plural(opened, "time")}.`,
    ].join(" ");
  }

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
