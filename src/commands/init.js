import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline/promises";
import { createDefaultIcons } from "../assets.js";
import { DEFAULT_CONFIG_FILE } from "../config.js";
import { ensureDir, pathExists, writeJson } from "../files.js";
import { step, warn } from "../ui.js";

export async function initProject(parsed, io) {
  const targetDir = path.resolve(parsed.flags.cwd || parsed.positionals[0] || process.cwd());
  const force = Boolean(parsed.flags.force);

  await ensureDir(targetDir);
  const configPath = path.join(targetDir, DEFAULT_CONFIG_FILE);

  if ((await pathExists(configPath)) && !force) {
    throw new Error(`${DEFAULT_CONFIG_FILE} already exists in ${targetDir}. Use --force to overwrite it.`);
  }

  const projectName = path.basename(targetDir) || "my-userext";
  const features = await selectInitFeatures(parsed, io);
  const config = createConfig(projectName, features);

  await writeJson(configPath, config);
  await ensureDir(path.join(targetDir, "src"));

  await writeIfMissing(
    path.join(targetDir, "src", "hello.user.js"),
    sampleUserscript(config.name),
    force
  );

  if (features.icons) {
    await ensureDir(path.join(targetDir, "assets", "icons"));
    await createDefaultIcons(path.join(targetDir, "assets", "icons"), config.name);
  }

  if (features.public) {
    await ensureDir(path.join(targetDir, "public"));
    await writeIfMissing(path.join(targetDir, "public", "popup.html"), popupHtml(config.name), force);
    await writeIfMissing(path.join(targetDir, "public", "options.html"), optionsHtml(config.name), force);
    await writeIfMissing(path.join(targetDir, "public", "userext-page.css"), pageCss(), force);
    await writeIfMissing(path.join(targetDir, "public", "README.md"), publicReadme(), force);
  }

  if (features.vendor) {
    await ensureDir(path.join(targetDir, "vendor"));
    await writeIfMissing(path.join(targetDir, "vendor", "README.md"), vendorReadme(), force);
  }

  if (features.locales) {
    await ensureDir(path.join(targetDir, "_locales", "en"));
    await writeIfMissing(path.join(targetDir, "_locales", "en", "messages.json"), localeMessages(config.name), force);
  }

  await writeIfMissing(path.join(targetDir, ".gitignore"), gitignore(), force);
  await writeIfMissing(path.join(targetDir, "README.md"), projectReadme(config.name, features), force);

  step(io, `Initialized ${projectName} in ${targetDir}`);
  io.out("");
  io.out("Included:");
  io.out(`  ${featureSummary(features)}`);
  io.out("");
  io.out("Next:");
  io.out("  npx userext build");
  io.out("  Load dist/chrome in Chrome, dist/firefox in Firefox, or package dist/*.crx and dist/*.xpi.");

  if (!parsed.flags.yes && !io.isTty) {
    warn(io, "Non-interactive mode detected; minimal defaults were used.");
  }
}

async function selectInitFeatures(parsed, io) {
  const flags = parsed.flags;
  const explicitFeatures = {
    icons: Boolean(flags.icons),
    public: Boolean(flags.public || flags.pages || flags.popup || flags.options),
    vendor: Boolean(flags.vendor),
    locales: Boolean(flags.locales || flags.i18n),
    manifest: Boolean(flags.manifest)
  };

  if (flags.full || flags.suite || flags.professional) {
    return {
      icons: true,
      public: true,
      vendor: true,
      locales: true,
      manifest: true
    };
  }

  if (Object.values(explicitFeatures).some(Boolean)) {
    if (explicitFeatures.public) explicitFeatures.manifest = true;
    return explicitFeatures;
  }

  if (flags.minimal || flags.yes || !io.isTty) {
    return minimalFeatures();
  }

  return promptForFeatures();
}

async function promptForFeatures() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    const mode = await ask(
      rl,
      "Initialize optional extension scaffolding? [none/full/custom] (none): ",
      "none"
    );

    if (mode === "full" || mode === "f") {
      return {
        icons: true,
        public: true,
        vendor: true,
        locales: true,
        manifest: true
      };
    }

    if (mode !== "custom" && mode !== "c") return minimalFeatures();

    const icons = await askYesNo(rl, "Add assets/icons with generated extension icons? [y/N] ");
    const publicPages = await askYesNo(rl, "Add public popup/options pages? [y/N] ");
    const vendor = await askYesNo(rl, "Add vendor folder for local libraries? [y/N] ");
    const locales = await askYesNo(rl, "Add _locales/en/messages.json? [y/N] ");
    const manifest = publicPages || await askYesNo(rl, "Add manifest override section? [y/N] ");

    return {
      icons,
      public: publicPages,
      vendor,
      locales,
      manifest
    };
  } finally {
    rl.close();
  }
}

function createConfig(projectName, features) {
  const config = {
    name: toTitle(projectName),
    version: "0.1.0",
    description: "A browser extension built from userscripts.",
    author: "",
    homepageUrl: "",
    sourceDir: "src",
    outDir: "dist",
    stateDir: ".userext",
    targets: ["chrome", "firefox", "safari"],
    browserDefaults: {
      permissions: ["storage"],
      hostPermissions: []
    }
  };

  if (features.icons) {
    config.assetsDir = "assets";
    config.icons = {
      "16": "icons/icon-16.png",
      "32": "icons/icon-32.png",
      "48": "icons/icon-48.png",
      "96": "icons/icon-96.png",
      "128": "icons/icon-128.png",
      "256": "icons/icon-256.png"
    };
  }

  if (features.public) config.publicDir = "public";
  if (features.vendor) config.vendorDir = "vendor";
  if (features.locales) {
    config.localesDir = "_locales";
    config.defaultLocale = "en";
  }

  if (features.manifest) {
    config.manifest = {
      action: {
        default_title: toTitle(projectName),
      }
    };

    if (features.public) {
      config.manifest.action.default_popup = "popup.html";
      config.manifest.options_ui = {
        page: "options.html",
        open_in_tab: true
      };
    }

    config.targetOverrides = {
      firefox: {
        manifest: {
          browser_specific_settings: {
            gecko: {
              strict_min_version: "109.0"
            }
          }
        }
      },
      safari: {
        manifest: {
          browser_specific_settings: {
            safari: {
              strict_min_version: "17.0"
            }
          }
        }
      }
    };
  }

  return config;
}

async function writeIfMissing(filePath, content, force = false) {
  if (!force && (await pathExists(filePath))) return;
  await ensureDir(path.dirname(filePath));
  await fs.writeFile(filePath, content);
}

function sampleUserscript(projectName) {
  return `// ==UserScript==
// @name         ${projectName} Hello
// @namespace    https://example.com/userext
// @version      0.1.0
// @description  A tiny userscript compiled by userext.
// @author       
// @match        https://example.com/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(async () => {
  const key = "userext-hello-count";
  const current = Number(await GM_getValue(key, 0));
  await GM_setValue(key, current + 1);
  console.log("[userext] hello from ${projectName}", { visits: current + 1 });
})();
`;
}

function gitignore() {
  return `node_modules
dist
.userext/keys
.DS_Store
`;
}

function publicReadme() {
  return `Files in public/ are copied to the extension root.
Use this for popup pages, options pages, static HTML, or files referenced directly by manifest overrides.
`;
}

function popupHtml(projectName) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${projectName}</title>
    <link rel="stylesheet" href="userext-page.css">
  </head>
  <body>
    <main>
      <h1>${projectName}</h1>
      <p>Extension scripts are active on configured pages.</p>
    </main>
  </body>
</html>
`;
}

function optionsHtml(projectName) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${projectName} Options</title>
    <link rel="stylesheet" href="userext-page.css">
  </head>
  <body>
    <main>
      <h1>${projectName} Options</h1>
      <p>Add your extension settings UI here.</p>
    </main>
  </body>
</html>
`;
}

function pageCss() {
  return `:root {
  color-scheme: light dark;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

body {
  min-width: 280px;
  margin: 0;
  color: CanvasText;
  background: Canvas;
}

main {
  padding: 16px;
}

h1 {
  margin: 0 0 8px;
  font-size: 18px;
}

p {
  margin: 0;
  line-height: 1.45;
}
`;
}

function vendorReadme() {
  return `Files in vendor/ are copied to vendor/ in each extension build.
Local @require entries can reference this folder.
`;
}

function localeMessages(projectName) {
  return `${JSON.stringify({
    extensionName: {
      message: projectName,
      description: "Extension name"
    },
    extensionDescription: {
      message: "A browser extension built from userscripts.",
      description: "Extension description"
    }
  }, null, 2)}\n`;
}

function minimalFeatures() {
  return {
    icons: false,
    public: false,
    vendor: false,
    locales: false,
    manifest: false
  };
}

async function ask(rl, question, fallback) {
  const answer = (await rl.question(question)).trim().toLowerCase();
  return answer || fallback;
}

async function askYesNo(rl, question) {
  const answer = await ask(rl, question, "n");
  return answer === "y" || answer === "yes";
}

function featureSummary(features) {
  const names = ["userscript source"];
  if (features.icons) names.push("icons");
  if (features.public) names.push("public pages");
  if (features.vendor) names.push("vendor folder");
  if (features.locales) names.push("locales");
  if (features.manifest) names.push("manifest overrides");
  return names.join(", ");
}

function projectReadme(projectName, features) {
  const optional = [];
  if (features.icons) optional.push("extension icons in `assets/icons/`");
  if (features.public) optional.push("popup/options pages in `public/`");
  if (features.vendor) optional.push("local libraries in `vendor/`");
  if (features.locales) optional.push("locale messages in `_locales/`");

  return `# ${projectName}

This project uses [userext](https://github.com/calganaygun/userext) to build browser extensions from standard \`.user.js\` userscripts.

## Commands

\`\`\`sh
npx userext build
npx userext doctor
npx userext clean
\`\`\`

Put one or more userscripts in \`src/*.user.js\`.
${optional.length ? `\nThis project also includes ${optional.join(", ")}.\n` : ""}

Builds are written to \`dist/\`. Stable browser IDs and signing material are retained under \`.userext/\`.
`;
}

function toTitle(value) {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ") || "Userext Project";
}
