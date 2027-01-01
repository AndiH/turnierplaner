#!/usr/bin/env node
/*
 * Druckt die Website als PDF – ohne Kopf- und Fußzeile des Browsers.
 *
 *   node tools/web-to-pdf.mjs                                  # config.example.yaml
 *   node tools/web-to-pdf.mjs --config mein-turnier.yaml --output /tmp/plan.pdf
 *
 * Die Konfiguration wird gelesen, als YAML an web/index.html übergeben (#cfg=…)
 * und die Seite headless mit Chrome/Chromium gedruckt. --no-pdf-header-footer
 * unterdrückt die Zeilen (URL, Datum, Seitenzahl), die Chrome sonst ergänzt.
 */
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const configIo = require(join(ROOT, "web", "config-io.js"));

const BROWSER_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];
const BROWSER_NAMES = ["google-chrome", "chromium", "chromium-browser", "chrome"];

export function findBrowser(explicit) {
  if (explicit) {
    if (isAbsolute(explicit) ? existsSync(explicit) : Boolean(lookOnPath(explicit))) return explicit;
    return null;
  }
  for (const candidate of BROWSER_PATHS) {
    if (existsSync(candidate)) return candidate;
  }
  for (const name of BROWSER_NAMES) {
    const found = lookOnPath(name);
    if (found) return found;
  }
  return null;
}

function lookOnPath(name) {
  for (const directory of (process.env.PATH || "").split(delimiter)) {
    if (!directory) continue;
    const candidate = join(directory, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function parseArgs(argv) {
  const args = { config: null, output: "output/spielplan-web.pdf", browser: null, timeout: 120 };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`Wert fehlt für ${flag}`);
      return argv[index];
    };
    if (flag === "--config" || flag === "-c") args.config = next();
    else if (flag === "--output" || flag === "-o") args.output = next();
    else if (flag === "--browser") args.browser = next();
    else if (flag === "--timeout") args.timeout = Number(next());
    else if (flag === "--help" || flag === "-h") args.help = true;
    else throw new Error(`Unbekannte Option: ${flag}`);
  }
  return args;
}

export function resolveConfig(explicit) {
  if (explicit) return resolve(explicit);
  for (const directory of [process.cwd(), ROOT]) {
    for (const name of ["config.yaml", "config.example.yaml"]) {
      const candidate = join(directory, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return resolve("config.example.yaml");
}

/** Grobe Prüfung, damit offensichtlich falsche Eingaben nicht als Fehlerseite gedruckt werden. */
export function validate(config) {
  if (!Array.isArray(config.teamNames) || config.teamNames.length < 2) {
    return "Es werden mindestens 2 Mannschaften in teams.liste benötigt.";
  }
  if (!Number.isFinite(config.fields) || config.fields < 1) return "felder muss mindestens 1 sein.";
  if (!Number.isFinite(config.gameDurationMinutes) || config.gameDurationMinutes <= 0) {
    return "zeit.spieldauer_minuten muss > 0 sein.";
  }
  if (!Number.isFinite(config.breakMinutes) || config.breakMinutes < 0) {
    return "zeit.pause_minuten darf nicht negativ sein.";
  }
  if (!Number.isFinite(config.totalDurationMinutes) || config.totalDurationMinutes <= 0) {
    return "zeit.verfuegbare_zeit_minuten muss > 0 sein.";
  }
  if (config.gameDurationMinutes + config.breakMinutes > config.totalDurationMinutes) {
    return "Spieldauer + Pause ist länger als die verfügbare Zeit.";
  }
  if (!/^\d{1,2}:\d{2}$/.test(config.startTime || "")) {
    return "turnier.startzeit muss im Format HH:MM angegeben sein.";
  }
  if (config.date && !/^\d{4}-\d{1,2}-\d{1,2}$/.test(config.date) && !/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(config.date)) {
    return "turnier.datum muss JJJJ-MM-TT oder TT.MM.JJJJ sein.";
  }
  return null;
}

export function pageUrl(configPath) {
  const text = readFileSync(configPath, "utf8");
  const problem = validate(configIo.parseConfigYaml(text));
  if (problem) throw new Error(`Konfiguration ${configPath}: ${problem}`);
  const payload = Buffer.from(text, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${pathToFileURL(join(ROOT, "web", "index.html")).href}#cfg=${payload}`;
}

/** Seitenzahl aus den (unkomprimierten) Seitenobjekten des PDFs lesen. */
export function pageCount(pdfPath) {
  const raw = readFileSync(pdfPath).toString("latin1");
  const matches = raw.match(/\/Type\s*\/Page\b/g);
  return matches ? matches.length : 0;
}

function waitForFile(process, output, timeoutSeconds) {
  return new Promise((resolvePromise, rejectPromise) => {
    const started = Date.now();
    const deadline = started + timeoutSeconds * 1000;
    let lastSize = -1;
    let stable = 0;
    const timer = setInterval(() => {
      if (existsSync(output)) {
        const size = statSync(output).size;
        if (size > 0 && size === lastSize) {
          stable += 1;
          if (stable >= 3) {
            clearInterval(timer);
            resolvePromise();
            return;
          }
        } else {
          stable = 0;
        }
        lastSize = size;
      } else if (process.exitCode !== null && Date.now() - started > 2000) {
        clearInterval(timer);
        rejectPromise(
          new Error(`Browser wurde beendet, bevor das PDF geschrieben wurde (Ziel: ${output}).`)
        );
        return;
      }
      if (Date.now() > deadline) {
        clearInterval(timer);
        rejectPromise(new Error(`Zeitüberschreitung nach ${timeoutSeconds}s beim Drucken.`));
      }
    }, 300);
  });
}

export async function printToPdf(url, output, browser, timeoutSeconds = 120) {
  const absolute = resolve(output);
  mkdirSync(dirname(absolute), { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "turnierplaner-web-"));
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${profile}`,
    "--no-pdf-header-footer",
    "--virtual-time-budget=8000",
    "--run-all-compositor-stages-before-draw",
    `--print-to-pdf=${absolute}`,
    url,
  ];
  const child = spawn(browser, args, { stdio: "ignore" });
  try {
    await waitForFile(child, absolute, timeoutSeconds);
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
  }
  // Chrome beendet sich nach dem Drucken nicht immer von selbst
  await new Promise((done) => {
    if (child.exitCode !== null) return done();
    const killer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch (error) {
        /* schon beendet */
      }
      done();
    }, 3000);
    child.on("exit", () => {
      clearTimeout(killer);
      done();
    });
  });
  rmSync(profile, { recursive: true, force: true });
  if (!existsSync(absolute) || statSync(absolute).size === 0) {
    throw new Error("Der Browser hat kein PDF erzeugt.");
  }
  return absolute;
}

export async function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  if (args.help) {
    console.log("Aufruf: node tools/web-to-pdf.mjs [--config DATEI] [--output PDF] [--browser PFAD] [--timeout SEK]");
    return 0;
  }
  const browser = findBrowser(args.browser);
  if (!browser) {
    console.error(
      "Kein Chrome/Chromium gefunden. Bitte --browser PFAD angeben oder die Seite im Browser drucken " +
        "(dort Kopf- und Fußzeilen abwählen)."
    );
    return 2;
  }
  const configPath = resolveConfig(args.config);
  let url;
  try {
    url = pageUrl(configPath);
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  console.log(`Browser:  ${browser}`);
  console.log(`Quelle:   ${configPath}`);
  let pdf;
  try {
    pdf = await printToPdf(url, args.output, browser, args.timeout);
  } catch (error) {
    console.error(`Drucken fehlgeschlagen: ${error.message}`);
    return 3;
  }
  const pages = pageCount(pdf);
  console.log(`PDF:      ${pdf}`);
  if (pages < 4) {
    console.error(`WARNUNG: nur ${pages} Seite(n) – die Website wurde vermutlich nicht fertig geladen.`);
    return 4;
  }
  console.log(`Seiten:   ${pages}`);
  console.log("Kopf-/Fußzeile: ausgeschaltet (--no-pdf-header-footer)");
  console.log(JSON.stringify({ pdf, pages }));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => {
    process.exitCode = code;
  });
}
