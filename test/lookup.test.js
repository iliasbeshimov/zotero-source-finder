// Mapping records from Crossref and OpenAlex to works.
const test = require("node:test");
const assert = require("node:assert/strict");
const { fromOpenAlex } = require("../content/lookup.js");

test("OpenAlex names: two words or more, never an institution, given names kept", () => {
  const names = ["Sepp Hochreiter", "Yoshua", "Fakultit F/jr Informatik", "Yoshua Bengio", "Paolo Frasconi", "Department of Computer Science"];
  const w = fromOpenAlex({ title: "Gradient Flow in Recurrent Nets", authorships: names.map((n) => ({ author: { display_name: n } })) });
  assert.deepEqual(w.authors, [
    { family: "Hochreiter", given: "Sepp" },
    { family: "Bengio", given: "Yoshua" },
    { family: "Frasconi", given: "Paolo" },
  ]);
});

// A fake network and clock: `answer(url, options)` gives each response ({ status, json, text, headers }); time moves
// only when the lookup waits or a request takes its 100 ms.
const { createLookup, fromOpenLibrary, arxivEntries } = require("../content/lookup.js");
function fakeNet(answer, settings = {}) {
  let t = 1_000_000;
  const calls = [];
  const logged = [];
  const lookup = createLookup({
    prefs: () => ({ mailto: settings.mailto || "", openAlexKey: settings.key || "", keenable: !!settings.keenable, keenableKey: settings.keenableKey || "" }),
    now: () => t,
    log: (m) => logged.push(m),
    delay: async (ms) => {
      t += ms;
    },
    request: async (url, options = {}) => {
      calls.push({ url, at: t, headers: options.headers || {}, body: options.body ?? null, method: options.method || "GET" });
      t += 100;
      const r = (await answer(url, options)) || { status: 200, json: {} };
      const headers = Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
      return { ...r, header: (n) => headers[n.toLowerCase()] ?? null };
    },
  });
  return { lookup, calls, logged, clock: () => t };
}
const REF = "[5] Smith J, Jones K. A study of widgets in the wild. Journal of Widgets. 2019;12(3):45-67.";
const crossrefSearch = (url) => url.startsWith("https://api.crossref.org/works?");
const openAlexSearch = (url) => url.startsWith("https://api.openalex.org/works?");
const s2 = (url) => url.startsWith("https://api.semanticscholar.org/");
const europePMC = (url) => url.startsWith("https://www.ebi.ac.uk/europepmc/");
const nothing = (url) =>
  crossrefSearch(url)
    ? { status: 200, json: { message: { items: [] } } }
    : s2(url)
      ? { status: 404, json: { error: "Title match not found" } }
      : europePMC(url)
        ? { status: 200, json: { hitCount: 0, resultList: { result: [] } } }
        : { status: 200, json: { results: [], docs: [] } };
const widget = { DOI: "10.1234/widgets", title: ["A study of widgets in the wild"], author: [{ family: "Smith", given: "J" }], issued: { "date-parts": [[2019]] }, type: "journal-article" };

test("a refused service is never 'not found': the result names it", async () => {
  const { lookup } = fakeNet((url) => (crossrefSearch(url) ? { status: 403 } : nothing(url)));
  const r = await lookup.resolve(REF);
  assert.equal(r.status, "not-found");
  assert.deepEqual(r.checked, ["Europe PMC", "OpenAlex", "Semantic Scholar"]);
  assert.deepEqual(r.skipped.map((k) => [k.service, k.why]), [["Crossref", "limited"]]);
});

test("when every source refuses, nothing was searched", async () => {
  const { lookup, calls } = fakeNet(() => ({ status: 429 }));
  const r = await lookup.resolve(REF);
  assert.equal(r.status, "unchecked");
  assert.deepEqual(r.services, ["Crossref", "Europe PMC", "OpenAlex", "Semantic Scholar"]);
  assert.deepEqual(r.limited, ["Crossref", "Europe PMC", "OpenAlex", "Semantic Scholar"]);
  assert.equal(calls.filter((c) => crossrefSearch(c.url)).length, 4, "Crossref: one retry, then once more after its while");
  assert.equal(calls.filter((c) => openAlexSearch(c.url)).length, 1, "OpenAlex: no retry, it is skipped instead");
});

test("no answer is reported as such, not as a refusal", async () => {
  const { lookup } = fakeNet((url) => (crossrefSearch(url) ? { status: 503 } : nothing(url)));
  const r = await lookup.resolve(REF);
  assert.equal(r.status, "not-found");
  assert.deepEqual(r.skipped.map((k) => [k.service, k.why]), [["Crossref", "down"]]);
});

test("an answer of 'no such DOI' is not a failure", async () => {
  const { lookup } = fakeNet((url) => (url.includes("10.1234") ? { status: 404 } : nothing(url)));
  const r = await lookup.resolve(`${REF} doi:10.1234/nothing-here`);
  assert.equal(r.status, "not-found");
  assert.deepEqual(r.skipped, []);
});

test("Crossref searches are spaced to its limits: 1 a second without a contact email, 3 with one", async () => {
  for (const [mailto, gap] of [["", 1050], ["someone@example.org", 350]]) {
    const { lookup, calls } = fakeNet(nothing, { mailto });
    for (let i = 0; i < 3; i++) await lookup.resolve(`[${i}] Author A. Title number ${i} about widgets. Journal. 2019.`);
    const at = calls.filter((c) => crossrefSearch(c.url)).map((c) => c.at);
    assert.equal(at.length, 3);
    for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= gap, `${mailto || "no address"}: ${at[i] - at[i - 1]} ms between searches`);
  }
});

test("the contact email goes to Crossref but never into the log", async () => {
  const { lookup, calls, logged } = fakeNet(nothing, { mailto: "someone@example.org" });
  await lookup.resolve(REF);
  assert.ok(calls.some((c) => crossrefSearch(c.url) && c.url.includes("mailto=someone%40example.org")));
  assert.ok(!calls.some((c) => !c.url.startsWith("https://api.crossref.org/") && c.url.includes("example.org")), "only Crossref gets it");
  assert.ok(logged.length && !logged.some((m) => m.includes("someone")));
});

test("OpenAlex is searched while Crossref offers only something close", async () => {
  const close = { ...widget, DOI: "10.1234/other", title: ["Widgets in the wild: a study"] };
  const { lookup } = fakeNet((url) =>
    crossrefSearch(url)
      ? { status: 200, json: { message: { items: [close] } } }
      : openAlexSearch(url)
        ? { status: 200, json: { results: [{ doi: "https://doi.org/10.1234/widgets", title: "A study of widgets in the wild", authorships: [{ author: { display_name: "John Smith" } }], publication_year: 2019 }] } }
        : nothing(url),
  );
  const r = await lookup.resolve(REF);
  assert.equal(r.status, "found");
  assert.equal(r.work.doi, "10.1234/widgets");
  assert.equal(r.work.source, "OpenAlex");
});

test("OpenAlex busy: its searches are skipped for a while, not waited for; free DOI lookups still go", async () => {
  const busy = { status: 429, json: { error: "Rate limit exceeded", message: "Anonymous search is temporarily rate-limited while the search cluster is under elevated load. Please retry in 32s, or use a free API key for uninterrupted access.", retryAfter: 32 } };
  const { lookup, calls } = fakeNet((url) => (openAlexSearch(url) ? busy : url.includes("/works/doi:") ? { status: 404 } : nothing(url)));
  const first = await lookup.resolve(REF);
  assert.deepEqual(first.skipped.map((k) => [k.service, k.why]), [["OpenAlex", "busy"]]);
  const second = await lookup.resolve(`${REF.replace("widgets", "gadgets")} doi:10.9999/x`);
  assert.equal(calls.filter((c) => openAlexSearch(c.url)).length, 1, "the second reference didn't ask again");
  assert.ok(calls.some((c) => c.url.includes("/works/doi:10.9999")), "a DOI lookup is free, so it still goes");
  assert.deepEqual(second.skipped.map((k) => [k.service, k.why]), [["OpenAlex", "busy"]]);
});

test("OpenAlex's daily allowance used up: skipped until it resets", async () => {
  const spent = { status: 429, json: { error: "Rate limit exceeded", message: "Daily budget exceeded." }, headers: { "x-ratelimit-remaining-usd": "0", "x-ratelimit-limit-usd": "0.1", "x-ratelimit-reset": "3600" } };
  const { lookup, clock } = fakeNet((url) => (openAlexSearch(url) ? spent : nothing(url)));
  const r = await lookup.resolve(REF);
  const k = r.skipped.find((x) => x.service === "OpenAlex");
  assert.equal(k.why, "daily");
  assert.ok(k.until > clock() + 3000 * 1000 && k.until <= clock() + 3600 * 1000);
  assert.equal(lookup.status().openAlexUsage.remaining, 0);
});

test("the OpenAlex key goes in a header, never the address; a key not yet active falls back to none", async () => {
  const { lookup, calls } = fakeNet(
    (url, o) => (url.startsWith("https://api.openalex.org/") && o.headers.Authorization ? { status: 403, json: { error: "key_not_activated" } } : nothing(url)),
    { key: "secret-key-123" },
  );
  const r = await lookup.resolve(REF);
  const oa = calls.filter((c) => openAlexSearch(c.url));
  assert.equal(oa.length, 2);
  assert.equal(oa[0].headers.Authorization, "Bearer secret-key-123");
  assert.equal(oa[1].headers.Authorization, undefined);
  assert.ok(!calls.some((c) => c.url.includes("secret-key-123") || c.url.includes("api_key")));
  assert.ok(r.checked.includes("OpenAlex"));
  assert.equal(lookup.status().keyTrouble, "inactive");
  // For a while, the key isn't tried again.
  await lookup.resolve(REF.replace("widgets", "gadgets"));
  assert.equal(calls.filter((c) => openAlexSearch(c.url)).length, 3);
});

test("a book: Open Library, only for what reads like one", async () => {
  const doc = { key: "/works/OL17803899W", title: "Deep Learning", author_name: ["Ian Goodfellow", "Yoshua Bengio", "Aaron Courville"], first_publish_year: 2016, isbn: ["0262035618", "9780262035613"], publisher: ["MIT Press"], ebook_access: "no_ebook" };
  const { lookup, calls } = fakeNet((url) => (url.startsWith("https://openlibrary.org/") ? { status: 200, json: { docs: [doc] } } : nothing(url)));
  const r = await lookup.resolve("Goodfellow, I., Bengio, Y., & Courville, A. (2016). Deep learning. Cambridge, MA: MIT Press.");
  const ol = calls.find((c) => c.url.startsWith("https://openlibrary.org/"));
  assert.ok(ol && ol.url.includes("title=Deep%20learning") && ol.url.includes("author=Goodfellow"));
  const w = (r.work || r.candidates?.[0]?.work);
  assert.equal(w.source, "Open Library");
  assert.equal(w.isbn, "9780262035613");
  await lookup.resolve(REF);
  assert.equal(calls.filter((c) => c.url.startsWith("https://openlibrary.org/")).length, 1, "an article: not asked");
});

test("Open Library records: the ISBN-13 first, how it can be read", () => {
  const w = fromOpenLibrary({ key: "/works/OL1W", title: "Distinction", subtitle: "A Social Critique of the Judgement of Taste", author_name: ["Pierre Bourdieu"], isbn: ["0674212770", "9780674212770"], ebook_access: "borrowable" });
  assert.equal(w.title, "Distinction: A Social Critique of the Judgement of Taste");
  assert.deepEqual([w.isbn, w.ebook, w.type, w.doi], ["9780674212770", "borrowable", "book", null]);
});

const ATOM = `<feed><entry><id>http://arxiv.org/abs/1512.03385v1</id><title>Deep Residual Learning for Image
  Recognition</title><author><name>Kaiming He</name></author><author><name>Jian Sun</name></author></entry></feed>`;

test("arXiv's answer read: id without its version, title on one line", () => {
  assert.deepEqual(arxivEntries(ATOM), [{ id: "1512.03385", title: "Deep Residual Learning for Image Recognition", authors: ["Kaiming He", "Jian Sun"] }]);
});

test("a free preprint: Semantic Scholar names it, or arXiv has the same title by the same first author", async () => {
  const work = { doi: "10.1109/cvpr.2016.90", title: "Deep Residual Learning for Image Recognition", authors: [{ family: "He" }] };
  const named = fakeNet((url) => (s2(url) ? { status: 200, json: { externalIds: { ArXiv: "1512.03385", DOI: "10.1109/CVPR.2016.90" } } } : null));
  assert.deepEqual([(await named.lookup.preprintOf(work)).arxiv, (await named.lookup.preprintOf(work)).via], ["1512.03385", "Semantic Scholar"]);
  const searched = fakeNet((url) => (s2(url) ? { status: 429 } : url.startsWith("https://export.arxiv.org/") ? { status: 200, text: ATOM } : null));
  const p = await searched.lookup.preprintOf(work);
  assert.deepEqual([p.arxiv, p.via, p.checked], ["1512.03385", "arXiv", ["arXiv"]]);
  assert.deepEqual(p.skipped.map((k) => [k.service, k.why]), [["Semantic Scholar", "busy"]]);
  const other = await searched.lookup.preprintOf({ ...work, doi: null, authors: [{ family: "Smith" }] });
  assert.equal(other.arxiv, null, "another first author: not the same paper");
});

// ---------- identifiers the reference points to, and the publisher's deposited list

test("Crossref turning a search away for a short while is waited out, not skipped", async () => {
  let n = 0;
  const { lookup, clock } = fakeNet((url) => {
    if (crossrefSearch(url)) return ++n <= 2 ? { status: 429 } : { status: 200, json: { message: { items: [widget] } } };
    return nothing(url);
  });
  const t0 = clock();
  const r = await lookup.resolve(REF);
  assert.equal(r.status, "found");
  assert.equal(r.work.doi, "10.1234/widgets");
  assert.ok(clock() - t0 >= 20_000, "waited for the refusal to pass");
});

test("a DOI from the publisher's deposited list counts as printed, and says so", async () => {
  const deposited = { message: { reference: [{ key: "r1", DOI: "10.1/other" }, { key: "r2", DOI: "10.1/x" }, { key: "r3", DOI: "10.1/y" }, { key: "r4", DOI: "10.1/z" }, { key: "r5", DOI: "10.1234/widgets", author: "Smith", year: "2019" }] } };
  const { lookup, calls } = fakeNet((url) => {
    if (url.startsWith("https://api.crossref.org/works/10.9999")) return { status: 200, json: deposited };
    if (url.startsWith("https://api.crossref.org/works/10.1234")) return { status: 200, json: { message: widget } };
    return nothing(url);
  });
  const r = await lookup.resolve(REF, { citingDOI: "10.9999/citing" });
  assert.equal(r.status, "found");
  assert.equal(r.via, "publisher's list");
  assert.equal(calls.filter((c) => crossrefSearch(c.url)).length, 0, "no search needed");
  await lookup.resolve(REF, { citingDOI: "10.9999/citing" });
  assert.equal(calls.filter((c) => c.url.includes("/works/10.9999")).length, 1, "the list is asked for once per paper");
});

test("a deposited DOI whose record is another work is not taken", async () => {
  const deposited = { message: { reference: [{}, {}, {}, {}, { DOI: "10.1/elsewhere", author: "Smith", year: "2019" }] } };
  const other = { DOI: "10.1/elsewhere", title: ["Gardening under glass"], author: [{ family: "Smith" }], issued: { "date-parts": [[2019]] }, type: "journal-article" };
  const { lookup } = fakeNet((url) => {
    if (url.startsWith("https://api.crossref.org/works/10.9999")) return { status: 200, json: deposited };
    if (url.startsWith("https://api.crossref.org/works/10.1%2Felsewhere") || url.startsWith("https://api.crossref.org/works/10.1/elsewhere")) return { status: 200, json: { message: other } };
    return nothing(url);
  });
  const r = await lookup.resolve(REF, { citingDOI: "10.9999/citing" });
  assert.notEqual(r.status, "found");
});

test("a linked PubMed ID: its record at Europe PMC", async () => {
  const hit = { pmid: "4179068", title: "A study of widgets in the wild.", authorString: "Smith J, Jones K.", pubYear: "2019", journalTitle: "J Widgets" };
  const { lookup } = fakeNet((url) => (europePMC(url) && url.includes("EXT_ID%3A4179068") ? { status: 200, json: { resultList: { result: [hit] } } } : nothing(url)));
  const r = await lookup.resolve(REF, { hints: { pmids: ["4179068"] } });
  assert.equal(r.status, "found");
  assert.equal(r.work.pmid, "4179068");
  assert.equal(r.via, "PubMed ID");
});

test("a title with a letter lost from the PDF's text: Europe PMC again, each word allowed one wrong letter", async () => {
  const ref = "13. Pakos EE, Fotopoulos AD, Ioannidis JP. 18F-FDG PET for evaluation of bone marrow infltration in staging of lymphoma: a meta-analysis. J Nucl Med. 2005;46:958-63.";
  const hit = { pmid: "15937306", title: "18F-FDG PET for evaluation of bone marrow infiltration in staging of lymphoma: a meta-analysis.", authorString: "Pakos EE, Fotopoulos AD, Ioannidis JP.", pubYear: "2005", journalTitle: "J Nucl Med" };
  const { lookup, calls } = fakeNet((url) => (europePMC(url) && decodeURIComponent(url).includes("infltration~1") ? { status: 200, json: { resultList: { result: [hit] } } } : nothing(url)));
  const r = await lookup.resolve(ref);
  assert.equal(r.status, "found");
  assert.equal(r.work.pmid, "15937306");
  assert.equal(calls.filter((c) => europePMC(c.url)).length, 3, "the phrase, every word, every word with a letter to spare");
});

test("Europe PMC records: authors with their initials last, a body kept whole", () => {
  const { fromEuropePMC } = require("../content/lookup.js");
  const w = fromEuropePMC({ title: "X.", doi: "10.1/X", pmid: "1", pubYear: "2017", authorString: "Gambarini G, Di Nardo D, Cancer Genome Atlas Research Network." });
  assert.equal(w.title, "X");
  assert.equal(w.doi, "10.1/x");
  assert.deepEqual(w.authors.map((a) => a.family), ["Gambarini", "Di Nardo", "Cancer Genome Atlas Research Network"]);
  assert.equal(w.authors[2].org, true);
});

test("no list deposited with Crossref: Semantic Scholar's list of the paper, paired by fit alone", async () => {
  const { fromS2Reference } = require("../content/lookup.js");
  const entry = fromS2Reference({ title: "A study of widgets in the wild", year: 2019, authors: [{ name: "Jane Smith" }, { name: "K Jones" }], externalIds: { DOI: "10.1234/WIDGETS" } });
  assert.equal(entry.DOI, "10.1234/widgets");
  assert.equal(entry.author, "Smith");
  assert.equal(entry["article-title"], "A study of widgets in the wild");
  const s2List = (url) => url.startsWith("https://api.semanticscholar.org/graph/v1/paper/DOI:10.9999%2Fbare/references");
  const { lookup, calls } = fakeNet((url) => {
    if (url.startsWith("https://api.crossref.org/works/10.9999")) return { status: 200, json: { message: { DOI: "10.9999/bare" } } };
    if (s2List(url))
      return {
        status: 200,
        json: { data: [{ citedPaper: { title: "Gadgets and their keepers", year: 2020, authors: [{ name: "B Roe" }], externalIds: { DOI: "10.1/gadgets" } } }, { citedPaper: { title: "A study of widgets in the wild", year: 2019, authors: [{ name: "Jane Smith" }], externalIds: { DOI: "10.1234/widgets" } } }] },
      };
    if (url.startsWith("https://api.crossref.org/works/10.1234%2Fwidgets") || url.startsWith("https://api.crossref.org/works/10.1234/widgets")) return { status: 200, json: { message: widget } };
    return nothing(url);
  });
  // Number 1 in the paper, second in Semantic Scholar's list: its place there says nothing, its fit does.
  const r = await lookup.resolve("1. Smith J, Jones K. A study of widgets in the wild. Journal of Widgets. 2019;12(3):45-67.", { citingDOI: "10.9999/bare", hints: { index: 1 } });
  assert.equal(r.status, "found");
  assert.equal(r.work.doi, "10.1234/widgets");
  assert.equal(r.via, "Semantic Scholar's list");
  // Asked once per paper.
  await lookup.resolve("2. Roe B. Gadgets and their keepers. 2020.", { citingDOI: "10.9999/bare", hints: { index: 2 } });
  assert.equal(calls.filter((c) => s2List(c.url)).length, 1);
});

test("no list with Crossref or Semantic Scholar: OpenAlex's, from the works its record cites, 50 to a request", async () => {
  const { fromOpenAlexReference } = require("../content/lookup.js");
  const e = fromOpenAlexReference({ doi: "https://doi.org/10.1234/WIDGETS", title: "A study of widgets in the wild", publication_year: 2019, authorships: [{ author: { display_name: "Jane Smith" } }] });
  assert.deepEqual([e.DOI, e.author, e.year, e["article-title"]], ["10.1234/widgets", "Smith", "2019", "A study of widgets in the wild"]);
  const ids = Array.from({ length: 60 }, (_, k) => `https://openalex.org/W${100 + k}`);
  const oaRecord = (url) => url.startsWith("https://api.openalex.org/works/doi:10.9999%2Foa?select=id,referenced_works");
  const oaBatch = (url) => url.startsWith("https://api.openalex.org/works?filter=openalex_id:");
  const { lookup, calls } = fakeNet((url) => {
    if (url.startsWith("https://api.crossref.org/works/10.9999")) return { status: 200, json: { message: { DOI: "10.9999/oa" } } };
    if (url.startsWith("https://api.semanticscholar.org/graph/v1/paper/DOI:10.9999%2Foa/references")) return { status: 404, json: {} };
    if (oaRecord(url)) return { status: 200, json: { id: "https://openalex.org/W1", referenced_works: ids } };
    if (oaBatch(url))
      return url.includes("W100|")
        ? { status: 200, json: { results: [{ id: "https://openalex.org/W100", doi: "https://doi.org/10.1234/widgets", title: "A study of widgets in the wild", publication_year: 2019, authorships: [{ author: { display_name: "Jane Smith" } }] }] } }
        : { status: 200, json: { results: [] } };
    if (url.startsWith("https://api.crossref.org/works/10.1234%2Fwidgets")) return { status: 200, json: { message: widget } };
    return nothing(url);
  });
  const r = await lookup.resolve("1. Smith J, Jones K. A study of widgets in the wild. Journal of Widgets. 2019;12(3):45-67.", { citingDOI: "10.9999/oa", hints: { index: 1 } });
  assert.equal(r.status, "found");
  assert.equal(r.work.doi, "10.1234/widgets");
  assert.equal(r.via, "OpenAlex's list");
  // Its 60 works in two requests, and the list asked for once per paper.
  await lookup.resolve("2. Roe B. Gadgets and their keepers. 2020.", { citingDOI: "10.9999/oa", hints: { index: 2 } });
  assert.equal(calls.filter((c) => oaRecord(c.url)).length, 1);
  assert.equal(calls.filter((c) => oaBatch(c.url)).length, 2);
});

test("OpenAlex refusing part of its list: no list (half of one would pair wrongly), asked again next time", async () => {
  let refuse = true;
  const { lookup } = fakeNet((url) => {
    if (url.startsWith("https://api.openalex.org/works/doi:10.9999%2Foa")) return { status: 200, json: { referenced_works: ["https://openalex.org/W5"] } };
    if (url.startsWith("https://api.openalex.org/works?filter=openalex_id:"))
      return refuse ? { status: 429, json: { message: "daily budget" }, headers: { "x-ratelimit-remaining-usd": "0" } } : { status: 200, json: { results: [{ id: "W5", title: "Five", publication_year: 2001 }] } };
    return nothing(url);
  });
  assert.deepEqual(await lookup.openAlexReferences("10.9999/oa"), []);
  refuse = false;
  // Refused for the day: still none until the allowance is back.
  assert.deepEqual(await lookup.openAlexReferences("10.9999/oa"), []);
});

test("a paper with no DOI in Zotero: Crossref's DOI for its very title, first author and year, only when one fits", async () => {
  const items = [
    { DOI: "10.5/review", title: ["Widgets revisited at last"], author: [{ family: "Smith" }], issued: { "date-parts": [[2021]] }, type: "peer-review" },
    { DOI: "10.5/main", title: ["Widgets revisited at last"], subtitle: ["A second look"], author: [{ family: "Smith", given: "J" }], issued: { "date-parts": [[2021]] }, type: "journal-article" },
    { DOI: "10.5/other", title: ["Widgets revisited at last"], author: [{ family: "Doe" }], issued: { "date-parts": [[2021]] }, type: "journal-article" },
  ];
  const { lookup, calls } = fakeNet((url) => (crossrefSearch(url) ? { status: 200, json: { message: { items } } } : nothing(url)));
  assert.equal(await lookup.doiByTitle({ title: "Widgets Revisited at Last: A Second Look", author: "Smith", year: 2022 }), "10.5/main");
  assert.equal(await lookup.doiByTitle({ title: "Widgets revisited at last", author: "Smith", year: 2021 }), "10.5/main");
  // Asked once for the same paper.
  await lookup.doiByTitle({ title: "Widgets revisited at last", author: "Smith", year: 2021 });
  assert.equal(calls.filter((c) => crossrefSearch(c.url)).length, 2);
  assert.equal(await lookup.doiByTitle({ title: "Widgets revisited at last", author: "Smith", year: 2015 }), null);
  assert.equal(await lookup.doiByTitle({ title: "Widgets revisited at last", author: "Brown", year: 2021 }), null);
  assert.equal(await lookup.doiByTitle({ title: "Widgets at last", author: "Smith", year: 2021 }), null);
  // A preprint and its published version, same title, author and year: the one the Zotero item is.
  const both = [items[1], { ...items[1], DOI: "10.31234/osf.io/pre", type: "posted-content" }];
  const pair = fakeNet((url) => (crossrefSearch(url) ? { status: 200, json: { message: { items: both } } } : nothing(url)));
  assert.equal(await pair.lookup.doiByTitle({ title: "Widgets revisited at last", author: "Smith", year: 2021 }), "10.5/main");
  assert.equal(await pair.lookup.doiByTitle({ title: "Widgets revisited at last", author: "Smith", year: 2021, preprint: true }), "10.31234/osf.io/pre");
  const twice = fakeNet((url) => (crossrefSearch(url) ? { status: 200, json: { message: { items: [items[1], { ...items[1], DOI: "10.5/copy" }] } } } : nothing(url)));
  assert.equal(await twice.lookup.doiByTitle({ title: "Widgets revisited at last", author: "Smith", year: 2021 }), null);
});

test("a reference of a paper with no DOI in Zotero: the paper's list, by the DOI its title gives", async () => {
  const paper = { DOI: "10.7777/paper", title: ["On the keeping of widgets"], author: [{ family: "Roe" }], issued: { "date-parts": [[2023]] }, type: "journal-article" };
  const { lookup } = fakeNet((url) => {
    if (crossrefSearch(url) && url.includes("keeping")) return { status: 200, json: { message: { items: [paper] } } };
    if (url.startsWith("https://api.crossref.org/works/10.7777%2Fpaper")) return { status: 200, json: { message: { ...paper, reference: [{ key: "r1", DOI: "10.1234/widgets", author: "Smith", year: "2019", "article-title": "A study of widgets in the wild" }] } } };
    if (url.startsWith("https://api.crossref.org/works/10.1234%2Fwidgets")) return { status: 200, json: { message: widget } };
    return nothing(url);
  });
  const r = await lookup.resolve("1. Smith J. A study of widgets in the wild. 2019.", { hints: { index: 1 }, citing: { title: "On the keeping of widgets", author: "Roe", year: 2023 } });
  assert.equal(r.status, "found");
  assert.equal(r.via, "publisher's list");
});

test("a reference whose list entry has no DOI: searched by the list's title too, spelt without the PDF's glued words", async () => {
  const pubmed = { id: "27281838", source: "MED", pmid: "27281838", title: "Diagnosis and Management of Ovarian Cancer.", authorString: "Doubeni CA, Doubeni AR, Myers AE.", pubYear: "2016", journalTitle: "Am Fam Physician" };
  const asked = [];
  const { lookup } = fakeNet((url) => {
    if (url.startsWith("https://api.crossref.org/works/10.8888")) return { status: 200, json: { message: { DOI: "10.8888/p", reference: [{ key: "r1", author: "CA Doubeni", year: "2016", unstructured: "Doubeni, C. A., Doubeni, A. R. & Myers, A. E. Diagnosis and management of ovarian cancer. Am. Fam. physician 93, 937–944 (2016)." }] } } };
    if (europePMC(url)) {
      const q = decodeURIComponent(url.split("query=")[1]);
      asked.push(q);
      return { status: 200, json: { resultList: { result: q.includes("management of ovarian") ? [pubmed] : [] } } };
    }
    return nothing(url);
  });
  const r = await lookup.resolve("2. Doubeni, C. A., Doubeni, A. R. & Myers, A. E. Diagnosis and management ofovarian cancer. Am. Fam. physician 93, 937–944 (2016).", { citingDOI: "10.8888/p", hints: { index: 2 } });
  assert.equal(r.status, "found");
  assert.equal(r.work.pmid, "27281838");
  assert.ok(asked.some((q) => q.includes("ofovarian")), "the printed title first");
});

// ---------- Keenable, the web as a last resort (off unless turned on)

const BOOK_REF = "29. Cullity, B.D. Elements of X-ray Diffraction, 2nd ed.; Addison-Wesley Publishing Company: Reading, MA, USA, 1978; pp. 99–106, 128.";
const keenable = (url) => url.startsWith("https://api.keenable.ai/");
const openLibrary = (url) => url.startsWith("https://openlibrary.org/");
// The web knows the book by its ISBN (a library catalogue's page); Open Library's search by title finds nothing.
const webNet = (url) =>
  keenable(url)
    ? { status: 200, json: { results: [{ url: "https://catalog.example.edu/record/1", title: "Elements of x-ray diffraction / B. D. Cullity", snippet: "ISBN 0-201-01174-3. Addison-Wesley, 1978." }] } }
    : openLibrary(url) && url.includes("isbn=0201011743")
      ? { status: 200, json: { docs: [{ key: "/works/OL1W", title: "Elements of X-ray diffraction", author_name: ["B. D. Cullity"], first_publish_year: 1956, publish_year: [1956, 1978, 2001], isbn: ["9780201011746"] }] } }
      : nothing(url);

test("Keenable is never asked unless the reader turned it on", async () => {
  const { lookup, calls } = fakeNet(webNet);
  const r = await lookup.resolve(BOOK_REF);
  assert.notEqual(r.status, "found");
  assert.equal(calls.filter((c) => keenable(c.url)).length, 0);
});

test("turned on: an ISBN the web names leads to the book's record, judged like any other (its 1978 edition)", async () => {
  const { lookup, calls } = fakeNet(webNet, { keenable: true });
  const r = await lookup.resolve(BOOK_REF);
  assert.equal(r.status, "found");
  assert.equal(r.work.source, "Open Library");
  assert.equal(r.work.isbn, "0201011743", "the edition the page named");
  const k = calls.find((c) => keenable(c.url));
  assert.equal(k.method, "POST");
  assert.equal(k.url, "https://api.keenable.ai/v1/search/public", "keyless without a key");
  assert.equal(k.headers["X-Keenable-Title"], "Source Finder for Zotero");
  assert.ok(!JSON.parse(k.body).query.includes("http"), "no web addresses in the search");
});

test("with a key: Keenable's own search, the key in a header", async () => {
  const { calls, lookup } = fakeNet(webNet, { keenable: true, keenableKey: "kn-test" });
  await lookup.resolve(BOOK_REF);
  const k = calls.find((c) => keenable(c.url));
  assert.equal(k.url, "https://api.keenable.ai/v1/search");
  assert.equal(k.headers["X-API-Key"], "kn-test");
  assert.ok(!k.url.includes("kn-test"));
});

test("a page's identifier is only a lead: a record that doesn't fit the reference is not taken", async () => {
  const wrong = (url) =>
    openLibrary(url) && url.includes("isbn=")
      ? { status: 200, json: { docs: [{ key: "/works/OL2W", title: "Modern X-ray Diffraction", author_name: ["Jane Roe"], first_publish_year: 2010, isbn: ["9780201011746"] }] } }
      : webNet(url);
  const { lookup } = fakeNet(wrong, { keenable: true });
  const r = await lookup.resolve(BOOK_REF);
  assert.notEqual(r.status, "found");
});

test("Keenable's hour used up: skipped and named, never 'not found' for that reason alone", async () => {
  const { lookup, calls } = fakeNet((url) => (keenable(url) ? { status: 429, headers: { "Retry-After": "120" } } : nothing(url)), { keenable: true });
  const r = await lookup.resolve(BOOK_REF);
  assert.ok(r.skipped.some((k) => k.service === "Keenable" && k.why === "busy"));
  await lookup.resolve(BOOK_REF);
  assert.equal(calls.filter((c) => keenable(c.url)).length, 1, "not asked again while it refuses");
});

test("Open Library: every edition's year, so a reference citing its 2nd edition fits", () => {
  const w = fromOpenLibrary({ key: "/works/OL1W", title: "Elements of X-ray diffraction", author_name: ["B. D. Cullity"], first_publish_year: 1956, publish_year: [2001, 1956, 1978, 1978] });
  assert.deepEqual(w.years, [1956, 1978, 2001]);
});
