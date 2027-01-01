"""Integrationstest für das PDF-Layout (benötigt pdflatex und pypdf)."""

from __future__ import annotations

import re
import shutil
from dataclasses import replace
from pathlib import Path

import pytest

from turnierplaner.config import Settings, load_config
from turnierplaner.export_pdf import render_latex, write_pdf
from turnierplaner.scheduler import create_schedule

PROJECT_ROOT = Path(__file__).resolve().parents[1]
TEST_CONFIG = Path(__file__).resolve().parent / "data" / "turnier.yaml"

pytestmark = pytest.mark.skipif(
    shutil.which("pdflatex") is None, reason="pdflatex ist nicht installiert"
)


def _pages(pdf_path: Path) -> list[str]:
    pypdf = pytest.importorskip("pypdf")
    reader = pypdf.PdfReader(str(pdf_path))
    return [page.extract_text() or "" for page in reader.pages]


def _flat(text: str) -> str:
    """Silbentrennung und Zeilenumbrüche des extrahierten Textes entfernen."""
    return re.sub(r"-\s*\n\s*", "", text).replace("\n", " ")


def _squeeze(text: str) -> str:
    """Zusätzlich alle Leerzeichen entfernen (PDF-Textextraktion streut Leerzeichen)."""
    return re.sub(r"\s+", "", _flat(text))


def _field_page(pages: list[str]) -> int:
    return next(index for index, text in enumerate(pages) if "Übersicht je Feld" in text)


def _check_structure(pages: list[str], teams) -> None:
    """Seite 1 Spielplan · danach Mannschaftsblöcke · Felder ohne Fremdinhalt · Hinweise zuletzt."""
    pages = [_flat(page) for page in pages]
    squeezed = [_squeeze(page) for page in pages]
    assert "Spielplan" in pages[0], "Der Spielplan gehört auf Seite 1"
    assert "Übersicht je Mannschaft" in pages[1], "Die Mannschaftsübersicht startet auf Seite 2"

    field_page = _field_page(pages)
    assert field_page >= 2
    # Auf der Feld-Seite darf kein Mannschaftsblock mehr stehen
    assert "Gegner" not in pages[field_page], "Die Feldübersicht beginnt nicht auf einer neuen Seite"
    assert "Pause" not in pages[field_page]

    # Alle Seiten zwischen Spielplan und Feldübersicht gehören zur Mannschaftsübersicht
    for index in range(1, field_page):
        assert "Gegner" in pages[index], f"Seite {index + 1} enthält keine Mannschaftstabelle"

    # Überschrift und Tabelle einer Mannschaft stehen zusammen (minipage, nicht getrennt)
    table_headers = sum(text.count("Gegner") for text in pages[1:field_page])
    assert table_headers == len(teams), "je Mannschaft genau eine Tabelle"
    for team in teams:
        pattern = re.compile(re.escape(_squeeze(team.name)) + r"\(")
        found = False
        for text in squeezed[1:field_page]:
            match = pattern.search(text)
            if match is None:
                continue
            following = text[match.start() : match.start() + 160]
            assert "Gegner" in following, f"Tabelle von {team.name} steht nicht bei der Überschrift"
            assert "Spiel" in following
            found = True
            break
        assert found, f"Mannschaft {team.name} fehlt in der Übersicht"

    # Hinweise auf der letzten Seite, allein
    assert "Hinweise" in pages[-1]
    assert field_page < len(pages) - 1
    assert "Gegner" not in pages[-1]


def test_pdf_page_layout(tmp_path: Path):
    config = load_config(TEST_CONFIG)
    schedule = create_schedule(config.teams, config.settings, config.start)
    pdf = write_pdf(tmp_path / "spielplan.pdf", config, schedule)
    assert pdf.exists()
    pages = _pages(pdf)
    assert _squeeze(schedule.games[0].pairing) in _squeeze(pages[0])
    _check_structure(pages, schedule.teams)


def test_pdf_layout_with_ten_slots(tmp_path: Path):
    """Stressfall mit 10 Zeitfenstern: Struktur bleibt gleich, notfalls über zwei Seiten."""
    config = load_config(TEST_CONFIG)
    config = replace(config, settings=replace(config.settings, total_duration_minutes=140))
    schedule = create_schedule(config.teams, config.settings, config.start)
    assert schedule.window_slots == 10
    pages = _pages(write_pdf(tmp_path / "spielplan_10.pdf", config, schedule))
    _check_structure(pages, schedule.teams)


def test_pdf_page_layout_with_results(tmp_path: Path):
    config = replace(load_config(TEST_CONFIG), show_results=True)
    schedule = create_schedule(config.teams, config.settings, config.start)
    pages = _pages(write_pdf(tmp_path / "spielplan_ergebnisse.pdf", config, schedule))
    assert "Erg." in pages[0]
    latex = render_latex(config, schedule)
    assert latex.count(r"\begin{tabular}") == len(schedule.teams)
    assert latex.count(r"\begin{minipage}") == len(schedule.teams)
    _check_structure(pages, schedule.teams)


def test_settings_defaults_document_ten_slots():
    settings = Settings(game_duration_minutes=10, break_minutes=4, total_duration_minutes=140)
    assert settings.planned_slots() == 10
