/**
 * Zustand des Creators und alle daraus abgeleiteten Werte (Wahlen, Proficiencies, offene Punkte).
 * Rechnet synchron – alle Regeln der gewählten Entitäten müssen vorher im Katalog-Cache liegen
 * (siehe ensureRules()).
 */
import {
  ABILITIES, ABILITY_SHORT, ABILITY_LABEL, SKILL_BY_KEY, TOOL_BY_KEY, LANG_BY_KEY, ARMOR_LABEL, WEAPON_LABEL,
  DAMAGE_LABEL, SIZE_LABEL, POINT_BUY_COST, STANDARD_ARRAY, mod, profBonus, parseAbility, standardLanguages,
  resolveAdditionalSpells, FEAT_CATEGORY, featPrereqProblems
} from "./rules.js";
import { Catalog } from "./data/content.js";
import { packCasting } from "./data/packs.js";

const lc = (s) => String(s ?? "").toLowerCase();

export function newState(settings) {
  return {
    name: "", img: "", startLevel: settings.defaultLevel ?? 1,
    stats: { method: settings.firstMethod ?? "pointbuy", base: Object.fromEntries(ABILITIES.map((a) => [a, settings.firstMethod === "manual" ? 10 : 8])), rolls: [], assign: {}, array: {}, attempts: 0, formula: settings.rollFormula ?? "4d6kh3" },
    race: { uid: null, sub: null },
    background: { uid: null },
    cls: { uid: null, sub: null },
    bonusFeat: { uid: null },
    choices: {},
    spells: {},
    equip: { cls: { mode: "equip", rows: {}, picks: {}, gold: null }, bg: { mode: "equip", rows: {}, picks: {}, gold: null } },
    cart: [],
    visited: {}
  };
}

/** Wahlen eines Präfixes löschen (z. B. wenn die Rasse wechselt). */
export function clearChoices(state, prefix) {
  for (const k of Object.keys(state.choices)) if (k === prefix || k.startsWith(`${prefix}:`)) delete state.choices[k];
  for (const k of Object.keys(state.spells)) if (k.startsWith(`${prefix}:`) || k.startsWith(`${prefix}-`)) delete state.spells[k];
}

/* -------------------------------------------- */
/*  Werte                                       */
/* -------------------------------------------- */

export function baseScores(state) {
  const s = state.stats;
  if (s.method === "roll") {
    const out = {};
    for (const a of ABILITIES) { const i = s.assign[a]; out[a] = i != null && s.rolls[i] ? s.rolls[i].total : 0; }
    return out;
  }
  if (s.method === "array") {
    const out = {};
    for (const a of ABILITIES) out[a] = s.array[a] != null ? STANDARD_ARRAY[s.array[a]] : 0;
    return out;
  }
  return { ...s.base };
}

export function pointBuySpent(base) {
  return ABILITIES.reduce((a, k) => a + (POINT_BUY_COST[base[k]] ?? 99), 0);
}

/* -------------------------------------------- */
/*  Labels                                      */
/* -------------------------------------------- */

export function valueLabel(type, v) {
  switch (type) {
    case "skill": case "expertise": {
      // Mit dem Attribut, über das die Fertigkeit läuft, z. B. „Wahrnehmung (WEI)“
      const sk = SKILL_BY_KEY[v];
      const ab = sk?.ability ?? globalThis.CONFIG?.DND5E?.skills?.[v]?.ability;
      return sk ? `${sk.label}${ab ? ` (${ABILITY_SHORT[ab]})` : ""}` : v;
    }
    case "tool": {
      const base = TOOL_BY_KEY[v]?.label ?? (globalThis.CONFIG?.DND5E?.tools?.[v]?.label) ?? String(v).replace(/^custom:/, "");
      const ab = globalThis.CONFIG?.DND5E?.tools?.[v]?.ability;
      return ab && ABILITY_SHORT[ab] ? `${base} (${ABILITY_SHORT[ab]})` : base;
    }
    case "language": return LANG_BY_KEY[v]?.label ?? String(v).replace(/^custom:/, "");
    case "armor": return ARMOR_LABEL[v] ?? v;
    case "weapon": return WEAPON_LABEL[v] ?? v;
    case "save": return ABILITY_LABEL[v] ?? v;
    case "resist": return DAMAGE_LABEL[v] ?? v;
    case "size": return SIZE_LABEL[v] ?? v;
    case "mixed": { const [t, k] = String(v).split(":"); return valueLabel(t, k); }
    default: return String(v);
  }
}

/* -------------------------------------------- */
/*  Beitragende (Rasse, Hintergrund, Klasse …)  */
/* -------------------------------------------- */

/** Alle Entitäten, deren Regeln gebraucht werden – inkl. gewählter Talente (rekursiv). */
export async function ensureRules(state, catalog) {
  const ents = [state.race.uid, state.race.sub, state.background.uid, state.cls.uid, state.cls.sub, state.bonusFeat.uid];
  for (const [k, v] of Object.entries(state.choices)) {
    if (/:feat(c|f|prog|asi)?:/.test(k) || k.endsWith(":feat") || /:asi:\d+$/.test(k)) {
      const vals = Array.isArray(v) ? v : (v?.feat ? [v.feat] : []);
      ents.push(...vals);
    }
  }
  for (const uid of ents) {
    if (!uid) continue;
    const e = catalog.get(uid);
    if (e) await catalog.rules(e);
  }
  // Fest vergebene Talente (Hintergrund/Rasse) nachladen
  for (const uid of [state.race.uid, state.race.sub, state.background.uid]) {
    const r = catalog.rulesSync(catalog.get(uid));
    for (const f of r?.feats?.fixed ?? []) {
      const fe = f.uuid ? catalog.get(`pack:feat:${f.uuid}`) ?? { uid: `pack:feat:${f.uuid}`, kind: "feat", origin: "pack", uuid: f.uuid, name: f.name } : catalog.featByRef(f.uid);
      if (fe) { if (!catalog.get(fe.uid)) catalog.byUid.set(fe.uid, fe); await catalog.rules(fe); }
    }
  }
}

export function sel(state, id) {
  const v = state.choices[id];
  return Array.isArray(v) ? v : [];
}

/**
 * Baut die Liste der Beitragenden mit ihren Wahlen.
 * Reihenfolge = Reihenfolge der Schritte (wichtig für das Ausgrauen doppelter Proficiencies).
 */
export function contributors(state, catalog, settings) {
  const L = state.startLevel;
  const out = [];
  const raceEnt = catalog.get(state.race.uid);
  const subEnt = catalog.get(state.race.sub);
  const bgEnt = catalog.get(state.background.uid);
  const clsEnt = catalog.get(state.cls.uid);
  const scEnt = catalog.get(state.cls.sub);

  const addFeatContributor = (parentKey, step, featEnt, opts = {}) => {
    const c = makeFeatContributor(catalog, parentKey, step, featEnt, opts, L);
    if (c) out.push(c);
  };

  // --- Rasse
  if (raceEnt) {
    const r = catalog.rulesSync(subEnt ?? raceEnt);
    const base = catalog.rulesSync(raceEnt);
    const merged = subEnt ? mergedRaceRules(base, catalog.rulesSync(subEnt), raceEnt, subEnt) : base;
    if (merged) {
      const c = { key: "race", step: "race", label: subEnt ? `${raceEnt.name} (${subEnt.displayName})` : raceEnt.name, ent: subEnt ?? raceEnt, rules: merged, kind: "race", choices: [] };
      void r;
      if ((merged.size ?? []).length > 1) c.choices.push({ id: "race:size", type: "size", label: "Größe", count: 1, from: merged.size });
      if (merged.lineages?.length) c.choices.push({ id: "race:lineage", type: "lineage", label: "Abstammung / Erbe", count: 1, from: merged.lineages });
      else if ((merged.addSpells ?? []).length > 1) c.choices.push({ id: "race:spellblock", type: "spellblock", label: "Zauber-Variante", count: 1, from: merged.addSpells.map(blockLabel) });
      // 2024-Regeln: Gibt der Hintergrund Attributswerterhöhungen, entfallen die der Rasse (auch bei älteren Rassen).
      const bgAsi = !!(bgEnt && catalog.rulesSync(bgEnt)?.ability?.length);
      if (merged.ability?.length && bgAsi) c.asiDropped = true;
      else if (merged.ability?.length) c.choices.push({ id: "race:ability", type: "ability", label: "Attributswerterhöhung", alts: merged.ability });
      pushProfChoices(c, merged, L);
      merged.resist?.choices?.forEach((ch, i) => c.choices.push({ id: `race:resist:${i}`, type: "resist", label: "Resistenz", count: ch.count, from: ch.from }));
      (merged.itemChoices ?? []).forEach((ic) => pushItemChoice(c, ic, L));
      merged.feats?.choices?.forEach((fc, i) => c.choices.push({ id: `race:featc:${i}`, type: "feat", label: fc.categories ? `Talent (${fc.categories.map((x) => FEAT_CATEGORY[x] ?? x).join(", ")})` : "Talent nach Wahl", count: fc.count, categories: fc.categories }));
      out.push(c);
      merged.feats?.fixed?.forEach((f, i) => addFeatContributor(`race:featf:${i}`, "race", featEntFor(catalog, f), { option: f.option }));
      merged.feats?.choices?.forEach((fc, i) => sel(state, `race:featc:${i}`).forEach((uid, j) => addFeatContributor(`race:featc:${i}:${j}`, "race", catalog.get(uid))));
    }
  }

  // --- Hintergrund
  if (bgEnt) {
    const r = catalog.rulesSync(bgEnt);
    if (r) {
      const c = { key: "bg", step: "background", label: bgEnt.name, ent: bgEnt, rules: r, kind: "background", choices: [] };
      if (r.ability?.length) c.choices.push({ id: "bg:ability", type: "ability", label: "Attributswerterhöhung", alts: r.ability });
      pushProfChoices(c, r, L);
      if (r.originLanguages) c.choices.push({ id: "bg:lang2024", type: "language", label: "Sprachen (Gemeinsprache + 2 Standardsprachen)", count: 2, from: standardLanguages(), fixedExtra: ["common"] });
      (r.itemChoices ?? []).forEach((ic) => pushItemChoice(c, ic, L));
      r.feats?.choices?.forEach((fc, i) => c.choices.push({ id: `bg:featc:${i}`, type: "feat", label: "Talent nach Wahl", count: fc.count, categories: fc.categories }));
      out.push(c);
      r.feats?.fixed?.forEach((f, i) => addFeatContributor(`bg:featf:${i}`, "background", featEntFor(catalog, f), { option: f.option }));
      r.feats?.choices?.forEach((fc, i) => sel(state, `bg:featc:${i}`).forEach((uid, j) => addFeatContributor(`bg:featc:${i}:${j}`, "background", catalog.get(uid))));
    }
  }

  // --- Klasse
  if (clsEnt) {
    const r = catalog.rulesSync(clsEnt);
    const sr = catalog.rulesSync(scEnt);
    if (r) {
      const c = { key: "cls", step: "class", label: clsEnt.name, ent: clsEnt, rules: r, kind: "class", choices: [] };
      pushProfChoices(c, r, L);
      // Unterklasse
      if (L >= (r.subclassLevel ?? 3)) c.choices.push({ id: "cls:subclass", type: "subclass", label: r.subclassTitle ?? "Unterklasse", count: 1 });
      // Optionen in Features (Divine Order …)
      for (const oc of r.optionChoices?.(L) ?? []) c.choices.push({ id: `cls:opt:${oc.id}`, type: "option", label: `${oc.feature}`, count: oc.count, options: oc.options });
      for (const oc of sr?.optionChoices?.(L) ?? []) c.choices.push({ id: `cls:sopt:${oc.id}`, type: "option", label: `${oc.feature}`, count: oc.count, options: oc.options });
      // Optionale Features (Kampfstile 2014, Anrufungen, Manöver …)
      for (const p of [...(r.optProgressions ?? []), ...(sr?.optProgressions ?? [])]) {
        const n = Catalog.progressionAt(p.progression, L);
        if (n > 0) c.choices.push({ id: `cls:optprog:${lc(p.name).replace(/\W+/g, "-")}`, type: "optfeature", label: p.name, count: n, featureTypes: p.featureTypes });
      }
      // Talent-Progressionen (Kampfstil 2024, Epische Gabe)
      for (const p of r.featProgressions ?? []) {
        const n = Catalog.progressionAt(p.progression, L);
        if (n > 0) c.choices.push({ id: `cls:featprog:${lc(p.name).replace(/\W+/g, "-")}`, type: "feat", label: p.name, count: n, categories: p.categories, classFeat: true });
      }
      // Waffenmeisterschaft
      if (r.masteries) {
        const n = Catalog.progressionAt(r.masteries, L);
        if (n > 0) c.choices.push({ id: "cls:mastery", type: "mastery", label: "Waffenmeisterschaft", count: n });
      }
      for (const m of r.profs?.mastery ?? []) if (m.level <= L && m.count) c.choices.push({ id: `cls:mastery:${m.level}`, type: "mastery", label: "Waffenmeisterschaft", count: m.count, from: m.from?.length ? m.from : null });
      // Kompendium: ItemChoice (Kampfstil …)
      (r.itemChoices ?? []).forEach((ic) => pushItemChoice(c, ic, L));
      (sr?.itemChoices ?? []).forEach((ic) => pushItemChoice(c, ic, L, "cls:sic"));
      // Attributswerterhöhungen / Talente auf höheren Stufen
      for (const lv of [...new Set(r.asiLevels ?? [])].filter((x) => x <= L).sort((a, b) => a - b)) c.choices.push({ id: `cls:asi:${lv}`, type: "asi", label: `Stufe ${lv}: Attributswerterhöhung oder Talent`, level: lv });
      // Expertise
      const expLevels = new Set();
      for (const e of r.expertise ?? []) { if (e.level <= L) expLevels.add(e.level); for (const x of e.extra ?? []) if (x <= L) expLevels.add(x); }
      [...expLevels].sort((a, b) => a - b).forEach((lv) => c.choices.push({ id: `cls:expertise:${lv}`, type: "expertise", label: `Expertise (Stufe ${lv})`, count: 2, from: null }));
      for (const e of r.profs?.expertise ?? []) if (e.level <= L) c.choices.push({ id: `cls:pexp:${e.level}`, type: "expertise", label: `Expertise (Stufe ${e.level})`, count: e.count, from: e.from });
      if ((sr?.addSpells ?? []).length > 1) c.choices.push({ id: "sub:spellblock", type: "spellblock", label: `${scEnt.name}: Variante`, count: 1, from: sr.addSpells.map(blockLabel) });
      out.push(c);
      if (sr) out.push({ key: "sub", step: "class", label: scEnt.name, ent: scEnt, rules: sr, kind: "subclass", choices: [] });
      // Talente aus Klassenwahlen
      for (const ch of c.choices) {
        if (ch.type === "feat") sel(state, ch.id).forEach((uid, j) => addFeatContributor(`${ch.id}:${j}`, "class", catalog.get(uid), { label: `${ch.label}: ${catalog.get(uid)?.name ?? ""}` }));
        if (ch.type === "asi") {
          const v = state.choices[ch.id];
          if (v?.mode === "feat" && v.feat) addFeatContributor(`${ch.id}:feat`, "class", catalog.get(v.feat), { label: `Stufe ${ch.level}: ${catalog.get(v.feat)?.name ?? ""}` });
        }
      }
    }
  }

  // --- Bonustalent auf Stufe 1
  if (settings.bonusFeat && state.bonusFeat.uid) addFeatContributor("bonus", "feats", catalog.get(state.bonusFeat.uid), { noAbility: true, label: `Bonustalent: ${catalog.get(state.bonusFeat.uid)?.name ?? ""}` });

  return out;
}

/** Beitragender für ein Talent (mit seinen eigenen Wahlen). */
export function makeFeatContributor(catalog, parentKey, step, featEnt, { option = null, noAbility = false, label } = {}, L = 1) {
  if (!featEnt) return null;
  const r = catalog.rulesSync(featEnt);
  if (!r) return null;
  const c = { key: parentKey, step, label: label ?? `Talent: ${featEnt.name}`, ent: featEnt, rules: r, kind: "feat", option, noAbility, choices: [] };
  pushProfChoices(c, r, L);
  if (!noAbility && r.ability?.length) c.choices.push({ id: `${c.key}:ability`, type: "ability", label: "Attributswerterhöhung", alts: r.ability });
  // Talent mit mehreren Zauberblöcken (Magic Initiate): Block wählen, falls nicht vorgegeben
  const blocks = r.addSpells ?? [];
  if (blocks.length > 1 && !option) c.choices.push({ id: `${c.key}:spellblock`, type: "spellblock", label: "Zauber-Variante", count: 1, from: blocks.map(blockLabel) });
  if (r.expertise) c.choices.push({ id: `${c.key}:expertise`, type: "expertise", label: "Expertise", count: r.expertise, from: null });
  return c;
}

function featEntFor(catalog, f) {
  if (f.uuid) return catalog.get(`pack:feat:${f.uuid}`) ?? catalog.byUid.get(`pack:feat:${f.uuid}`) ?? null;
  return catalog.featByRef(f.uid);
}

export function pushProfChoices(c, r, L) {
  const p = r.profs ?? {};
  const add = (type, label) => (p[type]?.choices ?? []).forEach((ch, i) => {
    if (ch.level != null && ch.level > L) return;
    c.choices.push({ id: `${c.key}:${type}:${i}`, type, label, count: ch.count, from: ch.from });
  });
  add("skill", "Fertigkeiten");
  add("tool", "Werkzeuge");
  add("language", "Sprachen");
  add("weapon", "Waffen");
  (p.mixed ?? []).forEach((ch, i) => c.choices.push({ id: `${c.key}:mixed:${i}`, type: "mixed", label: "Fertigkeiten oder Werkzeuge", count: ch.count, from: ch.from }));
}

export function pushItemChoice(c, ic, L, prefix = null) {
  let n = 0;
  for (const [lv, cnt] of Object.entries(ic.counts ?? {})) if (Number(lv) <= L) n += cnt;
  if (!n) return;
  // dnd5e 2024: Auswahl ohne feste Liste, nur „irgendein Talent dieser Art“ (z. B. Kampfstil) → normale Talent-Auswahl
  const FEAT_SUB = { fightingStyle: "FS", epicBoon: "EB", origin: "O", general: "G", eldritchInvocation: null };
  if (!(ic.pool ?? []).length && (ic.type ?? "feat") === "feat") {
    const sub = ic.restriction?.subtype;
    const code = sub ? FEAT_SUB[sub] : undefined;
    if (code) {
      c.choices.push({ id: `${prefix ?? c.key}:ic:${ic.id}`, type: "feat", label: ic.title, count: n, categories: [code], classFeat: true });
      return;
    }
    return; // leere Liste ohne erkennbare Art – nichts auswählbar, im Bogen per Drag & Drop nachtragen
  }
  c.choices.push({ id: `${prefix ?? c.key}:ic:${ic.id}`, type: "itemChoice", label: ic.title, count: n, pool: ic.pool, itemType: ic.type });
}

/** Rasse + Unterrasse (5e.tools) zusammenführen. */
function mergedRaceRules(base, sub, raceEnt, subEnt) {
  if (!base || !sub || raceEnt.origin !== "5et") return base;
  const out = { ...base };
  const rawSub = subEnt.raw;
  const ab = rawSub.ability;
  if (ab) out.ability = rawSub.overwrite?.ability ? parseAbility(ab) : combineAbility(base.ability, parseAbility(ab));
  const merge = (k) => {
    const a = base.profs?.[k] ?? { fixed: [], choices: [] };
    const b = sub.profs?.[k] ?? { fixed: [], choices: [] };
    return { fixed: [...a.fixed, ...b.fixed], choices: [...a.choices, ...b.choices] };
  };
  out.profs = { ...base.profs, skill: merge("skill"), tool: merge("tool"), language: merge("language"), weapon: merge("weapon"), armor: { fixed: [...(base.profs?.armor?.fixed ?? []), ...(sub.profs?.armor?.fixed ?? [])] } };
  out.traits = [...(base.traits ?? []).filter((t) => !(sub.traits ?? []).some((s) => s.name === t.name)), ...(sub.traits ?? [])];
  if (rawSub.darkvision) out.darkvision = rawSub.darkvision;
  if (rawSub.speed) out.speed = typeof rawSub.speed === "number" ? { walk: rawSub.speed } : { ...out.speed, ...rawSub.speed };
  out.addSpells = [...(base.addSpells ?? []), ...(sub.addSpells ?? [])];
  out.feats = { fixed: [...(base.feats?.fixed ?? []), ...(sub.feats?.fixed ?? [])], choices: [...(base.feats?.choices ?? []), ...(sub.feats?.choices ?? [])] };
  out.resist = { fixed: [...(base.resist?.fixed ?? []), ...(sub.resist?.fixed ?? [])], choices: [...(base.resist?.choices ?? []), ...(sub.resist?.choices ?? [])] };
  return out;
}

function combineAbility(a, b) {
  if (!a?.length) return b;
  if (!b?.length) return a;
  const out = [];
  for (const x of a) for (const y of b) {
    const fixed = { ...x.fixed };
    for (const [k, v] of Object.entries(y.fixed)) fixed[k] = (fixed[k] ?? 0) + v;
    out.push({ fixed, picks: [...x.picks, ...y.picks], label: [x.label, y.label].filter(Boolean).join(", ") });
  }
  return out;
}

/* -------------------------------------------- */
/*  Ableitung                                   */
/* -------------------------------------------- */

/**
 * Berechnet alles Abgeleitete.
 * @returns {{contribs, scores, bonus, final, grants, feats, problems, level, prof, casting, hp}}
 */
export function derive(state, catalog, settings) {
  const L = state.startLevel;
  const contribs = contributors(state, catalog, settings);
  const base = baseScores(state);
  const bonus = Object.fromEntries(ABILITIES.map((a) => [a, 0]));
  const problems = [];

  // Proficiency-Register: type -> Map(key -> label der Herkunft)
  const grants = { skill: new Map(), tool: new Map(), language: new Map(), weapon: new Map(), armor: new Map(), save: new Map(), resist: new Map(), expertise: new Map(), mastery: new Map() };
  const grantLog = [];
  let curCh = null;
  const grant = (type, key, origin) => { grantLog.push({ type, key, origin, ch: curCh }); if (!grants[type]) return; if (!grants[type].has(key)) grants[type].set(key, origin); };
  /** Vor dieser Wahl schon vergebene Proficiencies (für das Ausgrauen). */
  const takenBefore = {};

  for (const c of contribs) {
    const p = c.rules.profs ?? {};
    for (const type of ["skill", "tool", "language", "weapon", "armor", "save"]) for (const k of p[type]?.fixed ?? []) grant(type, k, c.label);
    for (const k of c.rules.resist?.fixed ?? []) grant("resist", k, c.label);
    for (const ch of c.choices) {
      const v = state.choices[ch.id];
      if (["skill", "tool", "language", "weapon", "resist", "mixed"].includes(ch.type)) {
        takenBefore[ch.id] = null;
        curCh = ch.id;
        for (const k of ch.fixedExtra ?? []) grant(ch.type, k, c.label);
        for (const x of (Array.isArray(v) ? v : [])) {
          if (ch.type === "mixed") { const [t, k] = x.split(":"); grant(t, k, c.label); } else grant(ch.type, x, c.label);
        }
      }
      curCh = null;
      if (ch.type === "option") for (const g of optionGrants(ch, v)) grant(g.type, g.key, c.label);
      if (ch.type === "ability") applyAbility(bonus, v, ch.alts);
      if (ch.type === "asi" && v?.mode !== "feat") for (const [a, n] of Object.entries(v?.picks ?? {})) bonus[a] += Number(n) || 0;
    }
  }
  // Expertise und Meisterschaft (brauchen die vollständige Liste der Proficiencies)
  Object.assign(takenBefore, takenFromLog(grantLog, Object.keys(takenBefore)));
  for (const c of contribs) for (const ch of c.choices) {
    if (ch.type === "expertise") for (const k of sel(state, ch.id)) grant("expertise", k, c.label);
    if (ch.type === "mastery") for (const k of sel(state, ch.id)) grant("mastery", k, c.label);
  }

  const final = {};
  for (const a of ABILITIES) final[a] = Math.min(settings.abilityCap ?? 20, (base[a] || 0) + bonus[a]);
  for (const a of ABILITIES) if ((base[a] || 0) + bonus[a] > (settings.abilityCap ?? 20)) problems.push({ step: "stats", severity: "warn", text: `${ABILITY_LABEL[a]} wäre über ${settings.abilityCap ?? 20} – wird auf ${settings.abilityCap ?? 20} begrenzt.` });

  // Wahl-Vollständigkeit
  for (const c of contribs) for (const ch of c.choices) {
    const v = state.choices[ch.id];
    let missing = false;
    if (ch.type === "ability") missing = !abilityComplete(v, ch.alts);
    else if (ch.type === "asi") missing = !(v?.mode === "feat" ? !!v.feat : Object.values(v?.picks ?? {}).reduce((x, y) => x + Number(y || 0), 0) === 2);
    else if (ch.type === "subclass") missing = !state.cls.sub;
    else missing = sel(state, ch.id).length < (ch.count ?? 1);
    if (missing) problems.push({ step: c.step, severity: "error", text: `${c.label}: ${ch.label} fehlt noch.`, choice: ch.id });
  }

  // Talente einsammeln + doppelte prüfen
  const feats = contribs.filter((c) => c.kind === "feat").map((c) => ({ ent: c.ent, label: c.label, key: c.key, rules: c.rules, option: c.option }));
  const count = new Map();
  for (const f of feats) { const k = lc(f.ent.name); count.set(k, (count.get(k) ?? 0) + 1); }
  for (const f of feats) {
    f.duplicate = count.get(lc(f.ent.name)) > 1 && !f.rules?.repeatable;
  }
  const dupNames = [...new Set(feats.filter((f) => f.duplicate).map((f) => f.ent.name))];
  for (const n of dupNames) problems.push({ step: "summary", severity: "warn", text: `Das Talent „${n}“ wurde mehrfach gewählt. Erlaubt nur mit Hausregel – der Abschluss ist trotzdem möglich.`, dupFeat: n });

  // Feat-Voraussetzungen
  for (const f of feats) {
    if (f.ent.origin !== "5et") continue;
    const probs = featPrereqProblems(f.ent.raw, { level: L, scores: final });
    if (probs.length && !f.key.startsWith("bonus")) problems.push({ step: "summary", severity: "warn", text: `${f.ent.name}: Voraussetzung ${probs.join(", ")} nicht erfüllt.` });
  }

  const clsEnt = catalog.get(state.cls.uid);
  const clsRules = catalog.rulesSync(clsEnt);
  const scRules = catalog.rulesSync(catalog.get(state.cls.sub));
  let casting = null;
  if (clsRules) {
    casting = clsRules.isPack ? packCasting(clsRules, L) : Catalog.casting(clsRules.spellcasting, L, final);
    if ((!casting || !casting.maxLevel && !casting.cantrips) && scRules) casting = scRules.isPack ? packCasting(scRules, L) : Catalog.casting(scRules.spellcasting, L, final);
    if (casting && !casting.cantrips && !casting.maxLevel) casting = null;
  }

  // Trefferpunkte
  let hp = 0;
  if (clsRules) {
    const hd = clsRules.hd ?? 8;
    const conMod = mod(final.con || 10);
    hp = hd + conMod;
    for (let i = 2; i <= L; i++) hp += (settings.hpMode === "max" ? hd : Math.floor(hd / 2) + 1) + conMod;
  }

  // Pflichtangaben
  if (!state.name.trim()) problems.push({ step: "name", severity: "error", text: "Der Charakter hat noch keinen Namen." });
  if (!state.race.uid) problems.push({ step: "race", severity: "error", text: "Es wurde noch keine Rasse/Spezies gewählt." });
  else if (catalog.get(state.race.uid)?.subraces?.length && !state.race.sub) problems.push({ step: "race", severity: "error", text: "Bitte wähle eine Unterart für deine Rasse." });
  if (!state.background.uid) problems.push({ step: "background", severity: "error", text: "Es wurde noch kein Hintergrund gewählt." });
  if (!state.cls.uid) problems.push({ step: "class", severity: "error", text: "Es wurde noch keine Klasse gewählt." });
  if (ABILITIES.some((a) => !base[a])) problems.push({ step: "stats", severity: "error", text: "Nicht alle Attributswerte sind verteilt." });
  if (state.stats.method === "pointbuy") {
    const spent = pointBuySpent(state.stats.base), budget = settings.pointBuy ?? 27;
    if (spent > budget) problems.push({ step: "stats", severity: "error", text: "Zu viele Punkte beim Point Buy ausgegeben." });
    else if (spent < budget) problems.push({ step: "stats", severity: "warn", text: `Beim Point Buy sind noch ${budget - spent} Punkte übrig.` });
  }
  if (settings.bonusFeat && !state.bonusFeat.uid) problems.push({ step: "feats", severity: "warn", text: "Das Bonustalent wurde noch nicht gewählt." });

  return { contribs, base, bonus, final, grants, takenBefore, feats, problems, level: L, prof: profBonus(L), casting, hp, clsRules, scRules };
}

export function applyAbility(bonus, v, alts) {
  if (!alts?.length) return;
  const alt = alts[v?.alt ?? 0];
  if (!alt) return;
  for (const [a, n] of Object.entries(alt.fixed ?? {})) bonus[a] += n;
  alt.picks.forEach((p, pi) => {
    const chosen = v?.picks?.[pi] ?? [];
    p.amounts.forEach((amt, ai) => { const a = chosen[ai]; if (a) bonus[a] += amt; });
  });
}

export function abilityComplete(v, alts) {
  if (!alts?.length) return true;
  const alt = alts[v?.alt ?? 0];
  if (!alt) return false;
  return alt.picks.every((p, pi) => p.amounts.every((_, ai) => !!v?.picks?.[pi]?.[ai]));
}

/* -------------------------------------------- */
/*  Zauber-Blöcke                               */
/* -------------------------------------------- */

/**
 * Alle Stellen, an denen Zauber gewählt werden: Klasse + additionalSpells von Rasse/Talenten/Unterklasse.
 * @returns {Array<{id, label, kind:"class"|"extra", cantrips, spells, fixed:[], choices:[]}>}
 */
/** Anzeigename eines additionalSpells-Blocks (Name oder enthaltene Zauber). */
export function blockLabel(b, i = 0) {
  if (b?.name) return b.name;
  const names = [];
  const walk = (v) => {
    if (typeof v === "string") names.push(v.split("|")[0].split("#")[0].replace(/\b\w/g, (x) => x.toUpperCase()));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object" && !v.choose && !v.all) Object.values(v).forEach(walk);
  };
  for (const k of ["known", "innate", "prepared"]) if (b?.[k]) walk(b[k]);
  return names.length ? [...new Set(names)].slice(0, 3).join(", ") : `Variante ${i + 1}`;
}

/** Bei mehreren Zauberblöcken nur den gewählten verwenden. */
function pickBlocks(state, c, blocks) {
  if (blocks.length <= 1) return blocks;
  if (c.kind === "race" && c.rules.lineages?.length) {
    const lin = sel(state, "race:lineage")[0];
    return blocks.filter((b) => !b.name || b.name === lin);
  }
  if (c.kind === "feat" && c.option) {
    const hit = blocks.find((b) => b.name && lc(b.name).startsWith(lc(c.option)));
    return hit ? [hit] : [];
  }
  const want = sel(state, `${c.key}:spellblock`)[0];
  const hit = blocks.find((b, i) => blockLabel(b, i) === want);
  return hit ? [hit] : [];
}

export function spellBlocks(state, catalog, d) {
  const out = [];
  const L = state.startLevel;
  const CL = d.classLevel ?? L;
  const subC = d.scRules ? { key: "sub", kind: "subclass", rules: d.scRules } : null;
  const subBlocks = subC ? pickBlocks(state, subC, d.scRules.addSpells ?? []) : [];
  if (d.casting && d.clsRules) {
    const clsEnt = catalog.get(state.cls.uid);
    const expanded = [];
    const always = [];
    for (const blk of subBlocks) {
      const res = resolveAdditionalSpells(blk, CL);
      expanded.push(...res.expanded);
      always.push(...res.fixed.filter((f) => f.how === "prepared" || f.how === "known"));
    }
    out.push({ id: "cls", kind: "class", label: `${clsEnt.name}${state.cls.sub ? ` – ${catalog.get(state.cls.sub)?.name}` : ""}`, casting: d.casting, expanded, always });
  }
  // Unterklasse ohne Zauberwirken der Klasse (z. B. Pfad des Riesen): wie Zusatzzauber behandeln
  const extraSub = d.casting && d.clsRules ? [] : subBlocks;
  for (const c of d.contribs) {
    if (c.kind === "subclass") {
      extraSub.forEach((b, bi) => {
        const res = resolveAdditionalSpells(b, CL);
        if (!res.fixed.length && !res.choices.length) return;
        out.push({ id: `sub-as${bi}`, kind: "extra", label: `${c.label}${b.name ? ` – ${b.name}` : ""}`, fixed: res.fixed, choices: res.choices, ability: res.ability, contributor: "sub" });
      });
      continue;
    }
    const blocks = pickBlocks(state, c, c.rules.addSpells ?? []);
    blocks.forEach((b, bi) => {
      const res = resolveAdditionalSpells(b, L);
      if (!res.fixed.length && !res.choices.length) return;
      out.push({ id: `${c.key}-as${bi}`, kind: "extra", label: `${c.label}${b.name ? ` – ${b.name}` : ""}`, fixed: res.fixed, choices: res.choices, ability: res.ability, contributor: c.key });
    });
  }
  return out;
}

/** Alle Einträge der gewählten Startausrüstung eines Bereichs ("cls" oder "bg"). */
export function chosenEquipment(state, scope, rules) {
  const eq = rules?.equipment;
  const st = state.equip?.[scope];
  if (!eq || !st || st.mode !== "equip") return [];
  const out = [];
  eq.rows.forEach((row, ri) => {
    out.push(...row.fixed.map((it, ii) => ({ ...it, _key: `${ri}:_:${ii}` })));
    const L = st.rows[ri];
    if (L && row.options[L]) out.push(...row.options[L].map((it, ii) => ({ ...it, _key: `${ri}:${L}:${ii}` })));
  });
  return out.map((it) => (it.kind === "equipmentType" ? { ...it, picks: Array.from({ length: it.qty }, (_, q) => st.picks[`${it._key}:${q}`]).filter(Boolean) } : it));
}

/** Offene Punkte im Zauber-Schritt. */
export function spellProblems(state, d) {
  const out = [];
  for (const b of d.blocks ?? []) {
    if (b.kind === "class") {
      const cs = b.casting;
      const st = state.spells.cls ?? { cantrips: [], spells: [], prepared: [] };
      const cap = cs.mode === "spellbook" ? cs.spellbook : cs.mode === "known" ? cs.known : cs.prepared;
      if (cs.cantrips && st.cantrips.length < cs.cantrips) out.push({ step: "spells", severity: "error", text: `${b.label}: noch ${cs.cantrips - st.cantrips.length} Zaubertrick(s) wählen.` });
      if (cap && st.spells.length < cap) out.push({ step: "spells", severity: "error", text: `${b.label}: noch ${cap - st.spells.length} Zauber wählen.` });
      if (cs.mode === "spellbook" && cs.prepared && st.prepared.length < Math.min(cs.prepared, st.spells.length)) out.push({ step: "spells", severity: "warn", text: `${b.label}: Es sind weniger Zauber vorbereitet als erlaubt.` });
    } else {
      if (b.ability && typeof b.ability === "object" && b.ability.choose && !state.choices[`${b.id}:ability`]?.length) out.push({ step: "spells", severity: "error", text: `${b.label}: Zauberattribut fehlt noch.` });
      b.choices.forEach((c, ci) => {
        const n = (state.spells[`${b.id}:${ci}`] ?? []).length;
        if (n < c.count) out.push({ step: "spells", severity: "error", text: `${b.label}: noch ${c.count - n} Zauber wählen.` });
      });
    }
  }
  return out;
}

export { ABILITY_SHORT, ABILITY_LABEL, mod, profBonus };

/**
 * Für jede Wahl: was ist woanders schon vergeben (davor UND danach, fest oder gewählt) – ohne die eigene Auswahl.
 * log: Einträge { type, key, origin, ch } aus allen Vergaben.
 */
export function takenFromLog(log, choiceIds) {
  const out = {};
  for (const id of choiceIds) {
    const m = {};
    for (const t of ["skill", "tool", "language", "weapon", "resist"]) m[t] = new Map();
    for (const e of log) if (e.ch !== id && m[e.type] && !m[e.type].has(e.key)) m[e.type].set(e.key, e.origin);
    out[id] = m;
  }
  return out;
}

/**
 * Übungen aus gewählten Klassenoptionen (z. B. Primal Order „Warden“, Divine Order „Protector“).
 * 5e.tools beschreibt sie nur im Text – daher aus dem Text gelesen.
 */
export function optionGrants(ch, v) {
  const out = [];
  for (const val of Array.isArray(v) ? v : []) {
    const o = ch.options?.find((x) => `${x.kind}::${x.ref}` === val);
    if (!o) continue;
    const t = JSON.stringify(o.entries ?? []).replace(/\{@\w+ ([^|}]+)[^}]*\}/g, "$1").toLowerCase();
    if (!/(proficien|training|übung)/.test(t)) continue;
    if (/martial weapons/.test(t)) out.push({ type: "weapon", key: "mar" });
    if (/simple weapons/.test(t)) out.push({ type: "weapon", key: "sim" });
    if (/light armor/.test(t)) out.push({ type: "armor", key: "lgt" });
    if (/medium armor/.test(t)) out.push({ type: "armor", key: "med" });
    if (/heavy armor/.test(t)) out.push({ type: "armor", key: "hvy" });
    if (/\bshields\b/.test(t)) out.push({ type: "armor", key: "shl" });
  }
  return out;
}
