/*
 * Prüft den YAML-Leser der Website gegen die mitgelieferte Beispielkonfiguration.
 * Aufruf: node web/tests/config-check.mjs
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const configIo = require(join(here, "..", "config-io.js"));

const TEAMS_7 = [
  "TV Musterstadt I",
  "TV Musterstadt II",
  "SV Beispielheim I",
  "SV Beispielheim II",
  "HSG Nordwind",
  "TuS Sonnenau",
  "SG Lindental",
];

const EXPECTED = {
  title: "Mini-Handballturnier",
  date: "2027-06-12",
  startTime: "10:00",
  location: "Sporthalle am Park, Musterstadt",
  fields: 2,
  gameDurationMinutes: 10,
  breakMinutes: 4,
  totalDurationMinutes: 140,
  sameClubAllowed: false,
  minBreaksPerTeam: 1,
  maxBreaksInARow: 2,
  showResults: false,
  seed: "",
  teamNames: TEAMS_7,
  notes: ["Halle ab 9:30 Uhr geöffnet"],
};

let failures = 0;

function fail(message) {
  console.log(message);
  failures += 1;
}

// 1) Beispielkonfiguration lesen
const source = readFileSync(join(root, "config.example.yaml"), "utf8");
const parsed = configIo.parseConfigYaml(source);
for (const [key, value] of Object.entries(EXPECTED)) {
  if (JSON.stringify(parsed[key]) !== JSON.stringify(value)) {
    fail(`FEHLER ${key}: ${JSON.stringify(parsed[key])} statt ${JSON.stringify(value)}`);
  }
}
if (failures === 0) console.log("ok   config.example.yaml gelesen (7 Mannschaften, alle Felder)");

// 2) Hin- und Rückweg: YAML -> Formularwerte -> YAML -> Formularwerte
const roundTrip = configIo.parseConfigYaml(configIo.toConfigYaml(parsed));
for (const key of Object.keys(EXPECTED)) {
  if (JSON.stringify(roundTrip[key]) !== JSON.stringify(EXPECTED[key])) {
    fail(`FEHLER Rückweg ${key}: ${JSON.stringify(roundTrip[key])}`);
  }
}
if (failures === 0) console.log("ok   YAML-Ausgabe und erneutes Einlesen ergeben dieselben Werte");

// 3) Vereine explizit setzen und Umlaute erhalten
const withClubs = configIo.parseConfigYaml(
  [
    "teams:",
    "  liste:",
    '    - "SG Grünheide"',
    '    - "SG Grünheide II"',
    "  vereine:",
    '    "SG Grünheide II": "SG Grünheide"',
  ].join("\n")
);
if (withClubs.teamNames[0] !== "SG Grünheide" || withClubs.clubs["SG Grünheide II"] !== "SG Grünheide") {
  fail(`FEHLER vereine/Umlaute: ${JSON.stringify(withClubs)}`);
} else {
  console.log("ok   teams.vereine und Umlaute werden gelesen");
}

// 4) Eingefügte Mannschaftsliste (eine Zeile pro Mannschaft)
const pasted = configIo.parseTeamList("TV Musterstadt I\n# Kommentar\nTV Musterstadt II\n\n  HSG Nordwind  \n");
const expectedPasted = ["TV Musterstadt I", "TV Musterstadt II", "HSG Nordwind"];
if (JSON.stringify(pasted) !== JSON.stringify(expectedPasted)) {
  fail(`FEHLER eingefügte Mannschaftsliste: ${JSON.stringify(pasted)}`);
} else {
  console.log("ok   eingefügte Mannschaftsliste (Leerzeilen und Kommentare werden ignoriert)");
}

// 5) Kommentar hinter dem Doppelpunkt darf keinen Wert erzeugen
const commented = configIo.parseConfigYaml("hinweise:   # Erklärung\n  - \"Hinweis A\"\nfelder: 3  # drei Felder\n");
if (JSON.stringify(commented.notes) !== JSON.stringify(["Hinweis A"]) || commented.fields !== 3) {
  fail(`FEHLER Kommentare: ${JSON.stringify(commented)}`);
} else {
  console.log("ok   Kommentare hinter Doppelpunkt und Wert werden ignoriert");
}

// 6) Link-Kodierung (#cfg=…): YAML → base64url → YAML
const linkYaml =
  "turnier:\n  titel: \"Testturnier für Große\"\nteams:\n  liste:\n    - \"SV Musterheim I\"\n    - \"SV Musterheim II\"\nzeit:\n  verfuegbare_zeit_minuten: 140\nhinweise:\n  - \"Halle ab 9:30 Uhr – Eingang Nord\"\n";
const payload = configIo.encodeHashConfig(linkYaml);
const back = configIo.decodeHashConfig(payload);
const reDecoded = configIo.parseConfigYaml(back);
if (back !== linkYaml || /[+/=]/.test(payload) || reDecoded.title !== "Testturnier für Große") {
  fail(`FEHLER Link-Kodierung: ${JSON.stringify({ payload, back })}`);
} else {
  console.log(`ok   Link-Kodierung: YAML → base64url (${payload.length} Zeichen) → YAML, Umlaute erhalten`);
}

if (failures) {
  console.log(`\n${failures} Prüfung(en) fehlgeschlagen.`);
  process.exit(1);
}
console.log("\nYAML-Leser arbeitet wie erwartet.");
