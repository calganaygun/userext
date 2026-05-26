import process from "node:process";
import { buildProject } from "./commands/build.js";
import { cleanProject } from "./commands/clean.js";
import { doctorProject } from "./commands/doctor.js";
import { initProject } from "./commands/init.js";
import { color, logHeader, printTable } from "./ui.js";

const COMMANDS = new Set(["init", "build", "clean", "doctor", "help"]);

export async function runCli(argv, io = defaultIo()) {
  const parsed = parseArgs(argv);
  const command = parsed.command;

  if (!command || command === "help" || parsed.flags.help) {
    printHelp(io);
    return;
  }

  if (!COMMANDS.has(command)) {
    throw new Error(`Unknown command "${command}". Run userext help for usage.`);
  }

  if (parsed.flags.version) {
    io.out("userext 0.1.0");
    return;
  }

  if (command === "init") {
    await initProject(parsed, io);
    return;
  }

  if (command === "build") {
    await buildProject(parsed, io);
    return;
  }

  if (command === "clean") {
    await cleanProject(parsed, io);
    return;
  }

  if (command === "doctor") {
    await doctorProject(parsed, io);
  }
}

export function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  let command = null;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!command && !arg.startsWith("-")) {
      command = arg;
      continue;
    }

    if (arg.startsWith("--")) {
      const [rawName, rawValue] = arg.slice(2).split("=", 2);
      const name = toCamel(rawName);
      if (rawValue !== undefined) {
        flags[name] = rawValue;
      } else {
        const next = argv[index + 1];
        if (next && !next.startsWith("-")) {
          flags[name] = next;
          index += 1;
        } else {
          flags[name] = true;
        }
      }
      continue;
    }

    if (arg.startsWith("-") && arg.length > 1) {
      for (const short of arg.slice(1)) {
        if (short === "h") flags.help = true;
        else if (short === "v") flags.version = true;
        else if (short === "y") flags.yes = true;
        else throw new Error(`Unknown flag -${short}`);
      }
      continue;
    }

    positionals.push(arg);
  }

  return { command, flags, positionals };
}

function printHelp(io) {
  logHeader(io, "userext", "Build browser extensions from standard userscripts.");
  printTable(io, [
    ["init [dir]", "Create a new userext project."],
    ["build", "Build Chrome, Firefox, and Safari extension folders."],
    ["clean", "Remove build artifacts while keeping retained IDs and keys."],
    ["doctor", "Check local project health."]
  ]);
  io.out("");
  io.out(color.dim("Common flags: --cwd <dir> --out-dir <dir> --target chrome,firefox,safari --force --yes"));
  io.out(color.dim("Init flags: --minimal --full --icons --public --vendor --locales --manifest"));
}

function toCamel(value) {
  return value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

function defaultIo() {
  return {
    out: (message = "") => console.log(message),
    err: (message = "") => console.error(message),
    isTty: Boolean(process.stdout.isTTY)
  };
}
