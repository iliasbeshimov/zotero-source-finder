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
