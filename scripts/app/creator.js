/**
 * Das Charaktererstellungs-Fenster.
 */
import { tr, translateDom, notify, confirmDialog, cycleLang, langButton } from "../i18n.js";
import { ID, getConfig } from "../config.js";
import { getFiveTools } from "../data/loader.js";
import { Catalog, SHOP_CATEGORIES, SUBTYPE_LABEL, SUBTYPE_ORDER, itemSubtypePack, shopCategory, dedupeByName } from "../data/content.js";
import { loadPackEntries } from "../data/packs.js";
import { renderEntries, esc, stripTags, excerpt } from "../render.js";
import {
  ABILITIES, ABILITY_LABEL, ABILITY_SHORT, POINT_BUY_COST, STANDARD_ARRAY, mod, signed, profBonus, SKILL_BY_KEY,
  SIZE_LABEL, DAMAGE_LABEL, EQUIPMENT_TYPE_LABEL, formatCp, FEAT_CATEGORY, featPrereqProblems, SCHOOL_LABEL
} from "../rules.js";
import { chosenEquipment, newState, clearChoices, baseScores, pointBuySpent, ensureRules, derive, spellBlocks, spellProblems, valueLabel } from "../state.js";
import { chips, choiceHead, abilityChoice, sourceFilterBar, entityCard, sourceBadge, spellMeta, featCategoryLabel, abilityGrid } from "./widgets.js";
import { resetActor, rebuildCharacter, buildCharacter, applyLevelUp } from "../build.js";
import { applyTheme } from "../settings.js";
import { readActor, deriveLevelUp, mcRequirementProblem } from "../levelup.js";

const { ApplicationV2 } = foundry.applications.api;
const lc = (s) => String(s ?? "").toLowerCase();

export const STEPS = [
  { id: "name", label: "Name & Bild", icon: "fa-signature", hint: "Wie heißt dein Held?" },
  { id: "race", label: "Rasse / Spezies", icon: "fa-people-group", hint: "Deine Herkunft" },
  { id: "background", label: "Hintergrund", icon: "fa-scroll", hint: "Was hast du früher gemacht?" },
  { id: "stats", label: "Attribute", icon: "fa-dice-d20", hint: "Stärke, Geschick & Co." },
  { id: "class", label: "Klasse", icon: "fa-shield-halved", hint: "Dein Beruf als Abenteurer" },
  { id: "feats", label: "Talente", icon: "fa-star", hint: "Bonustalent auf Stufe 1" },
  { id: "spells", label: "Zauber", icon: "fa-wand-sparkles", hint: "Deine Magie" },
  { id: "shop", label: "Ausrüstung", icon: "fa-store", hint: "Einkaufen" },
  { id: "summary", label: "Zusammenfassung", icon: "fa-clipboard-check", hint: "Alles prüfen" }
];

export const LU_STEPS = [
  { id: "lu-class", label: "Klasse wählen", icon: "fa-shield-halved", hint: "Weiter oder neue Klasse" },
  { id: "lu-hp", label: "Trefferpunkte", icon: "fa-heart", hint: "Wie viel Leben dazukommt" },
  { id: "lu-features", label: "Neue Fähigkeiten", icon: "fa-star", hint: "Was du jetzt lernst" },
  { id: "spells", label: "Zauber", icon: "fa-wand-sparkles", hint: "Neue Magie" },
  { id: "lu-summary", label: "Zusammenfassung", icon: "fa-clipboard-check", hint: "Aufstieg prüfen" }
];
const ALL_STEPS = [...STEPS, ...LU_STEPS];

export class CharacterCreator extends ApplicationV2 {
  static #instance = null;

  static #levelUps = new Map();

  /** Stufenaufstieg für einen Charakter öffnen. */
  static levelUp(actor, { classItemId = null } = {}) {
    let app = this.#levelUps.get(actor.id);
    if (!app) {
      app = new CharacterCreator({ id: `ascandir-levelup-${actor.id}`, window: { title: `Stufenaufstieg: ${actor.name}`, icon: "fa-solid fa-arrow-up-right-dots" } }, { mode: "levelup", actor });
      this.#levelUps.set(actor.id, app);
    }
    if (classItemId) app.preselectClass = classItemId;
    CharacterCreator.#show(app);
    return app;
  }

  /** Fenster öffnen bzw. nach vorne holen – nach vorne erst, wenn es wirklich im DOM ist (sonst Fehler „reading 'style'“). */
  static #show(app) {
    if (app.rendered && app.element) { try { app.bringToFront?.(); } catch (e) { /* egal */ } return; }
    app.render({ force: true }).catch((e) => reportError(e));
  }

  static #rebuilds = new Map();

  /** Der SL hat die Einstellungen geändert: alle Creator-Fenster laden Regeln und Quellen neu. */
  static onConfigChanged() {
    const apps = [this.#instance, ...this.#levelUps.values(), ...this.#rebuilds.values()].filter(Boolean);
    for (const app of apps) app.#reloadConfig();
  }

  #reloadConfig() {
    this._loadGen = (this._loadGen ?? 0) + 1;
    this.cfg = getConfig();
    this.catalog = null;
    this.ft = null;
    this.loading = null;
    if (this.rendered) {
      notify.info("Der Spielleiter hat die Einstellungen des Charaktercreators geändert – die Inhalte werden neu geladen.");
      this.render().catch(() => {});
    }
  }

  /** Vorhandenen Akteur (z. B. Platzhalter) mit dem Creator neu aufbauen – Grundlagen ab Stufe 1. */
  static rebuild(actor) {
    let app = this.#rebuilds.get(actor.id);
    if (!app) {
      app = new CharacterCreator({ id: `ascandir-rebuild-${actor.id}`, window: { title: `Charakter anpassen: ${actor.name}`, icon: "fa-solid fa-user-pen" } }, { mode: "rebuild", actor });
      this.#rebuilds.set(actor.id, app);
    }
    CharacterCreator.#show(app);
    return app;
  }

  static forgetLevelUp(actorId) { this.#levelUps.delete(actorId); }

  static open() {
    this.#instance ??= new CharacterCreator();
    CharacterCreator.#show(this.#instance);
    return this.#instance;
  }

  static DEFAULT_OPTIONS = {
    id: "ascandir-character-creator",
    tag: "div",
    classes: ["ascandir-cc"],
    window: { title: "Charakter erstellen", icon: "ascandir-rune", resizable: true },
    position: { width: 1200, height: 820 },
    actions: {
      goto: CharacterCreator.#onGoto,
      next: CharacterCreator.#onNext,
      prev: CharacterCreator.#onPrev,
      toggleCard: CharacterCreator.#onToggleCard,
      select: CharacterCreator.#onSelect,
      pick: CharacterCreator.#onPick,
      abilityAlt: CharacterCreator.#onAbilityAlt,
      statMethod: CharacterCreator.#onStatMethod,
      pb: CharacterCreator.#onPointBuy,
      rollStats: CharacterCreator.#onRollStats,
      toggleSources: CharacterCreator.#onToggleSources,
      toggleSource: CharacterCreator.#onToggleSource,
      sourcesAll: CharacterCreator.#onSourcesAll,
      sourcesNone: CharacterCreator.#onSourcesNone,
      sourcesModern: CharacterCreator.#onSourcesModern,
      equipMode: CharacterCreator.#onEquipMode,
      equipRow: CharacterCreator.#onEquipRow,
      rollGold: CharacterCreator.#onRollGold,
      spell: CharacterCreator.#onSpell,
      prepare: CharacterCreator.#onPrepare,
      cart: CharacterCreator.#onCart,
      shopCat: CharacterCreator.#onShopCat,
      shopSub: CharacterCreator.#onShopSub,
      asiMode: CharacterCreator.#onAsiMode,
      asiPoint: CharacterCreator.#onAsiPoint,
      create: CharacterCreator.#onCreate,
      restart: CharacterCreator.#onRestart,
      pickImage: CharacterCreator.#onPickImage,
      reload: CharacterCreator.#onReload,
      spellTab: CharacterCreator.#onSpellTab,
      showMore: CharacterCreator.#onShowMore,
      luPick: CharacterCreator.#onLuPick,
      luHp: CharacterCreator.#onLuHp,
      theme: CharacterCreator.#onTheme,
      layout: CharacterCreator.#onLayout,
      spellSchool: CharacterCreator.#onSpellSchool,
      lang: CharacterCreator.#onLang,
      swap: CharacterCreator.#onSwap
    }
  };

  constructor(options = {}, { mode = "create", actor = null } = {}) {
    super(options);
    this.cfg = getConfig();
    this.mode = mode;
    this.actor = actor;
    this.lu = null;
    this.draftKey = mode === "create" ? "draft" : mode === "rebuild" ? `draft-${actor?.id}` : null;
    const draft = this.draftKey ? game.user.getFlag(ID, this.draftKey) : null;
    this.cstate = draft?.version === 1 ? foundry.utils.mergeObject(newState(this.#stateSettings()), draft.state, { inplace: false }) : newState(this.#stateSettings());
    if (mode === "rebuild" && !draft && actor) this.#prefillFromActor();
    this.step = mode === "levelup" ? "lu-class" : (draft?.step ?? "name");
    this.openCard = {};
    this.search = "";
    this.showSources = false;
    this.disabledSources = new Set(game.settings.get(ID, "playerSourceFilter") ?? []);
    this.shopCat = "all";
    this.shopSub = "all";
    this.spellTab = {};
    this.loading = null;
    this.catalog = null;
    this.ft = null;
    this.fluffCache = new Map();
    this.more = new Set();
  }

  /** Vorbelegen beim Neuaufbau: Name, Bild und – falls vorhanden – Stufe des Platzhalters. */
  #prefillFromActor() {
    const actor = this.actor;
    this.cstate.name = actor.name ?? "";
    if (actor.img && !/mystery-man|icons\/svg\//.test(actor.img)) this.cstate.img = actor.img;
    const lvl = Number(actor.system?.details?.level ?? 0);
    if (lvl > 0) this.cstate.startLevel = Math.min(lvl, this.cfg.maxLevel);
  }

  #stateSettings() {
    const m = this.cfg.methods;
    const first = ["pointbuy", "array", "roll", "manual"].find((k) => m[k]) ?? "manual";
    return { defaultLevel: Math.min(this.cfg.defaultLevel, this.cfg.maxLevel), firstMethod: first, rollFormula: this.cfg.rollFormula };
  }

  get settings() {
    return { bonusFeat: this.cfg.bonusFeat, pointBuy: this.cfg.pointBuy, abilityCap: this.cfg.abilityCap, hpMode: this.cfg.hpMode };
  }

  /* -------------------------------------------- */
  /*  Daten laden                                 */
  /* -------------------------------------------- */

  async #load() {
    const gen = this._loadGen = (this._loadGen ?? 0) + 1;
    const progress = (text, f) => { if (gen !== this._loadGen) return; this.loading = { text, f }; this.#updateLoading(); };
    try {
      let ft = null;
      if (this.cfg.use5et) ft = await getFiveTools(this.cfg, progress);
      const packEntries = this.cfg.packs.length ? await loadPackEntries(this.cfg.packs, { progress }) : [];
      let shopPack = [];
      if (["pack", "both"].includes(this.cfg.shopMode) && this.cfg.shopPacks.length) shopPack = await loadPackEntries(this.cfg.shopPacks, { progress, forShop: true });
      if (gen !== this._loadGen) return; // Einstellungen haben sich während des Ladens geändert
      this.ft = ft;
      this.catalog = new Catalog(ft, packEntries, { sources: new Set(this.cfg.sources), brewSources: ft?.db?.brewSources ?? new Set() });
      this.shopPackItems = shopPack.map((e) => ({ ...e, category: packShopCategory(e), subtype: itemSubtypePack(e) }));
      this.shop5et = ["5et", "both"].includes(this.cfg.shopMode) ? this.catalog.shopItems5et({ maxRarity: this.cfg.shopMaxRarity }) : [];
      this.loading = null;
    } catch (e) {
      console.error(e);
      this.loading = { error: e.message ?? String(e) };
    }
    this.#renderWhenReady();
  }

  /** Erst neu zeichnen, wenn das Fenster fertig aufgebaut ist (sonst kollidieren zwei Renders). */
  #renderWhenReady(tries = 0) {
    if (this.rendered && this.element) return this.render().catch((e) => reportError(e));
    if (tries < 100) setTimeout(() => this.#renderWhenReady(tries + 1), 50);
  }

  #updateLoading() {
    const el = this.element?.querySelector(".cc-loading");
    if (!el || !this.loading) return;
    const t = el.querySelector(".cc-loading-text");
    if (t) t.textContent = this.loading.text ?? "";
    const bar = el.querySelector(".cc-bar > div");
    if (bar) bar.style.width = `${Math.round((this.loading.f ?? 0) * 100)}%`;
  }

  /* -------------------------------------------- */
  /*  Rendern                                     */
  /* -------------------------------------------- */

  async _prepareContext(options) {
    try { return await this.#prepareContextInner(options); }
    catch (e) { console.error(`${ID} |`, e); return { fatal: e }; }
  }

  async #prepareContextInner() {
    if (!this.catalog && !this.loading) { this.loading = { text: "Starte …", f: 0 }; this.#load(); }
    if (!this.catalog) return { loading: this.loading };
    if (this.mode === "levelup") return this.#prepareLevelUp();
    await ensureRules(this.cstate, this.catalog);
    // Regeln für aufgeklappte Karten nachladen
    for (const uid of Object.values(this.openCard)) { const e = this.catalog.get(uid); if (e) await this.catalog.rules(e); }
    const clsOpen = this.catalog.get(this.openCard.class);
    if (clsOpen?.origin === "5et" && !this.fluffCache.has(clsOpen.uid)) this.fluffCache.set(clsOpen.uid, await this.ft.classFluff(clsOpen.raw));
    const scOpen = this.catalog.get(this.openCard.subclass);
    if (scOpen) await this.catalog.rules(scOpen);
    const d = derive(this.cstate, this.catalog, this.settings);
    d.blocks = spellBlocks(this.cstate, this.catalog, d);
    d.problems.push(...spellProblems(this.cstate, d));
    d.money = this.#money(d);
    this.d = d;
    return { d };
  }

  async #prepareLevelUp() {
    if (!this.lu) this.lu = await readActor(this.actor, this.catalog);
    if (this.preselectClass) {
      const c = this.lu.classes.find((x) => x.itemId === this.preselectClass);
      this.preselectClass = null;
      if (c?.ent && this.lu.target?.itemId !== c.itemId) { await this.#pickLuClass(c.ent.uid, c.itemId); this.step = "lu-hp"; }
    }
    await ensureRules(this.cstate, this.catalog);
    for (const uid of Object.values(this.openCard)) { const e = this.catalog.get(uid); if (e) await this.catalog.rules(e); }
    const clsOpen = this.catalog.get(this.openCard["lu-class"]);
    if (clsOpen?.origin === "5et" && !this.fluffCache.has(clsOpen.uid)) this.fluffCache.set(clsOpen.uid, await this.ft.classFluff(clsOpen.raw));
    const d = deriveLevelUp(this);
    d.blocks = spellBlocks(this.cstate, this.catalog, d);
    d.problems.push(...spellProblems(this.cstate, d));
    this.d = d;
    return { d };
  }

  get visibleSteps() {
    const d = this.d;
    if (this.mode === "levelup") return LU_STEPS.filter((s) => s.id !== "spells" || !d || d.blocks?.length > 0 || !!d.swap);
    return STEPS.filter((s) => {
      if (s.id === "feats") return this.cfg.bonusFeat;
      if (s.id === "spells") return !d || d.blocks?.length > 0;
      return true;
    });
  }

  get title() { return tr(super.title); }

  async _renderHTML(ctx, options) {
    const el = await this.#renderHTMLSafe(ctx, options);
    try { translateDom(el); } catch (e) { console.warn(`${ID} | i18n`, e); }
    return el;
  }

  async #renderHTMLSafe(ctx, options) {
    if (!ctx.fatal) {
      try { return await this.#renderHTMLInner(ctx, options); }
      catch (e) { console.error(`${ID} |`, e); ctx = { fatal: e }; }
    }
    const el = document.createElement("div");
    el.className = "cc-root";
    el.innerHTML = `<div class="cc-loading"><i class="fa-solid fa-triangle-exclamation"></i><h2>Da ist etwas schiefgelaufen</h2>
      <p>Bitte schick diesen Text an Claude:</p><pre class="cc-error">${esc(`${ctx.fatal?.name ?? "Error"}: ${ctx.fatal?.message ?? ctx.fatal}\n${String(ctx.fatal?.stack ?? "").split("\n").slice(1, 6).join("\n")}`)}</pre>
      <p class="cc-muted">Modulversion ${esc(game.modules.get(ID)?.version ?? "?")} · Foundry ${esc(game.version ?? "?")} · dnd5e ${esc(game.system?.version ?? "?")}</p></div>`;
    return el;
  }

  async #renderHTMLInner(ctx) {
    const el = document.createElement("div");
    el.className = "cc-root";
    if (ctx.loading) {
      if (ctx.loading.error) {
        el.innerHTML = `<div class="cc-loading"><i class="fa-solid fa-triangle-exclamation"></i><h2>Daten konnten nicht geladen werden</h2><p>${esc(ctx.loading.error)}</p>
          <p class="cc-muted">Prüfe die Internetverbindung oder frag deinen Spielleiter, ob die Datenquelle in den Einstellungen stimmt.</p>
          <button type="button" class="cc-btn primary" data-action="reload"><i class="fa-solid fa-rotate"></i> Erneut versuchen</button></div>`;
      } else {
        el.innerHTML = `<div class="cc-loading"><div class="cc-loading-emblem"><i class="ascandir-rune" aria-hidden="true"></i></div><h2>Die Bibliothek wird geöffnet …</h2>
          <p class="cc-loading-text">${esc(ctx.loading.text ?? "")}</p><div class="cc-bar"><div style="width:${Math.round((ctx.loading.f ?? 0) * 100)}%"></div></div></div>`;
      }
      return el;
    }
    const d = ctx.d;
    const steps = this.visibleSteps;
    if (!steps.some((s) => s.id === this.step)) this.step = steps[0].id;
    const idx = steps.findIndex((s) => s.id === this.step);
    const stepErrors = (id) => d.problems.filter((p) => p.step === id && p.severity === "error").length;
    const stepWarns = (id) => d.problems.filter((p) => p.step === id && p.severity === "warn").length;

    const rail = steps.map((s, i) => {
      const errs = stepErrors(s.id), warns = stepWarns(s.id);
      const visited = this.cstate.visited[s.id];
      const status = s.id === this.step ? "current" : !visited ? "todo" : errs ? "error" : warns ? "warn" : "done";
      return `<li class="cc-step ${status}" data-action="goto" data-step="${s.id}">
        <span class="cc-step-num">${status === "done" ? '<i class="fa-solid fa-check"></i>' : status === "error" ? "!" : i + 1}</span>
        <span class="cc-step-text"><span class="cc-step-label"><i class="fa-solid ${s.icon}"></i> ${esc(s.label)}</span><span class="cc-step-hint">${esc(s.hint)}</span></span></li>`;
    }).join("");

    const body = this.#renderStep(this.step, d);
    const missing = d.problems.filter((p) => p.step === this.step && p.severity === "error");
    const isLast = idx === steps.length - 1;
    const cur = ALL_STEPS.find((s) => s.id === this.step);
    const nextStep = steps[idx + 1];
    const finishBtn = this.mode === "levelup"
      ? `<button type="button" class="cc-btn primary big" data-action="create"><i class="fa-solid fa-arrow-up-right-dots"></i> Aufstieg abschließen</button>`
      : this.mode === "rebuild"
        ? `<button type="button" class="cc-btn primary big" data-action="create"><i class="fa-solid fa-user-pen"></i> Charakter übernehmen</button>`
        : `<button type="button" class="cc-btn primary big" data-action="create"><i class="fa-solid fa-feather-pointed"></i> Charakter erstellen</button>`;
    const nextBtn = isLast ? finishBtn
      : `<button type="button" class="cc-btn primary" data-action="next" ${missing.length ? "data-blocked=\"1\"" : ""}><span class="cc-next-label">Weiter${nextStep ? `: ${esc(nextStep.label)}` : ""}</span> <i class="fa-solid fa-arrow-right"></i></button>`;
    const prevBtn = `<button type="button" class="cc-btn" data-action="prev" ${idx === 0 && !(this.#layout() === "fokus" && (this.fkQ?.[this.step] ?? 0) > 0) ? "disabled" : ""}><i class="fa-solid fa-arrow-left"></i> Zurück</button>`;
    const tools = `<div class="cc-tools">
      ${this.#layoutButton()}
      ${this.#themeButton()}
      ${langButton("ghost small cc-theme-toggle")}
      ${this.mode === "levelup" ? "" : `<button type="button" class="cc-btn ghost small cc-restart" data-action="restart" title="Neu beginnen"><i class="fa-solid fa-arrow-rotate-left"></i> Neu beginnen</button>`}
    </div>`;
    const layout = this.#layout();
    el.classList.add(`cc-layout-${layout}`);

    if (layout === "fokus") {
      const segs = steps.map((s, i) => {
        const errs = stepErrors(s.id);
        const visited = this.cstate.visited[s.id];
        const status = s.id === this.step ? "current" : !visited ? "todo" : errs ? "error" : "done";
        return `<button type="button" class="cc-fk-seg ${status}" data-action="goto" data-step="${s.id}" title="${esc(s.label)}"><span class="cc-fk-bar"></span><span class="cc-fk-seglabel">${esc(s.label)}</span></button>`;
      }).join("");
      el.innerHTML = `
        <header class="cc-fk-top"><nav class="cc-fk-prog" aria-label="Fortschritt">${segs}</nav>${tools}</header>
        <section class="cc-main">
          <header class="cc-main-head"><span class="cc-kicker">${esc(cur?.label ?? "")}<span class="cc-fk-qcount"></span></span><h1 class="cc-fk-title">${esc(cur?.label ?? "")}</h1><p class="cc-fk-sub">${esc(cur?.hint ?? "")}</p></header>
          <div class="cc-scroll"><div class="cc-fk-inner">${body}</div></div>
        </section>
        <footer class="cc-nav cc-fk-foot">${prevBtn}<div class="cc-fk-summary">${this.#footSummary(d)}</div><div class="cc-nav-msg">${this.#navMsg(d)}</div>${nextBtn}</footer>`;
      return el;
    }

    // Folio: der Bogen links ist zugleich die Navigation
    el.innerHTML = `
      <aside class="cc-folio">${this.#renderFolio(d, steps, idx)}${tools}</aside>
      <section class="cc-main">
        <header class="cc-main-head"><span class="cc-kicker">Schritt ${idx + 1} von ${steps.length}</span><h1><i class="fa-solid ${cur?.icon}"></i> ${esc(cur?.label ?? "")}</h1></header>
        <div class="cc-scroll">${body}</div>
        <footer class="cc-nav">${prevBtn}<div class="cc-nav-msg">${this.#navMsg(d)}</div>${nextBtn}</footer>
      </section>`;
    return el;
  }

  /* ---------- Ansicht: Folio / Fokus ---------- */

  #layout() {
    try { return game.settings.get(ID, "layout") === "fokus" ? "fokus" : "folio"; } catch (e) { return "folio"; }
  }

  #layoutButton() {
    const l = this.#layout();
    return `<button type="button" class="cc-btn ghost small cc-theme-toggle cc-layout-toggle" data-action="layout" title="Zwischen Folio (Bogen links) und Fokus (eine Frage nach der anderen) wechseln"><i class="fa-solid ${l === "fokus" ? "fa-bullseye" : "fa-book-open"}"></i> ${l === "fokus" ? "Ansicht: Fokus" : "Ansicht: Folio"}</button>`;
  }

  static async #onLayout() {
    const next = this.#layout() === "fokus" ? "folio" : "fokus";
    await game.settings.set(ID, "layout", next);
    await this.render();
  }

  /** Kurzer Stand je Schritt für die Folio-Zeilen. */
  #rowSummary(id, d) {
    const s = this.cstate, c = this.catalog;
    switch (id) {
      case "name": return s.name || "";
      case "race": { const r = c.get(s.race.uid), sub = c.get(s.race.sub); return r ? `${r.name}${sub ? ` (${sub.displayName ?? sub.name})` : ""}` : ""; }
      case "background": return c.get(s.background.uid)?.name ?? "";
      case "stats": return ABILITIES.map((a) => d.final?.[a]).every((v) => v) ? ABILITIES.map((a) => d.final[a]).join(" · ") : "";
      case "class": { const k = c.get(s.cls.uid), sc = c.get(s.cls.sub); return k ? `${k.name}${sc ? ` – ${sc.name}` : ""} ${s.startLevel}` : ""; }
      case "feats": return (d.feats ?? []).filter((f) => f.key.startsWith("bonus")).map((f) => f.ent.name).join(", ");
      case "spells": { const n = Object.values(s.spells ?? {}).reduce((a, v) => a + (Array.isArray(v) ? v.length : Object.values(v ?? {}).flat().length), 0); return d.blocks?.length || d.casting ? (n ? `${n} gewählt` : "") : "–"; }
      case "shop": return s.cart?.length ? `${s.cart.reduce((a, x) => a + x.qty, 0)} Gegenstände` : d.money ? `${formatCp(d.money.remaining)} übrig` : "";
      case "summary": return "";
      case "lu-class": return this.lu?.target?.uid ? (c.get(this.lu.target.uid)?.name ?? "") : "";
      case "lu-hp": return this.lu?.hp?.value ? `+${this.lu.hp.value}` : "";
      default: return "";
    }
  }

  #renderFolio(d, steps, idx) {
    const s = this.cstate, c = this.catalog;
    const lu = this.mode === "levelup";
    const race = c.get(s.race.uid), bg = c.get(s.background.uid), cls = c.get(s.cls.uid);
    const img = lu ? (this.actor?.img || "icons/svg/mystery-man.svg") : (s.img || race?.img || "icons/svg/mystery-man.svg");
    const name = lu ? this.actor?.name : (s.name || "Namenloser Held");
    const sub = lu ? (this.lu?.classes ?? []).map((k) => `${k.name} ${k.level}`).join(" · ")
      : [race?.name, bg?.name, cls ? `${cls.name} ${s.startLevel}` : null].filter(Boolean).join(" · ") || "Noch nichts gewählt";
    const done = steps.filter((st) => this.cstate.visited[st.id] && !d.problems.some((p) => p.step === st.id && p.severity === "error")).length;
    const rows = steps.map((st, i) => {
      const errs = d.problems.filter((p) => p.step === st.id && p.severity === "error").length;
      const visited = this.cstate.visited[st.id];
      const current = st.id === this.step;
      const val = this.#rowSummary(st.id, d);
      const status = current ? (errs ? `<span class="cc-fo-open">${errs} offen</span>` : `<span class="cc-fo-here">hier</span>`)
        : !visited ? `<span class="cc-fo-todo">${val ? "" : "noch wählen"}</span>`
        : errs ? `<span class="cc-fo-open">${errs} offen</span>` : `<i class="fa-solid fa-check cc-fo-ok"></i>`;
      return `<button type="button" class="cc-fo-row ${current ? "current" : ""} ${!visited && !current ? "todo" : ""}" data-action="goto" data-step="${st.id}">
        <span class="cc-fo-label"><span class="cc-fo-num">${i + 1}</span>${esc(st.label)}</span><span class="cc-fo-val">${esc(val)}</span>${status}</button>`;
    }).join("");
    const skills = lu ? [] : [...(d.grants?.skill?.keys?.() ?? [])].map((k) => valueLabel("skill", k));
    const feats = lu ? [] : (d.feats ?? []).map((f) => f.ent?.name).filter(Boolean);
    const stat = (label, v) => `<div class="cc-fo-stat"><span>${esc(label)}</span><strong>${v}</strong></div>`;
    return `
      <div class="cc-fo-head">
        <div class="cc-fo-portrait"><img src="${esc(img)}" alt=""></div>
        <div class="cc-fo-id"><div class="cc-fo-name">${esc(name ?? "")}</div><div class="cc-fo-sub">${esc(sub)}</div></div>
      </div>
      <div class="cc-fo-progress"><span>Fortschritt</span><strong>${done} / ${steps.length}</strong><div class="cc-bar"><div style="width:${Math.round(done / steps.length * 100)}%"></div></div></div>
      ${lu ? "" : abilityGrid(d.final, { bonus: d.bonus })}
      <div class="cc-fo-rows">${rows}</div>
      ${skills.length || feats.length ? `<div class="cc-fo-extra">
        ${skills.length ? `<div class="cc-fo-group"><span class="cc-fo-cap">Fertigkeiten</span><div class="cc-fo-chips">${skills.map((x) => `<span>${esc(x)}</span>`).join("")}</div></div>` : ""}
        ${feats.length ? `<div class="cc-fo-group"><span class="cc-fo-cap">Talente</span><div class="cc-fo-chips">${feats.map((x) => `<span>${esc(x)}</span>`).join("")}</div></div>` : ""}
      </div>` : ""}
      <div class="cc-fo-stats">${lu ? "" : stat("Trefferpunkte", d.hp ? String(d.hp) : "–")}${stat("Übungsbonus", `+${lu ? profBonus((this.lu?.total ?? 0) + 1) : (d.prof ?? 2)}`)}${lu ? "" : stat("Geld", d.money ? formatCp(d.money.remaining) : "–")}</div>`;
  }

  /** Kurze Leiste unten in der Fokus-Ansicht. */
  #footSummary(d) {
    const s = this.cstate, c = this.catalog;
    if (this.mode === "levelup") return `<img src="${esc(this.actor?.img ?? "")}" alt=""><strong>${esc(this.actor?.name ?? "")}</strong>`;
    const race = c.get(s.race.uid), bg = c.get(s.background.uid), cls = c.get(s.cls.uid);
    const img = s.img || race?.img || "icons/svg/mystery-man.svg";
    const line = [race?.name, bg?.name, cls ? `${cls.name} ${s.startLevel}` : null].filter(Boolean).join(" · ");
    const top = ABILITIES.map((a) => [a, d.final?.[a] ?? 0]).sort((x, y) => y[1] - x[1]).slice(0, 2);
    return `<img src="${esc(img)}" alt=""><strong>${esc(s.name || "Namenloser Held")}</strong>${line ? `<span>${esc(line)}</span>` : ""}
      ${d.hp ? `<span>TP <b>${d.hp}</b></span>` : ""}${top.filter(([, v]) => v).length ? `<span>${top.filter(([, v]) => v).map(([a, v]) => `${ABILITY_SHORT[a]} <b>${v}</b>`).join(" · ")}</span>` : ""}`;
  }

  _replaceHTML(result, content) {
    const sameStep = this._lastStep === this.step;
    // Alle Scrollpositionen merken (Fensterinhalt selbst, Hauptbereich, Listen) – bei kleinen Fenstern scrollt oft der ganze Block
    const pathOf = (el) => { const p = []; while (el && el !== content) { p.unshift([...el.parentElement.children].indexOf(el)); el = el.parentElement; } return p.join("."); };
    const scrolled = [];
    if (sameStep) {
      for (const el of content.querySelectorAll("*")) if (el.scrollTop > 0 || el.scrollLeft > 0) scrolled.push({ path: pathOf(el), list: el.dataset.list ?? null, cls: el.className, top: el.scrollTop, left: el.scrollLeft });
    }
    const contentTop = content.scrollTop;
    const outer = content.closest(".window-content") ?? content.parentElement;
    const outerTop = outer && outer !== content ? outer.scrollTop : 0;
    const searchInputs = [...content.querySelectorAll("[data-search]")].filter((e) => e.tagName === "INPUT");
    const focusIdx = searchInputs.indexOf(document.activeElement);
    const caret = focusIdx >= 0 ? document.activeElement.selectionStart : null;
    content.replaceChildren(result);
    if (sameStep) {
      const findPath = (path) => { let el = content; for (const i of path.split(".").filter((x) => x !== "")) { el = el?.children?.[Number(i)]; if (!el) return null; } return el; };
      const targets = [];
      for (const sp of scrolled) {
        const el = (sp.list && content.querySelector(`[data-list="${CSS.escape(sp.list)}"]`)) || findPath(sp.path);
        if (el && (sp.list || el.className === sp.cls)) targets.push([el, sp.top, sp.left]);
      }
      if (contentTop) targets.push([content, contentTop, 0]);
      if (outer && outer !== content && outerTop) targets.push([outer, outerTop, 0]);
      const apply = () => { for (const [el, t, l] of targets) { if (el.scrollTop < t) el.scrollTop = t; if (l && el.scrollLeft < l) el.scrollLeft = l; } };
      apply();
      // Bilder (Klassen-/Rassenbilder) haben direkt nach dem Neuaufbau oft noch keine Höhe → Position nachziehen, bis sie geladen sind.
      if (targets.length) {
        let userMoved = false;
        const stop = () => { userMoved = true; };
        content.addEventListener("wheel", stop, { once: true, passive: true });
        content.addEventListener("pointerdown", stop, { once: true, passive: true });
        const again = () => { if (!userMoved) apply(); };
        requestAnimationFrame(again);
        for (const img of content.querySelectorAll("img")) if (!img.complete) img.addEventListener("load", again, { once: true });
        setTimeout(again, 150);
        setTimeout(again, 500);
      }
    }
    this._lastStep = this.step;
    if (focusIdx >= 0) {
      const s = [...content.querySelectorAll("[data-search]")].filter((e) => e.tagName === "INPUT")[focusIdx];
      if (s) { s.focus({ preventScroll: true }); if (caret != null) s.setSelectionRange(caret, caret); }
    }
  }

  #themeButton() {
    const t = game.settings.get(ID, "theme") ?? "auto";
    const [icon, label] = { auto: ["fa-circle-half-stroke", "Design: automatisch"], light: ["fa-sun", "Design: hell"], dark: ["fa-moon", "Design: dunkel"] }[t] ?? ["fa-circle-half-stroke", "Design: automatisch"];
    return `<button type="button" class="cc-btn ghost small cc-theme-toggle" data-action="theme" title="Zwischen automatisch, hell und dunkel wechseln"><i class="fa-solid ${icon}"></i> ${label}</button>`;
  }

  static async #onLang() {
    await cycleLang();
    await this.render({ window: { title: this.title } });
    try { this.window.title.textContent = this.title; } catch (e) { /* egal */ }
  }

  static async #onTheme() {
    const order = ["auto", "light", "dark"];
    const cur = game.settings.get(ID, "theme") ?? "auto";
    await game.settings.set(ID, "theme", order[(order.indexOf(cur) + 1) % order.length]);
    await this.render();
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    try { this.#onRenderInner(); } catch (e) { reportError(e); }
  }

  #onRenderInner() {
    const root = this.element;
    applyTheme(root);
    this.#applyFokusPaging(root);
    // Suche ohne Neuaufbau
    root.querySelectorAll("[data-search]").forEach((inp) => {
      inp.addEventListener("input", () => {
        this.search = inp.value;
        root.querySelectorAll("input[data-search]").forEach((o) => { if (o !== inp) o.value = inp.value; });
        this.#applySearch();
      });
    });
    this.#applySearch();
    // Eingaben
    root.querySelectorAll("[data-change]").forEach((el) => el.addEventListener("change", (ev) => this.#onChange(ev, el)));
    root.querySelectorAll("[data-spellsort]").forEach((el) => el.addEventListener("change", () => { (this.spellFilter ??= { school: "all", sort: "level" }).sort = el.value; this.render(); }));
    root.querySelectorAll("input[data-input]").forEach((el) => {
      el.addEventListener("input", (ev) => this.#onInput(ev, el));
      // Prüfungen und Seitenleiste nach kurzer Tipp-Pause aktualisieren (ohne das Fenster neu aufzubauen)
      el.addEventListener("input", () => { clearTimeout(this._liveT); this._liveT = setTimeout(() => this.#liveUpdate(), 300); });
    });
    // Verweise ({@feat …}) als Popup
    root.querySelectorAll(".cc-ref").forEach((a) => a.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); this.#showRef(a, ev); }));
  }

  #applySearch() {
    const q = lc(this.search).trim();
    this.element?.querySelectorAll(".cc-searchable [data-search]").forEach((el) => {
      if (el.tagName === "INPUT") return;
      // Auswahl-Blöcke ohne eigenes Suchfeld nicht filtern (außer bei Zaubern mit der Suchleiste oben)
      const block = el.closest(".cc-choice");
      if (block && !["spells", "feats"].includes(this.step) && !block.querySelector("input[data-search]")) { el.hidden = false; return; }
      el.hidden = !!q && !el.dataset.search.includes(q);
    });
  }

  #save() {
    if (!this.draftKey) return;
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => game.user.setFlag(ID, this.draftKey, { version: 1, step: this.step, state: this.cstate }).catch(() => {}), 600);
  }

  async #rerender() { this.#save(); await this.render(); }

  /* -------------------------------------------- */
  /*  Seitenleiste rechts                         */
  /* -------------------------------------------- */

  #renderMiniSheet(d) {
    if (this.mode === "levelup") return this.#renderLuSheet(d);
    const s = this.cstate;
    const c = this.catalog;
    const race = c.get(s.race.uid), sub = c.get(s.race.sub), bg = c.get(s.background.uid), cls = c.get(s.cls.uid), sc = c.get(s.cls.sub);
    const img = s.img || race?.img || "icons/svg/mystery-man.svg";
    const line = (icon, label, val) => `<div class="cc-ms-line"><i class="fa-solid ${icon}"></i><span>${esc(label)}</span><strong>${val ? esc(val) : '<em class="cc-muted">–</em>'}</strong></div>`;
    return `<div class="cc-ms">
      <div class="cc-ms-portrait"><img src="${esc(img)}" alt=""></div>
      <div class="cc-ms-name">${esc(s.name || "Namenloser Held")}</div>
      <div class="cc-ms-sub">Stufe ${s.startLevel}${cls ? ` · ${esc(cls.name)}` : ""}</div>
      ${abilityGrid(d.final, { bonus: d.bonus })}
      ${line("fa-people-group", "Rasse", race ? `${race.name}${sub ? ` (${sub.displayName})` : ""}` : "")}
      ${line("fa-scroll", "Hintergrund", bg?.name)}
      ${line("fa-shield-halved", "Klasse", cls ? `${cls.name}${sc ? ` – ${sc.name}` : ""}` : "")}
      ${line("fa-heart", "Trefferpunkte", d.hp ? String(d.hp) : "")}
      ${line("fa-coins", "Geld", formatCp(d.money.remaining))}
      <div class="cc-ms-problems">${d.problems.filter((p) => p.severity === "error").length
        ? `<i class="fa-solid fa-list-check"></i> ${d.problems.filter((p) => p.severity === "error").length} offene Punkte`
        : `<i class="fa-solid fa-circle-check"></i> Alles Wichtige erledigt`}</div>
    </div>`;
  }

  /* -------------------------------------------- */
  /*  Schritte                                    */
  /* -------------------------------------------- */

  #renderStep(id, d) {
    switch (id) {
      case "name": return this.#stepName(d);
      case "stats": return this.#stepStats(d);
      case "race": return this.#stepRace(d);
      case "background": return this.#stepBackground(d);
      case "class": return this.#stepClass(d);
      case "feats": return this.#stepFeats(d);
      case "spells": return this.#stepSpells(d);
      case "shop": return this.#stepShop(d);
      case "summary": return this.#stepSummary(d);
      case "lu-class": return this.#stepLuClass(d);
      case "lu-hp": return this.#stepLuHp(d);
      case "lu-features": return this.#stepLuFeatures(d);
      case "lu-summary": return this.#stepLuSummary(d);
      default: return "";
    }
  }

  /* ---------------- Name ---------------- */

  #stepName() {
    const s = this.cstate;
    const canBrowse = game.user.can("FILES_BROWSE");
    return `<div class="cc-intro">
        <div class="cc-intro-icon"><i class="ascandir-rune" aria-hidden="true"></i></div>
        <div><h2>Willkommen, Abenteurer!</h2>
        <p>Hier erstellst du Schritt für Schritt deinen eigenen Charakter. In der Übersicht siehst du alle Schritte. Du kannst jederzeit zurückspringen und Dinge ändern – dein Fortschritt wird automatisch gespeichert.</p>
        <p class="cc-muted">Tipp: Unterstrichene Begriffe wie Talente oder Zauber kannst du anklicken, um mehr darüber zu lesen.</p></div>
      </div>
      <div class="cc-panel">
        <label class="cc-field"><span>Name deines Charakters</span>
          <input type="text" data-input="name" value="${esc(s.name)}" placeholder="z. B. Magnus Eisenfaust" maxlength="80" autofocus></label>
        <div class="cc-field"><span>Porträt (optional)</span>
          <div class="cc-img-row">
            <div class="cc-img-preview"><img src="${esc(s.img || "icons/svg/mystery-man.svg")}" alt=""></div>
            <div class="cc-img-ctrl">
              <input type="text" data-input="img" value="${esc(s.img)}" placeholder="Bild-Adresse (URL) oder leer lassen">
              ${canBrowse ? `<button type="button" class="cc-btn" data-action="pickImage"><i class="fa-solid fa-folder-open"></i> Bild auswählen</button>` : ""}
              <p class="cc-hint">Ohne eigenes Bild wird später das Bild deiner Rasse verwendet – du kannst es jederzeit im Charakterbogen ändern.</p>
            </div>
          </div>
        </div>
      </div>`;
  }

  /* ---------------- Attribute ---------------- */

  #stepStats(d) {
    const s = this.cstate.stats;
    const m = this.cfg.methods;
    const methods = [["pointbuy", "Punkte kaufen", "fa-coins", "Du verteilst Punkte – fair und ausgeglichen."], ["array", "Standardwerte", "fa-list-ol", "Feste Werte 15, 14, 13, 12, 10, 8 verteilen."], ["roll", "Würfeln", "fa-dice", "Zufällig und spannend – der Chat sieht mit."], ["manual", "Manuell", "fa-pen", "Werte frei eintragen (z. B. nach Absprache)."]].filter(([k]) => m[k]);
    const levels = Array.from({ length: Math.max(1, this.cfg.maxLevel) }, (_, i) => i + 1);
    let html = `<div class="cc-panel cc-level">
      <label class="cc-field inline"><span><i class="fa-solid fa-stairs"></i> Startstufe</span>
        <select data-change="level">${levels.map((l) => `<option value="${l}" ${l === this.cstate.startLevel ? "selected" : ""}>Stufe ${l}</option>`).join("")}</select></label>
      <span class="cc-hint">Frag deinen Spielleiter, auf welcher Stufe ihr startet. Meist ist es Stufe 1.</span></div>`;
    html += `<div class="cc-methods">${methods.map(([k, l, i, h]) => `<button type="button" class="cc-method ${s.method === k ? "on" : ""}" data-action="statMethod" data-method="${k}"><i class="fa-solid ${i}"></i><strong>${l}</strong><span>${h}</span></button>`).join("")}</div>`;

    const base = baseScores(this.cstate);
    let editor = "";
    if (s.method === "pointbuy") {
      const spent = pointBuySpent(s.base), budget = this.cfg.pointBuy;
      editor = `<div class="cc-pb-budget ${spent > budget ? "over" : ""}"><span>Punkte übrig</span><strong>${budget - spent}</strong><span class="cc-muted">von ${budget}</span></div>
        <table class="cc-stattable"><thead><tr><th>Attribut</th><th></th><th>Basis</th><th></th><th>Kosten</th><th>Bonus</th><th>Gesamt</th><th>Mod.</th></tr></thead><tbody>
        ${ABILITIES.map((a) => {
          const v = s.base[a]; const next = POINT_BUY_COST[v + 1]; const canUp = next != null && spent - POINT_BUY_COST[v] + next <= budget;
          return `<tr><td><strong>${ABILITY_LABEL[a]}</strong></td>
            <td><button type="button" class="cc-round" data-action="pb" data-ability="${a}" data-delta="-1" ${v <= 8 ? "disabled" : ""}><i class="fa-solid fa-minus"></i></button></td>
            <td class="cc-big">${v}</td>
            <td><button type="button" class="cc-round" data-action="pb" data-ability="${a}" data-delta="1" ${!canUp ? "disabled" : ""}><i class="fa-solid fa-plus"></i></button></td>
            <td>${POINT_BUY_COST[v]}</td>${this.#bonusCells(a, d)}</tr>`;
        }).join("")}</tbody></table>`;
    } else if (s.method === "array") {
      editor = `<p class="cc-hint">Ordne jedem Attribut einen der Werte zu. Jeder Wert kann nur einmal benutzt werden.</p>
        <table class="cc-stattable"><thead><tr><th>Attribut</th><th>Wert</th><th>Bonus</th><th>Gesamt</th><th>Mod.</th></tr></thead><tbody>
        ${ABILITIES.map((a) => `<tr><td><strong>${ABILITY_LABEL[a]}</strong></td><td><select data-change="array" data-ability="${a}"><option value="">–</option>
          ${STANDARD_ARRAY.map((v, i) => `<option value="${i}" ${s.array[a] === i ? "selected" : ""} ${Object.entries(s.array).some(([k, x]) => k !== a && x === i) ? "disabled" : ""}>${v}</option>`).join("")}</select></td>${this.#bonusCells(a, d)}</tr>`).join("")}</tbody></table>`;
    } else if (s.method === "roll") {
      const left = this.cfg.rollAttempts ? this.cfg.rollAttempts - s.attempts : Infinity;
      editor = `<div class="cc-roll-ctrl">
          <label class="cc-field inline"><span>Würfel pro Wert</span><input type="text" data-input="formula" value="${esc(s.formula)}" ${this.cfg.rollPlayerEdit ? "" : "disabled"} size="10"></label>
          <button type="button" class="cc-btn primary" data-action="rollStats" ${left <= 0 ? "disabled" : ""}><i class="fa-solid fa-dice"></i> ${s.rolls.length ? "Neu würfeln" : `${this.cfg.rollCount}× würfeln`}</button>
          ${this.cfg.rollAttempts ? `<span class="cc-hint">Noch ${Math.max(0, left)} von ${this.cfg.rollAttempts} Versuchen</span>` : ""}
          <span class="cc-hint">„4d6kh3“ = vier Würfel, die drei höchsten zählen. Die Würfe erscheinen im Chat.</span>
        </div>`;
      if (s.rolls.length) {
        editor += `<div class="cc-rolls">${s.rolls.map((r, i) => {
          const used = Object.values(s.assign).includes(i);
          return `<div class="cc-rollres ${used ? "used" : ""}"><div class="cc-rollres-total">${r.total}</div><div class="cc-rollres-dice">${r.dice.map((x) => `<span class="${x.active ? "" : "drop"}">${x.result}</span>`).join("")}</div></div>`;
        }).join("")}</div>
        <table class="cc-stattable"><thead><tr><th>Attribut</th><th>Wurf</th><th>Bonus</th><th>Gesamt</th><th>Mod.</th></tr></thead><tbody>
        ${ABILITIES.map((a) => `<tr><td><strong>${ABILITY_LABEL[a]}</strong></td><td><select data-change="assign" data-ability="${a}"><option value="">–</option>
          ${s.rolls.map((r, i) => `<option value="${i}" ${s.assign[a] === i ? "selected" : ""} ${Object.entries(s.assign).some(([k, x]) => k !== a && x === i) ? "disabled" : ""}>${r.total}</option>`).join("")}</select></td>${this.#bonusCells(a, d)}</tr>`).join("")}</tbody></table>`;
      }
    } else {
      editor = `<table class="cc-stattable"><thead><tr><th>Attribut</th><th>Wert</th><th>Bonus</th><th>Gesamt</th><th>Mod.</th></tr></thead><tbody>
        ${ABILITIES.map((a) => `<tr><td><strong>${ABILITY_LABEL[a]}</strong></td><td><input type="number" min="1" max="30" data-change="manual" data-ability="${a}" value="${s.base[a]}"></td>${this.#bonusCells(a, d)}</tr>`).join("")}</tbody></table>`;
    }
    void base;
    html += `<div class="cc-panel">${editor}<p class="cc-hint"><i class="fa-solid fa-circle-info"></i> Boni durch Rasse, Hintergrund oder Talente wählst du in den nächsten Schritten – sie werden hier automatisch eingerechnet.</p></div>`;
    return html;
  }

  #bonusCells(a, d) {
    const b = d.bonus[a];
    const f = d.final[a];
    return `<td class="cc-bonus">${b ? signed(b) : ""}</td><td class="cc-big">${f || "–"}</td><td class="cc-mod">${f ? signed(mod(f)) : ""}</td>`;
  }

  /* ---------------- Gemeinsame Listen ---------------- */

  #filtered(list) {
    return list.filter((e) => !this.disabledSources.has(e.source));
  }

  #choicesFor(d, key, { skipTypes = [] } = {}) {
    const c = d.contribs.find((x) => x.key === key);
    if (!c) return "";
    return c.choices.filter((ch) => !skipTypes.includes(ch.type)).map((ch) => this.#renderChoice(ch, d, c)).join("");
  }

  /** Eine Wahl rendern. */
  #renderChoice(ch, d, c) {
    const selected = Array.isArray(this.cstate.choices[ch.id]) ? this.cstate.choices[ch.id] : [];
    const taken = d.takenBefore[ch.id]?.[ch.type];
    switch (ch.type) {
      case "ability": return abilityChoice(ch, this.cstate.choices[ch.id]);
      case "skill": case "tool": case "language": case "weapon": case "resist": case "size": case "lineage": case "spellblock": {
        const fixed = (ch.fixedExtra ?? []).map((k) => `<span class="cc-pill">${esc(valueLabel(ch.type, k))}</span>`).join("");
        return `<div class="cc-choice">${choiceHead(ch.label, selected.length, ch.count)}${fixed ? `<div class="cc-fixed">Immer: ${fixed}</div>` : ""}${chips(ch, { selected, taken })}</div>`;
      }
      case "mixed": {
        const tb = d.takenBefore[ch.id] ?? {};
        const takenMap = new Map();
        for (const v of ch.from) { const [t, k] = v.split(":"); const by = tb[t]?.get(k); if (by) takenMap.set(v, by); }
        return `<div class="cc-choice">${choiceHead(ch.label, selected.length, ch.count)}${chips(ch, { selected, taken: takenMap })}</div>`;
      }
      case "expertise": {
        const prof = [...d.grants.skill.keys()];
        const opts = ch.from?.length ? ch.from.filter((k) => prof.includes(k)) : prof;
        const other = new Map([...d.grants.expertise.entries()].filter(([k]) => !selected.includes(k)));
        return `<div class="cc-choice">${choiceHead(ch.label, selected.length, ch.count, "Doppelter Übungsbonus auf Fertigkeiten, die du schon beherrschst.")}${chips({ ...ch, type: "skill" }, { selected, options: opts, taken: other })}</div>`;
      }
      case "mastery": {
        const opts = this.#masteryWeapons(d, ch);
        return `<div class="cc-choice">${choiceHead(ch.label, selected.length, ch.count, "Wähle Waffenarten, deren Meisterschaftseigenschaft du nutzen kannst.")}${chips(ch, { selected, options: opts.map((o) => o.key), labelFn: (k) => opts.find((o) => o.key === k)?.label ?? k })}</div>`;
      }
      case "feat": return this.#featPicker(ch, d, { selected });
      case "optfeature": return this.#optFeaturePicker(ch, d, { selected });
      case "option": return this.#optionPicker(ch, { selected });
      case "itemChoice": return this.#itemChoicePicker(ch, { selected });
      case "asi": return this.#asiPicker(ch, d);
      default: return "";
    }
  }

  #masteryWeapons(d, ch) {
    const out = new Map();
    const profSim = d.grants.weapon.has("sim"), profMar = d.grants.weapon.has("mar");
    if (this.ft?.db) {
      for (const w of this.ft.db.baseitem) {
        if (!w.weapon || !w.mastery || w.rarity && w.rarity !== "none") continue;
        // Nur die Grundwaffen des Spielerhandbuchs 2024 – keine Varianten, Partnered-Waffen oder Zukunftswaffen (XDMG)
        if (w.source !== "XPHB") continue;
        if (w.weaponCategory === "martial" && !profMar && !d.grants.weapon.has(lc(w.name).replace(/[^a-z]/g, ""))) continue;
        if (w.weaponCategory === "simple" && !profSim) continue;
        const k = lc(w.name).replace(/[^a-z]/g, "");
        if (!out.has(k) || w.source === "XPHB") out.set(k, { key: k, label: w.name });
      }
    } else {
      for (const k of Object.keys(CONFIG.DND5E.weaponIds ?? {})) out.set(k, { key: k, label: k });
    }
    let list = [...out.values()];
    if (ch.from?.length) list = list.filter((o) => ch.from.includes(o.key));
    return list.sort((a, b) => a.label.localeCompare(b.label));
  }

  #weaponName(key) {
    const w = this.ft?.db?.baseitem.find((x) => x.weapon && lc(x.name).replace(/[^a-z]/g, "") === key);
    if (w) return w.name;
    const uuid = CONFIG.DND5E.weaponIds?.[key];
    return (uuid && globalThis.fromUuidSync?.(uuid)?.name) || key;
  }

  /** Talent-Auswahl mit Infos. */
  #featPicker(ch, d, { selected, noAsiHint = false, maxLevelReq = null, searchBox = true }) {
    const cats = ch.categories;
    const L = this.cstate.startLevel;
    let feats = this.catalog.list("feat").filter((f) => {
      const cat = f.origin === "pack" ? f.featCategoryCode : f.category;
      if (cats && !cats.includes(cat)) return false;
      if (!cats && ["FS", "EB", "FS:P", "FS:R"].includes(cat)) return false;
      if (maxLevelReq != null && (f.levelReq ?? 0) > maxLevelReq) return false;
      if (noAsiHint && /^ability score improvement$/i.test(f.name)) return false;
      return true;
    });
    feats = this.#filtered(feats);
    // Doppelte Namen (Legacy + 2024) beide zeigen, 2024 zuerst
    feats.sort((a, b) => a.name.localeCompare(b.name) || (a.legacy ? 1 : 0) - (b.legacy ? 1 : 0));
    const own = ch.id.replace(/:pick$/, "");
    const taken = new Map(d.feats.filter((f) => !f.key.startsWith(own)).map((f) => [lc(f.ent.name), f.label]));
    if (this.mode === "levelup") for (const n of this.lu.featNames) if (!taken.has(n)) taken.set(n, "schon vorhanden");
    const rows = feats.map((f) => {
      const on = selected.includes(f.uid);
      const probs = f.origin === "5et" ? featPrereqProblems(f.raw, { level: L, scores: d.final }) : [];
      const already = taken.get(lc(f.name));
      const dis = !on && selected.length >= ch.count && ch.count > 1;
      const open = this.more.has(`${ch.id}|${f.uid}`);
      return `<div class="cc-pick ${on ? "on" : ""}" data-search="${esc(lc(f.name))}">
        <div class="cc-pick-main ${dis ? "is-disabled" : ""}" data-action="showMore" data-key="${esc(`${ch.id}|${f.uid}`)}" title="Beschreibung anzeigen">
          <button type="button" class="cc-pick-sel" data-action="pick" data-choice="${esc(ch.id)}" data-value="${esc(f.uid)}" data-max="${ch.count}" ${dis ? "disabled" : ""} title="${on ? "Abwählen" : "Auswählen"}"><i class="${on ? "fa-solid fa-circle-check" : "fa-regular fa-circle"}"></i></button>
          <span class="cc-pick-name">${esc(f.name)} ${sourceBadge(f)}</span>
          <span class="cc-pick-meta">${esc(featCategoryLabel(f))}${probs.length ? ` · <span class="cc-warn-text">Voraussetzung: ${esc(probs.join(", "))}</span>` : ""}${already ? ` · <span class="cc-warn-text">bereits: ${esc(already)}</span>` : ""}</span>
        </div>
        <button type="button" class="cc-info-btn" data-action="showMore" data-key="${esc(`${ch.id}|${f.uid}`)}" title="Beschreibung"><i class="fa-solid ${open ? "fa-chevron-up" : "fa-circle-info"}"></i></button>
        ${open ? `<div class="cc-pick-body">${this.#entityHtml(f)}</div>` : ""}
      </div>`;
    }).join("");
    const hint = noAsiHint ? "Bonustalente geben keine Attributswerterhöhung, auch wenn sie in der Beschreibung steht." : "";
    // Wahlen des gewählten Talents direkt darunter
    const sub = selected.map((uid, j) => this.#featSubChoices(d, `${ch.id}:${j}`)).join("");
    return `<div class="cc-choice cc-searchable">${choiceHead(ch.label, selected.length, ch.count, hint)}
      ${searchBox && feats.length > 10 ? `<div class="cc-search small"><i class="fa-solid fa-magnifying-glass"></i><input type="search" data-search placeholder="Talent suchen …" value="${esc(this.search)}"></div>` : ""}
      <div class="cc-picklist" data-list="${esc(ch.id)}">${rows || '<em class="cc-muted">Keine passenden Talente in den freigegebenen Quellen.</em>'}</div>${sub}</div>`;
  }

  #featSubChoices(d, key) {
    const c = d.contribs.find((x) => x.key === key);
    if (!c || !c.choices.length) return "";
    return `<div class="cc-subchoices"><div class="cc-subchoices-title"><i class="fa-solid fa-turn-up fa-rotate-90"></i> ${esc(c.ent.name)}: Auswahl</div>${c.choices.map((ch) => this.#renderChoice(ch, d, c)).join("")}</div>`;
  }

  #optFeaturePicker(ch, d, { selected }) {
    const L = this.cstate.startLevel;
    const list = dedupeByName(this.#filtered(this.catalog.list("optfeature").filter((o) => o.featureType.some((t) => ch.featureTypes.includes(t)))))
      .sort((a, b) => a.name.localeCompare(b.name) || (a.legacy ? 1 : 0) - (b.legacy ? 1 : 0));
    const rows = list.map((o) => {
      const on = selected.includes(o.uid);
      const lvReq = (o.raw.prerequisite ?? []).map((p) => p.level?.level ?? (typeof p.level === "number" ? p.level : 0)).filter(Boolean);
      const tooLow = lvReq.length && Math.min(...lvReq) > L;
      const pre = (o.raw.prerequisite ?? []).flatMap((p) => [p.level ? `Stufe ${p.level.level ?? p.level}` : null, ...(p.spell ?? []).map((s) => `Zauber ${String(s).split("#")[0].split("|")[0]}`), ...(p.pact ? [`Pakt ${p.pact}`] : []), ...(p.patron ? [`Schutzpatron ${p.patron}`] : []), ...(p.item ?? []).map((x) => `Gegenstand: ${x}`), ...(p.feature ?? []).map((x) => `Merkmal: ${x}`)]).filter(Boolean);
      const dis = (!on && selected.length >= ch.count && ch.count > 1) || tooLow;
      const open = this.more.has(`${ch.id}|${o.uid}`);
      return `<div class="cc-pick ${on ? "on" : ""}" data-search="${esc(lc(o.name))}">
        <div class="cc-pick-main ${dis ? "is-disabled" : ""}" data-action="showMore" data-key="${esc(`${ch.id}|${o.uid}`)}" title="Beschreibung anzeigen">
          <button type="button" class="cc-pick-sel" data-action="pick" data-choice="${esc(ch.id)}" data-value="${esc(o.uid)}" data-max="${ch.count}" ${dis ? "disabled" : ""} title="${on ? "Abwählen" : "Auswählen"}"><i class="${on ? "fa-solid fa-circle-check" : "fa-regular fa-circle"}"></i></button>
          <span class="cc-pick-name">${esc(o.name)} ${sourceBadge(o)}</span>
          <span class="cc-pick-meta">${pre.length ? `<span class="${tooLow ? "cc-warn-text" : ""}">Voraussetzung: ${esc(pre.join(", "))}</span>` : esc(o.summary ?? "")}</span>
        </div>
        <button type="button" class="cc-info-btn" data-action="showMore" data-key="${esc(`${ch.id}|${o.uid}`)}"><i class="fa-solid ${open ? "fa-chevron-up" : "fa-circle-info"}"></i></button>
        ${open ? `<div class="cc-pick-body">${this.catalog.html(o.raw.entries)}</div>` : ""}
      </div>`;
    }).join("");
    return `<div class="cc-choice cc-searchable">${choiceHead(ch.label, selected.length, ch.count)}
      ${list.length > 10 ? `<div class="cc-search small"><i class="fa-solid fa-magnifying-glass"></i><input type="search" data-search placeholder="Suchen …" value="${esc(this.search)}"></div>` : ""}
      <div class="cc-picklist" data-list="${esc(ch.id)}">${rows || '<em class="cc-muted">Keine Optionen in den freigegebenen Quellen.</em>'}</div></div>`;
  }

  #optionPicker(ch, { selected }) {
    const rows = ch.options.map((o) => {
      const v = `${o.kind}::${o.ref}`;
      const on = selected.includes(v);
      const open = this.more.has(`${ch.id}|${v}`);
      return `<div class="cc-pick ${on ? "on" : ""}">
        <button type="button" class="cc-pick-main" data-action="pick" data-choice="${esc(ch.id)}" data-value="${esc(v)}" data-max="${ch.count}">
          <i class="${on ? "fa-solid fa-circle-check" : "fa-regular fa-circle"}"></i><span class="cc-pick-name">${esc(o.name)}</span>
          <span class="cc-pick-meta">${esc(excerpt(o.entries, 120))}</span></button>
        <button type="button" class="cc-info-btn" data-action="showMore" data-key="${esc(`${ch.id}|${v}`)}"><i class="fa-solid ${open ? "fa-chevron-up" : "fa-circle-info"}"></i></button>
        ${open ? `<div class="cc-pick-body">${this.catalog.html(o.entries)}</div>` : ""}</div>`;
    }).join("");
    return `<div class="cc-choice">${choiceHead(ch.label, selected.length, ch.count)}<div class="cc-picklist" data-list="${esc(ch.id)}">${rows}</div></div>`;
  }

  #itemChoicePicker(ch, { selected }) {
    const rows = ch.pool.map((uuid) => {
      const idx = fromUuidSync(uuid);
      const name = idx?.name ?? uuid.split(".").pop();
      const on = selected.includes(uuid);
      return `<div class="cc-pick ${on ? "on" : ""}"><button type="button" class="cc-pick-main" data-action="pick" data-choice="${esc(ch.id)}" data-value="${esc(uuid)}" data-max="${ch.count}">
        <i class="${on ? "fa-solid fa-circle-check" : "fa-regular fa-circle"}"></i><span class="cc-pick-name">${esc(name)}</span></button>
        <a class="cc-info-btn content-link" data-uuid="${esc(uuid)}" data-link title="Öffnen"><i class="fa-solid fa-up-right-from-square"></i></a></div>`;
    }).join("");
    return `<div class="cc-choice">${choiceHead(ch.label, selected.length, ch.count)}<div class="cc-picklist" data-list="${esc(ch.id)}">${rows}</div></div>`;
  }

  #asiPicker(ch, d) {
    const v = this.cstate.choices[ch.id] ?? { mode: "asi", picks: {} };
    const used = Object.values(v.picks ?? {}).reduce((a, b) => a + Number(b || 0), 0);
    let html = `<div class="cc-choice cc-asi-block">${choiceHead(ch.label, v.mode === "feat" ? (v.feat ? 1 : 0) : used, v.mode === "feat" ? 1 : 2)}
      <div class="cc-seg"><button type="button" class="${v.mode !== "feat" ? "on" : ""}" data-action="asiMode" data-choice="${esc(ch.id)}" data-mode="asi">Attribute erhöhen</button>
      <button type="button" class="${v.mode === "feat" ? "on" : ""}" data-action="asiMode" data-choice="${esc(ch.id)}" data-mode="feat">Talent nehmen</button></div>`;
    if (v.mode !== "feat") {
      html += `<p class="cc-hint">Verteile 2 Punkte: +2 auf ein Attribut oder +1 auf zwei Attribute (Maximum ${this.cfg.abilityCap}).</p><div class="cc-asi-grid">${ABILITIES.map((a) => {
        const n = Number(v.picks?.[a] || 0);
        return `<div class="cc-asi-cell"><span>${ABILITY_SHORT[a]}</span>
          <button type="button" class="cc-round" data-action="asiPoint" data-choice="${esc(ch.id)}" data-ability="${a}" data-delta="-1" ${n <= 0 ? "disabled" : ""}><i class="fa-solid fa-minus"></i></button>
          <strong>${n ? `+${n}` : "0"}</strong>
          <button type="button" class="cc-round" data-action="asiPoint" data-choice="${esc(ch.id)}" data-ability="${a}" data-delta="1" ${used >= 2 || n >= 2 ? "disabled" : ""}><i class="fa-solid fa-plus"></i></button></div>`;
      }).join("")}</div>`;
    } else {
      const fch = { id: `${ch.id}:pick`, type: "feat", label: "Talent", count: 1, categories: null };
      html += this.#featPicker(fch, d, { selected: v.feat ? [v.feat] : [], maxLevelReq: ch.level });
      html += this.#featSubChoices(d, `${ch.id}:feat`);
    }
    return html + `</div>`;
  }

  #entityHtml(ent) {
    if (ent.origin === "pack") return this.catalog.rulesSync(ent)?.html ?? `<p class="cc-muted">Beschreibung wird geladen …</p>`;
    return this.catalog.html(ent.raw.entries ?? []) + (ent.raw.prerequisite ? "" : "");
  }

  /* ---------------- Rasse ---------------- */

  #stepRace(d) {
    const list = this.#filtered(this.catalog.list("race")).sort((a, b) => a.name.localeCompare(b.name) || (a.legacy ? 1 : 0) - (b.legacy ? 1 : 0));
    const cards = list.map((r) => {
      const open = this.openCard.race === r.uid;
      const selected = this.cstate.race.uid === r.uid;
      return entityCard(r, { open, selected, meta: esc(r.summary ?? ""), body: open ? this.#raceBody(r, d, selected) : "" });
    }).join("");
    return `${sourceFilterBar(this, this.catalog.list("race"))}
      <p class="cc-lead">Klicke eine Rasse an, um mehr über sie zu erfahren. Mit „Diese Rasse wählen“ übernimmst du sie.</p>
      <div class="cc-cards cc-searchable">${cards || '<p class="cc-muted">Keine Rassen in den freigegebenen Quellen.</p>'}</div>`;
  }

  #raceBody(r, d, selected) {
    const rules = this.catalog.rulesSync(r);
    if (!rules) return `<p class="cc-muted">Lade …</p>`;
    const facts = [];
    if (rules.size?.length) facts.push(["Größe", rules.size.map((s) => SIZE_LABEL[s] ?? s).join(" oder ")]);
    if (rules.speed) facts.push(["Bewegung", Object.entries(rules.speed).map(([k, v]) => `${{ walk: "", fly: "Fliegen ", swim: "Schwimmen ", climb: "Klettern ", burrow: "Graben " }[k] ?? k}${v} ft`).join(", ")]);
    if (rules.darkvision) facts.push(["Dunkelsicht", `${rules.darkvision} ft`]);
    if (rules.ability?.length) facts.push(["Attribute", rules.ability.map((a) => a.label).join(" oder ")]);
    const fluff = rules.fluffHtml ?? "";
    const moreKey = `fluff|${r.uid}`;
    let html = `<div class="cc-detail">
      ${rules.img ? `<figure class="cc-detail-img"><img src="${esc(rules.img)}" alt="${esc(r.name)}" loading="lazy"></figure>` : ""}
      <div class="cc-detail-text">
        <div class="cc-facts">${facts.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>
        ${fluff ? `<div class="cc-fluff ${this.more.has(moreKey) ? "full" : ""}">${fluff}</div><button type="button" class="cc-link" data-action="showMore" data-key="${esc(moreKey)}">${this.more.has(moreKey) ? "Weniger anzeigen" : "Mehr lesen …"}</button>` : ""}
      </div></div>
      <h3 class="cc-h3"><i class="fa-solid fa-star"></i> Merkmale</h3>
      <div class="cc-traits">${(rules.traits ?? []).map((t) => `<details class="cc-trait" open><summary>${esc(t.name)}</summary>${t.html}</details>`).join("") || rules.html}</div>`;
    html += selected
      ? `<div class="cc-chosen-bar"><i class="fa-solid fa-circle-check"></i> Gewählt</div>`
      : `<div class="cc-select-bar"><button type="button" class="cc-btn primary" data-action="select" data-kind="race" data-uid="${esc(r.uid)}"><i class="fa-solid fa-check"></i> Diese Rasse wählen</button></div>`;
    if (selected) {
      if (r.subraces?.length) {
        const subs = this.#filtered(r.subraces);
        html += `<div class="cc-choice">${choiceHead("Unterart", this.cstate.race.sub ? 1 : 0, 1, "Viele Rassen haben verschiedene Unterarten mit eigenen Merkmalen.")}
          <div class="cc-subcards">${subs.map((s) => {
            const on = this.cstate.race.sub === s.uid;
            const sr = s.raw;
            return `<button type="button" class="cc-subcard ${on ? "on" : ""}" data-action="select" data-kind="subrace" data-uid="${esc(s.uid)}">
              <strong>${esc(s.displayName)} ${sourceBadge(s)}</strong><span>${esc(excerpt(sr.entries ?? [], 110) || "Standard-Variante")}</span></button>`;
          }).join("")}</div></div>`;
        const sub = this.catalog.get(this.cstate.race.sub);
        if (sub) {
          const sr = this.catalog.rulesSync(sub);
          if (sr?.traits?.length) html += `<div class="cc-traits sub">${sr.traits.map((t) => `<details class="cc-trait" open><summary>${esc(t.name)}</summary>${t.html}</details>`).join("")}</div>`;
        }
      }
      const asiNote = d.contribs?.find((c) => c.key === "race")?.asiDropped
        ? '<p class="cc-note"><i class="fa-solid fa-circle-info"></i> Dein Hintergrund gibt dir die Attributswerterhöhung (Regeln 2024) – die Attributsboni dieser Rasse entfallen deshalb.</p>' : "";
      html += `<div class="cc-choices"><h3 class="cc-h3"><i class="fa-solid fa-hand-pointer"></i> Deine Auswahl</h3>${asiNote}${this.#choicesFor(d, "race") || '<p class="cc-muted">Für diese Rasse musst du nichts weiter auswählen.</p>'}
        ${this.#fixedFeats(d, "race")}</div>`;
    }
    return html;
  }

  /** Feste Talente eines Schritts mit ihren Unterwahlen. */
  #fixedFeats(d, prefix) {
    return d.contribs.filter((c) => c.kind === "feat" && c.key.startsWith(`${prefix}:featf`)).map((c) => `
      <div class="cc-choice"><div class="cc-choice-head"><span class="cc-choice-label"><i class="fa-solid fa-star"></i> Talent: <a class="cc-ref" data-ref-kind="feat" data-ref="${esc(c.ent.origin === "5et" ? `${c.ent.name}|${c.ent.source}` : c.ent.uuid)}">${esc(c.ent.name)}</a>${c.option ? ` (${esc(c.option)})` : ""}</span></div>
      ${c.choices.length ? `<div class="cc-subchoices">${c.choices.map((ch) => this.#renderChoice(ch, d, c)).join("")}</div>` : ""}</div>`).join("");
  }

  /* ---------------- Hintergrund ---------------- */

  #stepBackground(d) {
    const list = this.#filtered(this.catalog.list("background")).sort((a, b) => a.name.localeCompare(b.name) || (a.legacy ? 1 : 0) - (b.legacy ? 1 : 0));
    const cards = list.map((b) => {
      const open = this.openCard.background === b.uid;
      const selected = this.cstate.background.uid === b.uid;
      return entityCard(b, { open, selected, meta: esc(b.summary ?? ""), body: open ? this.#bgBody(b, d, selected) : "" });
    }).join("");
    return `${sourceFilterBar(this, this.catalog.list("background"))}
      <p class="cc-lead">Dein Hintergrund beschreibt, was du vor deinem Abenteurerleben gemacht hast. Er gibt dir Fertigkeiten und Startausrüstung.</p>
      <div class="cc-cards cc-searchable">${cards || '<p class="cc-muted">Keine Hintergründe in den freigegebenen Quellen.</p>'}</div>`;
  }

  #profSummary(rules) {
    const p = rules.profs ?? {};
    const rows = [];
    const lab = (t, arr) => arr.map((k) => valueLabel(t, k)).join(", ");
    if (p.skill?.fixed?.length) rows.push(["Fertigkeiten", lab("skill", p.skill.fixed)]);
    if (p.tool?.fixed?.length) rows.push(["Werkzeuge", lab("tool", p.tool.fixed)]);
    if (p.language?.fixed?.length) rows.push(["Sprachen", lab("language", p.language.fixed)]);
    if (p.save?.fixed?.length) rows.push(["Rettungswürfe", lab("save", p.save.fixed)]);
    if (p.armor?.fixed?.length) rows.push(["Rüstung", lab("armor", p.armor.fixed)]);
    if (p.weapon?.fixed?.length) rows.push(["Waffen", lab("weapon", p.weapon.fixed)]);
    if (p.toolText?.length && !p.tool?.fixed?.length) rows.push(["Werkzeuge", p.toolText.join(", ")]);
    return rows.length ? `<div class="cc-facts">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>` : "";
  }

  #bgBody(b, d, selected) {
    const rules = this.catalog.rulesSync(b);
    if (!rules) return `<p class="cc-muted">Lade …</p>`;
    const moreKey = `fluff|${b.uid}`;
    let html = `<div class="cc-detail">${rules.img ? `<figure class="cc-detail-img"><img src="${esc(rules.img)}" alt="" loading="lazy"></figure>` : ""}
      <div class="cc-detail-text">${this.#profSummary(rules)}
        ${rules.ability?.length ? `<div class="cc-facts"><div><span>Attribute</span><strong>${esc(rules.ability.map((a) => a.label).join(" oder "))}</strong></div></div>` : ""}
        ${rules.feats?.fixed?.length ? `<div class="cc-facts"><div><span>Talent</span><strong>${rules.feats.fixed.map((f) => `<a class="cc-ref" data-ref-kind="feat" data-ref="${esc(f.uuid ?? f.uid)}">${esc(titleCase(f.name))}${f.option ? ` (${esc(titleCase(f.option))})` : ""}</a>`).join(", ")}</strong></div></div>` : ""}
        ${rules.fluffHtml ? `<div class="cc-fluff ${this.more.has(moreKey) ? "full" : ""}">${rules.fluffHtml}</div><button type="button" class="cc-link" data-action="showMore" data-key="${esc(moreKey)}">${this.more.has(moreKey) ? "Weniger anzeigen" : "Mehr lesen …"}</button>` : ""}
      </div></div>
      <div class="cc-traits">${(rules.traits ?? []).map((t) => `<details class="cc-trait"><summary>${esc(t.name)}</summary>${t.html}</details>`).join("")}</div>`;
    if (!rules.traits?.length && rules.isPack) html += `<div class="cc-traits">${rules.html}</div>`;
    html += selected
      ? `<div class="cc-chosen-bar"><i class="fa-solid fa-circle-check"></i> Gewählt</div>`
      : `<div class="cc-select-bar"><button type="button" class="cc-btn primary" data-action="select" data-kind="background" data-uid="${esc(b.uid)}"><i class="fa-solid fa-check"></i> Diesen Hintergrund wählen</button></div>`;
    if (selected) {
      html += `<div class="cc-choices"><h3 class="cc-h3"><i class="fa-solid fa-hand-pointer"></i> Deine Auswahl</h3>
        ${this.#choicesFor(d, "bg") || ""}${this.#fixedFeats(d, "bg")}
        ${this.#equipmentBlock("bg", rules, d)}</div>`;
    }
    return html;
  }

  /* ---------------- Ausrüstung (Startpaket) ---------------- */

  #equipmentBlock(scope, rules, d) {
    const eq = rules.equipment ?? { rows: [] };
    const st = this.cstate.equip[scope];
    const hasGold = !!(eq.gold || eq.wealthCp);
    if (!eq.rows?.length && !hasGold) return "";
    const label = scope === "cls" ? "Startausrüstung der Klasse" : "Startausrüstung des Hintergrunds";
    let html = `<div class="cc-choice cc-equip"><div class="cc-choice-head"><span class="cc-choice-label"><i class="fa-solid fa-sack"></i> ${label}</span></div>
      <div class="cc-seg">
        <button type="button" class="${st.mode === "equip" ? "on" : ""}" data-action="equipMode" data-scope="${scope}" data-mode="equip">Ausrüstung nehmen</button>
        ${hasGold ? `<button type="button" class="${st.mode === "gold" ? "on" : ""}" data-action="equipMode" data-scope="${scope}" data-mode="gold">Gold statt Ausrüstung</button>` : ""}
        <button type="button" class="${st.mode === "skip" ? "on" : ""}" data-action="equipMode" data-scope="${scope}" data-mode="skip">Überspringen</button>
      </div>`;
    if (st.mode === "skip") html += `<p class="cc-hint"><i class="fa-solid fa-user-shield"></i> Du bekommst hier nichts – dein Spielleiter gibt dir eigene Startwerte.</p>`;
    else if (st.mode === "gold") {
      if (eq.wealthCp) html += `<p>Du erhältst <strong>${formatCp(eq.wealthCp)}</strong> und kaufst deine Ausrüstung im Laden.</p>`;
      else html += `<div class="cc-gold-roll"><span>Startgold: <strong>${esc(eq.gold.replace("*", " × "))} GM</strong></span>
        <button type="button" class="cc-btn" data-action="rollGold" data-scope="${scope}" data-formula="${esc(eq.gold)}"><i class="fa-solid fa-dice"></i> ${st.gold != null ? "Neu würfeln" : "Würfeln"}</button>
        ${st.gold != null ? `<strong class="cc-gold">${formatCp(st.gold)}</strong>` : ""}</div>`;
    } else {
      eq.rows.forEach((row, ri) => {
        const letters = Object.keys(row.options);
        const pick = st.rows[ri] ?? (letters.length ? null : "_");
        html += `<div class="cc-eqrow">`;
        if (row.fixed.length) html += `<div class="cc-eqopt fixed"><span class="cc-eqletter"><i class="fa-solid fa-check"></i></span><div>${this.#equipItems(row.fixed, scope, ri, "_")}</div></div>`;
        for (const L of letters) {
          html += `<div role="button" tabindex="0" class="cc-eqopt ${pick === L ? "on" : ""}" data-action="equipRow" data-scope="${scope}" data-row="${ri}" data-letter="${L}">
            <span class="cc-eqletter">${L}</span><div>${this.#equipItems(row.options[L], scope, ri, L, pick === L)}</div></div>`;
        }
        html += `</div>`;
      });
      if (eq.text && !eq.rows.length) html += `<div class="cc-muted">${this.catalog.html(eq.text.split("\n"))}</div>`;
    }
    return html + `</div>`;
  }

  #equipItems(items, scope, ri, letter, active = true) {
    return `<ul class="cc-eqitems">${items.map((it, ii) => {
      if (it.kind === "value") return `<li><i class="fa-solid fa-coins"></i> ${formatCp(it.cp)}</li>`;
      if (it.kind === "special") return `<li>${it.qty > 1 ? `${it.qty}× ` : ""}${esc(it.name)}${it.contains ? ` (mit ${formatCp(it.contains)})` : ""}</li>`;
      if (it.kind === "pack") return `<li>${it.qty > 1 ? `${it.qty}× ` : ""}${esc(it.name)}</li>`;
      if (it.kind === "equipmentType") {
        const key = `${ri}:${letter}:${ii}`;
        const opts = this.#equipTypeOptions(it.type);
        const cur = this.cstate.equip[scope].picks[key];
        const sel = Array.from({ length: it.qty }, (_, q) => {
          const k = `${key}:${q}`;
          const cv = this.cstate.equip[scope].picks[k] ?? (q === 0 ? cur : null);
          return `<select data-change="equipPick" data-scope="${scope}" data-key="${k}" ${active ? "" : "disabled"}>
            <option value="">– ${esc(EQUIPMENT_TYPE_LABEL[it.type] ?? it.type)} wählen –</option>
            ${opts.map((o) => `<option value="${esc(o.uid)}" ${cv === o.uid ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>`;
        }).join(" ");
        return `<li>${sel}</li>`;
      }
      const ent = this.catalog.itemByRef(it.uid);
      const name = it.name ?? ent?.name ?? String(it.uid).split("|")[0];
      return `<li>${it.qty > 1 ? `${it.qty}× ` : ""}${ent ? `<a class="cc-ref" data-ref-kind="item" data-ref="${esc(it.uid)}">${esc(titleCase(name))}</a>` : esc(titleCase(name))}${it.contains ? ` (mit ${formatCp(it.contains)})` : ""}</li>`;
    }).join("")}</ul>`;
  }

  /** Auswahl für Platzhalter wie „eine Kriegswaffe“. */
  #equipTypeOptions(type) {
    if (this._eqTypeCache?.[type]) return this._eqTypeCache[type];
    this._eqTypeCache ??= {};
    const items = this.ft?.db ? [...this.ft.db.baseitem, ...this.ft.db.item].filter((i) => (!i.rarity || i.rarity === "none") && this.catalog.sourceAllowed(i.source)) : [];
    const t = (i) => String(i.type ?? "").split("|")[0];
    const f = {
      weaponSimple: (i) => i.weapon && i.weaponCategory === "simple",
      weaponSimpleMelee: (i) => i.weapon && i.weaponCategory === "simple" && t(i) === "M",
      weaponSimpleRanged: (i) => i.weapon && i.weaponCategory === "simple" && t(i) === "R",
      weaponMartial: (i) => i.weapon && i.weaponCategory === "martial",
      weaponMartialMelee: (i) => i.weapon && i.weaponCategory === "martial" && t(i) === "M",
      weaponMartialRanged: (i) => i.weapon && i.weaponCategory === "martial" && t(i) === "R",
      instrumentMusical: (i) => t(i) === "INS",
      toolArtisan: (i) => t(i) === "AT",
      setGaming: (i) => t(i) === "GS",
      focusSpellcastingArcane: (i) => t(i) === "SCF" && i.scfType === "arcane",
      focusSpellcastingDruidic: (i) => t(i) === "SCF" && i.scfType === "druid",
      focusSpellcastingHoly: (i) => t(i) === "SCF" && i.scfType === "holy"
    }[type];
    let out = [];
    if (f) {
      const seen = new Map();
      for (const i of items.filter(f)) { const k = lc(i.name); if (!seen.has(k) || i.source === "XPHB") seen.set(k, i); }
      out = [...seen.values()].map((i) => ({ uid: `${i.name}|${i.source}`, name: i.name })).sort((a, b) => a.name.localeCompare(b.name));
    } else if (type.includes(":")) {
      // Kompendium-Platzhalter: "weapon:mar" usw.
      const [kind, key] = type.split(":");
      out = (this.shopPackItems ?? []).filter((e) => e.itemType === ({ weapon: "weapon", armor: "equipment", tool: "tool", focus: "equipment" }[kind] ?? kind)).map((e) => ({ uid: `uuid:${e.uuid}`, name: e.name }));
      void key;
    }
    this._eqTypeCache[type] = out;
    return out;
  }

  /* ---------------- Klasse ---------------- */

  #stepClass(d) {
    const list = this.#filtered(this.catalog.list("class")).sort((a, b) => a.name.localeCompare(b.name) || (a.legacy ? 1 : 0) - (b.legacy ? 1 : 0));
    const cards = list.map((c) => {
      const open = this.openCard.class === c.uid;
      const selected = this.cstate.cls.uid === c.uid;
      const r = this.catalog.rulesSync(c);
      const meta = c.origin === "5et" ? `Trefferwürfel W${c.raw.hd?.faces ?? "?"} · Rettungswürfe ${(c.raw.proficiency ?? []).map((a) => ABILITY_SHORT[a]).join(", ")}${c.raw.primaryAbility ? ` · Hauptattribut ${c.raw.primaryAbility.map((o) => Object.keys(o).map((a) => ABILITY_SHORT[a]).join("+")).join(" oder ")}` : ""}` : (r ? `Trefferwürfel W${r.hd}` : "");
      return entityCard(c, { open, selected, meta: esc(meta), thumb: false, body: open ? this.#classBody(c, d, selected) : "" });
    }).join("");
    return `${sourceFilterBar(this, this.catalog.list("class"))}
      <p class="cc-lead">Deine Klasse bestimmt, wie du kämpfst und welche Fähigkeiten du hast. Aktuelle Startstufe: <strong>${this.cstate.startLevel}</strong>.</p>
      <div class="cc-cards cc-searchable">${cards}</div>`;
  }

  #classBody(c, d, selected) {
    const rules = this.catalog.rulesSync(c);
    if (!rules) return `<p class="cc-muted">Lade …</p>`;
    const L = this.cstate.startLevel;
    const fluff = this.fluffCache.get(c.uid);
    const img = fluff?.images?.[0] ? this.ft.img(fluff.images[0].href) : null;
    const moreKey = `fluff|${c.uid}`;
    const fluffHtml = fluff?.entries ? this.catalog.html(fluff.entries) : rules.html;
    const feats = (rules.features ?? []);
    const table = c.origin === "5et" ? this.#classTable(rules, feats, L) : `<ul class="cc-featlist">${feats.map((f) => `<li class="${f.level <= L ? "now" : ""}"><span>Stufe ${f.level}</span> ${esc(f.name)}</li>`).join("")}</ul>`;
    let html = `<div class="cc-detail">${img ? `<figure class="cc-detail-img"><img src="${esc(img)}" alt="" loading="lazy"></figure>` : ""}
      <div class="cc-detail-text">${this.#profSummary(rules)}
        ${fluffHtml ? `<div class="cc-fluff ${this.more.has(moreKey) ? "full" : ""}">${fluffHtml}</div><button type="button" class="cc-link" data-action="showMore" data-key="${esc(moreKey)}">${this.more.has(moreKey) ? "Weniger anzeigen" : "Mehr lesen …"}</button>` : ""}
      </div></div>
      <h3 class="cc-h3"><i class="fa-solid fa-table"></i> Klassenübersicht</h3>${table}
      <h3 class="cc-h3"><i class="fa-solid fa-star"></i> Fähigkeiten bis Stufe ${L}</h3>
      <div class="cc-traits">${feats.filter((f) => f.level <= L).map((f) => `<details class="cc-trait"><summary><span class="cc-lv">${f.level}</span> ${esc(f.name)}</summary>${f.entries?.length ? this.catalog.html(f.entries) : (f.html ?? "")}</details>`).join("")}</div>`;
    html += selected
      ? `<div class="cc-chosen-bar"><i class="fa-solid fa-circle-check"></i> Gewählt</div>`
      : `<div class="cc-select-bar"><button type="button" class="cc-btn primary" data-action="select" data-kind="class" data-uid="${esc(c.uid)}"><i class="fa-solid fa-check"></i> Diese Klasse wählen</button></div>`;
    if (selected) {
      html += `<div class="cc-choices"><h3 class="cc-h3"><i class="fa-solid fa-hand-pointer"></i> Deine Auswahl</h3>`;
      const contrib = d.contribs.find((x) => x.key === "cls");
      for (const ch of contrib?.choices ?? []) {
        if (ch.type === "subclass") html += this.#subclassPicker(c, rules, d);
        else html += this.#renderChoice(ch, d, contrib);
      }
      if (!contrib?.choices?.length) html += `<p class="cc-muted">Keine weiteren Entscheidungen nötig.</p>`;
      html += this.#equipmentBlock("cls", rules, d) + `</div>`;
    }
    return html;
  }

  #classTable(rules, feats, L) {
    const groups = rules.classTable ?? [];
    const cols = [];
    for (const g of groups) {
      if (g.rowsSpellProgression) (g.colLabels ?? []).forEach((l, i) => cols.push({ label: stripTags(l), get: (lv) => g.rowsSpellProgression[lv - 1]?.[i] }));
      else (g.colLabels ?? []).forEach((l, i) => cols.push({ label: stripTags(l), get: (lv) => g.rows?.[lv - 1]?.[i] }));
    }
    const cell = (v) => (v == null ? "" : typeof v === "object" ? esc(String(v.value ?? v.toRoll?.map?.((x) => `${x.number}d${x.faces}`).join("+") ?? "")) : esc(stripTags(String(v))));
    const rows = Array.from({ length: 20 }, (_, i) => i + 1).map((lv) => {
      const fs = feats.filter((f) => f.level === lv).map((f) => esc(f.name)).join(", ");
      return `<tr class="${lv <= L ? "now" : ""}"><td>${lv}</td><td>+${profBonus(lv)}</td><td class="cc-tfeat">${fs}</td>${cols.map((c) => `<td>${cell(c.get(lv)) || "–"}</td>`).join("")}</tr>`;
    }).join("");
    return `<div class="cc-table-wrap cc-classtable"><table class="cc-table"><thead><tr><th>Stufe</th><th>Übung</th><th>Fähigkeiten</th>${cols.map((c) => `<th>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  #subclassPicker(c, rules, d) {
    const subs = this.#filtered(this.catalog.subclassesFor(c));
    const chosen = this.cstate.cls.sub;
    const cards = subs.map((s) => {
      const open = this.openCard.subclass === s.uid;
      const on = chosen === s.uid;
      let body = "";
      if (open) {
        const sr = this.catalog.rulesSync(s);
        const L = this.cstate.startLevel;
        body = sr ? `<div class="cc-traits">${(sr.features ?? []).map((f) => `<details class="cc-trait" ${f.level <= L ? "open" : ""}><summary><span class="cc-lv">${f.level}</span> ${esc(f.name)}${f.level > L ? ' <span class="cc-muted">(später)</span>' : ""}</summary>${f.entries?.length ? this.catalog.html(f.entries) : (f.html ?? "")}</details>`).join("")}</div>` : "Lade …";
        body += on ? "" : `<div class="cc-select-bar"><button type="button" class="cc-btn primary" data-action="select" data-kind="subclass" data-uid="${esc(s.uid)}"><i class="fa-solid fa-check"></i> Wählen</button></div>`;
      }
      return entityCard(s, { open, selected: on, thumb: false, meta: s.otherEdition ? "andere Regel-Edition" : "", body }).replace('data-action="toggleCard"', 'data-action="toggleCard" data-slot="subclass"');
    }).join("");
    return `<div class="cc-choice">${choiceHead(rules.subclassTitle ?? "Unterklasse", chosen ? 1 : 0, 1, `Ab Stufe ${rules.subclassLevel} wählst du eine Spezialisierung.`)}<div class="cc-cards nested">${cards || '<em class="cc-muted">Keine Unterklassen in den freigegebenen Quellen.</em>'}</div>
      ${chosen ? this.#subChoices(d) : ""}</div>`;
  }

  #subChoices(d) {
    const c = d.contribs.find((x) => x.key === "cls");
    void c;
    return "";
  }

  /* ---------------- Talente ---------------- */

  #stepFeats(d) {
    const ch = { id: "bonus:pick", type: "feat", label: "Bonustalent", count: 1, categories: null };
    const sel = this.cstate.bonusFeat.uid ? [this.cstate.bonusFeat.uid] : [];
    return `<p class="cc-lead">Dein Spielleiter schenkt dir auf Stufe 1 ein zusätzliches Talent. Erlaubt sind Herkunftstalente und Talente bis Stufe 4.</p>
      ${sourceFilterBar(this, this.catalog.list("feat"))}
      ${this.#featPicker(ch, d, { selected: sel, noAsiHint: true, maxLevelReq: 4, searchBox: false })}
      ${this.#featSubChoices(d, "bonus")}`;
  }

  /* ---------------- Zauber ---------------- */

  /** Zauber, die der Charakter schon aus anderen Quellen hat (fest oder anderswo gewählt) – Name → [{ block, label }]. */
  #collectOwnedSpells(d) {
    const own = new Map();
    const add = (name, block, label) => { if (!name) return; const k = lc(name); if (!own.has(k)) own.set(k, []); own.get(k).push({ block, label }); };
    for (const b of d.blocks ?? []) {
      for (const f of b.fixed ?? []) add(this.catalog.spellByRef(f.uid)?.name, `fixed:${b.id}`, b.label);
      for (const f of b.always ?? []) add(this.catalog.spellByRef(f.uid)?.name, `fixed:${b.id}`, b.label);
      if (b.kind === "class") {
        const st = this.cstate.spells.cls ?? {};
        for (const uid of [...(st.cantrips ?? []), ...(st.spells ?? [])]) add(this.catalog.get(uid)?.name, "cls", b.label);
      } else (b.choices ?? []).forEach((c, ci) => { const key = `${b.id}:${ci}`; for (const uid of this.cstate.spells[key] ?? []) add(this.catalog.get(uid)?.name, key, b.label); });
    }
    if (this.mode === "levelup") for (const n of this.lu?.spellNames ?? []) add(n, "actor", this.actor?.name ?? "Charakter");
    this._ownedSpells = own;
  }

  /** Woher ein Zauber schon kommt (ohne die eigene Liste). */
  #ownedElsewhere(sp, block) {
    const hits = (this._ownedSpells?.get(lc(sp.name)) ?? []).filter((h) => h.block !== block);
    return hits.length ? [...new Set(hits.map((h) => h.label))].join(", ") : null;
  }

  #stepSpells(d) {
    this.#collectOwnedSpells(d);
    if (this.mode === "levelup") {
      const parts = d.blocks.map((b) => (b.kind === "class" ? this.#classSpellBlock(b, d) : this.#extraSpellBlock(b, d)));
      if (d.swap) parts.push(this.#swapBlock(d));
      return parts.length ? this.#spellToolbar() + parts.join("") : `<p class="cc-muted">Auf dieser Stufe gibt es keine neuen Zauber.</p>`;
    }
    if (!d.blocks.length) return `<p class="cc-muted">Dein Charakter wirkt (noch) keine Zauber. Du kannst diesen Schritt überspringen.</p>`;
    return this.#spellToolbar() + d.blocks.map((b) => (b.kind === "class" ? this.#classSpellBlock(b, d) : this.#extraSpellBlock(b, d))).join("");
  }

  /* ---- Zauber: Quellen, Schulen, Sortierung ---- */

  static SCHOOL_ORDER = ["A", "C", "D", "E", "V", "I", "N", "T"];
  static PACK_SCHOOL = { abj: "A", con: "C", div: "D", enc: "E", evo: "V", ill: "I", nec: "N", trs: "T" };

  #schoolOf(sp) {
    if (sp.origin === "pack") return CharacterCreator.PACK_SCHOOL[sp.school] ?? null;
    return sp.raw?.school ?? null;
  }

  #spellToolbar() {
    const f = this.spellFilter ??= { school: "all", sort: "level" };
    const schools = CharacterCreator.SCHOOL_ORDER;
    return `<div class="cc-spelltools">
      ${sourceFilterBar(this, this.catalog.list("spell"))}
      <div class="cc-spelltools-row">
        <div class="cc-shopcats cc-schools">
          <button type="button" class="${f.school === "all" ? "on" : ""}" data-action="spellSchool" data-school="all">Alle Schulen</button>
          ${schools.map((k) => `<button type="button" class="cc-school-${k} ${f.school === k ? "on" : ""}" data-action="spellSchool" data-school="${k}">${esc(SCHOOL_LABEL[k])}</button>`).join("")}
        </div>
        <label class="cc-sortsel"><i class="fa-solid fa-arrow-down-wide-short"></i> Sortieren
          <select data-spellsort>
            <option value="level" ${f.sort === "level" ? "selected" : ""}>nach Grad</option>
            <option value="name" ${f.sort === "name" ? "selected" : ""}>nach Name</option>
            <option value="school" ${f.sort === "school" ? "selected" : ""}>nach Schule</option>
          </select></label>
      </div>
    </div>`;
  }

  /** Schulfilter und Sortierung auf eine Zauberliste anwenden. */
  #spellView(list) {
    const f = this.spellFilter ?? { school: "all", sort: "level" };
    const order = CharacterCreator.SCHOOL_ORDER;
    const so = (sp) => { const i = order.indexOf(this.#schoolOf(sp)); return i < 0 ? 99 : i; };
    const out = f.school === "all" ? [...list] : list.filter((sp) => this.#schoolOf(sp) === f.school);
    const byName = (a, b) => a.name.localeCompare(b.name);
    if (f.sort === "name") out.sort(byName);
    else if (f.sort === "school") out.sort((a, b) => so(a) - so(b) || a.level - b.level || byName(a, b));
    else out.sort((a, b) => a.level - b.level || byName(a, b));
    return out;
  }

  /** Zwischenüberschrift für gruppierte Zauberlisten. */
  #spellGroupHead(sp) {
    const f = this.spellFilter ?? { sort: "level" };
    if (f.sort === "school") { const k = this.#schoolOf(sp); return { key: k ?? "?", label: SCHOOL_LABEL[k] ?? "Sonstige" }; }
    if (f.sort === "name") return { key: sp.name[0]?.toUpperCase() ?? "?", label: sp.name[0]?.toUpperCase() ?? "?" };
    return { key: String(sp.level), label: sp.level ? `Grad ${sp.level}` : "Zaubertricks" };
  }

  static async #onSpellSchool(ev, target) {
    (this.spellFilter ??= { school: "all", sort: "level" }).school = target.dataset.school;
    await this.render();
  }

  #spellRow(sp, { on, disabled, action, block, extra = "", sub = "" }) {
    const open = this.more.has(`sp|${block}|${sp.uid}`);
    const ownedBy = block === "swap" ? null : this.#ownedElsewhere(sp, block);
    const isOwned = !!ownedBy && !on;
    const note = ownedBy ? `<span class="cc-spell-owned"><i class="fa-solid ${on ? "fa-triangle-exclamation" : "fa-check"}"></i> ${on ? "Doppelt – bereits durch" : "Bereits durch"} ${esc(ownedBy)}</span>` : "";
    return `<div class="cc-pick ${on ? "on" : ""} ${isOwned ? "owned" : ""}" data-search="${esc(lc(sp.name))}">
      <div class="cc-pick-main ${disabled || isOwned ? "is-disabled" : ""}" data-action="showMore" data-key="${esc(`sp|${block}|${sp.uid}`)}" title="Beschreibung anzeigen">
        <button type="button" class="cc-pick-sel" data-action="${action}" data-block="${esc(block)}" data-uid="${esc(sp.uid)}" data-sub="${esc(sub)}" ${disabled || isOwned ? "disabled" : ""} title="${on ? "Abwählen" : "Auswählen"}"><i class="${on ? "fa-solid fa-circle-check" : isOwned ? "fa-solid fa-check" : "fa-regular fa-circle"}"></i></button>
        <span class="cc-pick-name">${esc(sp.name)} ${sourceBadge(sp)}${note}</span><span class="cc-pick-meta">${spellMeta(sp)}</span></div>
      ${extra}
      <button type="button" class="cc-info-btn" data-action="showMore" data-key="${esc(`sp|${block}|${sp.uid}`)}"><i class="fa-solid ${open ? "fa-chevron-up" : "fa-circle-info"}"></i></button>
      ${open ? `<div class="cc-pick-body">${this.#spellHtml(sp)}</div>` : ""}</div>`;
  }

  #spellHtml(sp) {
    if (sp.origin === "pack") return this.catalog.rulesSync(sp)?.html ?? "<em>Beschreibung beim Öffnen im Charakterbogen.</em>";
    return this.catalog.html(sp.raw.entries) + (sp.raw.entriesHigherLevel ? this.catalog.html(sp.raw.entriesHigherLevel) : "");
  }

  #classSpellBlock(b, d) {
    const cs = b.casting;
    const st = this.cstate.spells.cls ?? { cantrips: [], spells: [], prepared: [] };
    const clsEnt = this.catalog.get(this.cstate.cls.uid);
    let list = this.#filtered(this.catalog.classSpellList(clsEnt, d.clsRules, { maxLevel: cs.maxLevel, expanded: b.expanded }));
    if (this.mode === "levelup") {
      const swapIn = [this.cstate.spells.swap?.spellIn, this.cstate.spells.swap?.cantripIn].filter(Boolean);
      list = list.filter((sp) => !this.lu.spellNames.has(lc(sp.name)) && !swapIn.includes(sp.uid));
    }
    const always = b.always.map((f) => this.catalog.spellByRef(f.uid)).filter(Boolean);
    const cantrips = this.#spellView(list.filter((s) => s.level === 0));
    const leveled = this.#spellView(list.filter((s) => s.level > 0));
    const spellCap = cs.mode === "spellbook" ? cs.spellbook : cs.mode === "known" ? cs.known : cs.prepared;
    const spellLabel = (cs.levelUp ? "Neu: " : "") + (cs.mode === "spellbook" ? "Zauberbuch" : cs.mode === "known" ? "Bekannte Zauber" : "Vorbereitete Zauber");
    const tab = this.spellTab.cls ?? (cs.cantrips ? "c" : "s");
    let html = `<section class="cc-panel cc-spellblock"><h2 class="cc-h2"><i class="fa-solid fa-book"></i> ${esc(b.label)}</h2>
      <div class="cc-facts">
        <div><span>Zauberattribut</span><strong>${esc(ABILITY_LABEL[cs.ability] ?? "–")}</strong></div>
        <div><span>Höchster Zaubergrad</span><strong>${cs.maxLevel || "–"}</strong></div>
        <div><span>Zauber-SG</span><strong>${8 + d.prof + mod(d.final[cs.ability] || 10)}</strong></div>
        <div><span>Angriffsbonus</span><strong>${signed(d.prof + mod(d.final[cs.ability] || 10))}</strong></div>
      </div>`;
    if (always.length) html += `<div class="cc-fixed">Immer vorbereitet: ${always.map((s) => `<a class="cc-ref" data-ref-kind="spell" data-ref="${esc(`${s.name}|${s.source}`)}">${esc(s.name)}</a>`).join(", ")}</div>`;
    html += `<div class="cc-tabs">
      ${cs.cantrips ? `<button type="button" class="${tab === "c" ? "on" : ""}" data-action="spellTab" data-block="cls" data-tab="c">${cs.levelUp ? "Neue " : ""}Zaubertricks <span class="cc-counter ${st.cantrips.length >= cs.cantrips ? "done" : ""}">${st.cantrips.length}/${cs.cantrips}</span></button>` : ""}
      ${spellCap ? `<button type="button" class="${tab === "s" ? "on" : ""}" data-action="spellTab" data-block="cls" data-tab="s">${spellLabel} <span class="cc-counter ${st.spells.length >= spellCap ? "done" : ""}">${st.spells.length}/${spellCap}</span></button>` : ""}
      ${cs.mode === "spellbook" && cs.prepared ? `<span class="cc-hint">Davon vorbereitet: <span class="cc-counter ${st.prepared.length >= cs.prepared ? "done" : ""}">${st.prepared.length}/${cs.prepared}</span> (Stern anklicken)</span>` : ""}
    </div>`;
    if (tab === "c" && cs.cantrips) {
      const full = st.cantrips.length >= cs.cantrips;
      html += `<div class="cc-picklist cc-searchable" data-list="cls-c">${cantrips.map((s) => this.#spellRow(s, { on: st.cantrips.includes(s.uid), disabled: full && !st.cantrips.includes(s.uid), action: "spell", block: "cls", sub: "cantrips" })).join("") || '<em class="cc-muted">Keine Zaubertricks gefunden.</em>'}</div>`;
    } else if (spellCap) {
      const full = st.spells.length >= spellCap;
      const pFull = st.prepared.length >= (cs.prepared ?? 0);
      let lastLv = null;
      html += `<div class="cc-picklist cc-searchable" data-list="cls-s">`;
      for (const s of leveled) {
        const gh = this.#spellGroupHead(s);
        if (gh.key !== lastLv) { html += `<div class="cc-lvhead">${esc(gh.label)}</div>`; lastLv = gh.key; }
        const on = st.spells.includes(s.uid);
        const prep = st.prepared.includes(s.uid);
        const star = cs.mode === "spellbook" ? `<button type="button" class="cc-star ${prep ? "on" : ""}" data-action="prepare" data-uid="${esc(s.uid)}" ${!on || (!prep && pFull) ? "disabled" : ""} title="Vorbereiten"><i class="fa-${prep ? "solid" : "regular"} fa-star"></i></button>` : "";
        html += this.#spellRow(s, { on, disabled: full && !on, action: "spell", block: "cls", sub: "spells", extra: star });
      }
      html += `${leveled.length ? "" : '<em class="cc-muted">Keine Zauber gefunden.</em>'}</div>`;
    }
    return html + `</section>`;
  }

  #extraSpellBlock(b, d) {
    let html = `<section class="cc-panel cc-spellblock"><h2 class="cc-h2"><i class="fa-solid fa-star"></i> ${esc(b.label)}</h2>`;
    const fixed = b.fixed.map((f) => this.catalog.spellByRef(f.uid)).filter(Boolean);
    if (fixed.length) html += `<div class="cc-fixed">Erhältst du automatisch: ${fixed.map((s) => `<a class="cc-ref" data-ref-kind="spell" data-ref="${esc(`${s.name}|${s.source}`)}">${esc(s.name)}</a>`).join(", ")}</div>`;
    if (b.ability && typeof b.ability === "object" && b.ability.choose) {
      const ch = { id: `${b.id}:ability`, type: "ability-select", label: "Zauberattribut", count: 1, from: b.ability.choose };
      const cur = this.cstate.choices[ch.id]?.[0];
      html += `<div class="cc-choice">${choiceHead("Zauberattribut für diese Zauber", cur ? 1 : 0, 1)}<div class="cc-chips">${b.ability.choose.map((a) => `<button type="button" class="cc-chip ${cur === a ? "on" : ""}" data-action="pick" data-choice="${esc(ch.id)}" data-value="${a}" data-max="1"><i class="${cur === a ? "fa-solid fa-circle-check" : "fa-regular fa-circle"}"></i> ${ABILITY_LABEL[a]}</button>`).join("")}</div></div>`;
    }
    b.choices.forEach((c, ci) => {
      const key = `${b.id}:${ci}`;
      const sel = this.cstate.spells[key] ?? [];
      const list = this.#spellView(dedupeByName(this.#filtered(this.catalog.list("spell").filter((s) => this.catalog.spellMatches(s, c.filter)))));
      const full = sel.length >= c.count;
      const what = c.filter.levels?.length === 1 ? (c.filter.levels[0] === 0 ? "Zaubertrick" : `Zauber des Grades ${c.filter.levels[0]}`) : "Zauber";
      const from = c.filter.classes ? ` aus der Liste: ${c.filter.classes.map(titleCase).join(", ")}` : "";
      html += `<div class="cc-choice cc-searchable">${choiceHead(`${c.count}× ${what}${from}`, sel.length, c.count)}
        <div class="cc-picklist" data-list="${esc(key)}">${list.map((s) => this.#spellRow(s, { on: sel.includes(s.uid), disabled: full && !sel.includes(s.uid), action: "spell", block: key, sub: String(c.count) })).join("") || '<em class="cc-muted">Keine passenden Zauber in den freigegebenen Quellen.</em>'}</div></div>`;
    });
    return html + `</section>`;
  }

  /* ---------------- Shop ---------------- */

  #money(d) {
    let cp = 0;
    const s = this.cstate;
    for (const scope of ["cls", "bg"]) {
      const rules = scope === "cls" ? d.clsRules : this.catalog.rulesSync(this.catalog.get(s.background.uid));
      if (!rules) continue;
      const st = s.equip[scope];
      if (st.mode === "gold") cp += rules.equipment?.wealthCp || st.gold || 0;
      else if (st.mode === "equip") for (const it of this.#chosenEquipment(scope, rules)) {
        if (it.kind === "value") cp += it.cp;
        if (it.contains) cp += it.contains;
      }
    }
    const spent = s.cart.reduce((a, c) => a + (this.#shopItem(c.uid)?.price ?? 0) * c.qty, 0);
    return { start: cp, spent, remaining: cp - spent };
  }

  /** Alle Einträge der gewählten Startausrüstung. */
  #chosenEquipment(scope, rules) { return chosenEquipment(this.cstate, scope, rules); }


  /** Kurzinfo in der Ladenzeile (RK bzw. Schaden). */
  #itemQuick(i) {
    if (i.origin === "5et") {
      const r = i.raw;
      if (r.ac != null) return `<i class="fa-solid fa-shield"></i> ${String(r.type).startsWith("S|") || r.type === "S" ? "+" : ""}${r.ac}`;
      if (r.dmg1) return `<i class="fa-solid fa-burst"></i> ${esc(r.dmg1)}`;
      return "";
    }
    const y = i.sys ?? {};
    if (y.armor?.value) return `<i class="fa-solid fa-shield"></i> ${y.typeValue === "shield" ? "+" : ""}${y.armor.value}`;
    const b = y.damage?.base;
    if (b?.number && b?.denomination) return `<i class="fa-solid fa-burst"></i> ${b.number}d${b.denomination}`;
    return "";
  }

  #shopItem(uid) {
    return (this.shop5et ?? []).find((i) => i.uid === uid) ?? (this.shopPackItems ?? []).find((i) => i.uid === uid) ?? null;
  }

  #stepShop(d) {
    const items = this.#filtered([...(this.shop5et ?? []), ...(this.shopPackItems ?? [])]);
    const cats = Object.entries(SHOP_CATEGORIES);
    const cur = this.shopCat;
    const inCat = items.filter((i) => cur === "all" || i.category === cur);
    const subs = cur === "all" ? [] : SUBTYPE_ORDER.filter((k) => inCat.some((i) => i.subtype === k));
    const sub = subs.includes(this.shopSub) ? this.shopSub : "all";
    const rank = (i) => { const r = SUBTYPE_ORDER.indexOf(i.subtype); return r < 0 ? 99 : r; };
    const shown = inCat.filter((i) => sub === "all" || i.subtype === sub).sort((a, b) => (cur === "all" ? 0 : rank(a) - rank(b)) || a.name.localeCompare(b.name));
    const money = d.money;
    const cart = this.cstate.cart.map((c) => ({ ...c, item: this.#shopItem(c.uid) })).filter((c) => c.item);
    const rows = shown.map((i) => {
      const inCart = this.cstate.cart.find((c) => c.uid === i.uid)?.qty ?? 0;
      const tooExpensive = i.price > money.remaining;
      const open = this.more.has(`shop|${i.uid}`);
      const tag = i.subtype ? `<span class="cc-itag cc-itag-${esc(i.subtype)}">${esc(SUBTYPE_LABEL[i.subtype] ?? i.subtype)}</span>` : (cur === "all" && SHOP_CATEGORIES[i.category] ? `<span class="cc-itag">${esc(SHOP_CATEGORIES[i.category].label)}</span>` : "");
      const quick = this.#itemQuick(i);
      return `<div class="cc-shoprow ${open ? "open" : ""}" data-search="${esc(lc(i.name))}">
        <button type="button" class="cc-info-btn" data-action="showMore" data-key="shop|${esc(i.uid)}" title="Details"><i class="fa-solid ${open ? "fa-chevron-up" : "fa-circle-info"}"></i></button>
        <span class="cc-shop-name" data-action="showMore" data-key="shop|${esc(i.uid)}">${esc(i.name)} ${sourceBadge(i)} ${tag}</span>
        <span class="cc-shop-quick">${quick}</span>
        <span class="cc-shop-weight">${i.weight ? `${i.weight} lb` : ""}</span>
        <span class="cc-shop-price">${formatCp(i.price)}</span>
        <button type="button" class="cc-btn small ${inCart ? "on" : ""}" data-action="cart" data-uid="${esc(i.uid)}" data-delta="1" ${tooExpensive ? "disabled title=\"Nicht genug Geld\"" : ""}><i class="fa-solid fa-cart-plus"></i>${inCart ? ` ${inCart}` : ""}</button>
        ${open ? `<div class="cc-pick-body cc-item-details">${this.catalog.itemDetailsHtml(i)}</div>` : ""}
      </div>`;
    }).join("");
    if (!this.cfg.shopMode || (!this.shop5et?.length && !this.shopPackItems?.length)) return `<p class="cc-muted">Der Spielleiter hat keinen Laden eingerichtet.</p>`;
    return `<div class="cc-shop">
      <div class="cc-shop-main">
        <div class="cc-shopcats"><button type="button" class="${cur === "all" ? "on" : ""}" data-action="shopCat" data-cat="all">Alles</button>
          ${cats.map(([k, c]) => `<button type="button" class="${cur === k ? "on" : ""}" data-action="shopCat" data-cat="${k}"><i class="fa-solid ${c.icon}"></i> ${esc(c.label)}</button>`).join("")}</div>
        ${subs.length > 1 ? `<div class="cc-shopcats cc-shopsubs"><button type="button" class="${sub === "all" ? "on" : ""}" data-action="shopSub" data-sub="all">Alle</button>${subs.map((k) => `<button type="button" class="${sub === k ? "on" : ""}" data-action="shopSub" data-sub="${k}">${esc(SUBTYPE_LABEL[k])}</button>`).join("")}</div>` : ""}
        ${sourceFilterBar(this, [...(this.shop5et ?? []), ...(this.shopPackItems ?? [])])}
        <div class="cc-shoplist cc-searchable" data-list="shop">${rows || '<em class="cc-muted">Nichts gefunden.</em>'}</div>
      </div>
      <aside class="cc-cart">
        <div class="cc-purse"><i class="fa-solid fa-coins"></i><div><span>Verfügbar</span><strong>${formatCp(money.remaining)}</strong><span class="cc-muted">Startgeld ${formatCp(money.start)}</span></div></div>
        <h3 class="cc-h3"><i class="fa-solid fa-cart-shopping"></i> Warenkorb</h3>
        ${cart.length ? `<ul class="cc-cartlist">${cart.map((c) => `<li><span>${esc(c.item.name)}</span>
          <span class="cc-qty"><button type="button" class="cc-round" data-action="cart" data-uid="${esc(c.uid)}" data-delta="-1"><i class="fa-solid fa-minus"></i></button>${c.qty}
          <button type="button" class="cc-round" data-action="cart" data-uid="${esc(c.uid)}" data-delta="1" ${c.item.price > money.remaining ? "disabled" : ""}><i class="fa-solid fa-plus"></i></button></span>
          <span class="cc-muted">${formatCp(c.item.price * c.qty)}</span></li>`).join("")}</ul>` : `<p class="cc-muted">Noch leer. Klicke beim Gegenstand auf <i class="fa-solid fa-cart-plus"></i>.</p>`}
        ${money.start === 0 ? `<p class="cc-hint">Du hast kein Startgeld gewählt. Wähle bei Hintergrund oder Klasse „Gold statt Ausrüstung“ oder lass die Startausrüstung vom Spielleiter vergeben.</p>` : ""}
      </aside></div>`;
  }

  /* ---------------- Zusammenfassung ---------------- */

  #stepSummary(d) {
    const s = this.cstate, c = this.catalog;
    const race = c.get(s.race.uid), sub = c.get(s.race.sub), bg = c.get(s.background.uid), cls = c.get(s.cls.uid), sc = c.get(s.cls.sub);
    const list = (m, type) => [...m.keys()].map((k) => valueLabel(type, k)).sort().join(", ") || "–";
    const skills = [...d.grants.skill.keys()].map((k) => `${valueLabel("skill", k)}${d.grants.expertise.has(k) ? " (Expertise)" : ""} ${signed(mod(d.final[SKILL_BY_KEY[k]?.ability] || 10) + d.prof * (d.grants.expertise.has(k) ? 2 : 1))}`).sort().join(", ") || "–";
    const origin = (key) => (key.startsWith("race") ? "Rasse" : key.startsWith("bg") ? "Hintergrund" : key.startsWith("bonus") ? "Bonustalent" : key.includes(":asi:") ? "Stufenaufstieg" : "Klasse");
    const feats = d.feats.map((f) => `<li class="${f.duplicate ? "cc-dup" : ""}">${f.duplicate ? '<i class="fa-solid fa-triangle-exclamation"></i> ' : ""}<strong>${esc(f.ent.name)}</strong>${f.option ? ` (${esc(titleCase(f.option))})` : ""} <span class="cc-muted">· ${origin(f.key)}</span></li>`).join("");
    const opts = [];
    for (const c of d.contribs) for (const ch of c.choices) {
      const vals = Array.isArray(this.cstate.choices[ch.id]) ? this.cstate.choices[ch.id] : [];
      if (ch.type === "optfeature") vals.forEach((u) => opts.push(`<li><strong>${esc(this.catalog.get(u)?.name ?? u)}</strong> <span class="cc-muted">· ${esc(ch.label)}</span></li>`));
      if (ch.type === "option") vals.forEach((v) => opts.push(`<li><strong>${esc(ch.options.find((o) => `${o.kind}::${o.ref}` === v)?.name ?? v)}</strong> <span class="cc-muted">· ${esc(ch.label)}</span></li>`));
      if (ch.type === "itemChoice") vals.forEach((u) => opts.push(`<li><strong>${esc(fromUuidSync(u)?.name ?? u)}</strong> <span class="cc-muted">· ${esc(ch.label)}</span></li>`));
    }
    const spells = this.#summarySpells(d);
    const equip = this.#summaryEquipment(d);
    const errors = d.problems.filter((p) => p.severity === "error");
    const warns = d.problems.filter((p) => p.severity === "warn");
    const stepLabel = (id) => STEPS.find((x) => x.id === id)?.label ?? id;
    const problemList = (arr, cls2) => arr.map((p) => `<li class="${cls2}"><span>${esc(p.text)}</span>${p.step && p.step !== "summary" ? `<button type="button" class="cc-link" data-action="goto" data-step="${p.step}">→ ${esc(stepLabel(p.step))}</button>` : ""}</li>`).join("");
    return `<div class="cc-summary">
      <div class="cc-sum-head">
        <img src="${esc(s.img || race?.img || "icons/svg/mystery-man.svg")}" alt="">
        <div><h2>${esc(s.name || "Namenloser Held")}</h2>
          <p>Stufe ${s.startLevel} ${esc(race ? `${race.name}${sub ? ` (${sub.displayName})` : ""}` : "?")} · ${esc(cls ? `${cls.name}${sc ? ` (${sc.name})` : ""}` : "?")} · Hintergrund: ${esc(bg?.name ?? "?")}</p>
          <div class="cc-sum-stats"><span><i class="fa-solid fa-heart"></i> ${d.hp || "–"} TP</span><span><i class="fa-solid fa-person-running"></i> ${esc(String(c.rulesSync(race)?.speed?.walk ?? 30))} ft</span><span><i class="fa-solid fa-graduation-cap"></i> Übung +${d.prof}</span><span><i class="fa-solid fa-coins"></i> ${formatCp(d.money.remaining)}</span></div>
        </div>
      </div>
      ${errors.length || warns.length ? `<div class="cc-check"><h3 class="cc-h3"><i class="fa-solid fa-list-check"></i> Charakterprüfung</h3><ul>${problemList(errors, "err")}${problemList(warns, "warn")}</ul>
        ${errors.length ? `<p class="cc-hint">Du kannst den Charakter trotzdem erstellen und die offenen Punkte später im Charakterbogen nachtragen.</p>` : ""}</div>`
        : `<div class="cc-check ok"><i class="fa-solid fa-circle-check"></i> Charakterprüfung bestanden – alles ist ausgefüllt.</div>`}
      <div class="cc-sum-grid">
        <section class="cc-panel"><h3 class="cc-h3">Attribute</h3>${abilityGrid(d.final, { bonus: d.bonus })}
          <div class="cc-facts"><div><span>Rettungswürfe</span><strong>${esc(list(d.grants.save, "save"))}</strong></div></div></section>
        <section class="cc-panel"><h3 class="cc-h3">Können</h3><div class="cc-facts">
          <div><span>Fertigkeiten</span><strong>${esc(skills)}</strong></div>
          <div><span>Werkzeuge</span><strong>${esc(list(d.grants.tool, "tool"))}</strong></div>
          <div><span>Sprachen</span><strong>${esc(list(d.grants.language, "language"))}</strong></div>
          <div><span>Rüstung</span><strong>${esc(list(d.grants.armor, "armor"))}</strong></div>
          <div><span>Waffen</span><strong>${esc([...d.grants.weapon.keys()].map((k) => (["sim", "mar"].includes(k) ? valueLabel("weapon", k) : this.#weaponName(k))).join(", ") || "–")}</strong></div>
          ${d.grants.resist.size ? `<div><span>Resistenzen</span><strong>${esc(list(d.grants.resist, "resist"))}</strong></div>` : ""}
          ${d.grants.mastery.size ? `<div><span>Waffenmeisterschaft</span><strong>${esc([...d.grants.mastery.keys()].map((k) => this.#weaponName(k)).join(", "))}</strong></div>` : ""}
        </div></section>
        <section class="cc-panel"><h3 class="cc-h3">Talente</h3>${feats ? `<ul class="cc-sumlist">${feats}</ul>` : '<p class="cc-muted">Keine Talente.</p>'}
          ${opts.length ? `<h3 class="cc-h3">Klassenoptionen</h3><ul class="cc-sumlist">${opts.join("")}</ul>` : ""}</section>
        <section class="cc-panel"><h3 class="cc-h3">Zauber</h3>${spells}</section>
        <section class="cc-panel wide"><h3 class="cc-h3">Ausrüstung</h3>${equip}</section>
      </div></div>`;
  }

  #summarySpells(d) {
    const names = (uids) => uids.map((u) => this.catalog.get(u)?.name).filter(Boolean).sort();
    const parts = [];
    const st = this.cstate.spells.cls;
    if (st) {
      if (st.cantrips?.length) parts.push(`<div><span>Zaubertricks</span><strong>${esc(names(st.cantrips).join(", "))}</strong></div>`);
      if (st.spells?.length) parts.push(`<div><span>Zauber</span><strong>${esc(names(st.spells).join(", "))}</strong></div>`);
    }
    for (const b of d.blocks.filter((x) => x.kind === "extra")) {
      const all = [...b.fixed.map((f) => this.catalog.spellByRef(f.uid)?.name), ...b.choices.flatMap((_, ci) => names(this.cstate.spells[`${b.id}:${ci}`] ?? []))].filter(Boolean);
      if (all.length) parts.push(`<div><span>${esc(b.label)}</span><strong>${esc(all.join(", "))}</strong></div>`);
    }
    return parts.length ? `<div class="cc-facts">${parts.join("")}</div>` : `<p class="cc-muted">Keine Zauber.</p>`;
  }

  #summaryEquipment(d) {
    const lines = [];
    for (const scope of ["bg", "cls"]) {
      const rules = scope === "cls" ? d.clsRules : this.catalog.rulesSync(this.catalog.get(this.cstate.background.uid));
      const st = this.cstate.equip[scope];
      if (!rules) continue;
      if (st.mode === "skip") { lines.push(`<li class="cc-muted">${scope === "cls" ? "Klasse" : "Hintergrund"}: übersprungen (Spielleiter vergibt Startwerte)</li>`); continue; }
      for (const it of this.#chosenEquipment(scope, rules)) {
        if (it.kind === "value") continue;
        const name = it.kind === "equipmentType" ? it.picks.map((p) => p.split("|")[0].replace(/^uuid:/, "")).join(", ") || `${EQUIPMENT_TYPE_LABEL[it.type] ?? it.type} (nicht gewählt)` : (it.name ?? this.catalog.itemByRef(it.uid)?.name ?? String(it.uid).split("|")[0]);
        lines.push(`<li>${it.qty > 1 && it.kind !== "equipmentType" ? `${it.qty}× ` : ""}${esc(titleCase(name))}</li>`);
      }
    }
    for (const c of this.cstate.cart) { const i = this.#shopItem(c.uid); if (i) lines.push(`<li>${c.qty > 1 ? `${c.qty}× ` : ""}${esc(i.name)} <span class="cc-muted">(gekauft)</span></li>`); }
    return lines.length ? `<ul class="cc-sumlist cols">${lines.join("")}</ul><p><i class="fa-solid fa-coins"></i> Restgeld: <strong>${formatCp(d.money.remaining)}</strong></p>` : `<p class="cc-muted">Keine Ausrüstung.</p>`;
  }

  /* -------------------------------------------- */
  /*  Verweise                                    */
  /* -------------------------------------------- */

  async #showRef(a, ev) {
    const kind = a.dataset.refKind, ref = a.dataset.ref;
    this.element.querySelector(".cc-pop")?.remove();
    let title = String(ref).split("|")[0], html = "", sub = "";
    if (ref.startsWith("Compendium.")) {
      const doc = await fromUuid(ref);
      if (doc) { title = doc.name; html = await (foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor).enrichHTML(doc.system?.description?.value ?? ""); }
    } else {
      const ent = this.catalog.resolveRef(kind, ref);
      if (ent) {
        title = ent.name;
        if (kind === "feat") {
          sub = [FEAT_CATEGORY[ent.category] ?? "", ent.prerequisite ? `Voraussetzung: ${ent.prerequisite.map((p) => [p.level ? `Stufe ${p.level.level ?? p.level}` : "", ...(p.ability ?? []).map((ab) => Object.entries(ab).map(([k, v]) => `${ABILITY_SHORT[k]} ${v}`).join("/"))].filter(Boolean).join(", ")).join(" oder ")}` : ""].filter(Boolean).join(" · ");
        }
        if (kind === "spell") sub = `${ent.level ? `Grad ${ent.level}` : "Zaubertrick"} · ${SCHOOL_LABEL[ent.school] ?? ""}`;
        html = this.catalog.html(ent.entries ?? []) + (ent.entriesHigherLevel ? this.catalog.html(ent.entriesHigherLevel) : "");
        if (!html && ent.packContents) html = `<p>Inhalt: ${ent.packContents.map((p) => (typeof p === "string" ? p : `${p.quantity ?? 1}× ${p.item ?? p.special}`).split("|")[0]).join(", ")}</p>`;
      } else html = `<p class="cc-muted">Keine Beschreibung gefunden.</p>`;
    }
    const pop = document.createElement("div");
    pop.className = "cc-pop";
    pop.innerHTML = `<header><strong>${esc(tr(title))}</strong>${sub ? `<span>${esc(tr(sub))}</span>` : ""}<button type="button" class="cc-pop-close"><i class="fa-solid fa-xmark"></i></button></header><div class="cc-pop-body">${html}</div>`;
    const root = this.element.querySelector(".cc-root") ?? this.element;
    root.append(pop);
    const r = root.getBoundingClientRect();
    const x = Math.min(ev.clientX - r.left + 8, r.width - 440);
    const y = Math.min(ev.clientY - r.top + 12, r.height - 320);
    pop.style.left = `${Math.max(8, x)}px`;
    pop.style.top = `${Math.max(8, y)}px`;
    pop.querySelector(".cc-pop-close").addEventListener("click", () => pop.remove());
    pop.querySelectorAll(".cc-ref").forEach((x2) => x2.addEventListener("click", (e2) => { e2.preventDefault(); e2.stopPropagation(); this.#showRef(x2, e2); }));
    setTimeout(() => {
      const off = (e) => { if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener("pointerdown", off, true); } };
      document.addEventListener("pointerdown", off, true);
    }, 0);
  }

  /* -------------------------------------------- */
  /*  Eingaben                                    */
  /* -------------------------------------------- */

  async #liveUpdate() {
    if (!this.catalog || !this.element) return;
    const ctx = await this._prepareContext();
    const d = ctx.d;
    if (!d) return;
    const msg = this.element.querySelector(".cc-nav-msg");
    if (msg) { msg.innerHTML = this.#navMsg(d); translateDom(msg); }
    const sheet = this.element.querySelector(".cc-sheet");
    if (sheet) { sheet.innerHTML = this.#renderMiniSheet(d); translateDom(sheet); }
    const folio = this.element.querySelector(".cc-folio");
    if (folio) {
      const steps = this.visibleSteps;
      const tools = folio.querySelector(".cc-tools");
      const tmp = document.createElement("div");
      tmp.innerHTML = this.#renderFolio(d, steps, steps.findIndex((x) => x.id === this.step));
      translateDom(tmp);
      folio.replaceChildren(...tmp.childNodes, ...(tools ? [tools] : []));
    }
    const fk = this.element.querySelector(".cc-fk-summary");
    if (fk) { fk.innerHTML = this.#footSummary(d); translateDom(fk); }
  }

  #navMsg(d) {
    const missing = d.problems.filter((p) => p.step === this.step && p.severity === "error");
    return missing.length ? `<i class="fa-solid fa-circle-info"></i> ${esc(missing[0].text)}${missing.length > 1 ? ` <span class="cc-muted">(+${missing.length - 1} weitere)</span>` : ""}` : "";
  }

  /** Werte aus Textfeldern übernehmen (falls noch kein input-Ereignis kam). */
  #syncInputs() {
    const root = this.element;
    if (!root) return;
    const n = root.querySelector('input[data-input="name"]');
    if (n) this.cstate.name = n.value;
    const img = root.querySelector('input[data-input="img"]');
    if (img) this.cstate.img = img.value.trim();
  }

  #onInput(ev, el) {
    const k = el.dataset.input;
    if (k === "name") { this.cstate.name = el.value; const nm = this.element.querySelector(".cc-ms-name, .cc-fo-name"); if (nm) nm.textContent = el.value || "Namenloser Held"; this.#save(); }
    else if (k === "img") { this.cstate.img = el.value.trim(); this.element.querySelector(".cc-img-preview img")?.setAttribute("src", this.cstate.img || "icons/svg/mystery-man.svg"); this.#save(); }
    else if (k === "formula") { this.cstate.stats.formula = el.value.trim() || this.cfg.rollFormula; this.#save(); }
  }

  async #onChange(ev, el) {
    const k = el.dataset.change;
    const s = this.cstate;
    if (k === "level") {
      s.startLevel = Number(el.value) || 1;
      // Stufenabhängige Wahlen prüfen
      for (const key of Object.keys(s.choices)) {
        const m = key.match(/^cls:(asi|expertise|pexp|mastery):(\d+)/);
        if (m && Number(m[2]) > s.startLevel) delete s.choices[key];
      }
    } else if (k === "array") s.stats.array[el.dataset.ability] = el.value === "" ? undefined : Number(el.value);
    else if (k === "assign") s.stats.assign[el.dataset.ability] = el.value === "" ? undefined : Number(el.value);
    else if (k === "manual") s.stats.base[el.dataset.ability] = Math.max(1, Math.min(30, Number(el.value) || 10));
    else if (k === "abilityPick") {
      const id = el.dataset.choice, alt = Number(el.dataset.alt), pi = Number(el.dataset.pick), si = Number(el.dataset.slot);
      const cur = s.choices[id]?.alt === alt ? s.choices[id] : { alt, picks: [] };
      cur.picks ??= [];
      cur.picks[pi] ??= [];
      cur.picks[pi][si] = el.value || null;
      s.choices[id] = cur;
    } else if (k === "swapOut") {
      const st = s.spells.swap ??= {};
      st[`${el.dataset.kind}Out`] = el.value || null;
      if (!el.value) st[`${el.dataset.kind}In`] = null;
    } else if (k === "equipPick") {
      s.equip[el.dataset.scope].picks[el.dataset.key] = el.value || null;
    }
    await this.#rerender();
  }

  /* -------------------------------------------- */
  /*  Aktionen                                    */
  /* -------------------------------------------- */

  #go(step) {
    this.cstate.visited[this.step] = true;
    this.step = step;
    this.cstate.visited[step] = this.cstate.visited[step] || false;
    this.search = "";
    this.showSources = false;
    this.element?.querySelector(".cc-pop")?.remove();
  }

  static async #onGoto(ev, target) { this.#go(target.dataset.step); await this.#rerender(); this.element.querySelector(".cc-scroll")?.scrollTo(0, 0); }

  /* ---------- Fokus: eine Frage nach der anderen ---------- */

  static FK_STEPS = new Set(["race", "background", "class", "lu-features"]);

  /** Zählt die Fragen des Schritts (oberste Auswahl-Blöcke) und zeigt in der Fokus-Ansicht nur die aktuelle. */
  #applyFokusPaging(root) {
    this.fkQ ??= {};
    this.fkCount ??= {};
    const scroll = root?.querySelector(".cc-layout-fokus .cc-scroll");
    if (!scroll) return;
    const step = this.step;
    const qs = CharacterCreator.FK_STEPS.has(step)
      ? [...scroll.querySelectorAll(".cc-choice")].filter((el) => !el.parentElement.closest(".cc-choice"))
      : [];
    const hasBase = step !== "lu-features";
    const n = (hasBase ? 1 : 0) + qs.length;
    this.fkCount[step] = Math.max(1, n);
    let q = Math.min(this.fkQ[step] ?? 0, this.fkCount[step] - 1);
    this.fkQ[step] = q;
    const counter = root.querySelector(".cc-fk-qcount");
    const title = root.querySelector(".cc-fk-title");
    const subT = root.querySelector(".cc-fk-sub");
    if (n > 1 && counter) counter.textContent = ` · Frage ${q + 1} von ${n}`;
    const active = hasBase ? (q === 0 ? null : qs[q - 1]) : qs[q];
    // Weiter-Knopf benennt die nächste Frage
    const next = root.querySelector('[data-action="next"] .cc-next-label');
    if (next && q < n - 1) next.textContent = "Nächste Frage";
    if (!active) { qs.forEach((el) => el.classList.add("cc-fk-hide")); return; }
    // Alles außer der aktiven Frage (und ihrem Weg nach oben) ausblenden
    let node = active;
    while (node && node !== scroll) {
      for (const sib of node.parentElement.children) if (sib !== node) sib.classList.add("cc-fk-hide");
      node = node.parentElement;
    }
    active.classList.add("cc-fk-active");
    const label = (active.querySelector(".cc-choice-label") ?? active.querySelector("h3, h4"))?.textContent?.trim();
    if (title && label) title.textContent = label;
    if (subT) subT.textContent = this.catalog?.get?.(step === "class" ? this.cstate.cls.uid : step === "race" ? this.cstate.race.uid : this.cstate.background.uid)?.name ?? "";
  }

  static async #onNext(ev, target) {
    const steps = this.visibleSteps;
    const i = steps.findIndex((s) => s.id === this.step);
    if (this.#layout() === "fokus" && (this.fkQ?.[this.step] ?? 0) < (this.fkCount?.[this.step] ?? 1) - 1) {
      this.fkQ[this.step] = (this.fkQ[this.step] ?? 0) + 1;
      await this.#rerender();
      this.element.querySelector(".cc-scroll")?.scrollTo(0, 0);
      return;
    }
    // Eingaben übernehmen und frisch prüfen (der Knopf kennt nur den Stand des letzten Zeichnens)
    this.#syncInputs();
    const ctx = await this._prepareContext();
    const missing = (ctx.d?.problems ?? []).filter((p) => p.step === this.step && p.severity === "error");
    if (missing.length) {
      const ok = await confirmDialog({
        window: { title: "Noch nicht alles ausgewählt" },
        content: `<p>In diesem Schritt fehlt noch etwas:</p><ul>${missing.map((p) => `<li>${esc(p.text)}</li>`).join("")}</ul><p>Trotzdem weitergehen? Du kannst später zurückkommen.</p>`,
        yes: { label: "Trotzdem weiter" }, no: { label: "Hier bleiben", default: true }
      });
      if (!ok) return;
    }
    if (i < steps.length - 1) { this.#go(steps[i + 1].id); await this.#rerender(); this.element.querySelector(".cc-scroll")?.scrollTo(0, 0); }
  }

  static async #onPrev() {
    const steps = this.visibleSteps;
    const i = steps.findIndex((s) => s.id === this.step);
    if (this.#layout() === "fokus" && (this.fkQ?.[this.step] ?? 0) > 0) {
      this.fkQ[this.step] -= 1;
      await this.#rerender();
      this.element.querySelector(".cc-scroll")?.scrollTo(0, 0);
      return;
    }
    if (i > 0) { this.#go(steps[i - 1].id); await this.#rerender(); }
  }

  static async #onToggleCard(ev, target) {
    if (ev.target.closest("button, a, select, input") && ev.target.closest("button, a, select, input") !== target) return;
    const slot = target.dataset.slot ?? this.step;
    const uid = target.dataset.uid;
    this.openCard[slot] = this.openCard[slot] === uid ? null : uid;
    const e = this.catalog.get(uid);
    if (e) await this.catalog.rules(e);
    await this.render();
    if (this.openCard[slot]) this.element.querySelector(`.cc-card[data-uid="${CSS.escape(uid)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  static async #onSelect(ev, target) {
    const { kind, uid } = target.dataset;
    const s = this.cstate;
    // Suche diente zum Finden des Eintrags – danach leeren, sonst filtert sie die Wahlen darunter (z. B. Kampfstile) weg
    this.search = "";
    // Fokus: nach dem Wählen gleich zur ersten Frage
    if (this.#layout() === "fokus" && ["race", "background", "class"].includes(kind)) { this.fkQ ??= {}; this.fkQ[this.step] = 1; }
    if (kind === "race") { if (s.race.uid !== uid) { s.race = { uid, sub: null }; clearChoices(s, "race"); } this.openCard.race = uid; }
    else if (kind === "subrace") { if (s.race.sub !== uid) { s.race.sub = uid; clearChoices(s, "race"); } }
    else if (kind === "background") { if (s.background.uid !== uid) { s.background = { uid }; clearChoices(s, "bg"); s.equip.bg = { mode: "equip", rows: {}, picks: {}, gold: null }; } this.openCard.background = uid; }
    else if (kind === "class") {
      if (s.cls.uid !== uid) { s.cls = { uid, sub: null }; clearChoices(s, "cls"); s.spells = Object.fromEntries(Object.entries(s.spells).filter(([k]) => !k.startsWith("cls") && !k.startsWith("sub"))); s.equip.cls = { mode: "equip", rows: {}, picks: {}, gold: null }; }
      this.openCard.class = uid;
    } else if (kind === "subclass") { if (s.cls.sub !== uid) { s.cls.sub = uid; for (const k of Object.keys(s.choices)) if (/^cls:(sopt|sic):/.test(k)) delete s.choices[k]; } this.openCard.subclass = null; }
    const e = this.catalog.get(uid);
    if (e) await this.catalog.rules(e);
    await this.#rerender();
  }

  static async #onPick(ev, target) {
    const { choice, value } = target.dataset;
    const max = Number(target.dataset.max) || 1;
    const s = this.cstate;
    // Sonderfälle: Bonustalent / ASI-Talent
    if (choice === "bonus:pick") { s.bonusFeat.uid = s.bonusFeat.uid === value ? null : value; clearChoices(s, "bonus"); return this.#rerender(); }
    const asi = choice.match(/^(cls:asi:\d+):pick$/);
    if (asi) { const cur = s.choices[asi[1]] ?? { mode: "feat" }; cur.feat = cur.feat === value ? null : value; s.choices[asi[1]] = cur; clearChoices(s, `${asi[1]}:feat`); return this.#rerender(); }
    let cur = Array.isArray(s.choices[choice]) ? [...s.choices[choice]] : [];
    if (cur.includes(value)) cur = cur.filter((x) => x !== value);
    else if (max === 1) cur = [value];
    else if (cur.length < max) cur.push(value);
    // Wahlen von Unter-Talenten zurücksetzen, wenn ein Talent abgewählt wird
    const prev = s.choices[choice] ?? [];
    prev.forEach((uid, j) => { if (!cur.includes(uid)) clearChoices(s, `${choice}:${j}`); });
    s.choices[choice] = cur;
    await this.#rerender();
  }

  static async #onAbilityAlt(ev, target) {
    this.cstate.choices[target.dataset.choice] = { alt: Number(target.dataset.alt), picks: [] };
    await this.#rerender();
  }

  static async #onStatMethod(ev, target) {
    const m = target.dataset.method;
    const s = this.cstate.stats;
    if (s.method === m) return;
    s.method = m;
    if (m === "pointbuy") s.base = Object.fromEntries(ABILITIES.map((a) => [a, 8]));
    if (m === "manual") s.base = Object.fromEntries(ABILITIES.map((a) => [a, Math.max(3, Math.min(20, baseScores({ stats: { ...s, method: "manual" } })[a] || 10))]));
    await this.#rerender();
  }

  static async #onPointBuy(ev, target) {
    const a = target.dataset.ability, delta = Number(target.dataset.delta);
    const s = this.cstate.stats;
    const v = s.base[a] + delta;
    if (POINT_BUY_COST[v] == null) return;
    const spent = pointBuySpent({ ...s.base, [a]: v });
    if (spent > this.cfg.pointBuy) return;
    s.base[a] = v;
    await this.#rerender();
  }

  static async #onRollStats() {
    const s = this.cstate.stats;
    if (this.cfg.rollAttempts && s.attempts >= this.cfg.rollAttempts) return;
    const formula = this.cfg.rollPlayerEdit ? (s.formula || this.cfg.rollFormula) : this.cfg.rollFormula;
    if (!Roll.validate(formula)) return notify.warn(`„${formula}“ ist keine gültige Würfelformel.`);
    const rolls = [];
    for (let i = 0; i < (this.cfg.rollCount || 6); i++) rolls.push(await new Roll(formula).evaluate());
    s.rolls = rolls.map((r) => ({ total: r.total, dice: r.dice.flatMap((dd) => dd.results.map((x) => ({ result: x.result, active: x.active !== false && !x.discarded }))) }));
    s.assign = {};
    s.attempts++;
    // Chatnachricht mit allen Würfen
    const name = this.cstate.name || game.user.name;
    const content = `<div class="ascandir-cc-chat">
      <header><i class="fa-solid fa-dice"></i> Attributswürfe ${this.cfg.rollAttempts ? `<span>(Versuch ${s.attempts}/${this.cfg.rollAttempts})</span>` : s.attempts > 1 ? `<span>(Versuch ${s.attempts})</span>` : ""}</header>
      <div class="cc-chat-formula">${esc(formula)} × ${rolls.length}</div>
      <ol>${s.rolls.map((r) => `<li><span class="cc-chat-dice">${r.dice.map((x) => `<span class="${x.active ? "" : "drop"}">${x.result}</span>`).join("")}</span><strong>${r.total}</strong></li>`).join("")}</ol>
      <footer>Summe ${s.rolls.reduce((a, r) => a + r.total, 0)}</footer></div>`;
    await ChatMessage.create({ speaker: { alias: name }, content: tr(content), rolls, flags: { [ID]: { statRoll: true } }, sound: CONFIG.sounds?.dice });
    await this.#rerender();
  }

  static async #onToggleSources() { this.showSources = !this.showSources; await this.render(); }

  static async #onToggleSource(ev, target) {
    const id = target.dataset.source;
    if (this.disabledSources.has(id)) this.disabledSources.delete(id); else this.disabledSources.add(id);
    await game.settings.set(ID, "playerSourceFilter", [...this.disabledSources]);
    await this.render();
  }

  #currentSourceIds() {
    const map = { race: "race", background: "background", class: "class", "lu-class": "class", feats: "feat", spells: "spell", shop: null };
    const k = map[this.step];
    const ents = k ? this.catalog.list(k) : [...(this.shop5et ?? []), ...(this.shopPackItems ?? [])];
    return [...new Set(ents.map((e) => e.source))];
  }

  static async #onSourcesAll() { for (const id of this.#currentSourceIds()) this.disabledSources.delete(id); await game.settings.set(ID, "playerSourceFilter", [...this.disabledSources]); await this.render(); }
  static async #onSourcesNone() { for (const id of this.#currentSourceIds()) this.disabledSources.add(id); await game.settings.set(ID, "playerSourceFilter", [...this.disabledSources]); await this.render(); }
  static async #onSourcesModern() {
    for (const id of this.#currentSourceIds()) { if (this.ft?.sources.isLegacy(id)) this.disabledSources.add(id); else this.disabledSources.delete(id); }
    await game.settings.set(ID, "playerSourceFilter", [...this.disabledSources]); await this.render();
  }

  static async #onEquipMode(ev, target) { this.cstate.equip[target.dataset.scope].mode = target.dataset.mode; await this.#rerender(); }

  static async #onEquipRow(ev, target) {
    if (ev.target.closest("select, a")) return;
    const st = this.cstate.equip[target.dataset.scope];
    st.rows[target.dataset.row] = target.dataset.letter;
    await this.#rerender();
  }

  static async #onRollGold(ev, target) {
    const r = await new Roll(target.dataset.formula).evaluate();
    this.cstate.equip[target.dataset.scope].gold = r.total * 100;
    await r.toMessage({ speaker: { alias: this.cstate.name || game.user.name }, flavor: "Startgold" });
    await this.#rerender();
  }

  static async #onSpell(ev, target) {
    const { block, uid, sub } = target.dataset;
    const s = this.cstate;
    if (block === "cls") {
      const st = s.spells.cls ??= { cantrips: [], spells: [], prepared: [] };
      const arr = st[sub];
      const cs = this.d.casting;
      const cap = sub === "cantrips" ? cs.cantrips : cs.mode === "spellbook" ? cs.spellbook : cs.mode === "known" ? cs.known : cs.prepared;
      const i = arr.indexOf(uid);
      if (i >= 0) { arr.splice(i, 1); if (sub === "spells") st.prepared = st.prepared.filter((x) => x !== uid); }
      else if (arr.length < cap) { arr.push(uid); if (sub === "spells" && cs.mode === "spellbook" && st.prepared.length < (cs.prepared ?? 0)) st.prepared.push(uid); }
    } else {
      const arr = s.spells[block] ??= [];
      const cap = Number(sub) || 1;
      const i = arr.indexOf(uid);
      if (i >= 0) arr.splice(i, 1);
      else if (cap === 1) s.spells[block] = [uid];
      else if (arr.length < cap) arr.push(uid);
    }
    await this.#rerender();
  }

  static async #onPrepare(ev, target) {
    const st = this.cstate.spells.cls;
    if (!st) return;
    const uid = target.dataset.uid;
    const i = st.prepared.indexOf(uid);
    if (i >= 0) st.prepared.splice(i, 1); else if (st.prepared.length < (this.d.casting.prepared ?? 0)) st.prepared.push(uid);
    await this.#rerender();
  }

  static async #onSpellTab(ev, target) { this.spellTab[target.dataset.block] = target.dataset.tab; this.search = ""; await this.render(); }

  static async #onCart(ev, target) {
    const { uid } = target.dataset;
    const delta = Number(target.dataset.delta);
    const cart = this.cstate.cart;
    const item = this.#shopItem(uid);
    let row = cart.find((c) => c.uid === uid);
    if (delta > 0 && item && item.price > this.d.money.remaining) return notify.warn("Dafür reicht dein Geld nicht.");
    if (!row && delta > 0) cart.push(row = { uid, qty: 0 });
    if (row) row.qty += delta;
    this.cstate.cart = cart.filter((c) => c.qty > 0);
    await this.#rerender();
  }

  static async #onShopCat(ev, target) { this.shopCat = target.dataset.cat; this.shopSub = "all"; await this.render(); }
  static async #onShopSub(ev, target) { this.shopSub = target.dataset.sub; await this.render(); }

  static async #onAsiMode(ev, target) {
    const id = target.dataset.choice;
    this.cstate.choices[id] = target.dataset.mode === "feat" ? { mode: "feat", feat: null } : { mode: "asi", picks: {} };
    clearChoices(this.cstate, `${id}:feat`);
    await this.#rerender();
  }

  static async #onAsiPoint(ev, target) {
    const id = target.dataset.choice, a = target.dataset.ability, delta = Number(target.dataset.delta);
    const cur = this.cstate.choices[id]?.mode === "asi" ? this.cstate.choices[id] : { mode: "asi", picks: {} };
    const used = Object.values(cur.picks).reduce((x, y) => x + Number(y || 0), 0);
    const n = Number(cur.picks[a] || 0) + delta;
    if (n < 0 || n > 2 || (delta > 0 && used >= 2)) return;
    cur.picks[a] = n;
    this.cstate.choices[id] = cur;
    await this.#rerender();
  }

  static async #onShowMore(ev, target) {
    const k = target.dataset.key;
    if (this.more.has(k)) this.more.delete(k); else this.more.add(k);
    const [kind, uid] = k.split("|");
    void kind;
    const e = this.catalog.get(k.split("|").slice(1).join("|")) ?? this.catalog.get(uid);
    if (e?.origin === "pack") await this.catalog.rules(e);
    await this.render();
  }

  static async #onPickImage() {
    const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    new FP({ type: "image", current: this.cstate.img, callback: (path) => { this.cstate.img = path; this.#rerender(); } }).render(true);
  }

  static async #onRestart() {
    if (this.mode === "rebuild" && this.actor) {
      const ok = await confirmDialog({
        window: { title: "Charakter zurücksetzen?" },
        content: `<p><strong>${esc(this.actor.name)}</strong> wird komplett zurückgesetzt – wie ein neuer Akteur:</p><p>Alle Gegenstände, Zauber, Merkmale, Klassen und Effekte werden gelöscht, Attribute, Übungen, Trefferpunkte, Geld und Erfahrung auf Anfang gesetzt.</p><p>Name, Bild, Token, Ordner und Zugriffsrechte bleiben. Das lässt sich nicht rückgängig machen.</p>`,
        yes: { label: "Ja, zurücksetzen" }, no: { label: "Abbrechen", default: true }
      });
      if (!ok) return;
      try {
        await resetActor(this.actor);
        notify.info(`${this.actor.name} wurde zurückgesetzt.`);
      } catch (e) {
        console.error(e);
        return notify.error(`Zurücksetzen fehlgeschlagen: ${e.message}`, { permanent: true });
      }
    } else {
      const ok = await confirmDialog({ window: { title: "Neu beginnen?" }, content: "<p>Alle bisherigen Eingaben werden verworfen.</p>", yes: { label: "Ja, neu beginnen" }, no: { label: "Abbrechen", default: true } });
      if (!ok) return;
    }
    this.cstate = newState(this.#stateSettings());
    if (this.mode === "rebuild" && this.actor) this.#prefillFromActor();
    this.step = "name";
    this.openCard = {};
    await game.user.unsetFlag(ID, this.draftKey ?? "draft");
    await this.render();
  }

  static async #onReload() { this.loading = null; this.catalog = null; await this.render(); }

  static async #onCreate() {
    if (this.mode === "levelup") return this.#finishLevelUp();
    this.#syncInputs();
    const d = (await this._prepareContext()).d ?? this.d;
    const errors = d.problems.filter((p) => p.severity === "error");
    if (!this.cstate.name.trim()) { notify.warn("Bitte gib deinem Charakter zuerst einen Namen."); this.#go("name"); return this.render(); }
    if (!this.cstate.cls.uid) { notify.warn("Bitte wähle zuerst eine Klasse."); this.#go("class"); return this.render(); }
    if (errors.length) {
      const ok = await confirmDialog({
        window: { title: "Offene Punkte" },
        content: `<p>Es sind noch ${errors.length} Punkte offen:</p><ul>${errors.map((p) => `<li>${esc(p.text)}</li>`).join("")}</ul><p>Trotzdem erstellen? Fehlendes kannst du später im Charakterbogen ergänzen.</p>`,
        yes: { label: "Trotzdem erstellen" }, no: { label: "Zurück", default: true }
      });
      if (!ok) return;
    }
    if (this.mode === "rebuild") {
      const ok = await confirmDialog({
        window: { title: "Charakter anpassen" },
        content: `<p><strong>${esc(this.actor.name)}</strong> wird neu aufgebaut.</p><p>Ersetzt werden: Klasse, Unterklasse, Spezies, Hintergrund, Talente &amp; Merkmale, Zauber, Attribute, Übungen und Sprachen.</p><p>Das Inventar bleibt erhalten, neue Startausrüstung kommt dazu.</p>`,
        yes: { label: "Charakter übernehmen" }, no: { label: "Abbrechen", default: true }
      });
      if (!ok) return;
    }
    const btn = this.element.querySelector('[data-action="create"]');
    if (btn) { btn.disabled = true; btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${this.mode === "rebuild" ? "Wird übernommen …" : "Wird erstellt …"}`; }
    try {
      const actor = this.mode === "rebuild" ? await rebuildCharacter(this, d, this.actor) : await buildCharacter(this, d);
      if (actor) {
        await game.user.unsetFlag(ID, this.draftKey ?? "draft");
        notify.info(`${actor.name} wurde erstellt!`);
        this.cstate = newState(this.#stateSettings());
        this.step = "name";
        await this.close();
        actor.sheet?.render(true);
      }
    } catch (e) {
      console.error(e);
      notify.error(`Der Charakter konnte nicht erstellt werden: ${e.message}`);
      if (btn) { btn.disabled = false; btn.innerHTML = `<i class="fa-solid fa-feather-pointed"></i> Charakter erstellen`; }
    }
  }


  /* -------------------------------------------- */
  /*  Stufenaufstieg                              */
  /* -------------------------------------------- */

  #renderLuSheet(d) {
    const lu = this.lu, a = this.actor;
    const t = lu.target;
    const classes = lu.classes.map((c) => `${c.name} ${c.itemId === t?.itemId ? `${c.level} → ${c.level + 1}` : c.level}`);
    if (t && !t.itemId) classes.push(`${this.catalog.get(t.uid)?.name ?? "?"} 1 (neu)`);
    const hpNow = Number(a.system.attributes?.hp?.max ?? a.system.attributes?.hp?.value) || 0;
    const line = (icon, label, val) => `<div class="cc-ms-line"><i class="fa-solid ${icon}"></i><span>${esc(label)}</span><strong>${val}</strong></div>`;
    return `<div class="cc-ms">
      <div class="cc-ms-portrait"><img src="${esc(a.img || "icons/svg/mystery-man.svg")}" alt=""></div>
      <div class="cc-ms-name">${esc(a.name)}</div>
      <div class="cc-ms-sub">Stufe ${lu.total}${t ? ` → <strong>${lu.total + 1}</strong>` : ""}</div>
      ${abilityGrid(d.final, { bonus: d.bonus })}
      ${line("fa-shield-halved", "Klassen", esc(classes.join(" / ")) || "–")}
      ${line("fa-heart", "Trefferpunkte (max.)", `${hpNow}${d.hpGain ? ` <span class="cc-good">+${d.hpGain}</span>` : ""}`)}
      ${line("fa-graduation-cap", "Übungsbonus", `+${profBonus(t ? lu.total + 1 : lu.total)}`)}
      <div class="cc-ms-problems">${d.problems.filter((p) => p.severity === "error").length
        ? `<i class="fa-solid fa-list-check"></i> ${d.problems.filter((p) => p.severity === "error").length} offene Punkte`
        : `<i class="fa-solid fa-circle-check"></i> Bereit zum Aufstieg`}</div></div>`;
  }

  #mcProblems(ent) {
    if (!this.cfg.mcPrereq) return [];
    const out = [];
    const scores = this.lu.scores;
    const own = this.catalog.rulesSync(ent)?.mcRequirements ?? ent.raw?.multiclassing?.requirements;
    const p1 = mcRequirementProblem(own, scores);
    if (p1) out.push(`${ent.name} braucht ${p1}`);
    for (const c of this.lu.classes) {
      const req = this.catalog.rulesSync(c.ent)?.mcRequirements;
      const p2 = mcRequirementProblem(req, scores);
      if (p2) out.push(`deine Klasse ${c.name} braucht ${p2}`);
    }
    return out;
  }

  #stepLuClass(d) {
    const lu = this.lu;
    if (!lu.classes.length) return `<div class="cc-panel"><p>Dieser Charakter hat noch keine Klasse. Nutze für neue Charaktere den Charaktercreator.</p></div>`;
    if (lu.total >= 20) return `<div class="cc-panel"><p><strong>${esc(this.actor.name)}</strong> hat bereits Stufe 20 erreicht – höher geht es nicht.</p></div>`;
    const t = lu.target;
    const cur = lu.classes.map((c) => `${c.name} ${c.level}${c.subItem ? ` (${c.subItem.name})` : ""}`).join(" / ");
    let html = `<div class="cc-intro"><div class="cc-intro-icon"><i class="fa-solid fa-arrow-up-right-dots"></i></div><div>
      <h2>Zeit für Stufe ${lu.total + 1}!</h2><p><strong>${esc(this.actor.name)}</strong> ist zurzeit Stufe ${lu.total}: ${esc(cur)}.</p>
      <p class="cc-muted">Wähle, in welcher Klasse die neue Stufe dazukommt. Du kannst deine bisherige Klasse steigern oder eine neue Klasse beginnen (Mehrklassen).</p></div></div>
      <h3 class="cc-h3"><i class="fa-solid fa-angles-up"></i> Bisherige Klasse steigern</h3><div class="cc-luclasses">`;
    for (const c of lu.classes) {
      const r = this.catalog.rulesSync(c.ent);
      const N = c.level + 1;
      const gains = (r?.features ?? []).filter((f) => f.level === N && !f.gainSubclass).map((f) => f.name);
      const subGains = (this.catalog.rulesSync(c.subEnt)?.features ?? []).filter((f) => f.level === N).map((f) => f.name);
      if (!c.subEnt && r && N >= (r.subclassLevel ?? 3)) gains.push(`${r.subclassTitle ?? "Unterklasse"} wählen`);
      const on = t?.itemId === c.itemId;
      html += `<button type="button" class="cc-lucard ${on ? "on" : ""}" data-action="luPick" data-uid="${esc(c.ent.uid)}" data-item="${c.itemId}">
        <div class="cc-lucard-top"><strong>${esc(c.name)}</strong><span class="cc-lulevel">${c.level} <i class="fa-solid fa-arrow-right"></i> ${N}</span></div>
        <span class="cc-muted">${c.subItem ? esc(c.subItem.name) : ""}${c.ent.fromActor ? " · Regeln aus dem Charakter" : ""}</span>
        <span class="cc-lugains">${[...gains, ...subGains].length ? `Neu: ${esc([...gains, ...subGains].join(", "))}` : "Keine neuen Klassenmerkmale auf dieser Stufe"}</span>
        ${on ? '<span class="cc-selected-badge"><i class="fa-solid fa-check"></i> Gewählt</span>' : ""}</button>`;
    }
    html += `</div>`;
    if (this.cfg.allowMulticlass) {
      const owned = new Set(lu.classes.map((c) => lc(c.name)));
      const list = this.#filtered(this.catalog.list("class").filter((c) => !owned.has(lc(c.name)))).sort((a, b) => a.name.localeCompare(b.name) || (a.legacy ? 1 : 0) - (b.legacy ? 1 : 0));
      html += `<h3 class="cc-h3"><i class="fa-solid fa-code-branch"></i> Neue Klasse beginnen (Mehrklassen)</h3>
        <p class="cc-hint">Du bekommst Stufe 1 der neuen Klasse – aber nur einen Teil ihrer Übungen. Für Mehrklassen musst du meist Mindestwerte (z. B. 13) in den Hauptattributen erfüllen.</p>
        ${sourceFilterBar(this, this.catalog.list("class"))}<div class="cc-cards cc-searchable">`;
      for (const c of list) {
        const probs = this.#mcProblems(c);
        const open = this.openCard["lu-class"] === c.uid;
        const on = t?.uid === c.uid && !t.itemId;
        const r = this.catalog.rulesSync(c);
        let body = "";
        if (open && r) {
          const mp = r.mcProfs ?? {};
          const rows = [];
          if (mp.armor?.fixed?.length) rows.push(["Rüstung", mp.armor.fixed.map((k) => valueLabel("armor", k)).join(", ")]);
          if (mp.weapon?.fixed?.length) rows.push(["Waffen", mp.weapon.fixed.map((k) => valueLabel("weapon", k)).join(", ")]);
          if (mp.skill?.choices?.length) rows.push(["Fertigkeiten", `${mp.skill.choices.reduce((a, x) => a + x.count, 0)} nach Wahl`]);
          if (mp.tool?.fixed?.length || mp.tool?.choices?.length) rows.push(["Werkzeuge", [...(mp.tool.fixed ?? []).map((k) => valueLabel("tool", k)), ...(mp.tool.choices ?? []).map((x) => `${x.count} nach Wahl`)].join(", ")]);
          body = `${probs.length ? `<p class="cc-warn-text"><i class="fa-solid fa-triangle-exclamation"></i> Voraussetzung nicht erfüllt: ${esc(probs.join("; "))}</p>` : `<p class="cc-good"><i class="fa-solid fa-circle-check"></i> Voraussetzungen erfüllt.</p>`}
            <h3 class="cc-h3">Das bekommst du beim Einstieg</h3>
            ${rows.length ? `<div class="cc-facts">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>` : '<p class="cc-muted">Keine zusätzlichen Übungen.</p>'}
            <div class="cc-traits">${(r.features ?? []).filter((f) => f.level === 1).map((f) => `<details class="cc-trait"><summary><span class="cc-lv">1</span> ${esc(f.name)}</summary>${f.entries?.length ? this.catalog.html(f.entries) : (f.html ?? "")}</details>`).join("")}</div>
            ${on ? `<div class="cc-chosen-bar"><i class="fa-solid fa-circle-check"></i> Gewählt</div>` : `<div class="cc-select-bar"><button type="button" class="cc-btn primary" data-action="luPick" data-uid="${esc(c.uid)}" ${probs.length ? "disabled" : ""}><i class="fa-solid fa-check"></i> Als neue Klasse wählen</button></div>`}`;
        }
        const meta = `${r ? `Trefferwürfel W${r.hd}` : ""}${probs.length ? ` · <span class="cc-warn-text">Voraussetzung fehlt</span>` : ""}`;
        html += entityCard(c, { open, selected: on, thumb: false, meta, body }).replace('data-action="toggleCard"', 'data-action="toggleCard" data-slot="lu-class"');
      }
      html += `</div>`;
    }
    return html;
  }

  #stepLuHp(d) {
    const lu = this.lu, t = lu.target;
    if (!t) return `<p class="cc-muted">Wähle zuerst eine Klasse.</p>`;
    const hd = t.hd;
    const avg = Math.floor(hd / 2) + 1;
    const conMod = mod(d.final.con);
    const allowed = this.cfg.luHp ?? { max: true, avg: true, roll: true };
    const opt = (m, label, val, icon, hint) => allowed[m] ? `<button type="button" class="cc-method ${lu.hp.method === m ? "on" : ""}" data-action="luHp" data-method="${m}"><i class="fa-solid ${icon}"></i><strong>${label}${val != null ? `: ${val}` : ""}</strong><span>${hint}</span></button>` : "";
    return `<div class="cc-panel"><p>Dein Trefferwürfel für <strong>${esc(this.catalog.get(t.uid)?.name ?? "")}</strong> ist ein <strong>W${hd}</strong>. Dazu kommt dein Konstitutionsmodifikator (${signed(conMod)}).</p>
      <div class="cc-methods">
        ${opt("max", "Maximum", hd, "fa-arrow-up", "Volle Punkte – sehr großzügig.")}
        ${opt("avg", "Durchschnitt", avg, "fa-scale-balanced", "Fester Wert, kein Risiko.")}
        ${opt("roll", "Würfeln", lu.hp.method === "roll" ? lu.hp.value : null, "fa-dice", lu.hp.method === "roll" ? "Klicke nochmal, um neu zu würfeln." : "Glück oder Pech – der Wurf erscheint im Chat.")}
      </div>
      ${lu.hp.value != null ? `<div class="cc-hpresult"><i class="fa-solid fa-heart"></i> ${lu.hp.value} ${signed(conMod)} = <strong>+${d.hpGain} Trefferpunkte</strong></div>` : ""}</div>`;
  }

  #stepLuFeatures(d) {
    const lu = this.lu, t = lu.target;
    if (!t) return `<p class="cc-muted">Wähle zuerst eine Klasse.</p>`;
    const clsEnt = this.catalog.get(t.uid);
    const r = d.clsRules;
    let html = `<p class="cc-lead">Das bekommst du mit <strong>${esc(clsEnt.name)} Stufe ${lu.newClassLevel}</strong>:</p>`;
    if (lu.isNew) {
      const fixed = [];
      for (const type of ["armor", "weapon", "skill", "tool"]) for (const k of r.mcProfs?.[type]?.fixed ?? []) fixed.push(valueLabel(type, k));
      if (fixed.length) html += `<div class="cc-fixed"><i class="fa-solid fa-plus"></i> Neue Übung: ${fixed.map((x) => `<span class="cc-pill">${esc(x)}</span>`).join(" ")}</div>`;
    }
    html += d.features.length
      ? `<div class="cc-traits">${d.features.map((f) => `<details class="cc-trait"><summary><span class="cc-lv">${f.level}</span> ${esc(f.name)} <span class="cc-muted">· ${esc(f.from)}</span></summary>${f.entries?.length ? this.catalog.html(f.entries) : (f.html ?? "")}</details>`).join("")}</div>`
      : `<p class="cc-muted">Auf dieser Stufe kommen keine neuen Merkmale dazu${d.casting ? " – aber neue Zauber" : ""}.</p>`;
    const c = d.contribs.find((x) => x.key === "cls");
    if (c?.choices.length) {
      html += `<div class="cc-choices"><h3 class="cc-h3"><i class="fa-solid fa-hand-pointer"></i> Deine Auswahl</h3>`;
      for (const ch of c.choices) html += ch.type === "subclass" ? this.#subclassPicker(clsEnt, r, d) : this.#renderChoice(ch, d, c);
      html += `</div>`;
    }
    return html;
  }

  #stepLuSummary(d) {
    const lu = this.lu, t = lu.target;
    if (!t) return `<p class="cc-muted">Wähle zuerst eine Klasse.</p>`;
    const clsEnt = this.catalog.get(t.uid);
    const sc = this.catalog.get(this.cstate.cls.sub);
    const newOf = (type) => [...d.grants[type].keys()].filter((k) => !lu.grants[type].has(k));
    const ab = ABILITIES.filter((a) => d.final[a] !== lu.scores[a]).map((a) => `${ABILITY_LABEL[a]} ${lu.scores[a]} → ${d.final[a]}`);
    const profs = [
      ["Fertigkeiten", newOf("skill").map((k) => valueLabel("skill", k))],
      ["Expertise", newOf("expertise").map((k) => valueLabel("skill", k))],
      ["Werkzeuge", newOf("tool").map((k) => valueLabel("tool", k))],
      ["Sprachen", newOf("language").map((k) => valueLabel("language", k))],
      ["Rüstung", newOf("armor").map((k) => valueLabel("armor", k))],
      ["Waffen", newOf("weapon").map((k) => (["sim", "mar"].includes(k) ? valueLabel("weapon", k) : this.#weaponName(k)))],
      ["Waffenmeisterschaft", newOf("mastery").map((k) => this.#weaponName(k))]
    ].filter(([, v]) => v.length);
    const feats = d.feats.map((f) => `<li class="${f.duplicate ? "cc-dup" : ""}">${f.duplicate ? '<i class="fa-solid fa-triangle-exclamation"></i> ' : ""}<strong>${esc(f.ent.name)}</strong></li>`).join("");
    const opts = [];
    for (const c of d.contribs) for (const ch of c.choices) {
      const vals = Array.isArray(this.cstate.choices[ch.id]) ? this.cstate.choices[ch.id] : [];
      if (ch.type === "optfeature") vals.forEach((u) => opts.push(this.catalog.get(u)?.name ?? u));
      if (ch.type === "option") vals.forEach((v) => opts.push(ch.options.find((o) => `${o.kind}::${o.ref}` === v)?.name ?? v));
      if (ch.type === "itemChoice") vals.forEach((u) => opts.push(fromUuidSync(u)?.name ?? u));
    }
    const spellNames = [...(this.cstate.spells.cls?.cantrips ?? []), ...(this.cstate.spells.cls?.spells ?? []), ...Object.entries(this.cstate.spells).filter(([k]) => !["cls", "swap"].includes(k)).flatMap(([, v]) => v)].map((u) => this.catalog.get(u)?.name).filter(Boolean);
    const sw = this.cstate.spells.swap ?? {};
    const swaps = [["cantripOut", "cantripIn"], ["spellOut", "spellIn"]].filter(([o, i]) => sw[o] && sw[i])
      .map(([o, i]) => `${this.lu.ownedSpells.find((x) => x.id === sw[o])?.name ?? "?"} → ${this.catalog.get(sw[i])?.name ?? "?"}`);
    const errors = d.problems.filter((p) => p.severity === "error"), warns = d.problems.filter((p) => p.severity === "warn");
    const stepLabel = (id) => ALL_STEPS.find((x) => x.id === id)?.label ?? id;
    const plist = (arr, cls2) => arr.map((p) => `<li class="${cls2}"><span>${esc(p.text)}</span>${p.step && p.step !== "lu-summary" ? `<button type="button" class="cc-link" data-action="goto" data-step="${p.step}">→ ${esc(stepLabel(p.step))}</button>` : ""}</li>`).join("");
    return `<div class="cc-summary">
      <div class="cc-sum-head"><img src="${esc(this.actor.img)}" alt=""><div><h2>${esc(this.actor.name)}</h2>
        <p>Stufe ${lu.total} → <strong>${lu.total + 1}</strong> · ${esc(clsEnt.name)} ${lu.newClassLevel}${lu.isNew ? " (neue Klasse)" : ""}${sc ? ` · ${esc(sc.name)}` : ""}</p>
        <div class="cc-sum-stats"><span><i class="fa-solid fa-heart"></i> +${d.hpGain} TP</span><span><i class="fa-solid fa-graduation-cap"></i> Übung +${d.prof}</span></div></div></div>
      ${errors.length || warns.length ? `<div class="cc-check"><h3 class="cc-h3"><i class="fa-solid fa-list-check"></i> Prüfung</h3><ul>${plist(errors, "err")}${plist(warns, "warn")}</ul></div>` : `<div class="cc-check ok"><i class="fa-solid fa-circle-check"></i> Alles ausgewählt – bereit zum Aufstieg.</div>`}
      <div class="cc-sum-grid">
        <section class="cc-panel"><h3 class="cc-h3">Neue Merkmale</h3>${d.features.length ? `<ul class="cc-sumlist">${d.features.map((f) => `<li>${esc(f.name)}</li>`).join("")}</ul>` : '<p class="cc-muted">Keine.</p>'}
          ${opts.length ? `<h3 class="cc-h3">Gewählte Optionen</h3><ul class="cc-sumlist">${opts.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}</section>
        <section class="cc-panel"><h3 class="cc-h3">Werte & Übungen</h3><div class="cc-facts">
          ${ab.length ? `<div><span>Attribute</span><strong>${esc(ab.join(", "))}</strong></div>` : ""}
          ${profs.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v.join(", "))}</strong></div>`).join("") || (ab.length ? "" : '<p class="cc-muted">Keine Änderungen.</p>')}</div></section>
        <section class="cc-panel"><h3 class="cc-h3">Talente</h3>${feats ? `<ul class="cc-sumlist">${feats}</ul>` : '<p class="cc-muted">Keine neuen Talente.</p>'}</section>
        <section class="cc-panel"><h3 class="cc-h3">Neue Zauber</h3>${spellNames.length ? `<p>${esc(spellNames.join(", "))}</p>` : '<p class="cc-muted">Keine.</p>'}
          ${swaps.length ? `<h3 class="cc-h3">Getauscht</h3><ul class="cc-sumlist">${swaps.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</section>
      </div></div>`;
  }

  #swapBlock(d) {
    const sw = d.swap;
    const st = this.cstate.spells.swap ?? {};
    const clsEnt = this.catalog.get(this.cstate.cls.uid);
    const all = this.#filtered(this.catalog.classSpellList(clsEnt, d.clsRules, { maxLevel: sw.maxLevel }));
    const chosenNew = [...(this.cstate.spells.cls?.cantrips ?? []), ...(this.cstate.spells.cls?.spells ?? [])];
    const avail = all.filter((sp) => !this.lu.spellNames.has(lc(sp.name)) && !chosenNew.includes(sp.uid));
    const part = (kind, owned, cantrip) => {
      const outKey = `${kind}Out`, inKey = `${kind}In`;
      const out = st[outKey];
      const options = owned.map((o) => `<option value="${o.id}" ${out === o.id ? "selected" : ""}>${esc(o.name)}${o.level ? ` (Grad ${o.level})` : ""}</option>`).join("");
      let html = `<div class="cc-choice cc-searchable">${choiceHead(cantrip ? "Einen Zaubertrick austauschen" : "Einen Zauber austauschen", out && st[inKey] ? 1 : 0, out ? 1 : 0, "Optional – du darfst beim Stufenaufstieg einen tauschen.")}`;
      if (!owned.length) return html + `<p class="cc-muted">Keine ${cantrip ? "Zaubertricks" : "Zauber"} dieser Klasse auf dem Bogen gefunden.</p></div>`;
      html += `<label class="cc-field inline"><span>Vergessen:</span><select data-change="swapOut" data-kind="${kind}"><option value="">– nichts tauschen –</option>${options}</select></label>`;
      if (out) {
        const list = avail.filter((sp) => (cantrip ? sp.level === 0 : sp.level > 0)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
        html += `<p class="cc-hint">Stattdessen lernen:</p><div class="cc-picklist cc-searchable" data-list="swap-${kind}">`;
        let lastLv = null;
        for (const sp of list) {
          if (!cantrip && sp.level !== lastLv) { html += `<div class="cc-lvhead">Grad ${sp.level}</div>`; lastLv = sp.level; }
          html += this.#spellRow(sp, { on: st[inKey] === sp.uid, disabled: false, action: "swap", block: "swap", sub: inKey });
        }
        html += `${list.length ? "" : '<em class="cc-muted">Keine passenden Zauber gefunden.</em>'}</div>`;
      }
      return html + `</div>`;
    };
    let html = `<section class="cc-panel cc-spellblock"><h2 class="cc-h2"><i class="fa-solid fa-right-left"></i> Zauber austauschen</h2>`;
    if (sw.cantrip) html += part("cantrip", sw.cantrips, true);
    if (sw.spell) html += part("spell", sw.spells, false);
    return html + `</section>`;
  }

  static async #onSwap(ev, target) {
    const st = this.cstate.spells.swap ??= {};
    const k = target.dataset.sub;
    st[k] = st[k] === target.dataset.uid ? null : target.dataset.uid;
    await this.render();
  }

  static async #onLuPick(ev, target) {
    await this.#pickLuClass(target.dataset.uid, target.dataset.item || null);
    await this.render();
  }

  async #pickLuClass(uid, itemId) {
    const lu = this.lu;
    const ent = this.catalog.get(uid);
    if (!ent) return;
    await this.catalog.rules(ent);
    const existing = itemId ? lu.classes.find((c) => c.itemId === itemId) : null;
    const r = this.catalog.rulesSync(ent);
    lu.target = { uid, itemId, identifier: existing?.identifier ?? null, subEnt: existing?.subEnt ?? null, hd: existing?.hd ?? r?.hd ?? 8 };
    lu.isNew = !existing;
    lu.newClassLevel = existing ? existing.level + 1 : 1;
    lu.hp = { method: null, value: null };
    const allowed = Object.entries(this.cfg.luHp ?? {}).filter(([, v]) => v).map(([k]) => k);
    if (allowed.length === 1 && allowed[0] !== "roll") lu.hp = { method: allowed[0], value: allowed[0] === "max" ? lu.target.hd : Math.floor(lu.target.hd / 2) + 1 };
    this.cstate.cls = { uid, sub: existing?.subEnt?.uid ?? null };
    this.cstate.startLevel = lu.total + 1;
    this.cstate.choices = {};
    this.cstate.spells = {};
    this.openCard["lu-class"] = null;
  }

  static async #onLuHp(ev, target) {
    const lu = this.lu;
    const m = target.dataset.method;
    const hd = lu.target?.hd ?? 8;
    if (m === "max") lu.hp = { method: m, value: hd };
    else if (m === "avg") lu.hp = { method: m, value: Math.floor(hd / 2) + 1 };
    else {
      const r = await new Roll(`1d${hd}`).evaluate();
      lu.hp = { method: "roll", value: r.total };
      await r.toMessage({ speaker: { alias: this.actor.name }, flavor: `Trefferpunkte für Stufe ${lu.total + 1} (W${hd})` });
    }
    await this.render();
  }

  async #finishLevelUp() {
    const d = this.d;
    if (!this.lu.target) { notify.warn("Wähle zuerst eine Klasse."); this.#go("lu-class"); return this.render(); }
    if (this.lu.hp.value == null) { notify.warn("Lege zuerst die Trefferpunkte fest."); this.#go("lu-hp"); return this.render(); }
    const errors = d.problems.filter((p) => p.severity === "error");
    if (errors.length) {
      const ok = await confirmDialog({
        window: { title: "Offene Punkte" },
        content: `<p>Es sind noch ${errors.length} Punkte offen:</p><ul>${errors.map((p) => `<li>${esc(p.text)}</li>`).join("")}</ul><p>Trotzdem aufsteigen?</p>`,
        yes: { label: "Trotzdem aufsteigen" }, no: { label: "Zurück", default: true }
      });
      if (!ok) return;
    }
    const btn = this.element.querySelector('[data-action="create"]');
    if (btn) { btn.disabled = true; btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Wird angewendet …`; }
    try {
      await applyLevelUp(this, d);
      notify.info(`${this.actor.name} ist jetzt Stufe ${this.cstate.startLevel}!`);
      CharacterCreator.forgetLevelUp(this.actor.id);
      await this.close();
      this.actor.sheet?.render(true);
    } catch (e) {
      console.error(e);
      notify.error(`Der Aufstieg konnte nicht angewendet werden: ${e.message}`);
      if (btn) { btn.disabled = false; btn.innerHTML = `<i class="fa-solid fa-arrow-up-right-dots"></i> Aufstieg abschließen`; }
    }
  }

  /* Zugriff für build.js */
  chosenEquipment(scope, rules) { return this.#chosenEquipment(scope, rules); }
  shopItem(uid) { return this.#shopItem(uid); }
}

/** Fehler sichtbar machen (Foundry schreibt sie sonst nur in die Konsole). */
function reportError(e) {
  console.error(`${ID} |`, e);
  notify.error(`Charaktercreator: ${e?.message ?? e}`, { permanent: true });
}

function titleCase(s) { return String(s ?? "").split(" ").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" "); }

function packShopCategory(e) {
  return { weapon: "weapon", equipment: "armor", consumable: "consumable", tool: "tool", container: "gear", loot: "gear" }[e.itemType] ?? "gear";
}

export { shopCategory };
