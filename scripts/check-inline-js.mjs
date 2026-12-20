import { readFileSync } from "node:fs";
import vm from "node:vm";

const file = "GraveyardShift_Game.html";
const html = readFileSync(file, "utf8");
const scriptTag = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
let checked = 0;
let match;

while ((match = scriptTag.exec(html)) !== null) {
  const attributes = match[1];
  const source = match[2];
  if (/\bsrc\s*=/.test(attributes) || !source.trim()) continue;

  checked += 1;
  try {
    new vm.Script(source, { filename: file + " (inline script " + checked + ")" });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (checked === 0) {
  console.error("No inline JavaScript blocks were found.");
  process.exitCode = 1;
} else if (process.exitCode !== 1) {
  console.log("Syntax OK: checked " + checked + " inline JavaScript block(s).");
}
