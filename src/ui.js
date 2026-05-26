const styles = {
  reset: "\u001b[0m",
  bold: "\u001b[1m",
  dim: "\u001b[2m",
  green: "\u001b[32m",
  yellow: "\u001b[33m",
  cyan: "\u001b[36m",
  red: "\u001b[31m"
};

const enabled = process.stdout.isTTY && process.env.NO_COLOR === undefined;

export const color = {
  bold: (value) => paint(value, styles.bold),
  dim: (value) => paint(value, styles.dim),
  green: (value) => paint(value, styles.green),
  yellow: (value) => paint(value, styles.yellow),
  cyan: (value) => paint(value, styles.cyan),
  red: (value) => paint(value, styles.red)
};

export function logHeader(io, title, subtitle) {
  io.out(`${color.bold(color.cyan(title))} ${color.dim("0.1.0")}`);
  if (subtitle) io.out(subtitle);
  io.out("");
}

export function step(io, message) {
  io.out(`${color.green("ok")} ${message}`);
}

export function warn(io, message) {
  io.out(`${color.yellow("warn")} ${message}`);
}

export function printTable(io, rows) {
  const width = Math.max(...rows.map(([left]) => left.length));
  for (const [left, right] of rows) {
    io.out(`  ${color.cyan(left.padEnd(width))}  ${right}`);
  }
}

function paint(value, style) {
  if (!enabled) return String(value);
  return `${style}${value}${styles.reset}`;
}
