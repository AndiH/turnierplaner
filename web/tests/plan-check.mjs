/*
 * Plantests: die Website-Planung muss zu den gespeicherten Referenzplänen passen.
 *
 * Die Referenzpläne in golden.json sind eingefrorene Soll-Ergebnisse
 * (Spiele, Zeitfenster, Pausenzahlen, Hinweise, Warnungen). Ändert sich die
 * Planung, muss golden.json bewusst aktualisiert werden.
 *
 * Aufruf: node web/tests/plan-check.mjs
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const planer = require(join(here, "..", "planer.js"));
const golden = JSON.parse(readFileSync(join(here, "golden.json"), "utf8"));

const COMPARED = [
  "plannedSlots",
  "windowSlots",
  "capacity",
  "gameCount",
  "usedSlots",
  "pairingsTotal",
  "maxBreakStreak",
  "games",
  "slots",
  "teamStats",
  "unscheduledPairs",
  "notes",
  "warnings",
];

function startMinutes(iso) {
  const [, timePart] = iso.split("T");
  const [hours, minutes] = timePart.split(":").map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) throw new Error("Startzeit nicht lesbar: " + iso);
  return hours * 60 + minutes;
}

function summarise(scenario) {
  const input = scenario.input;
  const settings = {
    gameDurationMinutes: input.settings.game_duration_minutes,
    breakMinutes: input.settings.break_minutes,
    totalDurationMinutes: input.settings.total_duration_minutes,
    fields: input.settings.fields,
    sameClubAllowed: input.settings.same_club_allowed,
    minBreaksPerTeam: input.settings.min_breaks_per_team,
    maxBreaksInARow: input.settings.max_breaks_in_a_row,
    seed: input.settings.seed ?? null,
  };
  const schedule = planer.createSchedule(planer.buildTeams(input.teams), settings, startMinutes(input.start));
  return {
    plannedSlots: schedule.plannedSlots,
    windowSlots: schedule.windowSlots,
    capacity: schedule.capacity,
    gameCount: schedule.games.length,
    usedSlots: schedule.usedSlots,
    pairingsTotal: schedule.pairingsTotal,
    maxBreakStreak: schedule.maxBreakStreak,
    games: schedule.games.map((game) => ({
      number: game.number,
      slot: game.slot,
      fieldNo: game.fieldNo,
      teamA: game.teamA.name,
      teamB: game.teamB.name,
      label: schedule.label(schedule.slots[game.slot - 1]),
    })),
    slots: schedule.activeSlots.map((slot) => ({
      number: slot.number,
      label: schedule.label(slot),
      games: slot.games.map((game) => game.number),
    })),
    teamStats: schedule.teamStats.map((stats) => ({
      name: stats.team.name,
      club: stats.team.club,
      played: stats.played,
      breaks: stats.breaks,
      longestBreakRun: stats.longestBreakRun,
      pauseSlots: stats.pauseSlots.map((slot) => slot.number),
    })),
    unscheduledPairs: schedule.unscheduledPairs,
    notes: schedule.notes,
    warnings: schedule.warnings,
  };
}

let failures = 0;
for (const scenario of golden) {
  const actual = summarise(scenario);
  const problems = [];
  for (const key of COMPARED) {
    const expected = JSON.stringify(scenario[key]);
    const got = JSON.stringify(actual[key]);
    if (expected !== got) {
      problems.push(`  ${key}\n    erwartet: ${expected}\n    erhalten: ${got}`);
    }
  }
  if (problems.length) {
    failures += 1;
    console.log(`FEHLER im Szenario "${scenario.name}":`);
    problems.forEach((problem) => console.log(problem));
  } else {
    console.log(
      `ok   ${scenario.name} (${actual.gameCount} Spiele, längste Pausenserie ${actual.maxBreakStreak})`
    );
  }
}

if (failures) {
  console.log(`\n${failures} von ${golden.length} Szenarien weichen ab.`);
  process.exit(1);
}
console.log(`\nAlle ${golden.length} Szenarien entsprechen den Referenzplänen.`);
