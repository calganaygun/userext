import fs from "node:fs/promises";
import path from "node:path";
import { slugify } from "./files.js";

const HEADER_START = /^\s*\/\/\s*==UserScript==\s*$/;
const HEADER_END = /^\s*\/\/\s*==\/UserScript==\s*$/;
const HEADER_LINE = /^\s*\/\/\s*@([^\s]+)\s*(.*)$/;

const ARRAY_KEYS = new Set([
  "match",
  "include",
  "exclude",
  "grant",
  "require",
  "resource",
  "connect"
]);

export async function findUserscripts(sourceDir) {
  const entries = await walk(sourceDir);
  return entries
    .filter((filePath) => filePath.endsWith(".user.js"))
    .sort((a, b) => a.localeCompare(b));
}

export async function parseUserscript(filePath, sourceDir) {
  const source = await fs.readFile(filePath, "utf8");
  const meta = parseHeader(source, filePath);
  const name = first(meta.name) || path.basename(filePath, ".user.js");
  const namespace = first(meta.namespace) || "";
  const id = slugify(`${namespace}-${name}`);
  const relativePath = path.relative(sourceDir, filePath).replaceAll(path.sep, "/");

  return {
    id,
    name,
    filePath,
    relativePath,
    outputFile: `${id}.user.js`,
    source,
    meta,
    contentScript: toContentScript(meta, `${id}.user.js`)
  };
}

export function parseHeader(source, filePath = "userscript") {
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex((line) => HEADER_START.test(line));
  if (start === -1) {
    throw new Error(`${filePath} is missing a // ==UserScript== metadata header.`);
  }

  const meta = {};
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (HEADER_END.test(line)) return meta;
    const match = line.match(HEADER_LINE);
    if (!match) continue;

    const key = match[1].trim();
    const value = match[2].trim();
    if (ARRAY_KEYS.has(key)) {
      if (!meta[key]) meta[key] = [];
      meta[key].push(value);
    } else if (meta[key] === undefined) {
      meta[key] = value;
    } else if (Array.isArray(meta[key])) {
      meta[key].push(value);
    } else {
      meta[key] = [meta[key], value];
    }
  }

  throw new Error(`${filePath} has an unterminated userscript metadata header.`);
}

export function first(value) {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function list(value) {
  if (value === undefined || value === "") return [];
  return Array.isArray(value) ? value.filter(Boolean) : [value];
}

function toContentScript(meta, jsFile) {
  const matches = list(meta.match);
  const includes = list(meta.include);
  if (matches.length === 0 && includes.length === 0) {
    throw new Error(`Userscript "${first(meta.name) || jsFile}" needs at least one @match or @include rule.`);
  }

  const contentScript = {
    matches: matches.length ? matches : ["<all_urls>"],
    js: [jsFile],
    run_at: normalizeRunAt(first(meta["run-at"])),
    all_frames: first(meta.noframes) === undefined
  };

  if (includes.length) contentScript.include_globs = includes;
  const excludeMatches = list(meta.exclude);
  if (excludeMatches.length) {
    const manifestMatches = excludeMatches.filter(isManifestMatchPattern);
    const globs = excludeMatches.filter((rule) => !isManifestMatchPattern(rule));
    if (manifestMatches.length) contentScript.exclude_matches = manifestMatches;
    if (globs.length) contentScript.exclude_globs = globs;
  }

  return contentScript;
}

function normalizeRunAt(value) {
  if (value === "document-start") return "document_start";
  if (value === "document-end") return "document_end";
  if (value === "document-idle") return "document_idle";
  return "document_idle";
}

function isManifestMatchPattern(value) {
  return value === "<all_urls>" || /^(http|https|file|\*):\/\/(\*|(\*\.)?[^/*]+)\/.*$/.test(value);
}

async function walk(dirPath) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const filePath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) files.push(...await walk(filePath));
    else files.push(filePath);
  }
  return files;
}
