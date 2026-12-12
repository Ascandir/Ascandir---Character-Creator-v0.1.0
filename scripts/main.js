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

function levelUp(actor, opts = {}) {
  if (!canLevelUp(actor)) return notify.warn("Du darfst diesen Charakter nicht aufsteigen lassen.");
  try { return CharacterCreator.levelUp(actor, opts); }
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

/* -------------------------------------------- */
/*  Stufenaufstieg im dnd5e-Bogen umleiten       */
/* -------------------------------------------- */

const shouldReplace = (actor) => getConfig().replaceSheetLevelUp && canLevelUp(actor);

// Mit Advancements: dnd5e öffnet den AdvancementManager → stattdessen unseren Aufstieg öffnen.
Hooks.on("dnd5e.preAdvancementManagerRender", (manager) => {
  try {
    if (manager._ascandirChecked) return;
    manager._ascandirChecked = true;
    const actor = manager.actor;
    if (!actor || !shouldReplace(actor)) return;
    const steps = manager.steps ?? [];
    if (!steps.length || steps.some((st) => st.type !== "forward")) return;
    const last = steps[steps.length - 1];
    const clsId = last?.class?.item?.id;
    const real = clsId ? actor.items.get(clsId) : null;
    if (!real || real.type !== "class") return; // neue Klasse per Drag & Drop o. ä. → normal weiter
    if (!(Number(last.class.level) > Number(real.system.levels))) return;
    setTimeout(() => { manager.close?.().catch?.(() => {}); levelUp(actor, { classItemId: real.id }); }, 0);
    return false;
  } catch (e) { console.warn(`${ID} | Stufenaufstieg-Umleitung`, e); }
});

// Ohne Advancements (dnd5e-Einstellung „Advancements deaktivieren“): direkte Stufenänderung abfangen.
Hooks.on("preUpdateItem", (item, change, options, userId) => {
  if (userId !== game.user.id || options.ascandirLevelUp || item.type !== "class") return;
  const lv = foundry.utils.getProperty(change, "system.levels");
  const actor = item.actor;
  if (lv == null || !actor || !(Number(lv) > Number(item.system.levels)) || !shouldReplace(actor)) return;
  let disabled = false;
  try { disabled = game.settings.get("dnd5e", "disableAdvancements"); } catch (e) { /* egal */ }
  if (!disabled || options.isAdvancement || options.dnd5e) return;
  setTimeout(() => levelUp(actor, { classItemId: item.id }), 0);
  return false;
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
