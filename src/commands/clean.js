import fs from "node:fs/promises";
import { applyPathOverrides, loadConfig, resolveCwd } from "../config.js";
import { step } from "../ui.js";

export async function cleanProject(parsed, io) {
  const cwd = resolveCwd(parsed);
  const config = applyPathOverrides(await loadConfig(cwd), parsed.flags);
  await fs.rm(config.paths.outDir, { recursive: true, force: true });
  step(io, `Removed ${config.outDir}. Retained ${config.stateDir} for future extension IDs and keys.`);
}
