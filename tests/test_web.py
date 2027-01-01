"""Tests für die statische Website (JS-Portierung, YAML-Leser, Dateien)."""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
NODE = shutil.which("node")

requires_node = pytest.mark.skipif(NODE is None, reason="node ist nicht installiert")


def _load_golden_generator():
    spec = importlib.util.spec_from_file_location("make_golden", ROOT / "tools" / "make_golden.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_website_files_exist():
    for name in ("index.html", "style.css", "app.js", "planer.js", "config-io.js"):
        path = WEB / name
        assert path.exists(), f"fehlt: {path}"
        assert path.stat().st_size > 0


def test_printer_styles_present():
    css = (WEB / "style.css").read_text(encoding="utf-8")
    assert "@page" in css and "landscape" in css
    assert "break-before: page" in css  # jeder Abschnitt beginnt auf einer eigenen Seite
    assert "column-count: 2" in css  # Mannschaftsübersicht zweispaltig
    assert "break-inside: avoid" in css  # Überschrift und Tabelle bleiben zusammen


def test_form_mirrors_yaml_keys():
    html = (WEB / "index.html").read_text(encoding="utf-8")
    for key in (
        "turnier.titel",
        "turnier.datum",
        "turnier.startzeit",
        "turnier.ort",
        "felder",
        "zeit.spieldauer_minuten",
        "zeit.pause_minuten",
        "zeit.turnierdauer_minuten",
        "regeln.gleicher_verein_erlaubt",
        "regeln.min_pausen_pro_team",
        "regeln.max_pausen_in_folge",
        "regeln.seed",
        "ergebnisse",
        "hinweise",
    ):
        assert key in html, f"Formularfeld für {key} fehlt"


@requires_node
def test_js_scheduler_matches_python(tmp_path: Path):
    """Kernprüfung: die JS-Portierung muss dieselben Pläne liefern wie die Python-Version."""
    golden = _load_golden_generator()
    target = WEB / "tests" / "golden.json"
    target.write_text(
        json.dumps([golden.summarise(scenario) for scenario in golden.SCENARIOS], ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8",
    )
    result = subprocess.run(
        [NODE, str(WEB / "tests" / "compare.mjs")],
        capture_output=True,
        text=True,
        cwd=ROOT,
        timeout=300,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "stimmen mit der Python-Planung überein" in result.stdout


@requires_node
def test_js_config_reader_matches_config_files():
    result = subprocess.run(
        [NODE, str(WEB / "tests" / "config_check.mjs")],
        capture_output=True,
        text=True,
        cwd=ROOT,
        timeout=120,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "YAML-Leser stimmt" in result.stdout


def test_build_site_for_pages(tmp_path: Path):
    """Der Pages-Build muss die Seite ohne Testdateien bereitstellen."""
    import importlib.util

    spec = importlib.util.spec_from_file_location("build_site", ROOT / "tools" / "build_site.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    target = tmp_path / "site"
    copied = module.build(WEB, target)
    names = {str(path) for path in copied}
    assert "index.html" in names
    assert "planer.js" in names and "config-io.js" in names and "app.js" in names and "style.css" in names
    assert (target / "index.html").exists()
    assert (target / ".nojekyll").exists()
    assert not (target / "tests").exists()
    assert not any(name.endswith(".mjs") or name.endswith(".json") for name in names)


def _find_browser():
    import importlib.util

    spec = importlib.util.spec_from_file_location("web_to_pdf", ROOT / "tools" / "web_to_pdf.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.find_browser()


@requires_node
def test_web_to_pdf_has_no_browser_header_footer(tmp_path: Path):
    browser = _find_browser()
    if browser is None:
        pytest.skip("kein Chrome/Chromium gefunden")
    target = tmp_path / "spielplan-web.pdf"
    result = subprocess.run(
        [
            sys.executable,
            str(ROOT / "tools" / "web_to_pdf.py"),
            "--config",
            str(ROOT / "tests" / "data" / "turnier.yaml"),
            "--output",
            str(target),
        ],
        capture_output=True,
        text=True,
        cwd=ROOT,
        timeout=300,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert target.exists()

    pypdf = pytest.importorskip("pypdf")
    reader = pypdf.PdfReader(str(target))
    pages = [(page.extract_text() or "") for page in reader.pages]
    text = "\n".join(pages)
    assert len(pages) >= 4
    assert "file://" not in text, "Browser-Kopf-/Fußzeile (URL) ist im PDF"
    assert "Übersicht je Mannschaft" in text

    # Jeder Abschnitt beginnt auf einer neuen Seite (auch wenn er selbst umbricht)
    field_page = next(index for index, page in enumerate(pages) if "Übersicht je Feld" in page)
    notes_page = next(index for index, page in enumerate(pages) if "Hinweise" in page)
    assert "Spielplan" in pages[0], "Seite 1 muss den Spielplan zeigen"
    assert "Übersicht je Feld" not in pages[0]
    assert field_page >= 2
    assert pages[field_page].lstrip().startswith("Übersicht je Feld"), "Feldübersicht beginnt nicht oben"
    assert "Gegner" not in pages[field_page] and "PAUSE" not in pages[field_page]
    assert notes_page > field_page
    assert pages[notes_page].lstrip().startswith("Hinweise"), "Hinweise beginnen nicht oben"
    assert "Übersicht je Feld" not in pages[notes_page]
