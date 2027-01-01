/*
 * Prüft den YAML-Leser der Website gegen die mitgelieferten Konfigurationsdateien.
 * Aufruf: node web/tests/config_check.mjs
 */
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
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

const expectations = [
  {
    file: join(root, "config.yaml"),
    expect: {
      title: "Mini-Handballturnier",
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
      teamCount: 7,
      firstTeam: "TV Musterstadt I",
      notes: ["Halle ab 9:30 Uhr geöffnet", "Spielfeldbänke bitte vor dem ersten Spiel aufbauen"],
    },
  },
  {
    file: join(root, "config.example.yaml"),
    expect: {
      title: "Mini-Handballturnier",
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
      teamCount: 7,
      firstTeam: "TV Musterstadt I",
    },
  },
  {
    file: join(root, "tests", "data", "turnier.yaml"),
    expect: {
      title: "Testturnier",
      startTime: "10:00",
      location: "Testschule",
      fields: 2,
      gameDurationMinutes: 10,
      breakMinutes: 4,
      totalDurationMinutes: 120,
      sameClubAllowed: false,
      minBreaksPerTeam: 1,
      maxBreaksInARow: 2,
      showResults: false,
      teamCount: 7,
      firstTeam: "TV Musterstadt I",
    },
  },
];

let failures = 0;
let checked = 0;

for (const { file, expect } of expectations) {
  if (!existsSync(file)) {
    console.log(`übersprungen (nicht vorhanden): ${file.replace(root + "/", "")}`);
    continue;
  }
  checked += 1;
  const parsed = configIo.parseConfigYaml(readFileSync(file, "utf8"));
  const problems = [];
  for (const [key, value] of Object.entries(expect)) {
    if (key === "teamCount") {
      if (parsed.teamNames.length !== value) {
        problems.push(`  teams: ${parsed.teamNames.length} statt ${value}`);
      }
      continue;
    }
    if (key === "firstTeam") {
      if (parsed.teamNames[0] !== value) {
        problems.push(`  erste Mannschaft: ${parsed.teamNames[0]} statt ${value}`);
      }
      continue;
    }
    if (JSON.stringify(parsed[key]) !== JSON.stringify(value)) {
      problems.push(`  ${key}: ${JSON.stringify(parsed[key])} statt ${JSON.stringify(value)}`);
    }
  }

  // Hin- und Rückweg: YAML -> Formularwerte -> YAML -> Formularwerte
  const roundTrip = configIo.parseConfigYaml(configIo.toConfigYaml(parsed));
  for (const key of Object.keys(parsed)) {
    if (JSON.stringify(parsed[key]) !== JSON.stringify(roundTrip[key])) {
      problems.push(`  Rückweg ${key}: ${JSON.stringify(roundTrip[key])} statt ${JSON.stringify(parsed[key])}`);
    }
  }

  if (problems.length) {
    failures += 1;
    console.log(`FEHLER ${file.replace(root + "/", "")}`);
    problems.forEach((problem) => console.log(problem));
  } else {
    console.log(`ok   ${file.replace(root + "/", "")} (${parsed.teamNames.length} Mannschaften)`);
  }
}

// Beispielkonfiguration muss die sieben Testmannschaften enthalten
const shipped = configIo.parseConfigYaml(readFileSync(join(root, "config.yaml"), "utf8"));
if (JSON.stringify(shipped.teamNames) !== JSON.stringify(TEAMS_7)) {
  console.log(`FEHLER config.yaml: ${JSON.stringify(shipped.teamNames)}`);
  failures += 1;
} else {
  console.log("ok   config.yaml enthält die Beispielmannschaften");
}

// Eingefügte Mannschaftsliste (eine Zeile pro Mannschaft) muss weiter funktionieren
const pasted = configIo.parseTeamList(
  "TV Musterstadt I\n# Kommentar\nTV Musterstadt II\n\n  HSG Nordwind  \n"
);
const expectedPasted = ["TV Musterstadt I", "TV Musterstadt II", "HSG Nordwind"];
if (JSON.stringify(pasted) !== JSON.stringify(expectedPasted)) {
  console.log(`FEHLER eingefügte Mannschaftsliste: ${JSON.stringify(pasted)}`);
  failures += 1;
} else {
  console.log("ok   eingefügte Mannschaftsliste (Leerzeilen und Kommentare werden ignoriert)");
}

if (failures) {
  console.log(`\n${failures} Prüfung(en) fehlgeschlagen.`);
  process.exit(1);
}
console.log(`\nYAML-Leser stimmt mit den Konfigurationsdateien überein (${checked} Dateien).`);
