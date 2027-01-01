"""Tests für Konfiguration, Mannschaftsliste und Exporte."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import pytest
from openpyxl import load_workbook

from turnierplaner.config import ConfigError, build_teams, load_config
from turnierplaner.export_pdf import escape, render_latex
from turnierplaner.export_xlsx import write_xlsx
from turnierplaner.scheduler import create_schedule

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(__file__).resolve().parent / "data"
TEST_CONFIG = DATA_DIR / "turnier.yaml"


def test_load_config_yaml():
    config = load_config(TEST_CONFIG)
    assert config.title == "Testturnier"
    assert config.date_label == "12.06.2027"
    assert config.time_label == "10:00"
    assert config.settings.fields == 2
    assert config.settings.game_duration_minutes == 10
    assert config.settings.break_minutes == 4
    assert config.settings.total_duration_minutes == 120
    assert config.settings.same_club_allowed is False
    assert config.settings.min_breaks_per_team == 1
    assert config.settings.planned_slots() == 8
    assert config.show_results is False  # Turnier ohne Ergebniseintrag
    assert [team.name for team in config.teams][:2] == ["TV Musterstadt I", "TV Musterstadt II"]
    assert config.teams[0].club == "TV Musterstadt"


def test_shipped_configs_still_parse():
    """Die mitgelieferten Konfigurationen müssen lesbar bleiben (echte Turnierdateien optional)."""
    for name in ("config.yaml", "config.example.yaml", "tests/data/turnier.yaml", "config.local.yaml"):
        path = PROJECT_ROOT / name
        if not path.exists():
            continue
        config = load_config(path)
        assert len(config.teams) >= 2
        assert config.settings.game_duration_minutes > 0
        assert config.settings.planned_slots() >= 1


def test_file_based_team_list_is_rejected(tmp_path: Path):
    """teams: datei: wird nicht mehr unterstützt -> klare Fehlermeldung."""
    path = tmp_path / "alt.yaml"
    path.write_text(
        "turnier:\n  datum: 2027-06-12\nteams:\n  datei: teams.txt\n"
        "zeit:\n  spieldauer_minuten: 10\n  turnierdauer_minuten: 60\n",
        encoding="utf-8",
    )
    with pytest.raises(ConfigError, match="liste"):
        load_config(path)


def test_results_columns_are_optional(tmp_path: Path):
    base = load_config(TEST_CONFIG)
    schedule = create_schedule(base.teams, base.settings, base.start)

    without = write_xlsx(tmp_path / "ohne.xlsx", base, schedule)
    sheet = load_workbook(without)["Spielplan"]
    header_row = next(row for row in range(1, 15) if sheet.cell(row=row, column=1).value == "Spiel")
    headers = [sheet.cell(row=header_row, column=col).value for col in range(1, 8)]
    assert "Ergebnis Feld 1" not in headers
    assert headers[:4] == ["Spiel", "Zeit", "Feld 1", "Feld 2"]

    with_results = replace(base, show_results=True)
    target = write_xlsx(tmp_path / "mit.xlsx", with_results, schedule)
    sheet = load_workbook(target)["Spielplan"]
    header_row = next(row for row in range(1, 15) if sheet.cell(row=row, column=1).value == "Spiel")
    headers = [sheet.cell(row=header_row, column=col).value for col in range(1, 8)]
    assert headers[:5] == ["Spiel", "Zeit", "Feld 1", "Ergebnis Feld 1", "Feld 2"]


def test_config_with_inline_teams(tmp_path: Path):
    path = tmp_path / "config.yaml"
    path.write_text(
        "turnier:\n  titel: Test\n  datum: 2026-10-03\n  startzeit: '09:30'\n"
        "teams:\n  liste: ['A', 'B', 'C']\n"
        "felder: 1\n"
        "zeit:\n  spieldauer_minuten: 8\n  pause_minuten: 2\n  turnierdauer_minuten: 60\n"
        "regeln:\n  gleicher_verein_erlaubt: true\n  min_pausen_pro_team: 0\n",
        encoding="utf-8",
    )
    config = load_config(path)
    assert config.time_label == "09:30"
    assert len(config.teams) == 3
    assert config.settings.same_club_allowed is True
    assert config.settings.planned_slots() == 6  # (60+2)//10


def test_config_errors(tmp_path: Path):
    missing = tmp_path / "nope.yaml"
    with pytest.raises(ConfigError):
        load_config(missing)

    bad = tmp_path / "bad.yaml"
    bad.write_text("turnier:\n  datum: 2026-10-03\nteams:\n  liste: ['A', 'B']\n", encoding="utf-8")
    with pytest.raises(ConfigError):
        load_config(bad)

    no_teams = tmp_path / "empty.yaml"
    no_teams.write_text(
        "turnier:\n  datum: 2026-10-03\nteams:\n  liste: ['A']\nzeit:\n  spieldauer_minuten: 10\n  turnierdauer_minuten: 60\n",
        encoding="utf-8",
    )
    with pytest.raises(ConfigError):
        load_config(no_teams)


def test_build_teams_explicit_club():
    teams = build_teams(["Verein A: Erste", "Verein B: Zweite"])
    assert teams[0].club == "Verein A"
    assert teams[0].name == "Erste"


def test_duplicate_team_rejected():
    with pytest.raises(ConfigError):
        build_teams(["A", "A"])


# --------------------------------------------------------------------------- #
# Exporte
# --------------------------------------------------------------------------- #
def _schedule(config):
    return create_schedule(config.teams, config.settings, config.start)


def test_write_xlsx(tmp_path: Path):
    config = replace(load_config(TEST_CONFIG), show_results=True)
    schedule = _schedule(config)
    target = tmp_path / "spielplan.xlsx"
    written = write_xlsx(target, config, schedule)
    assert written.exists()

    workbook = load_workbook(written)
    assert {"Spielplan", "Je Mannschaft", "Je Feld", "Zusammenfassung"} <= set(workbook.sheetnames)

    sheet = workbook["Spielplan"]
    assert sheet["A1"].value == config.title
    # Kopfzeile mit den Feldspalten finden
    header_row = next(row for row in range(1, 15) if sheet.cell(row=row, column=1).value == "Spiel")
    assert sheet.cell(row=header_row, column=3).value == "Feld 1"
    assert sheet.cell(row=header_row, column=5).value == "Feld 2"

    pairings = {
        sheet.cell(row=row, column=col).value
        for row in range(header_row + 1, header_row + 1 + schedule.window_slots)
        for col in (3, 5)
        if sheet.cell(row=row, column=col).value
    }
    assert len(pairings) == schedule.game_count

    per_team = workbook["Je Mannschaft"]
    text = "\n".join(
        str(cell.value) for row in per_team.iter_rows() for cell in row if cell.value is not None
    )
    for team in config.teams:
        assert team.name in text


def test_xlsx_marks_pause_slots(tmp_path: Path):
    config = load_config(TEST_CONFIG)
    schedule = _schedule(config)
    workbook = load_workbook(write_xlsx(tmp_path / "pausen.xlsx", config, schedule))
    sheet = workbook["Je Mannschaft"]

    first_team = sorted(schedule.team_stats.values(), key=lambda s: (s.team.club, s.team.name))[0]
    header_row = next(row for row in range(1, 15) if sheet.cell(row=row, column=1).value == "Mannschaft")
    block = [
        row
        for row in range(header_row + 1, header_row + 1 + schedule.window_slots)
    ]
    # Jede Mannschaft hat genau ein Zeitfenster pro Zeile: Spiel oder Pause
    assert len(block) == schedule.window_slots
    pause_rows = [row for row in block if sheet.cell(row=row, column=6).value == "PAUSE"]
    assert len(pause_rows) == first_team.breaks
    assert first_team.breaks >= 1
    game_rows = [row for row in block if sheet.cell(row=row, column=6).value not in (None, "PAUSE")]
    assert len(game_rows) == first_team.played
    summary = sheet.cell(row=header_row + 1 + schedule.window_slots, column=1).value
    assert summary == (
        f"{first_team.played} Spiel(e), {first_team.breaks} Pause(n), "
        f"längste Pausenserie: {first_team.longest_break_run}"
    )


def test_render_latex_contains_every_game():
    config = load_config(TEST_CONFIG)
    schedule = _schedule(config)
    latex = render_latex(config, schedule)
    assert r"\documentclass" in latex
    assert r"\begin{document}" in latex
    assert r"\end{document}" in latex
    for game in schedule.games:
        assert escape(game.pairing) in latex
    # Seite 1 Spielplan, Seite 2+ Mannschaften (zweispaltig), Seite 3 Felder, Seite 4 Hinweise
    assert latex.count(r"\begin{longtable}") == 2
    assert r"\begin{multicols}{2}" in latex
    assert latex.count(r"\begin{tabular}") == len(schedule.teams)
    assert latex.index("Spielplan") < latex.index("Übersicht je Mannschaft")
    assert latex.index("Übersicht je Mannschaft") < latex.index("Übersicht je Feld")
    assert latex.index("Übersicht je Feld") < latex.index("Hinweise")
    assert latex.count(r"\clearpage") == 3


def test_latex_omits_result_columns_when_disabled():
    config = load_config(TEST_CONFIG)  # ergebnisse: false
    assert config.show_results is False
    latex = render_latex(config, _schedule(config))
    assert r"\textbf{Erg.}" not in latex
    assert "Ergebnis" not in latex

    with_results = replace(config, show_results=True)
    latex = render_latex(with_results, _schedule(with_results))
    assert r"\textbf{Erg.}" in latex


def test_latex_marks_pauses_per_team():
    config = load_config(TEST_CONFIG)
    schedule = _schedule(config)
    latex = render_latex(config, schedule)
    assert latex.count(r"\textit{Pause}") == sum(
        stats.breaks for stats in schedule.team_stats.values()
    )


def test_latex_escaping():
    assert escape("A & B_1 %") == r"A \& B\_1 \%"
    assert escape("SG Grünheide") == "SG Grünheide"
