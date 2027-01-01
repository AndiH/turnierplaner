/*
 * Führt alle Prüfungen der Website aus: Planung, YAML-Leser, Werkzeuge.
 * Aufruf: node web/tests/run.mjs   (oder: npm test, falls package.json vorhanden)
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const CHECKS = [
  ["Planung", "plan-check.mjs"],
  ["YAML-Leser", "config-check.mjs"],
  ["Seite", "page-check.mjs"],
  ["Werkzeuge", "tools-check.mjs"],
];

let failed = 0;
for (const [title, file] of CHECKS) {
  console.log(`\n=== ${title} · ${file} ===`);
  const result = spawnSync(process.execPath, [join(here, file)], { stdio: "inherit", timeout: 300000 });
  if (result.status !== 0) {
    failed += 1;
    console.log(`-> ${title} fehlgeschlagen (Exit ${result.status})`);
  }
}

console.log(`\n${CHECKS.length - failed} von ${CHECKS.length} Prüfbereichen erfolgreich.`);
process.exit(failed ? 1 : 0);
