# Turnierplaner

**▶ Planer: <https://andih.github.io/turnierplaner/>**

Spielplan-Generator für Turniere aller Art, gemacht für Kinder-Handballturniere – als **statische
Website**. Kein Server, kein Build, keine Abhängigkeiten: einfach öffnen, Formular ausfüllen,
Spielplan drucken oder als PDF speichern. Nichts wird hochgeladen oder gespeichert.

* Alle Randbedingungen kommen aus einem Formular oder einer YAML-Datei: Mannschaften, Anzahl der  Spielfelder, Spieldauer, Pause, Gesamtdauer, Vereinsregeln, Pausenvorgaben.
* Faire Verteilung: jede Mannschaft spielt möglichst gleich oft, keine Paarung doppelt, Vereinsduelle auf Wunsch verboten.
* Pausen werden mitgeplant: Mindestzahl an Pausen pro Mannschaft, möglichst keine langen Pausenserien – und in jeder Übersicht als `PAUSE`-Zeile sichtbar.
* Passt nicht alles in die verfügbare Zeit, wird fair ausgewählt und der Plan sagt, welche Paarungen nicht stattfinden. Zu wenige Mannschaften? Dann endet das Turnier entsprechend früher – mit Hinweis.
* Unterstützung von mehreren Mannschaften pro Verein, die optional nicht gegeneinander spielen
* Teilbare Planung durch Links
* **Alle Beispieldaten sind erfunden** (TV Musterstadt, SV Beispielheim, …). Eigene Turnierdaten  gehören in eine gitignorierte Datei (`config.yaml`, `config.local.yaml`, `*.local.yaml`).

## Benutzung

Am einfachsten über die veröffentlichte Fassung: **<https://andih.github.io/turnierplaner/>**

Zum Entwickeln lokal – `web/index.html` im Browser öffnen, per Doppelklick (`file://`) oder über
einen kleinen Server:

```bash
open web/index.html                      # funktioniert direkt, ohne Server
python3 -m http.server -d web 8000       # alternativ: http://localhost:8000
```

* **Formular:** alle Felder der Konfiguration (`turnier.*`, `teams`, `felder`, `zeit.*`, `regeln.*`, `ergebnisse`, `hinweise`). Einstellungen bleiben im Browser gespeichert; ein Link mit den Einstellungen (`index.html#cfg=…`) wird gelesen und weitergegeben.
* **Teilen:** „Turnier teilen“ kopiert einen Link, der die aktuellen Eingaben als YAML  base64url-kodiert im Fragment trägt (`…/#cfg=…`). Wer ihn öffnet, bekommt dasselbe Turnier und  springt direkt zum Spielplan. Gleiche Eingaben ergeben immer denselben Plan (deterministisch);  `regeln.seed` liefert eine andere, reproduzierbare Variante.
* **YAML:** unten im Formular (standardmäßig eingeklappt unter „Konfigurationsdatei (YAML)“)  lässt sich eine Konfiguration **einfügen** („Übernehmen“) oder die aktuelle Einstellung **als YAML ausgeben** – dasselbe Format wie `config.example.yaml`. Eine reine Mannschaftsliste (eine Mannschaft pro Zeile) wird ebenfalls erkannt.
* **Aufbau der Seite:** „1 Eingaben“ (Formular, inklusive YAML-Bereich) und „2 Ausgabe: Spielplan“ sind als eigene Leisten beschriftet; die Ausgabe aktualisiert sich nach jeder Änderung.
* **Ausgabe:** vier Abschnitte – Spielplan, Übersicht je Mannschaft (zweispaltig, jede Mannschaft als Block mit Pausenzeilen), Übersicht je Feld, Hinweise. „Drucken / PDF“ erzeugt ein druckfertiges Dokument (A4 quer, jeder Abschnitt beginnt auf einer eigenen Seite).

### Drucken ohne URL, Datum und Seitenzahl

Kopf- und Fußzeilen setzt der Browser selbst; eine Webseite darf sie aus Sicherheitsgründen nicht abschalten. Im Druckdialog einmal abwählen – der Browser merkt sich das (Chrome/Edge: „Weitere Einstellungen“ → *Kopf- und Fußzeilen*; Safari: *Kopf- und Fußzeilen drucken*; Firefox: Ränder auf „Keine“).

Ohne Klicks geht es mit dem Werkzeug (Chrome/Chromium nötig):

```bash
node tools/web-to-pdf.mjs                                   # -> output/spielplan-web.pdf
node tools/web-to-pdf.mjs --config mein-turnier.yaml --output /tmp/plan.pdf
```

Es liest die YAML, prüft die wichtigsten Werte, übergibt sie an die Seite und druckt sie headless mit
`--no-pdf-header-footer`. Danach wird die Seitenzahl geprüft (mindestens die vier Abschnitte).

## Konfiguration

Eine YAML-Datei, alle Optionen – `config.example.yaml` ist die kommentierte Vorlage:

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
  verfuegbare_zeit_minuten: 140  # verfügbare Hallzeit (nicht die sich ergebende Dauer)

regeln:
  gleicher_verein_erlaubt: false  # "TV Musterstadt I" gegen II?
  min_pausen_pro_team: 1          # Mindestzahl Zeitfenster ohne eigenes Spiel
  max_pausen_in_folge: 2          # möglichst kurze Pausenserien (0 = ohne Vorgabe)
  seed: null                      # Startwert (Seed); leer = Standard, Zahl = andere reproduzierbare Lösung

hinweise:
  - "Halle ab 9:30 Uhr geöffnet"

ergebnisse: false                 # false = keine Ergebnisspalten (z. B. bei Kindern)
```

**Mannschaften:** Die Vereinszugehörigkeit wird aus dem Namen abgeleitet (`TV Musterstadt II` → Verein `TV Musterstadt`), explizit geht auch `"Verein: Mannschaft"` oder der Block `teams.vereine`.

**Verfügbare Zeit:** `zeit.verfuegbare_zeit_minuten` ist das Zeitbudget (Hallzeit), nicht die sich ergebende Dauer. Daraus folgt die Zahl der Zeitfenster: `(Zeit + Pause) ÷ (Spieldauer + Pause)`, abgerundet · Spielfelder = Spielplätze. Das Formular zeigt das live unter dem Feld („10 Zeitfenster · 20 Spielplätze · 19 erlaubte Paarungen → 19 Spiele“), und jedes **Fragezeichen** im Formular erklärt seine Einstellung beim Überfahren (oder per Tastaturfokus).

### Wie der Plan entsteht

1. **Zeitfenster:** Ein Zeitfenster ist *Spieldauer + Pause*. Es passen so viele Fenster in die  verfügbare Zeit, wie ohne die Pause nach dem letzten Spiel hineingehen (10+4 Min. bei 140 Min. →  10 Fenster). Auf allen Feldern wird parallel gespielt.
2. **Paarungen:** Alle erlaubten Paarungen werden gebildet – ohne Vereinsduelle, wenn  `gleicher_verein_erlaubt: false`.
3. **Verteilung:** Fenster für Fenster wird je Feld die Paarung gewählt, bei der die beteiligten Mannschaften bisher am wenigsten gespielt haben; höchstens ein Spiel pro Mannschaft und Fenster,  keine Paarung doppelt.
4. **Pausen sichern:** Angesetzt wird nur, wenn die geforderte Pausenzahl in den verbleibenden  Fenstern noch erreichbar ist; sonst werden Spiele in spätere Fenster verschoben. Gezählt werden  nur Fenster des Turniers (erstes bis letztes Spiel).
5. **Pausen streuen:** Eine lokale Suche verkürzt lange Pausenserien, indem Spiele zwischen Fenstern  verschoben oder getauscht werden. Bewertet wird: längste Pausenserie → benachbarte Pausenpaare → Spielserien ab dem dritten Spiel in Folge → ungenutzte Feldplätze möglichst spät. Ziel ist `max_pausen_in_folge`; ist das mit der Mannschafts- und Feldzahl nicht erreichbar, kommt die bestmögliche Verteilung heraus und der Plan warnt.
6. **Auswertung:** Nicht eingeplante Paarungen, früheres Turnierende, unfaire Verteilungen und Pausenprobleme landen als Hinweis bzw. Warnung im Plan.

## Tests

```bash
node web/tests/run.mjs            # alles: Planung, YAML-Leser, Werkzeuge
node web/tests/plan-check.mjs     # nur Planung gegen die Referenzpläne
node web/tests/config-check.mjs   # nur YAML-Leser
node web/tests/tools-check.mjs    # nur Pages-Build und PDF-Druck (überspringt ohne Chrome)
```

Der Plan wird gegen 11 eingefrorene Referenzpläne geprüft (`web/tests/golden.json`): Spiele, Zeitfenster, Pausenzahlen, Hinweise, Warnungen – Szenarien mit 1 bis 3 Feldern, zu wenigen/zu vielen Mannschaften, erlaubten Vereinsduellen, strengen Pausenvorgaben und knapper verfügbarer Zeit. Ändert sich die Planung bewusst, muss `golden.json` von Hand nachgezogen werden.

## GitHub Pages

Veröffentlicht unter **<https://andih.github.io/turnierplaner/>** (Repository `andih/turnierplaner`).

1. Repository anlegen und pushen (Branch `main`).
2. *Settings → Pages → Source* auf **GitHub Actions** stellen.
3. Beim nächsten Push auf `main` (oder manuell über *Actions → „Website auf GitHub Pages“*) wird
   `web/` veröffentlicht.

`.github/workflows/pages.yml` stellt die Seite mit `tools/build-site.mjs` zusammen (ohne Testdateien, mit `.nojekyll`); `.github/workflows/tests.yml` lässt bei jedem Push die Prüfungen laufen.

## Werkzeuge

| Datei | Aufgabe |
| --- | --- |
| `tools/build-site.mjs` | kopiert `web/` nach `_site/` (ohne `tests/`, `*.mjs`, `*.json`) für Pages |
| `tools/web-to-pdf.mjs` | druckt die Seite headless als PDF, ohne Kopf-/Fußzeile |

Beide brauchen nur Node (18+); `web-to-pdf.mjs` zusätzlich Chrome/Chromium.

## Lizenz

[MIT](LICENSE) © 2026 Andreas Herten
