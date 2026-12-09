/* global Zotero, document, window, SFTexts */
// Source Finder's window (hub.xhtml, Tools → Source Finder…). "What it found": four numbers from the counts
// (stats.js), then every reference looked up (history.js), grouped by the paper it is in, each with what came of it
// and what to do next. "Settings": the same settings as Zotero Settings → Source Finder. The words it shares with
// that page are in texts.js.
(() => {
  "use strict";
  const T = SFTexts;
  const sf = () => Zotero.SourceFinder;
  const PREF = { email: "extensions.source-finder.contactEmail", key: "extensions.source-finder.openAlexKey" };
  // Where to get an OpenAlex key (asks to sign in or sign up first).
  const KEY_PAGE = "https://openalex.org/settings/api-key";
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const btn = (label, fn, cls) => {
    const b = h("button", cls || "", label);
    b.type = "button";
    b.addEventListener("click", () => Promise.resolve(fn(b)).catch((e) => Zotero.logError(e)));
    return b;
  };

  // ---------- what each reference came to, read from the library as it is now

  const CHIPS = [
    { id: "all", label: "All" },
    { id: "library", label: "In your library" },
    { id: "get", label: "To get" },
    { id: "missed", label: "Not found" },
  ];
  let filter = "all";
  let query = "";
  let drawing = 0;
  /** Each reference's state, read from the library once per change; searching and the filters reuse it. */
  let known = null;

  const WENT = { publisher: "the publisher's page", library: "your library's page", worldcat: "WorldCat", openlibrary: "Open Library" };

  /** { group, label, cls, item, file } for one reference. */
  async function stateOf(e) {
    if (e.item) {
      const item = Zotero.Items.getByLibraryAndKey(e.item.lib, e.item.key);
      if (item && !item.deleted) {
        const file = item.isRegularItem() ? await item.getBestAttachment() : null;
        if (file) return { group: "library", label: `In your library, with its ${file.attachmentContentType === "application/pdf" ? "PDF" : "file"}`, cls: "ok", item, file };
        return { group: "get", label: "In your library · no PDF yet", cls: "warn", item };
      }
      return { group: "missed", label: "Removed from your library", cls: "none" };
    }
    if (e.outcome === "found") {
      if (e.free) return { group: "get", label: `Free copy (${e.free}), not added`, cls: "warn" };
      return { group: "get", label: e.went ? `No free copy · you opened ${WENT[e.went] || "it in your browser"}` : "No free copy found", cls: "warn" };
    }
    if (e.outcome === "choose") return { group: "missed", label: "Not sure which: none picked", cls: "none" };
    if (e.outcome === "unchecked") return { group: "missed", label: "Couldn't search", cls: "none" };
    return { group: "missed", label: "Not found", cls: "none" };
  }

  const authors = (w) => {
    const names = (w.authors || []).map((a) => a.family).filter(Boolean);
    if (!names.length) return "";
    return names.length > 2 || w.more ? `${names[0]} et al.` : names.join(" and ");
  };
  const metaOf = (w) => [authors(w), w.year, w.container].filter(Boolean).join(" · ");
  const itemWork = (item) => {
    const rec = sf().library.recordOf(item);
    let container = "";
    try {
      container = item.getField("publicationTitle") || item.getField("proceedingsTitle") || item.getField("bookTitle") || "";
    } catch {}
    return { ...rec, container };
  };
  const ago = (iso) => {
    const d = new Date(iso);
    const days = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (days < 1 && new Date().toDateString() === d.toDateString()) return T.clock(d);
    if (days < 7) return d.toLocaleDateString([], { weekday: "short" });
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  };

  /** The buttons for a reference, for what it came to. */
  function actionsFor(e, st, redraw) {
    const s = sf();
    const out = [];
    const work = e.work || (st.item ? itemWork(st.item) : null);
    const library = work ? s.actions.libraryURL(work) : null;
    const count = (name) => s.stats.bump(name);
    if (st.file) {
      out.push(
        btn(
          `Open ${st.file.attachmentContentType === "application/pdf" ? "PDF" : "file"}`,
          () => {
            count("opened_pdf");
            return s.actions.open(st.file.id);
          },
          "primary",
        ),
      );
    } else if (st.item) {
      out.push(
        btn(
          "Find PDF",
          async (b) => {
            b.disabled = true;
            b.textContent = "Looking…";
            count("find_pdf");
            const f = await s.actions.findPDF(st.item.id);
            if (f) {
              count("find_pdf_found");
              await s.history.record(citingOf(e), e.text, { file: true });
            } else {
              b.textContent = "No PDF found";
              return;
            }
            redraw();
          },
          "primary",
        ),
      );
      if (library) out.push(btn("Library Lookup", () => go(e, library, "open_library", "library")));
    } else if (e.outcome === "found" && work) {
      const publisher = s.actions.publisherURL(work);
      if (publisher) out.push(btn("Publisher page", () => go(e, publisher, "open_publisher", "publisher"), library ? "" : "primary"));
      if (library) out.push(btn("Library Lookup", () => go(e, library, "open_library", "library"), "primary"));
      else if (!work.doi && work.isbn) out.push(btn("Find in a library", () => go(e, s.actions.catalogueURL(work), "open_worldcat", "worldcat")));
    } else {
      out.push(
        btn("Search Google Scholar", () => {
          count("scholar");
          Zotero.launchURL(s.actions.browserURL(null, e.text));
        }),
      );
      out.push(
        btn("Report a miss", () => {
          count("reported");
          Zotero.launchURL(s.reportLink(e.text, e.said || `${st.label}.`, e.missed));
          s.history.record(citingOf(e), e.text, { reported: true });
        }),
      );
    }
    if (st.item) out.push(btn("Show in library", () => show(st.item)));
    return out;
  }

  function citingOf(e) {
    return e.paper ? Zotero.Items.getByLibraryAndKey(e.paper.lib, e.paper.key) || null : null;
  }

  /** Open a page in the browser; a save there with the Zotero Connector is linked as it arrives. */
  function go(e, url, countName, went) {
    const s = sf();
    s.stats.bump(countName);
    s.actions.openInBrowser(e.work, citingOf(e), e.text, async (item, linked) => {
      s.stats.bump("saved_from_browser");
      if (linked) s.stats.bump("linked");
      await s.history.record(citingOf(e), e.text, { item, linked: !!linked });
    }, url);
    s.history.record(citingOf(e), e.text, { went });
  }

  function show(item) {
    const win = Zotero.getMainWindow();
    win?.focus();
    win?.ZoteroPane?.selectItem(item.id);
  }

  async function openPaper(paper) {
    const item = Zotero.Items.getByLibraryAndKey(paper.lib, paper.key);
    const file = item && (item.isRegularItem() ? await item.getBestAttachment() : item.isAttachment() ? item : null);
    if (file) await Zotero.Reader.open(file.id);
    else if (item) show(item);
  }

  // ---------- drawing

  async function draw(fresh = true) {
    const run = ++drawing;
    const s = sf();
    if (!s) {
      $("list").replaceChildren(h("p", "empty", "Source Finder isn't running."));
      return;
    }
    await s.history.ready;
    const counts = s.stats.counts();
    const refs = s.history.list();
    const sentence = T.summary(counts);
    const anything = !!sentence || refs.length > 0;
    $("welcome").hidden = anything;
    $("overview").hidden = !anything;
    $("browse").hidden = !anything;
    $("clear").hidden = !refs.length;
    if (!anything) return;

    $("summary").textContent = sentence || "";
    $("tiles").replaceChildren(
      ...T.tiles(counts).map((t) => {
        const d = h("div", "tile");
        d.append(h("span", "n", t.n.toLocaleString()), h("span", "l", t.n === 1 ? t.one : t.label));
        return d;
      }),
    );

    if (fresh || !known || known.refs.length !== refs.length) {
      const states = [];
      for (const e of refs) states.push(await stateOf(e));
      if (run !== drawing) return;
      known = { refs, states };
    }
    const states = known.states;

    const by = { all: refs.length, library: 0, get: 0, missed: 0 };
    for (const st of states) by[st.group]++;
    $("chips").replaceChildren(
      ...CHIPS.map((c) => {
        const b = btn("", () => {
          filter = c.id;
          draw(false);
        }, `chip${filter === c.id ? " on" : ""}`);
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", String(filter === c.id));
        b.dataset.chip = c.id;
        b.append(c.label, h("span", "c", by[c.id].toLocaleString()));
        return b;
      }),
    );

    const q = query.trim().toLowerCase();
    const shown = known.refs
      .map((e, i) => ({ e, st: states[i] }))
      .filter(({ e, st }) => (filter === "all" || st.group === filter) && (!q || `${e.work?.title || ""} ${e.text} ${e.paper?.title || ""}`.toLowerCase().includes(q)));

    const since = s.history.since();
    $("foot").textContent = `This list is kept on this computer only and is never shared.${since ? ` Listed since ${T.date(since)}.` : ""}`;
    $("browse").querySelector(".toolbar").hidden = !refs.length;
    const list = $("list");
    if (!refs.length) {
      list.replaceChildren(h("p", "empty", "References you look up from now on are listed here."));
      return;
    }
    if (!shown.length) {
      list.replaceChildren(h("p", "empty", q ? "No reference matches that." : "None here."));
      return;
    }
    // Grouped by the paper each is in, the paper with the latest reference first.
    const groups = new Map();
    for (const x of shown) {
      const k = x.e.paper ? `${x.e.paper.lib}/${x.e.paper.key}` : "-";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    const nodes = [];
    for (const [, xs] of groups) {
      const paper = xs[0].e.paper;
      const box = h("div", "paper");
      const head = h("div", "head");
      const live = paper ? Zotero.Items.getByLibraryAndKey(paper.lib, paper.key) : null;
      head.append(h("span", "in", "Cited in"), h("span", "t", live?.getField("title") || paper?.title || "A PDF outside your library"));
      head.append(h("span", "count", T.plural(xs.length, "reference")));
      if (live) head.append(btn("Open paper", () => openPaper(paper), "link"));
      box.append(head);
      for (const { e, st } of xs) {
        const row = h("div", "ref");
        row.dataset.state = st.group;
        const work = e.work || (st.item ? itemWork(st.item) : null);
        const title = work?.title || st.item?.getField("title");
        const printed = s.strip(e.text);
        row.append(title ? h("div", "title", title) : h("div", "title plain", `“${printed.slice(0, 160)}${printed.length > 160 ? "…" : ""}”`));
        row.append(h("div", "when", ago(e.at)));
        const meta = work ? metaOf(work) : "";
        if (meta) row.append(h("div", "meta", meta));
        const state = h("div", "state");
        state.append(h("span", `pill ${st.cls}`, st.label));
        const src = [
          work?.source && e.work ? `from ${work.source}` : null,
          e.linked || st.item?.relatedItems?.includes(paper?.key) ? "linked to this paper" : null,
          e.reported && st.group === "missed" ? "you reported it" : null,
        ]
          .filter(Boolean)
          .join(" · ");
        if (src) state.append(h("span", "src", src));
        row.append(state);
        const acts = h("div", "acts");
        acts.append(...actionsFor(e, st, draw));
        row.append(acts);
        box.append(row);
      }
      nodes.push(box);
    }
    list.replaceChildren(...nodes);
  }

  // ---------- settings

  function settings() {
    const s = sf();
    const email = $("email");
    const key = $("key");
    email.value = String(Zotero.Prefs.get(PREF.email, true) || "");
    key.value = String(Zotero.Prefs.get(PREF.key, true) || "");
    const st = s?.lookup.status();
    $("key-status").textContent = st?.keyTrouble
      ? T.PROBLEM[st.keyTrouble]
      : T.usageLine(st?.openAlexUsage) || "Check shows today's allowance, with your key or without one. It costs nothing.";
    const resolver = Zotero.Prefs.get("openURL.resolver");
    $("resolver").textContent = resolver ? `Your resolver: ${resolver}` : "No library chosen yet, so Library Lookup isn't offered.";
    const c = s?.stats.counts();
    $("numbers").textContent = c ? T.numbersText(c) : "Source Finder isn't running.";
  }

  function wireSettings() {
    const save = (pref, input) => () => Zotero.Prefs.set(pref, input.value.trim(), true);
    $("email").addEventListener("change", save(PREF.email, $("email")));
    $("key").addEventListener("change", save(PREF.key, $("key")));
    $("check").addEventListener("click", async () => {
      const key = $("key").value.trim();
      Zotero.Prefs.set(PREF.key, key, true);
      $("key-status").textContent = "Asking OpenAlex…";
      const r = await sf()?.lookup.checkOpenAlex(key);
      $("key-status").textContent = !r
        ? "Source Finder isn't running."
        : r.ok ? T.usageLine(r.usage) || "The key works." : T.PROBLEM[r.why] || T.PROBLEM.down;
    });
    $("get-key").addEventListener("click", () => Zotero.launchURL(KEY_PAGE));
    $("choose-library").addEventListener("click", () =>
      Zotero.Utilities.Internal.openPreferences("zotero-prefpane-general", { scrollTo: "#zotero-prefpane-locate-groupbox" }),
    );
    $("share").addEventListener("click", () => {
      const s = sf();
      if (!s) return;
      const url = s.shareLink();
      if (!url) {
        $("share-status").textContent = "Nothing new to share since the last time.";
        return;
      }
      Zotero.launchURL(url);
      s.stats.markShared();
      $("share-status").textContent = "Opened in your browser: press Send there to share. Next time, only what's new from today is shared.";
    });
    $("reset").addEventListener("click", () => {
      sf()?.stats.reset();
      $("share-status").textContent = "";
      settings();
      draw();
    });
  }

  // ---------- tabs and start

  function showTab(tab) {
    const on = tab === "settings" ? "settings" : "found";
    $("found").hidden = on !== "found";
    $("settings").hidden = on !== "settings";
    $("tab-found").classList.toggle("on", on === "found");
    $("tab-settings").classList.toggle("on", on === "settings");
    $("tab-found").setAttribute("aria-selected", String(on === "found"));
    $("tab-settings").setAttribute("aria-selected", String(on === "settings"));
    if (on === "settings") settings();
    else draw();
  }

  window.addEventListener("load", () => {
    const s = sf();
    if (s?.rootURI) $("logo").src = `${s.rootURI}icon.svg`;
    $("tab-found").addEventListener("click", () => showTab("found"));
    $("tab-settings").addEventListener("click", () => showTab("settings"));
    $("q").addEventListener("input", () => {
      query = $("q").value;
      draw(false);
    });
    $("clear").addEventListener("click", async () => {
      if (!window.confirm("Clear the list of references? The papers stay in your library, and the numbers stay.")) return;
      await sf()?.history.clear();
    });
    wireSettings();
    const off = s?.history.onChange(() => {
      if (!$("found").hidden) draw();
    });
    window.addEventListener("unload", () => off?.());
    window.addEventListener("focus", () => ($("found").hidden ? settings() : draw()));
    const args = window.arguments?.[0]?.wrappedJSObject;
    window.sourceFinderShow = showTab;
    showTab(args?.tab);
  });
})();
