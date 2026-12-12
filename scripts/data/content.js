/**
 * Katalog: vereinheitlicht 5e.tools-Daten und Kompendium-Inhalte zu "Entitäten" und liefert
 * für jede Entität normalisierte Regeln (Proficiencies, Wahlen, Features, Zauberwirken …).
 */
import { keyOf } from "./fivetools.js";
import { renderEntries, excerpt, stripTags, esc } from "../render.js";
import {
  parseProfs, parseMixedProfs, parseAbility, parseFeatGrants, parseStartingEquipment, goldFormula,
  ARMOR_PROF, weaponProfKey, DAMAGE_TYPES, DAMAGE_LABEL, ABILITIES, abilityKey, featLevelReq, SKILLS, toolsOfCat,
  standardLanguages, allLanguages, maxSpellLevel, evalPreparedFormula, SCHOOLS
} from "../rules.js";
import { packRules, packSpellList } from "./packs.js";

const lc = (s) => String(s ?? "").toLowerCase();

/** Ein Eintrag im Katalog. */
function entity(kind, origin, name, source, extra = {}) {
  return { uid: `${origin}:${kind}:${keyOf(name, source)}${extra._uidSuffix ?? ""}`, kind, origin, name, source, ...extra };
}

export class Catalog {
  /**
   * @param {FiveTools|null} ft     geladene 5e.tools-Daten (oder null)
   * @param {object[]} packEntries  Kompendium-Index-Einträge (aus packs.js)
   * @param {object} cfg            { sources:Set, packs:Set, brewSources:Set }
   */
  constructor(ft, packEntries = [], cfg = {}) {
    this.ft = ft;
    this.cfg = cfg;
    this.lists = { race: [], subrace: [], background: [], class: [], subclass: [], feat: [], optfeature: [], spell: [], item: [] };
    this.byUid = new Map();
    this._rules = new Map();
    if (ft?.db) this.#build5et();
    for (const e of packEntries) this.#add(e);
  }

  #add(e) {
    if (this.byUid.has(e.uid)) return;
    this.byUid.set(e.uid, e);
    this.lists[e.kind]?.push(e);
  }

  sourceAllowed(source) {
    if (!this.cfg.sources) return true;
    return this.cfg.sources.has(source) || this.cfg.brewSources?.has(source);
  }

  srcInfo(source) {
    const i = this.ft?.sources.info(source) ?? { id: source, name: source, abv: source, group: "core" };
    return { sourceName: i.name, sourceAbv: i.abv, group: i.group, legacy: i.legacy };
  }

  #build5et() {
    const db = this.ft.db;
    const ok = (e) => this.sourceAllowed(e.source);

    // Rassen + Unterrassen
    const subsByRace = new Map();
    for (const s of db.subrace) {
      if (!s.raceName) continue;
      const k = keyOf(s.raceName, s.raceSource ?? "PHB");
      if (!subsByRace.has(k)) subsByRace.set(k, []);
      subsByRace.get(k).push(s);
    }
    for (const r of db.race) {
      if (!ok(r) || r.name === undefined) continue;
      const subs = (subsByRace.get(keyOf(r.name, r.source)) ?? []).filter((s) => !s.name || ok(s));
      const fl = this.ft.fluff("race", r.name, r.source);
      const img = this.ft.img(fl?.images?.[0]?.href);
      const e = entity("race", "5et", r.name, r.source, { raw: r, img, edition: r.edition ?? "classic", ...this.srcInfo(r.source), summary: this.#raceSummary(r) });
      e.subraces = subs.map((s) => {
        const sub = entity("subrace", "5et", s.name ?? "Standard", s.source, { raw: s, parent: e.uid, _uidSuffix: `@${keyOf(r.name, r.source)}`, ...this.srcInfo(s.source) });
        sub.displayName = s.name ?? "Standard";
        this.#add(sub);
        return sub;
      });
      this.#add(e);
    }

    for (const b of db.background) {
      if (!ok(b)) continue;
      const fl = this.ft.fluff("background", b.name, b.source);
      this.#add(entity("background", "5et", b.name, b.source, { raw: b, img: this.ft.img(fl?.images?.[0]?.href), edition: b.edition ?? "classic", ...this.srcInfo(b.source), summary: this.#bgSummary(b) }));
    }

    for (const c of db.class) {
      if (!ok(c) || c.isSidekick || lc(c.name) === "sidekick") continue;
      const e = entity("class", "5et", c.name, c.source, { raw: c, edition: c.edition ?? "classic", ...this.srcInfo(c.source), summary: `Trefferwürfel W${c.hd?.faces ?? "?"}` });
      this.#add(e);
    }
    for (const s of db.subclass) {
      if (!ok(s) || !s.className) continue;
      this.#add(entity("subclass", "5et", s.name, s.source, { raw: s, className: s.className, classSource: s.classSource ?? "PHB", _uidSuffix: `@${keyOf(s.className, s.classSource)}`, ...this.srcInfo(s.source) }));
    }

    for (const f of db.feat) if (ok(f)) this.#add(entity("feat", "5et", f.name, f.source, { raw: f, category: f.category ?? null, levelReq: featLevelReq(f), ...this.srcInfo(f.source), summary: excerpt(f.entries, 140) }));
    for (const o of db.optionalfeature) if (ok(o)) this.#add(entity("optfeature", "5et", o.name, o.source, { raw: o, featureType: o.featureType ?? [], ...this.srcInfo(o.source), summary: excerpt(o.entries, 140) }));
    for (const s of db.spell) if (ok(s)) this.#add(entity("spell", "5et", s.name, s.source, { raw: s, level: s.level, school: s.school, ...this.srcInfo(s.source) }));

    // Klassen-Zauberlisten
    this.spellClassIndex = new Map(); // spellKey -> Set("name|source")
    for (const [src, spells] of Object.entries(db.spellSources ?? {})) {
      for (const [name, info] of Object.entries(spells)) {
        const set = new Set();
        for (const c of info.class ?? []) set.add(keyOf(c.name, c.source));
        for (const c of info.classVariant ?? []) if (!c.definedInSource || this.sourceAllowed(c.definedInSource)) set.add(keyOf(c.name, c.source));
        this.spellClassIndex.set(keyOf(name, src), set);
      }
    }
    for (const s of db.spell) {
      const cls = s.classes?.fromClassList;
      if (!cls) continue;
      const set = this.spellClassIndex.get(keyOf(s.name, s.source)) ?? new Set();
      for (const c of cls) set.add(keyOf(c.name, c.source));
      for (const c of s.classes?.fromClassListVariant ?? []) set.add(keyOf(c.name, c.source));
      this.spellClassIndex.set(keyOf(s.name, s.source), set);
    }
  }

  #raceSummary(r) {
    const parts = [];
    if (r.size?.length) parts.push(r.size.map((s) => ({ T: "Winzig", S: "Klein", M: "Mittel", L: "Groß" }[s] ?? s)).join("/"));
    const sp = typeof r.speed === "number" ? r.speed : r.speed?.walk;
    if (sp) parts.push(`${sp} ft`);
    if (r.darkvision) parts.push(`Dunkelsicht ${r.darkvision} ft`);
    const ab = parseAbility(r.ability);
    if (ab.length) parts.push(ab.map((a) => a.label).join(" oder "));
    return parts.join(" · ");
  }

  #bgSummary(b) {
    const sk = parseProfs(b.skillProficiencies, "skill");
    const parts = sk.fixed.map((k) => Object.values(SKILLS).find((s) => s.key === k)?.label).filter(Boolean);
    if (sk.choices.length) parts.push(`${sk.choices.reduce((a, c) => a + c.count, 0)}× Fertigkeit nach Wahl`);
    const fg = parseFeatGrants(b.feats);
    for (const f of fg.fixed) parts.push(`Talent: ${f.name.replace(/\b\w/g, (c) => c.toUpperCase())}${f.option ? ` (${f.option})` : ""}`);
    return parts.join(" · ");
  }

  /* -------------------------------------------- */
  /*  Abfragen                                    */
  /* -------------------------------------------- */

  get(uid) { return this.byUid.get(uid) ?? null; }

  /** 5e.tools-Eintrag auch außerhalb der freigegebenen Quellen verfügbar machen (z. B. Klasse eines bestehenden Charakters). */
  ensure5et(kind, raw) {
    const extra = kind === "subclass"
      ? { className: raw.className, classSource: raw.classSource ?? "PHB", _uidSuffix: `@${keyOf(raw.className, raw.classSource)}` }
      : { edition: raw.edition ?? "classic" };
    const e = entity(kind, "5et", raw.name, raw.source, { raw, ...extra, ...this.srcInfo(raw.source) });
    if (!this.byUid.has(e.uid)) this.byUid.set(e.uid, e);
    return this.byUid.get(e.uid);
  }

  list(kind) { return this.lists[kind] ?? []; }

  subclassesFor(cls) {
    if (!cls) return [];
    if (cls.origin === "pack") return this.lists.subclass.filter((s) => s.origin === "pack" && s.classIdentifier === cls.identifier);
    const include = new Set([keyOf(cls.name, cls.source), ...(cls.raw.includeSubclassesFrom ?? []).map((x) => keyOf(...x.split("|")))]);
    const exact = this.lists.subclass.filter((s) => s.origin === "5et" && include.has(keyOf(s.className, s.classSource)));
    // Ältere Unterklassen derselben Klasse (z. B. PHB-Unterklassen für die 2024er-Klasse) zusätzlich anbieten
    const other = this.lists.subclass.filter((s) => s.origin === "5et" && lc(s.className) === lc(cls.name) && !include.has(keyOf(s.className, s.classSource)))
      .filter((s) => !exact.some((x) => lc(x.name) === lc(s.name)));
    // Doppelte (Reprint-Kopien) entfernen
    const seen = new Set();
    const uniq = (arr) => arr.filter((s) => { const k = keyOf(s.name, s.source); if (seen.has(k)) return false; seen.add(k); return true; });
    return [...uniq(exact), ...uniq(other).map((s) => ({ ...s, otherEdition: true }))];
  }

  /** 5e.tools-Referenz auflösen (für Popups und refFeature-Einträge). */
  resolveRef = (kind, ref) => {
    if (!this.ft?.db) return null;
    if (kind === "classFeature") return this.ft.classFeature(ref);
    if (kind === "subclassFeature") return this.ft.subclassFeature(ref);
    return this.ft.find(kind, ref, kind === "optionalfeature" ? "PHB" : "PHB");
  };

  html(entries, opts = {}) {
    return renderEntries(entries, { resolve: this.resolveRef, img: (h) => this.ft?.img(h), ...opts });
  }

  /** Feat-Entität zu einer 5e.tools-Referenz ("name|source"). */
  featByRef(ref) {
    const raw = this.ft?.find("feat", ref, "PHB");
    if (raw) return this.get(`5et:feat:${keyOf(raw.name, raw.source)}`) ?? entity("feat", "5et", raw.name, raw.source, { raw, category: raw.category, levelReq: featLevelReq(raw), ...this.srcInfo(raw.source) });
    const name = lc(String(ref).split("|")[0]);
    return this.lists.feat.find((f) => lc(f.name) === name) ?? null;
  }

  spellByRef(ref) {
    const raw = this.ft?.find("spell", ref, "PHB");
    if (raw) return this.get(`5et:spell:${keyOf(raw.name, raw.source)}`) ?? entity("spell", "5et", raw.name, raw.source, { raw, level: raw.level, school: raw.school, ...this.srcInfo(raw.source) });
    const name = lc(String(ref).split("|")[0].split("#")[0]);
    return this.lists.spell.find((s) => lc(s.name) === name) ?? null;
  }

  itemByRef(ref) {
    const raw = this.ft?.find("item", ref, "PHB");
    if (raw) return { uid: `5et:item:${keyOf(raw.name, raw.source)}`, kind: "item", origin: "5et", name: raw.name, source: raw.source, raw };
    return null;
  }

  /** Prüft, ob ein Zauber zu einem Filter passt (5e.tools "level=0|class=Wizard"). */
  spellMatches(spell, filter) {
    if (filter.levels && !filter.levels.includes(spell.level)) return false;
    if (filter.schools && spell.origin === "5et" && !filter.schools.includes(spell.school)) return false;
    if (filter.schools && spell.origin === "pack") {
      const s = Object.entries(SCHOOLS).find(([, v]) => v === spell.school)?.[0];
      if (!filter.schools.includes(s)) return false;
    }
    if (filter.classes) {
      const set = this.spellClasses(spell);
      if (![...set].some((k) => filter.classes.includes(k.split("|")[0]))) return false;
    }
    return true;
  }

  /** Klassen (als "name|source") eines Zaubers. */
  spellClasses(spell) {
    if (spell.origin === "5et") return this.spellClassIndex?.get(keyOf(spell.name, spell.source)) ?? new Set();
    // Kompendium-Zauber: über den Namen mit 5e.tools abgleichen, sonst über dnd5e-Zauberlisten
    const out = new Set(spell.listClasses ?? []);
    if (this.spellClassIndex) for (const [k, v] of this.spellClassIndex) if (k.startsWith(`${lc(spell.name)}|`)) for (const c of v) out.add(c);
    return out;
  }

  /* -------------------------------------------- */
  /*  Regeln                                      */
  /* -------------------------------------------- */

  rulesSync(ent) { return ent ? this._rules.get(ent.uid) ?? null : null; }

  async rules(ent, ctx = {}) {
    if (!ent) return null;
    const cacheKey = ent.uid;
    if (this._rules.has(cacheKey)) return this._rules.get(cacheKey);
    let r;
    if (ent.origin === "pack") r = await packRules(ent, this);
    else r = this.#rules5et(ent, ctx);
    this._rules.set(cacheKey, r);
    return r;
  }

  #rules5et(ent) {
    const raw = ent.raw;
    switch (ent.kind) {
      case "race": case "subrace": return this.#raceRules(raw, ent);
      case "background": return this.#bgRules(raw, ent);
      case "class": return this.#classRules(raw, ent);
      case "subclass": return this.#subclassRules(raw, ent);
      case "feat": return this.#featRules(raw, ent);
      case "optfeature": return { html: this.html(raw.entries), traits: [], profs: {}, feats: { fixed: [], choices: [] }, ability: parseAbility(raw.ability), addSpells: raw.additionalSpells ?? [] };
      case "spell": return { html: this.html(raw.entries) + (raw.entriesHigherLevel ? this.html(raw.entriesHigherLevel) : "") };
      default: return { html: this.html(raw?.entries) };
    }
  }

  #commonProfs(raw) {
    const weapons = { fixed: [], choices: [] };
    for (const w of raw.weaponProficiencies ?? []) for (const [k, v] of Object.entries(w)) {
      if (v === true) { const key = weaponProfKey(k.split("|")[0]); if (key) weapons.fixed.push(key); }
    }
    const armor = { fixed: [] };
    for (const a of raw.armorProficiencies ?? []) for (const [k, v] of Object.entries(a)) if (v === true && ARMOR_PROF[k]) armor.fixed.push(ARMOR_PROF[k]);
    return {
      skill: parseProfs(raw.skillProficiencies, "skill"),
      tool: parseProfs(raw.toolProficiencies, "tool"),
      language: parseProfs(raw.languageProficiencies, "language"),
      weapon: weapons, armor,
      mixed: parseMixedProfs(raw.skillToolLanguageProficiencies)
    };
  }

  #resist(raw) {
    const out = { fixed: [], choices: [] };
    for (const r of raw.resist ?? []) {
      if (typeof r === "string") out.fixed.push(r);
      else if (r.choose) out.choices.push({ count: r.choose.count ?? 1, from: r.choose.from ?? [] });
    }
    return out;
  }

  #namedTraits(entries, skip = []) {
    return (entries ?? []).filter((e) => typeof e === "object" && e.name && !skip.includes(lc(e.name)))
      .map((e) => ({ name: stripTags(e.name), entries: e.entries ?? [e.entry].filter(Boolean), html: this.html(e.entries ?? e.entry) }));
  }

  #raceRules(r, ent) {
    const fl = ent.kind === "race" ? this.ft.fluff("race", r.name, r.source) : null;
    const speed = typeof r.speed === "number" ? { walk: r.speed } : { ...(r.speed ?? {}) };
    for (const [k, v] of Object.entries(speed)) if (v === true) speed[k] = speed.walk ?? 30;
    // Abstammungen (2024: additionalSpells mit Namen)
    const lineages = (r.additionalSpells ?? []).filter((b) => b.name).map((b) => b.name);
    return {
      html: this.html(r.entries),
      fluffHtml: fl?.entries ? this.html(fl.entries) : "",
      img: ent.img,
      size: r.size ?? ["M"],
      speed, darkvision: r.darkvision ?? 0,
      creatureType: r.creatureTypes?.[0] ?? "humanoid",
      ability: parseAbility(r.ability),
      profs: this.#commonProfs(r),
      resist: this.#resist(r),
      feats: parseFeatGrants(r.feats),
      addSpells: r.additionalSpells ?? [],
      lineages: lineages.length > 1 ? lineages : [],
      traits: this.#namedTraits(r.entries),
      edition: r.edition ?? "classic"
    };
  }

  #bgRules(b, ent) {
    const fl = this.ft.fluff("background", b.name, b.source);
    const profs = this.#commonProfs(b);
    const se = parseStartingEquipment(b.startingEquipment);
    return {
      html: this.html(b.entries),
      fluffHtml: fl?.entries ? this.html(fl.entries) : "",
      img: ent.img,
      ability: parseAbility(b.ability),
      profs,
      feats: parseFeatGrants(b.feats),
      addSpells: b.additionalSpells ?? [],
      equipment: { rows: se, gold: null },
      traits: this.#namedTraits(b.entries, ["skill proficiencies", "tool proficiencies", "languages", "equipment", "ability scores", "feat", "suggested characteristics"]),
      edition: b.edition ?? "classic",
      originLanguages: (b.edition === "one")
    };
  }

  #featRules(f) {
    const ability = parseAbility(f.ability);
    return {
      html: this.html(f.entries),
      ability,
      profs: this.#commonProfs(f),
      feats: { fixed: [], choices: [] },
      addSpells: f.additionalSpells ?? [],
      repeatable: !!f.repeatable,
      traits: [],
      expertise: f.expertise ? (f.expertise[0]?.anyProficientSkill ?? 1) : 0
    };
  }

  #features(refs, kind) {
    const out = [];
    for (const ref of refs ?? []) {
      const r = typeof ref === "string" ? ref : (ref.classFeature ?? ref.subclassFeature);
      const gain = typeof ref === "object" && ref.gainSubclassFeature;
      const f = kind === "class" ? this.ft.classFeature(r) : this.ft.subclassFeature(r);
      const level = f?.level ?? Number(String(r).split("|")[kind === "class" ? 3 : 5]);
      if (!f) { out.push({ name: String(r).split("|")[0], level, entries: [], gainSubclass: gain, ref: r }); continue; }
      out.push({ name: f.name, level, entries: f.entries ?? [], gainSubclass: gain, ref: r, source: f.source });
    }
    return out;
  }

  /** Optionen in Feature-Einträgen finden ({type:"options"}). */
  #findOptions(entries, acc = []) {
    for (const e of entries ?? []) {
      if (!e || typeof e !== "object") continue;
      if (e.type === "options") acc.push(e);
      else if (e.entries) this.#findOptions(e.entries, acc);
    }
    return acc;
  }

  #optionChoices(features, level, progressions) {
    const coveredTypes = new Set(progressions.flatMap((p) => p.featureTypes ?? []));
    const out = [];
    for (const f of features) {
      if (f.level > level) continue;
      this.#findOptions(f.entries).forEach((opt, i) => {
        const options = (opt.entries ?? []).map((o) => {
          if (o.type === "refOptionalfeature") {
            const of = this.ft.find("optionalfeature", o.optionalfeature, "PHB");
            return of ? { kind: "optfeature", ref: o.optionalfeature, name: of.name, featureType: of.featureType ?? [], entries: of.entries } : null;
          }
          if (o.type === "refClassFeature") { const cf = this.ft.classFeature(o.classFeature); return cf ? { kind: "classFeature", ref: o.classFeature, name: cf.name, entries: cf.entries } : null; }
          if (o.type === "refSubclassFeature") { const sf = this.ft.subclassFeature(o.subclassFeature); return sf ? { kind: "subclassFeature", ref: o.subclassFeature, name: sf.name, entries: sf.entries } : null; }
          if (o.name) return { kind: "entry", ref: o.name, name: stripTags(o.name), entries: o.entries ?? [] };
          return null;
        }).filter(Boolean);
        if (!options.length) return;
        if (options.every((o) => o.kind === "optfeature" && o.featureType.some((t) => coveredTypes.has(t)))) return;
        out.push({ id: `${lc(f.name).replace(/\W+/g, "-")}-${f.level}-${i}`, feature: f.name, level: f.level, count: opt.count ?? 1, options });
      });
    }
    return out;
  }

  /** Anzahl laut Progression {"3":3,"7":5} (Gesamtzahl ab dieser Stufe) oder [..] für eine Stufe. */
  static progressionAt(prog, level) {
    if (Array.isArray(prog)) return prog[level - 1] ?? 0;
    let v = 0, best = 0;
    for (const [k, n] of Object.entries(prog ?? {})) if (Number(k) <= level && Number(k) >= best) { best = Number(k); v = n; }
    return v;
  }

  #spellcasting(raw) {
    if (!raw.casterProgression && !raw.spellcastingAbility) return null;
    return {
      ability: raw.spellcastingAbility ?? null,
      progression: raw.casterProgression ?? null,
      cantrips: raw.cantripProgression ?? null,
      known: raw.spellsKnownProgression ?? null,
      preparedProg: raw.preparedSpellsProgression ?? null,
      preparedFormula: raw.preparedSpells ?? null,
      spellbook: raw.spellsKnownProgressionFixed ?? null,
      spellbookAllowLower: !!raw.spellsKnownProgressionFixedAllowLowerLevel,
      change: raw.preparedSpellsChange ?? null,
      table: raw.classTableGroups ?? null
    };
  }

  #classRules(c, ent) {
    const profs = this.#commonProfs({});
    const sp = c.startingProficiencies ?? {};
    profs.skill = parseProfs(sp.skills, "skill");
    profs.tool = parseProfs(sp.toolProficiencies, "tool");
    const weapons = { fixed: [], choices: [] };
    for (const w of sp.weapons ?? []) { const k = weaponProfKey(w); if (k) weapons.fixed.push(k); }
    profs.weapon = weapons;
    profs.armor = { fixed: (sp.armor ?? []).map((a) => ARMOR_PROF[lc(stripTags(String(a?.proficiency ?? a)))]).filter(Boolean) };
    profs.save = { fixed: c.proficiency ?? [] };
    profs.toolText = (sp.tools ?? []).map((t) => stripTags(t));

    const features = this.#features(c.classFeatures, "class");
    const subclassLevel = features.find((f) => f.gainSubclass)?.level ?? 3;
    const optProg = (c.optionalfeatureProgression ?? []).map((p) => ({ name: p.name, featureTypes: p.featureType, progression: p.progression }));
    const featProg = (c.featProgression ?? []).map((p) => ({ name: p.name, categories: p.category, progression: p.progression }));
    const asiLevels = features.filter((f) => /^ability score improvement$/i.test(f.name)).map((f) => f.level);
    const expertise = features.filter((f) => /^expertise$/i.test(f.name)).map((f) => {
      const extra = [];
      for (const e of f.entries.slice(1)) {
        const m = typeof e === "string" && (e.match(/at (\d+)(?:st|nd|rd|th) level/i) || e.match(/level (\d+)/i));
        if (m) extra.push(Number(m[1]));
      }
      return { level: f.level, extra };
    });
    const se = c.startingEquipment ?? {};
    // Mehrklassen-Proficiencies
    const mcg = c.multiclassing?.proficienciesGained ?? {};
    const mcProfs = {
      skill: parseProfs(mcg.skills, "skill"),
      tool: parseProfs(mcg.toolProficiencies, "tool"),
      language: { fixed: [], choices: [] },
      weapon: { fixed: (mcg.weapons ?? []).map((w) => weaponProfKey(w)).filter(Boolean), choices: [] },
      armor: { fixed: (mcg.armor ?? []).map((a) => ARMOR_PROF[lc(stripTags(String(a?.proficiency ?? a)))]).filter(Boolean) },
      save: { fixed: [] }, mixed: []
    };
    return {
      mcProfs,
      mcRequirements: c.multiclassing?.requirements ?? null,
      html: "",
      hd: c.hd?.faces ?? 8,
      profs,
      features,
      subclassLevel,
      subclassTitle: c.subclassTitle ?? "Unterklasse",
      optProgressions: optProg,
      featProgressions: featProg,
      optionChoices: (level) => this.#optionChoices(features, level, optProg),
      asiLevels,
      expertise,
      masteries: c.itemMasteriesProgression ?? null,
      spellcasting: this.#spellcasting(c),
      listKey: keyOf(c.name, c.source),
      listName: lc(c.name),
      equipment: {
        rows: parseStartingEquipment(se.defaultData),
        gold: goldFormula(se.goldAlternative),
        text: (se.default ?? se.entries ?? []).map((t) => (typeof t === "string" ? t : "")).join("\n")
      },
      primaryAbility: (c.primaryAbility ?? []).map((o) => Object.keys(o)),
      multiclassing: c.multiclassing ?? null,
      edition: c.edition ?? "classic",
      classTable: c.classTableGroups ?? []
    };
  }

  #subclassRules(s) {
    const features = this.#features(s.subclassFeatures, "subclass");
    const optProg = (s.optionalfeatureProgression ?? []).map((p) => ({ name: p.name, featureTypes: p.featureType, progression: p.progression }));
    return {
      html: features[0] ? this.html(features[0].entries) : "",
      features,
      optProgressions: optProg,
      featProgressions: [],
      optionChoices: (level) => this.#optionChoices(features, level, optProg),
      spellcasting: this.#spellcasting(s),
      addSpells: s.additionalSpells ?? []
    };
  }

  /* -------------------------------------------- */
  /*  Zauberwirken                                */
  /* -------------------------------------------- */

  /**
   * Zahlen für Zauberwirken auf einer Stufe.
   * @returns {{ability, progression, maxLevel, cantrips, known, prepared, spellbook, mode}|null}
   */
  static casting(sc, level, scores) {
    if (!sc) return null;
    const at = (arr) => (Array.isArray(arr) ? arr[level - 1] ?? 0 : null);
    let maxLevel = maxSpellLevel(sc.progression, level);
    // Aus der Klassentabelle lesen, falls vorhanden (genauer, z. B. Hexenmeister-Slotgrad)
    for (const g of sc.table ?? []) {
      if (g.rowsSpellProgression?.[level - 1]) {
        const row = g.rowsSpellProgression[level - 1];
        let m = 0; row.forEach((n, i) => { if (Number(n) > 0) m = i + 1; });
        maxLevel = m;
      }
      const slotIdx = (g.colLabels ?? []).findIndex((l) => /slot level/i.test(stripTags(l)));
      if (slotIdx >= 0 && g.rows?.[level - 1]) {
        const v = g.rows[level - 1][slotIdx];
        const n = Number(String(typeof v === "object" ? v.value ?? "" : stripTags(v)).replace(/\D/g, ""));
        if (n) maxLevel = n;
      }
    }
    const cantrips = at(sc.cantrips) ?? 0;
    const known = sc.known ? at(sc.known) : null;
    let prepared = sc.preparedProg ? at(sc.preparedProg) : null;
    if (prepared == null && sc.preparedFormula) prepared = evalPreparedFormula(sc.preparedFormula, { level, scores });
    let spellbook = null;
    if (sc.spellbook) spellbook = sc.spellbook.slice(0, level).reduce((a, b) => a + b, 0);
    const mode = spellbook ? "spellbook" : known != null ? "known" : "prepared";
    return { ability: sc.ability, progression: sc.progression, maxLevel, cantrips, known, prepared, spellbook, mode };
  }

  /** Alle Zauber der Liste einer Klasse/Unterklasse bis maxLevel. */
  classSpellList(classEnt, rules, { maxLevel = 9, expanded = [] } = {}) {
    const all = this.lists.spell;
    let base = [];
    if (classEnt?.origin === "pack") {
      const uuids = packSpellList(classEnt.identifier);
      base = uuids ? all.filter((s) => s.origin === "pack" && uuids.has(s.uuid)) : [];
      if (!base.length) base = all.filter((s) => [...this.spellClasses(s)].some((k) => k.split("|")[0] === lc(classEnt.name)));
    } else if (classEnt) {
      const exact = all.filter((s) => this.spellClasses(s).has(rules.listKey));
      // Zauber, die nur der Klassenname (andere Quelle) kennt – z. B. PHB-Zauber für die 2024er-Klasse
      const exactNames = new Set(exact.map((s) => lc(s.name)));
      const byName = all.filter((s) => !exactNames.has(lc(s.name)) && [...this.spellClasses(s)].some((k) => k.split("|")[0] === rules.listName));
      base = [...exact, ...dedupeByName(byName)];
    }
    for (const ex of expanded) {
      if (ex.filter) base.push(...all.filter((s) => this.spellMatches(s, ex.filter)));
      else if (ex.uid) { const s = this.spellByRef(ex.uid); if (s) base.push(s); }
    }
    const seen = new Set();
    return base.filter((s) => s.level <= maxLevel && !seen.has(lc(s.name)) && seen.add(lc(s.name)));
  }

  /* -------------------------------------------- */
  /*  Shop                                        */
  /* -------------------------------------------- */

  /** Kaufbare Gegenstände aus 5e.tools (wie der Plutonium-Shop). */
  shopItems5et({ maxRarity = "none" } = {}) {
    if (!this.ft?.db) return [];
    const RANK = { none: 0, common: 1, uncommon: 2, rare: 3 };
    const limit = RANK[maxRarity] ?? 0;
    const SKIP = new Set(["MNT", "VEH", "SHP", "AIR", "SPC", "$", "$C", "$G", "$A", "TG", "OTH", "GV"]);
    const out = [];
    const seen = new Set();
    for (const it of [...this.ft.db.baseitem, ...this.ft.db.item]) {
      if (!this.sourceAllowed(it.source)) continue;
      if (!it.value || it._isItemGroup) continue;
      const rar = it.rarity ?? "none";
      if ((RANK[rar] ?? 9) > limit) continue;
      const type = String(it.type ?? "").split("|")[0];
      if (SKIP.has(type)) continue;
      const k = keyOf(it.name, it.source);
      if (seen.has(k)) continue;
      seen.add(k);
      const st = itemSubtype5et(it);
      out.push({ uid: `5et:item:${k}`, kind: "item", origin: "5et", name: it.name, source: it.source, raw: it, price: it.value, category: shopCategory(it), subtype: st, weight: it.weight ?? 0, ...this.srcInfo(it.source) });
    }
    return out;
  }

  /** Werte, Eigenschaften und Beschreibung eines Laden-Gegenstands als HTML. */
  itemDetailsHtml(item) {
    const rows = [];
    const add = (label, value) => { if (value !== null && value !== undefined && value !== "") rows.push(`<div class="cc-istat"><span>${esc(label)}</span><strong>${value}</strong></div>`); };
    const props = [];
    let mastery = null;
    let desc = "";
    if (item.subtype) add("Art", esc(SUBTYPE_LABEL[item.subtype] ?? item.subtype));
    if (item.origin === "5et") {
      const r = item.raw;
      if (r.ac != null) add("Rüstungsklasse", `${r.ac}${r.type?.startsWith?.("S") ? " (Bonus)" : ({ LA: " + GES-Mod.", MA: " + GES-Mod. (max. 2)" }[String(r.type).split("|")[0]] ?? "")}`);
      if (r.strength) add("Stärke nötig", esc(r.strength));
      if (r.stealth) add("Heimlichkeit", "Nachteil");
      if (r.dmg1) add("Schaden", `${esc(r.dmg1)} ${esc(DAMAGE_LABEL[DAMAGE_TYPES[r.dmgType]] ?? r.dmgType ?? "")}${r.dmg2 ? ` (zweihändig ${esc(r.dmg2)})` : ""}`);
      if (r.range) add("Reichweite", `${esc(r.range)} ft.`);
      for (const pr of r.property ?? []) {
        const ref = typeof pr === "string" ? pr : pr?.uid ?? "";
        const [ab, src] = ref.split("|");
        const def = (this.ft?.db?.itemProperty ?? []).find((x) => x.abbreviation === ab && (!src || x.source === src)) ?? (this.ft?.db?.itemProperty ?? []).find((x) => x.abbreviation === ab);
        const name = def?.name ?? def?.entries?.[0]?.name ?? ab;
        const body = def?.entries?.[0]?.entries ?? def?.entries ?? [];
        props.push({ name, html: this.html(body) });
      }
      for (const m of r.mastery ?? []) {
        const [name, src] = String(typeof m === "string" ? m : m?.uid ?? "").split("|");
        const def = (this.ft?.db?.itemMastery ?? []).find((x) => lc(x.name) === lc(name) && (!src || x.source === src)) ?? (this.ft?.db?.itemMastery ?? []).find((x) => lc(x.name) === lc(name));
        mastery = { name: def?.name ?? name, html: def ? this.html(def.entries ?? []) : "" };
      }
      desc = this.html(r.entries ?? []);
      if (!desc) {
        const fl = (this.ft?.db?.itemFluff ?? []).find((x) => x.name === r.name && x.source === r.source);
        if (fl?.entries) desc = this.html(fl.entries);
      }
      const fl2 = (this.ft?.db?.itemFluff ?? []).find((x) => x.name === r.name && x.source === r.source);
      const imgHref = fl2?.images?.[0]?.href;
      if (imgHref) { const u = this.ft?.img?.(imgHref); if (u) desc = `<img class="cc-item-img" src="${esc(u)}" alt="" loading="lazy">${desc}`; }
    } else {
      const y = item.sys ?? {};
      if (y.armor?.value) add("Rüstungsklasse", `${y.armor.value}${y.typeValue === "shield" ? " (Bonus)" : y.typeValue === "light" ? " + GES-Mod." : y.typeValue === "medium" ? ` + GES-Mod. (max. ${y.armor.dex ?? 2})` : ""}`);
      if (y.strength) add("Stärke nötig", esc(y.strength));
      if (y.properties?.includes("stealthDisadvantage")) add("Heimlichkeit", "Nachteil");
      const b = y.damage?.base;
      if (b?.number && b?.denomination) add("Schaden", `${b.number}d${b.denomination} ${esc(DAMAGE_LABEL[[...(b.types ?? [])][0]] ?? [...(b.types ?? [])][0] ?? "")}`);
      if (y.range?.value) add("Reichweite", `${y.range.value}${y.range.long ? `/${y.range.long}` : ""} ft.`);
      const PL = CONFIG?.DND5E?.itemProperties ?? {};
      for (const p of y.properties ?? []) if (p !== "stealthDisadvantage") props.push({ name: PL[p]?.label ? game.i18n.localize(PL[p].label) : p, html: "" });
      if (y.mastery) mastery = { name: CONFIG?.DND5E?.weaponMasteries?.[y.mastery]?.label ?? y.mastery, html: "" };
      desc = item.descHtml || "";
    }
    if (item.weight) add("Gewicht", `${item.weight} lb`);
    let html = rows.length ? `<div class="cc-istats">${rows.join("")}</div>` : "";
    if (props.length) html += `<h4 class="cc-ihead">Eigenschaften</h4><div class="cc-iprops">${props.map((p) => `<div class="cc-iprop"><strong>${esc(p.name)}</strong>${p.html ? `<div>${p.html}</div>` : ""}</div>`).join("")}</div>`;
    if (mastery) html += `<h4 class="cc-ihead">Waffenmeisterschaft</h4><div class="cc-iprop"><strong>${esc(mastery.name)}</strong>${mastery.html ? `<div>${mastery.html}</div>` : ""}</div>`;
    if (desc) html += `<h4 class="cc-ihead">Beschreibung</h4><div class="cc-entries">${desc}</div>`;
    return html || '<em class="cc-muted">Keine Beschreibung.</em>';
  }
}

/** Gleichnamige Einträge (2014/2024) zusammenfassen – die neuere Fassung gewinnt. */
export function dedupeByName(list) {
  const m = new Map();
  for (const e of list) {
    const k = lc(e.name);
    const cur = m.get(k);
    if (!cur || (cur.legacy && !e.legacy)) m.set(k, e);
  }
  return list.filter((e) => m.get(lc(e.name)) === e);
}

export function shopCategory(it) {
  const t = String(it.type ?? "").split("|")[0];
  if (it.weapon || t === "M" || t === "R") return "weapon";
  if (["LA", "MA", "HA", "S"].includes(t)) return "armor";
  if (t === "A" || t === "AF") return "ammo";
  if (["T", "AT", "GS", "INS"].includes(t)) return "tool";
  if (t === "SCF") return "focus";
  if (t === "P" || t === "FD" || t === "SC") return "consumable";
  if (it.packContents) return "pack";
  return "gear";
}

/** Unterart eines 5e.tools-Gegenstands (für Laden-Abzeichen und Filter). */
export function itemSubtype5et(it) {
  const t = String(it.type ?? "").split("|")[0];
  if (t === "LA") return "light";
  if (t === "MA") return "medium";
  if (t === "HA") return "heavy";
  if (t === "S") return "shield";
  if (it.weapon || t === "M" || t === "R") {
    const cat = it.weaponCategory === "martial" ? "martial" : "simple";
    return `${cat}${t === "R" ? "R" : "M"}`;
  }
  if (t === "AT") return "artisan";
  if (t === "INS") return "instrument";
  if (t === "GS") return "gaming";
  if (t === "P") return "potion";
  if (t === "SC") return "scroll";
  return null;
}

/** Unterart eines Kompendium-Gegenstands. */
export function itemSubtypePack(e) {
  const v = e.sys?.typeValue;
  if (!v) return null;
  if (["light", "medium", "heavy", "shield"].includes(v)) return v;
  if (["simpleM", "simpleR", "martialM", "martialR"].includes(v)) return v;
  if (v === "art") return "artisan";
  if (v === "music") return "instrument";
  if (v === "game") return "gaming";
  if (v === "potion") return "potion";
  if (v === "scroll") return "scroll";
  return null;
}

export const SUBTYPE_LABEL = {
  light: "Leichte Rüstung", medium: "Mittelschwere Rüstung", heavy: "Schwere Rüstung", shield: "Schild",
  simpleM: "Einfache Nahkampfwaffe", simpleR: "Einfache Fernkampfwaffe", martialM: "Kriegswaffe (Nahkampf)", martialR: "Kriegswaffe (Fernkampf)",
  artisan: "Handwerkszeug", instrument: "Musikinstrument", gaming: "Spielset", potion: "Trank", scroll: "Schriftrolle"
};
export const SUBTYPE_ORDER = Object.keys(SUBTYPE_LABEL);

export const SHOP_CATEGORIES = {
  weapon: { label: "Waffen", icon: "fa-khanda" },
  armor: { label: "Rüstung & Schilde", icon: "fa-shield-halved" },
  ammo: { label: "Munition", icon: "fa-bullseye" },
  pack: { label: "Ausrüstungspakete", icon: "fa-sack" },
  gear: { label: "Abenteuerausrüstung", icon: "fa-toolbox" },
  tool: { label: "Werkzeuge & Instrumente", icon: "fa-screwdriver-wrench" },
  focus: { label: "Zauberfokusse", icon: "fa-wand-sparkles" },
  consumable: { label: "Verbrauchsgüter", icon: "fa-flask" }
};

export { ABILITIES, abilityKey, toolsOfCat, standardLanguages, allLanguages, DAMAGE_TYPES, esc };
