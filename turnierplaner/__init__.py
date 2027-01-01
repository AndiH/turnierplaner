"""Spielplan-Generator für Kinder-Handballturniere."""

from .scheduler import Game, Schedule, Slot, Team, TeamStats, create_schedule
from .config import Config, ConfigError, Settings, load_config

__all__ = [
    "Config",
    "ConfigError",
    "Game",
    "Schedule",
    "Settings",
    "Slot",
    "Team",
    "TeamStats",
    "create_schedule",
    "load_config",
]

__version__ = "0.1.0"
