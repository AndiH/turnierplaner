"""Tests für die Spielplan-Erzeugung."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest

from turnierplaner.config import ConfigError, Settings, build_teams, infer_club
from turnierplaner.scheduler import create_schedule

TEAMS_7 = [
    "TV Musterstadt I",
    "TV Musterstadt II",
    "SV Beispielheim I",
    "SV Beispielheim II",
    "HSG Nordwind",
    "TuS Sonnenau",
    "SG Lindental",
]


def make_settings(**overrides) -> Settings:
    values = dict(
        game_duration_minutes=10,
        break_minutes=4,
        total_duration_minutes=120,
        fields=2,
        same_club_allowed=False,
        min_breaks_per_team=1,
    )
    values.update(overrides)
    return Settings(**values)


def build(settings: Settings, names: list[str] | None = None):
    teams = build_teams(names or TEAMS_7)
    return create_schedule(teams, settings, datetime(2026, 10, 3, 10, 0))


def test_slot_count_fits_duration():
    settings = make_settings()
    assert settings.slot_minutes == 14
    # 8 Fenster à 14 Min. minus letzte Pause = 108 Min. <= 120; 9 Fenster wären 122 Min.
    assert settings.planned_slots() == 8


def test_club_inference():
    assert infer_club("TV Musterstadt II") == "TV Musterstadt"
    assert infer_club("SV Beispielheim I") == "SV Beispielheim"
    assert infer_club("TuS Sonnenau") == "TuS Sonnenau"
    assert infer_club("SG Musterstadt-Lindental") == "SG Musterstadt-Lindental"


def test_no_same_club_pairings():
    schedule = build(make_settings(same_club_allowed=False))
    for game in schedule.games:
        assert game.team_a.club != game.team_b.club
    # 21 Kombinationen minus 2 Vereinsduelle
    assert schedule.pairings_total == 19


def test_same_club_allowed_is_configurable():
    names = ["TV Musterstadt I", "TV Musterstadt II", "SV Beispielheim I", "SV Beispielheim II"]
    settings = make_settings(same_club_allowed=True)
    teams = build_teams(names)
    schedule = create_schedule(teams, settings, datetime(2026, 10, 3, 10, 0))
    assert schedule.pairings_total == 6
    keys = {game.pair_key for game in schedule.games}
    assert ("TV Musterstadt I", "TV Musterstadt II") in keys
    assert ("SV Beispielheim I", "SV Beispielheim II") in keys

    verboten = create_schedule(teams, make_settings(same_club_allowed=False), datetime(2026, 10, 3, 10, 0))
    assert verboten.pairings_total == 4
    assert all(game.team_a.club != game.team_b.club for game in verboten.games)


def test_team_plays_at_most_once_per_slot():
    schedule = build(make_settings())
    for slot in schedule.slots:
        names = [name for game in slot.games for name in (game.team_a.name, game.team_b.name)]
        assert len(names) == len(set(names))
        assert len(slot.games) <= schedule.fields


def test_no_repeated_pairings():
    schedule = build(make_settings())
    keys = [game.pair_key for game in schedule.games]
    assert len(keys) == len(set(keys))


def test_capacity_and_time_grid():
    schedule = build(make_settings())
    assert schedule.planned_slots == 8
    assert schedule.window_slots == 8
    assert schedule.game_count == 16  # 8 Fenster × 2 Felder
    assert schedule.used_slots == 8
    assert schedule.last_end == datetime(2026, 10, 3, 11, 48)
    for index, slot in enumerate(schedule.slots):
        assert slot.start == datetime(2026, 10, 3, 10, 0) + timedelta(minutes=14 * index)
        assert slot.end == slot.start + timedelta(minutes=10)
        fields = [game.field_no for game in slot.games]
        assert fields == list(range(1, len(fields) + 1))


def test_pauses_count_only_tournament_slots():
    schedule = build(make_settings())
    for stats in schedule.team_stats.values():
        assert stats.breaks == schedule.window_slots - stats.played
        assert len(stats.pause_slots) == stats.breaks
        # Pausen sind genau die Zeitfenster des Turniers ohne eigenes Spiel
        play_slots = {game.slot for game in stats.games}
        assert {slot.number for slot in stats.pause_slots} == set(
            range(1, schedule.window_slots + 1)
        ) - play_slots


def test_fair_distribution_and_breaks():
    schedule = build(make_settings())
    played = [stats.played for stats in schedule.team_stats.values()]
    assert max(played) - min(played) <= 1
    for stats in schedule.team_stats.values():
        assert stats.breaks >= 1
        assert stats.breaks == schedule.window_slots - stats.played
    assert not schedule.warnings


def test_too_few_teams_ends_early():
    schedule = build(make_settings(), names=["A", "B", "C", "D"])
    # 6 mögliche Paarungen < 16 Plätze
    assert schedule.pairings_total == 6
    assert schedule.game_count == 6
    # Das Turnier ist vorbei, sobald das letzte Spiel vorbei ist: keine leeren
    # Zeitfenster am Ende, die als Pausen mitgezählt werden.
    assert schedule.used_slots <= schedule.window_slots <= 4
    assert schedule.last_end == schedule.slots[schedule.window_slots - 1].end
    for stats in schedule.team_stats.values():
        assert stats.breaks >= 1  # für die Pausen-Regel wird ein Spiel nach hinten geschoben
        assert stats.breaks == schedule.window_slots - stats.played
    assert any("früher" in note for note in schedule.notes)
    assert not schedule.unscheduled_pairs


def test_too_many_teams_leaves_pairs_unscheduled():
    names = [f"Team {index:02d}" for index in range(16)]
    schedule = build(make_settings(), names=names)
    assert schedule.pairings_total == 120
    assert schedule.game_count == 16
    assert len(schedule.unscheduled_pairs) == 120 - 16
    assert any("passen nicht" in note for note in schedule.notes)


def test_single_field():
    schedule = build(make_settings(fields=1))
    assert schedule.game_count == 8
    for slot in schedule.slots:
        assert len(slot.games) == 1


def test_seed_is_reproducible():
    first = build(make_settings(seed=42))
    second = build(make_settings(seed=42))
    assert [g.pairing for g in first.games] == [g.pairing for g in second.games]


def test_min_breaks_zero_allows_dense_plan():
    schedule = build(make_settings(min_breaks_per_team=0))
    assert schedule.game_count == 16


def test_min_breaks_limits_games():
    # Vier Teams, sechs Pausen pro Team: die Pausen-Regel begrenzt die Spielzahl deutlich.
    teams = build_teams(["A", "B", "C", "D"])
    settings = make_settings(min_breaks_per_team=6, fields=1)
    schedule = create_schedule(teams, settings, datetime(2026, 10, 3, 10, 0))
    assert schedule.capacity == 8
    assert schedule.game_count < schedule.capacity
    for stats in schedule.team_stats.values():
        assert stats.breaks >= 6


def test_full_round_robin_with_three_fields():
    # 3 Felder und 7 Mannschaften: alle 19 Paarungen passen in 8 Zeitfenster.
    schedule = build(make_settings(fields=3))
    assert schedule.pairings_total == 19
    assert schedule.game_count == 19
    assert not schedule.unscheduled_pairs
    assert not schedule.warnings
    counts = [stats.played for stats in schedule.team_stats.values()]
    assert max(counts) - min(counts) <= 1
    assert sum(counts) == 2 * 19


def test_no_long_break_series():
    """Keine Mannschaft soll lange am Stück pausieren (Ziel aus den Einstellungen)."""
    schedule = build(make_settings())  # 7 Teams, 2 Felder, 8 Zeitfenster
    assert schedule.max_break_streak <= 2
    for stats in schedule.team_stats.values():
        assert stats.longest_break_run <= 2
        # nicht am Ende des Turniers mehrere Pausen hintereinander abhängen
        trailing = 0
        for slot in reversed(schedule.active_slots):
            if stats.team.name in slot.occupants:
                break
            trailing += 1
        assert trailing <= 2


def test_spread_breaks_on_full_round_robin():
    """Auch bei 10 Zeitfenstern und voller Runde (19 Spiele) bleiben die Serien kurz."""
    schedule = build(make_settings(total_duration_minutes=140))
    assert schedule.window_slots == 10
    assert schedule.game_count == 19
    assert schedule.max_break_streak <= 2
    counts = [stats.played for stats in schedule.team_stats.values()]
    assert max(counts) - min(counts) <= 1


def test_spread_keeps_all_invariants():
    schedule = build(make_settings(total_duration_minutes=140))
    keys = [game.pair_key for game in schedule.games]
    assert len(keys) == len(set(keys))  # keine Paarung doppelt
    for slot in schedule.slots:
        names = [name for game in slot.games for name in (game.team_a.name, game.team_b.name)]
        assert len(names) == len(set(names))
        for position, game in enumerate(slot.games, start=1):
            assert game.slot == slot.number
            assert game.field_no == position
            assert game.team_a.club != game.team_b.club  # Vereinsregel gilt weiter
    for stats in schedule.team_stats.values():
        assert stats.breaks >= 1


def test_break_target_is_best_effort():
    # 20 Teams an einem Feld: viele Mannschaften kommen kaum zum Einsatz,
    # lange Pausenserien sind dann unvermeidbar – das Tool warnt statt zu scheitern.
    names = [f"Team {index:02d}" for index in range(20)]
    schedule = build(make_settings(fields=1), names=names)
    assert schedule.max_break_streak > 2
    assert any("hintereinander" in warning for warning in schedule.warnings)


def test_settings_validation():
    with pytest.raises(ConfigError):
        make_settings(fields=0)
    with pytest.raises(ConfigError):
        make_settings(total_duration_minutes=5)
