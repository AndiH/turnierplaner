"""Druckt die Website als PDF – ohne Kopf- und Fußzeile des Browsers.

Aufruf:
    uv run python tools/web_to_pdf.py                     # nutzt config.yaml
    uv run python tools/web_to_pdf.py --config andere.yaml --output /tmp/plan.pdf

Das Skript lädt die Konfiguration mit demselben Leser wie das CLI, übergibt sie an
web/index.html und lässt Chrome bzw. Chromium die Seite headless drucken. Die Kopf-
und Fußzeilen (URL, Datum, Seitenzahl), die der Browser im Druckdialog ergänzt, sind
dabei abgeschaltet.
"""

from __future__ import annotations

import argparse
import base64
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from turnierplaner.config import ConfigError, load_config  # noqa: E402
from turnierplaner.cli import resolve_config_path  # noqa: E402

BROWSERS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "google-chrome",
    "chromium",
    "chromium-browser",
]


def find_browser(explicit: str | None = None) -> str | None:
    if explicit:
        return explicit if Path(explicit).exists() or shutil.which(explicit) else None
    for candidate in BROWSERS:
        resolved = shutil.which(candidate) or (candidate if Path(candidate).exists() else None)
        if resolved:
            return resolved
    return None


def config_as_yaml(config_path: Path) -> str:
    """Konfiguration mit dem CLI-Leser laden und als YAML mit eingebetteter Teamliste ausgeben."""
    config = load_config(config_path)
    data = {
        "turnier": {
            "titel": config.title,
            "datum": config.start.date().isoformat(),
            "startzeit": config.start.strftime("%H:%M"),
            "ort": config.location,
        },
        "teams": {"liste": [team.name for team in config.teams]},
        "felder": config.settings.fields,
        "zeit": {
            "spieldauer_minuten": config.settings.game_duration_minutes,
            "pause_minuten": config.settings.break_minutes,
            "turnierdauer_minuten": config.settings.total_duration_minutes,
        },
        "regeln": {
            "gleicher_verein_erlaubt": config.settings.same_club_allowed,
            "min_pausen_pro_team": config.settings.min_breaks_per_team,
            "max_pausen_in_folge": config.settings.max_breaks_in_a_row,
        },
        "hinweise": config.extra_notes,
        "ergebnisse": config.show_results,
    }
    if config.settings.seed is not None:
        data["regeln"]["seed"] = config.settings.seed
    return yaml.safe_dump(data, allow_unicode=True, sort_keys=False, default_flow_style=False)


def page_url(config_path: Path) -> str:
    page = ROOT / "web" / "index.html"
    payload = base64.urlsafe_b64encode(config_as_yaml(config_path).encode("utf-8")).decode("ascii")
    return f"{page.as_uri()}#cfg={payload}"


def stop_process(process: subprocess.Popen) -> None:
    """Chrome beendet sich nach dem Drucken nicht immer von selbst."""
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:  # pragma: no cover
                pass
    try:
        process.communicate(timeout=5)
    except Exception:  # pragma: no cover - nur Aufräumen der Pipes
        pass


def print_to_pdf(url: str, output: Path, browser: str, timeout: int = 120) -> Path:
    """Seite headless drucken und beenden, sobald das PDF fertig geschrieben ist."""
    output.parent.mkdir(parents=True, exist_ok=True)
    output.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory(prefix="turnierplaner-web-") as profile:
        command = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            f"--user-data-dir={profile}",
            "--no-pdf-header-footer",  # unterdrückt URL, Datum und Seitenzahl
            "--virtual-time-budget=8000",
            "--run-all-compositor-stages-before-draw",
            f"--print-to-pdf={output}",
            url,
        ]
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        deadline = time.time() + timeout
        last_size = -1
        stable = 0
        try:
            while time.time() < deadline:
                if output.exists():
                    size = output.stat().st_size
                    if size > 0 and size == last_size:
                        stable += 1
                        if stable >= 3:  # Datei wächst nicht mehr -> Druck fertig
                            break
                    else:
                        stable = 0
                    last_size = size
                if process.poll() is not None:
                    break
                time.sleep(0.3)
            else:
                raise RuntimeError(f"Zeitüberschreitung nach {timeout}s beim Drucken der Seite.")
        finally:
            stop_process(process)

    if not output.exists() or output.stat().st_size == 0:
        raise RuntimeError("Der Browser hat kein PDF erzeugt (evtl. --browser prüfen).")
    return output


def report(pdf_path: Path) -> list[str]:
    """Seitenzahl und Text prüfen – die Browser-Kopfzeile würde 'file://' enthalten."""
    try:
        from pypdf import PdfReader
    except ImportError:  # pragma: no cover - pypdf ist Entwicklungswerkzeug
        return []
    reader = PdfReader(str(pdf_path))
    text = "\n".join((page.extract_text() or "") for page in reader.pages)
    problems = []
    if "file://" in text:
        problems.append("Das PDF enthält eine URL – die Kopf-/Fußzeile ist noch aktiv.")
    for marker in ("Spielplan", "Übersicht je Mannschaft", "Übersicht je Feld", "Hinweise"):
        if marker not in text:
            problems.append(f"Abschnitt fehlt: {marker}")
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="web_to_pdf", description="Spielplan-Website als PDF ohne Browser-Kopf-/Fußzeile drucken."
    )
    parser.add_argument("--config", "-c", help="Konfigurationsdatei (Standard: config.yaml, sonst config.example.yaml)")
    parser.add_argument("--output", "-o", default="output/spielplan-web.pdf", help="Zieldatei für das PDF")
    parser.add_argument("--browser", help="Pfad zu Chrome/Chromium (sonst automatische Suche)")
    parser.add_argument("--timeout", type=int, default=120, help="Zeitlimit für den Browser (Sekunden)")
    args = parser.parse_args(argv)

    browser = find_browser(args.browser)
    if browser is None:
        print(
            "Kein Chrome/Chromium gefunden. Bitte --browser PFAD angeben oder die Seite im "
            "Browser drucken (dort Kopf- und Fußzeilen abwählen).",
            file=sys.stderr,
        )
        return 2

    config_path = Path(resolve_config_path(args.config))
    try:
        url = page_url(config_path)
    except ConfigError as error:
        print(f"Fehler in der Konfiguration: {error}", file=sys.stderr)
        return 2

    output = Path(args.output)
    print(f"Browser:  {browser}")
    print(f"Quelle:   {config_path}")
    try:
        pdf = print_to_pdf(url, output, browser, timeout=args.timeout)
    except (RuntimeError, subprocess.TimeoutExpired) as error:
        print(f"Drucken fehlgeschlagen: {error}", file=sys.stderr)
        return 3

    print(f"PDF:      {pdf}")
    problems = report(pdf)
    for problem in problems:
        print(f"WARNUNG: {problem}", file=sys.stderr)
    if problems:
        return 4
    print("Kopf- und Fußzeilen: keine (keine URL/Datum/Seitenzahl im PDF)")
    print(json.dumps({"pdf": str(pdf)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
