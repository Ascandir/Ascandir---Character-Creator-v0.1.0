# Ascandir - Character Creator

Schritt-für-Schritt-Charaktererstellung für **Foundry VTT v14** und **dnd5e 6.x** – gemacht für Spieler, die Foundry noch nie benutzt haben.

## Schritte

1. **Name & Bild**
2. **Attribute** – Startstufe wählen, dann Punkte kaufen, Standardwerte, Würfeln (Würfe landen im Chat) oder manuell
3. **Rasse / Spezies** – Liste mit Bild, Beschreibung und allen Merkmalen; Unterarten, Abstammungen, Größe, Attributsboni, Fertigkeiten, Herkunftstalent (Talente sind anklickbar)
4. **Hintergrund** – Fertigkeiten/Werkzeuge/Sprachen werden hier gewählt; Startausrüstung oder Gold oder „Überspringen“ (SL vergibt eigene Startwerte)
5. **Klasse** – Klassentabelle, Fähigkeiten bis zur Startstufe, Fertigkeiten (schon vergebene sind ausgegraut), Unterklasse, Kampfstile, Waffenmeisterschaft, Expertise, Optionen wie „Divine Order“, Attributserhöhung/Talent auf höheren Stufen, Startausrüstung
6. **Talente** – optionales Bonustalent auf Stufe 1 (SL-Einstellung, ohne Attributserhöhung)
7. **Zauber** – regelgenau nach Klasse und Stufe, nach Grad sortiert; dazu Zauber aus Rasse und Talenten
8. **Ausrüstung** – Laden mit 5e.tools-Waren (wie der Plutonium-Shop) und/oder Kompendium-Gegenständen
9. **Zusammenfassung** – Charakterprüfung mit offenen Punkten; doppelt gewählte Talente werden orange markiert, der Abschluss bleibt möglich

Danach wird der Charakter angelegt und sein Bogen geöffnet. Spieler ohne das Recht „Neue Akteure erstellen“ brauchen einen eingeloggten SL – das Modul legt den Charakter dann über den SL an.

## Stufenaufstieg & Mehrklassen

Im Charakterbogen unter **⋮ → Stufenaufstieg** (oder Rechtsklick auf den Charakter in der Akteursliste):

1. **Klasse wählen** – bisherige Klasse steigern oder eine neue Klasse beginnen (Mehrklassen-Voraussetzungen werden geprüft, nur die Mehrklassen-Übungen kommen dazu)
2. **Trefferpunkte** – Maximum, Durchschnitt oder Würfeln im Chat (der SL legt fest, was erlaubt ist)
3. **Neue Fähigkeiten** – alles, was auf der neuen Klassenstufe dazukommt: Unterklasse, Attributserhöhung oder Talent, Kampfstil, Manöver, Anrufungen, Expertise, Waffenmeisterschaft …
4. **Zauber** – nur die neu dazukommenden Zaubertricks und Zauber; bereits bekannte sind ausgeblendet
5. **Zusammenfassung** – dann wird der Aufstieg auf den Charakter angewendet und im Chat angekündigt

Funktioniert auch mit Charakteren, die mit Plutonium oder aus Kompendien gebaut wurden.

## Für den Spielleiter

Spieleinstellungen → **Charaktercreator einrichten** (oder im Ascandir Manager):

- **Quellen**: Quellenfilter wie auf 5e.tools (Offiziell, Abenteuer, Universes Beyond, Sonstige, Prerelease, Legacy-Markierung), Partnered-Inhalte, Kompendien als zusätzliche Quelle
- **Regeln**: erlaubte Methoden, Würfelformel, Anzahl Würfe/Versuche, Point-Buy-Punkte, max. Startstufe, TP-Regel, Bonustalent
- **Laden**: 5e.tools, Kompendien oder beides
- **Erweitert**: Ordner für neue Charaktere, automatische Zuweisung, gleichnamige Einträge aus Kompendien übernehmen (fertige Aktivitäten z. B. aus Plutonium-Importen), eigene Daten-URLs

Spieler können im Creator nur innerhalb der freigegebenen Quellen filtern.

## Installation

Manifest-URL in Foundry unter „Modul installieren“:

```
https://github.com/Ascandir/Ascandir---Character-Creator-v0.1.0/releases/latest/download/module.json
```

Der Knopf **„Charakter erstellen“** erscheint oben in der Akteursliste.

## Neu in 0.5.0

- **Sprache Deutsch / Englisch:** Knopf „Sprache“ unten links im Creator und in den Einstellungen (automatisch = Foundry-Sprache).
- **Laden:** Unterkategorien (leichte/mittlere/schwere Rüstung, Schild, einfache/Kriegswaffen …) als Abzeichen und Filter, RK bzw. Schaden direkt in der Zeile; Klick auf einen Gegenstand zeigt Werte, Eigenschaften, Waffenmeisterschaft und Beschreibung.
- **Charakterbogen:** Spezies und Hintergrund werden richtig verknüpft, Merkmale erscheinen unter Klasse/Spezies/Hintergrund, Klassen, Merkmale, Gegenstände und Zauber bekommen passende Symbole (aus euren Kompendien oder den dnd5e-Symbolen).
- **Ungerüstete Verteidigung** (Mönch/Barbar) und **Drakonische Widerstandskraft** setzen die RK-Berechnung automatisch.
- Fertigkeiten nutzen wieder ihr richtiges Attribut.
- Listen (Talente, Zauber, Laden) springen beim Anklicken nicht mehr nach oben.

## Neu in 0.6.0

- **Zauber:** Quellenfilter (innerhalb der vom SL freigegebenen Quellen), Filter nach Zauberschule und Sortierung nach Grad, Name oder Schule.
- **Regeln 2024:** Gibt der Hintergrund Attributswerterhöhungen, entfallen die Attributsboni älterer Rassen (mit Hinweis im Rassen-Schritt).
- **Charakterbogen:** Das Zauberwirken der Klasse ist nach dem Erstellen/Aufstieg als Haupt-Zauberwirken markiert.
- **SL-Einstellung (Regeln):** „Stufenaufstieg im dnd5e-Charakterbogen durch diesen Aufstieg ersetzen“ – erhöht man im normalen Bogen die Klassenstufe, öffnet sich stattdessen der Ascandir-Aufstieg mit der Klasse vorausgewählt.
- **Kleine Fenster:** Der Inhalt springt beim Zuweisen von Attributen nicht mehr nach oben; Laden und Schrittleiste passen sich schmalen Fenstern an.

## Neu in 0.7.0

- **Charakter anpassen (Grundlagen):** Im ⋮-Menü oben im Charakterbogen und im Rechtsklick-Menü der Akteursliste. Öffnet den Creator für einen vorhandenen Akteur (z. B. einen Platzhalter des SL), Name, Bild und Stufe sind vorbelegt. Beim Übernehmen werden Klasse, Unterklasse, Spezies, Hintergrund, Talente/Merkmale, Zauber, Attribute, Übungen und Sprachen ersetzt; das Inventar bleibt, neue Startausrüstung kommt dazu.
- Spieler dürfen eigene Platzhalter ohne Klasse immer vervollständigen. Charaktere mit Klasse nur, wenn der SL „Spieler dürfen auch Charaktere mit Klasse neu aufbauen“ (Reiter Regeln) anhakt. Der SL darf immer.

## Neu in 0.8.0 – neues Ascandir-Design

- Dunkles, ruhiges Design passend zum Ascandir Manager (Ascandir-Gold als einzige Akzentfarbe). „Design: hell“ zeigt weiterhin das Pergament.
- Zwei Ansichten, umschaltbar über „Ansicht: Folio / Fokus“ (merkt sich jeder Spieler selbst):
  - **Folio:** Links der Charakterbogen als Navigation (Attribute, Schritte mit Stand und offenen Punkten, Fertigkeiten, Talente, TP/Übung/Geld), rechts die aktuelle Entscheidung.
  - **Fokus:** Oben ein Fortschrittsbalken, in der Mitte immer nur eine Frage (z. B. Klasse → Fertigkeiten → Kampfstil → Startausrüstung) mit großen Auswahlkarten, unten eine Kurzübersicht.
