"""Einlesen und Validieren der YAML-Konfiguration und der Mannschaftsliste."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, time
from pathlib import Path
from typing import Any

import yaml

from .scheduler import Team

#: Namen wie "TV Musterstadt I", "SV Beispielheim II" -> Verein = alles vor dem Zusatz.
ROMAN_SUFFIX = re.compile(r"^(?P<club>.+?)[\s\-]+(?P<num>[IVX]{1,4})$")


class ConfigError(Exception):
    """Fehler in der Konfigurationsdatei."""


# --------------------------------------------------------------------------- #
# Datenklassen
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class Settings:
    """Alle Zeit- und Regelparameter des Turniers."""

    game_duration_minutes: int = 10
    break_minutes: int = 4
    total_duration_minutes: int = 120
    fields: int = 2
    same_club_allowed: bool = False
    min_breaks_per_team: int = 1
    max_breaks_in_a_row: int = 2
    seed: int | None = None

    def __post_init__(self) -> None:
        if self.game_duration_minutes <= 0:
            raise ConfigError("spieldauer_minuten muss > 0 sein")
        if self.break_minutes < 0:
            raise ConfigError("pause_minuten darf nicht negativ sein")
        if self.total_duration_minutes <= 0:
            raise ConfigError("turnierdauer_minuten muss > 0 sein")
        if self.fields < 1:
            raise ConfigError("felder muss mindestens 1 sein")
        if self.min_breaks_per_team < 0:
            raise ConfigError("min_pausen_pro_team darf nicht negativ sein")
        if self.max_breaks_in_a_row < 0:
            raise ConfigError("max_pausen_in_folge darf nicht negativ sein")
        if self.game_duration_minutes + self.break_minutes > self.total_duration_minutes:
            raise ConfigError(
                "Spieldauer + Pause ist länger als die gesamte Turnierdauer "
                f"({self.game_duration_minutes}+{self.break_minutes} > {self.total_duration_minutes})"
            )

    @property
    def slot_minutes(self) -> int:
        """Länge eines Zeitfensters (Spiel + Pause)."""
        return self.game_duration_minutes + self.break_minutes

    def planned_slots(self) -> int:
        """Anzahl Zeitfenster, die in die Turnierdauer passen.

        Nach dem letzten Spiel muss keine Pause mehr eingehalten werden,
        daher gilt: n * slot - pause <= gesamtdauer.
        """
        return max(1, (self.total_duration_minutes + self.break_minutes) // self.slot_minutes)


@dataclass(frozen=True)
class Config:
    """Vollständige Turnierkonfiguration."""

    title: str
    location: str
    start: datetime
    teams: list[Team]
    settings: Settings
    excel_path: Path | None = None
    pdf_path: Path | None = None
    make_pdf: bool = True
    show_results: bool = True
    extra_notes: list[str] = field(default_factory=list)

    @property
    def date_label(self) -> str:
        return self.start.strftime("%d.%m.%Y")

    @property
    def time_label(self) -> str:
        return self.start.strftime("%H:%M")


# --------------------------------------------------------------------------- #
# Mannschaften
# --------------------------------------------------------------------------- #
def infer_club(name: str) -> str:
    """Verein aus dem Mannschaftsnamen ableiten ("TV Musterstadt II" -> "TV Musterstadt")."""
    match = ROMAN_SUFFIX.match(name.strip())
    return match.group("club").strip() if match else name.strip()


def build_teams(entries: list[str], explicit_clubs: dict[str, str] | None = None) -> list[Team]:
    """Team-Objekte aus Namen bauen (Verein explizit oder aus dem Namen abgeleitet)."""
    explicit_clubs = explicit_clubs or {}
    teams: list[Team] = []
    seen: set[str] = set()
    for index, entry in enumerate(entries):
        entry = entry.strip()
        if not entry:
            continue
        if ":" in entry and entry.split(":", 1)[0].strip() not in explicit_clubs:
            # Schreibweise "Verein: Mannschaft"
            club, name = (part.strip() for part in entry.split(":", 1))
        else:
            name = entry
            club = explicit_clubs.get(entry) or infer_club(entry)
        if not name:
            raise ConfigError(f"Ungültiger Mannschaftseintrag: {entry!r}")
        if name in seen:
            raise ConfigError(f"Mannschaft doppelt aufgeführt: {name}")
        seen.add(name)
        teams.append(Team(name=name, club=club, index=index))
    if len(teams) < 2:
        raise ConfigError("Es werden mindestens 2 Mannschaften benötigt")
    return teams


# --------------------------------------------------------------------------- #
# Konfiguration
# --------------------------------------------------------------------------- #
def _parse_date(value: Any) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%d.%m.%y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ConfigError(f"Datum nicht lesbar (erwartet JJJJ-MM-TT oder TT.MM.JJJJ): {value!r}")


def _parse_time(value: Any) -> time:
    if isinstance(value, datetime):
        return value.time()
    if isinstance(value, time):
        return value
    text = str(value).strip()
    for fmt in ("%H:%M", "%H:%M:%S"):
        try:
            return datetime.strptime(text, fmt).time()
        except ValueError:
            continue
    raise ConfigError(f"Uhrzeit nicht lesbar (erwartet HH:MM): {value!r}")


def _require(data: dict, key: str, where: str) -> Any:
    if key not in data or data[key] is None:
        raise ConfigError(f"Pflichtfeld fehlt: {where}{key}")
    return data[key]


def load_config(path: str | Path) -> Config:
    """YAML-Konfiguration einlesen und validieren."""
    path = Path(path)
    if not path.exists():
        raise ConfigError(f"Konfigurationsdatei nicht gefunden: {path}")
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ConfigError("Die Konfigurationsdatei muss ein YAML-Objekt (Mapping) enthalten")

    turnier = raw.get("turnier") or {}
    zeit = raw.get("zeit") or {}
    regeln = raw.get("regeln") or {}
    ausgabe = raw.get("ausgabe") or {}

    title = str(turnier.get("titel") or "Handballturnier")
    location = str(turnier.get("ort") or "")
    event_date = _parse_date(turnier.get("datum") or date.today())
    start_time = _parse_time(turnier.get("startzeit") or "10:00")
    start = datetime.combine(event_date, start_time)

    # --- Mannschaften ------------------------------------------------------ #
    team_section = raw.get("teams")
    teams_cfg: dict = {}
    if isinstance(team_section, dict):
        teams_cfg = team_section
    elif isinstance(team_section, list):
        teams_cfg = {"liste": team_section}
    elif team_section is not None:
        raise ConfigError("'teams' muss eine Liste oder ein Mapping mit 'liste' sein")

    if teams_cfg.get("datei"):
        raise ConfigError(
            "teams.datei wird nicht mehr unterstützt: die Mannschaften bitte unter 'teams.liste' eintragen"
        )
    if not teams_cfg.get("liste"):
        raise ConfigError("Unter 'teams' muss 'liste' mit den Mannschaften stehen")
    names = [str(item).strip() for item in teams_cfg["liste"] if str(item).strip()]

    clubs = {str(k).strip(): str(v).strip() for k, v in (teams_cfg.get("vereine") or {}).items()}
    teams = build_teams(names, clubs)

    # --- Einstellungen ----------------------------------------------------- #
    settings = Settings(
        game_duration_minutes=int(_require(zeit, "spieldauer_minuten", "zeit.")),
        break_minutes=int(zeit.get("pause_minuten", 4)),
        total_duration_minutes=int(_require(zeit, "turnierdauer_minuten", "zeit.")),
        fields=int(raw.get("felder", 2)),
        same_club_allowed=bool(regeln.get("gleicher_verein_erlaubt", False)),
        min_breaks_per_team=int(regeln.get("min_pausen_pro_team", 0)),
        max_breaks_in_a_row=int(regeln.get("max_pausen_in_folge", 2)),
        seed=regeln.get("seed"),
    )

    excel_path = Path(ausgabe["excel"]) if ausgabe.get("excel") else None
    pdf_path = Path(ausgabe["pdf"]) if ausgabe.get("pdf") else None
    make_pdf = bool(ausgabe.get("pdf_erzeugen", pdf_path is not None))
    show_results = bool(raw.get("ergebnisse", True))

    notes = [str(note) for note in (raw.get("hinweise") or [])]

    return Config(
        title=title,
        location=location,
        start=start,
        teams=teams,
        settings=settings,
        excel_path=excel_path,
        pdf_path=pdf_path,
        make_pdf=make_pdf,
        show_results=show_results,
        extra_notes=notes,
    )
