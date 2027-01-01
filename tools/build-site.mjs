#!/usr/bin/env node
/*
 * Stellt die statische Website für GitHub Pages zusammen:
 * kopiert web/ nach _site/ und lässt Testdateien weg.
 *
 *   node tools/build-site.mjs                     # -> _site/
 *   node tools/build-site.mjs --output dist
 */
import { cpSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SKIP_DIRS = new Set(["tests", "node_modules", "__pycache__"]);
const SKIP_SUFFIXES = [".mjs", ".json", ".map"];

export function buildSite(source, target) {
  if (statSync(source, { throwIfNoEntry: false }) === undefined) {
    throw new Error(`Quellordner nicht gefunden: ${source}`);
  }
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const copied = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full);
        continue;
      }
      if (SKIP_SUFFIXES.some((suffix) => entry.name.endsWith(suffix))) continue;
      const destination = join(target, relative(source, full));
      mkdirSync(dirname(destination), { recursive: true });
      cpSync(full, destination);
      copied.push(relative(source, full));
    }
  };
  walk(source);
  // .nojekyll: GitHub Pages soll die Dateien unverändert ausliefern
  writeFileSync(join(target, ".nojekyll"), "");
  return copied;
}

function main(argv) {
  let source = join(ROOT, "web");
  let target = join(ROOT, "_site");
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--source" || argv[index] === "-s") source = resolve(argv[++index]);
    else if (argv[index] === "--output" || argv[index] === "-o") target = resolve(argv[++index]);
    else if (argv[index] === "--help" || argv[index] === "-h") {
      console.log("Aufruf: node tools/build-site.mjs [--source web] [--output _site]");
      return 0;
    } else {
      console.error(`Unbekannte Option: ${argv[index]}`);
      return 2;
    }
  }
  try {
    const copied = buildSite(source, target);
    console.log(`Website zusammengestellt: ${target}`);
    copied.forEach((file) => console.log(`  ${file}`));
    console.log(`${copied.length} Datei(en) kopiert (Tests und Hilfsdaten ausgenommen)`);
    return 0;
  } catch (error) {
    console.error(error.message);
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
