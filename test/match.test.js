// node --test test/
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../content/match.js");

const opensim =
  "23. Delp SL, Anderson FC, Arnold AS, Loan P, Habib A, John CT, et al. OpenSim: open-source software to create and analyze dynamic simulations of movement. IEEE Trans Biomed Eng. 2007; 54(11):1940–50. https://doi.org/10.1109/TBME.2007.901024 PMID: 18018689.";
const opensimRecord = {
  doi: "10.1109/tbme.2007.901024",
  title: "OpenSim: Open-Source Software to Create and Analyze Dynamic Simulations of Movement",
  authors: [{ family: "Delp" }, { family: "Anderson" }],
  year: 2007,
  type: "journal-article",
  container: "IEEE Transactions on Biomedical Engineering",
};

test("DOI as printed, with its closing punctuation and the PMID after it", () => {
  assert.deepEqual(M.doiReadings(opensim), ["10.1109/tbme.2007.901024"]);
  assert.deepEqual(
    M.doiReadings("Annu Rev Biomed Eng. 2010; 12:401–33. https://doi.org/10.1146/annurev-bioeng-070909-105259 PMID: 20617942."),
    ["10.1146/annurev-bioeng-070909-105259"],
  );
});

test("a DOI's own brackets stay; a bracket around the DOI goes", () => {
  assert.deepEqual(M.doiReadings("J Biomech. 2003. https://doi.org/10.1016/s00219290(03)00010-1 PMID: 12742444."), [
    "10.1016/s00219290(03)00010-1",
  ]);
  assert.deepEqual(M.doiReadings("Some title (doi:10.1000/xyz123)."), ["10.1000/xyz123"]);
});

test("a DOI broken across lines: the mended reading first", () => {
  const r = M.doiReadings("Nat Commun. 2023. https://doi.org/10.1038/s41467- 023-41217-6 PMID: 1");
  assert.equal(r[0], "10.1038/s41467-023-41217-6");
  assert.ok(r.includes("10.1038/s41467-"));
});

test("a year after a DOI is not part of it", () => {
  assert.deepEqual(M.doiReadings("doi: 10.1000/abc. 2019; 12: 3"), ["10.1000/abc"]);
});

test("only the first DOI: a second belongs to a reference glued on", () => {
  assert.deepEqual(M.doiReadings("A. doi:10.1000/aaa. B. doi:10.2000/bbb"), ["10.1000/aaa"]);
});

test("a record's arXiv number: named, or from its arXiv DOI, without the version", () => {
  assert.equal(M.arxivOfDOI("10.48550/arXiv.1706.03762"), "1706.03762");
  assert.equal(M.arxivOfDOI("10.1038/nature14539"), null);
  assert.equal(M.arxivOf({ doi: "10.48550/arxiv.1512.03385" }), "1512.03385");
  assert.equal(M.arxivOf({ doi: "10.1109/cvpr.2016.90", arxiv: "1512.03385v1" }), "1512.03385");
  assert.equal(M.arxivOf({ doi: "10.1162/neco.1997.9.8.1735" }), null);
  assert.equal(M.arxivOf(null), null);
});

test("arXiv numbers", () => {
  assert.equal(M.arxivId("Vaswani A et al. Attention is all you need. arXiv:1706.03762v5, 2017."), "1706.03762");
  assert.equal(M.arxivId("https://arxiv.org/abs/2101.00001"), "2101.00001");
  assert.equal(M.arxivId("arXiv: hep-th/9901001"), "hep-th/9901001");
  assert.equal(M.arxivId("Bahdanau D, Cho K, Bengio Y. Neural machine translation by jointly learning to align and translate. CoRR, abs/1409.0473, 2014."), "1409.0473");
  assert.equal(M.arxivId("Proc. of CoRR workshops, 2014."), null);
  assert.equal(M.arxivId("no identifier here"), null);
});

test("printed labels are not part of the reference", () => {
  assert.equal(M.stripLabel("12. Valente G, Pitto L."), "Valente G, Pitto L.");
  assert.equal(M.stripLabel("[3] Smith J. A title."), "Smith J. A title.");
});

test("years outside DOIs and addresses", () => {
  assert.deepEqual(M.yearsIn("J Biomech. 2018; 73:108–18. https://doi.org/10.1016/j.jbiomech.2018.03.039"), [2018]);
  assert.deepEqual(M.yearsIn("doi:10.1016/j.jbiomech.2019.03.039"), []);
});

test("the printed DOI and the record's title words: strong", () => {
  const j = M.judge(opensim, opensimRecord);
  assert.equal(j.level, "strong");
  assert.equal(j.by, "doi");
});

test("a DOI glued on from the next reference does not win", () => {
  const glued =
    "Smith J. Gait in the elderly: a review. Gait Posture. 2010; 3:1–9. Jones K. Something else. https://doi.org/10.1109/TBME.2007.901024";
  const j = M.judge(glued, opensimRecord);
  assert.notEqual(j.level, "strong");
});

test("no DOI: the whole title, the first author and the year: strong", () => {
  const entry =
    "16. Delp SL, Anderson FC, Arnold AS. OpenSim: open-source software to create and analyze dynamic simulations of movement. IEEE Trans Biomed Eng. 2007;54:1940–50.";
  const j = M.judge(entry, { ...opensimRecord, doi: "10.9/other" });
  assert.equal(j.level, "strong");
  assert.equal(j.by, "title");
});

test("a word broken at a line end still matches the title", () => {
  const entry = "Delp SL. OpenSim: open-source soft- ware to create and analyze dynamic simu- lations of movement. 2007.";
  assert.equal(M.judge(entry, { ...opensimRecord, doi: null }).level, "strong");
});

test("a letter lost from the PDF's text ('fi' drawn as one glyph) still matches the title; a number or a short word never", () => {
  const entry = "13. Pakos EE, Fotopoulos AD, Ioannidis JP. 18F-FDG PET for evaluation of bone marrow infltration in staging of lymphoma: a meta-analysis. J Nucl Med. 2005;46:958-63.";
  const pakos = { title: "18F-FDG PET for evaluation of bone marrow infiltration in staging of lymphoma: a meta-analysis.", authors: [{ family: "Pakos" }], year: 2005 };
  assert.equal(M.judge(entry, pakos).level, "strong");
  assert.equal(M.judge(entry, { ...pakos, title: "18F-FDG PET for evaluation of bone marrow infiltration in staging of leukemia: a meta-analysis." }).level, "weak", "two words off is no longer the title");
  const n = (s) => M.normalize(s);
  assert.equal(M.nearlyInside(n("Smith J. Global burden of disease study 2017. Lancet. 2018."), n("Global burden of disease study 2019")), false);
  assert.equal(M.nearlyInside(n("Roe B. Wound healing in mice, part 1. 2010."), n("Wound healing in mice, part 2")), false);
  assert.equal(M.nearlyInside(n("Roe B. The role of tape in wound healing. 2010."), n("The role of type in wound healing")), false, "four letters: too short to forgive");
  assert.equal(M.nearlyInside(n("Roe B. Efficient synthesis of chiral amines. 2010."), n("Eficient synthesis of chiral amines")), true);
});

test("a review of a cited book is not the book (different author)", () => {
  const entry =
    "30. Zajac FE. Muscle and tendon: properties, models, scaling, and application to biomechanics and motor control. Crit Rev Biomed Eng. 1989; 17(4):359–411.";
  const review = {
    doi: "10.1/review",
    title: "Muscle and tendon: properties, models, scaling, and application to biomechanics and motor control",
    authors: [{ family: "Brown" }],
    year: 1990,
    type: "journal-article",
  };
  assert.notEqual(M.judge(entry, review).level, "strong");
  const real = { ...review, doi: "10.1/real", authors: [{ family: "Zajac" }], year: 1989 };
  assert.equal(M.judge(entry, real).level, "strong");
});

test("a chapter: the book that holds it is shown as such, never accepted", () => {
  const entry =
    "Doe A. Walking robots and their gaits. In: Roe B, editor. The Handbook of Legged Locomotion. Oxford: Oxford University Press; 2001. p. 1–20.";
  const book = { doi: "10.1/book", title: "The Handbook of Legged Locomotion", authors: [{ family: "Roe" }], year: 2001, type: "book" };
  const j = M.judge(entry, book);
  assert.equal(j.level, "weak");
  assert.equal(j.by, "the book it is in");
  const chapter = {
    doi: "10.1/ch",
    title: "Walking robots and their gaits",
    authors: [{ family: "Doe" }],
    year: 2001,
    type: "book-chapter",
  };
  assert.equal(M.judge(entry, chapter).level, "strong");
});

test("a year that disagrees by more than one keeps it from being strong", () => {
  const entry = "Delp SL. OpenSim: open-source software to create and analyze dynamic simulations of movement. 2015.";
  assert.equal(M.judge(entry, { ...opensimRecord, doi: null }).level, "weak");
});

test("a short title inside a reference is not enough", () => {
  const entry = "Smith J. Gait analysis. Philadelphia: Saunders; 1999.";
  const rec = { doi: "10.1/g", title: "Gait analysis", authors: [{ family: "Smith" }], year: 1999, type: "book" };
  assert.notEqual(M.judge(entry, rec).level, "strong");
});

test("figure and table records are never candidates", () => {
  assert.equal(M.judge(opensim, { ...opensimRecord, type: "component" }).level, "none");
});

test("preprint and published version: the one in the journal the reference names ranks first", () => {
  const entry =
    "Delp SL, Anderson FC. OpenSim: open-source software to create and analyze dynamic simulations of movement. IEEE Transactions on Biomedical Engineering. 2007.";
  const preprint = { ...opensimRecord, doi: "10.1/pre", type: "posted-content", container: "bioRxiv" };
  const published = { ...opensimRecord, doi: "10.1/pub" };
  const ranked = M.rank(entry, [preprint, published]);
  assert.equal(ranked[0].work.doi, "10.1/pub");
});

test("several numbered references in one selection are split; one reference is not", () => {
  const two =
    "3. Song K, Anderson AE. Musculoskeletal models with generic geometry. Comput Methods. 2019; 22(3):259–70. 4. Modenese L, Montefiori E. Investigation of joint contact forces. J Biomech. 2018; 73:108–18.";
  const parts = M.splitSelection(two);
  assert.equal(parts.length, 2);
  assert.ok(parts[1].startsWith("4. Modenese"));
  assert.equal(M.splitSelection("12. Valente G, Pitto L. Are models robust? PLoS One. 2014; 9(11):e112625.").length, 1);
  assert.equal(M.splitSelection("as shown before [3, 5].").length, 1);
});

test("title guess from a Vancouver reference", () => {
  const g = M.titleGuess(
    "12. Valente G, Pitto L, Testi D, Seth A, Delp SL, Stagni R, et al. Are subject-specific musculoskeletal models robust to the uncertainties in parameter identification? PLoS One. 2014; 9(11):e112625.",
  );
  assert.equal(g, "Are subject-specific musculoskeletal models robust to the uncertainties in parameter identification?");
});

test("selected text that reads like a reference, and prose that does not", () => {
  assert.ok(M.looksLikeReference("Lloyd DG, Besier TF. An EMG-driven musculoskeletal model. J Biomech. 2003; 36(6):765–76."));
  assert.ok(M.looksLikeReference("Smith, J. (2019). A book about walking. Oxford: Clarendon Press."));
  assert.ok(M.looksLikeReference("Some title, https://doi.org/10.1109/TBME.2007.901024"));
  assert.ok(!M.looksLikeReference("Musculoskeletal (MSK) modelling provides a non-invasive alternative to estimate internal variables."));
  assert.ok(!M.looksLikeReference("In 2019 the results were replicated in a larger cohort of healthy adults."));
  assert.ok(!M.looksLikeReference("short"));
});

test("title guesses in computer-science style: names first, venue last", () => {
  const g = (t) => M.titleGuess(t);
  assert.equal(g("[16] Łukasz Kaiser and Samy Bengio. Can active memory replace attention? In Advances in Neural Information Processing Systems, (NIPS), 2016."), "Can active memory replace attention?");
  assert.equal(g("[20] Diederik Kingma and Jimmy Ba. Adam: A method for stochastic optimization. In ICLR, 2015."), "Adam: A method for stochastic optimization");
  assert.equal(g("[34] Sainbayar Sukhbaatar, Arthur Szlam, Jason Weston, and Rob Fergus. End-to-end memory networks. In C. Cortes, N. D. Lawrence, D. D. Lee, M. Sugiyama, and R. Garnett, editors, Advances in Neural Information Processing Systems 28, pages 2440–2448. Curran Associates, Inc., 2015."), "End-to-end memory networks");
  assert.equal(g("[37] Vinyals & Kaiser, Koo, Petrov, Sutskever, and Hinton. Grammar as a foreign language. In Advances in Neural Information Processing Systems, 2015."), "Grammar as a foreign language");
  assert.equal(g("Austen J. Pride and Prejudice. London: Egerton; 1813."), "Pride and Prejudice");
  assert.equal(g("1. Pandy MG, Andriacchi TP. Muscle and joint function in human locomotion. Annu Rev Biomed Eng. 2010; 12:401–33."), "Muscle and joint function in human locomotion");
});

test("a printed arXiv number counts like a printed DOI", () => {
  const entry = "[1] Jimmy Lei Ba, Jamie Ryan Kiros, and Geoffrey E Hinton. Layer normalization. arXiv preprint arXiv:1607.06450, 2016.";
  const cand = { doi: "10.48550/arxiv.1607.06450", title: "Layer Normalization", authors: [{ family: "Ba" }], year: 2016, type: "preprint" };
  assert.deepEqual([M.judge(entry, cand).level, M.judge(entry, cand).by], ["strong", "arxiv"]);
  const other = { ...cand, doi: "10.48550/arxiv.1607.06451" };
  assert.notEqual(M.judge(entry, other).level, "strong");
});

test("Is this it? needs the reference's first author, and never offers a conference", () => {
  const adam = "[20] Diederik Kingma and Jimmy Ba. Adam: A method for stochastic optimization. In ICLR, 2015.";
  assert.equal(M.judge(adam, { title: "Stochastic Optimization Methods", authors: [{ family: "Marti" }], year: 2015, type: "book-chapter" }).level, "none");
  const gradient =
    "[12] Sepp Hochreiter, Yoshua Bengio, Paolo Frasconi, and Jürgen Schmidhuber. Gradient flow in recurrent nets: the difficulty of learning long-term dependencies, 2001.";
  assert.equal(M.judge(gradient, { title: "The problem of learning long-term dependencies in recurrent networks", authors: [{ family: "Bengio" }], type: "proceedings-article" }).level, "none");
  const iclr = "[19] Yoon Kim, Carl Denton, Luong Hoang, and Alexander M. Rush. Structured attention networks. In International Conference on Learning Representations, 2017.";
  assert.equal(M.judge(iclr, { title: "ICLR 2017 : 5th International Conference on Learning Representations", authors: [], year: 2017, type: "other" }).level, "none");
  const parikh = "[27] Ankur Parikh, Oscar Täckström, Dipanjan Das, and Jakob Uszkoreit. A decomposable attention model. In Empirical Methods in Natural Language Processing, 2016.";
  assert.equal(M.judge(parikh, { title: "A Decomposable Attention Model for Natural Language Inference", authors: [{ family: "Parikh" }], year: 2016, type: "proceedings-article" }).level, "weak");
});

test("the first author, in each style", () => {
  const close = (entry, family) => M.judge(entry, { title: "Muscle and joint function in walking", authors: [{ family }], year: 2010 }).level;
  const v = "1. Pandy MG, Andriacchi TP. Muscle and joint function in human walking. Annu Rev Biomed Eng. 2010; 12:401–33.";
  assert.equal(close(v, "Pandy"), "weak");
  assert.equal(close(v, "Andriacchi"), "none");
  const cs = "[1] Marcus G Pandy and Thomas P Andriacchi. Muscle and joint function in human walking. Annu Rev Biomed Eng, 2010.";
  assert.equal(close(cs, "Pandy"), "weak");
  assert.equal(close(cs, "Andriacchi"), "none");
  const apa = "Pandy, M. G., & Andriacchi, T. P. (2010). Muscle and joint function in human walking. Annual Review of Biomedical Engineering, 12, 401–433.";
  assert.equal(close(apa, "Pandy"), "weak");
  assert.equal(close(apa, "Andriacchi"), "none");
});

test("a paper about a conference is still found by its title", () => {
  const entry = "Kline R. Cybernetics, Automata Studies, and the Dartmouth Conference on Artificial Intelligence. IEEE Annals of the History of Computing. 2011;33(4):5–16.";
  const cand = { title: "Cybernetics, Automata Studies, and the Dartmouth Conference on Artificial Intelligence", authors: [{ family: "Kline" }], year: 2011, type: "journal-article" };
  assert.equal(M.judge(entry, cand).level, "strong");
});

test("title guesses in author–year styles: the title right after the year, not the place and publisher", () => {
  const g = (t) => M.titleGuess(t);
  assert.equal(g("Goodfellow, I., Bengio, Y., & Courville, A. (2016). Deep learning. Cambridge, MA: MIT Press."), "Deep learning");
  assert.equal(g("Freire, P. (1968). Pedagogia do oprimido. Rio de Janeiro: Paz e Terra."), "Pedagogia do oprimido");
  assert.equal(g("Nash, J. F. (1950). Non-cooperative games (Doctoral dissertation). Princeton University."), "Non-cooperative games");
  assert.equal(g("Bush, V. (1945). Science, the endless frontier. Washington, DC: United States Government Printing Office."), "Science, the endless frontier");
  assert.equal(g("Kuhn, Thomas S. 1962. The Structure of Scientific Revolutions. Chicago: University of Chicago Press."), "The Structure of Scientific Revolutions");
});

test("the same book from two catalogues is offered once, as the record with an ISBN; another work of that title stays", () => {
  const entry = "Goodfellow, I., Bengio, Y., & Courville, A. (2016). Deep learning. Cambridge, MA: MIT Press.";
  const authors = [{ family: "Goodfellow" }, { family: "Bengio" }, { family: "Courville" }];
  const openAlex = { title: "Deep Learning", authors, year: 2016, type: "book", container: "MIT Press", source: "OpenAlex" };
  const openLibrary = { title: "Deep Learning", authors, year: 2016, type: "book", isbn: "9780262035613", source: "Open Library" };
  const other = { title: "Deep Learning", authors: [{ family: "Goodfellow" }, { family: "Kelleher" }], year: 2019, type: "book", source: "OpenAlex" };
  const ranked = M.rank(entry, [openAlex, other, openLibrary]);
  assert.deepEqual(
    ranked.map((r) => [r.work.source, r.work.year]),
    [
      ["Open Library", 2016],
      ["OpenAlex", 2019],
    ],
  );
});

// A Cochrane review as one reader's PDF prints it (with its U+2010 hyphen), and as Crossref and Zotero hold it:
// "Cochrane Airways Group" first, then the people.
const cochrane =
  "26. Crossingham I, Turner S, Ramakrishnan S, Fries A, Gowell M, Yasmin F, et al. Combination fixed‐dose beta agonist and steroid inhaler as required for adults or children with mild asthma. Cochrane Database Syst Rev [Internet]. 2021 [cited 2021 Nov 24];(5). Available from: https://www.cochranelibrary.com/cdsr/doi/10.1002/14651858.CD013518.pub2/full";
const cochraneTitle = "Combination fixed-dose beta agonist and steroid inhaler as required for adults or children with mild asthma";
const cochranePeople = [{ family: "Crossingham" }, { family: "Turner" }, { family: "Ramakrishnan" }];

test("a DOI inside a publisher's address: the page word after it is not part of it", () => {
  const r = M.doiReadings(cochrane);
  assert.equal(r[0], "10.1002/14651858.cd013518.pub2");
  assert.ok(r.includes("10.1002/14651858.cd013518.pub2/full"));
  assert.equal(M.doiReadings("Front Psychol. 2020. https://www.frontiersin.org/articles/10.3389/fpsyg.2020.01234/full")[0], "10.3389/fpsyg.2020.01234");
  assert.equal(M.doiReadings("https://onlinelibrary.wiley.com/doi/10.1111/jan.12345/abstract.")[0], "10.1111/jan.12345");
  // A DOI whose own last part is not a page word stays whole.
  assert.deepEqual(M.doiReadings("doi:10.1000/abc/def123"), ["10.1000/abc/def123"]);
});

test("the DOI printed in a publisher's address finds the record (its authors aside)", () => {
  const j = M.judge(cochrane, { doi: "10.1002/14651858.cd013518.pub2", title: cochraneTitle, authors: [{ family: "Someone" }], year: 2021 });
  assert.equal(j.level, "strong");
  assert.equal(j.by, "doi");
});

test("a body before the people (Cochrane): the first person counts as the first author", () => {
  const rec = (first) => ({ title: cochraneTitle, authors: [first, ...cochranePeople], year: 2021 });
  // No DOI on the record: only the title, the author and the year can match it.
  assert.equal(M.judge(cochrane, rec({ family: "Cochrane Airways Group", org: true })).level, "strong");
  assert.equal(M.judge(cochrane, rec({ family: "Cochrane Airways Group" })).level, "strong"); // known by its name
  // The body itself, where a reference cites it, still counts.
  const byGroup = "Cochrane Airways Group. Combination fixed-dose beta agonist and steroid inhaler as required for adults or children with mild asthma. 2021.";
  assert.equal(M.judge(byGroup, rec({ family: "Cochrane Airways Group", org: true })).level, "strong");
  // Other people's paper of the same title: not this one.
  const others = "Smith J, Jones K. Combination fixed-dose beta agonist and steroid inhaler as required for adults or children with mild asthma. 2021.";
  assert.notEqual(M.judge(others, rec({ family: "Cochrane Airways Group", org: true })).level, "strong");
});

test("the names a reference may lead with", () => {
  assert.deepEqual(M.leadNames([{ family: "Delp" }, { family: "Anderson" }]), ["Delp"]);
  assert.deepEqual(M.leadNames([{ family: "Cochrane Airways Group", org: true }, { family: "Crossingham" }]), ["Cochrane Airways Group", "Crossingham"]);
  assert.deepEqual(M.leadNames([{ family: "GBD 2019 Collaborators" }, { family: "Vos" }]), ["GBD 2019 Collaborators", "Vos"]);
  assert.deepEqual(M.leadNames([{ family: "World Health Organization", org: true }]), ["World Health Organization"]);
  assert.deepEqual(M.leadNames([]), [""]);
});

// ---------- identifiers a reference points to without printing them

test("identifiers from the links over a reference: the first DOI, PubMed IDs, an arXiv number", () => {
  assert.deepEqual(
    M.idsOfLinks(["http://dx.doi.org/10.11138/ads/2015.6.1.006", "https://doi.org/10.1/second", "http://www.ncbi.nlm.nih.gov/pubmed/26067652", "https://pubmed.ncbi.nlm.nih.gov/4179068/", "https://arxiv.org/abs/1706.03762v2", "http://www.mdpi.com/journal/materials"]),
    { dois: ["10.11138/ads/2015.6.1.006"], pmids: ["26067652", "4179068"], arxiv: "1706.03762" },
  );
  assert.deepEqual(M.idsOfLinks(["https://doi.org/10.1002%2Fjcp.22400"]).dois, ["10.1002/jcp.22400"]);
});

test("a DOI the reference points to counts as printed, but only with the record's title in it", () => {
  const entry = "14. Gambarini, G.; Di Nardo, D. The Influence of a new clinical motion for endodontic instruments on the incidence of postoperative pain. Clin. Ter. 2017, 168, e23–e27.";
  const rec = { doi: "10.7417/ct.2017.1977", title: "The Influence of a New Clinical Motion for Endodontic Instruments on the Incidence of Postoperative Pain", authors: [{ family: "Gambarini" }], year: 2017 };
  assert.equal(M.judge(entry, rec, { dois: ["10.7417/ct.2017.1977"] }).by, "doi");
  const other = { ...rec, title: "Torsional resistance of rotary files" };
  assert.notEqual(M.judge(entry, other, { dois: ["10.7417/ct.2017.1977"] }).level, "strong");
});

test("the publisher's deposited list: the entry in the same place, else the one that surely fits", () => {
  const entry = "3. Parks, S.K.; Chiche, J.; Pouyssegur, J. pH control mechanisms of tumour survival and growth. J. Cell. Physiol. 2011, 226, 299–308.";
  const list = [
    { DOI: "10.1/a", unstructured: "Akocak S. Pyridinium derivatives. Bioorg Chem 2020" },
    { DOI: "10.1/b", author: "Shabana", year: "2019", "article-title": "Targeted nanosystems" },
    { DOI: "10.1002/jcp.22400", author: "Parks", year: "2011", "journal-title": "J. Cell. Physiol.", volume: "226", "first-page": "299" },
  ];
  assert.deepEqual(M.depositedDOIs(entry, list, 3), ["10.1002/jcp.22400"]);
  // Out of place (a list deposited in another order): found by fit.
  assert.deepEqual(M.depositedDOIs(entry, [list[2], list[0], list[1]], 3), ["10.1002/jcp.22400"]);
  // Nothing fits: nothing.
  assert.deepEqual(M.depositedDOIs("9. Doe J. Something else entirely. Nature 1999.", list, 9), []);
});

test("a reference cut short is completed from the publisher's list, a whole one never", () => {
  const list = [{}, { DOI: "10.1038/onc.2014.136", author: "QH Miow", year: "2015", unstructured: "Miow, Q. H. et al. Epithelial-mesenchymal status renders differential responses to cisplatin in ovarian cancer. Oncogene 34, 1899–1907 (2015)." }];
  const cut = "2. Miow, Q. H. et al. Epithelial-mesenchymal status renders differential responses";
  assert.match(M.depositedCompletion(cut, list, 2), /cisplatin in ovarian cancer/);
  // Initials first ("QH Miow"): the surname is still found, so the entry at its number gives its DOI.
  assert.deepEqual(M.depositedDOIs(cut, list, 2), ["10.1038/onc.2014.136"]);
  // A whole reference (it prints its year) keeps its own text.
  assert.equal(M.depositedCompletion(`${cut} to cisplatin in ovarian cancer. Oncogene 34, 1899–1907 (2015).`, list, 2), null);
  // Another author at that number: not this reference.
  assert.equal(M.depositedCompletion("2. Doe, J. Something else entirely", list, 2), null);
});
