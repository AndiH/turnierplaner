/*
 * Prüft die JavaScript-Portierung gegen die Referenzdaten aus Python.
 *
 * Aufruf:
 *   uv run python tools/make_golden.py     # Referenzdaten neu erzeugen
 *   node web/tests/compare.mjs             # Portierung vergleichen
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const planer = require(join(here, "..", "planer.js"));
const golden = JSON.parse(readFileSync(join(here, "golden.json"), "utf8"));

function startMinutes(iso) {
  const [datePart, timePart] = iso.split("T");
  const [hours, minutes] = timePart.split(":").map(Number);
  if (!datePart || Number.isNaN(hours) || Number.isNaN(minutes)) {
    throw new Error("Startzeit nicht lesbar: " + iso);
  }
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
  const teams = planer.buildTeams(input.teams);
  const schedule = planer.createSchedule(teams, settings, startMinutes(input.start));
  return {
    name: scenario.name,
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

function compare(label, expected, actual, failures) {
  const left = JSON.stringify(expected);
  const right = JSON.stringify(actual);
  if (left !== right) {
    failures.push(`  ${label}\n    Python: ${left}\n    JS:     ${right}`);
  }
}

let failures = 0;
for (const scenario of golden) {
  const problems = [];
  const actual = summarise(scenario);
  for (const key of [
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
  ]) {
    compare(key, scenario[key], actual[key], problems);
  }
  if (problems.length) {
    failures += 1;
    console.log(`FEHLER im Szenario "${scenario.name}":`);
    problems.forEach((problem) => console.log(problem));
  } else {
    console.log(`ok   ${scenario.name} (${actual.gameCount} Spiele, längste Pausenserie ${actual.maxBreakStreak})`);
  }
}

if (failures) {
  console.log(`\n${failures} von ${golden.length} Szenarien weichen ab.`);
  process.exit(1);
}
console.log(`\nAlle ${golden.length} Szenarien stimmen mit der Python-Planung überein.`);
