import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runCli } from "../src/cli.js";
import { readCrxInfo } from "../src/crx.js";
import { parseHeader } from "../src/userscript.js";

const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "userext-test-"));
const logs = [];
const io = {
  out: (message = "") => logs.push(String(message)),
  err: (message = "") => logs.push(String(message)),
  isTty: false
};

try {
  await testHeaderParser();
  await testMinimalInitBuildAndIdentityRetention();
  await testFullInitScaffolding();
  console.log("All tests passed");
} finally {
  await fs.rm(tmpRoot, { recursive: true, force: true });
}

async function testHeaderParser() {
  const meta = parseHeader(`// ==UserScript==
// @name One
// @match https://example.com/*
// @match https://example.org/*
// @grant GM_getValue
// ==/UserScript==
console.log("ok");
`);

  assert.equal(meta.name, "One");
  assert.deepEqual(meta.match, ["https://example.com/*", "https://example.org/*"]);
  assert.deepEqual(meta.grant, ["GM_getValue"]);
}

async function testMinimalInitBuildAndIdentityRetention() {
  const projectDir = path.join(tmpRoot, "demo");
  await runCli(["init", projectDir, "--yes"], io);
  await assertMissing(path.join(projectDir, "assets"));
  await assertMissing(path.join(projectDir, "public"));
  await assertMissing(path.join(projectDir, "vendor"));
  await assertMissing(path.join(projectDir, "_locales"));

  await fs.mkdir(path.join(projectDir, "vendor"), { recursive: true });
  await fs.mkdir(path.join(projectDir, "assets"), { recursive: true });
  await fs.writeFile(path.join(projectDir, "vendor", "helper.js"), "globalThis.userextHelperLoaded = true;\n");
  await fs.writeFile(path.join(projectDir, "assets", "panel.css"), "body { color: red; }\n");
  const userscriptPath = path.join(projectDir, "src", "hello.user.js");
  const userscript = await fs.readFile(userscriptPath, "utf8");
  await fs.writeFile(
    userscriptPath,
    userscript.replace(
      "// @grant        GM_setValue",
      "// @grant        GM_setValue\n// @require      ../vendor/helper.js\n// @resource     panelCss ../assets/panel.css"
    )
  );
  await runCli(["build", "--cwd", projectDir], io);

  const chromeManifestPath = path.join(projectDir, "dist", "chrome", "manifest.json");
  const firefoxManifestPath = path.join(projectDir, "dist", "firefox", "manifest.json");
  const safariManifestPath = path.join(projectDir, "dist", "safari", "manifest.json");
  const idsPath = path.join(projectDir, ".userext", "ids.json");
  const keyPath = path.join(projectDir, ".userext", "keys", "chrome.pem");

  const chromeManifest = JSON.parse(await fs.readFile(chromeManifestPath, "utf8"));
  const firefoxManifest = JSON.parse(await fs.readFile(firefoxManifestPath, "utf8"));
  const safariManifest = JSON.parse(await fs.readFile(safariManifestPath, "utf8"));
  const ids = JSON.parse(await fs.readFile(idsPath, "utf8"));
  const key = await fs.readFile(keyPath, "utf8");

  assert.equal(chromeManifest.manifest_version, 3);
  assert.ok(chromeManifest.key);
  assert.equal(chromeManifest.action, undefined);
  assert.equal(chromeManifest.options_ui, undefined);
  assert.equal(chromeManifest.default_locale, undefined);
  assert.equal(chromeManifest.icons, undefined);
  assert.ok(chromeManifest.content_scripts[0].js.includes("userext-runtime.js"));
  assert.ok(chromeManifest.content_scripts[0].js.some((file) => file.endsWith("/helper.js")));
  assert.ok(chromeManifest.web_accessible_resources[0].resources.includes("assets/userscript/https-example-com-userext-demo-hello/panel.css"));
  assert.ok(firefoxManifest.browser_specific_settings.gecko.id.endsWith("@userext.local"));
  assert.ok(safariManifest.browser_specific_settings.safari.strict_min_version);
  assert.ok(ids.firefoxAddonId);
  assert.match(key, /BEGIN PRIVATE KEY/);

  await fs.access(path.join(projectDir, "dist", "demo-chrome-0.1.0.zip"));
  await fs.access(path.join(projectDir, "dist", "demo-firefox-0.1.0.xpi"));
  await fs.access(path.join(projectDir, "dist", "demo-safari-0.1.0-webextension.zip"));
  await fs.access(path.join(projectDir, "dist", "chrome", "assets", "userscript", "https-example-com-userext-demo-hello", "panel.css"));
  await fs.access(path.join(projectDir, "dist", "chrome", "vendor", "userscript", "https-example-com-userext-demo-hello", "helper.js"));

  const crxInfo = await readCrxInfo(path.join(projectDir, "dist", "demo-chrome-0.1.0.crx"));
  assert.equal(crxInfo.version, 3);
  assert.ok(crxInfo.headerSize > 0);

  await runCli(["build", "--cwd", projectDir, "--target", "chrome"], io);
  const retainedIds = JSON.parse(await fs.readFile(idsPath, "utf8"));
  assert.equal(retainedIds.firefoxAddonId, ids.firefoxAddonId);
}

async function testFullInitScaffolding() {
  const projectDir = path.join(tmpRoot, "full-demo");
  await runCli(["init", projectDir, "--full", "--yes"], io);
  await runCli(["build", "--cwd", projectDir], io);

  const chromeManifest = JSON.parse(
    await fs.readFile(path.join(projectDir, "dist", "chrome", "manifest.json"), "utf8")
  );

  assert.equal(chromeManifest.action.default_popup, "popup.html");
  assert.equal(chromeManifest.options_ui.page, "options.html");
  assert.equal(chromeManifest.default_locale, "en");
  assert.equal(chromeManifest.icons["128"], "assets/icons/icon-128.png");
  assert.equal(chromeManifest.action.default_icon["48"], "assets/icons/icon-48.png");

  await fs.access(path.join(projectDir, "dist", "chrome", "assets", "icons", "icon-128.png"));
  await fs.access(path.join(projectDir, "dist", "chrome", "popup.html"));
  await fs.access(path.join(projectDir, "dist", "chrome", "_locales", "en", "messages.json"));
}

async function assertMissing(filePath) {
  try {
    await fs.access(filePath);
  } catch {
    return;
  }
  assert.fail(`${filePath} should not exist`);
}
