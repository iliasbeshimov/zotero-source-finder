// What Zotero sent during an end-to-end run, read from the sandbox proxy's log against the driver's timeline.
//   node test/sandbox/requests.js <sandbox run folder>
// Checks that nothing reaches the lookup services while the paper is open and nobody has clicked, and lists every
// host contacted after the clicks.
const fs = require("node:fs");
const path = require("node:path");

const dir = process.argv[2];
const run = JSON.parse(fs.readFileSync(path.join(dir, "results", "atlas.json"), "utf8"));
const flows = fs
  .readFileSync(path.join(dir, "proxy", "flows.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l))
  .filter((f) => f.kind === "request");

const at = (label) => run.steps.find((s) => s.s === label)?.at;
const quiet = [at("phase quiet start"), at("phase quiet end")];
const firstClick = run.steps.find((s) => s.s.startsWith("click "))?.at;
const LOOKUP = /^(api\.crossref\.org|api\.openalex\.org|services\.zotero\.org)$/;

const inQuiet = flows.filter((f) => f.t >= quiet[0] && f.t <= quiet[1]);
const lookupsBeforeClick = flows.filter((f) => LOOKUP.test(f.host) && f.t > at("phase seed end") && f.t < firstClick);
const after = flows.filter((f) => f.t >= firstClick);
const hosts = {};
for (const f of after) hosts[f.host] = (hosts[f.host] || 0) + 1;

console.log(`paper open, no clicks (${Math.round(quiet[1] - quiet[0])} s): ${inQuiet.length} requests`);
for (const f of inQuiet) console.log(`  ${f.method} ${f.url.slice(0, 120)}`);
console.log(`lookup-service requests between the seed import and the first click: ${lookupsBeforeClick.length}`);
for (const f of lookupsBeforeClick) console.log(`  ${f.method} ${f.url.slice(0, 120)}`);
console.log("hosts after the first click:");
for (const [h, n] of Object.entries(hosts).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(3)}  ${h}`);
const mail = after.filter((f) => /mailto=/.test(f.url));
console.log(`requests carrying a contact address: ${mail.length}`);
process.exitCode = lookupsBeforeClick.length ? 1 : 0;
