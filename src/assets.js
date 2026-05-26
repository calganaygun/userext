import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { copyDir, ensureDir, listFiles, pathExists } from "./files.js";
import { first, list } from "./userscript.js";

const ICON_SIZES = ["16", "19", "32", "38", "48", "64", "96", "128", "256", "512"];
const ICON_EXTENSIONS = [".png", ".svg", ".jpg", ".jpeg", ".webp"];
const COPY_OPTIONS = { ignore: ["README.md", ".gitkeep", ".DS_Store"] };

export async function prepareAssets(config, scripts, targetDir, io) {
  const copied = [];

  copied.push(...await copyDir(config.paths.assetsDir, path.join(targetDir, "assets"), COPY_OPTIONS));
  copied.push(...await copyDir(config.paths.publicDir, targetDir, COPY_OPTIONS));
  copied.push(...await copyDir(config.paths.vendorDir, path.join(targetDir, "vendor"), COPY_OPTIONS));
  copied.push(...await copyDir(config.paths.localesDir, path.join(targetDir, "_locales"), COPY_OPTIONS));

  const icons = await resolveIcons(config, scripts, targetDir, io);
  const webAccessibleResources = await resolveWebAccessibleResources(config, scripts, targetDir, io);

  return {
    copied,
    icons,
    webAccessibleResources,
    hasLocales: copied.some((filePath) => filePath.includes(`${path.sep}_locales${path.sep}`))
  };
}

export async function resolveRequireFiles(config, script, targetDir, io) {
  const files = [];
  for (const entry of list(script.meta.require)) {
    if (/^https?:\/\//.test(entry)) {
      io?.out?.(`warn Remote @require is not bundled yet: ${entry}`);
      continue;
    }

    const resolved = await resolveProjectFile(config, script, entry);
    if (!resolved) {
      io?.out?.(`warn Local @require not found: ${entry}`);
      continue;
    }

    const targetPath = path.join("vendor", "userscript", script.id, path.basename(resolved));
    await copyProjectFile(resolved, path.join(targetDir, targetPath));
    files.push(toManifestPath(targetPath));
  }

  return files;
}

export async function copyUserscriptResources(config, script, targetDir, io) {
  for (const entry of userscriptAssetRefs(script)) {
    if (!entry || /^https?:\/\//.test(entry)) continue;
    const resolved = await resolveProjectFile(config, script, entry);
    if (!resolved) {
      io?.out?.(`warn Local userscript asset not found: ${entry}`);
      continue;
    }

    const targetPath = path.join("assets", "userscript", script.id, path.basename(resolved));
    await copyProjectFile(resolved, path.join(targetDir, targetPath));
  }
}

export async function createDefaultIcons(iconsDir, projectName) {
  await ensureDir(iconsDir);
  const sizes = [16, 32, 48, 96, 128, 256];
  for (const size of sizes) {
    await fs.writeFile(path.join(iconsDir, `icon-${size}.png`), createPng(size, projectName));
  }
}

async function resolveIcons(config, scripts, targetDir, io) {
  const icons = {};
  const configIcons = normalizeConfiguredIcons(config);
  for (const [size, iconPath] of Object.entries(configIcons)) {
    const copied = await copyIcon(config, iconPath, targetDir, io);
    if (copied) icons[size] = copied;
  }

  if (Object.keys(icons).length === 0) {
    const discovered = await discoverIcons(config);
    for (const [size, iconPath] of Object.entries(discovered)) {
      icons[size] = iconPath;
    }
  }

  if (Object.keys(icons).length === 0) {
    for (const script of scripts) {
      const scriptIcon = first(script.meta.icon) || first(script.meta.iconURL) || first(script.meta.defaulticon);
      if (!scriptIcon || /^https?:\/\//.test(scriptIcon)) continue;
      const resolved = await resolveProjectFile(config, script, scriptIcon);
      if (!resolved) continue;
      const targetPath = path.join("assets", "icons", path.basename(resolved));
      await copyProjectFile(resolved, path.join(targetDir, targetPath));
      icons["128"] = toManifestPath(targetPath);
      break;
    }
  }

  return icons;
}

async function resolveWebAccessibleResources(config, scripts, targetDir, io) {
  const resources = new Set(config.manifest.webAccessibleResources || []);

  for (const script of scripts) {
    for (const entry of list(script.meta.resource)) {
      const [, resourcePath] = entry.split(/\s+/, 2);
      if (!resourcePath || /^https?:\/\//.test(resourcePath)) continue;
      const resolved = await resolveProjectFile(config, script, resourcePath);
      if (!resolved) {
        io?.out?.(`warn Local @resource not found: ${resourcePath}`);
        continue;
      }
      const targetPath = path.join("assets", "userscript", script.id, path.basename(resolved));
      await copyProjectFile(resolved, path.join(targetDir, targetPath));
      resources.add(toManifestPath(targetPath));
    }
  }

  return [...resources].sort();
}

function normalizeConfiguredIcons(config) {
  if (Object.keys(config.icons || {}).length) {
    return Object.fromEntries(Object.entries(config.icons).map(([size, iconPath]) => [String(size), iconPath]));
  }

  if (config.icon) {
    return { 128: config.icon };
  }

  return {};
}

async function discoverIcons(config) {
  const icons = {};
  const iconsDir = path.join(config.paths.assetsDir, "icons");
  const files = await listFiles(iconsDir);
  for (const filePath of files) {
    const parsed = path.parse(filePath);
    if (!ICON_EXTENSIONS.includes(parsed.ext.toLowerCase())) continue;
    const size = iconSizeFromName(parsed.name);
    if (!size || icons[size]) continue;
    icons[size] = toManifestPath(path.join("assets", "icons", path.relative(iconsDir, filePath)));
  }
  return icons;
}

async function copyIcon(config, iconPath, targetDir, io) {
  if (/^https?:\/\//.test(iconPath)) {
    io?.out?.(`warn Remote icon is not bundled: ${iconPath}`);
    return null;
  }

  const candidates = [
    path.resolve(config.paths.cwd, iconPath),
    path.resolve(config.paths.assetsDir, iconPath),
    path.resolve(config.paths.assetsDir, "icons", iconPath)
  ];

  for (const candidate of candidates) {
    if (!(await pathExists(candidate))) continue;
    const relative = path.relative(config.paths.assetsDir, candidate);
    const targetPath = relative.startsWith("..")
      ? path.join("assets", "icons", path.basename(candidate))
      : path.join("assets", relative);
    await copyProjectFile(candidate, path.join(targetDir, targetPath));
    return toManifestPath(targetPath);
  }

  io?.out?.(`warn Configured icon not found: ${iconPath}`);
  return null;
}

function userscriptAssetRefs(script) {
  const resources = list(script.meta.resource)
    .map((entry) => entry.split(/\s+/, 2)[1])
    .filter(Boolean);
  return [
    ...list(script.meta.icon),
    ...list(script.meta.iconURL),
    ...list(script.meta.defaulticon),
    ...resources
  ];
}

async function resolveProjectFile(config, script, filePath) {
  const candidates = [
    path.resolve(path.dirname(script.filePath), filePath),
    path.resolve(config.paths.sourceDir, filePath),
    path.resolve(config.paths.vendorDir, filePath),
    path.resolve(config.paths.assetsDir, filePath),
    path.resolve(config.paths.cwd, filePath)
  ];

  for (const candidate of candidates) {
    if (await pathExists(candidate)) return candidate;
  }

  return null;
}

async function copyProjectFile(from, to) {
  await ensureDir(path.dirname(to));
  await fs.copyFile(from, to);
}

function iconSizeFromName(name) {
  const match = name.match(/(?:^|[-_])(\d{2,3})(?:$|[-_])/);
  if (match && ICON_SIZES.includes(match[1])) return match[1];
  if (name === "icon") return "128";
  return null;
}

function toManifestPath(filePath) {
  return filePath.replaceAll(path.sep, "/");
}

function createPng(size, projectName) {
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;

  const color = colorFromName(projectName);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const offset = row + 1 + x * 4;
      const edge = x < size * 0.16 || y < size * 0.16 || x > size * 0.84 || y > size * 0.84;
      raw[offset] = edge ? 255 : color[0];
      raw[offset + 1] = edge ? 255 : color[1];
      raw[offset + 2] = edge ? 255 : color[2];
      raw[offset + 3] = 255;
    }
  }

  return Buffer.concat([
    pngSignature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

function colorFromName(name) {
  let hash = 0;
  for (const char of name) hash = ((hash << 5) - hash + char.charCodeAt(0)) >>> 0;
  return [
    48 + (hash & 0x7f),
    48 + ((hash >> 8) & 0x7f),
    48 + ((hash >> 16) & 0x7f)
  ];
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = crc32(Buffer.concat([typeBuffer, data]));
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc, 0);
  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

const CRC_TABLE = makeCrcTable();

function makeCrcTable() {
  const table = [];
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}
