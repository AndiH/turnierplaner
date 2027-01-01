/*
 * Prüft die Werkzeuge: Pages-Build (ohne Testdateien) und den PDF-Druck der Website.
 * Aufruf: node web/tests/tools-check.mjs
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSite } from "../../tools/build-site.mjs";
import { findBrowser, pageCount } from "../../tools/web-to-pdf.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
let failures = 0;

// --- 1) Pages-Build -------------------------------------------------------- #
const siteDir = join(mkdtempSync(join(tmpdir(), "site-")), "site");
const site = buildSite(join(root, "web"), siteDir);
const names = new Set(site);
const required = ["index.html", "style.css", "app.js", "planer.js", "config-io.js"];
const missing = required.filter((name) => !names.has(name));
const leftovers = site.filter((name) => name.endsWith(".mjs") || name.endsWith(".json") || name.startsWith("tests"));
const hasNojekyll = existsSync(join(siteDir, ".nojekyll"));
if (missing.length || leftovers.length || !hasNojekyll) {
  failures += 1;
  console.log(
    `FEHLER Pages-Build: fehlend ${JSON.stringify(missing)}, unerwünscht ${JSON.stringify(leftovers)}, ` +
      `.nojekyll: ${hasNojekyll}`
  );
} else {
  console.log(`ok   Pages-Build: ${site.length} Dateien (${site.join(", ")}), keine Testdateien`);
}

// --- 2) PDF-Druck der Website ---------------------------------------------- #
const browser = findBrowser();
if (!browser) {
  console.log("übersprungen: PDF-Druck (kein Chrome/Chromium gefunden)");
} else {
  // Ausgabeverzeichnis absichtlich noch nicht vorhanden: der Drucker muss es anlegen.
  const target = join(mkdtempSync(join(tmpdir(), "pdf-")), "neu", "spielplan.pdf");
  const result = spawnSync(
    process.execPath,
    [join(root, "tools", "web-to-pdf.mjs"), "--config", join(root, "config.example.yaml"), "--output", target],
    { cwd: root, encoding: "utf8", timeout: 180000 }
  );
  const pages = existsSync(target) ? pageCount(target) : 0;
  if (result.status !== 0 || pages < 4) {
    failures += 1;
    console.log(`FEHLER PDF-Druck: Status ${result.status}, ${pages} Seiten`);
    console.log(String(result.stdout || "").trim());
    console.log(String(result.stderr || "").trim());
  } else {
    console.log(`ok   PDF-Druck: ${pages} Seiten, ohne Kopf-/Fußzeile (${browser.split("/").pop()})`);
  }
}

if (failures) {
  console.log(`\n${failures} Prüfung(en) fehlgeschlagen.`);
  process.exit(1);
}
console.log("\nWerkzeuge arbeiten wie erwartet.");
