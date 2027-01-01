"""Spielplan-Erzeugung: faire Paarungen auf feste Zeitfenster und Felder verteilen."""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from itertools import combinations


@dataclass(frozen=True)
class Team:
    """Eine Mannschaft mit abgeleitetem Verein."""

    name: str
    club: str
    index: int


@dataclass
class Game:
    """Ein angesetztes Spiel."""

    number: int
    slot: int
    field_no: int
    team_a: Team
    team_b: Team

    @property
    def pairing(self) -> str:
        return f"{self.team_a.name} – {self.team_b.name}"

    @property
    def pair_key(self) -> tuple[str, str]:
        return tuple(sorted((self.team_a.name, self.team_b.name)))


@dataclass
class Slot:
    """Ein Zeitfenster, in dem auf allen Feldern parallel gespielt wird."""

    number: int
    start: datetime
    end: datetime
    games: list[Game] = field(default_factory=list)

    @property
    def label(self) -> str:
        return f"{self.start:%H:%M}–{self.end:%H:%M}"

    @property
    def occupants(self) -> set[str]:
        """Mannschaften, die in diesem Zeitfenster spielen."""
        return {name for game in self.games for name in (game.team_a.name, game.team_b.name)}


@dataclass
class TeamStats:
    """Kennzahlen einer Mannschaft für die Übersichtsseiten."""

    team: Team
    games: list[Game] = field(default_factory=list)
    pause_slots: list[Slot] = field(default_factory=list)
    longest_break_run: int = 0

    @property
    def played(self) -> int:
        return len(self.games)

    @property
    def breaks(self) -> int:
        """Zeitfenster des Turniers, in denen die Mannschaft nicht spielt."""
        return len(self.pause_slots)

    @property
    def opponents(self) -> list[str]:
        names = []
        for game in self.games:
            other = game.team_b if game.team_a.name == self.team.name else game.team_a
            names.append(other.name)
        return names


@dataclass
class Schedule:
    """Ergebnis der Planung."""

    teams: list[Team]
    slots: list[Slot]
    planned_slots: int
    window_slots: int
    capacity: int
    game_duration: int
    break_duration: int
    total_duration: int
    fields: int
    pairings_total: int
    max_break_streak: int = 0
    unscheduled_pairs: list[tuple[str, str]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    team_stats: dict[str, TeamStats] = field(default_factory=dict)

    @property
    def games(self) -> list[Game]:
        return [game for slot in self.slots for game in slot.games]

    @property
    def game_count(self) -> int:
        return sum(len(slot.games) for slot in self.slots)

    @property
    def used_slots(self) -> int:
        return sum(1 for slot in self.slots if slot.games)

    @property
    def active_slots(self) -> list[Slot]:
        """Zeitfenster, die zum Turnier gehören (erstes bis letztes Spiel)."""
        return self.slots[: self.window_slots]

    @property
    def last_end(self) -> datetime | None:
        played = [slot for slot in self.active_slots if slot.games]
        return played[-1].end if played else None

    def per_field(self) -> dict[int, list[Game]]:
        result: dict[int, list[Game]] = {number: [] for number in range(1, self.fields + 1)}
        for game in self.games:
            result[game.field_no].append(game)
        return result


# --------------------------------------------------------------------------- #
# Planung
# --------------------------------------------------------------------------- #
def _allowed_pairs(teams: list[Team], same_club_allowed: bool) -> list[tuple[Team, Team]]:
    pairs = []
    for a, b in combinations(teams, 2):
        if not same_club_allowed and a.club == b.club:
            continue
        pairs.append((a, b))
    return pairs


def _window(slots: list[Slot]) -> int:
    """Letztes Zeitfenster, in dem noch gespielt wird."""
    return max((slot.number for slot in slots if slot.games), default=0)


def _breaks_over_window(slots: list[Slot], teams: list[Team], window: int) -> dict[str, int]:
    """Pausen je Mannschaft innerhalb des Turniers (bis Zeitfenster ``window``)."""
    return {
        team.name: sum(1 for slot in slots[:window] if team.name not in slot.occupants)
        for team in teams
    }


def _play_slots(slots: list[Slot], teams: list[Team], window: int) -> dict[str, set[int]]:
    """Zeitfenster, in denen eine Mannschaft spielt."""
    play: dict[str, set[int]] = {team.name: set() for team in teams}
    for slot in slots[:window]:
        for game in slot.games:
            play[game.team_a.name].add(slot.number)
            play[game.team_b.name].add(slot.number)
    return play


def _streak_stats(play: set[int], window: int) -> tuple[int, int, int]:
    """(längste Pausenserie, Anzahl Pausenpaare, Spiele ab dem dritten in Folge)."""
    longest = 0
    break_pairs = 0
    heavy_games = 0
    run_break = 0
    run_game = 0
    for number in range(1, window + 1):
        if number in play:
            run_game += 1
            run_break = 0
            if run_game >= 3:
                heavy_games += 1
        else:
            if run_break >= 1:
                break_pairs += 1
            run_break += 1
            run_game = 0
            longest = max(longest, run_break)
    return longest, break_pairs, heavy_games


def _cost(slots: list[Slot], teams: list[Team], window: int, fields: int) -> tuple[int, int, int, int]:
    """Bewertung: kurze Pausenserien, gestreute Pausen, keine Spielserien, spät freie Felder."""
    play = _play_slots(slots, teams, window)
    stats = [_streak_stats(play[team.name], window) for team in teams]
    # Ungenutzte Feldplätze möglichst erst am Ende des Turniers (Slot 1 wiegt am schwersten)
    late_spare = sum(
        (fields - len(slot.games)) * (window + 1 - slot.number) for slot in slots[:window]
    )
    return (
        max((item[0] for item in stats), default=0),
        sum(item[1] for item in stats),
        sum(item[2] for item in stats),
        late_spare,
    )


def _fits(game: Game, slot: Slot, fields: int) -> bool:
    """Passt das Spiel in dieses Zeitfenster (Platz frei, keine Mannschaft doppelt)?"""
    if len(slot.games) >= fields:
        return False
    return game.team_a.name not in slot.occupants and game.team_b.name not in slot.occupants


def _spread_breaks(slots: list[Slot], teams: list[Team], settings) -> None:
    """Pausen gleichmäßig verteilen: Pausenserien per Verschieben/Tauschen verkürzen.

    Es werden nur Plätze innerhalb des Turniers getauscht, die Mannschaften spielen
    also weiterhin genau gleich oft (Pausen-Mindestzahl bleibt erfüllt) und das
    Turnierende verschiebt sich nicht.
    """
    window = _window(slots)
    if window == 0 or settings.max_breaks_in_a_row <= 0:
        return
    active = slots[:window]
    best = _cost(slots, teams, window, settings.fields)
    for _ in range(400):
        improved = False

        # a) Spiel in ein anderes Zeitfenster verschieben
        for slot in active:
            for game in list(slot.games):
                for target in active:
                    if target is slot or not _fits(game, target, settings.fields):
                        continue
                    slot.games.remove(game)
                    target.games.append(game)
                    if _window(slots) != window:
                        target.games.remove(game)
                        slot.games.append(game)
                        continue
                    attempt = _cost(slots, teams, window, settings.fields)
                    if attempt < best:
                        best = attempt
                        game.slot = target.number
                        improved = True
                        break
                    target.games.remove(game)
                    slot.games.append(game)
                if improved:
                    break
            if improved:
                break

        # b) zwei Spiele die Zeitfenster tauschen lassen
        for first in active:
            for second in active:
                if second.number <= first.number:
                    continue
                for game_a in list(first.games):
                    for game_b in list(second.games):
                        if game_a.team_a.name in second.occupants or game_a.team_b.name in second.occupants:
                            continue
                        if game_b.team_a.name in first.occupants or game_b.team_b.name in first.occupants:
                            continue
                        first.games.remove(game_a)
                        second.games.remove(game_b)
                        first.games.append(game_b)
                        second.games.append(game_a)
                        attempt = _cost(slots, teams, window, settings.fields)
                        if attempt < best:
                            best = attempt
                            game_a.slot, game_b.slot = second.number, first.number
                            improved = True
                            break
                        first.games.remove(game_b)
                        second.games.remove(game_a)
                        first.games.append(game_a)
                        second.games.append(game_b)
                    if improved:
                        break
                if improved:
                    break
            if improved:
                break

        if not improved:
            return


def _enforce_breaks(slots: list[Slot], teams: list[Team], settings) -> None:
    """Pausen-Regel nachschärfen: Spiele notfalls in spätere Zeitfenster verschieben.

    Ein verschobenes Spiel verlängert das Turnier, gibt der Mannschaft an ihrem
    bisherigen Spielort aber die Pause zurück. Verschoben wird nur, wenn im
    Ziel-Zeitfenster Platz frei ist und keine Mannschaft doppelt spielen würde.
    """
    if settings.min_breaks_per_team <= 0:
        return
    for _ in range(500):
        window = _window(slots)
        if window == 0:
            return
        breaks = _breaks_over_window(slots, teams, window)
        short = [team for team in teams if breaks[team.name] < settings.min_breaks_per_team]
        if not short:
            return
        moved = False
        for team in short:
            own = [
                (slot, game)
                for slot in slots
                for game in slot.games
                if team.name in (game.team_a.name, game.team_b.name)
            ]
            for slot, game in reversed(own):
                for target in slots[window:]:  # nur Zeitfenster nach dem aktuellen Turnierende
                    if len(target.games) >= settings.fields:
                        continue
                    if game.team_a.name in target.occupants or game.team_b.name in target.occupants:
                        continue
                    slot.games.remove(game)
                    game.slot = target.number
                    target.games.append(game)
                    moved = True
                    break
                if moved:
                    break
            if moved:
                break
        if not moved:
            return  # mit den vorhandenen Zeitfenstern nicht auflösbar


def create_schedule(teams: list[Team], settings, start: datetime | None = None) -> Schedule:
    """Spielplan erzeugen.

    Algorithmus:
    1. Alle erlaubten Paarungen bilden (Vereinsregel beachten).
    2. Zeitfenster = wie oft (Spieldauer + Pause) in die Turnierdauer passt.
    3. Zeitfenster der Reihe nach füllen: je Feld die Paarung mit den wenigsten
       bisherigen Spielen wählen (faire Verteilung), Mannschaften dürfen pro
       Zeitfenster nur einmal spielen, Paarungen sich nicht wiederholen.
    4. Pausen-Regel: eine Mannschaft wird nur angesetzt, wenn sie ihre Mindestzahl
       an Pausen noch erreichen kann; danach werden Spiele bei Bedarf in spätere
       Zeitfenster verschoben.
    5. Pausen zählen nur Zeitfenster, die zum Turnier gehören (erstes bis letztes Spiel).
    """
    if len(teams) < 2:
        raise ValueError("Es werden mindestens 2 Mannschaften benötigt")

    start = start or datetime(2000, 1, 1, 10, 0)
    rng = random.Random(settings.seed) if settings.seed is not None else None

    pairs = _allowed_pairs(teams, settings.same_club_allowed)
    planned_slots = settings.planned_slots()
    capacity = planned_slots * settings.fields

    # Startzeiten der Zeitfenster
    slot_starts = [start + timedelta(minutes=i * settings.slot_minutes) for i in range(planned_slots)]
    slots = [
        Slot(number=i + 1, start=slot_starts[i], end=slot_starts[i] + timedelta(minutes=settings.game_duration_minutes))
        for i in range(planned_slots)
    ]

    # Deterministische Grundordnung + optionales Rauschen für die Gleichstandswahl
    pair_order = sorted(pairs, key=lambda p: (p[0].club, p[0].name, p[1].club, p[1].name))
    noise = {id(pair): rng.random() for pair in pair_order} if rng else {id(pair): 0.0 for pair in pair_order}

    played: dict[str, int] = {team.name: 0 for team in teams}
    idle: dict[str, int] = {team.name: 0 for team in teams}
    played_prev: dict[str, bool] = {team.name: False for team in teams}
    run_break: dict[str, int] = {team.name: 0 for team in teams}
    remaining = list(pair_order)
    scheduled_keys: set[tuple[str, str]] = set()
    game_number = 0

    def would_block_breaks(team: Team, slot_index: int) -> bool:
        """Würde ein Einsatz jetzt die Mindestzahl an Pausen unmöglich machen?"""
        if settings.min_breaks_per_team <= 0:
            return False
        rest_slots_after = planned_slots - slot_index - 1
        return idle[team.name] + rest_slots_after < settings.min_breaks_per_team

    for slot_index, slot in enumerate(slots):
        for _ in range(settings.fields):
            best: tuple | None = None
            best_pair: tuple[Team, Team] | None = None
            for pair in remaining:
                a, b = pair
                if a.name in slot.occupants or b.name in slot.occupants:
                    continue
                if would_block_breaks(a, slot_index) or would_block_breaks(b, slot_index):
                    continue
                score = (
                    played[a.name] + played[b.name],
                    -(run_break[a.name] + run_break[b.name]),  # wer lange pausiert hat, spielt zuerst
                    int(played_prev[a.name]) + int(played_prev[b.name]),
                    noise[id(pair)],
                )
                if best is None or score < best:
                    best = score
                    best_pair = pair
            if best_pair is None:
                break
            a, b = best_pair
            game_number += 1
            slot.games.append(Game(number=game_number, slot=slot.number, field_no=len(slot.games) + 1, team_a=a, team_b=b))
            played[a.name] += 1
            played[b.name] += 1
            scheduled_keys.add(tuple(sorted((a.name, b.name))))
            remaining.remove(best_pair)
        for team in teams:
            played_prev[team.name] = team.name in slot.occupants
            if team.name in slot.occupants:
                run_break[team.name] = 0
            else:
                idle[team.name] += 1
                run_break[team.name] += 1

    # --- Nachbesserung: fehlende Paarungen in freie Plätze einsortieren ------ #
    unscheduled = [pair for pair in pair_order if tuple(sorted((pair[0].name, pair[1].name))) not in scheduled_keys]
    if unscheduled and len(pairs) <= capacity:
        games_so_far: dict[str, int] = {team.name: 0 for team in teams}
        for slot in slots:
            for game in slot.games:
                games_so_far[game.team_a.name] += 1
                games_so_far[game.team_b.name] += 1
        max_games = planned_slots - settings.min_breaks_per_team
        progress = True
        while unscheduled and progress:
            progress = False
            for pair in list(unscheduled):
                a, b = pair
                if games_so_far[a.name] >= max_games or games_so_far[b.name] >= max_games:
                    continue
                for slot in slots:
                    if len(slot.games) >= settings.fields:
                        continue
                    if a.name in slot.occupants or b.name in slot.occupants:
                        continue
                    game_number += 1
                    slot.games.append(
                        Game(number=game_number, slot=slot.number, field_no=len(slot.games) + 1, team_a=a, team_b=b)
                    )
                    games_so_far[a.name] += 1
                    games_so_far[b.name] += 1
                    unscheduled.remove(pair)
                    progress = True
                    break
                if progress:
                    break

    # --- Pausen-Regel durchsetzen ------------------------------------------- #
    _enforce_breaks(slots, teams, settings)

    # --- Pausen gleichmäßig verteilen (lange Pausenserien vermeiden) --------- #
    _spread_breaks(slots, teams, settings)

    # --- Einheitliche Nummerierung in zeitlicher Reihenfolge ----------------- #
    counter = 0
    for slot in slots:
        slot.games.sort(key=lambda g: g.number)
        for position, game in enumerate(slot.games, start=1):
            counter += 1
            game.number = counter
            game.field_no = position

    # --- Kennzahlen --------------------------------------------------------- #
    window = _window(slots)
    all_games = [game for slot in slots for game in slot.games]
    play = _play_slots(slots, teams, window)
    stats: dict[str, TeamStats] = {}
    for team in teams:
        own = [game for game in all_games if team.name in (game.team_a.name, game.team_b.name)]
        own.sort(key=lambda g: g.slot)
        pauses = [slot for slot in slots[:window] if team.name not in slot.occupants]
        longest, _pairs, _heavy = _streak_stats(play[team.name], window)
        stats[team.name] = TeamStats(
            team=team, games=own, pause_slots=pauses, longest_break_run=longest
        )

    schedule = Schedule(
        teams=teams,
        slots=slots,
        planned_slots=planned_slots,
        window_slots=window,
        capacity=capacity,
        game_duration=settings.game_duration_minutes,
        break_duration=settings.break_minutes,
        total_duration=settings.total_duration_minutes,
        fields=settings.fields,
        pairings_total=len(pairs),
        max_break_streak=max((s.longest_break_run for s in stats.values()), default=0),
        unscheduled_pairs=[(a.name, b.name) for a, b in unscheduled],
        team_stats=stats,
    )
    _add_notes(schedule, settings)
    return schedule


def _add_notes(schedule: Schedule, settings) -> None:
    """Hinweise zu Auslastung, Fairness und Pausen ergänzen."""
    notes = schedule.notes
    warnings = schedule.warnings

    counts = [stats.played for stats in schedule.team_stats.values()]
    if counts and max(counts) - min(counts) > 1:
        warnings.append(
            f"Unfaire Spielverteilung: zwischen {min(counts)} und {max(counts)} Spielen pro Mannschaft"
        )

    if schedule.unscheduled_pairs:
        notes.append(
            f"{len(schedule.unscheduled_pairs)} von {schedule.pairings_total} möglichen Paarungen passen nicht "
            "in die Turnierdauer (bzw. sind mit der Pausen-Regel nicht vereinbar)."
        )
    elif schedule.pairings_total <= schedule.capacity and schedule.game_count < schedule.pairings_total:
        warnings.append("Nicht alle möglichen Paarungen konnten eingeplant werden (Platzierungskonflikt).")

    if schedule.pairings_total < schedule.capacity:
        notes.append(
            f"Zu wenige Teams für die Turnierdauer: {schedule.pairings_total} mögliche Paarungen, "
            f"{schedule.capacity} Plätze. Das Turnier endet entsprechend früher."
        )

    mins = settings.min_breaks_per_team
    if mins > 0:
        short = [s.team.name for s in schedule.team_stats.values() if s.breaks < mins]
        if short:
            warnings.append(
                "Mindestzahl an Pausen nicht für alle Mannschaften erreichbar: " + ", ".join(sorted(short))
            )
        else:
            notes.append(
                f"Jede Mannschaft hat mindestens {mins} Pause(n) (Zeitfenster des Turniers ohne eigenes Spiel)."
            )

    target = settings.max_breaks_in_a_row
    if target > 0:
        worst = schedule.max_break_streak
        if worst <= target:
            notes.append(f"Keine Mannschaft pausiert mehr als {target} Zeitfenster hintereinander.")
        else:
            longest_teams = sorted(
                s.team.name for s in schedule.team_stats.values() if s.longest_break_run == worst
            )
            warnings.append(
                f"{worst} Pausen hintereinander bei " + ", ".join(longest_teams)
                + f" (Ziel: höchstens {target}); mit dieser Mannschafts- und Feldzahl nicht besser darstellbar."
            )

    schedule.notes = notes
    schedule.warnings = warnings
