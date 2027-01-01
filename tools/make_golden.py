"""Erzeugt Referenzdaten (Golden Files) aus der Python-Planung für den Website-Test.

Aufruf:  uv run python tools/make_golden.py
Ergebnis: web/tests/golden.json  (wird von web/tests/compare.mjs gegen die JS-Portierung geprüft)
"""

from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from turnierplaner.config import Settings, build_teams  # noqa: E402
from turnierplaner.scheduler import create_schedule  # noqa: E402

TEAMS_7 = [
    "TV Musterstadt I",
    "TV Musterstadt II",
    "SV Beispielheim I",
    "SV Beispielheim II",
    "HSG Nordwind",
    "TuS Sonnenau",
    "SG Lindental",
]

SCENARIOS: list[dict] = [
    {
        "name": "standard_140min",
        "teams": TEAMS_7,
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=10, break_minutes=4, total_duration_minutes=140,
                         fields=2, same_club_allowed=False, min_breaks_per_team=1, max_breaks_in_a_row=2),
    },
    {
        "name": "standard_120min",
        "teams": TEAMS_7,
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=10, break_minutes=4, total_duration_minutes=120,
                         fields=2, same_club_allowed=False, min_breaks_per_team=1, max_breaks_in_a_row=2),
    },
    {
        "name": "drei_felder",
        "teams": TEAMS_7,
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=10, break_minutes=4, total_duration_minutes=120,
                         fields=3, same_club_allowed=False, min_breaks_per_team=1, max_breaks_in_a_row=2),
    },
    {
        "name": "ein_feld",
        "teams": TEAMS_7,
        "start": "2027-06-12T09:30",
        "settings": dict(game_duration_minutes=12, break_minutes=3, total_duration_minutes=150,
                         fields=1, same_club_allowed=False, min_breaks_per_team=1, max_breaks_in_a_row=2),
    },
    {
        "name": "zu_wenige_teams",
        "teams": ["A", "B", "C", "D"],
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=10, break_minutes=4, total_duration_minutes=120,
                         fields=2, same_club_allowed=False, min_breaks_per_team=1, max_breaks_in_a_row=2),
    },
    {
        "name": "zu_viele_teams",
        "teams": [f"Team {index:02d}" for index in range(16)],
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=10, break_minutes=4, total_duration_minutes=120,
                         fields=2, same_club_allowed=False, min_breaks_per_team=1, max_breaks_in_a_row=2),
    },
    {
        "name": "vereinsduelle_erlaubt",
        "teams": ["TV Musterstadt I", "TV Musterstadt II", "SV Beispielheim I", "SV Beispielheim II"],
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=10, break_minutes=4, total_duration_minutes=120,
                         fields=2, same_club_allowed=True, min_breaks_per_team=1, max_breaks_in_a_row=2),
    },
    {
        "name": "ohne_mindestpausen",
        "teams": TEAMS_7,
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=8, break_minutes=2, total_duration_minutes=100,
                         fields=2, same_club_allowed=False, min_breaks_per_team=0, max_breaks_in_a_row=2),
    },
    {
        "name": "zwei_mindestpausen_streng",
        "teams": TEAMS_7,
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=10, break_minutes=5, total_duration_minutes=120,
                         fields=2, same_club_allowed=False, min_breaks_per_team=2, max_breaks_in_a_row=1),
    },
    {
        "name": "kurzes_turnier",
        "teams": TEAMS_7,
        "start": "2027-06-12T14:00",
        "settings": dict(game_duration_minutes=10, break_minutes=4, total_duration_minutes=45,
                         fields=2, same_club_allowed=False, min_breaks_per_team=0, max_breaks_in_a_row=0),
    },
    {
        "name": "lange_pausen_zwangslaeufig",
        "teams": [f"Team {index:02d}" for index in range(20)],
        "start": "2027-06-12T10:00",
        "settings": dict(game_duration_minutes=10, break_minutes=4, total_duration_minutes=120,
                         fields=1, same_club_allowed=False, min_breaks_per_team=1, max_breaks_in_a_row=2),
    },
]


def summarise(scenario: dict) -> dict:
    settings = Settings(**scenario["settings"])
    teams = build_teams(scenario["teams"])
    start = datetime.fromisoformat(scenario["start"])
    schedule = create_schedule(teams, settings, start)
    return {
        "name": scenario["name"],
        "input": {
            "teams": scenario["teams"],
            "start": scenario["start"],
            "settings": {**scenario["settings"], "seed": scenario["settings"].get("seed")},
        },
        "plannedSlots": schedule.planned_slots,
        "windowSlots": schedule.window_slots,
        "capacity": schedule.capacity,
        "gameCount": schedule.game_count,
        "usedSlots": schedule.used_slots,
        "pairingsTotal": schedule.pairings_total,
        "maxBreakStreak": schedule.max_break_streak,
        "games": [
            {
                "number": game.number,
                "slot": game.slot,
                "fieldNo": game.field_no,
                "teamA": game.team_a.name,
                "teamB": game.team_b.name,
                "label": schedule.slots[game.slot - 1].label,
            }
            for game in schedule.games
        ],
        "slots": [
            {
                "number": slot.number,
                "label": slot.label,
                "games": [game.number for game in slot.games],
            }
            for slot in schedule.active_slots
        ],
        "teamStats": [
            {
                "name": stats.team.name,
                "club": stats.team.club,
                "played": stats.played,
                "breaks": stats.breaks,
                "longestBreakRun": stats.longest_break_run,
                "pauseSlots": [slot.number for slot in stats.pause_slots],
            }
            for stats in schedule.team_stats.values()
        ],
        "unscheduledPairs": [list(pair) for pair in schedule.unscheduled_pairs],
        "notes": schedule.notes,
        "warnings": schedule.warnings,
    }


def main() -> int:
    data = [summarise(scenario) for scenario in SCENARIOS]
    target = ROOT / "web" / "tests" / "golden.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(data)} Szenarien geschrieben: {target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
