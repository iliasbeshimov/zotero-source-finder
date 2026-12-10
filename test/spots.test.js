const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../content/spots.js");

/** A store over a string in memory, as app.js keeps it in a file. */
function memory(initial = null) {
  const disk = { text: initial, saves: 0 };
  let tick = 0;
  const spots = S.createSpots({
    load: async () => disk.text,
    save: async (t) => {
      disk.text = t;
      disk.saves++;
    },
    now: () => `2026-12-09T00:00:${String(tick++).padStart(2, "0")}Z`,
  });
  return { spots, disk };
}

// Reference 26 as selected on page 23: three lines, in PDF points.
const ref26 = {
  pageIndex: 22,
  rects: [
    [72.02, 520.4, 540.1, 532.2],
    [72.02, 506.1, 540.3, 517.9],
    [72.02, 491.8, 310.5, 503.6],
  ],
};
const ref27 = { pageIndex: 22, rects: [[72, 470, 540, 482]] };
const cochrane = { lib: 1, key: "ABCD2345" };

test("a spot is kept for its PDF and saved", async () => {
  const { spots, disk } = memory();
  await spots.ready;
  assert.equal(spots.remember("1/PDF00001", { text: " 26.  Crossingham I,\n Turner S ", position: ref26, item: cochrane }), true);
  await spots.flushed();
  const [s] = spots.of("1/PDF00001");
  assert.deepEqual(s.item, cochrane);
  assert.equal(s.text, "26. Crossingham I, Turner S");
  assert.deepEqual(s.position, ref26);
  assert.deepEqual(spots.of("1/OTHER000"), []);
  assert.equal(JSON.parse(disk.text).files["1/PDF00001"].spots.length, 1);
});

test("the same reference selected again replaces its spot; the same selection changes nothing", async () => {
  const { spots, disk } = memory();
  await spots.ready;
  spots.remember("1/PDF00001", { text: "26. Crossingham", position: ref26, item: cochrane });
  spots.remember("1/PDF00001", { text: "27. Other", position: ref27, item: { lib: 1, key: "OTHER270" } });
  await spots.flushed();
  const saves = disk.saves;
  assert.equal(spots.remember("1/PDF00001", { text: "26. Crossingham", position: ref26, item: cochrane }), false);
  await spots.flushed();
  assert.equal(disk.saves, saves);
  // Only its first two lines this time: it overlaps the old spot, which goes.
  const partial = { pageIndex: 22, rects: ref26.rects.slice(0, 2) };
  assert.equal(spots.remember("1/PDF00001", { text: "26. Crossingham", position: partial, item: cochrane }), true);
  const list = spots.of("1/PDF00001");
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((s) => s.item.key), ["OTHER270", "ABCD2345"]);
  assert.deepEqual(list[1].position.rects, partial.rects);
});

test("a spot on the same lines of another page is another spot", async () => {
  const { spots } = memory();
  await spots.ready;
  spots.remember("1/PDF00001", { text: "a", position: ref26, item: cochrane });
  spots.remember("1/PDF00001", { text: "b", position: { ...ref26, pageIndex: 23 }, item: { lib: 1, key: "OTHER270" } });
  assert.equal(spots.of("1/PDF00001").length, 2);
});

test("nothing kept without a PDF, a position or an item", async () => {
  const { spots, disk } = memory();
  await spots.ready;
  assert.equal(spots.remember(null, { text: "x", position: ref26, item: cochrane }), false);
  assert.equal(spots.remember("1/P", { text: "x", position: { pageIndex: 2, rects: [] }, item: cochrane }), false);
  assert.equal(spots.remember("1/P", { text: "x", position: { pageIndex: -1, rects: ref26.rects }, item: cochrane }), false);
  assert.equal(spots.remember("1/P", { text: "x", position: ref26, item: { lib: 1 } }), false);
  assert.equal(spots.remember("1/P", { text: "x", position: { pageIndex: 1, rects: [["a", 1, 2, 3]] }, item: cochrane }), false);
  await spots.flushed();
  assert.equal(disk.saves, 0);
});

test("a selection running onto the next page keeps both parts", () => {
  const p = S.cleanPosition({ pageIndex: 4, rects: [[1, 2, 3, 4]], nextPageRects: [[5, 6, 7, 8]] });
  assert.deepEqual(p, { pageIndex: 4, rects: [[1, 2, 3, 4]], nextPageRects: [[5, 6, 7, 8]] });
  assert.ok(S.positionsOverlap(p, { pageIndex: 5, rects: [[5, 6, 7, 8]] }));
  assert.ok(!S.positionsOverlap(p, { pageIndex: 5, rects: [[1, 2, 3, 4]] }));
});

test("kept across a restart: read back from the file", async () => {
  const first = memory();
  await first.spots.ready;
  first.spots.remember("1/PDF00001", { text: "26.", position: ref26, item: cochrane });
  await first.spots.flushed();
  const again = memory(first.disk.text);
  await again.spots.ready;
  assert.deepEqual(again.spots.of("1/PDF00001")[0].item, cochrane);
});

test("a spot kept before the file was read is not lost when it is read", async () => {
  const earlier = memory();
  await earlier.spots.ready;
  earlier.spots.remember("1/PDF00001", { text: "27.", position: ref27, item: { lib: 1, key: "OTHER270" } });
  await earlier.spots.flushed();
  const { spots } = memory(earlier.disk.text);
  spots.remember("1/PDF00001", { text: "26.", position: ref26, item: cochrane });
  await spots.ready;
  assert.deepEqual(
    spots.of("1/PDF00001").map((s) => s.item.key),
    ["OTHER270", "ABCD2345"],
  );
});

test("a damaged file: its good spots are read, the rest dropped", async () => {
  const text = JSON.stringify({
    v: 1,
    files: {
      "1/GOOD0001": { at: "x", spots: [{ position: ref26, item: cochrane, text: "26." }, { position: { pageIndex: 1 }, item: cochrane }, { position: ref27 }] },
      "1/EMPTY001": { spots: "no" },
    },
  });
  const { spots } = memory(text);
  await spots.ready;
  assert.equal(spots.of("1/GOOD0001").length, 1);
  assert.deepEqual(spots.of("1/EMPTY001"), []);
  const broken = memory("{not json");
  await broken.spots.ready;
  assert.equal(broken.spots.remember("1/P", { text: "x", position: ref26, item: cochrane }), true);
});

test("the newest per PDF, in the PDFs most recently marked", async () => {
  let tick = 0;
  const spots = S.createSpots({ load: async () => null, save: async () => {}, now: () => String(tick++).padStart(6, "0"), perFile: 2, files: 2 });
  await spots.ready;
  const at = (n) => ({ pageIndex: n, rects: [[0, 0, 10, 10]] });
  for (const n of [0, 1, 2]) spots.remember("1/A", { text: `${n}`, position: at(n), item: { lib: 1, key: `K${n}` } });
  assert.deepEqual(
    spots.of("1/A").map((s) => s.item.key),
    ["K1", "K2"],
  );
  spots.remember("1/B", { text: "b", position: at(0), item: cochrane });
  spots.remember("1/C", { text: "c", position: at(0), item: cochrane });
  assert.deepEqual(spots.of("1/A"), []);
  assert.equal(spots.of("1/B").length, 1);
  assert.equal(spots.of("1/C").length, 1);
});

test("listeners hear each change", async () => {
  const { spots } = memory();
  await spots.ready;
  let heard = 0;
  const stop = spots.onChange(() => heard++);
  spots.remember("1/P", { text: "x", position: ref26, item: cochrane });
  spots.remember("1/P", { text: "x", position: ref26, item: cochrane });
  stop();
  spots.remember("1/P", { text: "y", position: ref27, item: cochrane });
  assert.equal(heard, 1);
});
