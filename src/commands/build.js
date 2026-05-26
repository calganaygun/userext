import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { copyUserscriptResources, prepareAssets, resolveRequireFiles } from "../assets.js";
import { applyPathOverrides, loadConfig, resolveCwd } from "../config.js";
import { createCrx } from "../crx.js";
import { emptyDir, ensureDir, pathExists, writeJson } from "../files.js";
import { loadIdentity } from "../identity.js";
import { createManifest } from "../manifest.js";
import { createZip } from "../zip.js";
import { findUserscripts, list, parseUserscript } from "../userscript.js";
import { step } from "../ui.js";

const VALID_TARGETS = new Set(["chrome", "firefox", "safari"]);

export async function buildProject(parsed, io) {
  const cwd = resolveCwd(parsed);
  const config = applyPathOverrides(await loadConfig(cwd), parsed.flags);
  const targets = selectTargets(parsed.flags.target, config.targets);

  if (!(await pathExists(config.paths.sourceDir))) {
    throw new Error(`Source directory does not exist: ${config.paths.sourceDir}`);
  }

  const scriptPaths = await findUserscripts(config.paths.sourceDir);
  if (scriptPaths.length === 0) {
    throw new Error(`No .user.js files found in ${config.paths.sourceDir}`);
  }

  const scripts = [];
  for (const filePath of scriptPaths) {
    scripts.push(await parseUserscript(filePath, config.paths.sourceDir));
  }

  const identity = await loadIdentity(config);
  await ensureDir(config.paths.outDir);

  for (const target of targets) {
    await buildTarget({ config, scripts, target, identity, io });
  }

  step(io, `Built ${scripts.length} userscript${scripts.length === 1 ? "" : "s"} for ${targets.join(", ")}`);
}

async function buildTarget({ config, scripts, target, identity, io }) {
  const targetDir = path.join(config.paths.outDir, target);
  await emptyDir(targetDir);

  const targetScripts = scripts.map((script) => ({
    ...script,
    contentScript: {
      ...script.contentScript,
      js: [...script.contentScript.js]
    }
  }));

  const runtimeFile = needsRuntime(targetScripts) ? "userext-runtime.js" : null;
  if (runtimeFile) {
    for (const script of targetScripts) {
      script.contentScript.js = [runtimeFile, ...script.contentScript.js];
    }
  }

  const assetManifest = await prepareAssets(config, targetScripts, targetDir, io);

  for (const script of targetScripts) {
    const localRequires = await resolveRequireFiles(config, script, targetDir, io);
    if (localRequires.length) {
      script.contentScript.js = [
        ...script.contentScript.js.slice(0, runtimeFile ? 1 : 0),
        ...localRequires,
        ...script.contentScript.js.slice(runtimeFile ? 1 : 0)
      ];
    }
  }

  const manifest = createManifest(config, targetScripts, target, identity, assetManifest);
  if (target === "chrome") {
    manifest.key = await chromePublicKey(identity.chromeKeyPath);
  }

  await writeJson(path.join(targetDir, "manifest.json"), manifest);
  if (runtimeFile) await fs.writeFile(path.join(targetDir, runtimeFile), runtimeSource());

  for (const script of targetScripts) {
    await fs.writeFile(path.join(targetDir, script.outputFile), script.source);
    await copyUserscriptResources(config, script, targetDir, io);
  }

  if (target === "safari") {
    await writeSafariNotes(config, identity, targetDir);
  }

  await writeBuildInfo(config, targetScripts, target, targetDir);

  const artifacts = await packageTarget(config, target, targetDir, identity);
  if (artifacts.length) {
    step(io, `Packaged ${artifacts.map((artifact) => path.basename(artifact)).join(", ")}`);
  }

  step(io, `Wrote ${config.outDir}/${target}`);
}

async function packageTarget(config, target, targetDir, identity) {
  const baseName = packageName(config, target);
  const artifacts = [];

  if (target === "chrome") {
    const zipPath = path.join(config.paths.outDir, `${baseName}.zip`);
    const crxPath = path.join(config.paths.outDir, `${baseName}.crx`);
    await createZip(targetDir, zipPath);
    await createCrx(zipPath, crxPath, identity.chromeKeyPath);
    artifacts.push(zipPath, crxPath);
  } else if (target === "firefox") {
    const xpiPath = path.join(config.paths.outDir, `${baseName}.xpi`);
    await createZip(targetDir, xpiPath);
    artifacts.push(xpiPath);
  } else if (target === "safari") {
    const zipPath = path.join(config.paths.outDir, `${baseName}-webextension.zip`);
    await createZip(targetDir, zipPath);
    artifacts.push(zipPath);
  }

  return artifacts;
}

function selectTargets(rawTarget, configuredTargets) {
  const targets = rawTarget ? String(rawTarget).split(",") : configuredTargets;
  const normalized = targets.map((target) => target.trim()).filter(Boolean);
  for (const target of normalized) {
    if (!VALID_TARGETS.has(target)) {
      throw new Error(`Invalid target "${target}". Expected one of: chrome, firefox, safari.`);
    }
  }
  return normalized;
}

function needsRuntime(scripts) {
  return scripts.some((script) => list(script.meta.grant).some((grant) => [
    "GM_getValue",
    "GM_setValue",
    "GM_deleteValue",
    "GM_listValues"
  ].includes(grant)));
}

function runtimeSource() {
  return `"use strict";

if (!globalThis.__userextRuntimeInstalled) {
  globalThis.__userextRuntimeInstalled = true;
  globalThis.__userextStorage = {
    get(keys) {
      return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
    },
    set(values) {
      return new Promise((resolve) => chrome.storage.local.set(values, resolve));
    },
    remove(keys) {
      return new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
    }
  };

  globalThis.GM_getValue = async (key, fallbackValue) => {
    const values = await globalThis.__userextStorage.get([key]);
    return Object.hasOwn(values, key) ? values[key] : fallbackValue;
  };

  globalThis.GM_setValue = async (key, value) => {
    await globalThis.__userextStorage.set({ [key]: value });
  };

  globalThis.GM_deleteValue = async (key) => {
    await globalThis.__userextStorage.remove([key]);
  };

  globalThis.GM_listValues = async () => {
    const values = await globalThis.__userextStorage.get(null);
    return Object.keys(values);
  };
}
`;
}

async function writeSafariNotes(config, identity, targetDir) {
  const notes = `# Safari build notes

userext generated a Safari Web Extension-compatible source folder.

Bundle identifier retained for this project:

\`\`\`
${identity.ids.safariBundleId}
\`\`\`

Safari distribution still requires Apple's native signing and packaging flow. Import or wrap this folder with Xcode's Safari Web Extension tooling, then sign with your Apple Developer identity.
`;
  await fs.writeFile(path.join(targetDir, "SAFARI.md"), notes);
}

async function writeBuildInfo(config, scripts, target, targetDir) {
  await writeJson(path.join(targetDir, "userext-build.json"), {
    target,
    project: config.name,
    version: config.version,
    builtAt: new Date().toISOString(),
    packageBaseName: packageName(config, target),
    scripts: scripts.map((script) => ({
      name: script.name,
      file: script.relativePath,
      output: script.outputFile,
      matches: script.contentScript.matches
    }))
  });
}

async function chromePublicKey(keyPath) {
  const privatePem = await fs.readFile(keyPath, "utf8");
  const publicKey = crypto.createPublicKey(privatePem).export({
    type: "spki",
    format: "der"
  });
  return publicKey.toString("base64");
}

function packageName(config, target) {
  return `${config.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}-${target}-${config.version}`;
}
