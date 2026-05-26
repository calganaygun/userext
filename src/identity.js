import crypto from "node:crypto";
import path from "node:path";
import { ensureDir, pathExists, readJson, writeJson } from "./files.js";

export async function loadIdentity(config) {
  const idsPath = path.join(config.paths.stateDir, "ids.json");
  const keyPath = path.join(config.paths.stateDir, "keys", "chrome.pem");
  await ensureDir(path.dirname(keyPath));

  let ids;
  if (await pathExists(idsPath)) {
    ids = await readJson(idsPath);
  } else {
    ids = {
      firefoxAddonId: `${crypto.randomUUID()}@userext.local`,
      safariBundleId: `app.userext.${crypto.randomUUID().replaceAll("-", "")}`,
      createdAt: new Date().toISOString()
    };
    await writeJson(idsPath, ids);
  }

  if (!(await pathExists(keyPath))) {
    const { privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: {
        type: "pkcs8",
        format: "pem"
      },
      publicKeyEncoding: {
        type: "spki",
        format: "pem"
      }
    });
    await writeJson(path.join(config.paths.stateDir, "keys", "README.json"), {
      chrome: "chrome.pem is retained so the generated Chrome extension keeps a stable extension id when loaded unpacked or packed by Chrome."
    });
    await import("node:fs/promises").then((fs) => fs.writeFile(keyPath, privateKey, { mode: 0o600 }));
  }

  return { ids, chromeKeyPath: keyPath };
}
