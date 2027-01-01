# Turnierplaner

Spielplan-Generator für Kinder-Handballturniere. Aus **einer YAML-Datei** entsteht ein fairer
Spielplan – als **Excel**, als druckfertiges **PDF** (über LaTeX) und als **druckbare Website**
(statisch, ohne Server, auch auf GitHub Pages).

* Alle Randbedingungen kommen aus der YAML: Mannschaften, Anzahl der Spielfelder, Spieldauer,
  Pause, Gesamtdauer, Vereinsregeln, Pausenvorgaben.
* Faire Verteilung: jede Mannschaft spielt möglichst gleich oft, keine Paarung doppelt,
  Vereinsduelle auf Wunsch verboten.
* Pausen werden mitgeplant: Mindestzahl an Pausen pro Mannschaft, möglichst keine langen
  Pausenserien – und in jeder Übersicht als `PAUSE`-Zeile sichtbar.
* Passt nicht alles in die Turnierdauer, wird fair ausgewählt und der Plan sagt, welche Paarungen
  nicht stattfinden. Zu wenige Mannschaften? Dann endet das Turnier entsprechend früher – mit Hinweis.
* **Alle Beispieldaten sind erfunden.** Echte Turnierdaten gehören in eine gitignorierte Datei
  (`config.local.yaml`, `*.local.yaml` oder `turniere/`).

Getestet mit Python 3.11+ und Node (für den Vergleich der Website); das PDF braucht LaTeX.

## Schnellstart

```bash
git clone https://github.com/USERNAME/turnierplaner.git
cd turnierplaner
uv run turnierplaner                      # nutzt config.yaml, sonst config.example.yaml
```

Ergebnis:

| Ausgabe | Inhalt |
| --- | --- |
| `output/spielplan.xlsx` | Blätter *Spielplan*, *Je Mannschaft* (jedes Zeitfenster als Zeile: Spiel oder `PAUSE`), *Je Feld*, *Zusammenfassung* |
| `output/spielplan.pdf` | Seite 1 Spielplan · danach Übersicht je Mannschaft (zweispaltig, jede Mannschaft als Block) · Übersicht je Feld auf eigener Seite · Hinweise auf eigener Seite |

Der Plan wird zusätzlich im Terminal ausgegeben (`--quiet` unterdrückt das).

## Website

`web/index.html` ist eine statische Seite mit demselben Rechenkern in JavaScript:
Formular wie die YAML-Felder → Spielplan → drucken oder als PDF speichern.

```bash
open web/index.html                  # funktioniert direkt per Doppelklick (file://)
python3 -m http.server -d web 8000   # alternativ über http://localhost:8000
```

* **Eingabe:** alle Felder der Konfiguration (`turnier.*`, `teams`, `felder`, `zeit.*`, `regeln.*`,
  `ergebnisse`, `hinweise`). Einstellungen bleiben im Browser gespeichert.
* **YAML:** die Konfiguration lässt sich unten im Formular einfügen („Übernehmen“) oder als YAML
  ausgeben – passt direkt zu `config.yaml` und zum CLI. Eine Link mit den Einstellungen
  (`index.html#cfg=…`) wird ebenfalls gelesen.
* **Drucken:** vier Abschnitte wie im PDF, A4 quer, jeder Abschnitt beginnt auf einer eigenen Seite.
* **Deployment:** GitHub Pages veröffentlicht den Inhalt von `web/` automatisch.

### Drucken ohne URL, Datum und Seitenzahl

Diese Zeilen am Rand setzt der Browser selbst (Kopf- und Fußzeile); eine Webseite darf sie aus
Sicherheitsgründen nicht abschalten. Im Druckdialog einmal abwählen – der Browser merkt sich das
(Chrome/Edge: „Weitere Einstellungen“ → *Kopf- und Fußzeilen*; Safari: *Kopf- und Fußzeilen
drucken*; Firefox: Ränder auf „Keine“).

Ohne Klicks geht es mit dem CLI:

```bash
uv run python tools/web_to_pdf.py            # -> output/spielplan-web.pdf, ohne Kopf-/Fußzeile
uv run python tools/web_to_pdf.py --config mein-turnier.yaml --output /tmp/plan.pdf
```

Das Skript lädt die Konfiguration mit demselben Leser wie das CLI, übergibt sie an die Seite und
druckt sie headless mit Chrome/Chromium (`--no-pdf-header-footer`). Danach wird geprüft, dass keine
URL im PDF steht und alle Abschnitte vorhanden sind.

## Konfiguration

Eine Datei, alle Optionen (`config.example.yaml` ist die kommentierte Vorlage):

```yaml
turnier:
  titel: "Mini-Handballturnier"
  datum: "2027-06-12"            # JJJJ-MM-TT oder TT.MM.JJJJ
  startzeit: "10:00"
  ort: "Sporthalle am Park, Musterstadt"

teams:
  liste:                          # eine Mannschaft pro Eintrag
    - "TV Musterstadt I"
    - "TV Musterstadt II"
    - "SV Beispielheim I"
    - "SV Beispielheim II"
    - "HSG Nordwind"
    - "TuS Sonnenau"
    - "SG Lindental"

felder: 2                        # 1 bis N Spielfelder

zeit:
  spieldauer_minuten: 10
  pause_minuten: 4
  turnierdauer_minuten: 140

regeln:
  gleicher_verein_erlaubt: false  # "TV Musterstadt I" gegen II?
  min_pausen_pro_team: 1          # Mindestzahl Zeitfenster ohne eigenes Spiel
  max_pausen_in_folge: 2          # möglichst kurze Pausenserien (0 = ohne Vorgabe)
  seed: null                      # Zahl für reproduzierbare Varianten

hinweise:
  - "Halle ab 9:30 Uhr geöffnet"

ergebnisse: false                 # false = keine Ergebnisspalten (z. B. bei Kindern)

ausgabe:
  excel: "output/spielplan.xlsx"
  pdf: "output/spielplan.pdf"
  pdf_erzeugen: true
```

**Mannschaften:** Vereinszugehörigkeit wird aus dem Namen abgeleitet (`TV Musterstadt II` → Verein
`TV Musterstadt`), explizit geht auch `"Verein: Mannschaft"` oder der Block `teams.vereine`.

**Eigene Turniere:** am besten als eigene Datei anlegen und `--config` übergeben.
`config.local.yaml`, `*.local.yaml` und `turniere/` sind von git ausgenommen – echte Namen landen
so nicht im Repository.

### Kommandozeile

| Option | Wirkung |
| --- | --- |
| `--config PFAD` | Konfigurationsdatei (Standard: `config.yaml`, sonst `config.example.yaml`) |
| `--excel PFAD` / `--pdf PFAD` | Ausgabepfade überschreiben |
| `--no-excel` / `--no-pdf` | einzelnen Export weglassen |
| `--seed N` | andere, reproduzierbare Variante des Spielplans |
| `--quiet` | keine Terminal-Ausgabe des Plans |

### Wie der Plan entsteht

1. **Zeitfenster:** Ein Zeitfenster ist *Spieldauer + Pause*. Es passen so viele Fenster in die
   Turnierdauer, wie ohne die Pause nach dem letzten Spiel hineingehen (10+4 Min. bei 140 Min. →
   10 Fenster). Auf allen Feldern wird parallel gespielt.
2. **Paarungen:** Alle erlaubten Paarungen werden gebildet – ohne Vereinsduelle, wenn
   `gleicher_verein_erlaubt: false`.
3. **Verteilung:** Fenster für Fenster wird je Feld die Paarung gewählt, bei der die beteiligten
   Mannschaften bisher am wenigsten gespielt haben; höchstens ein Spiel pro Mannschaft und Fenster,
   keine Paarung doppelt.
4. **Pausen sichern:** Angesetzt wird nur, wenn die geforderte Pausenzahl in den verbleibenden
   Fenstern noch erreichbar ist; sonst werden Spiele in spätere Fenster verschoben. Gezählt werden
   nur Fenster des Turniers (erstes bis letztes Spiel).
5. **Pausen streuen:** Eine lokale Suche verkürzt lange Pausenserien, indem Spiele zwischen
   Fenstern verschoben oder getauscht werden. Bewertet wird: längste Pausenserie → benachbarte
   Pausenpaare → Spielserien ab dem dritten Spiel in Folge → ungenutzte Feldplätze möglichst spät.
   Ziel ist `max_pausen_in_folge`; ist das mit der Mannschafts- und Feldzahl nicht erreichbar, kommt
   die bestmögliche Verteilung heraus und der Plan warnt.
6. **Auswertung:** Nicht eingeplante Paarungen, früheres Turnierende, unfaire Verteilungen und
   Pausenprobleme landen als Hinweis bzw. Warnung in Plan, Terminal und Website.

## Tests

```bash
uv run pytest -q                 # alles: Python, JS-Portierung (node), PDF-Ausgabe (LaTeX/Chrome)
node web/tests/compare.mjs       # nur JS-Portierung gegen Python-Referenzpläne
node web/tests/config_check.mjs  # nur YAML-Leser der Website
```

Geprüft werden Zeitraster, Vereinsregel, Mindestpausen, Fairness, Pausenzählung und -streuung, die
Fälle „zu viele“/„zu wenig“ Teams, Excel- und LaTeX-Ausgabe, das PDF-Seitenlayout sowie das
gedruckte PDF der Website (ohne Kopf-/Fußzeile). Die Tests nutzen `tests/data/turnier.yaml`, damit
eigene Turnierdateien sie nicht brechen.

**Gleiche Ergebnisse in Python und JavaScript?** Die JS-Portierung wird Szenario für Szenario gegen
die Python-Planung verglichen (`tools/make_golden.py` erzeugt `web/tests/golden.json`) – Spiele,
Zeitfenster, Pausenzahlen, Hinweise, Warnungen. Läuft bei `uv run pytest` mit und schlägt fehl,
sobald die Implementierungen auseinanderlaufen. Unterschied: `regeln.seed` erzeugt in der Website
eine eigene, reproduzierbare Variante (nicht bit-identisch zum Python-Zufall).

## GitHub Pages einrichten

1. Repository anlegen und pushen (Branch `main`).
2. *Settings → Pages → Source* auf **GitHub Actions** stellen.
3. Beim nächsten Push auf `main` (oder manuell über *Actions → „Website auf GitHub Pages“*) wird
   `web/` veröffentlicht: `https://USERNAME.github.io/turnierplaner/`.

Der Workflow `.github/workflows/pages.yml` stellt die Seite mit `tools/build_site.py` zusammen
(ohne Testdateien) und lädt sie als Pages-Artefakt hoch; `.github/workflows/tests.yml` lässt bei
jedem Push die Testsuite laufen.

## Abhängigkeiten

* **Python:** `pyyaml`, `openpyxl` – verwaltet mit [uv](https://docs.astral.sh/uv/).
* **PDF:** ein LaTeX-Übersetzer (`pdflatex`, `lualatex` oder `xelatex`). Ohne LaTeX wird weiterhin
  Excel erzeugt; die Website funktioniert unabhängig davon.
* **Website:** keine Abhängigkeiten, keine Build-Tools – reines HTML/CSS/JS.
* **Optional:** Chrome/Chromium und `pypdf` für `tools/web_to_pdf.py` und die Website-Tests.

## Projektstruktur

```
turnierplaner/      Planung und Ausgabe (Python)
  config.py         YAML lesen/validieren
  scheduler.py      Spielplanberechnung
  export_xlsx.py    Excel-Ausgabe
  export_pdf.py     LaTeX-Erzeugung + pdflatex
  cli.py            Kommandozeile
web/                statische Website
  index.html        Formular, Ausgabe, Druck
  style.css         Bildschirm- und Drucklayout (A4 quer)
  planer.js         Planung in JavaScript (Portierung von scheduler.py)
  config-io.js      YAML lesen/schreiben (gleiche Schlüssel wie config.yaml)
  app.js            Formular, Darstellung, Druck, Zwischenspeichern
  tests/            Vergleich mit der Python-Planung
tools/              Hilfsskripte
  make_golden.py    Referenzpläne erzeugen
  web_to_pdf.py     Website headless als PDF drucken
  build_site.py     Website für GitHub Pages zusammenstellen
tests/              Python-Tests (inkl. Website-Vergleich)
config.example.yaml Vorlage mit allen Optionen und Erklärungen (Beispieldaten)
config.yaml         Kurzfassung derselben Beispieldaten (wird standardmäßig genutzt)
PLAN.md             Ursprüngliche Aufgabenstellung
```

## Lizenz

[MIT](LICENSE) © 2026 Andreas Herten
