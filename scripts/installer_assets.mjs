// The Python launcher must work before Node or any packages are installed.
import { readFileSync, writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as icons from "lucide-react";

const names = [
  "AudioLines",
  "Boxes",
  "GitBranch",
  "Activity",
  "House",
  "ListChecks",
  "DatabaseBackup",
  "ArrowUpRight",
  "Network",
  "Laptop",
  "Server",
  "Terminal",
  "LayoutDashboard",
  "Download",
  "RefreshCw",
  "ChevronDown",
  "ChevronRight",
  "Check",
  "Copy",
  "CircleAlert",
  "LoaderCircle",
  "Cpu",
  "HardDrive",
  "MemoryStick",
  "Container",
  "SlidersHorizontal",
  "SquareTerminal",
  "Bot",
];
const symbols = names.map((name) => {
  const svg = renderToStaticMarkup(createElement(icons[name]));
  return `<symbol id="${name}" viewBox="0 0 24 24">${svg.slice(svg.indexOf(">") + 1, -6)}</symbol>`;
});
const css = readFileSync("src/styles.css", "utf8").match(
  /@theme\s*\{([^}]+)\}/,
)[1];
const files = {
  "installer/icons.svg": `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join("\n")}\n</svg>\n`,
  "installer/theme.css": `/* Generated from src/styles.css by scripts/installer_assets.mjs */\n:root {${css}}\n`,
};
for (const [file, data] of Object.entries(files)) {
  if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8") !== data)
      throw Error("Run node scripts/installer_assets.mjs to update " + file);
  } else writeFileSync(file, data);
}
