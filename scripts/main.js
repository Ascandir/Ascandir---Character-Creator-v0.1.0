/**
 * Ascandir - DnD5e Character Creator
 * Schritt-für-Schritt-Charaktererstellung für dnd5e mit Inhalten von 5e.tools und aus Kompendien.
 */
import { ID, getConfig } from "./config.js";
import { registerSettings, CreatorSettings } from "./settings.js";
import { CharacterCreator } from "./app/creator.js";
import { onSocket } from "./build.js";

const canUse = () => game.user.isGM || getConfig().allowPlayers;

function open() {
  if (!canUse()) return ui.notifications.warn("Der Spielleiter hat den Charaktercreator für Spieler deaktiviert.");
  return CharacterCreator.open();
}

Hooks.once("init", () => {
  registerSettings();
});

Hooks.once("ready", () => {
  game.modules.get(ID).api = { open, openSettings: () => new CreatorSettings().render({ force: true }) };
  game.socket.on(`module.${ID}`, onSocket);
  if (!game.user.isGM && getConfig().autoOpen && getConfig().allowPlayers && !game.user.character) setTimeout(open, 1500);
  console.log(`${ID} | v${game.modules.get(ID)?.version} bereit`);
});

/** Knopf „Charakter erstellen“ über der Akteursliste. */
Hooks.on("renderActorDirectory", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || !canUse() || root.querySelector(".ascandir-cc-open")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ascandir-cc-open";
  btn.innerHTML = `<i class="fa-solid fa-hat-wizard"></i> Charakter erstellen`;
  btn.addEventListener("click", (ev) => { ev.preventDefault(); open(); });
  const target = root.querySelector(".header-actions") ?? root.querySelector(".directory-header") ?? root;
  target.append(btn);
});

/** Ascandir Manager: Knöpfe registrieren. */
Hooks.on("ascandirManager.register", (manager) => {
  manager.registerTools(ID, [
    { name: "open", title: "Charakter erstellen", icon: "fa-solid fa-hat-wizard", onClick: () => open() },
    { name: "settings", title: "Charaktercreator einrichten", icon: "fa-solid fa-sliders", gm: true, onClick: () => new CreatorSettings().render({ force: true }) }
  ]);
});
