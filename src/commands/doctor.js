import process from "node:process";
import { applyPathOverrides, loadConfig, resolveCwd } from "../config.js";
import { pathExists } from "../files.js";
import { findUserscripts, parseUserscript } from "../userscript.js";
import { step, warn } from "../ui.js";

export async function doctorProject(parsed, io) {
  const cwd = resolveCwd(parsed);
  const config = applyPathOverrides(await loadConfig(cwd), parsed.flags);

  step(io, `Node ${process.versions.node}`);
  step(io, `Found ${config.sourceDir}`);

  if (!(await pathExists(config.paths.sourceDir))) {
    throw new Error(`Source directory is missing: ${config.paths.sourceDir}`);
  }

  const scripts = await findUserscripts(config.paths.sourceDir);
  if (scripts.length === 0) warn(io, "No .user.js files found.");

  for (const script of scripts) {
    const parsedScript = await parseUserscript(script, config.paths.sourceDir);
    step(io, `Parsed ${parsedScript.relativePath}`);
  }

  step(io, "Project is ready to build.");
}
