// Live check, not a unit test: resolves every reference of one paper against the real Crossref and OpenAlex and
// compares the result with an answer key (the DOIs the publisher deposited with Crossref).
//   node test/live-check.js refs.json [contact-email]
// refs.json: { "entries": [{ "index": 1, "text": "1. Pandy MG, …" }], "truth": { "1": "10.1146/…" } }
const fs = require("node:fs");
const { createLookup } = require("../content/lookup.js");

async function request(url, { method = "GET", headers = {} } = {}) {
  try {
    const r = await fetch(url, { method, headers: { ...headers, "User-Agent": "source-finder-zotero-live-check" } });
    let json = null;
    try {
      json = await r.json();
    } catch {}
    return { status: r.status, json };
  } catch {
    return { status: 0 };
  }
}

(async () => {
  const { entries, truth } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const lookup = createLookup({ request, mailto: process.argv[3] || "" });
  const tally = { right: 0, wrong: 0, choose: 0, chooseHasRight: 0, notFound: 0, unchecked: 0 };
  for (const e of entries) {
    const want = truth[e.index] || "";
    const r = await lookup.resolve(e.text);
    let mark;
    if (r.status === "found") {
      const ok = want ? r.work.doi === want : null;
      if (ok === false) tally.wrong++;
      else tally.right++;
      mark = ok === false ? "WRONG" : ok === null ? "found (no key)" : "right";
    } else if (r.status === "choose") {
      tally.choose++;
      const has = r.candidates.some((c) => c.work.doi === want);
      if (has) tally.chooseHasRight++;
      mark = `choose${has ? " (right one offered)" : ""}`;
    } else if (r.status === "not-found") {
      tally.notFound++;
      mark = "not found";
    } else {
      tally.unchecked++;
      mark = `unchecked ${r.services}`;
    }
    const got = r.work ? `${r.work.doi} via ${r.by}` : r.candidates ? r.candidates.map((c) => `${c.work.doi}(${c.by})`).join(" ") : "";
    console.log(`${String(e.index).padStart(2)} ${mark.padEnd(28)} key=${want || "-"}  got=${got}`);
    // Without an answer key, show what was found beside the reference, to judge by eye.
    if (!want) {
      console.log(`     ref: ${e.text.slice(0, 150)}`);
      for (const w of r.work ? [r.work] : (r.candidates || []).map((c) => c.work))
        console.log(`     got: ${w.title} | ${(w.authors || [])[0]?.family || "?"} ${w.year || "?"} | ${w.type || "?"} | ${w.container || ""}`);
    }
  }
  console.log(JSON.stringify(tally));
})();
