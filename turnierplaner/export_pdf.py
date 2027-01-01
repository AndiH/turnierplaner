"""PDF-Ausgabe des Spielplans über LaTeX (pdflatex)."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from .config import Config
from .scheduler import Schedule

_LATEX_SPECIALS = {
    "\\": r"\textbackslash{}",
    "&": r"\&",
    "%": r"\%",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "{": r"\{",
    "}": r"\}",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}


class LatexError(RuntimeError):
    """pdflatex ist nicht verfügbar oder der Lauf ist fehlgeschlagen."""


def escape(text: str) -> str:
    """LaTeX-Sonderzeichen in Text maskieren (Umlaute bleiben unverändert)."""
    return "".join(_LATEX_SPECIALS.get(char, char) for char in str(text))


def render_latex(config: Config, schedule: Schedule) -> str:
    """LaTeX-Quelltext des Spielplans erzeugen."""
    fields = schedule.fields
    result_column = " c" if config.show_results else ""
    column_spec = "r l " + " ".join([f"p{{4.5cm}}{result_column}"] * fields)

    lines: list[str] = []
    add = lines.append

    add(r"\documentclass[10pt,a4paper,landscape]{article}")
    add(r"\usepackage[utf8]{inputenc}")
    add(r"\usepackage[T1]{fontenc}")
    add(r"\usepackage[ngerman]{babel}")
    add(r"\usepackage[left=1.2cm,right=1.2cm,top=1.2cm,bottom=1.5cm]{geometry}")
    add(r"\usepackage{longtable}")
    add(r"\usepackage{booktabs}")
    add(r"\usepackage{array}")
    add(r"\usepackage{parskip}")
    add(r"\usepackage{multicol}")
    add(r"\setlength{\tabcolsep}{5pt}")
    add(r"\setlength{\columnsep}{0.9cm}")
    add(r"\renewcommand{\arraystretch}{1.15}")
    add(r"\begin{document}")
    add(r"\begin{center}")
    add(r"{\LARGE\bfseries " + escape(config.title) + r"}\\[0.4em]")
    subtitle = f"{config.date_label} · Beginn {config.time_label}"
    if config.location:
        subtitle += f" · {escape(config.location)}"
    add(subtitle + r"\\[0.2em]")
    add(
        r"{\small "
        + f"{schedule.game_duration} Min. pro Spiel · {schedule.break_duration} Min. Pause · "
        + f"{fields} Feld(er) · Turnierdauer {schedule.total_duration} Min."
        + r"}"
    )
    add(r"\end{center}")

    # --- Spielplan (Seite 1) ------------------------------------------------ #
    add(r"\section*{Spielplan}")
    add(r"\begin{longtable}{" + column_spec + r"}")
    header = r"\textbf{Spiel} & \textbf{Zeit} "
    for number in range(1, fields + 1):
        header += f"& \\textbf{{Feld {number}}} "
        if config.show_results:
            header += r"& \textbf{Erg.} "
    add(header + r"\\")
    add(r"\toprule")
    add(r"\endfirsthead")
    add(r"\toprule")
    add(header + r"\\")
    add(r"\toprule")
    add(r"\endhead")
    add(r"\midrule")
    add(r"\endfoot")
    add(r"\bottomrule")
    add(r"\endlastfoot")
    for slot in schedule.active_slots:
        by_field = {game.field_no: game for game in slot.games}
        row = f"{slot.number} & {slot.label} "
        for number in range(1, fields + 1):
            game = by_field.get(number)
            label = escape(game.pairing) if game else (r"\textit{Pause (kein Spiel)}" if not slot.games else "--")
            row += f"& {label} "
            if config.show_results:
                row += r"& \hspace{1.2cm}:\hspace{1.2cm} "
        add(row + r"\\")
        add(r"\midrule")
    add(r"\end{longtable}")

    # --- Übersicht je Mannschaft (ab Seite 2, zweispaltig) ------------------ #
    add(r"\clearpage")
    add(r"{\small\renewcommand{\arraystretch}{1.1}")
    add(r"\section*{Übersicht je Mannschaft (Spiele und Pausen)}")
    add(r"\begin{multicols}{2}")
    summary_columns = 5 if config.show_results else 4
    for stats in sorted(schedule.team_stats.values(), key=lambda s: (s.team.club, s.team.name)):
        # Jede Mannschaft als eigener Block (minipage): Überschrift und Tabelle
        # können dadurch nicht in verschiedene Spalten/Seiten rutschen.
        add(r"\noindent\begin{minipage}{\linewidth}")
        add(
            r"\textbf{"
            + escape(stats.team.name)
            + r"} \textit{("
            + escape(stats.team.club)
            + r")}\\[0.2em]"
        )
        add(r"\begin{tabular}{r l r p{3.3cm}" + (" r" if config.show_results else "") + r"}")
        table_header = r"\textbf{Spiel} & \textbf{Zeit} & \textbf{Feld} & \textbf{Gegner}"
        if config.show_results:
            table_header += r" & \textbf{Erg.}"
        add(table_header + r"\\")
        add(r"\midrule")
        for slot in schedule.active_slots:
            game = next(
                (g for g in slot.games if stats.team.name in (g.team_a.name, g.team_b.name)), None
            )
            if game:
                opponent = game.team_b if game.team_a.name == stats.team.name else game.team_a
                row = f"{game.number} & {slot.label} & {game.field_no} & {escape(opponent.name)}"
            else:
                row = f"-- & {slot.label} & -- & \\textit{{Pause}}"
            if config.show_results:
                row += r" & \hspace{0.6cm}:\hspace{0.6cm}"
            add(row + r"\\")
        add(r"\midrule")
        add(
            r"\multicolumn{" + str(summary_columns) + r"}{l}{"
            + f"{stats.played} Spiel(e), {stats.breaks} Pause(n), längste Serie: {stats.longest_break_run}"
            + r"}\\"
        )
        add(r"\end{tabular}")
        add(r"\end{minipage}")
        add(r"\par\vspace{0.9em}")
    add(r"\end{multicols}")
    add(r"}")

    # --- Übersicht je Feld (eigene Seite) ----------------------------------- #
    add(r"\clearpage")
    add(r"\section*{Übersicht je Feld}")
    add(r"\begin{longtable}{r r l p{5.5cm}" + result_column + r"}")
    add(r"\toprule")
    add(r"\textbf{Feld} & \textbf{Spiel} & \textbf{Zeit} & \textbf{Paarung}" + (r" & \textbf{Erg.}" if config.show_results else "") + r"\\")
    add(r"\midrule")
    add(r"\endfirsthead")
    add(r"\toprule")
    add(r"\textbf{Feld} & \textbf{Spiel} & \textbf{Zeit} & \textbf{Paarung}" + (r" & \textbf{Erg.}" if config.show_results else "") + r"\\")
    add(r"\toprule")
    add(r"\endhead")
    add(r"\bottomrule")
    add(r"\endlastfoot")
    for field_no, games in sorted(schedule.per_field().items()):
        for game in games:
            slot = schedule.slots[game.slot - 1]
            row = f"{field_no} & {game.number} & {slot.label} & {escape(game.pairing)}"
            if config.show_results:
                row += r" & \hspace{1.2cm}:\hspace{1.2cm}"
            add(row + r"\\")
        add(r"\midrule")
    add(r"\end{longtable}")

    # --- Hinweise (letzte Seite) -------------------------------------------- #
    add(r"\clearpage")
    add(r"\section*{Hinweise}")
    add(r"\begin{itemize}\setlength{\itemsep}{2pt}")
    add(
        r"\item "
        + f"{len(schedule.teams)} Mannschaften, {schedule.pairings_total} mögliche Paarungen, "
        + f"{schedule.game_count} Spiele im Plan."
    )
    if schedule.last_end:
        add(r"\item Turnierende: " + schedule.last_end.strftime("%H:%M") + " Uhr")
    for note in schedule.notes:
        add(r"\item " + escape(note))
    for warning in schedule.warnings:
        add(r"\item \textbf{" + escape(warning) + r"}")
    add(r"\end{itemize}")

    if schedule.unscheduled_pairs:
        add(r"\section*{Nicht eingeplante Paarungen}")
        add(r"\begin{itemize}\setlength{\itemsep}{1pt}")
        for a, b in schedule.unscheduled_pairs:
            add(r"\item " + escape(f"{a} – {b}"))
        add(r"\end{itemize}")

    add(r"\end{document}")
    return "\n".join(lines) + "\n"


def compile_pdf(tex_path: str | Path, keep_tex: bool = True) -> Path:
    """LaTeX-Datei mit pdflatex übersetzen."""
    tex_path = Path(tex_path)
    engine = shutil.which("pdflatex") or shutil.which("lualatex") or shutil.which("xelatex")
    if engine is None:
        raise LatexError("Kein LaTeX-Übersetzer gefunden (pdflatex/lualatex/xelatex).")
    result = subprocess.run(
        [engine, "-interaction=nonstopmode", "-halt-on-error", tex_path.name],
        cwd=tex_path.parent,
        capture_output=True,
        text=True,
        timeout=300,
    )
    if result.returncode != 0:
        log_tail = "\n".join(result.stdout.splitlines()[-25:])
        raise LatexError(f"{Path(engine).name} ist fehlgeschlagen (Rückgabecode {result.returncode}):\n{log_tail}")
    if not keep_tex:
        tex_path.unlink(missing_ok=True)
    pdf_path = tex_path.with_suffix(".pdf")
    if not pdf_path.exists():
        raise LatexError("pdflatex hat kein PDF erzeugt.")
    return pdf_path


def write_pdf(path: str | Path, config: Config, schedule: Schedule) -> Path:
    """Spielplan als PDF schreiben (LaTeX-Quelle bleibt neben dem PDF erhalten)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tex_path = path.with_suffix(".tex")
    tex_path.write_text(render_latex(config, schedule), encoding="utf-8")
    # Zwei Läufe: longtable braucht einen zweiten Durchgang für die Spaltengrößen.
    compile_pdf(tex_path)
    return compile_pdf(tex_path)
