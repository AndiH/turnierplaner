"""Tests für die Repository-Struktur (Workflows, Lizenz, .gitignore)."""

from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]


def test_pages_workflow_is_valid():
    workflow = yaml.safe_load((ROOT / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8"))
    assert "push" in workflow[True] or "push" in workflow.get("on", {})
    steps = workflow["jobs"]["deploy"]["steps"]
    actions = [step.get("uses", "") for step in steps]
    assert any(action.startswith("actions/upload-pages-artifact") for action in actions)
    assert any(action.startswith("actions/deploy-pages") for action in actions)
    assert workflow["permissions"]["pages"] == "write"
    assert workflow["permissions"]["id-token"] == "write"
    # Die Website wird über tools/build_site.py bereitgestellt
    commands = " ".join(step.get("run", "") for step in steps)
    assert "tools/build_site.py" in commands


def test_tests_workflow_runs_pytest():
    workflow = yaml.safe_load((ROOT / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8"))
    commands = " ".join(
        step.get("run", "") for step in workflow["jobs"]["pytest"]["steps"]
    )
    assert "pytest" in commands


def test_mit_license_present():
    text = (ROOT / "LICENSE").read_text(encoding="utf-8")
    assert text.startswith("MIT License")
    assert "Permission is hereby granted" in text
    assert "Copyright (c) 2026" in text


def test_gitignore_protects_local_tournament_data():
    text = (ROOT / ".gitignore").read_text(encoding="utf-8")
    for entry in ("config.local.yaml", "*.local.yaml", "turniere/", "output/", "_site/"):
        assert entry in text, f"{entry} fehlt in .gitignore"


def test_shipped_configs_use_example_teams():
    """Die mitgelieferten Konfigurationen dürfen nur die erfundenen Beispielvereine enthalten."""
    expected = {
        "TV Musterstadt I",
        "TV Musterstadt II",
        "SV Beispielheim I",
        "SV Beispielheim II",
        "HSG Nordwind",
        "TuS Sonnenau",
        "SG Lindental",
    }
    for name in ("config.yaml", "config.example.yaml", "tests/data/turnier.yaml"):
        data = yaml.safe_load((ROOT / name).read_text(encoding="utf-8"))
        teams = data["teams"]["liste"] if isinstance(data["teams"], dict) else data["teams"]
        assert set(teams) == expected, f"{name} enthält andere Mannschaften"


def test_readme_documents_pages_and_license():
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    assert "GitHub Pages" in text
    assert "MIT" in text
    assert "config.local.yaml" in text
