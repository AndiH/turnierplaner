"""Stellt die statische Website für GitHub Pages zusammen.

Kopiert web/ nach dem Zielordner und lässt dabei nur die Testdateien weg.
Aufruf:
    python tools/build_site.py                 # -> _site/
    python tools/build_site.py --output dist
"""

from __future__ import annotations

import argparse
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP_DIRS = {"tests", "__pycache__"}
SKIP_SUFFIXES = {".mjs", ".json"}


def build(source: Path, target: Path) -> list[Path]:
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)
    copied: list[Path] = []
    for path in sorted(source.rglob("*")):
        if path.is_dir() or any(part in SKIP_DIRS for part in path.parts):
            continue
        if path.suffix in SKIP_SUFFIXES:
            continue
        relative = path.relative_to(source)
        destination = target / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, destination)
        copied.append(relative)
    # .nojekyll: GitHub Pages soll die Dateien unverändert ausliefern
    (target / ".nojekyll").write_text("", encoding="utf-8")
    return copied


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Website für GitHub Pages zusammenstellen.")
    parser.add_argument("--source", default=str(ROOT / "web"), help="Quellordner (Standard: web/)")
    parser.add_argument("--output", "-o", default=str(ROOT / "_site"), help="Zielordner (Standard: _site/)")
    args = parser.parse_args(argv)

    source = Path(args.source)
    target = Path(args.output)
    if not (source / "index.html").exists():
        print(f"Fehler: {source}/index.html nicht gefunden")
        return 2

    copied = build(source, target)
    print(f"Website zusammengestellt: {target}")
    for relative in copied:
        print(f"  {relative}")
    print(f"{len(copied)} Datei(en) kopiert (Tests und Hilfsdaten ausgenommen)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
