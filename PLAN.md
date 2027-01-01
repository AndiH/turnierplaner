# Handball-Planer – ursprüngliche Aufgabenstellung

Für ein Kinder-Handball-Turnier musste ein Spielplan erstellt werden.

Der Spielplan sollte nicht von Hand entstehen, sondern über ein Werkzeug, das Excel, PDF
(z. B. via LaTeX) und später eine druckbare Website erzeugt.
Eingabe ist eine YAML-Datei mit allen Randbedingungen:

* Die Mannschaften stehen in der YAML-Datei (`teams.liste`).
* Die Anzahl der Spielfelder ist wählbar (1, 2 oder 3).
* Die Dauer eines Spiels ist wählbar.
* Zwischen den Spielen liegt eine Pause mit wählbarer Dauer.
* Die Gesamtdauer des Turniers ist wählbar; der Plan wird mit Spielen aufgefüllt.
  Je nach Mannschaftszahl kann es sein, dass
  a) nicht alle Mannschaften gegen alle anderen spielen (zu viele Mannschaften bzw. zu kurze
     Dauer) oder
  b) die Gesamtdauer kürzer ausfällt (zu wenige Mannschaften).
* Mannschaften desselben Vereins (z. B. „TV Musterstadt I“ und II) dürfen wahlweise gegeneinander
  spielen – erlaubt oder verboten.
* Jede Mannschaft soll eine wählbare Anzahl an Pausen haben.

## Später ergänzt

* Pausen auch als Mindestabstand: möglichst keine langen Pausenserien (`max_pausen_in_folge`).
* Pausen in allen Übersichten sichtbar (`PAUSE`-Zeilen), Ergebnisspalten abschaltbar.
* Druckausgabe mit festen Abschnittsgrenzen: Spielplan · je Mannschaft (zweispaltig) · je Feld ·
  Hinweise.
* Statische Website mit demselben Rechenkern in JavaScript, veröffentlicht über GitHub Pages.

Siehe [README.md](README.md) für Bedienung und Konfiguration.
