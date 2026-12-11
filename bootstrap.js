/* global Zotero, Services, Components, ChromeUtils, IOUtils, PathUtils */
// Source Finder for Zotero: select a reference in a PDF, find the work, add it with its PDF, and link it.
let app = null;

let chrome = null;

const MODULES = ["match", "stats", "history", "spots", "lookup", "library", "actions", "reader", "paper", "ui", "app"];

// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
function install() {}
// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
function uninstall() {}

// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
async function startup({ id, version, rootURI }) {
  await Zotero.initializationPromise;
  // chrome://source-finder/content/: Source Finder's window (Tools → Source Finder…).
  const aomStartup = Components.classes["@mozilla.org/addons/addon-manager-startup;1"].getService(Components.interfaces.amIAddonManagerStartup);
  chrome = aomStartup.registerChrome(Services.io.newURI(`${rootURI}manifest.json`), [["content", "source-finder", "content/"]]);
  const scope = { Zotero, Services, Components, ChromeUtils, IOUtils, PathUtils };
  for (const name of MODULES) Services.scriptloader.loadSubScript(`${rootURI}content/${name}.js`, scope);
  app = scope.SFApp.start({ id, version, rootURI });
}

// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
function onMainWindowLoad({ window }) {
  app?.onMainWindowLoad(window);
}

// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
function onMainWindowUnload({ window }) {
  app?.onMainWindowUnload(window);
}

// biome-ignore lint/correctness/noUnusedVariables: Zotero calls it
function shutdown() {
  app?.stop();
  app = null;
  chrome?.destruct();
  chrome = null;
}
