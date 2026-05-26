---
name: userext
description: Use when working on a userext project that builds Chrome, Firefox, and Safari Web Extensions from standard .user.js userscripts, including project initialization, userscript metadata, assets, icons, manifests, retained extension identity, packaging, and release verification.
---

# userext

`userext` turns one or more standard `*.user.js` userscripts into professional Web Extension builds for Chrome, Firefox, and Safari.

Use this skill when a repository contains `userext.config.json`, `src/**/*.user.js`, or the user asks to initialize, build, package, migrate, debug, or improve a userext project.

## Core Workflow

1. Inspect `userext.config.json` first.
2. Inspect `src/**/*.user.js` userscript metadata headers.
3. Check optional project assets if present: `assets/`, `assets/icons/`, `public/`, `vendor/`, and `_locales/`.
4. Make focused edits.
5. Run `npx userext doctor` when validating project health.
6. Run `npx userext build` when validating generated extension output.
7. Inspect `dist/<target>/manifest.json` when changing metadata, assets, permissions, or target overrides.

Prefer the local package command when working inside the `userext` CLI repository:

```sh
node ./bin/userext.js doctor --cwd <project>
node ./bin/userext.js build --cwd <project>
```

For generated projects, use:

```sh
npx userext doctor
npx userext build
```

## Project Shape

Minimal project layout:

```text
userext.config.json
src/
  *.user.js
```

Optional professional extension layout:

```text
assets/
  icons/
public/
vendor/
_locales/
.userext/
```

- `src/`: source userscripts. Each buildable file should end in `.user.js`.
- `assets/`: optional; copied to `dist/<target>/assets`.
- `assets/icons/`: extension icons. Prefer common sizes: `16`, `32`, `48`, `96`, `128`, `256`.
- `public/`: optional; copied to extension root. Use for `popup.html`, `options.html`, CSS, or other manifest-facing static files.
- `vendor/`: optional; copied to `dist/<target>/vendor`; local `@require` files may also be sourced from here.
- `_locales/`: optional; copied as WebExtension localization files.
- `.userext/`: retained state. Do not delete casually.
- `dist/`: generated output. Usually safe to remove and rebuild.

## Identity And Release Safety

Treat `.userext/` as release-critical state.

- `.userext/ids.json` retains Firefox add-on ID and Safari bundle ID.
- `.userext/keys/chrome.pem` retains the Chrome key used to produce a stable CRX identity.
- Never regenerate or delete `.userext/` unless the user explicitly wants a new extension identity.
- `userext clean` removes build artifacts while preserving `.userext/`.

Expected package artifacts after build:

- Chrome: `dist/<name>-chrome-<version>.crx` and `.zip`
- Firefox: `dist/<name>-firefox-<version>.xpi`
- Safari: `dist/<name>-safari-<version>-webextension.zip`

Safari still requires Apple's Xcode signing and packaging flow for final distribution.

## Userscript Metadata

Each source userscript needs a standard metadata block:

```js
// ==UserScript==
// @name         Example
// @namespace    https://example.com
// @version      0.1.0
// @description  Example script
// @match        https://example.com/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==
```

Important behavior:

- Require at least one `@match` or `@include`.
- Prefer `@match` for WebExtension compatibility.
- `@include` maps to content script globs with `<all_urls>` fallback matching.
- `@exclude` is split between manifest match patterns and glob excludes.
- Local `@require` files are bundled before the userscript.
- Remote `@require` URLs are warned about, not downloaded.
- Local `@resource` files are copied and added to `web_accessible_resources`.
- Storage grants inject the userext runtime for `GM_getValue`, `GM_setValue`, `GM_deleteValue`, and `GM_listValues`.

## Config Guidance

`npx userext init` is userscript-first and creates only the minimal project unless optional features are requested. Use `--full` for the complete professional scaffold, or granular flags such as `--icons`, `--public`, `--vendor`, `--locales`, and `--manifest`.

Use `userext.config.json` for project-level behavior:

```json
{
  "name": "Example Tools",
  "version": "0.1.0",
  "sourceDir": "src",
  "assetsDir": "assets",
  "publicDir": "public",
  "vendorDir": "vendor",
  "localesDir": "_locales",
  "outDir": "dist",
  "stateDir": ".userext",
  "targets": ["chrome", "firefox", "safari"],
  "icons": {
    "16": "icons/icon-16.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  },
  "browserDefaults": {
    "permissions": ["storage"],
    "hostPermissions": []
  },
  "manifest": {
    "action": {
      "default_title": "Example Tools",
      "default_popup": "popup.html"
    }
  },
  "targetOverrides": {
    "firefox": {
      "manifest": {
        "browser_specific_settings": {
          "gecko": {
            "strict_min_version": "109.0"
          }
        }
      }
    }
  }
}
```

Rules:

- `manifest` is deep-merged into every generated manifest.
- `targetOverrides.<target>.manifest` is deep-merged after the base manifest override.
- Icon paths are resolved from `assets/`, so `icons/icon-128.png` becomes `assets/icons/icon-128.png`.
- If explicit `icons` are absent, userext discovers icon files in `assets/icons/`.

## Editing Guidance

When adding a new capability:

- Prefer config and folder conventions over hardcoded paths.
- Preserve userscript source as the source of truth.
- Keep generated files out of source folders.
- Avoid broad permissions; derive permissions from grants and config where possible.
- Keep browser-specific differences in `targetOverrides`.
- Add or update tests when changing parsing, manifest generation, assets, identity, or packaging.

When debugging a build:

- Parse errors usually come from malformed or missing `// ==UserScript==` headers.
- Missing content scripts usually mean no `@match` or `@include`.
- Missing icons usually mean the configured path is not under `assets/`, not discoverable in `assets/icons/`, or not copied to `dist/<target>/assets`.
- Unexpected extension identity changes usually mean `.userext/` was deleted or regenerated.

## Verification Checklist

For meaningful changes, verify:

```sh
npm test
npx userext doctor
npx userext build
```

Then inspect:

- `dist/chrome/manifest.json`
- `dist/firefox/manifest.json`
- `dist/safari/manifest.json`
- package artifacts in `dist/`
- retained state in `.userext/`

Inside the `userext` CLI repository, prefer:

```sh
npm test
npm --cache /private/tmp/userext-npm-cache pack --dry-run
```

Use a temporary npm cache if the user's global npm cache has permission problems.
