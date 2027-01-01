"""Excel-Ausgabe des Spielplans (openpyxl)."""

from __future__ import annotations

from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .config import Config
from .scheduler import Schedule

HEADER_FILL = PatternFill("solid", fgColor="1F4E79")
HEADER_FONT = Font(bold=True, color="FFFFFF")
SUB_FILL = PatternFill("solid", fgColor="DCE6F1")
PAUSE_FILL = PatternFill("solid", fgColor="F2F2F2")
BOLD = Font(bold=True)
CENTER = Alignment(horizontal="center", vertical="center")
LEFT = Alignment(horizontal="left", vertical="center")
THIN = Side(style="thin", color="B0B0B0")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def _title_block(ws, config: Config, schedule: Schedule) -> int:
    ws["A1"] = config.title
    ws["A1"].font = Font(bold=True, size=16)
    ws["A2"] = f"{config.date_label} · Beginn {config.time_label}" + (f" · {config.location}" if config.location else "")
    ws["A3"] = (
        f"{schedule.game_duration} Min. pro Spiel · {schedule.break_duration} Min. Pause · "
        f"{schedule.fields} Feld(er) · geplante Turnierdauer {schedule.total_duration} Min."
    )
    ws["A3"].font = Font(italic=True, size=9)
    return 5


def _style_header(ws, row: int, columns: int) -> None:
    for col in range(1, columns + 1):
        cell = ws.cell(row=row, column=col)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = CENTER
        cell.border = BOX


def _sheet_spielplan(wb: Workbook, config: Config, schedule: Schedule) -> None:
    ws = wb.create_sheet("Spielplan")
    row = _title_block(ws, config, schedule)
    headers = ["Spiel", "Zeit"]
    for number in range(1, schedule.fields + 1):
        headers.append(f"Feld {number}")
        if config.show_results:
            headers.append(f"Ergebnis Feld {number}")
    for index, header in enumerate(headers, start=1):
        ws.cell(row=row, column=index, value=header)
    _style_header(ws, row, len(headers))
    row += 1

    step = 2 if config.show_results else 1
    for slot in schedule.active_slots:
        ws.cell(row=row, column=1, value=f"{slot.number}").alignment = CENTER
        ws.cell(row=row, column=2, value=slot.label).alignment = CENTER
        by_field = {game.field_no: game for game in slot.games}
        for number in range(1, schedule.fields + 1):
            game = by_field.get(number)
            base = 3 + (number - 1) * step
            if game:
                text = game.pairing
            else:
                text = "Pause (kein Spiel)" if not slot.games else "–"
            ws.cell(row=row, column=base, value=text).alignment = LEFT
            if config.show_results:
                ws.cell(row=row, column=base + 1, value=":").alignment = CENTER
        for col in range(1, len(headers) + 1):
            ws.cell(row=row, column=col).border = BOX
            if col > 2:
                ws.cell(row=row, column=col).fill = SUB_FILL
        row += 1

    row += 1
    for text in [*schedule.notes, *[f"ACHTUNG: {w}" for w in schedule.warnings]]:
        ws.cell(row=row, column=1, value=text).font = Font(italic=True, size=9)
        row += 1

    widths = [7, 14] + ([22, 14] if config.show_results else [26]) * schedule.fields
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(index)].width = width


def _sheet_je_mannschaft(wb: Workbook, config: Config, schedule: Schedule) -> None:
    ws = wb.create_sheet("Je Mannschaft")
    row = _title_block(ws, config, schedule)
    headers = ["Mannschaft", "Verein", "Spiel", "Zeit", "Feld", "Gegner"]
    if config.show_results:
        headers.append("Ergebnis")
    for index, header in enumerate(headers, start=1):
        ws.cell(row=row, column=index, value=header)
    _style_header(ws, row, len(headers))
    row += 1

    for stats in sorted(schedule.team_stats.values(), key=lambda s: (s.team.club, s.team.name)):
        start_row = row
        ws.cell(row=start_row, column=1, value=stats.team.name).font = BOLD
        ws.cell(row=start_row, column=1).alignment = LEFT
        ws.cell(row=start_row, column=2, value=stats.team.club)
        for slot in schedule.active_slots:
            game = next((g for g in slot.games if stats.team.name in (g.team_a.name, g.team_b.name)), None)
            if game:
                opponent = game.team_b if game.team_a.name == stats.team.name else game.team_a
                ws.cell(row=row, column=3, value=game.number)
                ws.cell(row=row, column=5, value=game.field_no)
                ws.cell(row=row, column=6, value=opponent.name)
            else:
                ws.cell(row=row, column=3, value="–")
                ws.cell(row=row, column=5, value="–")
                cell = ws.cell(row=row, column=6, value="PAUSE")
                cell.font = Font(italic=True, color="808080")
            ws.cell(row=row, column=4, value=slot.label)
            for col in (3, 4, 5):
                ws.cell(row=row, column=col).alignment = CENTER
            if config.show_results:
                ws.cell(row=row, column=7, value=":").alignment = CENTER
            for col in range(1, len(headers) + 1):
                ws.cell(row=row, column=col).border = BOX
                if not game:
                    ws.cell(row=row, column=col).fill = PAUSE_FILL
            row += 1
        ws.cell(row=row, column=1, value=(
            f"{stats.played} Spiel(e), {stats.breaks} Pause(n), "
            f"längste Pausenserie: {stats.longest_break_run}"
        )).font = Font(italic=True, size=9)
        row += 2

    widths = [24, 16, 7, 14, 7, 24] + ([12] if config.show_results else [])
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(index)].width = width


def _sheet_je_feld(wb: Workbook, config: Config, schedule: Schedule) -> None:
    ws = wb.create_sheet("Je Feld")
    row = _title_block(ws, config, schedule)
    headers = ["Feld", "Spiel", "Zeit", "Paarung"]
    if config.show_results:
        headers.append("Ergebnis")
    for index, header in enumerate(headers, start=1):
        ws.cell(row=row, column=index, value=header)
    _style_header(ws, row, len(headers))
    row += 1

    for field_no, games in sorted(schedule.per_field().items()):
        for game in games:
            slot = schedule.slots[game.slot - 1]
            ws.cell(row=row, column=1, value=field_no).alignment = CENTER
            ws.cell(row=row, column=2, value=game.number).alignment = CENTER
            ws.cell(row=row, column=3, value=slot.label).alignment = CENTER
            ws.cell(row=row, column=4, value=game.pairing)
            if config.show_results:
                ws.cell(row=row, column=5, value=":").alignment = CENTER
            for col in range(1, len(headers) + 1):
                ws.cell(row=row, column=col).border = BOX
            row += 1
        row += 1

    widths = [7, 7, 14, 32] + ([12] if config.show_results else [])
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(index)].width = width


def _sheet_zusammenfassung(wb: Workbook, config: Config, schedule: Schedule) -> None:
    ws = wb.create_sheet("Zusammenfassung")
    row = _title_block(ws, config, schedule)
    headers = ["Mannschaft", "Verein", "Spiele", "Pausen", "längste Serie", "Gegner"]
    for index, header in enumerate(headers, start=1):
        ws.cell(row=row, column=index, value=header)
    _style_header(ws, row, len(headers))
    row += 1
    for stats in sorted(schedule.team_stats.values(), key=lambda s: (-s.played, s.team.club, s.team.name)):
        ws.cell(row=row, column=1, value=stats.team.name)
        ws.cell(row=row, column=2, value=stats.team.club)
        ws.cell(row=row, column=3, value=stats.played).alignment = CENTER
        ws.cell(row=row, column=4, value=stats.breaks).alignment = CENTER
        ws.cell(row=row, column=5, value=stats.longest_break_run).alignment = CENTER
        ws.cell(row=row, column=6, value=", ".join(stats.opponents))
        for col in range(1, len(headers) + 1):
            ws.cell(row=row, column=col).border = BOX
        row += 1

    row += 1
    ws.cell(row=row, column=1, value="Kennzahlen").font = BOLD
    row += 1
    facts = [
        ("Mannschaften", len(schedule.teams)),
        ("Mögliche Paarungen", schedule.pairings_total),
        ("Spiele im Plan", schedule.game_count),
        ("Zeitfenster (geplant)", schedule.planned_slots),
        ("Zeitfenster (belegt)", schedule.used_slots),
        ("Plätze gesamt", schedule.capacity),
        ("Turnierende", schedule.last_end.strftime("%H:%M") if schedule.last_end else "–"),
    ]
    for label, value in facts:
        ws.cell(row=row, column=1, value=label).font = BOLD
        ws.cell(row=row, column=2, value=value)
        row += 1

    if schedule.notes or schedule.warnings:
        row += 1
        ws.cell(row=row, column=1, value="Hinweise").font = BOLD
        row += 1
        for text in schedule.notes:
            ws.cell(row=row, column=1, value=f"• {text}")
            row += 1
        for text in schedule.warnings:
            ws.cell(row=row, column=1, value=f"ACHTUNG: {text}").font = Font(color="C00000")
            row += 1

    if schedule.unscheduled_pairs:
        row += 1
        ws.cell(row=row, column=1, value="Nicht eingeplante Paarungen").font = BOLD
        row += 1
        for a, b in schedule.unscheduled_pairs:
            ws.cell(row=row, column=1, value=f"{a} – {b}")
            row += 1

    for index, width in enumerate([26, 18, 9, 9, 12, 60], start=1):
        ws.column_dimensions[get_column_letter(index)].width = width


def write_xlsx(path: str | Path, config: Config, schedule: Schedule) -> Path:
    """Spielplan als Excel-Arbeitsmappe schreiben."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()
    wb.remove(wb.active)
    _sheet_spielplan(wb, config, schedule)
    _sheet_je_mannschaft(wb, config, schedule)
    _sheet_je_feld(wb, config, schedule)
    _sheet_zusammenfassung(wb, config, schedule)
    wb.save(path)
    return path
