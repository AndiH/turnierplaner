"""Kommandozeile: turnierplaner --config config.yaml"""

from __future__ import annotations

import argparse
import sys
from dataclasses import replace
from pathlib import Path

from .config import ConfigError, load_config
from .export_pdf import LatexError, write_pdf
from .export_xlsx import write_xlsx
from .scheduler import Schedule, create_schedule


def _print_schedule(config, schedule: Schedule) -> None:
    print(f"{config.title} · {config.date_label} · Beginn {config.time_label}")
    if config.location:
        print(config.location)
    print(
        f"{len(config.teams)} Mannschaften · {schedule.game_duration} Min./Spiel · "
        f"{schedule.break_duration} Min. Pause · {schedule.fields} Feld(er) · "
        f"{schedule.total_duration} Min. Turnierdauer"
    )
    print(
        f"{schedule.game_count} Spiele · {schedule.used_slots}/{schedule.planned_slots} Zeitfenster belegt · "
        f"{schedule.pairings_total} mögliche Paarungen"
    )
    print()
    width = 6 + 13 + schedule.fields * 30
    print("-" * width)
    header = f"{'Spiel':>5}  {'Zeit':<12}"
    for number in range(1, schedule.fields + 1):
        header += f"  {'Feld ' + str(number):<27}"
    print(header)
    print("-" * width)
    for slot in schedule.slots:
        if not slot.games:
            continue
        by_field = {game.field_no: game for game in slot.games}
        row = f"{slot.number:>5}  {slot.label:<12}"
        for number in range(1, schedule.fields + 1):
            game = by_field.get(number)
            row += f"  {(game.pairing if game else '–'):<27}"
        print(row)
    print("-" * width)
    print()
    print("Spiele pro Mannschaft:")
    for stats in sorted(schedule.team_stats.values(), key=lambda s: (-s.played, s.team.name)):
        print(
            f"  {stats.team.name:<20} {stats.played} Spiel(e), {stats.breaks} Pause(n), "
            f"längste Pausenserie: {stats.longest_break_run}"
        )
    for note in schedule.notes:
        print(f"  Hinweis: {note}")
    for warning in schedule.warnings:
        print(f"  ACHTUNG: {warning}")
    print()


def resolve_config_path(explicit: str | None = None) -> Path:
    """Konfigurationsdatei bestimmen: eigene Datei > config.yaml > config.example.yaml."""
    if explicit:
        return Path(explicit)
    cwd = Path.cwd()
    for candidate in ("config.yaml", "config.example.yaml"):
        if (cwd / candidate).exists():
            return Path(candidate)
    return Path("config.yaml")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="turnierplaner",
        description="Spielplan für ein Handballturnier erzeugen (Excel und/oder PDF).",
    )
    parser.add_argument(
        "--config",
        "-c",
        help="YAML-Konfigurationsdatei (Standard: config.yaml, sonst config.example.yaml)",
    )
    parser.add_argument("--excel", help="Zielpfad für die Excel-Datei (überschreibt die Konfiguration)")
    parser.add_argument("--pdf", help="Zielpfad für die PDF-Datei (überschreibt die Konfiguration)")
    parser.add_argument("--no-excel", action="store_true", help="keine Excel-Datei schreiben")
    parser.add_argument("--no-pdf", action="store_true", help="kein PDF schreiben")
    parser.add_argument("--seed", type=int, help="Zufallszahl für reproduzierbare Varianten des Spielplans")
    parser.add_argument("--quiet", "-q", action="store_true", help="keine Ausgabe des Spielplans im Terminal")
    args = parser.parse_args(argv)

    try:
        config = load_config(resolve_config_path(args.config))
    except ConfigError as error:
        print(f"Fehler in der Konfiguration: {error}", file=sys.stderr)
        return 2

    if args.seed is not None:
        config = replace(config, settings=replace(config.settings, seed=args.seed))
    excel_path = Path(args.excel) if args.excel else (None if args.no_excel else config.excel_path)
    pdf_path = Path(args.pdf) if args.pdf else config.pdf_path
    if args.no_pdf:
        pdf_path = None

    try:
        schedule = create_schedule(config.teams, config.settings, config.start)
    except ValueError as error:
        print(f"Fehler bei der Planung: {error}", file=sys.stderr)
        return 2

    if not args.quiet:
        _print_schedule(config, schedule)

    if excel_path:
        written = write_xlsx(excel_path, config, schedule)
        print(f"Excel geschrieben: {written}")
    if pdf_path and (config.make_pdf or args.pdf):
        try:
            written = write_pdf(pdf_path, config, schedule)
            print(f"PDF geschrieben:   {written}")
        except LatexError as error:
            print(f"PDF konnte nicht erzeugt werden: {error}", file=sys.stderr)
            print("Excel-Datei ist trotzdem verfügbar.", file=sys.stderr)
            return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
