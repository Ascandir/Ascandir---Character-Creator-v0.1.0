/**
 * Ascandir - DnD5e Character Creator
 * Schritt-für-Schritt-Charaktererstellung für dnd5e mit Inhalten von 5e.tools und aus Kompendien.
 */
import { tr, translateDom, notify, confirmDialog, cycleLang, langButton } from "./i18n.js";
import { ID, getConfig } from "./config.js";
import { registerSettings, CreatorSettings } from "./settings.js";
import { CharacterCreator } from "./app/creator.js";
import { onSocket } from "./build.js";

const canUse = () => game.user.isGM || getConfig().allowPlayers;

function canLevelUp(actor) {
  return actor instanceof Actor && actor.type === "character" && actor.isOwner && (game.user.isGM || getConfig().allowLevelUp);
}

function levelUp(actor) {
  if (!canLevelUp(actor)) return notify.warn("Du darfst diesen Charakter nicht aufsteigen lassen.");
  try { return CharacterCreator.levelUp(actor); }
  catch (e) { console.error(`${ID} |`, e); notify.error(`Charaktercreator: ${e.message}`, { permanent: true }); }
}

function open() {
  if (!canUse()) return notify.warn("Der Spielleiter hat den Charaktercreator für Spieler deaktiviert.");
  try { return CharacterCreator.open(); }
  catch (e) { console.error(`${ID} |`, e); notify.error(`Charaktercreator: ${e.message}`, { permanent: true }); }
}

Hooks.once("init", () => {
  registerSettings();
});

Hooks.once("ready", () => {
  game.modules.get(ID).api = { open, levelUp, openSettings: () => new CreatorSettings().render({ force: true }) };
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
  btn.innerHTML = `<i class="fa-solid fa-hat-wizard"></i> ${tr("Charakter erstellen")}`;
  btn.addEventListener("click", (ev) => { ev.preventDefault(); open(); });
  const target = root.querySelector(".header-actions") ?? root.querySelector(".directory-header") ?? root;
  target.append(btn);
});

/** Charakterbogen (ApplicationV2): Eintrag „Stufenaufstieg“ im ⋮-Menü. */
Hooks.on("getHeaderControlsApplicationV2", (app, controls) => {
  const actor = app.document ?? app.actor;
  if (!canLevelUp(actor)) return;
  if (controls.some((c) => c.action === "ascandirLevelUp")) return;
  if (app.options?.actions && !app.options.actions.ascandirLevelUp) app.options.actions.ascandirLevelUp = () => levelUp(actor);
  controls.push({ action: "ascandirLevelUp", icon: "fa-solid fa-arrow-up-right-dots", label: tr("Stufenaufstieg"), onClick: () => levelUp(actor) });
});

/** Rechtsklick in der Akteursliste. */
Hooks.on("getActorContextOptions", (app, options) => {
  options.push({
    name: tr("Stufenaufstieg"),
    icon: '<i class="fa-solid fa-arrow-up-right-dots"></i>',
    condition: (li) => canLevelUp(game.actors.get((li instanceof HTMLElement ? li : li[0])?.dataset?.entryId)),
    callback: (li) => levelUp(game.actors.get((li instanceof HTMLElement ? li : li[0])?.dataset?.entryId))
  });
});

/** Ascandir Manager: Knöpfe registrieren. */
Hooks.on("ascandirManager.register", (manager) => {
  manager.registerTools(ID, [
    { name: "open", title: tr("Charakter erstellen"), icon: "fa-solid fa-hat-wizard", onClick: () => open() },
    { name: "levelup", title: tr("Stufenaufstieg (gewählter Token oder eigener Charakter)"), icon: "fa-solid fa-arrow-up-right-dots", onClick: () => {
      const actor = canvas?.tokens?.controlled?.[0]?.actor ?? game.user.character;
      if (!actor) return notify.warn("Wähle einen Token aus oder weise dir einen Charakter zu.");
      levelUp(actor);
    } }
  ]);
});
