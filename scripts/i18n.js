/**
 * Sprache des Creators (Deutsch / Englisch).
 * Die Oberfläche ist auf Deutsch geschrieben; für Englisch werden die fertigen Texte
 * über ein Wörterbuch übersetzt (ganze Sätze mit Platzhaltern zuerst, dann Begriffe).
 * Inhalte von 5e.tools sind ohnehin englisch und bleiben unverändert.
 */
import { SKILLS, TOOLS, LANGUAGES, ABILITY_LABEL, SCHOOL_LABEL, DAMAGE_LABEL, SIZE_LABEL, ARMOR_LABEL, WEAPON_LABEL, FEAT_CATEGORY, EQUIPMENT_TYPE_LABEL } from "./rules.js";

export const ID = "ascandir-dnd5e-character-creator";

export function getLang() {
  let v = "auto";
  try { v = game.settings.get(ID, "uiLang") ?? "auto"; } catch (e) { /* noch nicht registriert */ }
  if (v === "de" || v === "en") return v;
  return String(globalThis.game?.i18n?.lang ?? "de").startsWith("de") ? "de" : "en";
}

/* -------------------------------------------- */
/*  Wörterbuch                                  */
/* -------------------------------------------- */

/** Sätze mit Platzhaltern ({x}). Reihenfolge = Priorität. */
const PATTERNS = [
  ["Das Talent „{x}“ hat der Charakter bereits. Erlaubt nur mit Hausregel – der Aufstieg ist trotzdem möglich.", "The character already has the feat “{x}”. Only allowed by house rule – you can still level up."],
  ["Das Talent „{x}“ wurde mehrfach gewählt. Erlaubt nur mit Hausregel – der Abschluss ist trotzdem möglich.", "The feat “{x}” was chosen more than once. Only allowed by house rule – you can still finish."],
  ["Beim Point Buy sind noch {x} Punkte übrig.", "{x} point-buy points are still unspent."],
  ["{x} wäre über {x} – wird auf {x} begrenzt.", "{x} would exceed {x} – capped at {x}."],
  ["{x}: Es sind weniger Zauber vorbereitet als erlaubt.", "{x}: fewer spells prepared than allowed."],
  ["{x}: Voraussetzung {x} nicht erfüllt.", "{x}: prerequisite {x} not met."],
  ["{x}: Zauberattribut fehlt noch.", "{x}: spellcasting ability still missing."],
  ["{x}: noch {x} Zaubertrick(s) wählen.", "{x}: choose {x} more cantrip(s)."],
  ["{x}: noch {x} Zauber wählen.", "{x}: choose {x} more spell(s)."],
  ["{x}: {x} fehlt noch.", "{x}: {x} still missing."],
  ["{x}: übersprungen (Spielleiter vergibt Startwerte)", "{x}: skipped (GM provides starting values)"],
  ["Keine {x} dieser Klasse auf dem Bogen gefunden.", "No {x} of this class found on the sheet."],
  ["Der Aufstieg konnte nicht angewendet werden: {x}", "The level-up could not be applied: {x}"],
  ["Der Charakter konnte nicht erstellt werden: {x}", "The character could not be created: {x}"],
  ["Konnte 5e.tools nicht laden: {x}", "Could not load 5e.tools: {x}"],
  ["„{x}“ ist keine gültige Würfelformel.", "“{x}” is not a valid dice formula."],
  ["Es sind noch {x} Punkte offen:", "There are still {x} open points:"],
  ["Verteile 2 Punkte: +2 auf ein Attribut oder +1 auf zwei Attribute (Maximum {x}).", "Distribute 2 points: +2 to one ability or +1 to two abilities (maximum {x})."],
  ["Trefferpunkte für Stufe {x} (W{x})", "Hit points for level {x} (d{x})"],
  ["Ab Stufe {x} wählst du eine Spezialisierung.", "From level {x} you choose a specialization."],
  ["Davon vorbereitet:", "Prepared:"],
  ["Zeit für Stufe {x}!", "Time for level {x}!"],
  ["ist jetzt Stufe {x} ({x}).", "is now level {x} ({x})."],
  ["{x} ist jetzt Stufe {x}!", "{x} is now level {x}!"],
  ["ist zurzeit Stufe {x}: {x}.", "is currently level {x}: {x}."],
  ["{x} wurde erstellt!", "{x} has been created!"],
  ["{x} wurde angepasst!", "{x} has been adjusted!"],
  ["Schritt {n} von {n}", "Step {x} of {x}"],
  ["Frage {n} von {n}", "Question {x} of {x}"],
  ["{n} offen", "{x} open"],
  ["{n} gewählt", "{x} selected"],
  ["{x} übrig", "{x} left"],
  ["Weiter: {x}", "Next: {x}"],
  ["{x} wurde zurückgesetzt.", "{x} has been reset."],
  ["Zurücksetzen fehlgeschlagen: {x}", "Reset failed: {x}"],
  ["{x} wird komplett zurückgesetzt – wie ein neuer Akteur:", "{x} will be reset completely – like a new actor:"],
  ["Charakter anpassen: {x}", "Adjust character: {x}"],
  ["{x} wird neu aufgebaut.", "{x} will be rebuilt."],
  ["deine Klasse {x} braucht {x}", "your class {x} needs {x}"],
  ["{x} braucht {x}", "{x} needs {x}"],
  ["Schritt {x} von {x}", "Step {x} of {x}"],
  ["Expertise (Stufe {x})", "Expertise (level {x})"],
  ["Fähigkeiten bis Stufe {x}", "Features up to level {x}"],
  ["Stufe {x}: Attributswerterhöhung oder Talent", "Level {x}: Ability Score Improvement or feat"],
  ["{x}: Attributswerterhöhung oder Talent", "{x}: Ability Score Improvement or feat"],
  ["{x}× Fertigkeit nach Wahl", "{x}× skill of your choice"],
  ["{x}× Zaubertrick", "{x}× cantrip"],
  ["{x}× Zauber des Grades {x}", "{x}× level {x} spell"],
  ["{x}× Zauber", "{x}× spell"],
  ["Zauber des Grades {n}", "Level {x} spells"],
  ["aus der Liste: {x}", "from the list: {x}"],
  ["Startgeld {x}", "Starting money {x}"],
  ["Noch {x} von {x} Versuchen", "{x} of {x} attempts left"],
  ["Versuch {x}/{x}", "attempt {x}/{x}"],
  ["Versuch {n}", "attempt {x}"],
  ["{x} offene Punkte", "{x} open points"],
  ["Trefferwürfel W{n}", "Hit die d{n}"],
  ["W{n}", "d{n}"],
  ["Stufe {n} → {n}", "Level {x} → {x}"],
  ["Stufe {n}", "Level {x}"],
  ["Grad {n}", "Level {x}"],
  ["Übung +{n}", "Proficiency +{x}"],
  ["{x} gewählt", "{x} selected"],
  ["{x} nach Wahl", "{x} of your choice"],
  ["{x} wählen", "Choose {x}"],
  ["Pakt {n}", "Pact {x}"],
  ["Schutzpatron {x}", "Patron {x}"],
  ["Gegenstand: {x}", "Item: {x}"],
  ["Merkmal: {x}", "Feature: {x}"],
  ["Voraussetzung: {x}", "Prerequisite: {x}"],
  ["Voraussetzung nicht erfüllt: {x}", "Prerequisite not met: {x}"],
  ["bereits: {x}", "already: {x}"],
  ["Doppelt – bereits durch {x}", "Duplicate – already from {x}"],
  ["Bereits durch {x}", "Already from {x}"],
  ["mit {x}", "with {x}"],
  ["von {x}", "of {x}"],
  ["hat den Charakter „{x}“ erstellt.", "has created the character “{x}”."],
  ["Kompendium „{x}“ …", "Compendium “{x}” …"],
  ["+{n} Trefferpunkte", "+{x} hit points"],
  ["{n} neue Einträge", "{x} new entries"],
  ["zweihändig {x}", "two-handed {x}"],
  ["Stufenaufstieg: {x}", "Level up: {x}"],
  ["max. {x}", "max. {x}"],
  ["{n} GM", "{x} gp"], ["{n} SM", "{x} sp"], ["{n} KM", "{x} cp"], ["{n} EM", "{x} ep"], ["{n} PM", "{x} pp"]
];

/** Feste Begriffe und Sätze. */
const PHRASES = {
  // Schritte & Navigation
  "Charakter erstellen": "Create character", "Charakter-Erschaffung": "Character creation", "Stufenaufstieg": "Level up",
  "Name & Bild": "Name & portrait", "Wie heißt dein Held?": "What is your hero's name?", "Attribute": "Abilities",
  "Stärke, Geschick & Co.": "Strength, Dexterity & co.", "Rasse / Spezies": "Race / Species", "Deine Herkunft": "Your origin",
  "Hintergrund": "Background", "Was hast du früher gemacht?": "What did you do before?", "Klasse": "Class",
  "Dein Beruf als Abenteurer": "Your adventuring profession", "Talente": "Feats", "Bonustalent auf Stufe 1": "Bonus feat at level 1",
  "Zauber": "Spells", "Deine Magie": "Your magic", "Ausrüstung": "Equipment", "Einkaufen": "Shopping",
  "Zusammenfassung": "Summary", "Alles prüfen": "Check everything", "Klasse wählen": "Choose class",
  "Weiter oder neue Klasse": "Continue or new class", "Trefferpunkte": "Hit points", "Wie viel Leben dazukommt": "How much life you gain",
  "Neue Fähigkeiten": "New features", "Was du jetzt lernst": "What you learn now", "Neue Magie": "New magic", "Aufstieg prüfen": "Check level-up",
  "Zurück": "Back", "Weiter": "Next", "Neu beginnen": "Start over", "Aufstieg abschließen": "Finish level-up",
  "Wird erstellt …": "Creating …", "Wird angewendet …": "Applying …",
  "Design: automatisch": "Theme: automatic", "Design: hell": "Theme: light", "Design: dunkel": "Theme: dark",
  "Sprache: automatisch": "Language: automatic", "Sprache: Deutsch": "Language: German", "Sprache: English": "Language: English",
  "Zwischen automatisch, hell und dunkel wechseln": "Switch between automatic, light and dark",
  "Zwischen automatisch, Deutsch und Englisch wechseln": "Switch between automatic, German and English",
  // Laden
  "Die Bibliothek wird geöffnet …": "Opening the library …", "Starte …": "Starting …", "Quellen werden gelesen …": "Reading sources …",
  "Rassen, Hintergründe & Talente …": "Races, backgrounds & feats …", "Klassen …": "Classes …", "Partnered-Inhalte …": "Partnered content …",
  "Daten werden aufbereitet …": "Preparing data …", "Fertig": "Done", "Daten konnten nicht geladen werden": "Data could not be loaded",
  "Prüfe die Internetverbindung oder frag deinen Spielleiter, ob die Datenquelle in den Einstellungen stimmt.": "Check your internet connection or ask your GM whether the data source in the settings is correct.",
  "Erneut versuchen": "Try again", "Da ist etwas schiefgelaufen": "Something went wrong", "Bitte schick diesen Text an Claude:": "Please send this text to Claude:",
  "Modulversion": "Module version", "Lade …": "Loading …", "Lade Quellenliste …": "Loading source list …", "Erneut": "Retry",
  // Name
  "Willkommen, Abenteurer!": "Welcome, adventurer!",
  "Hier erstellst du Schritt für Schritt deinen eigenen Charakter. In der Übersicht siehst du alle Schritte. Du kannst jederzeit zurückspringen und Dinge ändern – dein Fortschritt wird automatisch gespeichert.": "Here you create your own character step by step. The overview shows all steps. You can jump back and change things at any time – your progress is saved automatically.",
  "Tipp: Unterstrichene Begriffe wie Talente oder Zauber kannst du anklicken, um mehr darüber zu lesen.": "Tip: click underlined terms such as feats or spells to read more about them.",
  "Name deines Charakters": "Your character's name", "z. B. Magnus Eisenfaust": "e.g. Magnus Ironfist", "Porträt (optional)": "Portrait (optional)",
  "Bild-Adresse (URL) oder leer lassen": "Image address (URL) or leave empty", "Bild auswählen": "Choose image",
  "Ohne eigenes Bild wird später das Bild deiner Rasse verwendet – du kannst es jederzeit im Charakterbogen ändern.": "Without your own image, your race's picture is used – you can change it on the character sheet at any time.",
  "Namenloser Held": "Nameless hero",
  // Attribute
  "Startstufe": "Starting level", "Frag deinen Spielleiter, auf welcher Stufe ihr startet. Meist ist es Stufe 1.": "Ask your GM which level you start at. Usually it is level 1.",
  "Punkte kaufen": "Point buy", "Du verteilst Punkte – fair und ausgeglichen.": "You spend points – fair and balanced.",
  "Standardwerte": "Standard array", "Feste Werte 15, 14, 13, 12, 10, 8 verteilen.": "Assign the fixed values 15, 14, 13, 12, 10, 8.",
  "Würfeln": "Roll", "Zufällig und spannend – der Chat sieht mit.": "Random and exciting – the chat sees it.",
  "Manuell": "Manual", "Werte frei eintragen (z. B. nach Absprache).": "Enter values freely (e.g. as agreed).",
  "Punkte übrig": "Points left", "Basis": "Base", "Kosten": "Cost", "Bonus": "Bonus", "Gesamt": "Total", "Mod.": "Mod.", "Wurf": "Roll", "Wert": "Value",
  "Ordne jedem Attribut einen der Werte zu. Jeder Wert kann nur einmal benutzt werden.": "Assign one value to each ability. Each value can only be used once.",
  "Würfel pro Wert": "Dice per value", "Neu würfeln": "Reroll",
  "„4d6kh3“ = vier Würfel, die drei höchsten zählen. Die Würfe erscheinen im Chat.": "“4d6kh3” = four dice, the highest three count. The rolls appear in chat.",
  "Boni durch Rasse, Hintergrund oder Talente wählst du in den nächsten Schritten – sie werden hier automatisch eingerechnet.": "You choose bonuses from race, background or feats in the next steps – they are added here automatically.",
  "Attributswürfe": "Ability score rolls", "Summe": "Total", "Startgold": "Starting gold",
  // Listen & Filter
  "Suchen …": "Search …", "Quellen": "Sources", "Alle": "All", "Keine": "None", "Ohne Legacy": "Without legacy",
  "Nur Inhalte ohne Legacy-Markierung": "Only content without the legacy mark",
  "Du siehst nur Quellen, die dein Spielleiter freigegeben hat.": "You only see sources your GM has enabled.",
  "Kompendien": "Compendiums", "Beschreibung": "Description", "Gewählt": "Selected", "Mehr lesen …": "Read more …", "Weniger anzeigen": "Show less",
  "Klicke eine Rasse an, um mehr über sie zu erfahren. Mit „Diese Rasse wählen“ übernimmst du sie.": "Click a race to learn more about it. Use “Choose this race” to take it.",
  "Keine Rassen in den freigegebenen Quellen.": "No races in the enabled sources.", "Keine Hintergründe in den freigegebenen Quellen.": "No backgrounds in the enabled sources.",
  "Größe": "Size", "Bewegung": "Speed", "Dunkelsicht": "Darkvision", "Merkmale": "Traits", "Diese Rasse wählen": "Choose this race",
  "Unterart": "Subrace", "Viele Rassen haben verschiedene Unterarten mit eigenen Merkmalen.": "Many races have different subraces with their own traits.",
  "Standard-Variante": "Standard variant", "Deine Auswahl": "Your choices", "Für diese Rasse musst du nichts weiter auswählen.": "Nothing else to choose for this race.",
  "Dein Hintergrund beschreibt, was du vor deinem Abenteurerleben gemacht hast. Er gibt dir Fertigkeiten und Startausrüstung.": "Your background describes what you did before becoming an adventurer. It gives you skills and starting equipment.",
  "Diesen Hintergrund wählen": "Choose this background", "Talent": "Feat",
  "Deine Klasse bestimmt, wie du kämpfst und welche Fähigkeiten du hast. Aktuelle Startstufe:": "Your class determines how you fight and what abilities you have. Current starting level:",
  "Klassenübersicht": "Class overview", "Diese Klasse wählen": "Choose this class", "Keine weiteren Entscheidungen nötig.": "No further decisions needed.",
  "Übung": "Prof.", "Fähigkeiten": "Features", "Unterklasse": "Subclass", "andere Regel-Edition": "other rules edition", "(später)": "(later)",
  "Keine Unterklassen in den freigegebenen Quellen.": "No subclasses in the enabled sources.", "Wählen": "Choose",
  "Hauptattribut": "Primary ability", "Rettungswürfe": "Saving throws",
  // Wahlen
  "Fertigkeiten": "Skills", "Werkzeuge": "Tools", "Sprachen": "Languages", "Waffen": "Weapons", "Rüstung": "Armor", "Resistenz": "Resistance",
  "Resistenzen": "Resistances", "Abstammung / Erbe": "Lineage / Legacy", "Attributswerterhöhung": "Ability Score Increase", "Zauberliste": "Spell list",
  "Zauber-Variante": "Spell variant", "Variante": "Variant", "Fertigkeiten oder Werkzeuge": "Skills or tools", "Talent nach Wahl": "Feat of your choice",
  "Sprachen (Gemeinsprache + 2 Standardsprachen)": "Languages (Common + 2 standard languages)", "Immer:": "Always:",
  "Waffenmeisterschaft": "Weapon Mastery", "Waffenmeisterschaft (neu)": "Weapon Mastery (new)",
  "Wähle Waffenarten, deren Meisterschaftseigenschaft du nutzen kannst.": "Choose weapon kinds whose mastery property you can use.",
  "Doppelter Übungsbonus auf Fertigkeiten, die du schon beherrschst.": "Double proficiency bonus for skills you are already proficient in.",
  "Bonustalent": "Bonus feat", "Bonustalente geben keine Attributswerterhöhung, auch wenn sie in der Beschreibung steht.": "Bonus feats grant no ability score increase, even if the description says so.",
  "Talent suchen …": "Search feat …", "Keine passenden Talente in den freigegebenen Quellen.": "No matching feats in the enabled sources.",
  "Keine Optionen in den freigegebenen Quellen.": "No options in the enabled sources.", "Keine Optionen verfügbar.": "No options available.",
  "Attribute erhöhen": "Increase abilities", "Talent nehmen": "Take a feat", "– Attribut wählen –": "– choose ability –",
  "schon vorhanden": "already present", "bereits vorhanden": "already present", "Auswahl": "Choices",
  "Fertigkeit (Mehrklassen)": "Skill (multiclass)", "Werkzeug (Mehrklassen)": "Tool (multiclass)", "Sprache (Mehrklassen)": "Language (multiclass)", "Waffe (Mehrklassen)": "Weapon (multiclass)",
  "Herkunft": "Origin", "Allgemein": "General", "Kampfstil": "Fighting style", "Epische Gabe": "Epic boon", "Drachenmal": "Dragonmark", "Dunkle Gabe": "Dark gift",
  "Rasse": "Race", "Stufenaufstieg (neu)": "Level up (new)",
  // Ausrüstung
  "Startausrüstung der Klasse": "Class starting equipment", "Startausrüstung des Hintergrunds": "Background starting equipment",
  "Ausrüstung nehmen": "Take equipment", "Gold statt Ausrüstung": "Gold instead of equipment", "Überspringen": "Skip",
  "Du bekommst hier nichts – dein Spielleiter gibt dir eigene Startwerte.": "You get nothing here – your GM provides custom starting values.",
  "Du erhältst": "You receive", "und kaufst deine Ausrüstung im Laden.": "and buy your equipment in the shop.",
  "Alles": "All", "Waffen ": "Weapons ", "Rüstung & Schilde": "Armor & shields", "Munition": "Ammunition", "Ausrüstungspakete": "Equipment packs",
  "Abenteuerausrüstung": "Adventuring gear", "Werkzeuge & Instrumente": "Tools & instruments", "Zauberfokusse": "Spellcasting foci", "Verbrauchsgüter": "Consumables",
  "Verfügbar": "Available", "Warenkorb": "Cart", "Noch leer. Klicke beim Gegenstand auf": "Still empty. Click on the item's",
  "Nicht genug Geld": "Not enough money", "Dafür reicht dein Geld nicht.": "You can't afford that.", "Nichts gefunden.": "Nothing found.",
  "Keine Beschreibung.": "No description.", "Der Spielleiter hat keinen Laden eingerichtet.": "The GM has not set up a shop.",
  "Du hast kein Startgeld gewählt. Wähle bei Hintergrund oder Klasse „Gold statt Ausrüstung“ oder lass die Startausrüstung vom Spielleiter vergeben.": "You chose no starting money. Choose “Gold instead of equipment” for background or class, or let the GM provide starting equipment.",
  "Restgeld": "Remaining money", "(gekauft)": "(bought)", "(nicht gewählt)": "(not chosen)", "Geld": "Money",
  // Zauber
  "Dein Charakter wirkt (noch) keine Zauber. Du kannst diesen Schritt überspringen.": "Your character doesn't cast spells (yet). You can skip this step.",
  "Zauberattribut": "Spellcasting ability", "Höchster Zaubergrad": "Highest spell level", "Zauber-SG": "Spell save DC", "Angriffsbonus": "Attack bonus",
  "Immer vorbereitet:": "Always prepared:", "Zaubertricks": "Cantrips", "Neue Zaubertricks": "New cantrips", "Zauberbuch": "Spellbook",
  "Bekannte Zauber": "Known spells", "Vorbereitete Zauber": "Prepared spells", "Neu:": "New:", "(Stern anklicken)": "(click the star)",
  "Zauber suchen …": "Search spell …", "Keine Zaubertricks gefunden.": "No cantrips found.", "Keine Zauber gefunden.": "No spells found.",
  "Erhältst du automatisch:": "You get automatically:", "Zauberattribut für diese Zauber": "Spellcasting ability for these spells",
  "Zaubertrick": "Cantrip", "Keine passenden Zauber in den freigegebenen Quellen.": "No matching spells in the enabled sources.",
  "Vorbereiten": "Prepare", "Konzentration": "Concentration", "Ritual": "Ritual", "Aktion": "action", "Bonusaktion": "bonus action", "Reaktion": "reaction",
  "Min.": "min.", "Std.": "h", "Selbst": "Self", "Berührung": "Touch", "Sicht": "Sight", "Unbegrenzt": "Unlimited",
  "Beschreibung beim Öffnen im Charakterbogen.": "Description available on the character sheet.",
  "Zauber austauschen": "Swap spells", "Einen Zaubertrick austauschen": "Swap a cantrip", "Einen Zauber austauschen": "Swap a spell",
  "Optional – du darfst beim Stufenaufstieg einen tauschen.": "Optional – you may swap one when you level up.", "Vergessen:": "Forget:",
  "– nichts tauschen –": "– swap nothing –", "Stattdessen lernen:": "Learn instead:", "Keine passenden Zauber gefunden.": "No matching spells found.",
  "Auf dieser Stufe gibt es keine neuen Zauber.": "No new spells at this level.", "Getauscht": "Swapped",
  "Zauber tauschen: Wähle einen Ersatz für den vergessenen Zauber.": "Spell swap: choose a replacement for the forgotten spell.",
  "Zaubertrick tauschen: Wähle einen Ersatz-Zaubertrick.": "Cantrip swap: choose a replacement cantrip.",
  // Zusammenfassung
  "Charakterprüfung": "Character check", "Charakterprüfung bestanden – alles ist ausgefüllt.": "Character check passed – everything is filled in.",
  "Du kannst den Charakter trotzdem erstellen und die offenen Punkte später im Charakterbogen nachtragen.": "You can still create the character and fill in the open points on the character sheet later.",
  "Können": "Proficiencies", "Keine Talente.": "No feats.", "Klassenoptionen": "Class options", "Keine Zauber.": "No spells.", "Keine Ausrüstung.": "No equipment.",
  "Alles Wichtige erledigt": "Everything important is done", "Bereit zum Aufstieg": "Ready to level up", "Übungsbonus": "Proficiency bonus",
  "Trefferpunkte (max.)": "Hit points (max.)", "Klassen": "Classes", "(neue Klasse)": "(new class)",
  "Offene Punkte": "Open points", "Trotzdem erstellen": "Create anyway", "Trotzdem aufsteigen?": "Level up anyway?", "Trotzdem aufsteigen": "Level up anyway",
  "Trotzdem erstellen? Fehlendes kannst du später im Charakterbogen ergänzen.": "Create anyway? You can add missing things on the character sheet later.",
  "Noch nicht alles ausgewählt": "Not everything chosen yet", "In diesem Schritt fehlt noch etwas:": "Something is still missing in this step:",
  "Trotzdem weitergehen? Du kannst später zurückkommen.": "Continue anyway? You can come back later.", "Trotzdem weiter": "Continue anyway", "Hier bleiben": "Stay here",
  "Neu beginnen?": "Start over?", "Alle bisherigen Eingaben werden verworfen.": "All entries so far will be discarded.", "Ja, neu beginnen": "Yes, start over", "Abbrechen": "Cancel",
  // Probleme
  "Der Charakter hat noch keinen Namen.": "The character has no name yet.", "Es wurde noch keine Rasse/Spezies gewählt.": "No race/species chosen yet.",
  "Bitte wähle eine Unterart für deine Rasse.": "Please choose a subrace for your race.", "Es wurde noch kein Hintergrund gewählt.": "No background chosen yet.",
  "Es wurde noch keine Klasse gewählt.": "No class chosen yet.", "Nicht alle Attributswerte sind verteilt.": "Not all ability scores are assigned.",
  "Zu viele Punkte beim Point Buy ausgegeben.": "Too many point-buy points spent.", "Das Bonustalent wurde noch nicht gewählt.": "The bonus feat has not been chosen yet.",
  "Wähle, in welcher Klasse du aufsteigst.": "Choose which class you level up in.", "Die Trefferpunkte für die neue Stufe fehlen noch.": "Hit points for the new level are still missing.",
  "Bitte gib deinem Charakter zuerst einen Namen.": "Please give your character a name first.", "Bitte wähle zuerst eine Klasse.": "Please choose a class first.",
  "Wähle zuerst eine Klasse.": "Choose a class first.", "Lege zuerst die Trefferpunkte fest.": "Set the hit points first.",
  // Stufenaufstieg
  "Bisherige Klasse steigern": "Advance an existing class", "Neue Klasse beginnen (Mehrklassen)": "Start a new class (multiclass)",
  "Du bekommst Stufe 1 der neuen Klasse – aber nur einen Teil ihrer Übungen. Für Mehrklassen musst du meist Mindestwerte (z. B. 13) in den Hauptattributen erfüllen.": "You gain level 1 of the new class – but only some of its proficiencies. Multiclassing usually requires minimum scores (e.g. 13) in the primary abilities.",
  "Wähle, in welcher Klasse die neue Stufe dazukommt. Du kannst deine bisherige Klasse steigern oder eine neue Klasse beginnen (Mehrklassen).": "Choose which class gains the new level. You can advance your current class or start a new class (multiclass).",
  "Keine neuen Klassenmerkmale auf dieser Stufe": "No new class features at this level", "Regeln aus dem Charakter": "rules from the character",
  "Voraussetzungen erfüllt.": "Prerequisites met.", "Das bekommst du beim Einstieg": "What you get when you start", "Keine zusätzlichen Übungen.": "No additional proficiencies.",
  "Als neue Klasse wählen": "Choose as new class", "Voraussetzung fehlt": "Prerequisite missing",
  "Dieser Charakter hat noch keine Klasse. Nutze für neue Charaktere den Charaktercreator.": "This character has no class yet. Use the character creator for new characters.",
  "hat bereits Stufe 20 erreicht – höher geht es nicht.": "has already reached level 20 – it doesn't go higher.",
  "Dein Trefferwürfel für": "Your hit die for", "ist ein": "is a", ". Dazu kommt dein Konstitutionsmodifikator": ". Your Constitution modifier is added",
  "Maximum": "Maximum", "Volle Punkte – sehr großzügig.": "Full points – very generous.", "Durchschnitt": "Average", "Fester Wert, kein Risiko.": "Fixed value, no risk.",
  "Klicke nochmal, um neu zu würfeln.": "Click again to reroll.", "Glück oder Pech – der Wurf erscheint im Chat.": "Luck or bad luck – the roll appears in chat.",
  "Das bekommst du mit": "This is what you get with", "Neue Übung:": "New proficiency:", "Neue Merkmale": "New traits", "Keine.": "None.",
  "Gewählte Optionen": "Chosen options", "Werte & Übungen": "Scores & proficiencies", "Keine Änderungen.": "No changes.", "Keine neuen Talente.": "No new feats.",
  "Neue Zauber": "New spells", "Prüfung": "Check", "Alles ausgewählt – bereit zum Aufstieg.": "Everything chosen – ready to level up.",
  "Stufenaufstieg!": "Level up!", "neue Einträge": "new entries", "Du darfst diesen Charakter nicht aufsteigen lassen.": "You may not level up this character.",
  "Wähle einen Token aus oder weise dir einen Charakter zu.": "Select a token or assign yourself a character.",
  "Der Spielleiter hat den Charaktercreator für Spieler deaktiviert.": "The GM has disabled the character creator for players.",
  "Es ist kein Spielleiter online. Der Charakter kann erst erstellt werden, wenn ein SL eingeloggt ist (oder dir das Recht „Neue Akteure erstellen“ gibt).": "No GM is online. The character can only be created when a GM is logged in (or grants you the “Create new actors” permission).",
  "Der Spielleiter hat nicht geantwortet.": "The GM did not respond.", "Gewählt ": "Selected ",
  // Einstellungen
  "Charaktercreator – Einstellungen (Spielleiter)": "Character Creator – Settings (GM)", "Regeln": "Rules", "Laden": "Shop", "Erweitert": "Advanced", "Speichern": "Save",
  "Diese Einstellungen gelten für alle Spieler. Spieler können im Creator nur innerhalb der hier freigegebenen Quellen filtern.": "These settings apply to all players. Players can only filter within the sources enabled here.",
  "Charaktercreator: Einstellungen gespeichert.": "Character Creator: settings saved.", "Inhalte von 5e.tools": "Content from 5e.tools",
  "5e.tools als Quelle verwenden": "Use 5e.tools as a source", "Rassen, Hintergründe, Klassen, Talente, Zauber und Gegenstände werden direkt von 5e.tools geladen.": "Races, backgrounds, classes, feats, spells and items are loaded directly from 5e.tools.",
  "Schnellauswahl:": "Quick select:", "Offiziell (ohne Legacy)": "Official (without legacy)", "Vanilla": "Vanilla", "Nur 2024-Regeln": "2024 rules only", "+ Legacy (2014)": "+ Legacy (2014)",
  "alle": "all", "keine": "none", "ʟ = Legacy (Regeln von 2014). Fahre mit der Maus über eine Quelle für den vollen Namen.": "ʟ = Legacy (2014 rules). Hover over a source for its full name.",
  "Partnered-Inhalte": "Partnered content", "Offiziell lizenzierte Fremdinhalte, die 5e.tools im Bereich „Partnered“ führt. Sie werden aus dem 5e.tools-Homebrew-Archiv geladen.": "Officially licensed third-party content listed by 5e.tools as “Partnered”. It is loaded from the 5e.tools homebrew archive.",
  "Keine gefunden.": "None found.", "Kompendien als zusätzliche Quelle": "Compendiums as an additional source",
  "Rassen, Hintergründe, Klassen, Unterklassen, Talente und Zauber aus diesen Kompendien erscheinen zusätzlich im Creator (z. B. eure gepflegten Kompendien oder das dnd5e-SRD).": "Races, backgrounds, classes, subclasses, feats and spells from these compendiums also appear in the creator (e.g. your curated compendiums or the dnd5e SRD).",
  "Attributswerte": "Ability scores", "Punkte kaufen (Point Buy)": "Point buy", "Standardwerte (15, 14, 13, 12, 10, 8)": "Standard array (15, 14, 13, 12, 10, 8)", "Manuell eintragen": "Manual entry",
  "Würfelformel pro Attribut": "Dice formula per ability", "Anzahl der Würfe": "Number of rolls", "Würfelversuche (0 = unbegrenzt)": "Roll attempts (0 = unlimited)",
  "Punkte beim Point Buy": "Point-buy points", "Höchstwert für Attribute": "Maximum ability score", "Spieler dürfen die Würfelformel ändern": "Players may change the dice formula",
  "Sonst gilt immer die Formel oben.": "Otherwise the formula above is always used.", "Stufe & Trefferpunkte": "Level & hit points", "Höchste wählbare Startstufe": "Highest selectable starting level",
  "Voreingestellte Startstufe": "Default starting level", "TP ab Stufe 2": "HP from level 2",
  "Spieler dürfen ihre Charaktere selbst aufsteigen lassen": "Players may level up their characters themselves",
  "Knopf „Stufenaufstieg“ im Charakterbogen (⋮-Menü) und im Rechtsklick-Menü der Akteursliste.": "“Level up” button on the character sheet (⋮ menu) and in the actor list's right-click menu.",
  "Mehrklassen erlauben": "Allow multiclassing", "Mehrklassen-Voraussetzungen prüfen (z. B. STÄ 13)": "Check multiclass prerequisites (e.g. STR 13)",
  "Trefferpunkte beim Aufstieg – Spieler wählen zwischen den erlaubten Varianten:": "Hit points on level-up – players choose between the allowed options:",
  "Würfeln (im Chat)": "Roll (in chat)", "Bonustalent auf Stufe 1 schenken": "Grant a bonus feat at level 1",
  "Spieler wählen ein Herkunftstalent oder ein Talent bis Stufe 4. Es gibt keine Attributswerterhöhung, auch wenn sie im Talent steht. Ist das aus, wird der Schritt übersprungen.": "Players choose an origin feat or a feat up to level 4. There is no ability score increase, even if the feat lists one. If disabled, the step is skipped.",
  "Ausrüstungsladen": "Equipment shop", "Waren aus": "Goods from", "5e.tools (wie der Plutonium-Shop)": "5e.tools (like the Plutonium shop)", "Beides": "Both", "Kein Laden": "No shop",
  "Magische Gegenstände (5e.tools)": "Magic items (5e.tools)", "Nur normale Gegenstände": "Mundane items only", "Bis „gewöhnlich“ (z. B. Heiltrank)": "Up to “common” (e.g. potion of healing)",
  "Bis „ungewöhnlich“": "Up to “uncommon”", "Bei 5e.tools gelten dieselben Quellen wie im Reiter „Quellen“.": "For 5e.tools the same sources as in the “Sources” tab apply.",
  "Kompendien für den Laden": "Compendiums for the shop", "Erstellen": "Creation", "Spieler dürfen den Creator benutzen": "Players may use the creator",
  "Neuen Charakter dem Spieler als „seinen“ Charakter zuweisen": "Assign the new character to the player as “their” character", "Nur wenn der Spieler noch keinen hat.": "Only if the player has none yet.",
  "Creator automatisch öffnen, wenn ein Spieler noch keinen Charakter hat": "Open the creator automatically if a player has no character yet",
  "Ordner für neue Charaktere": "Folder for new characters", "– kein Ordner –": "– no folder –",
  "Spieler ohne das Recht „Neue Akteure erstellen“ brauchen einen eingeloggten Spielleiter – der Charakter wird dann automatisch über den SL angelegt.": "Players without the “Create new actors” permission need a logged-in GM – the character is then created through the GM automatically.",
  "Gegenstände, Zauber und Talente aus Kompendien übernehmen": "Take items, spells and feats from compendiums",
  "Wenn vorhanden, Einträge mit gleichem Namen aus Kompendien verwenden": "Use entries with the same name from compendiums if available",
  "Dann haben Zauber, Waffen und Talente die fertigen Aktivitäten und Bilder aus euren Kompendien (z. B. von Plutonium importiert).": "Spells, weapons and feats then get the ready-made activities and images from your compendiums (e.g. imported with Plutonium).",
  "Ist keines angehakt, werden alle Kompendien durchsucht.": "If none are ticked, all compendiums are searched.", "Datenquelle": "Data source",
  "5e.tools-Daten (leer = Standard)": "5e.tools data (empty = default)", "5e.tools-Bilder (leer = Standard)": "5e.tools images (empty = default)",
  "Partnered/Homebrew-Archiv (leer = Standard)": "Partnered/homebrew archive (empty = default)", "Stufenaufstieg ": "Level up ",
  "Charaktercreator einrichten": "Set up character creator",
  "Ansicht: Folio": "View: Folio", "Ansicht: Fokus": "View: Focus", "Nächste Frage": "Next question", "Fortschritt": "Progress", "hier": "here", "noch wählen": "to choose",
  "Noch nichts gewählt": "Nothing chosen yet", "Talente": "Feats", "Gegenstände": "items",
  "Zwischen Folio (Bogen links) und Fokus (eine Frage nach der anderen) wechseln": "Switch between Folio (sheet on the left) and Focus (one question at a time)",
  "Dieser Charakter hat schon eine Klasse. Dein Spielleiter muss in den Creator-Einstellungen (Reiter Regeln) „Spieler dürfen auch Charaktere mit Klasse neu aufbauen“ erlauben.": "This character already has a class. Your GM has to allow “Players may also rebuild characters that already have a class” in the creator settings (Rules tab).",
  "Charakter zurücksetzen?": "Reset character?", "Ja, zurücksetzen": "Yes, reset",
  "Alle Gegenstände, Zauber, Merkmale, Klassen und Effekte werden gelöscht, Attribute, Übungen, Trefferpunkte, Geld und Erfahrung auf Anfang gesetzt.": "All items, spells, features, classes and effects are deleted; abilities, proficiencies, hit points, money and experience are reset.",
  "Name, Bild, Token, Ordner und Zugriffsrechte bleiben. Das lässt sich nicht rückgängig machen.": "Name, image, token, folder and permissions stay. This cannot be undone.",
  "Der Spielleiter hat die Einstellungen des Charaktercreators geändert – die Inhalte werden neu geladen.": "The GM changed the character creator settings – content is being reloaded.",
  "Nur der Spielleiter kann den Charaktercreator einrichten.": "Only the GM can set up the character creator.",
  "Charakter anpassen (Grundlagen)": "Adjust character (basics)", "Charakter anpassen": "Adjust character", "Charakter übernehmen": "Apply character",
  "Wird übernommen …": "Applying …", "Du darfst diesen Charakter nicht neu aufbauen.": "You may not rebuild this character.",
  "Ersetzt werden: Klasse, Unterklasse, Spezies, Hintergrund, Talente &amp; Merkmale, Zauber, Attribute, Übungen und Sprachen.": "Replaced: class, subclass, species, background, feats &amp; features, spells, abilities, proficiencies and languages.",
  "Das Inventar bleibt erhalten, neue Startausrüstung kommt dazu.": "The inventory is kept, new starting equipment is added.",
  "Spieler dürfen ihre Charaktere anpassen / neu aufbauen": "Players may adjust / rebuild their characters",
  "„Charakter anpassen (Grundlagen)“ im ⋮-Menü des Bogens baut Klasse, Spezies, Hintergrund, Attribute usw. neu auf (auch komplett zurücksetzen). Gilt für Charaktere, die dem Spieler gehören. Der SL darf es immer.": "“Adjust character (basics)” in the sheet's ⋮ menu rebuilds class, species, background, abilities etc. (including a full reset). Applies to characters the player owns. The GM always may.",
  "„Charakter anpassen (Grundlagen)“ im ⋮-Menü des Bogens baut Klasse, Spezies, Hintergrund, Attribute usw. neu auf. Platzhalter ohne Klasse dürfen Spieler immer vervollständigen; der SL darf es immer.": "“Adjust character (basics)” in the sheet's ⋮ menu rebuilds class, species, background, abilities etc. Players may always complete placeholders without a class; the GM always may.",
  "Es ist kein Spielleiter online. Der Charakter kann erst angepasst werden, wenn ein SL eingeloggt ist.": "No GM is online. The character can only be adjusted when a GM is logged in.",
  "Keine Berechtigung für diesen Charakter.": "No permission for this character.",
  "Beschreibung anzeigen": "Show description", "Auswählen": "Select", "Abwählen": "Deselect",
  "Stufenaufstieg (gewählter Token oder eigener Charakter)": "Level up (selected token or own character)",
  "Quellen (5e.tools, Partnered, Kompendien), Würfelregeln, Bonustalent und Laden für den Charaktercreator festlegen.": "Set sources (5e.tools, Partnered, compendiums), dice rules, bonus feat and shop for the character creator.",
  "Alle Schulen": "All schools", "Sortieren": "Sort", "nach Grad": "by level", "nach Name": "by name", "nach Schule": "by school", "Sonstige": "Other",
  "Dein Hintergrund gibt dir die Attributswerterhöhung (Regeln 2024) – die Attributsboni dieser Rasse entfallen deshalb.": "Your background provides the ability score increase (2024 rules) – this race's ability bonuses therefore don't apply.",
  "Stufenaufstieg im dnd5e-Charakterbogen durch diesen Aufstieg ersetzen": "Replace the dnd5e character sheet's level-up with this level-up",
  "Wer im normalen Bogen die Stufe einer Klasse erhöht, bekommt stattdessen dieses Aufstiegsfenster (mit der Klasse schon ausgewählt). Neue Klassen per Drag & Drop und Stufen-Senken bleiben wie gewohnt.": "Raising a class level on the normal sheet opens this level-up window instead (with the class preselected). Adding new classes by drag & drop and lowering levels work as usual.", "Einrichten": "Set up",
  "Offiziell – Regeln & Erweiterungen": "Official – rules & supplements", "Offiziell – Abenteuer": "Official – adventures", "Sonstige (Other)": "Other",
  "Prerelease / Unearthed Arcana": "Prerelease / Unearthed Arcana", "Gegenstände": "Items", "Unterklassen": "Subclasses", "Rassen": "Races", "Unterrassen": "Subraces",
  "Hintergründe": "Backgrounds", "Opt. Merkmale": "Opt. features", "Klassen ": "Classes ",
  // Kurzformen & Größen
  "auf beliebige": "to any", "STÄ": "STR", "TP": "HP", "Wie heißt dein Held?": "What is your hero's name?", "Werkzeuge": "Tools", "Werkzeug": "Tool", "GES": "DEX", "KON": "CON", "WEI": "WIS", "Winzig": "Tiny", "Klein": "Small", "Mittel": "Medium", "Groß": "Large",
  "Einfache Waffen": "Simple weapons", "Kriegswaffen": "Martial weapons", "Leichte Rüstung": "Light armor", "Mittelschwere Rüstung": "Medium armor",
  "Schwere Rüstung": "Heavy armor", "Schilde": "Shields", "oder": "or", "und": "and",
  "Gemeinsprache": "Common", "Ein Spieler": "A player",
  "Art": "Type", "Rüstungsklasse": "Armor class", "Stärke nötig": "Strength required", "Heimlichkeit": "Stealth", "Nachteil": "Disadvantage",
  "Schaden": "Damage", "Reichweite": "Range", "Gewicht": "Weight", "Eigenschaften": "Properties", "Details": "Details",
  "GES-Mod.": "DEX mod.", "Schild": "Shield", "Einfache Nahkampfwaffe": "Simple melee weapon", "Einfache Fernkampfwaffe": "Simple ranged weapon",
  "Kriegswaffe (Nahkampf)": "Martial weapon (melee)", "Kriegswaffe (Fernkampf)": "Martial weapon (ranged)", "Handwerkszeug": "Artisan's tools",
  "Musikinstrument": "Musical instrument", "Spielset": "Gaming set", "Trank": "Potion", "Schriftrolle": "Scroll", "Merkmale ": "Features ", "Fliegen": "Fly", "Schwimmen": "Swim", "Klettern": "Climb", "Graben": "Burrow"
};

/** Begriffe aus den Regel-Tabellen (deutsches Label → englischer Name). */
function tableTerms() {
  const tc = (s) => String(s).replace(/(^|\s|\()\S/g, (m) => m.toUpperCase());
  const out = {};
  for (const [n, v] of Object.entries(SKILLS)) out[v.label] = tc(n);
  for (const [n, v] of Object.entries(TOOLS)) out[v.label] = tc(n);
  for (const [n, v] of Object.entries(LANGUAGES)) out[v.label] ??= tc(n);
  const ABIL_EN = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  for (const [k, v] of Object.entries(ABILITY_LABEL)) out[v] = ABIL_EN[k];
  const SCHOOL_EN = { A: "Abjuration", C: "Conjuration", D: "Divination", E: "Enchantment", V: "Evocation", I: "Illusion", N: "Necromancy", T: "Transmutation" };
  for (const [k, v] of Object.entries(SCHOOL_LABEL)) out[v] = SCHOOL_EN[k];
  for (const [k, v] of Object.entries(DAMAGE_LABEL)) out[v] = tc(k);
  const SIZE_EN = { T: "Tiny", S: "Small", M: "Medium", L: "Large", H: "Huge", G: "Gargantuan" };
  for (const [k, v] of Object.entries(SIZE_LABEL)) out[v] = SIZE_EN[k];
  const ARM = { lgt: "Light armor", med: "Medium armor", hvy: "Heavy armor", shl: "Shields" };
  for (const [k, v] of Object.entries(ARMOR_LABEL)) out[v] = ARM[k];
  const WEP = { sim: "Simple weapons", mar: "Martial weapons" };
  for (const [k, v] of Object.entries(WEAPON_LABEL)) out[v] = WEP[k];
  const FC = { O: "Origin", G: "General", FS: "Fighting style", EB: "Epic boon", D: "Dragonmark", DG: "Dark gift" };
  for (const [k, v] of Object.entries(FEAT_CATEGORY)) out[v] = FC[k] ?? v;
  const EQ = { weaponSimple: "Simple weapon", weaponSimpleMelee: "Simple melee weapon", weaponSimpleRanged: "Simple ranged weapon", weaponMartial: "Martial weapon", weaponMartialMelee: "Martial melee weapon", weaponMartialRanged: "Martial ranged weapon", instrumentMusical: "Musical instrument", toolArtisan: "Artisan's tools", setGaming: "Gaming set", focusSpellcastingArcane: "Arcane focus", focusSpellcastingDruidic: "Druidic focus", focusSpellcastingHoly: "Holy symbol" };
  for (const [k, v] of Object.entries(EQUIPMENT_TYPE_LABEL)) out[v] = EQ[k];
  return out;
}

/* -------------------------------------------- */
/*  Übersetzen                                  */
/* -------------------------------------------- */

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let compiled = null;

function compile() {
  const phrases = { ...tableTerms(), ...PHRASES };
  const keys = Object.keys(phrases).filter((k) => k.trim()).sort((a, b) => b.length - a.length);
  const B = "(?<![\\p{L}\\p{N}])";
  const A = "(?![\\p{L}\\p{N}])";
  const phraseRe = new RegExp(`${B}(?:${keys.map(escRe).join("|")})${A}`, "gu");
  const longKeys = keys.filter((k) => k.length > 24);
  const longRe = new RegExp(`${B}(?:${longKeys.map(escRe).join("|")})${A}`, "gu");
  const patterns = PATTERNS.map(([de, en]) => {
    // {n} = Zahl, {x} = beliebiger Text (am Ende: bis zum Textende)
    const tokens = de.split(/(\{[xn]\})/);
    let src = "";
    tokens.forEach((t, i) => {
      if (t === "{n}") src += "(\\d+)";
      else if (t === "{x}") src += i === tokens.length - 2 && tokens[tokens.length - 1] === "" ? "(.+)" : "(.+?)";
      else src += escRe(t);
    });
    const n = tokens.filter((t) => t === "{x}" || t === "{n}").length;
    return { re: new RegExp(`${B}${src}`, "gu"), en, n };
  });
  compiled = { phrases, phraseRe, longRe, patterns };
}

/** Text ins Englische übersetzen (Deutsch bleibt unverändert). */
export function tr(text, lang = getLang()) {
  if (lang !== "en" || text == null) return text;
  if (!compiled) compile();
  let s = String(text);
  if (!/[A-Za-zÄÖÜäöüß]/.test(s)) return s;
  // Ganzer Text ist ein bekannter Satz → direkt übersetzen (vor den Mustern wie „{x} wählen“)
  const core = s.trim();
  if (compiled.phrases[core]) return s.replace(core, compiled.phrases[core]);
  // Ganze Sätze zuerst, damit Teile davon nicht vorher einzeln ersetzt werden
  s = s.replace(compiled.longRe, (m) => compiled.phrases[m] ?? m);
  // Ganze Sätze mit Platzhaltern (Platzhalter selbst werden mitübersetzt)
  for (const p of compiled.patterns) {
    s = s.replace(p.re, (...m) => {
      const groups = m.slice(1, 1 + p.n);
      let i = 0;
      return p.en.replace(/\{[xn]\}/g, () => trPhrases(groups[i++] ?? ""));
    });
  }
  return trPhrases(s);
}

function trPhrases(s) {
  return String(s).replace(compiled.phraseRe, (m) => compiled.phrases[m] ?? m);
}

/** Alle Texte und Hinweise in einem Element übersetzen. Bereiche mit data-no-tr bleiben unverändert. */
export function translateDom(root, lang = getLang()) {
  if (lang !== "en" || !root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest("[data-no-tr], .cc-entries, .cc-fluff, .cc-pop-body, script, style, pre") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const v = n.nodeValue;
    if (!v || !v.trim()) continue;
    const t = tr(v, lang);
    if (t !== v) n.nodeValue = t;
  }
  for (const el of root.querySelectorAll("[title], [placeholder], [aria-label]")) {
    for (const a of ["title", "placeholder", "aria-label"]) {
      const v = el.getAttribute(a);
      if (v) { const t = tr(v, lang); if (t !== v) el.setAttribute(a, t); }
    }
  }
}

/* -------------------------------------------- */
/*  Hilfen für Hinweise, Dialoge und Knöpfe     */
/* -------------------------------------------- */

export const notify = {
  info: (m, o) => ui.notifications?.info(tr(m), o),
  warn: (m, o) => ui.notifications?.warn(tr(m), o),
  error: (m, o) => ui.notifications?.error(tr(m), o)
};

/** DialogV2.confirm mit übersetzten Texten. */
export function confirmDialog(opts) {
  const o = foundry.utils.deepClone(opts);
  if (o.window?.title) o.window.title = tr(o.window.title);
  if (o.content) o.content = tr(o.content);
  if (o.yes?.label) o.yes.label = tr(o.yes.label);
  if (o.no?.label) o.no.label = tr(o.no.label);
  return foundry.applications.api.DialogV2.confirm(o);
}

export async function cycleLang() {
  const order = ["auto", "de", "en"];
  const cur = game.settings.get(ID, "uiLang") ?? "auto";
  await game.settings.set(ID, "uiLang", order[(order.indexOf(cur) + 1) % order.length]);
}

export function langButton(extraClass = "ghost small") {
  const v = (() => { try { return game.settings.get(ID, "uiLang"); } catch (e) { return "auto"; } })() ?? "auto";
  const label = { auto: "Sprache: automatisch", de: "Sprache: Deutsch", en: "Sprache: English" }[v] ?? "Sprache: automatisch";
  return `<button type="button" class="cc-btn ${extraClass} cc-lang-toggle" data-action="lang" title="Zwischen automatisch, Deutsch und Englisch wechseln"><i class="fa-solid fa-language"></i> ${label}</button>`;
}
