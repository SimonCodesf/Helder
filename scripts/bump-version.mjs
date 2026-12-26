#!/usr/bin/env node
// Bump Helder's version across package.json, index.html, sw.js, and all src/*.js.
// Usage: node scripts/bump-version.mjs 3.1.64
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
const from = pkg.version;
const to = process.argv[2];

if (!to || !/^\d+\.\d+\.\d+$/.test(to)) {
  console.error(`Gebruik: node scripts/bump-version.mjs <nieuwe-versie> (huidig: ${from})`);
  process.exit(1);
}
if (from === to) {
  console.log(`Versie is al ${to}.`);
  process.exit(0);
}

const srcFiles = fs
  .readdirSync(path.join(root, "src"))
  .filter((f) => f.endsWith(".js"))
  .sort()
  .map((f) => `src/${f}`);

const files = ["package.json", "index.html", "sw.js", ...srcFiles];
let updated = 0;
for (const rel of files) {
  const full = path.join(root, rel);
  const content = fs.readFileSync(full, "utf8");
  const next = content.replaceAll(from, to);
  if (next !== content) {
    fs.writeFileSync(full, next, "utf8");
    updated++;
  }
}

console.log(`Versie bijgewerkt: ${from} → ${to} (${updated}/${files.length} bestanden).`);
