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
  return actor?.documentName === "Actor" && actor.type === "character" && actor.isOwner && (game.user.isGM || getConfig().allowLevelUp);
}

function levelUp(actor, opts = {}) {
  if (!canLevelUp(actor)) return notify.warn("Du darfst diesen Charakter nicht aufsteigen lassen.");
  try { return CharacterCreator.levelUp(actor, opts); }
  catch (e) { console.error(`${ID} |`, e); notify.error(`Charaktercreator: ${e.message}`, { permanent: true }); }
}

/** Neu aufbauen: SL immer; Spieler bei eigenen Platzhaltern ohne Klasse – mit Klasse nur, wenn der SL es erlaubt. */
function canRebuild(actor) {
  if (actor?.documentName !== "Actor" || actor.type !== "character" || !actor.isOwner) return false;
  if (game.user.isGM) return true;
  const cfg = getConfig();
  if (!cfg.allowPlayers) return false;
  return cfg.allowRebuild || !actor.items.some((i) => i.type === "class");
}

/** Eintrag im Menü zeigen: SL immer; Spieler bei eigenen Charakteren, wenn der Creator für Spieler freigegeben ist. */
function showRebuild(actor) {
  if (actor?.documentName !== "Actor" || actor.type !== "character" || !actor.isOwner) return false;
  return game.user.isGM || !!getConfig().allowPlayers;
}

function rebuild(actor) {
  if (!canRebuild(actor)) {
    if (showRebuild(actor)) return notify.warn("Dieser Charakter hat schon eine Klasse. Dein Spielleiter muss in den Creator-Einstellungen (Reiter Regeln) „Spieler dürfen auch Charaktere mit Klasse neu aufbauen“ erlauben.", { permanent: true });
    return notify.warn("Du darfst diesen Charakter nicht neu aufbauen.");
  }
  try { return CharacterCreator.rebuild(actor); }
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

// Mit Advancements: dnd5e baut einen AdvancementManager für die Stufenänderung und öffnet ihn.
// Wir markieren ihn schon beim Bauen (forLevelChange) und öffnen beim Rendern stattdessen unseren Aufstieg.
function redirectTarget(manager) {
  try {
    if (manager?._ascandirRedirect) return manager._ascandirRedirect;
    const actor = manager?.actor;
    if (!actor || !shouldReplace(actor)) return null;
    const steps = manager.steps ?? [];
    if (!steps.length || steps.some((st) => st.type !== "forward")) return null;
    const last = steps[steps.length - 1];
    const real = last?.class?.item?.id ? actor.items.get(last.class.item.id) : null;
    if (!real || real.type !== "class" || !(Number(last.class.level) > Number(real.system.levels))) return null;
    return { actor, classId: real.id };
  } catch (e) { console.warn(`${ID} | Stufenaufstieg-Umleitung`, e); return null; }
}

function openInstead(manager, target) {
  if (manager._ascandirDone) return;
  manager._ascandirDone = true;
  console.log(`${ID} | Stufenaufstieg aus dem Bogen → Ascandir-Aufstieg`, target.actor.name);
  setTimeout(() => levelUp(target.actor, { classItemId: target.classId }), 0);
}

Hooks.once("ready", () => {
  const AM = globalThis.dnd5e?.applications?.advancement?.AdvancementManager;
  if (!AM) return console.warn(`${ID} | dnd5e AdvancementManager nicht gefunden – Umleitung des Stufenaufstiegs nicht möglich.`);
  const origFor = AM.forLevelChange;
  AM.forLevelChange = function (actor, classId, levelDelta, options = {}) {
    const manager = origFor.call(this, actor, classId, levelDelta, options);
    try {
      const cls = actor?.items?.get(classId);
      if (levelDelta > 0 && cls?.type === "class" && shouldReplace(actor)) manager._ascandirRedirect = { actor, classId };
    } catch (e) { console.warn(`${ID} |`, e); }
    return manager;
  };
  const origRender = AM.prototype.render;
  AM.prototype.render = function (...args) {
    const target = redirectTarget(this);
    if (target) { openInstead(this, target); return this; }
    return origRender.apply(this, args);
  };
});

// Fremde „Stufenaufstieg“-Knöpfe im Kopf des Charakterbogens (z. B. von anderen Modulen neben den Erfahrungspunkten)
// abfangen: Klick in der Capture-Phase → unser Aufstieg statt des fremden Dialogs.
const LEVEL_BTN_RE = /level[-_ ]?up|levelup|stufenaufstieg|aufsteigen|advance/i;
function isForeignLevelButton(btn, sheetEl) {
  if (!btn || btn.closest(".ascandir-cc")) return false;
  if (!btn.closest(".sheet-header, header.sheet-header, .window-content > header, .sheet-header-buttons, .xp-label, .header-details") && !btn.closest("[class*='xp']")) return false;
  const action = btn.dataset?.action ?? "";
  if (/^(rest|toggleInspiration|ascandirLevelUp)$/.test(action)) return false;
  const text = [action, btn.className, btn.dataset?.tooltip, btn.getAttribute?.("aria-label"), btn.title, btn.querySelector("i")?.className].filter(Boolean).join(" ");
  if (LEVEL_BTN_RE.test(text)) return true;
  // Pfeil-nach-oben-Symbol direkt bei den Erfahrungspunkten
  const icon = btn.querySelector("i")?.className ?? btn.className ?? "";
  return /(circle-up|arrow-up|angles-up|circle-arrow-up|level-up)/.test(icon) && !!btn.closest("div")?.parentElement?.querySelector?.(".xp-label, .xp-bar");
}

document.addEventListener("click", (ev) => {
  try {
    const btn = ev.target?.closest?.("button, a, [data-action]");
    if (!btn) return;
    const sheetEl = btn.closest(".application.sheet.actor, .app.sheet.actor, .dnd5e2.sheet.actor, .sheet.actor");
    if (!sheetEl) return;
    const appId = sheetEl.id;
    const app = foundry.applications?.instances?.get?.(appId) ?? Object.values(ui.windows ?? {}).find((w) => w.element?.[0]?.id === appId || w.id === appId);
    const actor = app?.actor ?? app?.document;
    if (!actor || !shouldReplace(actor)) return;
    if (!isForeignLevelButton(btn, sheetEl)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const classes = actor.items.filter((i) => i.type === "class");
    console.log(`${ID} | Fremder Aufstiegs-Knopf abgefangen → Ascandir-Aufstieg`, btn);
    levelUp(actor, classes.length === 1 ? { classItemId: classes[0].id } : {});
  } catch (e) { console.warn(`${ID} | Aufstiegs-Knopf`, e); }
}, true);

// Zusätzliche Absicherung über den dnd5e-Hook (falls ein anderes Modul render ersetzt)
Hooks.on("dnd5e.preAdvancementManagerRender", (manager) => {
  const target = redirectTarget(manager);
  if (!target) return;
  openInstead(manager, target);
  return false;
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
  game.modules.get(ID).api = { open, levelUp, rebuild, openSettings };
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
  if (showRebuild(actor) && !controls.some((c) => c.action === "ascandirRebuild")) {
    if (app.options?.actions && !app.options.actions.ascandirRebuild) app.options.actions.ascandirRebuild = () => rebuild(actor);
    controls.push({ action: "ascandirRebuild", icon: "fa-solid fa-user-pen", label: tr("Charakter anpassen (Grundlagen)"), onClick: () => rebuild(actor) });
  }
  if (!canLevelUp(actor)) return;
  if (controls.some((c) => c.action === "ascandirLevelUp")) return;
  if (app.options?.actions && !app.options.actions.ascandirLevelUp) app.options.actions.ascandirLevelUp = () => levelUp(actor);
  controls.push({ action: "ascandirLevelUp", icon: "fa-solid fa-arrow-up-right-dots", label: tr("Stufenaufstieg"), onClick: () => levelUp(actor) });
});

/** Rechtsklick in der Akteursliste. */
Hooks.on("getActorContextOptions", (app, options) => {
  const actorOf = (li) => game.actors.get((li instanceof HTMLElement ? li : li[0])?.dataset?.entryId);
  options.push({
    name: tr("Charakter anpassen (Grundlagen)"),
    icon: '<i class="fa-solid fa-user-pen"></i>',
    condition: (li) => showRebuild(actorOf(li)),
    callback: (li) => rebuild(actorOf(li))
  });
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
    } },
    // Einrichten direkt (nur SL) – unabhängig davon, wie der Manager Einstellungsmenüs findet
    { name: "setup", title: tr("Charaktercreator einrichten"), icon: "fa-solid fa-sliders", gm: true, onClick: () => openSettings() }
  ], { hideMenus: true });
});

function openSettings() {
  if (!game.user.isGM) return notify.warn("Nur der Spielleiter kann den Charaktercreator einrichten.");
  try {
    const p = new CreatorSettings().render({ force: true });
    p?.catch?.((e) => { console.error(`${ID} |`, e); notify.error(`Charaktercreator: ${e.message}`, { permanent: true }); });
  } catch (e) { console.error(`${ID} |`, e); notify.error(`Charaktercreator: ${e.message}`, { permanent: true }); }
}
