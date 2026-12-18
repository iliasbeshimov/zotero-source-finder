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
  // The PDF lost the space after the journal: still its year.
  assert.deepEqual(M.yearsIn("Scand. J. Clin. Lab. Investig.1968, 97, 77–89."), [1968]);
  assert.deepEqual(M.yearsIn("J Biol Chem.1998; 273(28):17634–42."), [1998]);
  // Inside a number, or a page after "pp.": not a year.
  assert.deepEqual(M.yearsIn("Weight 0.1968 g; dose 12/2019; pp.1890."), []);
});

test("a year glued to the journal by the PDF still counts: Bøyum's record, with its subtitle", () => {
  const entry = "30. Boyum, A. Isolation of mononuclear cells and granulocytes from human blood. Scand. J. Clin. Lab. Investig.1968, 97, 77–89.";
  const rec = { title: "Isolation of mononuclear cells and granulocytes from human blood. Isolation of monuclear cells by one centrifugation, and of granulocytes by combining centrifugation and sedimentation at 1 g", authors: [{ family: "Bøyum" }], year: 1968, pmid: "4179068" };
  assert.equal(M.judge(entry, rec, {}).level, "strong");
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

test("the publisher's list: a reference whose own entry has no DOI never takes the DOI of another by the same authors", () => {
  // Paper 10's list: entry 14 is this reference with no DOI; entry 12, by the same group a year later, has one.
  const list = [
    { key: "ref_12", DOI: "10.1111/aej.12294", unstructured: "Gambarini, G., Piasecki, L., Miccoli, G., Gaimari, G., Di Giorgio, R., Di Nardo, D., Azim, A.A., and Testarelli, L. (2018). Classification and cyclic fatigue evaluation of new kinematics for endodontic instruments. Aust. Endod. J., (in press)." },
    { key: "ref_13", author: "Gambarini", year: "2015", "article-title": "Deformations and cyclic fatigue resistance of nickel-titanium instruments inside a sequence", "journal-title": "Ann. Stomatol." },
    { key: "ref_14", author: "Gambarini", year: "2017", "article-title": "The Influence of a new clinical motion for endodontic instruments on the incidence of postoperative pain", "journal-title": "Clin. Ter.", volume: "168", "first-page": "e23" },
  ];
  const entry = "14. Gambarini, G.; Di Nardo, D.; Miccoli, G.; Guerra, F.; Di Giorgio, R.; Di Giorgio, G.; Glassman, G.; Piasecki, L.;Testarelli, L. The Influence of a new clinical motion for endodontic instruments on the incidence ofpostoperative pain. Clin. Ter. 2017, 168, e23–e27.";
  assert.deepEqual(M.depositedDOIs(entry, list, 3), []);
  // Paired by fit alone (a list in no order): its own entry fits surely too, so no single entry gives a DOI.
  assert.deepEqual(M.depositedDOIs(entry, list, null), []);
  // Its own entry is still its pair, for the list's title.
  assert.equal(M.depositedFor(entry, list, 3).key, "ref_14");
  // The entry with the DOI, printed: its DOI.
  const twelve = "12. Gambarini, G.; Piasecki, L.; Miccoli, G.; Gaimari, G.; Di Giorgio, R.; Di Nardo, D.; Azim, A.A.; Testarelli, L. Classification and cyclic fatigue evaluation of new kinematics for endodontic instruments. Aust. Endod. J. 2018, (in press).";
  assert.deepEqual(M.depositedDOIs(twelve, list, 1), ["10.1111/aej.12294"]);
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
  // A list deposited as text only: the first name and the year come from the text.
  const koh = [{ DOI: "10.1097/rlu.0000000000002320", unstructured: "Koh Y, Lee JM, Woo GU, et al. FDG PET for evaluation of bone marrow status in T-cell lymphoma. Clin Nucl Med 2019; 44: 4-10" }];
  assert.equal(M.depositedEntry(koh[0]).year, 2019);
  assert.match(M.depositedCompletion("1. Koh Y, Lee JM, Woo GU, et al. FDG PET for evalu-", koh, 1), /T-cell lymphoma/);
});

test("the references Zotero didn't find in the PDF: the deposited entries no found reference takes", () => {
  const dep = [
    { DOI: "10.1/a", author: "Supuran", year: "2017", "article-title": "Carbonic anhydrase inhibition and the management of hypoxic tumours" },
    { DOI: "10.1/b", author: "Hanahan", year: "2011", "article-title": "Hallmarks of cancer: the next generation" },
    { DOI: "10.1/c", author: "Supuran", year: "2008", "article-title": "Carbonic anhydrases: novel therapeutic applications for inhibitors and activators" },
    { DOI: "10.1/d", author: "Supuran", year: "2016", "article-title": "How many carbonic anhydrase inhibitors are there" },
    { DOI: "10.1/e", author: "Neri", year: "2011", "article-title": "Interfering with pH regulation in tumours as a therapeutic strategy" },
    { unstructured: "Koh Y, Lee JM. FDG PET for evaluation of bone marrow status in T-cell lymphoma. Clin Nucl Med 2019; 44: 4-10" },
  ];
  // Numbered, numbers in line with the list: Zotero found 3 to 6 (the last cut short), not 1 and 2.
  const found = [
    { index: 3, text: "3. Supuran CT. Carbonic anhydrases: novel therapeutic applications for inhibitors and activators. Nat Rev Drug Discov. 2008;7:168." },
    { index: 4, text: "4. Supuran CT. How many carbonic anhydrase inhibitors are there? Expert Opin Ther Pat. 2016;26:1." },
    { index: 5, text: "5. Neri D, Supuran CT. Interfering with pH regulation in tumours as a therapeutic strategy. Nat Rev Drug Discov. 2011;10:767." },
    { index: 6, text: "6. Koh Y, Lee JM. FDG PET for evalu-" },
  ];
  assert.deepEqual(M.depositedExtras(found, dep).map((x) => [x.index, x.doi]), [[1, "10.1/a"], [2, "10.1/b"]]);
  // Unnumbered (author–year): each found reference takes the entry it fits best, so a Supuran paper found does not
  // hide another Supuran paper that wasn't.
  const unnumbered = found.slice(0, 3).map((r) => ({ index: null, text: r.text.replace(/^\d+\. /, "") }));
  assert.deepEqual(M.depositedExtras(unnumbered, dep).map((x) => x.index), [1, 2, 6]);
  // Nothing found in the PDF: the whole list.
  assert.equal(M.depositedExtras([], dep).length, 6);
});

test("names before a title: Vancouver, APA, initials first, a body; dates are not names", () => {
  const fam = (s) => M.namesIn(s).map((a) => `${a.family}${a.given ? `/${a.given}` : ""}${a.org ? " (body)" : ""}`);
  assert.deepEqual(fam("Pakos EE, Fotopoulos AD, Ioannidis JP."), ["Pakos/EE", "Fotopoulos/AD", "Ioannidis/JP"]);
  assert.deepEqual(fam("Supuran, C.T., Neri, D. (2017)."), ["Supuran/C.T.", "Neri/D"]);
  assert.deepEqual(fam("Valenti-Obino, F.; Di Nardo, D.;"), ["Valenti-Obino/F.", "Di Nardo/D"]);
  assert.deepEqual(fam("World Health Organization."), ["World Health Organization (body)"]);
  assert.deepEqual(fam("ClinicalTrials.gov (2021, December 14)."), ["ClinicalTrials.gov"]);
});

test("a work as the reference reads, for Add as written: the deposited fields first, else the text, never the authors in the title", () => {
  // The publisher's fields.
  const dep = { author: "Huong D.T.L.", year: "2002", "article-title": "Monoamine oxidase inhibitors from Aquilaria agallocha", "journal-title": "Nat. Prod. Sci.", volume: "8", "first-page": "111" };
  const w = M.writtenWork("11. Huong DTL, Dat NT. Monoamine oxidase inhibitors from Aquilaria agallocha. Nat Prod Sci. 2002;8:111.", dep);
  assert.equal(w.title, "Monoamine oxidase inhibitors from Aquilaria agallocha");
  assert.equal(w.type, "journal-article");
  assert.equal(w.container, "Nat. Prod. Sci.");
  assert.equal(w.year, 2002);
  assert.deepEqual(w.authors.map((a) => a.family), ["Huong", "Dat"]);
  // The printed text: the journal after the title, before the volume and pages.
  const p = M.writtenWork("13. Pakos EE, Fotopoulos AD, Ioannidis JP. 18F-FDG PET for evaluation of bone marrow infltration in staging of lymphoma: a meta-analysis. J Nucl Med. 2005;46:958-63.", null);
  assert.equal(p.title, "18F-FDG PET for evaluation of bone marrow infltration in staging of lymphoma: a meta-analysis");
  assert.equal(p.container, "J Nucl Med");
  assert.equal(p.type, "journal-article");
  assert.deepEqual(p.authors.map((a) => a.family), ["Pakos", "Fotopoulos", "Ioannidis"]);
  // A web page: where and when it was looked at are not the title, nor an author.
  const ema = M.writtenWork("EMA (2021, November 11). Luxturna: EPAR—Product Information 2019, Available online: https://www.ema.europa.eu/en/documents/luxturna_en.pdf.", null);
  assert.equal(ema.title, "Luxturna: EPAR—Product Information 2019");
  assert.equal(ema.url, "https://www.ema.europa.eu/en/documents/luxturna_en.pdf");
  assert.deepEqual(ema.authors.map((a) => a.family), ["EMA"]);
  // A body first, then the title.
  const nso = M.writtenWork("62. National Statistical Office of Malawi. Malawi in Figures. 2016 [cited 2020 Jul 20]. Available from: http://www.nsomalawi.mw/figures.pdf", null);
  assert.equal(nso.title, "Malawi in Figures");
  assert.equal(nso.authors[0].family, "National Statistical Office of Malawi");
  assert.equal(nso.authors[0].org, true);
  // Names run into the title with no full stop: the title starts after the year.
  const hfias = M.writtenWork("Coates J, Swindale A, Bilinsky P, 2007 Household Food Insecurity Access Scale (HFIAS) for measurement of household food access: Indicator guide", null);
  assert.match(hfias.title, /^Household Food Insecurity Access Scale/);
  assert.deepEqual(hfias.authors.map((a) => a.family), ["Coates", "Swindale", "Bilinsky"]);
  // A publisher and a year after a book's title make no journal.
  const book = M.writtenWork("61. Wickham H. ggplot2: Elegant graphics for data analysis. Springer-Verlag New York; 2016.", null);
  assert.equal(book.type, "document");
  assert.equal(book.container, "");
  // No title to tell: nothing.
  assert.equal(M.writtenWork("Schrödinger Release 2020-1: Maestro, Schrödinger, LLC, New York, NY, 2020.", null), null);
});

test("a printed reference's deposited entry: at its number when it fits, else the one that surely fits", () => {
  const dep = [
    { DOI: "10.1/a", author: "Smith", year: "2019", "article-title": "A study of widgets in the wild" },
    { DOI: "10.1/b", author: "Roe", year: "2020", "article-title": "Gadgets and their keepers" },
  ];
  assert.equal(M.depositedFor("2. Roe B. Gadgets and their keepers. 2020.", dep, 2), dep[1]);
  assert.equal(M.depositedFor("Roe B. Gadgets and their keepers. 2020.", dep, null), dep[1]);
  assert.equal(M.depositedFor("Doe C. Something else. 2001.", dep, null), null);
});

test("a DOI from the list, its title's words glued together by the PDF: still that work, when author and year agree", () => {
  const entry = "50. Fenson L, Marchman VA, Thal DJ, Dale PS, Reznick JS, Bates E. MacArthur-Bates communicativedevelopment inventories; user's guide and technical manual, 2d ed. Reference & Research BookNews. 2007.";
  const rec = { doi: "10.1037/t11538-000", title: "MacArthur-Bates Communicative Development Inventories, Second Edition", authors: [{ family: "Fenson" }, { family: "Marchman" }], year: 2006, type: "dataset" };
  assert.equal(M.judge(entry, rec, { dois: ["10.1037/t11538-000"] }).level, "strong");
  // Not without the identifier, nor with another first author.
  assert.notEqual(M.judge(entry, rec, {}).level, "strong");
  assert.equal(M.judge(entry, { ...rec, authors: [{ family: "Roe" }] }, { dois: ["10.1037/t11538-000"] }).level, "weak");
});

test("a record with the reference's whole title and a subtitle it leaves out: that work, by its author and year", () => {
  const entry = "30. Boyum, A. Isolation of mononuclear cells and granulocytes from human blood. Scand. J. Clin. Lab. Investig. 1968, 97, 77–89.";
  const rec = { title: "Isolation of mononuclear cells and granulocytes from human blood. Isolation of monuclear cells by one centrifugation, and of granulocytes by combining centrifugation and sedimentation at 1 g", authors: [{ family: "Bøyum" }], year: 1968, pmid: "4179068" };
  assert.equal(M.judge(entry, rec, {}).level, "strong");
  // Not another year, nor another first author, nor a title that only begins the same.
  assert.notEqual(M.judge(entry, { ...rec, year: 1976 }, {}).level, "strong");
  assert.notEqual(M.judge(entry, { ...rec, authors: [{ family: "Roe" }] }, {}).level, "strong");
  assert.notEqual(M.judge(entry, { ...rec, title: "Isolation of mononuclear cells and granulocytes from human bone marrow" }, {}).level, "strong");
  // A reference cut short, with no year: never on its title's start alone.
  assert.notEqual(M.judge("31. Boyum, A. Isolation of mononuclear cells and granulocytes from human blood", rec, {}).level, "strong");
});

test("letters with no accent to take off are spelt out, not lost: Bøyum is Boyum, Łukasz is Lukasz", () => {
  assert.equal(M.normalize("Bøyum, Łukasz; Straße"), "boyum lukasz strasse");
  assert.equal(M.judge("Boyum A. Isolation of mononuclear cells and granulocytes from human blood. 1968.", { title: "Isolation of mononuclear cells and granulocytes from human blood", authors: [{ family: "Bøyum" }], year: 1968 }, {}).level, "strong");
});

// ---------- books, reviews of them, short titles (cases from the comparison runs, 2026-12)

const CELLULAR = "14. Gibson, L.; Ashby, M. Cellular Solids: Structure and Properties, 2nd ed.; Cambridge University Press: Cambridge, UK, 1999.";
const FOAMS = "15. Ashby, M.F.; Evans, A.G.; Fleck, N.A.; Gibson, L.J.; Hutchinson, J.W.; Wadley, H.N.G. Metal Foams: A Design Guide; Butterworth-Heinemann: Oxford, UK, 2000.";
const CULLITY = "29. Cullity, B.D. Elements of X-ray Diffraction, 2nd ed.; Addison-Wesley Publishing Company: Reading, MA, USA, 1978; pp. 99–106, 128.";

test("a book: its record in another printing a year or three off is it; a journal article with its title (a review) never is", () => {
  const book = { doi: "10.1017/cbo9781139878326", title: "Cellular Solids: Structure and Properties", authors: [{ family: "Gibson" }, { family: "Ashby" }], year: 1997, type: "book" };
  assert.equal(M.judge(CELLULAR, book).level, "strong");
  assert.notEqual(M.judge(CELLULAR, { ...book, year: 1988 }).level, "strong", "another edition, years before");
  assert.notEqual(M.judge(CELLULAR, { ...book, authors: [{ family: "Roe" }] }).level, "strong");
  // Reviews of the books: Materials Science and Engineering A 1990, Materials & Design 2002, J Eng Mater Technol 2001,
  // Am J Phys 1957. Shown at most, never added on their own.
  for (const [entry, review] of [
    [CELLULAR, { doi: "10.1016/0921-5093(90)90295-e", title: "Cellular solids: Structure and properties", authors: [], year: 1990, type: "journal-article" }],
    [FOAMS, { doi: "10.1016/s0261-3069(01)00049-8", title: "Metal foams: a design guide", authors: [{ family: "Ashby" }], year: 2002, type: "journal-article" }],
    [FOAMS, { doi: "10.1115/1.1421119", title: "<i>Metal Foams: A Design Guide</i>", authors: [{ family: "Ashby" }], year: 2001, type: "journal-article" }],
    [CULLITY, { doi: "10.1119/1.1934486", title: "Elements of X-Ray Diffraction", authors: [], year: 1957, type: "journal-article" }],
  ])
    assert.notEqual(M.judge(entry, review).level, "strong", review.doi);
});

test("a book at Open Library: the edition a reference cites, by the years of all its editions", () => {
  const ol = { title: "Elements of X-ray diffraction", authors: [{ family: "Cullity", given: "B. D." }], year: 1956, years: [1956, 1978, 2001], type: "book", source: "Open Library" };
  assert.equal(M.judge(CULLITY, ol).level, "strong");
  assert.notEqual(M.judge(CULLITY, { ...ol, years: [1956, 2001] }).level, "strong");
});

test("a short title: the very title the reference gives, by its leading author, in its year", () => {
  const simpson = "33. Simpson EH. Measurement of diversity. Nat. (1949) 163:688–8. https://www. nature.com/articles/163688a0.";
  const rec = { doi: "10.1038/163688a0", title: "Measurement of Diversity", authors: [{ family: "SIMPSON", given: "E. H." }], year: 1949, type: "journal-article" };
  assert.equal(M.judge(simpson, rec).level, "strong");
  assert.notEqual(M.judge(simpson, { ...rec, year: 1960 }).level, "strong");
  assert.notEqual(M.judge(simpson, { ...rec, authors: [{ family: "Roe" }] }).level, "strong");
  const thomas = "Thomas, R., and d’Ari, R. (1990). Biological Feedback. Boca Raton, FL: CRC Press.";
  const book = { title: "Biological feedback", authors: [{ family: "Thomas", given: "René" }], year: 1990, type: "book", source: "Open Library" };
  assert.equal(M.judge(thomas, book).level, "strong");
  assert.notEqual(M.judge(thomas, { ...book, year: 2024, doi: "10.1201/9781003574842", source: "Crossref" }).level, "strong", "a 2024 reissue");
  // A short title shared with a famous article is not that article: Goodfellow's book is not LeCun's paper.
  const goodfellow = "Goodfellow, I., Bengio, Y., & Courville, A. (2016). Deep learning. Cambridge, MA: MIT Press.";
  assert.notEqual(M.judge(goodfellow, { doi: "10.1038/nature14539", title: "Deep learning", authors: [{ family: "LeCun" }], year: 2015, type: "journal-article" }).level, "strong");
});

test("a reference to a whole book: a publisher or an edition, and no volume, issue or journal", () => {
  assert.equal(M.readsLikeBook(CULLITY), true);
  assert.equal(M.readsLikeBook("Moffat AC, Osselton MD, Widdop B. Clarke’s analysis of drugs and poisons. 4th ed. London: Pharmaceutical Press; 2011. p. 1530."), true);
  assert.equal(M.readsLikeBook("Hladova M. Review of spectrophotometric methods. Res Pap Fac Mater Sci Technol Slovak Univ Technol. 2019 Jun 1;27(44):105-20."), false);
  assert.equal(M.readsLikeBook("Roe B. A chapter. In: Doe J, editor. The Big Book. Springer; 2010. p. 1-20."), false);
});

test("a licence or copyright line is not a reference", () => {
  assert.equal(M.notAReference("Copyright © 2019 Sheikh, Ahmad, Magnin and Roux. This is an open-access article distributed under the terms of the Creative Commons Attribution License (CC BY)."), true);
  assert.equal(M.notAReference("Thomas, R. (2013). Kinetic logic: a Boolean approach to the analysis of complex regulatory systems."), false);
  // The paper's own text beside a figure, which the reader took for a reference.
  assert.equal(M.notAReference("0 10 20 30 40 50 60 70 80 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 time in minutes probability model1-Q1 model2-100Q1 Figure 15. Probability of each model."), true);
  assert.equal(M.notAReference("SINS time in minutes (b) Figure 14. Sub-system weights (a) weights1; (b) weights2. Figure 15 shows the probability of each model in the IMM algorithm."), true);
  assert.equal(M.notAReference("The paper develops an innovative fusion framework. ".repeat(40)), true);
  // Real references with numbers, a figure, or a long author list stay.
  assert.equal(M.notAReference("Smith J, Lee K, Chan T, et al. Fig. 3 revisited: a note on error bars. Nature 2019;567(7748):305-307. doi:10.1038/d41586-019-00857-9"), false);
  assert.equal(M.notAReference("12. Groves, P.D. Principles of GNSS, Inertial, and Multisensor Integrated Navigation Systems, 2nd ed.; Artech House: Boston, MA, USA, 2013; pp. 1-776."), false);
});

test("a title that says there is none", () => {
  for (const t of ["[No title found]", "", "  ", "Untitled", "[untitled]"]) assert.equal(M.placeholderTitle(t), true, t);
  assert.equal(M.placeholderTitle("Deep vein thrombosis: validation of a patient-reported leg symptom index"), false);
});

test("identifiers on a web page: DOIs (not the link markup after them), ISBNs with a valid check digit, PubMed IDs", () => {
  assert.deepEqual(M.idsOnPage({ url: "https://shop.elsevier.com/books/metal-foams-a-design-guide/ashby/978-0-7506-7219-1" }).isbns, ["9780750672191"]);
  assert.deepEqual(M.idsOnPage({ url: "https://amazon.com/Cellular-Solids/dp/0521499119" }).isbns, ["0521499119"]);
  assert.deepEqual(M.idsOnPage({ url: "https://example.com/item/0521499118" }).isbns, [], "a wrong check digit");
  assert.deepEqual(M.idsOnPage({ url: "https://pubmed.ncbi.nlm.nih.gov/916332" }).pmids, ["916332"]);
  assert.deepEqual(M.idsOnPage({ url: "https://x.org/p", snippet: "see 10.1016/j.tcs.2018.02.003](https://doi.org/10.1016/j.tcs.2018.02.003)" }).dois, ["10.1016/j.tcs.2018.02.003"]);
  assert.deepEqual(M.idsOnPage({ url: "https://link.springer.com/chapter/10.1007/978-1-59259-778-9_3" }).dois, ["10.1007/978-1-59259-778-9_3"]);
});

test("a PDF that reads as its work: the title on its first pages (or 80% of its words), and not a fraction of its pages", () => {
  const page = (s) => `${s} ${"Lorem ipsum dolor sit amet, results and discussion of the measurements. ".repeat(6)}`;
  const title = "Antioxidants reduce cone cell death in a model of retinitis pigmentosa";
  assert.equal(M.pdfFits({ text: page(`Antioxidants reduce cone cell death in a model of retinitis pigmentosa. Komeima K, Rogers BS`) }, { title }).fits, true);
  // Unpaywall's link for it served a guideline on meningococcal disease.
  assert.deepEqual(M.pdfFits({ text: page("EPIDEMIOLOGIC REPORT Guidelines for controlling meningococcal disease in Canada") }, { title }), { fits: false, why: "title" });
  // A text layer that garbles a word or two: most of the title's words are enough.
  assert.equal(M.pdfFits({ text: page("Retnla (Relm /Fizz1) Supp resses Helminth-Induced Th2-Type Immunity Pesce JT") }, { title: "Retnla (Relmα/Fizz1) Suppresses Helminth-Induced Th2-Type Immunity" }).fits, true);
  // A one-page appendix of a twelve-page article, its footer citing the article.
  const ferries = "Primary Dysmenorrhea: Diagnosis and Therapy";
  assert.deepEqual(M.pdfFits({ text: page("Appendix 1. Oral contraceptive pills ... Ferries-Rowe E. Primary Dysmenorrhea: Diagnosis and Therapy."), totalPages: 1 }, { title: ferries, pages: "1047-1058" }), { fits: false, why: "short" });
  // No text layer (a scan), or no title to look for: can't tell, so nothing is said.
  assert.equal(M.pdfFits({ text: "   " }, { title }).fits, null);
  assert.equal(M.pdfFits({ text: page("anything") }, { title: "[No title found]" }).fits, null);
  assert.equal(M.pageSpan("1047–58"), 12);
  assert.equal(M.pageSpan("e0239613"), null);
});
