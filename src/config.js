import path from "node:path";
import { pathExists, readJson } from "./files.js";

export const DEFAULT_CONFIG_FILE = "userext.config.json";

export async function loadConfig(cwd) {
  const configPath = path.join(cwd, DEFAULT_CONFIG_FILE);
  if (!(await pathExists(configPath))) {
    throw new Error(`No ${DEFAULT_CONFIG_FILE} found in ${cwd}. Run userext init first.`);
  }

  const config = await readJson(configPath);
  return normalizeConfig(config, cwd);
}

export function normalizeConfig(config, cwd) {
  const sourceDir = config.sourceDir || "src";
  const assetsDir = config.assetsDir || "assets";
  const publicDir = config.publicDir || "public";
  const vendorDir = config.vendorDir || "vendor";
  const localesDir = config.localesDir || "_locales";
  const outDir = config.outDir || "dist";
  const stateDir = config.stateDir || ".userext";
  const targets = config.targets || ["chrome", "firefox", "safari"];
  const browserDefaults = config.browserDefaults || {};
  const manifest = config.manifest || {};
  const targetOverrides = config.targetOverrides || {};

  return {
    name: config.name || "Userext Project",
    version: config.version || "0.1.0",
    description: config.description || "",
    author: config.author || "",
    homepageUrl: config.homepageUrl || "",
    defaultLocale: config.defaultLocale || "",
    icon: config.icon || "",
    icons: config.icons || {},
    sourceDir,
    assetsDir,
    publicDir,
    vendorDir,
    localesDir,
    outDir,
    stateDir,
    targets,
    browserDefaults,
    manifest,
    targetOverrides,
    paths: {
      cwd,
      sourceDir: path.resolve(cwd, sourceDir),
      assetsDir: path.resolve(cwd, assetsDir),
      publicDir: path.resolve(cwd, publicDir),
      vendorDir: path.resolve(cwd, vendorDir),
      localesDir: path.resolve(cwd, localesDir),
      outDir: path.resolve(cwd, outDir),
      stateDir: path.resolve(cwd, stateDir)
    }
  };
}

export function resolveCwd(parsed) {
  return path.resolve(parsed.flags.cwd || process.cwd());
}

export function applyPathOverrides(config, flags) {
  const next = { ...config, paths: { ...config.paths } };
  if (flags.sourceDir) {
    next.sourceDir = flags.sourceDir;
    next.paths.sourceDir = path.resolve(config.paths.cwd, flags.sourceDir);
  }
  if (flags.assetsDir) {
    next.assetsDir = flags.assetsDir;
    next.paths.assetsDir = path.resolve(config.paths.cwd, flags.assetsDir);
  }
  if (flags.publicDir) {
    next.publicDir = flags.publicDir;
    next.paths.publicDir = path.resolve(config.paths.cwd, flags.publicDir);
  }
  if (flags.vendorDir) {
    next.vendorDir = flags.vendorDir;
    next.paths.vendorDir = path.resolve(config.paths.cwd, flags.vendorDir);
  }
  if (flags.localesDir) {
    next.localesDir = flags.localesDir;
    next.paths.localesDir = path.resolve(config.paths.cwd, flags.localesDir);
  }
  if (flags.outDir) {
    next.outDir = flags.outDir;
    next.paths.outDir = path.resolve(config.paths.cwd, flags.outDir);
  }
  if (flags.stateDir) {
    next.stateDir = flags.stateDir;
    next.paths.stateDir = path.resolve(config.paths.cwd, flags.stateDir);
  }
  return next;
}
