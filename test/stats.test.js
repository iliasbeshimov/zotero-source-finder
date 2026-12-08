// node --test test/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../content/stats.js");

function store(today) {
  const prefs = new Map();
  const day = { value: today };
  const stats = S.createStats({ get: (k) => prefs.get(k) ?? "", set: (k, v) => prefs.set(k, v), today: () => day.value });
  return { prefs, day, stats };
}

test("counts stay on this computer, in one setting, from the day counting began", () => {
  const { prefs, stats } = store("2026-12-08");
  stats.bump("looked_up");
  stats.bump("looked_up");
  stats.bump("found_crossref");
  assert.deepEqual(stats.counts(), { since: "2026-12-08", n: { looked_up: 2, found_crossref: 1 } });
  assert.deepEqual([...prefs.keys()], [S.PREF.counts]);
});

test("a name that isn't lowercase words is ignored, and a broken setting starts again", () => {
  const { prefs, stats } = store("2026-12-08");
  stats.bump("Looked Up");
  stats.bump("x");
  stats.bump("a-b");
  assert.deepEqual(stats.counts().n, {});
  prefs.set(S.PREF.counts, "{not json");
  stats.bump("found");
  assert.deepEqual(stats.counts().n, { found: 1 });
});

test("a share holds only what is new since the last one, so shares can be added up without an ID", () => {
  const { day, stats } = store("2026-12-01");
  stats.bump("looked_up", 5);
  stats.bump("found", 4);
  day.value = "2026-12-08";
  assert.deepEqual(stats.sinceShare(), { from: "2026-12-01", to: "2026-12-08", n: { looked_up: 5, found: 4 } });
  stats.markShared();
  assert.deepEqual(stats.sinceShare().n, {});
  stats.bump("looked_up", 2);
  stats.bump("not_found");
  day.value = "2026-12-15";
  assert.deepEqual(stats.sinceShare(), { from: "2026-12-08", to: "2026-12-15", n: { looked_up: 2, not_found: 1 } });
  stats.reset();
  assert.deepEqual(stats.counts(), { since: "2026-12-15", n: {} });
  assert.deepEqual(stats.sinceShare(), { from: "2026-12-15", to: "2026-12-15", n: {} });
});

test("the share page gets everything after '#', which the browser never sends; settings only as yes or no", () => {
  const url = S.shareURL({
    v: "1.1.0",
    zotero: "10.0.3",
    os: "mac",
    from: "2026-12-01",
    to: "2026-12-08",
    key: true,
    email: false,
    n: { looked_up: 5, found_crossref: 3, "Bad Name": 9 },
  });
  const [page, fragment] = url.split("#");
  assert.equal(page, "https://zoteroplugins.org/source-finder/share");
  assert.equal(
    fragment,
    "v=1.1.0&zotero=10.0.3&os=mac&from=2026-12-01&to=2026-12-08&key=1&email=0&found_crossref=3&looked_up=5",
  );
});

test("Report a miss: a GitHub issue filled in with the reference, what was searched and the versions", () => {
  const text = `Smith J. ${"A very long title ".repeat(120)}. Journal. 2020.`;
  const url = new URL(
    S.reportURL({ text, outcome: "Not found in Crossref, OpenAlex or Semantic Scholar.", missed: "OpenAlex was busy", v: "1.1.0", zotero: "10.0.3", os: "mac" }),
  );
  assert.equal(url.origin + url.pathname, "https://github.com/iliasbeshimov/zotero-source-finder/issues/new");
  assert.equal(url.searchParams.get("template"), "missed-reference.md");
  assert.equal(url.searchParams.get("labels"), "missed reference");
  assert.equal(url.searchParams.get("title"), `Missed: ${text.slice(0, 80)}…`);
  const body = url.searchParams.get("body");
  assert.match(body, /^\*\*The reference, as selected in the PDF:\*\*\n\n> Smith J\. A very long title/);
  assert.ok(body.includes(`${text.slice(0, 1500)}…`) && !body.includes(text.slice(0, 1501)));
  assert.match(body, /Not found in Crossref, OpenAlex or Semantic Scholar\. Not searched: OpenAlex was busy\./);
  assert.match(body, /Source Finder 1\.1\.0 · Zotero 10\.0\.3/);
  assert.ok(!body.includes("mac"), "the operating system isn't needed in a public issue");
  assert.ok(url.toString().length < 8000, "short enough for GitHub");
});

test("names for counts: services as lowercase words", () => {
  assert.equal(S.slug("Semantic Scholar"), "semantic_scholar");
  assert.equal(S.slug("OpenAlex"), "openalex");
  assert.equal(S.slug(""), "other");
});
