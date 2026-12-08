/* global Zotero, Services, Components, ChromeUtils */
// Source Finder for Zotero: select a reference in a PDF, find the work, add it with its PDF, and link it.
let app = null;

const MODULES = ["match", "stats", "lookup", "library", "actions", "reader", "ui", "app"];

// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
function install() {}
// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
function uninstall() {}

// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
async function startup({ id, version, rootURI }) {
  await Zotero.initializationPromise;
  const scope = { Zotero, Services, Components, ChromeUtils };
  for (const name of MODULES) Services.scriptloader.loadSubScript(`${rootURI}content/${name}.js`, scope);
  app = scope.SFApp.start({ id, version, rootURI });
}

// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
function shutdown() {
  app?.stop();
  app = null;
}
