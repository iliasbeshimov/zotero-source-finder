// node --test test/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../content/history.js");
const S = require("../content/stats.js");
const T = require("../content/texts.js");

function file(initial = null) {
  const disk = { text: initial, writes: 0 };
  let t = 0;
  const history = H.createHistory({
    load: async () => disk.text,
    save: async (text) => {
      disk.text = text;
      disk.writes++;
    },
    now: () => new Date(Date.UTC(2026, 11, 9, 10, 0, t++)).toISOString(),
  });
  return { disk, history };
}
const paper = (key, title = "The citing paper") => ({ libraryID: 1, key, getField: (f) => (f === "title" ? title : "") });
const item = (key) => ({ libraryID: 1, key });

test("one entry per reference per paper: the same selection again updates it", async () => {
  const { history } = file();
  const p = paper("AAAA");
  await history.record(p, "[12] Smith J. A study. PLoS One. 2014.", { outcome: "found", work: { title: "A study", authors: [{ family: "Smith", given: "J" }], year: 2014, doi: "10.1/x", source: "Crossref" } });
  await history.record(p, "[12]  Smith J.  A study. PLoS One. 2014. ", { item: item("BBBB"), file: true, linked: true });
  await history.record(paper("CCCC"), "[12] Smith J. A study. PLoS One. 2014.", { outcome: "not_found" });
  const list = history.list();
  assert.equal(list.length, 2);
  const [other, first] = list;
  assert.equal(other.outcome, "not_found");
  assert.equal(first.outcome, "found");
  assert.deepEqual(first.item, { lib: 1, key: "BBBB" });
  assert.equal(first.file, true);
  assert.deepEqual(first.paper, { lib: 1, key: "AAAA", title: "The citing paper" });
  assert.equal(first.work.doi, "10.1/x");
  assert.equal(history.since(), first.first);
});

test("kept in its file, read back at the next start; a broken file starts a new list", async () => {
  const a = file();
  await a.history.record(paper("AAAA"), "[1] Ref one", { outcome: "not_found", reported: true });
  await a.history.flushed();
  const b = file(a.disk.text);
  await b.history.ready;
  assert.equal(b.history.list().length, 1);
  assert.equal(b.history.list()[0].reported, true);
  const c = file("{broken");
  await c.history.ready;
  assert.deepEqual(c.history.list(), []);
});

test("only what the window needs is kept about a work, and the reference is cut at 1,500 characters", async () => {
  const { history } = file();
  const e = await history.record(paper("AAAA"), "x".repeat(2000), {
    work: { title: "T", authors: Array.from({ length: 25 }, (_, n) => ({ family: `F${n}`, given: "G", orcid: "secret" })), abstract: "long", year: 2020, source: "OpenAlex" },
    cands: [{ title: "A", authors: [], abstract: "long" }, { title: "B" }, { title: "C" }, { title: "D" }],
  });
  assert.equal(e.text.length, 1500);
  assert.equal(e.work.authors.length, 20);
  assert.equal(e.work.more, true);
  assert.deepEqual(e.cands.map((c) => c.title), ["A", "B", "C"]);
  assert.equal("abstract" in e.cands[0], false);
  assert.equal("abstract" in e.work, false);
  assert.equal("orcid" in e.work.authors[0], false);
});

test("the newest 1,000 are kept; Clear empties the list", async () => {
  const disk = { text: null };
  let t = 0;
  const history = H.createHistory({ load: async () => null, save: async (x) => (disk.text = x), now: () => new Date(1e12 + t++ * 1000).toISOString(), max: 5 });
  for (let i = 0; i < 8; i++) await history.record(paper("AAAA"), `[${i}] ref ${i}`, { outcome: "not_found" });
  assert.equal(history.list().length, 5);
  assert.equal(history.list()[0].text, "[7] ref 7");
  assert.equal(history.list()[4].text, "[3] ref 3");
  await history.clear();
  await history.flushed();
  assert.deepEqual(history.list(), []);
  assert.equal(history.since(), null);
  assert.deepEqual(JSON.parse(disk.text).refs, []);
});

test("the list never reaches the counts or the share page", async () => {
  const prefs = new Map();
  const stats = S.createStats({ get: (k) => prefs.get(k) ?? "", set: (k, v) => prefs.set(k, v), today: () => "2026-12-09" });
  stats.bump("looked_up");
  const { history } = file();
  await history.record(paper("AAAA", "Secret citing title"), "[12] Unique Reference Words. 2014.", { outcome: "found", work: { title: "Unique Found Title", doi: "10.9/zz" } });
  assert.deepEqual(stats.counts().n, { looked_up: 1 });
  const url = S.shareURL({ v: "1.2.0", zotero: "10.0.3", os: "mac", ...stats.sinceShare(), key: false, email: false });
  assert.doesNotMatch(url, /Unique|Secret|10\.9|zz/);
  assert.equal([...prefs.keys()].some((k) => /history/.test(k)), false);
});

test("the window's numbers and sentence", () => {
  const c = { since: "2026-12-08", n: { looked_up: 21, found: 16, picked: 2, found_crossref: 12, found_openalex: 4, added: 10, saved_from_browser: 2, added_with_file: 8, find_pdf_found: 1, linked: 14, citation_opened: 20, opened_pdf: 3 } };
  assert.deepEqual(
    T.tiles(c).map((x) => x.n),
    [12, 9, 14, 23],
  );
  assert.match(T.summary(c), /^Since Dec 8, 2026, you looked up 21 references, and Source Finder found 18 \(Crossref 12, OpenAlex 4\)\.$/);
  assert.equal(T.summary({ since: "2026-12-08", n: {} }), null);
});
